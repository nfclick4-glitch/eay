import { verifyToken } from "../lib/auth.js";
export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Unauthorized" });
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/users?id=eq.${payload.id}&select=id,email,username,plan,telegram_id,quota_limit,quota_used,quota_date`, {
      headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` }
    });
    const data = await r.json();
    if (!r.ok || !data?.length) return res.status(401).json({ error: "User tidak ditemukan." });
    return res.status(200).json({ user: data[0] });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
