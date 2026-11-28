// Routes every Telegram update to the right handler.
import { upsertUser, getSettings, getState, setState, clearState } from './db.js';
import { sendMessage, editMessageText, answerCallbackQuery } from './telegram.js';
import { MENU, norm, mainKeyboard, removeKeyboard, inline, btn, toInt } from './keyboards.js';
import { parseAmount } from './amount.js';
import { formatToman } from './format.js';
import * as flows from './flows.js';
import * as views from './views.js';
import * as settingsMod from './settings.js';
import { localDate } from './dates.js';

const CANCEL_WORDS = new Set(['انصراف', 'لغو', '❌ انصراف']);

function buildContext(env, update, user, settings, chatId, cb) {
  const messageId = cb?.message?.message_id ?? null;
  const ctx = {
    env, user, settings, chatId, messageId,
    updateId: update.update_id,
    reply: (text, extra) => sendMessage(env, chatId, text, extra),
    edit: async (text, extra = {}) => {
      if (!messageId) return sendMessage(env, chatId, text, extra);
      const r = await editMessageText(env, chatId, messageId, text, extra);
      if (r.ok || /not modified/i.test(r.description || '')) return r;
      return sendMessage(env, chatId, text, extra);
    },
  };
  return ctx;
}

export async function handleUpdate(env, update) {
  let from; let chatId; let text = null; let cb = null;

  if (update.callback_query) {
    cb = update.callback_query;
    if (!cb.message || cb.message.chat?.type !== 'private' || !cb.from) return;
    from = cb.from;
    chatId = cb.message.chat.id;
  } else if (update.message) {
    const m = update.message;
    if (m.chat?.type !== 'private' || !m.from) return;
    from = m.from;
    chatId = m.chat.id;
    text = typeof m.text === 'string' ? m.text.trim() : null;
  } else {
    return;
  }

  const user = await upsertUser(env, from, chatId);
  const settings = await getSettings(env, user.id);
  const ctx = buildContext(env, update, user, settings, chatId, cb);

  if (cb) {
    const ack = answerCallbackQuery(env, cb.id);
    try { await handleCallback(ctx, String(cb.data || '')); } finally { await ack; }
    return;
  }
  if (text === null) return ctx.reply('فعلاً فقط پیام متنی می‌فهمم 🙂');
  if (!text) return;
  return handleText(ctx, text);
}

/* ---------------- text messages ---------------- */

const actions = {
  start: (ctx) => ctx.reply(`خوش برگشتی ${ctx.user.first_name || ''} 🐾\nچی ثبت کنیم؟\n\n⚡️ مثال ثبت سریع: <code>250 هزار ناهار</code>`, mainKeyboard()),
  menu: (ctx) => ctx.reply('منوی اصلی 👇', mainKeyboard()),
  help: (ctx) => ctx.reply(views.HELP_TEXT, mainKeyboard()),
  balance: (ctx) => views.showBalance(ctx),
  expense: (ctx) => flows.startTx(ctx, 'expense'),
  income: (ctx) => flows.startTx(ctx, 'income'),
  daily: (ctx) => views.showDaily(ctx, null),
  monthly: (ctx) => views.showMonthly(ctx, null),
  recent: (ctx) => views.showRecent(ctx, 0, 0),
  settings: (ctx) => settingsMod.showSettings(ctx),
  undo: (ctx) => flows.undoTx(ctx, 'last'),
  categories: (ctx) => settingsMod.showCategoryMenu(ctx),
  ping: (ctx) => ctx.reply('Pong! 🏓'),
};

const MENU_ACTIONS = new Map(Object.entries(MENU).map(([k, label]) => [norm(label), actions[k]]));
const COMMAND_ACTIONS = Object.fromEntries(
  ['start', 'menu', 'help', 'balance', 'expense', 'income', 'daily', 'monthly', 'recent', 'settings', 'undo', 'categories', 'ping']
    .map((k) => [`/${k}`, actions[k]]),
);

async function handleText(ctx, text) {
  const { env, user } = ctx;
  const t = norm(text);
  const cmd = text.startsWith('/') ? text.split(/[\s@]/)[0].toLowerCase() : null;

  if (!user.onboarded) return onboardingText(ctx, text, cmd);

  if (CANCEL_WORDS.has(t) || cmd === '/cancel') {
    await clearState(env, user.id);
    return ctx.reply('✅ لغو شد.', mainKeyboard());
  }

  const action = MENU_ACTIONS.get(t) || (cmd && COMMAND_ACTIONS[cmd]);
  if (action) {
    await clearState(env, user.id); // a menu button always abandons any half-finished step
    return action(ctx);
  }

  const st = await getState(env, user.id);
  if (st) return handleStateText(ctx, st, text);
  return flows.quickEntry(ctx, text);
}

async function handleStateText(ctx, st, text) {
  switch (st.state) {
    case 'tx:amount': return flows.handleAmountText(ctx, st, text);
    case 'tx:desc': return flows.handleDescText(ctx, st, text);
    case 'tx:cat':
    case 'amb':
      return ctx.reply('لطفاً یکی از دکمه‌های بالا رو بزن، یا «❌ انصراف».');
    case 'edit:amount': return views.handleEditAmountText(ctx, st, text);
    case 'edit:desc': return views.handleEditDescText(ctx, st, text);
    case 'cat:add': return settingsMod.handleCategoryAddText(ctx, st, text);
    case 'cat:rename': return settingsMod.handleCategoryRenameText(ctx, st, text);
    case 'set:opening': return settingsMod.handleOpeningText(ctx, text);
    case 'date:input': return views.handleDateText(ctx, text);
    default:
      await clearState(ctx.env, ctx.user.id);
      return flows.quickEntry(ctx, text);
  }
}

async function onboardingText(ctx, text, cmd) {
  const { env, user } = ctx;
  const st = await getState(env, user.id);
  if (cmd === '/start' || !st || st.state !== 'onboard:balance') {
    await setState(env, user.id, 'onboard:balance', {});
    return ctx.reply(settingsMod.WELCOME(user.first_name), removeKeyboard());
  }
  const r = parseAmount(text, { allowZero: true });
  if (!r.ok) return ctx.reply('مبلغ رو متوجه نشدم 🤔\nمثال: <code>2 میلیون</code> یا <code>250 هزار</code> یا <code>0</code>');
  if (r.ambiguous) {
    await setState(env, user.id, 'amb', { type: 'opening', value: r.value });
    return ctx.reply('منظورت کدوم بود؟ 🤔', inline([
      [btn(formatToman(r.value), 'amb:1')],
      [btn(formatToman(r.value * 1000), 'amb:1000')],
    ]));
  }
  return settingsMod.applyOpeningBalance(ctx, r.value);
}

/* ---------------- button presses ---------------- */

async function handleCallback(ctx, data) {
  const { env, user } = ctx;
  const [key, ...a] = data.split(':');

  // Not finished onboarding yet: only the amount-clarification buttons make sense.
  if (!user.onboarded && key !== 'amb') {
    await setState(env, user.id, 'onboard:balance', {});
    return ctx.reply(settingsMod.WELCOME(user.first_name), removeKeyboard());
  }

  switch (key) {
    case 'cx':
      await clearState(env, user.id);
      return ctx.edit('✅ لغو شد.');
    case 'amb': return flows.onAmbiguity(ctx, a[0]);
    case 'ds': return flows.onDescSkip(ctx);
    case 'fc': return flows.onCategoryPick(ctx, a[0]);
    case 'undo': return flows.undoTx(ctx, a[0]);
    case 'tr': return flows.restoreTx(ctx, a[0]);

    case 'tx': return views.showTx(ctx, a[0]);
    case 'td': return views.deleteTx(ctx, a[0]);
    case 'ea': return views.startEditAmount(ctx, a[0]);
    case 'ed': return views.startEditDesc(ctx, a[0]);
    case 'tcat': return views.showTxCategoryPicker(ctx, a[0]);
    case 'sc': return views.setTxCategory(ctx, a[0], a[1]);

    case 'rec': {
      const page = toInt(a[0]); const cat = toInt(a[1]);
      if (page === null || cat === null || page > 1000) return null;
      return views.showRecent(ctx, page, cat);
    }
    case 'rf': return views.showRecentFilter(ctx);
    case 'rd': return views.showDaily(ctx, a[0]);
    case 'rdp': return views.askDate(ctx);
    case 'rm': return views.showMonthly(ctx, a[0]);
    case 'rl': return views.sendFullList(ctx, a[0], a[1]);

    case 's': case 'sh': case 'sm': case 'stz':
      return settingsMod.handleSettingsCallback(ctx, key, a);
    case 'cm': return settingsMod.handleCategoryCallback(ctx, a);
    default: return null;
  }
}

