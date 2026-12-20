export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const BOT_TOKEN = process.env.BOT_TOKEN;
  if (!BOT_TOKEN) return res.status(200).json({ ok: true, note: "BOT_TOKEN not set" });
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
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
      if (key && SUPABASE_URL && SUPABASE_KEY) {
        const check = await fetch(`${SUPABASE_URL}/rest/v1/users?telegram_id=eq.${chatId}&select=id`, {
          headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` }
        }).then(r => r.json()).catch(() => []);
        if (Array.isArray(check) && check.length) {
          await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text: "Akun Telegram ini sudah pernah verifikasi. Satu akun Telegram cuma bisa verifikasi 1 akun web." })
          });
          return res.status(200).json({ ok: true });
        }
        await fetch(`${SUPABASE_URL}/rest/v1/pending_keys?key_code=eq.${encodeURIComponent(key)}`, {
          method: "PATCH",
          headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ telegram_id: String(chatId) })
        }).catch(() => {});
      }
      if (key) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: `🔑 Key Verifikasi Kamu\n\n${key}\n\nKlik tombol di bawah buat copy, terus paste ke web.`,
            reply_markup: { inline_keyboard: [[ { text: "📋 Copy Key", copy_text: { text: key } } ]] }
          })
        });
      } else {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: "Halo! Buka web XoXo-Gpt, klik Register, ikutin langkah generate key. Bot ini bakal ngirim key lu.\n\nKalau mau reset password, kirim: /reset emailkamu@gmail.com"
          })
        });
      }
      return res.status(200).json({ ok: true });
    }

    if (text.startsWith("/reset")) {
      const parts = text.split(" ").slice(1);
      const email = (parts[0] || "").trim().toLowerCase();
      if (!email) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: "Format: /reset emailkamu@gmail.com" })
        });
        return res.status(200).json({ ok: true });
      }
      if (!SUPABASE_URL || !SUPABASE_KEY) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: "Server belum siap." })
        });
        return res.status(200).json({ ok: true });
      }
      const uRes = await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(email)}&select=*`, {
        headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` }
      });
      const users = await uRes.json().catch(() => null);
      if (!uRes.ok || !Array.isArray(users) || !users.length) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: "Email tidak terdaftar." })
        });
        return res.status(200).json({ ok: true });
      }
      const u = users[0];
      if (u.telegram_id && String(u.telegram_id) !== String(chatId)) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: "Email ini terikat ke akun Telegram lain. Reset hanya bisa dari Telegram yang sama." })
        });
        return res.status(200).json({ ok: true });
      }
      if (u.reset_expires_at && new Date(u.reset_expires_at).getTime() < Date.now()) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: "Link reset expired. Klik Forgot password di web lagi." })
        });
        return res.status(200).json({ ok: true });
      }
      const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      let rnd = "";
      for (let i = 0; i < 6; i++) rnd += chars[Math.floor(Math.random() * chars.length)];
      const newPass = `Y4g4_secrt${rnd}`;
      const newHash = Buffer.from(newPass + "::xoxo_v17").toString("base64");
      const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/users?id=eq.${u.id}`, {
        method: "PATCH",
        headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ password_hash: newHash, telegram_id: String(chatId), reset_token: null, reset_expires_at: null })
      });
      if (!patchRes.ok) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: "Gagal reset password. Coba lagi." })
        });
        return res.status(200).json({ ok: true });
      }
      await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: `🔐 Password baru kamu:\n\n${newPass}\n\nLogin pake password ini. Segera ganti setelah masuk.`,
          reply_markup: { inline_keyboard: [[ { text: "📋 Copy Password", copy_text: { text: newPass } } ]] }
        })
      });
      return res.status(200).json({ ok: true });
    }
    return res.status(200).json({ ok: true });
  } catch (e) { return res.status(200).json({ ok: true }); }
}
