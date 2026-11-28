// Amount parser. Every amount is TOMAN (never Rial), stored as an integer.
import { normalizeDigits } from './format.js';

export const MAX_AMOUNT = 1_000_000_000_000;

const UNIT_VALUES = { 'هزار': 1e3, 'میلیون': 1e6, 'ملیون': 1e6, 'میلیارد': 1e9 };
const WORD_VALUES = { 'یک': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5, 'شش': 6, 'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10 };
const UNIT = 'هزار|میلیون|ملیون|میلیارد';
const CUR = 'تومان|تومن|تومنی|ت';
const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;

const STRICT_NUM = new RegExp(String.raw`^([+-])?\s*(${NUM})\s*(${UNIT})?\s*(?:${CUR})?$`);
const STRICT_WORD = new RegExp(
  String.raw`^(${Object.keys(WORD_VALUES).join('|')})(\s*و\s*نیم)?\s*(${UNIT})\s*(?:${CUR})?$`,
);
const QUICK_PREFIX = new RegExp(
  String.raw`^([+-])?\s*(${NUM})(?:\s*(${UNIT})(?=\s|$))?(?:\s*(?:${CUR})(?=\s|$))?(?=\s|$)\s*([\s\S]*)$`,
);
const QUICK_SUFFIX = new RegExp(
  String.raw`^([\s\S]*?\S)\s+(${NUM})(?:\s*(${UNIT}))?(?:\s*(?:${CUR}))?$`,
);

function prep(s) {
  return normalizeDigits(s)
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')
    .replace(/(\d)،(?=\d{3})/g, '$1,');
}

function toValue(numStr, unit) {
  const raw = numStr.replace(/,/g, '');
  if (raw.replace('.', '').length > 15) return { error: 'too_big' };
  const n = Number(raw);
  if (!Number.isFinite(n)) return { error: 'invalid' };
  const exact = n * (unit ? UNIT_VALUES[unit] : 1);
  const value = Math.round(exact);
  if (Math.abs(exact - value) > 1e-6) return { error: 'fraction' };
  return { value, hasUnit: Boolean(unit) };
}

function finish(r, allowZero) {
  if (r.error) return { ok: false, reason: r.error };
  if (r.value === 0 && !allowZero) return { ok: false, reason: 'zero' };
  if (r.value > MAX_AMOUNT) return { ok: false, reason: 'too_big' };
  // "100" with no unit is 100 Toman, but it's suspicious, so callers may confirm it.
  return { ok: true, value: r.value, ambiguous: !r.hasUnit && r.value > 0 && r.value < 1000 };
}

/** The whole text must be an amount. */
export function parseAmount(input, { allowZero = false } = {}) {
  const t = prep(input).trim();
  if (!t) return { ok: false, reason: 'empty' };

  let m = t.match(STRICT_NUM);
  if (m) {
    if (m[1] === '-') return { ok: false, reason: 'negative' };
    return finish(toValue(m[2], m[3]), allowZero);
  }
  m = t.match(STRICT_WORD);
  if (m) {
    const n = WORD_VALUES[m[1]] + (m[2] ? 0.5 : 0);
    return finish({ value: Math.round(n * UNIT_VALUES[m[3]]), hasUnit: true }, allowZero);
  }
  return { ok: false, reason: 'invalid' };
}

/**
 * Quick entry: "250 هزار ناهار", "ناهار 250 هزار", "+2 میلیون حقوق".
 * Returns null (not an amount message), {error}, or
 * {type, value, ambiguous, description}.
 */
export function parseQuick(text) {
  const t = prep(text).trim();
  if (!t) return null;

  let m = t.match(QUICK_PREFIX);
  if (m) {
    const r = finish(toValue(m[2], m[3]), false);
    if (!r.ok) return { error: r.reason };
    return {
      type: m[1] === '+' ? 'income' : 'expense',
      value: r.value,
      ambiguous: r.ambiguous,
      description: (m[4] || '').trim(),
    };
  }
  m = t.match(QUICK_SUFFIX);
  if (m) {
    const r = finish(toValue(m[2], m[3]), false);
    if (!r.ok) return { error: r.reason };
    return { type: 'expense', value: r.value, ambiguous: r.ambiguous, description: m[1].trim() };
  }
  return null;
}
