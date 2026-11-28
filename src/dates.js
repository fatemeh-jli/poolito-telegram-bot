// Date helpers. Transactions store a local Gregorian date (YYYY-MM-DD).
// Users see Jalali (Persian) dates; "months" are Jalali months.
import { toFa, normalizeDigits } from './format.js';

export const DEFAULT_TZ = 'Asia/Tehran';

export const JALALI_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

function toObject(formatter, date) {
  const o = {};
  for (const p of formatter.formatToParts(date)) o[p.type] = p.value;
  return o;
}

/** Local date "YYYY-MM-DD" in a timezone. */
export function localDate(tz, date = new Date()) {
  const p = toObject(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }),
    date,
  );
  return `${p.year}-${p.month}-${p.day}`;
}

/** Local time "HH:MM" (24h) in a timezone. */
export function localTime(tz, date = new Date()) {
  const p = toObject(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    date,
  );
  return `${p.hour}:${p.minute}`;
}

const noon = (dateStr) => new Date(`${dateStr}T12:00:00Z`);

export function addDays(dateStr, n) {
  const d = noon(dateStr);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = noon(s);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const JALALI_FMT = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric',
});
const WEEKDAY_FMT = new Intl.DateTimeFormat('fa-IR', { timeZone: 'UTC', weekday: 'long' });

export function jalaliParts(dateStr) {
  const p = toObject(JALALI_FMT, noon(dateStr));
  return { y: parseInt(p.year, 10), m: parseInt(p.month, 10), d: parseInt(p.day, 10) };
}

export function formatJalali(dateStr) {
  const { y, m, d } = jalaliParts(dateStr);
  return `${WEEKDAY_FMT.format(noon(dateStr))} ${toFa(d)} ${JALALI_MONTHS[m - 1]} ${toFa(y)}`;
}

/** "۶ آبان" */
export function formatJalaliShort(dateStr) {
  const { m, d } = jalaliParts(dateStr);
  return `${toFa(d)} ${JALALI_MONTHS[m - 1]}`;
}

/** The Jalali month that contains dateStr, as Gregorian start/end dates. */
export function monthRange(dateStr) {
  const { y, m, d } = jalaliParts(dateStr);
  const start = addDays(dateStr, -(d - 1));
  let len = 29;
  while (len < 31 && jalaliParts(addDays(start, len)).d !== 1) len++;
  return {
    start,
    end: addDays(start, len - 1),
    days: len,
    label: `${JALALI_MONTHS[m - 1]} ${toFa(y)}`,
  };
}

/** "1405/08/06" (Persian or English digits) -> Gregorian "YYYY-MM-DD", or null. */
export function parseJalaliInput(text) {
  const t = normalizeDigits(text).trim();
  const m = t.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 1300 || y > 1700 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dayOfYear = (mo <= 6 ? (mo - 1) * 31 : 186 + (mo - 7) * 30) + d - 1;
  const base = addDays(`${y + 621}-03-21`, dayOfYear);
  for (let k = -3; k <= 3; k++) {
    const c = addDays(base, k);
    const p = jalaliParts(c);
    if (p.y === y && p.m === mo && p.d === d) return c;
  }
  return null;
}

export function formatClock(epochSeconds, tz) {
  return toFa(localTime(tz, new Date(epochSeconds * 1000)));
}
