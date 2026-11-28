// Formatting helpers: Persian digits, Toman amounts, HTML escaping.

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** 123 -> ۱۲۳ */
export function toFa(value) {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

/** Persian / Arabic-Indic digits -> English digits */
export function normalizeDigits(text) {
  return String(text)
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

export function groupThousands(n) {
  return String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 1900000 -> "۱,۹۰۰,۰۰۰ تومان"  (negative -> "منفی ...") */
export function formatToman(n) {
  const body = `${toFa(groupThousands(n))} تومان`;
  return n < 0 ? `منفی ${body}` : body;
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function percent(part, total) {
  if (!total) return '۰٪';
  return `${toFa(Math.round((part / total) * 100))}٪`;
}

export function truncate(s, max) {
  const chars = Array.from(String(s));
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : String(s);
}

export function clampText(s, max) {
  return Array.from(String(s).trim()).slice(0, max).join('');
}
