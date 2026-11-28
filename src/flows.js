// Expense / income flows, quick entry, undo.
//   amount -> reason -> category (optional) -> save
import { parseAmount, parseQuick, MAX_AMOUNT } from './amount.js';
import { formatToman, escapeHtml, clampText } from './format.js';
import { localDate } from './dates.js';
import { btn, inline, chunk, toInt, CANCEL_ROW } from './keyboards.js';
import {
  setState, getState, clearState, saveTransaction, getBalance, listCategories, getCategory,
  softDeleteTransaction, restoreTransaction, getLastTransaction, getTransaction,
} from './db.js';
import { applyOpeningBalance } from './settings.js';

const typeInfo = (type) =>
  type === 'expense'
    ? { icon: '🔴', label: 'هزینه', ask: 'خرج چی بود؟ (مثلاً: ناهار، تاکسی، قبض برق)' }
    : { icon: '🟢', label: 'درآمد', ask: 'از کجا بود؟ (مثلاً: حقوق، هدیه، پروژه)' };

export function amountErrorText(reason) {
  const example = 'مثال: <code>250 هزار</code> یا <code>2 میلیون</code> یا <code>150000</code>';
  switch (reason) {
    case 'negative': return `مبلغ نمی‌تونه منفی باشه.\n${example}`;
    case 'zero': return `مبلغ باید بیشتر از صفر باشه.\n${example}`;
    case 'too_big': return `این مبلغ خیلی بزرگه 😅 لطفاً مبلغ معقول‌تری بنویس.\n${example}`;
    case 'fraction': return `مبلغ باید عدد کامل تومان باشه.\n${example}`;
    default: return `مبلغ رو متوجه نشدم 🤔\n${example}`;
  }
}

const EXPIRED = 'این مرحله منقضی شده. دوباره از منو شروع کن 🙂';

/* ---------- starting the step-by-step flow ---------- */

export async function startTx(ctx, type) {
  const t = typeInfo(type);
  await setState(ctx.env, ctx.user.id, 'tx:amount', { type });
  return ctx.reply(
    `${t.icon} <b>ثبت ${t.label}</b>\n\nمبلغ رو به <b>تومان</b> بنویس:\nمثال: <code>250 هزار</code> ، <code>2 میلیون</code> ، <code>150000</code>`,
    inline([CANCEL_ROW]),
  );
}

export async function handleAmountText(ctx, st, text) {
  const r = parseAmount(text);
  if (!r.ok) return ctx.reply(amountErrorText(r.reason), inline([CANCEL_ROW]));
  if (r.ambiguous) return askAmbiguity(ctx, { type: st.data.type, value: r.value });
  return afterAmount(ctx, { type: st.data.type, amount: r.value });
}

/* ---------- ambiguity: "100" = 100 Toman or 100 thousand? ---------- */

export async function askAmbiguity(ctx, { type, value, description }) {
  await setState(ctx.env, ctx.user.id, 'amb', { type, value, description: description ?? null });
  return ctx.edit(
    `منظورت کدوم بود؟ 🤔`,
    inline([
      [btn(formatToman(value), 'amb:1')],
      [btn(formatToman(value * 1000), 'amb:1000')],
      CANCEL_ROW,
    ]),
  );
}

export async function onAmbiguity(ctx, multStr) {
  const st = await getState(ctx.env, ctx.user.id);
  if (!st || st.state !== 'amb') return ctx.edit(EXPIRED);
  const mult = multStr === '1000' ? 1000 : 1;
  const amount = st.data.value * mult;
  if (amount > MAX_AMOUNT) return ctx.edit(amountErrorText('too_big'));
  if (st.data.type === 'opening') return applyOpeningBalance(ctx, amount);
  return afterAmount(ctx, { type: st.data.type, amount, description: st.data.description });
}

/* ---------- after we know the amount ---------- */

async function afterAmount(ctx, { type, amount, description }) {
  if (description) return commitTx(ctx, { type, amount, description, categoryId: null, draftState: null });
  const t = typeInfo(type);
  await setState(ctx.env, ctx.user.id, 'tx:desc', { type, amount });
  return ctx.edit(
    `${t.icon} مبلغ: <b>${formatToman(amount)}</b>\n\n${t.ask}`,
    inline([[btn('⏭ بدون توضیح', 'ds')], CANCEL_ROW]),
  );
}

export async function handleDescText(ctx, st, text) {
  const description = clampText(text, 200);
  if (!description) return ctx.reply('یه توضیح کوتاه بنویس یا «بدون توضیح» رو بزن.');
  return goCategory(ctx, { ...st.data, description });
}

export async function onDescSkip(ctx) {
  const st = await getState(ctx.env, ctx.user.id);
  if (!st || st.state !== 'tx:desc') return ctx.edit(EXPIRED);
  return goCategory(ctx, { ...st.data, description: null });
}

async function goCategory(ctx, draft) {
  const cats = await listCategories(ctx.env, ctx.user.id, draft.type);
  await setState(ctx.env, ctx.user.id, 'tx:cat', draft);
  const t = typeInfo(draft.type);
  const rows = chunk(cats.map((c) => btn(c.name, `fc:${c.id}`)), 2);
  rows.push([btn('⏭ بدون دسته', 'fc:0')], CANCEL_ROW);
  return ctx.edit(
    `${t.icon} <b>${formatToman(draft.amount)}</b>${draft.description ? ` — ${escapeHtml(draft.description)}` : ''}\n\nدسته‌بندی؟ (اختیاری)`,
    inline(rows),
  );
}

export async function onCategoryPick(ctx, idStr) {
  const st = await getState(ctx.env, ctx.user.id);
  if (!st || st.state !== 'tx:cat') return ctx.edit(EXPIRED);
  const id = toInt(idStr);
  return commitTx(ctx, {
    type: st.data.type,
    amount: st.data.amount,
    description: st.data.description ?? null,
    categoryId: id || null,
    draftState: 'tx:cat',
  });
}

/* ---------- saving ---------- */

async function commitTx(ctx, { type, amount, description, categoryId, draftState }) {
  const { env, user, settings } = ctx;
  const res = await saveTransaction(env, {
    userId: user.id, type, amount, description, categoryId,
    txDate: localDate(settings.timezone),
    updateId: ctx.updateId,
    allowNegative: Boolean(settings.allow_negative_balance),
    draftState,
  });

  if (!res.ok) {
    if (res.reason === 'duplicate') return null; // same webhook delivered twice
    const balance = await getBalance(env, user.id);
    await clearState(env, user.id);
    if (type === 'expense' && !settings.allow_negative_balance && balance < amount) {
      return ctx.edit(
        `⚠️ <b>موجودی کافی نیست.</b>\n\nموجودی فعلی: <b>${formatToman(balance)}</b>\nمبلغ هزینه: ${formatToman(amount)}\n\n` +
        'اگه می‌خوای موجودی بتونه منفی بشه، از ⚙️ تنظیمات گزینه «موجودی منفی» رو روشن کن.',
      );
    }
    return ctx.edit('این پیش‌نویس دیگه معتبر نیست. دوباره از منو شروع کن 🙂');
  }

  const after = await getBalance(env, user.id);
  const before = type === 'expense' ? after + amount : after - amount;
  const t = typeInfo(type);
  const cat = categoryId ? await getCategory(env, user.id, categoryId) : null;

  let text = `✅ <b>${t.label} ثبت شد</b>\n\n${t.icon} مبلغ: <b>${formatToman(amount)}</b>\n` +
    `📝 ${description ? escapeHtml(description) : 'بدون توضیح'}\n`;
  if (cat) text += `🏷 دسته: ${escapeHtml(cat.name)}\n`;
  text += `━━━━━━━━━━\nموجودی قبلی: ${formatToman(before)}\nموجودی جدید: <b>${formatToman(after)}</b>`;

  const row2 = [];
  if (!cat) row2.push(btn('🏷 دسته‌بندی', `tcat:${res.id}`));
  row2.push(btn('✏️ ویرایش', `tx:${res.id}`));
  return ctx.edit(text, inline([[btn('↩️ برگردان', `undo:${res.id}`)], row2]));
}

/* ---------- quick entry: "250 هزار ناهار" ---------- */

export const HELP_HINT =
  'متوجه نشدم 🤔\n\n⚡️ <b>ثبت سریع:</b> مبلغ و دلیل رو تو یه پیام بنویس:\n' +
  '<code>250 هزار ناهار</code>  ← هزینه\n<code>+2 میلیون حقوق</code>  ← درآمد\n\nیا از منوی پایین استفاده کن.';

export async function quickEntry(ctx, text) {
  const q = parseQuick(text);
  if (!q) return ctx.reply(HELP_HINT);
  if (q.error) return ctx.reply(amountErrorText(q.error));
  const description = q.description ? clampText(q.description, 200) : undefined;
  if (q.ambiguous) return askAmbiguity(ctx, { type: q.type, value: q.value, description });
  return afterAmount(ctx, { type: q.type, amount: q.value, description });
}

/* ---------- undo / restore ---------- */

export async function undoTx(ctx, which) {
  const { env, user } = ctx;
  let id;
  if (which === 'last') {
    const last = await getLastTransaction(env, user.id);
    if (!last) return ctx.edit('تراکنشی برای برگردوندن وجود نداره.');
    id = last.id;
  } else {
    id = toInt(which);
  }
  if (!id || !(await softDeleteTransaction(env, user.id, id))) {
    return ctx.edit('این تراکنش پیدا نشد یا قبلاً حذف شده.');
  }
  const balance = await getBalance(env, user.id);
  return ctx.edit(
    `↩️ <b>تراکنش برگشت داده شد.</b>\nموجودی فعلی: <b>${formatToman(balance)}</b>`,
    inline([[btn('♻️ بازگردانی', `tr:${id}`)]]),
  );
}

export async function restoreTx(ctx, idStr) {
  const { env, user, settings } = ctx;
  const id = toInt(idStr);
  const tx = id ? await getTransaction(env, user.id, id) : null;
  if (!tx || !tx.deleted_at) return ctx.edit('این تراکنش پیدا نشد.');
  const ok = await restoreTransaction(env, user.id, id, Boolean(settings.allow_negative_balance));
  if (!ok) return ctx.edit('⚠️ با موجودی فعلی نمی‌شه این هزینه رو بازگردانی کرد (موجودی منفی می‌شد).');
  const balance = await getBalance(env, user.id);
  return ctx.edit(`♻️ <b>بازگردانی شد.</b>\nموجودی فعلی: <b>${formatToman(balance)}</b>`, inline([[btn('🔎 مشاهده', `tx:${id}`)]]));
}
