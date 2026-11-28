// Keyboards and menu labels.

export const MENU = {
  balance: '💰 موجودی من',
  expense: '➖ ثبت هزینه',
  income: '➕ ثبت درآمد',
  daily: '📊 گزارش روزانه',
  monthly: '📅 گزارش ماهانه',
  recent: '🧾 تراکنش‌های اخیر',
  settings: '⚙️ تنظیمات',
};

/** Normalizes text for comparison (ignores ZWNJ and extra spaces). */
export const norm = (s) => String(s ?? '').replace(/[\u200c\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();

export function mainKeyboard() {
  return {
    reply_markup: {
      keyboard: [
        [MENU.expense, MENU.income],
        [MENU.balance],
        [MENU.daily, MENU.monthly],
        [MENU.recent, MENU.settings],
      ],
      resize_keyboard: true,
      is_persistent: true,
    },
  };
}

export const removeKeyboard = () => ({ reply_markup: { remove_keyboard: true } });
export const btn = (text, data) => ({ text, callback_data: data });
export const inline = (rows) => ({ reply_markup: { inline_keyboard: rows } });
export const CANCEL_ROW = [btn('❌ انصراف', 'cx')];

export function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Safe positive integer from callback data, or null. */
export function toInt(s) {
  if (typeof s !== 'string' || !/^\d{1,12}$/.test(s)) return null;
  return Number(s);
}
