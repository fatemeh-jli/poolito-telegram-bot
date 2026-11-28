// Read-only screens (balance, reports, recent list) and transaction editing.
import { formatToman, escapeHtml, toFa, truncate, clampText } from './format.js';
import { parseAmount } from './amount.js';
import {
  localDate, addDays, isValidDate, monthRange, formatJalali, formatJalaliShort, formatClock, parseJalaliInput,
} from './dates.js';
import { btn, inline, chunk, toInt, CANCEL_ROW } from './keyboards.js';
import {
  getBalance, getTotals, getLastTransactionInfo, listTransactions, getTransaction, listCategories,
  listAllCategories, getCategory, getState, setState, clearState, softDeleteTransaction,
  updateTransactionAmount, updateTransactionDescription, updateTransactionCategory,
} from './db.js';
import { buildDailyReport, buildMonthlyReport } from './reports.js';
import { sendLong } from './telegram.js';
import { amountErrorText } from './flows.js';

/* ---------------- balance ---------------- */

export async function showBalance(ctx) {
  const { env, user, settings } = ctx;
  const tz = settings.timezone;
  const range = monthRange(localDate(tz));
  const [balance, totals, last] = await Promise.all([
    getBalance(env, user.id),
    getTotals(env, user.id, range.start, range.end),
    getLastTransactionInfo(env, user.id),
  ]);
  const lastText = last ? `${formatJalali(last.tx_date)} — ${formatClock(last.created_at, tz)}` : 'هنوز تراکنشی ثبت نشده';
  return ctx.reply(
    `💰 <b>موجودی من</b>\n\nموجودی فعلی: <b>${formatToman(balance)}</b>\n\n` +
    `📅 این ماه (${range.label})\n` +
    `🟢 درآمد: ${formatToman(totals.income)}\n` +
    `🔴 هزینه: ${formatToman(totals.expense)}\n\n` +
    `🕒 آخرین تراکنش: ${lastText}`,
  );
}

/* ---------------- reports ---------------- */

export async function showDaily(ctx, date) {
  const tz = ctx.settings.timezone;
  const today = localDate(tz);
  const d = date && isValidDate(date) ? date : today;
  const { text, hidden } = await buildDailyReport(ctx.env, ctx.user.id, tz, d, { maxLen: 3700 });
  const nav = [btn('◀️ روز قبل', `rd:${addDays(d, -1)}`)];
  if (d < today) nav.push(btn('روز بعد ▶️', `rd:${addDays(d, 1)}`));
  const rows = [nav, [btn('🗓 تاریخ دیگر', 'rdp'), btn('📅 گزارش ماهانه', `rm:${d}`)]];
  if (hidden > 0) rows.push([btn('📋 فهرست کامل', `rl:d:${d}`)]);
  return ctx.edit(text, inline(rows));
}

export async function showMonthly(ctx, ref) {
  const tz = ctx.settings.timezone;
  const today = localDate(tz);
  const r = ref && isValidDate(ref) ? ref : today;
  const { text, hidden, range } = await buildMonthlyReport(ctx.env, ctx.user.id, tz, r, today, { maxLen: 3700 });
  const nav = [btn('◀️ ماه قبل', `rm:${addDays(range.start, -1)}`)];
  if (range.end < today) nav.push(btn('ماه بعد ▶️', `rm:${addDays(range.end, 1)}`));
  const rows = [nav, [btn('📊 گزارش روزانه', `rd:${today}`)]];
  if (hidden > 0) rows.push([btn('📋 فهرست کامل', `rl:m:${r}`)]);
  return ctx.edit(text, inline(rows));
}

export async function sendFullList(ctx, kind, date) {
  if (!isValidDate(date)) return null;
  const tz = ctx.settings.timezone;
  const res = kind === 'm'
    ? await buildMonthlyReport(ctx.env, ctx.user.id, tz, date, localDate(tz), {})
    : await buildDailyReport(ctx.env, ctx.user.id, tz, date, {});
  return sendLong(ctx.env, ctx.chatId, res.text);
}

export async function askDate(ctx) {
  await setState(ctx.env, ctx.user.id, 'date:input', {});
  return ctx.edit(
    '🗓 تاریخ شمسی رو بنویس:\nمثال: <code>1405/09/06</code>',
    inline([CANCEL_ROW]),
  );
}

export async function handleDateText(ctx, text) {
  const date = parseJalaliInput(text);
  if (!date) return ctx.reply('تاریخ رو درست متوجه نشدم 🤔 مثال: <code>1405/09/06</code>', inline([CANCEL_ROW]));
  await clearState(ctx.env, ctx.user.id);
  return showDaily(ctx, date);
}

/* ---------------- recent transactions ---------------- */

const PAGE = 6;

export async function showRecent(ctx, page = 0, catId = 0) {
  const { env, user, settings } = ctx;
  const rows = await listTransactions(env, user.id, { categoryId: catId || null, limit: PAGE + 1, offset: page * PAGE });
  const hasNext = rows.length > PAGE;
  const items = rows.slice(0, PAGE);
  const cat = catId ? await getCategory(env, user.id, catId) : null;

  let title = '🧾 <b>تراکنش‌های اخیر</b>';
  if (cat) title += `\n🔍 فیلتر: ${escapeHtml(cat.name)}`;
  if (!items.length) {
    return ctx.edit(`${title}\n\nتراکنشی پیدا نشد.`, inline([[btn('🔍 فیلتر دسته', 'rf'), btn('همه', 'rec:0:0')]]));
  }

  const kb = items.map((t) => [btn(
    `${t.type === 'income' ? '🟢' : '🔴'} ${formatToman(t.amount)} · ${truncate(t.description || 'بدون توضیح', 16)} · ${formatJalaliShort(t.tx_date)}`,
    `tx:${t.id}`,
  )]);
  const nav = [];
  if (page > 0) nav.push(btn('◀️ قبلی', `rec:${page - 1}:${catId}`));
  if (hasNext) nav.push(btn('بعدی ▶️', `rec:${page + 1}:${catId}`));
  if (nav.length) kb.push(nav);
  kb.push([btn('🔍 فیلتر دسته', 'rf'), btn('↩️ حذف آخرین', 'undo:last')]);
  return ctx.edit(`${title}\nبرای دیدن یا ویرایش، روی هر تراکنش بزن:`, inline(kb));
}

export async function showRecentFilter(ctx) {
  const cats = await listAllCategories(ctx.env, ctx.user.id);
  const rows = chunk(cats.map((c) => btn(`${c.type === 'income' ? '🟢' : '🔴'} ${c.name}`, `rec:0:${c.id}`)), 2);
  rows.push([btn('همه تراکنش‌ها', 'rec:0:0')]);
  return ctx.edit('🔍 کدوم دسته؟', inline(rows));
}

/* ---------------- one transaction ---------------- */

export async function showTx(ctx, idStr) {
  const { env, user, settings } = ctx;
  const id = toInt(idStr);
  const tx = id ? await getTransaction(env, user.id, id) : null;
  if (!tx) return ctx.edit('تراکنش پیدا نشد.');

  const text =
    `🧾 <b>جزئیات تراکنش</b>\n\n` +
    `نوع: ${tx.type === 'income' ? '🟢 درآمد' : '🔴 هزینه'}\n` +
    `مبلغ: <b>${formatToman(tx.amount)}</b>\n` +
    `توضیح: ${tx.description ? escapeHtml(tx.description) : 'بدون توضیح'}\n` +
    `دسته: ${tx.category_name ? escapeHtml(tx.category_name) : 'بدون دسته'}\n` +
    `تاریخ: ${formatJalali(tx.tx_date)} — ${formatClock(tx.created_at, settings.timezone)}` +
    (tx.deleted_at ? '\n\n🗑 <b>این تراکنش حذف شده.</b>' : '');

  if (tx.deleted_at) return ctx.edit(text, inline([[btn('♻️ بازگردانی', `tr:${id}`)], [btn('⬅️ فهرست', 'rec:0:0')]]));
  return ctx.edit(text, inline([
    [btn('✏️ مبلغ', `ea:${id}`), btn('✏️ توضیح', `ed:${id}`)],
    [btn('🏷 دسته', `tcat:${id}`), btn('🗑 حذف', `td:${id}`)],
    [btn('⬅️ فهرست', 'rec:0:0')],
  ]));
}

export async function deleteTx(ctx, idStr) {
  const id = toInt(idStr);
  if (!id || !(await softDeleteTransaction(ctx.env, ctx.user.id, id))) return ctx.edit('این تراکنش پیدا نشد یا قبلاً حذف شده.');
  const balance = await getBalance(ctx.env, ctx.user.id);
  return ctx.edit(
    `🗑 <b>حذف شد.</b>\nموجودی فعلی: <b>${formatToman(balance)}</b>`,
    inline([[btn('♻️ بازگردانی', `tr:${id}`)], [btn('⬅️ فهرست', 'rec:0:0')]]),
  );
}

export async function startEditAmount(ctx, idStr) {
  const id = toInt(idStr);
  const tx = id ? await getTransaction(ctx.env, ctx.user.id, id) : null;
  if (!tx || tx.deleted_at) return ctx.edit('تراکنش پیدا نشد.');
  await setState(ctx.env, ctx.user.id, 'edit:amount', { id });
  return ctx.edit(`✏️ مبلغ فعلی: <b>${formatToman(tx.amount)}</b>\nمبلغ جدید رو بنویس (به تومان):`, inline([CANCEL_ROW]));
}

export async function handleEditAmountText(ctx, st, text) {
  const r = parseAmount(text);
  if (!r.ok) return ctx.reply(amountErrorText(r.reason), inline([CANCEL_ROW]));
  const { env, user, settings } = ctx;
  const ok = await updateTransactionAmount(env, user.id, st.data.id, r.value, Boolean(settings.allow_negative_balance));
  await clearState(env, user.id);
  if (!ok) {
    return ctx.reply('⚠️ تغییر انجام نشد: یا تراکنش پیدا نشد، یا با این مبلغ موجودی منفی می‌شد.');
  }
  const balance = await getBalance(env, user.id);
  await ctx.reply(`✅ مبلغ شد <b>${formatToman(r.value)}</b>.\nموجودی فعلی: <b>${formatToman(balance)}</b>`);
  return showTx(ctx, String(st.data.id));
}

export async function startEditDesc(ctx, idStr) {
  const id = toInt(idStr);
  const tx = id ? await getTransaction(ctx.env, ctx.user.id, id) : null;
  if (!tx || tx.deleted_at) return ctx.edit('تراکنش پیدا نشد.');
  await setState(ctx.env, ctx.user.id, 'edit:desc', { id });
  return ctx.edit('✏️ توضیح جدید رو بنویس:', inline([CANCEL_ROW]));
}

export async function handleEditDescText(ctx, st, text) {
  const description = clampText(text, 200);
  if (!description) return ctx.reply('یه توضیح بنویس.', inline([CANCEL_ROW]));
  const ok = await updateTransactionDescription(ctx.env, ctx.user.id, st.data.id, description);
  await clearState(ctx.env, ctx.user.id);
  if (!ok) return ctx.reply('تراکنش پیدا نشد.');
  await ctx.reply('✅ توضیح تغییر کرد.');
  return showTx(ctx, String(st.data.id));
}

export async function showTxCategoryPicker(ctx, idStr) {
  const id = toInt(idStr);
  const tx = id ? await getTransaction(ctx.env, ctx.user.id, id) : null;
  if (!tx || tx.deleted_at) return ctx.edit('تراکنش پیدا نشد.');
  const cats = await listCategories(ctx.env, ctx.user.id, tx.type);
  const rows = chunk(cats.map((c) => btn(c.name, `sc:${id}:${c.id}`)), 2);
  rows.push([btn('⏭ بدون دسته', `sc:${id}:0`)], [btn('⬅️ برگشت', `tx:${id}`)]);
  return ctx.edit('🏷 دسته‌بندی رو انتخاب کن:', inline(rows));
}

export async function setTxCategory(ctx, idStr, catStr) {
  const id = toInt(idStr);
  const catId = toInt(catStr);
  if (!id || catId === null) return null;
  const ok = await updateTransactionCategory(ctx.env, ctx.user.id, id, catId || null);
  if (!ok) return ctx.edit('تغییر انجام نشد.');
  return showTx(ctx, String(id));
}

/* ---------------- help ---------------- */

export const HELP_TEXT =
  '🐾 <b>راهنمای پولیتو</b>\n\n' +
  '⚡️ <b>ثبت سریع</b> (بدون هیچ دکمه‌ای):\n' +
  '<code>250 هزار ناهار</code> ← هزینه ثبت می‌شه\n' +
  '<code>+2 میلیون حقوق</code> ← درآمد ثبت می‌شه\n\n' +
  '🔘 یا با دکمه‌های منو، مرحله‌به‌مرحله ثبت کن.\n\n' +
  '💡 همه مبلغ‌ها <b>تومان</b> هستن. می‌تونی بنویسی: <code>250 هزار</code> ، <code>2 میلیون</code> ، <code>۱۵۰۰۰۰</code>\n\n' +
  'دستورها:\n/balance موجودی\n/expense هزینه\n/income درآمد\n/daily گزارش روزانه\n/monthly گزارش ماهانه\n' +
  '/recent تراکنش‌های اخیر\n/undo برگرداندن آخرین تراکنش\n/settings تنظیمات\n/cancel انصراف';
