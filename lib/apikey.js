import crypto from "crypto";
import { Redis } from "@upstash/redis";
const kv = new Redis({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

const KEY_PREFIX = "xoxo_sk_";
const FREE_CREDIT = Number(process.env.FREE_CREDIT || 50000); // token gratis awal
const RATE_LIMIT_PER_MIN = Number(process.env.RATE_LIMIT_PER_MIN || 60);

export function hashKey(raw) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function genApiKey() {
  const raw = KEY_PREFIX + crypto.randomBytes(24).toString("base64url");
  return { raw, hash: hashKey(raw), prefix: raw.slice(0, 12) + "..." };
}

export async function verifyApiKey(req) {
  const auth = req.headers.authorization || "";
  const raw = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!raw.startsWith(KEY_PREFIX)) return { error: "invalid_key" };

  const hash = hashKey(raw);
  const meta = await kv.get(`apikey:${hash}`);
  if (!meta) return { error: "invalid_key" };
  if (meta.active === false) return { error: "key_revoked" };

  const balance = Number(await kv.get(`balance:${meta.user_id}`) || 0);
  if (balance <= 0) return { error: "insufficient_balance" };

  // rate limit per menit
  const minute = Math.floor(Date.now() / 60000);
  const rlKey = `rl:${hash}:${minute}`;
  const count = await kv.incr(rlKey);
  if (count === 1) await kv.expire(rlKey, 65);
  if (count > RATE_LIMIT_PER_MIN) return { error: "rate_limit" };

  await kv.set(`apikey:${hash}:last_used`, Date.now());

  return { hash, meta, balance, userId: meta.user_id };
}

export async function deductBalance(userId, hash, tokens, costPer1k = 0.002) {
  const cost = (tokens / 1000) * costPer1k;
  const cur = Number(await kv.get(`balance:${userId}`) || 0);
  const next = Math.max(0, cur - cost);
  await kv.set(`balance:${userId}`, next);
  await kv.incrbyfloat(`usage:${userId}:${new Date().toISOString().slice(0,10)}`, cost);
  await kv.lpush(`usage_log:${userId}`, JSON.stringify({
    ts: Date.now(), key: hash.slice(0, 8), tokens, cost
  }));
  await kv.ltrim(`usage_log:${userId}`, 0, 199);
  return next;
}

export async function createApiKeyForUser(userId, label = "default") {
  const { raw, hash, prefix } = genApiKey();
  const id = crypto.randomBytes(6).toString("hex");
  const meta = { id, user_id: userId, label, prefix, active: true, created_at: Date.now() };
  await kv.set(`apikey:${hash}`, meta);
  await kv.sadd(`user_keys:${userId}`, hash);
  return { raw, hash, meta, prefix };
}

export async function listKeysForUser(userId) {
  const hashes = await kv.smembers(`user_keys:${userId}`) || [];
  const out = [];
  for (const h of hashes) {
    const m = await kv.get(`apikey:${h}`);
    if (m) out.push({ ...m, hash_preview: h.slice(0, 8) });
  }
  return out;
}

export async function revokeKey(userId, hash) {
  const m = await kv.get(`apikey:${hash}`);
  if (!m || m.user_id !== userId) return false;
  m.active = false;
  await kv.set(`apikey:${hash}`, m);
  return true;
}

export async function ensureInitialCredit(userId) {
  const cur = await kv.get(`balance:${userId}`);
  if (cur === null || cur === undefined) {
    await kv.set(`balance:${userId}`, FREE_CREDIT);
  }
  return Number(await kv.get(`balance:${userId}`));
}

export { FREE_CREDIT };
