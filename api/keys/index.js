import { verifyToken } from "../../lib/auth.js";
import { createApiKeyForUser, listKeysForUser, ensureInitialCredit, revokeKey } from "../../lib/apikey.js";

export default async function handler(req, res) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Unauthorized" });

  const userId = payload.id || payload.userId || payload.email;
  if (!userId) return res.status(401).json({ error: "Invalid token payload" });

  if (req.method === "GET") {
    const keys = await listKeysForUser(userId);
    const balance = await ensureInitialCredit(userId);
    return res.status(200).json({ keys, balance });
  }

  if (req.method === "POST") {
    const label = (req.body?.label || "default").slice(0, 40);
    const { raw, prefix, meta } = await createApiKeyForUser(userId, label);
    await ensureInitialCredit(userId);
    return res.status(200).json({ api_key: raw, prefix, id: meta.id, label });
  }

  if (req.method === "DELETE") {
    const hash = req.query.id;
    if (!hash) return res.status(400).json({ error: "id required" });
    const ok = await revokeKey(userId, hash);
    if (!ok) return res.status(404).json({ error: "Key not found" });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
