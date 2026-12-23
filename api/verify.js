import { signToken } from "../lib/auth.js";
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const { email, key } = req.body || {};
  if (!email || !key) return res.status(400).json({ error: "Email & key wajib." });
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
    const pk = await sb(`pending_keys?email=eq.${encodeURIComponent(email)}&key_code=eq.${encodeURIComponent(key)}&verified=eq.false&select=*`);
    if (!pk.ok || !Array.isArray(pk.data) || !pk.data.length) return res.status(400).json({ error: "Key salah atau udah dipakai." });
    const p = pk.data[0];
    if (new Date(p.expires_at).getTime() < Date.now()) {
      await sb(`pending_keys?id=eq.${p.id}`, { method: "DELETE" });
      return res.status(400).json({ error: "Key expired. Register ulang." });
    }
    if (p.telegram_id) {
      const tgCheck = await sb(`users?telegram_id=eq.${encodeURIComponent(p.telegram_id)}&select=id`);
      if (tgCheck.ok && tgCheck.data?.length) {
        return res.status(409).json({ error: "Telegram ini sudah dipakai akun lain. 1 Telegram cuma 1 akun." });
      }
    }
    const insU = await sb("users", { method: "POST", body: JSON.stringify({ email: p.email, username: p.username, password_hash: p.password_hash, plan: "FREE", verified: true, telegram_id: p.telegram_id || null }) });
    if (!insU.ok) { console.error("insert users:", insU.data); return res.status(500).json({ error: "Gagal bikin akun." }); }
    await sb(`pending_keys?id=eq.${p.id}`, { method: "DELETE" });
    const u = insU.data?.[0];
    const token = signToken({ id: u.id, email: u.email, username: u.username });
    return res.status(200).json({ success: true, token, user: { id: u.id, email: u.email, username: u.username, plan: u.plan || "FREE" } });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
