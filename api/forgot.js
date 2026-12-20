export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  let { email } = req.body || {};
  email = (email || "").trim().toLowerCase();
  if (!email) return res.status(400).json({ error: "Email wajib diisi." });
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) return res.status(500).json({ error: "Supabase not configured." });
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(email)}&select=id,email,telegram_id`, {
      headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` }
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(data) || !data.length) return res.status(404).json({ error: "Email tidak terdaftar." });
    const token = Buffer.from(email + "::" + Date.now()).toString("base64url").slice(0, 24);
    await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(email)}`, {
      method: "PATCH",
      headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ reset_token: token, reset_expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString() })
    });
    return res.status(200).json({ success: true, message: "Buka bot Telegram Cekiotpx_bot lalu kirim /reset " + email });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
