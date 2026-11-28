// Settings, opening balance, onboarding finish, and category management.
import { formatToman, escapeHtml, toFa, clampText } from './format.js';
import { localDate, localTime } from './dates.js';
import { parseAmount } from './amount.js';
import { btn, inline, chunk, toInt, CANCEL_ROW, mainKeyboard } from './keyboards.js';
import {
  getSettings, updateSettings, setState, clearState, getBalance, setOpeningBalance, completeOnboarding,
  listCategories, getCategory, addCategory, renameCategory, archiveCategory,
} from './db.js';

export const TIMEZONES = [
  ['Asia/Tehran', '🇮🇷 تهران'],
  ['Asia/Kabul', '🇦🇫 کابل'],
  ['Europe/Istanbul', '🇹🇷 استانبول'],
  ['Asia/Dubai', '🇦🇪 دبی'],
  ['Europe/Berlin', '🇩🇪 اروپای مرکزی (برلین)'],
  ['Europe/London', '🇬🇧 لندن'],
  ['America/New_York', '🇺🇸 نیویورک'],
];
const tzLabel = (tz) => TIMEZONES.find(([id]) => id === tz)?.[1] ?? tz;

/* ---------------- opening balance / onboarding ---------------- */

export const WELCOME = (name) =>
  `سلام ${escapeHtml(name || '')} 🐾\nبه <b>پولیتو</b> خوش اومدی!\n\n` +
  'من کمکت می‌کنم خرج و دخلت رو تو چند ثانیه ثبت کنی، بدون دفتر و کاغذ.\n\n' +
  '💰 اول بگو <b>الان چقدر پول داری؟</b> (به تومان)\n' +
  'مثال: <code>2 میلیون</code> یا <code>250 هزار</code> یا <code>0</code>';

export async function applyOpeningBalance(ctx, amount) {
  const { env, user } = ctx;
  if (!user.onboarded) {
    await completeOnboarding(env, user.id, amount);
    return ctx.reply(
      `✅ موجودی اولیه‌ات ثبت شد: <b>${formatToman(amount)}</b>\n\nحالا آماده‌ایم! 🎉\n\n` +
      '⚡️ <b>ثبت سریع:</b> مبلغ و دلیل رو تو یه پیام بنویس:\n' +
      '<code>250 هزار ناهار</code>  ← هزینه\n<code>+2 میلیون حقوق</code>  ← درآمد\n\n' +
      'یا از دکمه‌های پایین استفاده کن 👇',
      mainKeyboard(),
    );
  }
  await setOpeningBalance(env, user.id, amount);
  await clearState(env, user.id);
  const balance = await getBalance(env, user.id);
  return ctx.reply(
    `✅ موجودی اولیه شد <b>${formatToman(amount)}</b>.\nتراکنش‌های قبلی دست‌نخورده موندن.\nموجودی فعلی: <b>${formatToman(balance)}</b>`,
    mainKeyboard(),
  );
}

export async function handleOpeningText(ctx, text) {
  const r = parseAmount(text, { allowZero: true });
  if (!r.ok) {
    return ctx.reply('مبلغ رو متوجه نشدم 🤔 مثال: <code>2 میلیون</code> یا <code>250 هزار</code> یا <code>0</code>', inline([CANCEL_ROW]));
  }
  if (r.ambiguous) {
    await setState(ctx.env, ctx.user.id, 'amb', { type: 'opening', value: r.value });
    return ctx.reply('منظورت کدوم بود؟ 🤔', inline([
      [btn(formatToman(r.value), 'amb:1')],
      [btn(formatToman(r.value * 1000), 'amb:1000')],
      CANCEL_ROW,
    ]));
  }
  return applyOpeningBalance(ctx, r.value);
}

/* ---------------- settings screen ---------------- */

export async function showSettings(ctx) {
  const s = await getSettings(ctx.env, ctx.user.id);
  const on = (v) => (v ? 'روشن ✅' : 'خاموش ⬜️');
  const text =
    '⚙️ <b>تنظیمات</b>\n\n' +
    `🔔 گزارش روزانه خودکار: ${on(s.daily_report_enabled)}\n` +
    `⏰ ساعت ارسال گزارش: ${toFa(s.daily_report_time)}\n` +
    `🌍 منطقه زمانی: ${tzLabel(s.timezone)}\n` +
    `🧮 موجودی منفی: ${on(s.allow_negative_balance)}`;
  return ctx.edit(text, inline([
    [btn(`🔔 گزارش روزانه: ${s.daily_report_enabled ? 'خاموش کن' : 'روشن کن'}`, 's:rep')],
    [btn('⏰ تغییر ساعت گزارش', 's:time'), btn('🌍 منطقه زمانی', 's:tz')],
    [btn(`🧮 موجودی منفی: ${s.allow_negative_balance ? 'خاموش کن' : 'روشن کن'}`, 's:neg')],
    [btn('💰 ویرایش موجودی اولیه', 's:open')],
    [btn('🏷 مدیریت دسته‌ها', 'cm:menu')],
  ]));
}

/** After changing time / timezone / enabling, avoid an immediate "late" report for today. */
async function reschedule(env, userId, s, patch) {
  const m = { enabled: s.daily_report_enabled, time: s.daily_report_time, tz: s.timezone, ...patch };
  const today = localDate(m.tz);
  let last = s.last_report_date;
  if (localTime(m.tz) >= m.time) last = today;
  else if (last !== today) last = null;
  await updateSettings(env, userId, {
    daily_report_enabled: m.enabled ? 1 : 0, daily_report_time: m.time, timezone: m.tz, last_report_date: last,
  });
}

export async function handleSettingsCallback(ctx, key, args) {
  const { env, user } = ctx;
  const s = await getSettings(env, user.id);

  if (key === 's') {
    switch (args[0]) {
      case 'menu': break;
      case 'rep': await reschedule(env, user.id, s, { enabled: !s.daily_report_enabled }); break;
      case 'neg': await updateSettings(env, user.id, { allow_negative_balance: s.allow_negative_balance ? 0 : 1 }); break;
      case 'open':
        await setState(env, user.id, 'set:opening', {});
        return ctx.edit(
          `💰 <b>ویرایش موجودی اولیه</b>\nموجودی اولیه فعلی‌ات رو با مبلغ جدید عوض می‌کنم؛ تراکنش‌هات دست‌نخورده می‌مونن.\n\nمبلغ جدید (به تومان):`,
          inline([CANCEL_ROW]),
        );
      case 'time': {
        const rows = chunk(Array.from({ length: 24 }, (_, h) => {
          const hh = String(h).padStart(2, '0');
          return btn(toFa(hh), `sh:${hh}`);
        }), 6);
        rows.push([btn('⬅️ برگشت', 's:menu')]);
        return ctx.edit('⏰ ساعت ارسال گزارش روزانه رو انتخاب کن:', inline(rows));
      }
      case 'tz':
        return ctx.edit('🌍 منطقه زمانی رو انتخاب کن:', inline([
          ...TIMEZONES.map(([, label], i) => [btn(label, `stz:${i}`)]),
          [btn('⬅️ برگشت', 's:menu')],
        ]));
      default: return null;
    }
    return showSettings(ctx);
  }

  if (key === 'sh') {
    const hh = args[0];
    if (!/^\d{2}$/.test(hh) || Number(hh) > 23) return null;
    return ctx.edit(`⏰ دقیقه رو انتخاب کن (ساعت ${toFa(hh)}):`, inline([
      ['00', '15', '30', '45'].map((mm) => btn(toFa(`${hh}:${mm}`), `sm:${hh}:${mm}`)),
      [btn('⬅️ برگشت', 's:time')],
    ]));
  }

  if (key === 'sm') {
    const time = `${args[0]}:${args[1]}`;
    if (!/^([01]\d|2[0-3]):(00|15|30|45)$/.test(time)) return null;
    await reschedule(env, user.id, s, { time });
    return showSettings(ctx);
  }

  if (key === 'stz') {
    const i = toInt(args[0]);
    if (i === null || !TIMEZONES[i]) return null;
    await reschedule(env, user.id, s, { tz: TIMEZONES[i][0] });
    return showSettings(ctx);
  }
  return null;
}

/* ---------------- categories ---------------- */

const typeLabel = (type) => (type === 'expense' ? '🔴 هزینه' : '🟢 درآمد');
const isType = (t) => t === 'expense' || t === 'income';

export function showCategoryMenu(ctx) {
  return ctx.edit('🏷 <b>مدیریت دسته‌ها</b>\nکدوم نوع؟', inline([
    [btn('🔴 دسته‌های هزینه', 'cm:l:expense')],
    [btn('🟢 دسته‌های درآمد', 'cm:l:income')],
    [btn('⬅️ تنظیمات', 's:menu')],
  ]));
}

async function showCategoryList(ctx, type) {
  const cats = await listCategories(ctx.env, ctx.user.id, type);
  const rows = chunk(cats.map((c) => btn(c.name, `cm:v:${c.id}`)), 2);
  rows.push([btn('➕ دسته جدید', `cm:add:${type}`)], [btn('⬅️ برگشت', 'cm:menu')]);
  return ctx.edit(`🏷 <b>دسته‌های ${typeLabel(type)}</b>\nروی یکی بزن تا ویرایش یا حذفش کنی:`, inline(rows));
}

export async function handleCategoryCallback(ctx, args) {
  const { env, user } = ctx;
  const [action, arg] = args;

  if (action === 'menu') return showCategoryMenu(ctx);
  if (action === 'l' && isType(arg)) return showCategoryList(ctx, arg);

  if (action === 'add' && isType(arg)) {
    await setState(env, user.id, 'cat:add', { type: arg });
    return ctx.edit(`➕ اسم دسته جدید (${typeLabel(arg)}) رو بنویس:`, inline([CANCEL_ROW]));
  }

  const id = toInt(arg);
  const cat = id ? await getCategory(env, user.id, id) : null;
  if (!cat || cat.archived) return ctx.edit('این دسته پیدا نشد.', inline([[btn('⬅️ برگشت', 'cm:menu')]]));

  switch (action) {
    case 'v':
      return ctx.edit(`🏷 <b>${escapeHtml(cat.name)}</b>\nنوع: ${typeLabel(cat.type)}`, inline([
        [btn('✏️ تغییر اسم', `cm:ren:${id}`), btn('🗑 حذف', `cm:del:${id}`)],
        [btn('⬅️ برگشت', `cm:l:${cat.type}`)],
      ]));
    case 'ren':
      await setState(env, user.id, 'cat:rename', { id });
      return ctx.edit(`✏️ اسم جدید برای «${escapeHtml(cat.name)}» رو بنویس:`, inline([CANCEL_ROW]));
    case 'del':
      return ctx.edit(
        `🗑 دسته «${escapeHtml(cat.name)}» حذف بشه؟\nتراکنش‌های قبلی دست‌نخورده می‌مونن و اسم این دسته رو نگه می‌دارن.`,
        inline([[btn('✅ بله، حذف کن', `cm:dok:${id}`), btn('❌ نه', `cm:v:${id}`)]]),
      );
    case 'dok':
      await archiveCategory(env, user.id, id);
      return showCategoryList(ctx, cat.type);
    default:
      return null;
  }
}

function cleanName(text) {
  const name = clampText(text, 30);
  return name && !name.startsWith('/') ? name : null;
}

export async function handleCategoryAddText(ctx, st, text) {
  const name = cleanName(text);
  if (!name) return ctx.reply('اسم معتبر بنویس (حداکثر ۳۰ حرف).', inline([CANCEL_ROW]));
  await addCategory(ctx.env, ctx.user.id, st.data.type, name);
  await clearState(ctx.env, ctx.user.id);
  await ctx.reply(`✅ دسته «${escapeHtml(name)}» اضافه شد.`);
  return showCategoryList(ctx, st.data.type);
}

export async function handleCategoryRenameText(ctx, st, text) {
  const name = cleanName(text);
  if (!name) return ctx.reply('اسم معتبر بنویس (حداکثر ۳۰ حرف).', inline([CANCEL_ROW]));
  const ok = await renameCategory(ctx.env, ctx.user.id, st.data.id, name);
  if (!ok) return ctx.reply('این اسم قبلاً استفاده شده یا دسته پیدا نشد. یه اسم دیگه بنویس:', inline([CANCEL_ROW]));
  await clearState(ctx.env, ctx.user.id);
  const cat = await getCategory(ctx.env, ctx.user.id, st.data.id);
  await ctx.reply(`✅ اسم دسته شد «${escapeHtml(name)}».`);
  return showCategoryList(ctx, cat.type);
}
