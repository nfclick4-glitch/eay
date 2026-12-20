export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const BOT_TOKEN = process.env.BOT_TOKEN;
  if (!BOT_TOKEN) return res.status(200).json({ ok: true, note: "BOT_TOKEN not set" });

  try {
    const update = req.body;
    const msg = update?.message;
    if (!msg) return res.status(200).json({ ok: true });
    const chatId = msg.chat?.id;
    const text = msg.text || "";
    if (!chatId) return res.status(200).json({ ok: true });

    if (text.startsWith("/start")) {
      const parts = text.split(" ").slice(1);
      const key = parts[0] || null;
      if (key) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: `🔑 Key Verifikasi Kamu\n\n${key}\n\nKlik tombol di bawah buat copy, terus paste ke web.`,
            reply_markup: { inline_keyboard: [[ { text: "📋 Copy Key", copy_text: { text: key } } ]] }
          })
        });
      } else {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: "Halo! Buka web XoXo-Gpt, klik Register, ikutin langkah generate key. Bot ini bakal ngirim key lu."
          })
        });
      }
    }
    return res.status(200).json({ ok: true });
  } catch (e) { return res.status(200).json({ ok: true }); }
}
