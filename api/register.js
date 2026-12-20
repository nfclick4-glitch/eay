export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  let { email, username, password } = req.body || {};
  email = (email || "").trim().toLowerCase();
  username = (username || "").trim();
  if (!email || !username || !password) return res.status(400).json({ error: "Semua field wajib diisi." });
  if (password.length < 6) return res.status(400).json({ error: "Password minimal 6 karakter." });
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) return res.status(500).json({ error: "Supabase not configured." });
  const sb = async (path, opts = {}) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...opts,
      headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", "Prefer": "return=representation", ...opts.headers }
    });
    const data = await r.json().catch(() => null);
    return { ok: r.ok, data };
  };
  try {
    const eCheck = await sb(`users?email=eq.${encodeURIComponent(email)}&select=id`);
    if (eCheck.ok && Array.isArray(eCheck.data) && eCheck.data.length) return res.status(409).json({ error: "Email sudah terdaftar. Silakan login." });
    const uCheck = await sb(`users?username=eq.${encodeURIComponent(username)}&select=id`);
    if (uCheck.ok && Array.isArray(uCheck.data) && uCheck.data.length) return res.status(409).json({ error: "Username sudah dipakai." });
    const pCheck = await sb(`pending_keys?email=eq.${encodeURIComponent(email)}&verified=eq.false&select=*`);
    if (pCheck.ok && Array.isArray(pCheck.data) && pCheck.data.length) {
      const p = pCheck.data[0];
      if (new Date(p.expires_at).getTime() > Date.now()) {
        return res.status(200).json({ key_code: p.key_code, expires_at: p.expires_at, existing: true, message: "Pending key masih aktif." });
      }
      await sb(`pending_keys?id=eq.${p.id}`, { method: "DELETE" });
    }
    const randomNum = Math.floor(100000 + Math.random() * 900000);
    const keyCode = `y4gam1${randomNum}`;
    const passwordHash = Buffer.from(password + "::xoxo_v17").toString("base64");
    const ins = await sb("pending_keys", { method: "POST", body: JSON.stringify({ email, username, password_hash: passwordHash, key_code: keyCode }) });
    if (!ins.ok) { console.error("insert pending_keys:", ins.data); return res.status(500).json({ error: "Gagal bikin pending key." }); }
    return res.status(200).json({ key_code: keyCode, expires_at: ins.data?.[0]?.expires_at, message: "Key dibuat. Buka bot Telegram." });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
