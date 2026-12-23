import { signToken } from "../lib/auth.js";
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  let { email, username, password } = req.body || {};
  email = (email || "").trim().toLowerCase();
  username = (username || "").trim();
  if (!email || !username || !password) return res.status(400).json({ error: "Semua field wajib." });
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) return res.status(500).json({ error: "Supabase not configured." });
  try {
    const passwordHash = Buffer.from(password + "::xoxo_v17").toString("base64");
    const r = await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(email)}&username=eq.${encodeURIComponent(username)}&password_hash=eq.${encodeURIComponent(passwordHash)}&verified=eq.true&select=*`, {
      headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` }
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(data) || !data.length) return res.status(401).json({ error: "Email, username, atau password salah / akun belum diverifikasi." });
    const u = data[0];
    const token = signToken({ id: u.id, email: u.email, username: u.username });
    return res.status(200).json({ success: true, token, user: { id: u.id, email: u.email, username: u.username, plan: u.plan } });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
