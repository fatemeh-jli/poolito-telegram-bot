// End-to-end test: runs the real bot code against an in-memory SQLite database
// (standing in for D1) and a fake Telegram. Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.js';

function makeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(fs.readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  class Stmt {
    constructor(sql) { this.stmt = db.prepare(sql); this.params = []; }
    bind(...p) { this.params = p; return this; }
    async first() { return this.stmt.get(...this.params) ?? null; }
    async all() { return { results: this.stmt.all(...this.params) }; }
    async run() {
      const i = this.stmt.run(...this.params);
      return { meta: { changes: Number(i.changes), last_row_id: Number(i.lastInsertRowid) } };
    }
  }
  return {
    prepare: (sql) => new Stmt(sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.run()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    raw: db,
  };
}

const sent = [];
let nextMsgId = 100;
globalThis.fetch = async (url, init) => {
  const method = String(url).split('/').pop();
  const payload = JSON.parse(init.body);
  sent.push({ method, payload });
  return new Response(JSON.stringify({ ok: true, result: { message_id: nextMsgId++ } }), { status: 200 });
};

const env = { DB: makeD1(), BOT_TOKEN: 'TEST', WEBHOOK_SECRET: 's3cret' };
let updateId = 1000;

async function post(update, secret = 's3cret') {
  const req = new Request('https://x.dev/webhook', {
    method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify(update),
  });
  return worker.fetch(req, env);
}
const from = (id) => ({ id, first_name: `U${id}` });
async function say(uid, text) {
  sent.length = 0;
  await post({ update_id: ++updateId, message: { message_id: 1, chat: { id: uid, type: 'private' }, from: from(uid), text } });
  return sent.filter((s) => s.method !== 'answerCallbackQuery').map((s) => s.payload.text).join('\n---\n');
}
async function press(uid, data, messageId = 55) {
  sent.length = 0;
  await post({
    update_id: ++updateId,
    callback_query: { id: 'cb', from: from(uid), data, message: { message_id: messageId, chat: { id: uid, type: 'private' } } },
  });
  return sent.filter((s) => s.method !== 'answerCallbackQuery').map((s) => s.payload.text).join('\n---\n');
}
const lastButtons = () => {
  const m = [...sent].reverse().find((s) => s.payload.reply_markup?.inline_keyboard);
  return m ? m.payload.reply_markup.inline_keyboard.flat() : [];
};
const balanceOf = (uid) =>
  env.DB.raw.prepare(`SELECT
    COALESCE((SELECT amount FROM opening_balances o JOIN users u ON u.id=o.user_id WHERE u.telegram_id=?),0) +
    COALESCE((SELECT SUM(CASE type WHEN 'income' THEN amount ELSE -amount END) FROM transactions t JOIN users u ON u.id=t.user_id WHERE u.telegram_id=? AND t.deleted_at IS NULL),0) AS b`).get(uid, uid).b;

const A = 1; const B = 2;

test('webhook security', async () => {
  const r = await post({ update_id: 1, message: {} }, 'wrong');
  assert.equal(r.status, 401);
});

test('onboarding + opening balance', async () => {
  assert.match(await say(A, '/start'), /چقدر پول داری/);
  const out = await say(A, '۲ میلیون تومان');
  assert.match(out, /۲,۰۰۰,۰۰۰ تومان/);
  assert.equal(balanceOf(A), 2000000);
});

test('quick entry expense', async () => {
  const out = await say(A, '100 هزار ناهار');
  assert.match(out, /هزینه ثبت شد/);
  assert.match(out, /موجودی قبلی: ۲,۰۰۰,۰۰۰ تومان/);
  assert.match(out, /موجودی جدید: <b>۱,۹۰۰,۰۰۰ تومان/);
  assert.equal(balanceOf(A), 1900000);
});

test('step-by-step expense with category', async () => {
  await say(A, '➖ ثبت هزینه');
  assert.match(await say(A, '250 هزار'), /خرج چی بود/);
  const cats = await say(A, 'تاکسی');
  assert.match(cats, /دسته‌بندی/);
  const food = lastButtons().find((b) => b.text.includes('حمل‌ونقل'));
  assert.ok(food);
  const out = await press(A, food.callback_data);
  assert.match(out, /هزینه ثبت شد/);
  assert.match(out, /حمل‌ونقل/);
  assert.equal(balanceOf(A), 1650000);
});

test('duplicate webhook delivery does not double-save', async () => {
  const upd = { update_id: 777777, message: { message_id: 1, chat: { id: A, type: 'private' }, from: from(A), text: '10 هزار نون' } };
  await post(upd); await post(upd); await post(upd);
  assert.equal(balanceOf(A), 1640000);
});

test('income', async () => {
  const out = await say(A, '+1 میلیون حقوق');
  assert.match(out, /درآمد ثبت شد/);
  assert.equal(balanceOf(A), 2640000);
});

test('negative balance is blocked', async () => {
  const out = await say(A, '50 میلیون خرید');
  assert.match(out, /موجودی کافی نیست/);
  assert.equal(balanceOf(A), 2640000);
});

test('ambiguous amount asks for confirmation', async () => {
  const out = await say(A, '100 ناهار');
  assert.match(out, /منظورت کدوم/);
  const b = lastButtons().find((x) => x.callback_data === 'amb:1000');
  assert.ok(b);
  assert.match(await press(A, 'amb:1000'), /هزینه ثبت شد/);
  assert.equal(balanceOf(A), 2540000);
});

test('invalid amounts are rejected', async () => {
  await say(A, '➖ ثبت هزینه');
  assert.match(await say(A, 'abc'), /متوجه نشدم/);
  assert.match(await say(A, '-500'), /منفی/);
  assert.match(await say(A, '5000 میلیارد'), /بزرگ/);
  await say(A, '❌ انصراف');
});

test('undo and restore', async () => {
  const before = balanceOf(A);
  assert.match(await say(A, '/undo'), /برگشت داده شد/);
  assert.equal(balanceOf(A), before + 100000);
  const restore = lastButtons().find((b) => b.callback_data.startsWith('tr:'));
  assert.match(await press(A, restore.callback_data), /بازگردانی شد/);
  assert.equal(balanceOf(A), before);
});

test('data isolation between users', async () => {
  await say(B, '/start'); await say(B, '0');
  const idA = env.DB.raw.prepare('SELECT t.id FROM transactions t JOIN users u ON u.id=t.user_id WHERE u.telegram_id=1 LIMIT 1').get().id;
  const a0 = balanceOf(A);
  assert.match(await press(B, `td:${idA}`), /پیدا نشد/);
  assert.match(await press(B, `tx:${idA}`), /پیدا نشد/);
  assert.match(await press(B, `undo:${idA}`), /پیدا نشد/);
  assert.equal(balanceOf(A), a0);
  // B cannot attach A's category to B's transaction either
  await say(B, '+5 میلیون هدیه');
  const idB = env.DB.raw.prepare('SELECT t.id FROM transactions t JOIN users u ON u.id=t.user_id WHERE u.telegram_id=2').get().id;
  const catA = env.DB.raw.prepare("SELECT c.id FROM categories c JOIN users u ON u.id=c.user_id WHERE u.telegram_id=1 AND c.type='income' LIMIT 1").get().id;
  await press(B, `sc:${idB}:${catA}`);
  assert.equal(env.DB.raw.prepare('SELECT category_id AS c FROM transactions WHERE id=?').get(idB).c, null);
  assert.equal(balanceOf(B), 5000000);
});

test('edit amount and description', async () => {
  const id = env.DB.raw.prepare('SELECT t.id FROM transactions t JOIN users u ON u.id=t.user_id WHERE u.telegram_id=1 AND description=? ').get('ناهار').id;
  await press(A, `ea:${id}`);
  const out = await say(A, '150 هزار');
  assert.match(out, /مبلغ شد/);
  await press(A, `ed:${id}`);
  assert.match(await say(A, 'ناهار با دوستان'), /توضیح تغییر کرد/);
});

test('reports', async () => {
  const daily = await say(A, '📊 گزارش روزانه');
  assert.match(daily, /گزارش روزانه/);
  assert.match(daily, /ناهار با دوستان/);
  const monthly = await say(A, '📅 گزارش ماهانه');
  assert.match(monthly, /گزارش ماهانه/);
  assert.match(monthly, /تفکیک هزینه‌ها/);
  assert.match(monthly, /میانگین هزینه روزانه/);
  const bal = await say(A, '💰 موجودی من');
  assert.match(bal, /موجودی فعلی/);
  if (process.env.VERBOSE) console.log(daily, '\n=====\n', monthly, '\n=====\n', bal);
});

test('recent list, filter, pagination', async () => {
  const out = await say(A, '🧾 تراکنش‌های اخیر');
  assert.match(out, /تراکنش‌های اخیر/);
  assert.ok(lastButtons().length > 3);
  await press(A, 'rf');
  assert.ok(lastButtons().some((b) => b.callback_data.startsWith('rec:0:')));
});

test('categories: add, rename, archive (history kept)', async () => {
  await press(A, 'cm:add:expense');
  assert.match(await say(A, '🐶 سگ'), /اضافه شد/);
  const cat = env.DB.raw.prepare("SELECT id FROM categories WHERE name='🐶 سگ'").get();
  await press(A, `cm:ren:${cat.id}`);
  assert.match(await say(A, 'سگ و گربه'), /اسم دسته شد/);
  await say(A, '20 هزار غذای سگ');
  const tx = env.DB.raw.prepare("SELECT id FROM transactions WHERE description='غذای سگ'").get();
  await press(A, `sc:${tx.id}:${cat.id}`);
  await press(A, `cm:dok:${cat.id}`);
  const row = env.DB.raw.prepare('SELECT t.category_id c, ca.archived a FROM transactions t JOIN categories ca ON ca.id=t.category_id WHERE t.id=?').get(tx.id);
  assert.equal(row.a, 1);
  assert.match(await press(A, `tx:${tx.id}`), /سگ و گربه/); // old transaction keeps its category name
});

test('opening balance change keeps history', async () => {
  const before = balanceOf(A);
  await press(A, 's:open');
  await say(A, '3 میلیون');
  assert.equal(balanceOf(A), before + 1000000);
});

test('settings + daily report cron', async () => {
  await press(A, 's:rep');
  let s = env.DB.raw.prepare('SELECT s.* FROM user_settings s JOIN users u ON u.id=s.user_id WHERE u.telegram_id=1').get();
  assert.equal(s.daily_report_enabled, 1);
  // force "report is due": time 00:00 and not sent today
  env.DB.raw.prepare("UPDATE user_settings SET daily_report_time='00:00', last_report_date=NULL WHERE user_id=(SELECT id FROM users WHERE telegram_id=1)").run();
  sent.length = 0;
  await worker.scheduled({}, env, { waitUntil: (p) => p });
  await new Promise((r) => setTimeout(r, 200));
  const report = sent.find((x) => x.method === 'sendMessage' && /گزارش روزانه/.test(x.payload.text));
  assert.ok(report, 'daily report should be sent');
  // running again must NOT send twice
  sent.length = 0;
  await worker.scheduled({}, env, { waitUntil: (p) => p });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(sent.filter((x) => x.method === 'sendMessage').length, 0);
  // user B never enabled reports
  assert.equal(env.DB.raw.prepare('SELECT s.daily_report_enabled e FROM user_settings s JOIN users u ON u.id=s.user_id WHERE u.telegram_id=2').get().e, 0);
  // change time via buttons
  await press(A, 'sh:22'); await press(A, 'sm:22:30');
  s = env.DB.raw.prepare('SELECT s.* FROM user_settings s JOIN users u ON u.id=s.user_id WHERE u.telegram_id=1').get();
  assert.equal(s.daily_report_time, '22:30');
});

test('negative balance setting can be enabled', async () => {
  await press(B, 's:neg');
  assert.match(await say(B, '50 میلیون خرید بزرگ'), /هزینه ثبت شد/);
  assert.ok(balanceOf(B) < 0);
});

test('Jalali date input for daily report', async () => {
  await press(A, 'rdp');
  assert.match(await say(A, '1405/09/06'), /گزارش روزانه/);
});

test('database errors are reported, not hidden', async () => {
  const broken = { ...env, DB: { ...env.DB, prepare: () => { throw new Error('boom'); } } };
  sent.length = 0;
  const req = new Request('https://x.dev/webhook', {
    method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 's3cret' },
    body: JSON.stringify({ update_id: 424242, message: { message_id: 1, chat: { id: A, type: 'private' }, from: from(A), text: '1 میلیون x' } }),
  });
  await worker.fetch(req, broken);
  assert.match(sent.at(-1).payload.text, /کارت ثبت نشد/);
});
