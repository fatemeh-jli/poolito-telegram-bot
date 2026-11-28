// Poolito — entry point. Same deployment as before: Telegram webhook at POST /webhook.
import { handleUpdate } from './src/router.js';
import { claimUpdate } from './src/db.js';
import { runScheduled } from './src/scheduled.js';
import { sendMessage } from './src/telegram.js';

async function processUpdate(env, update) {
  if (!update || typeof update.update_id !== 'number') return;
  try {
    // Telegram can deliver the same update twice; only the first delivery is processed.
    if (!(await claimUpdate(env, update.update_id))) return;
    await handleUpdate(env, update);
  } catch (err) {
    console.error('update failed:', err?.message); // never log secrets / tokens
    const chatId = update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
    if (chatId) {
      // Be honest with the user: do not pretend anything was saved.
      await sendMessage(env, chatId, '⚠️ یه خطا پیش اومد و کارت ثبت نشد. لطفاً دوباره امتحان کن.').catch(() => {});
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET') return new Response('Poolito bot is alive 🐾');

    if (request.method === 'POST' && url.pathname === '/webhook') {
      const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
      if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) {
        return new Response('Unauthorized', { status: 401 });
      }
      let update;
      try { update = await request.json(); } catch { return new Response('Bad Request', { status: 400 }); }
      await processUpdate(env, update);
      return new Response('OK');
    }

    return new Response('Not found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduled(env));
  },
};
