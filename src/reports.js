// Builds the text of daily / monthly reports (no Telegram calls here).
import { formatToman, escapeHtml, toFa, percent } from './format.js';
import { formatJalali, formatJalaliShort, formatClock, monthRange, addDays, jalaliParts } from './dates.js';
import { getBalance, getTotals, getCategoryBreakdown, listTransactions } from './db.js';

export function txLine(t, tz, { withDate = false, withTime = true } = {}) {
  const icon = t.type === 'income' ? '🟢' : '🔴';
  const desc = t.description ? escapeHtml(t.description) : 'بدون توضیح';
  const cat = t.category_name ? ` · ${escapeHtml(t.category_name)}` : '';
  const when = [withDate ? formatJalaliShort(t.tx_date) : null, withTime ? formatClock(t.created_at, tz) : null]
    .filter(Boolean).join(' ');
  return `${icon} <b>${formatToman(t.amount)}</b> — ${desc}${cat}${when ? ` · ${when}` : ''}`;
}

/** Adds as many lines as fit under maxLen; returns how many were left out. */
function assemble(header, title, lines, maxLen) {
  let text = header;
  if (!lines.length) return { text: `${text}\n\nتراکنشی ثبت نشده.`, hidden: 0 };
  text += `\n\n<b>${title}</b>`;
  let used = 0;
  for (const line of lines) {
    if (text.length + line.length + 1 > maxLen) break;
    text += `\n${line}`;
    used++;
  }
  const hidden = lines.length - used;
  if (hidden > 0) text += `\n… و ${toFa(hidden)} تراکنش دیگر`;
  return { text, hidden };
}

export async function buildDailyReport(env, userId, tz, date, { maxLen = Infinity } = {}) {
  const [totals, balance, list] = await Promise.all([
    getTotals(env, userId, date, date),
    getBalance(env, userId),
    listTransactions(env, userId, { start: date, end: date, limit: 300, asc: true }),
  ]);
  const header =
    `📊 <b>گزارش روزانه</b>\n📆 ${formatJalali(date)}\n\n` +
    `🟢 درآمد امروز: <b>${formatToman(totals.income)}</b>\n` +
    `🔴 هزینه امروز: <b>${formatToman(totals.expense)}</b>\n` +
    `🔁 تعداد تراکنش‌ها: ${toFa(totals.count)}\n` +
    `💰 موجودی فعلی: <b>${formatToman(balance)}</b>`;
  return assemble(header, 'تراکنش‌ها', list.map((t) => txLine(t, tz)), maxLen);
}

function compare(label, cur, prev, moreWord, lessWord) {
  if (!prev) return null;
  const pct = Math.round((Math.abs(cur - prev) / prev) * 100);
  if (cur === prev) return `${label}: بدون تغییر`;
  return `${label}: ${toFa(pct)}٪ ${cur > prev ? moreWord : lessWord} (ماه قبل: ${formatToman(prev)})`;
}

export async function buildMonthlyReport(env, userId, tz, refDate, today, { maxLen = Infinity } = {}) {
  const range = monthRange(refDate);
  const prevRange = monthRange(addDays(range.start, -1));
  const [totals, prevTotals, balance, breakdown, list] = await Promise.all([
    getTotals(env, userId, range.start, range.end),
    getTotals(env, userId, prevRange.start, prevRange.end),
    getBalance(env, userId),
    getCategoryBreakdown(env, userId, range.start, range.end, 'expense'),
    listTransactions(env, userId, { start: range.start, end: range.end, limit: 500, asc: true }),
  ]);

  const net = totals.income - totals.expense;
  const elapsed = today >= range.start && today <= range.end ? jalaliParts(today).d : range.days;
  const avg = Math.round(totals.expense / elapsed);

  let header =
    `📅 <b>گزارش ماهانه — ${range.label}</b>\n` +
    `(${formatJalaliShort(range.start)} تا ${formatJalaliShort(range.end)})\n\n` +
    `🟢 مجموع درآمد: <b>${formatToman(totals.income)}</b>\n` +
    `🔴 مجموع هزینه: <b>${formatToman(totals.expense)}</b>\n` +
    `${net >= 0 ? '📈' : '📉'} تغییر خالص: <b>${formatToman(net)}</b>\n` +
    `💰 موجودی فعلی: <b>${formatToman(balance)}</b>\n` +
    `🧮 میانگین هزینه روزانه: ${formatToman(avg)} (در ${toFa(elapsed)} روز)\n` +
    `🔁 تعداد تراکنش‌ها: ${toFa(totals.count)}`;

  if (breakdown.length) {
    const top = breakdown.find((b) => b.name); // highest-spending category that has a name
    if (top) header += `\n🏆 بیشترین هزینه: ${escapeHtml(top.name)} (${formatToman(top.total)})`;
    header += '\n\n<b>تفکیک هزینه‌ها بر اساس دسته</b>';
    for (const b of breakdown) {
      header += `\n• ${escapeHtml(b.name || 'بدون دسته')}: ${formatToman(b.total)} (${percent(b.total, totals.expense)})`;
    }
  }

  if (prevTotals.count > 0) {
    const lines = [
      compare('هزینه', totals.expense, prevTotals.expense, 'بیشتر', 'کمتر'),
      compare('درآمد', totals.income, prevTotals.income, 'بیشتر', 'کمتر'),
    ].filter(Boolean);
    if (lines.length) header += `\n\n<b>مقایسه با ${prevRange.label}</b>\n${lines.join('\n')}`;
  }

  const res = assemble(header, 'فهرست تراکنش‌ها', list.map((t) => txLine(t, tz, { withDate: true, withTime: false })), maxLen);
  return { ...res, range };
}
