const BOT_API = "https://api.telegram.org";

// ===== KONFIGURASI BOT =====
const BOT_TOKEN = "8862195551:AAGwu6WNSOEd1DS8gtOUEjDWMjI5ISjjhMU";
const FORCE_CHANNEL = "@YagamiVynex";
const FORCE_LINK = "https://t.me/YagamiVynex";
const ADMIN_CHAT_ID = "7541573765";
const WEB_URL = "https://xoxogpt.dpdns.org";
const WEB_SECRET = "";
// ===========================

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (WEB_SECRET) {
    const got = req.headers["x-telegram-bot-api-secret-token"] || "";
    if (got !== WEB_SECRET) return res.status(401).json({ error: "Unauthorized webhook" });
  }

  const tg = async (method, body) => {
    try {
      const r = await fetch(`${BOT_API}/bot${BOT_TOKEN}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      return await r.json();
    } catch (e) { return { ok: false, description: e.message }; }
  };
  const sendMsg = (chat_id, text, extra = {}) => tg("sendMessage", { chat_id, text, parse_mode: "HTML", ...extra });
  const editMsg = (chat_id, message_id, text, extra = {}) => tg("editMessageText", { chat_id, message_id, text, parse_mode: "HTML", ...extra });
  const answerCb = (id, text = "", alert = false) => tg("answerCallbackQuery", { callback_query_id: id, text, show_alert: alert });

  const sb = async (path, opts = {}) => {
    if (!SUPABASE_URL || !SUPABASE_KEY) return { ok: false, data: null };
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...opts,
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation", ...opts.headers }
    });
    const data = await r.json().catch(() => null);
    return { ok: r.ok, data };
  };

  const saveBotUser = async (chat_id, username, first_name) => {
    await sb("bot_users", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({ chat_id: String(chat_id), username: username || null, first_name: first_name || null, last_seen: new Date().toISOString() })
    });
  };

  const getMember = async (user_id) => {
    const r = await tg("getChatMember", { chat_id: FORCE_CHANNEL, user_id });
    if (!r.ok) return { ok: false, status: "error" };
    const status = r.result?.status || "";
    return { ok: true, joined: ["member","administrator","creator"].includes(status), status };
  };
  const isJoined = async (user_id) => { const m = await getMember(user_id); return m.ok && m.joined; };

  const genCode = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let rnd = "";
    for (let i = 0; i < 8; i++) rnd += chars[Math.floor(Math.random() * chars.length)];
    return `Vyn${rnd}`;
  };

  const genPass = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let rnd = "";
    for (let i = 0; i < 6; i++) rnd += chars[Math.floor(Math.random() * chars.length)];
    return `Y4g4_secrt${rnd}`;
  };

  const notifyAdmin = async (msg) => { if (ADMIN_CHAT_ID) await sendMsg(ADMIN_CHAT_ID, msg, { disable_web_page_preview: true }); };

  const broadcast = async (text, extra = {}) => {
    await sendMsg(FORCE_CHANNEL, text, extra);
    const bu = await sb("bot_users?select=chat_id");
    if (bu.ok && Array.isArray(bu.data)) {
      for (const u of bu.data) {
        await sendMsg(u.chat_id, text, extra);
        await new Promise(r => setTimeout(r, 40));
      }
    }
  };

  const sendKey = async (chat_id, key) => {
    await sendMsg(chat_id, `🔑 <b>Your Verification Key</b>\n\n<code>${key}</code>\n\nTap the key above to copy, then paste it on the web.`, {
      reply_markup: { inline_keyboard: [[{ text: "📋 Copy Key", copy_text: { text: key } }]] }
    });
  };

  const askJoin = async (chat_id, key, message_id = null) => {
    const text = `⚠️ <b>Join Required</b>\n\nBefore verifying, you must join the channel <b>@YagamiVynex</b> first.\n\nOnce joined, click <b>✅ Check Join</b>.`;
    const kb = {
      inline_keyboard: [
        [{ text: "📢 Join Channel", url: FORCE_LINK }],
        [{ text: "✅ Check Join", callback_data: `chkjoin:${key}` }]
      ]
    };
    if (message_id) await editMsg(chat_id, message_id, text, { reply_markup: kb });
    else await sendMsg(chat_id, text, { reply_markup: kb });
  };

  const notifyChannelJoin = async (userLabel) => {
    await sendMsg(FORCE_CHANNEL, `🎉 <b>${userLabel}</b> has joined!\n\nPlease verify your account on the XoXo-Gpt web.`, {
      reply_markup: { inline_keyboard: [[{ text: "🌐 Open XoXo-Gpt Web", url: WEB_URL }]] }
    });
  };

  const handleResetPassword = async (chat_id, email) => {
    if (!email) return sendMsg(chat_id, "Format: <code>/reset your_email@gmail.com</code>");
    const uRes = await sb(`users?email=eq.${encodeURIComponent(email)}&select=*`);
    if (!uRes.ok || !Array.isArray(uRes.data) || !uRes.data.length) return sendMsg(chat_id, "❌ Email not registered.");
    const u = uRes.data[0];
    if (u.telegram_id && String(u.telegram_id) !== String(chat_id)) return sendMsg(chat_id, "⚠️ This email is linked to another Telegram account.");
    if (u.reset_expires_at && new Date(u.reset_expires_at).getTime() < Date.now()) return sendMsg(chat_id, "⏰ Reset link expired. Click <b>Forgot password</b> on the web again.");

    const newPass = genPass();
    const newHash = Buffer.from(newPass + "::xoxo_v17").toString("base64");
    const patch = await sb(`users?id=eq.${u.id}`, { method: "PATCH", body: JSON.stringify({ password_hash: newHash, telegram_id: String(chat_id), reset_token: null, reset_expires_at: null }) });
    if (!patch.ok) return sendMsg(chat_id, "❌ Failed to reset password. Try again.");
    await sendMsg(chat_id, `🔐 <b>Your New Password</b>\n\n<code>${newPass}</code>\n\nUse this password to log in.`, {
      reply_markup: { inline_keyboard: [[{ text: "📋 Copy Password", copy_text: { text: newPass } }]] }
    });
    await notifyAdmin(`🔐 <b>Password Reset</b>\n📧 ${email}\n🆔 Telegram: <code>${chat_id}</code>`);
  };

  const handleStart = async (chat_id, username, payload, message_id = null) => {
    if (!payload) {
      return sendMsg(chat_id, `👋 Hi <b>${username || "there"}</b>!\n\nThis bot verifies your <b>XoXo-Gpt</b> account.\n\n<b>Commands:</b>\n• /start &lt;key&gt; — verify account\n• /reset &lt;email&gt; — reset password\n• /status — check linked account\n• /help — help`, {
        reply_markup: { inline_keyboard: [[{ text: "🌐 Open XoXo-Gpt Web", url: WEB_URL }]] }
      });
    }

    if (payload.startsWith("reset_")) {
      const email = decodeURIComponent(payload.slice(6)).trim().toLowerCase();
      return handleResetPassword(chat_id, email);
    }

    const joined = await isJoined(chat_id);
    if (!joined) return askJoin(chat_id, payload, message_id);

    const key = payload;
    const cekTg = await sb(`users?telegram_id=eq.${chat_id}&select=id`);
    if (cekTg.ok && Array.isArray(cekTg.data) && cekTg.data.length) return sendMsg(chat_id, "⚠️ This Telegram account has already verified.");

    await sb(`pending_keys?key_code=eq.${encodeURIComponent(key)}`, { method: "PATCH", body: JSON.stringify({ telegram_id: String(chat_id) }) });
    await sendKey(chat_id, key);

    const pk = await sb(`pending_keys?key_code=eq.${encodeURIComponent(key)}&select=email,username`);
    let regEmail = "-", regUser = "-";
    if (pk.ok && pk.data?.length) { regEmail = pk.data[0].email || "-"; regUser = pk.data[0].username || "-"; }
    await notifyAdmin(`🔔 <b>New User Verified</b>\n📧 Email: <code>${regEmail}</code>\n👤 Username: <b>${regUser}</b>\n🆔 Telegram: <code>${chat_id}</code>${username ? ` (@${username})` : ""}`);
    await notifyChannelJoin(username ? `@${username}` : `User ${chat_id}`);
  };

  const handleFreeLimit = async (chat_id, args) => {
    if (String(chat_id) !== String(ADMIN_CHAT_ID)) {
      return sendMsg(chat_id, "⛔ Only admin can use this command.");
    }
    const amount = parseInt(args[0] || "10", 10);
    const maxClaim = parseInt(args[1] || "0", 10); // 0 = unlimited
    if (!amount || amount < 1) return sendMsg(chat_id, "Format: <code>/freelimit 10 40</code>");
    if (isNaN(maxClaim) || maxClaim < 0) return sendMsg(chat_id, "max_claim harus 0 (unlimited) atau angka positif.");

    const code = genCode();
    const ins = await sb("redeem_codes", {
      method: "POST",
      body: JSON.stringify({
        code,
        limit_amount: amount,
        max_claim: maxClaim,
        claimed_count: 0,
        created_by: String(chat_id)
      })
    });
    if (!ins.ok) return sendMsg(chat_id, "❌ Gagal bikin kode redeem.");

    const maxLabel = maxClaim > 0 ? `maks ${maxClaim} user` : "unlimited";
    const broadcastText = `🎁 <b>NEW REDEEM CODE!</b>\n\n<code>${code}</code>\n\nLimit bonus: <b>+${amount} chat</b>\nKuota: <b>${maxLabel}</b>\nCara pakai: buka web → Redeem Code → masukin kode.`;
    await broadcast(broadcastText, {
      reply_markup: { inline_keyboard: [[{ text: "🌐 Redeem di Web", url: WEB_URL }]] }
    });
    await sendMsg(chat_id, `✅ Kode dibuat & dibroadcast:\n<code>${code}</code>\n+${amount} limit · ${maxLabel}`);
  };

  try {
    const update = req.body;
    if (!update) return res.status(200).json({ ok: true });

    if (update.callback_query) {
      const cq = update.callback_query;
      const chat_id = cq.message?.chat?.id;
      const message_id = cq.message?.message_id;
      const username = cq.from?.username || "";
      const data = cq.data || "";
      if (data.startsWith("chkjoin:")) {
        const key = data.slice(8);
        const joined = await isJoined(chat_id);
        if (joined) {
          await answerCb(cq.id, "✅ You have joined! Continuing...", false);
          await editMsg(chat_id, message_id, "✅ <b>Thanks for joining!</b>\n\nContinuing key verification...");
          await handleStart(chat_id, username, key, null);
        } else {
          await answerCb(cq.id, "❌ You haven't joined the channel yet.", true);
        }
      }
      return res.status(200).json({ ok: true });
    }

    const msg = update.message;
    if (!msg) return res.status(200).json({ ok: true });
    const chat_id = msg.chat?.id;
    const username = msg.from?.username || msg.from?.first_name || "";
    const text = msg.text || "";
    if (!chat_id) return res.status(200).json({ ok: true });

    await saveBotUser(chat_id, msg.from?.username || null, msg.from?.first_name || null);

    if (text.startsWith("/start")) {
      const parts = text.split(" ").slice(1);
      await handleStart(chat_id, username, parts[0] || null, null);
      return res.status(200).json({ ok: true });
    }
    if (text.startsWith("/reset")) {
      const parts = text.split(" ").slice(1);
      await handleResetPassword(chat_id, (parts[0] || "").trim().toLowerCase());
      return res.status(200).json({ ok: true });
    }
    if (text.startsWith("/freelimit")) {
      const parts = text.split(" ").slice(1);
      await handleFreeLimit(chat_id, parts);
      return res.status(200).json({ ok: true });
    }
    if (text.startsWith("/help")) {
      await sendMsg(chat_id, `📖 <b>XoXo-Gpt Bot Help</b>\n\n<b>Commands:</b>\n• /start &lt;key&gt; — verify account\n• /reset &lt;email&gt; — reset password\n• /status — check linked account\n• /help — this help\n• /freelimit &lt;jumlah&gt; &lt;max_claim&gt; — (admin) generate redeem code & broadcast\n\n<b>Channel:</b> @YagamiVynex`, {
        reply_markup: { inline_keyboard: [[{ text: "🌐 Open Web", url: WEB_URL }]] }
      });
      return res.status(200).json({ ok: true });
    }
    if (text.startsWith("/status")) {
      const tgCek = await sb(`users?telegram_id=eq.${chat_id}&select=email,username,plan`);
      if (tgCek.ok && tgCek.data?.length) {
        const u = tgCek.data[0];
        await sendMsg(chat_id, `✅ <b>Linked Account</b>\n📧 Email: <code>${u.email}</code>\n👤 Username: <b>${u.username}</b>\n🎫 Plan: <b>${u.plan || "FREE"}</b>`);
      } else {
        await sendMsg(chat_id, "❌ No web account linked to this Telegram yet.");
      }
      return res.status(200).json({ ok: true });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("bot error:", e.message);
    return res.status(200).json({ ok: true });
  }
}
