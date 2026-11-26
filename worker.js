
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Health check
    if (request.method === "GET") {
      return new Response("Poolito bot is alive 🐾");
    }

    // Telegram webhook
    if (request.method === "POST" && url.pathname === "/webhook") {
      const secret = request.headers.get(
        "X-Telegram-Bot-Api-Secret-Token"
      );

      if (secret !== env.WEBHOOK_SECRET) {
        return new Response("Unauthorized", { status: 401 });
      }

      const update = await request.json();
      const message = update.message;

      if (!message || !message.text) {
        return new Response("OK");
      }

      const chatId = message.chat.id;
      const text = message.text.trim();
      let reply;

      if (text === "/start") {
        reply = `سلام ${message.from?.first_name || ""} 🐾
به پولیتو خوش اومدی!`;
      } else if (text === "/help") {
        reply = "دستورات ربات:\n/start - شروع\n/help - راهنما\n/ping - تست";
      } else if (text === "/ping") {
        reply = "Pong! 🏓";
      } else if (text.toLowerCase().includes("سلام") || text.toLowerCase().includes("hello")) {
        reply = "علیک سلام 😊";
      } else if (text.toLowerCase().includes("how are you") || text.includes("چطوری")) {
        reply = "مرسی خوبم! تو چطوری؟";
      } else if (text.toLowerCase().includes("i love coding")) {
        reply = "عالی! پس جای درستی اومدی 💻";
      } else {
        reply = "متأسفانه متوجه نشدم 🤔";
      }

      await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: reply,
        }),
      });

      return new Response("OK");
    }

    return new Response("Not found", { status: 404 });
  },
};
