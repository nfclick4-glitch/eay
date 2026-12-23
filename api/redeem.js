import { verifyToken } from "../lib/auth.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Unauthorized. Login dulu." });

  const code = String(req.body?.code || "").trim();
  if (!code) return res.status(400).json({ error: "Kode wajib diisi." });

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) return res.status(500).json({ error: "Supabase not configured." });

  const sb = async (path, opts = {}) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...opts,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...opts.headers
      }
    });
    const data = await r.json().catch(() => null);
    return { ok: r.ok, data };
  };

  try {
    const c = await sb(`redeem_codes?code=eq.${encodeURIComponent(code)}&select=*`);
    if (!c.ok || !Array.isArray(c.data) || !c.data.length) return res.status(404).json({ error: "Kode tidak ditemukan." });
    const rc = c.data[0];

    const maxClaim = rc.max_claim || 0;
    const claimed = rc.claimed_count || 0;
    if (maxClaim > 0 && claimed >= maxClaim) {
      return res.status(400).json({ error: "Kode sudah habis (max claim tercapai)." });
    }

    const already = await sb(`redeem_claims?code=eq.${encodeURIComponent(code)}&user_id=eq.${payload.id}&select=id`);
    if (already.ok && Array.isArray(already.data) && already.data.length) {
      return res.status(400).json({ error: "Kamu sudah pernah claim kode ini." });
    }

    const u = await sb(`users?id=eq.${payload.id}&select=*`);
    if (!u.ok || !u.data?.length) return res.status(404).json({ error: "User tidak ditemukan." });

    const newLimit = (u.data[0].quota_limit || 0) + (rc.limit_amount || 10);
    const upd = await sb(`users?id=eq.${payload.id}`, {
      method: "PATCH",
      body: JSON.stringify({ quota_limit: newLimit })
    });
    if (!upd.ok) return res.status(500).json({ error: "Gagal update quota." });

    await sb("redeem_claims", {
      method: "POST",
      body: JSON.stringify({ code, user_id: payload.id, claimed_at: new Date().toISOString() })
    });

    await sb(`redeem_codes?id=eq.${rc.id}`, {
      method: "PATCH",
      body: JSON.stringify({ claimed_count: claimed + 1 })
    });

    return res.status(200).json({
      success: true,
      message: `+${rc.limit_amount} limit ditambahkan!`,
      quota_limit: newLimit,
      claimed: claimed + 1,
      max_claim: maxClaim
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
