const PIXPAYZ_BASE = "https://pixpayz.com";
const PIXPAYZ_KEY = process.env.PIXPAYZ_API_KEY || "";

export const PLANS = {
  "pro-30d": {
    id: "pro-30d",
    name: "XoXo 4.0 Pro — 30D",
    price: 30000,
    days: 30,
    plan: "PRO",
    quota_limit: 300,
    features: ["300 messages/day", "File upload & image", "Fast model", "24/7 support"]
  },
  "pro-30d+": {
    id: "pro-30d+",
    name: "XoXo 4.0 Pro — 30D+",
    price: 45000,
    days: 30,
    plan: "PRO",
    quota_limit: 600,
    features: ["600 messages/day", "File upload & image", "Priority model queue", "24/7 support"]
  },
  "pro-1y": {
    id: "pro-1y",
    name: "XoXo 4.0 Pro — 1 Year",
    price: 85000,
    days: 365,
    plan: "PRO",
    quota_limit: 999999,
    features: ["Unlimited messages/day", "File upload & image", "Priority model queue", "Premium support"]
  },
  "api-1m": {
    id: "api-1m",
    name: "XoXo-Gpt API — 30D",
    price: 95000,
    days: 30,
    plan: "API",
    quota_limit: 100,
    features: ["OpenAI-compatible API", "50,000 token credit", "Streaming SSE", "10k req/day"]
  },
};

export function getPlan(id) {
  return PLANS[id] || null;
}

export async function pixCreateInvoice(amount) {
  if (!PIXPAYZ_KEY) throw new Error("PIXPAYZ_API_KEY not set");
  const url = `${PIXPAYZ_BASE}/api/createinvoice?apikey=${encodeURIComponent(PIXPAYZ_KEY)}&amount=${amount}`;
  const r = await fetch(url);
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.success) {
    throw new Error(data.message || `PixPayz create failed (${r.status})`);
  }
  return data;
}

export async function pixCheckInvoice(invoiceId) {
  if (!PIXPAYZ_KEY) throw new Error("PIXPAYZ_API_KEY not set");
  const url = `${PIXPAYZ_BASE}/api/checkinvoice?apikey=${encodeURIComponent(PIXPAYZ_KEY)}&id=${encodeURIComponent(invoiceId)}`;
  const r = await fetch(url);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 429) return { rate_limited: true, status: "pending" };
    throw new Error(data.message || `PixPayz check failed (${r.status})`);
  }
  return data;
}
