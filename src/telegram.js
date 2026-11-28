// Thin Telegram Bot API helpers. The bot token is only read from env.BOT_TOKEN
// and is never logged.

export async function tg(env, method, payload) {
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    console.error(`telegram ${method}: network error`);
    return { ok: false, error_code: 0, description: 'network error' };
  }
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!data || !data.ok) {
    const desc = data?.description || '';
    if (!/not modified/i.test(desc)) console.error(`telegram ${method} failed:`, data?.error_code, desc);
    return data || { ok: false, error_code: res.status, description: 'bad response' };
  }
  return data;
}

export const sendMessage = (env, chatId, text, extra = {}) =>
  tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

export const editMessageText = (env, chatId, messageId, text, extra = {}) =>
  tg(env, 'editMessageText', {
    chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra,
  });

export const answerCallbackQuery = (env, id, text) =>
  tg(env, 'answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) });

/** Splits long text on line breaks (Telegram limit is 4096 chars). */
export async function sendLong(env, chatId, text, extra = {}) {
  const LIMIT = 3800;
  const chunks = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if (cur && cur.length + line.length + 1 > LIMIT) { chunks.push(cur); cur = line; }
    else cur = cur ? `${cur}\n${line}` : line;
  }
  if (cur) chunks.push(cur);
  let last = { ok: true };
  for (let i = 0; i < chunks.length; i++) {
    last = await sendMessage(env, chatId, chunks[i], i === chunks.length - 1 ? extra : {});
    if (!last.ok) return last;
  }
  return last;
}
