export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const BOT_TOKEN = process.env.BOT_TOKEN;
  if (!BOT_TOKEN) return res.status(200).json({ ok: true, note: "BOT_TOKEN not set" });

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

  const send = async (chatId, text, extra = {}) => {
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, ...extra })
    });
  };

  const handleResetPassword = async (chatId, email) => {
    if (!email) {
      await send(chatId, "Format: /reset emailkamu@gmail.com");
      return;
    }
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      await send(chatId, "Server belum siap.");
      return;
    }

    const uRes = await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(email)}&select=*`, {
      headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` }
    });
    const users = await uRes.json().catch(() => null);
    if (!uRes.ok || !Array.isArray(users) || !users.length) {
      await send(chatId, "Email tidak terdaftar.");
      return;
    }
    const u = users[0];

    if (u.telegram_id && String(u.telegram_id) !== String(chatId)) {
      await send(chatId, "Email ini terikat ke akun Telegram lain. Reset hanya bisa dari Telegram yang sama.");
      return;
    }

    if (u.reset_expires_at && new Date(u.reset_expires_at).getTime() < Date.now()) {
      await send(chatId, "Link reset expired. Klik Forgot password di web lagi.");
      return;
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
      await send(chatId, "Gagal reset password. Coba lagi.");
      return;
    }

    await send(chatId, `🔐 Password baru kamu:\n\n${newPass}\n\nLogin pake password ini. Segera ganti setelah masuk.`, {
      reply_markup: { inline_keyboard: [[ { text: "📋 Copy Password", copy_text: { text: newPass } } ]] }
    });
  };

  try {
    const update = req.body;
    const msg = update?.message;
    if (!msg) return res.status(200).json({ ok: true });
    const chatId = msg.chat?.id;
    const text = msg.text || "";
    if (!chatId) return res.status(200).json({ ok: true });

    if (text.startsWith("/start")) {
      const parts = text.split(" ").slice(1);
      const payload = parts[0] || null;

      if (payload && payload.startsWith("reset_")) {
        const email = decodeURIComponent(payload.slice(6)).trim().toLowerCase();
        await handleResetPassword(chatId, email);
        return res.status(200).json({ ok: true });
      }

      const key = payload || null;

      if (key && SUPABASE_URL && SUPABASE_KEY) {
        const check = await fetch(`${SUPABASE_URL}/rest/v1/users?telegram_id=eq.${chatId}&select=id`, {
          headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` }
        }).then(r => r.json()).catch(() => []);

        if (Array.isArray(check) && check.length) {
          await send(chatId, "Akun Telegram ini sudah pernah verifikasi. Satu akun Telegram cuma bisa verifikasi 1 akun web.");
          return res.status(200).json({ ok: true });
        }

        await fetch(`${SUPABASE_URL}/rest/v1/pending_keys?key_code=eq.${encodeURIComponent(key)}`, {
          method: "PATCH",
          headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ telegram_id: String(chatId) })
        }).catch(() => {});
      }

      if (key) {
        await send(chatId, `🔑 Key Verifikasi Kamu\n\n${key}\n\nKlik tombol di bawah buat copy, terus paste ke web.`, {
          reply_markup: { inline_keyboard: [[ { text: "📋 Copy Key", copy_text: { text: key } } ]] }
        });
      } else {
        await send(chatId, "Halo! Buka web XoXo-Gpt, klik Register, ikutin langkah generate key. Bot ini bakal ngirim key lu.\n\nKalau mau reset password, kirim: /reset emailkamu@gmail.com");
      }
      return res.status(200).json({ ok: true });
    }

    if (text.startsWith("/reset")) {
      const parts = text.split(" ").slice(1);
      const email = (parts[0] || "").trim().toLowerCase();
      await handleResetPassword(chatId, email);
      return res.status(200).json({ ok: true });
    }

    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("bot error:", e.message);
    return res.status(200).json({ ok: true });
  }
}
