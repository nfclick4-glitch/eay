import { Redis } from "@upstash/redis";
import { verifyToken } from "../lib/auth.js";
import { getPlan, pixCreateInvoice, pixCheckInvoice } from "../lib/payment.js";

const kv = new Redis({ url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN });
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

async function sb(path, opts = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      ...opts.headers
    }
  });
  return { ok: r.ok, data: await r.json().catch(() => null) };
}

async function activatePlan(inv, completedAt) {
  const now = new Date();
  const exp = new Date(now.getTime() + (inv.days || 30) * 24 * 60 * 60 * 1000).toISOString();
  await sb(`users?id=eq.${encodeURIComponent(inv.user_id)}`, {
    method: "PATCH",
    body: JSON.stringify({
      plan: inv.plan || "PRO",
      quota_limit: inv.quota_limit || 300,
      quota_used: 0,
      quota_date: now.toISOString().slice(0, 10),
      expired_at: exp
    })
  });
  inv.status = "paid";
  inv.paid_at = now.toISOString();
  inv.completed_at = completedAt || now.toISOString();
  inv.expired_plan_at = exp;
  await kv.set(`invoice:${inv.invoice_id}`, inv, { ex: 60 * 60 * 24 * 7 });
  return exp;
}

export default async function handler(req, res) {
  const path = req.url || "";

  // ===== WEBHOOK dari PixPayz (no auth) =====
  if (path.includes("webhook")) {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const event = req.headers["x-webhook-event"] || req.body?.event || "";
    const data = req.body?.data || {};
    const invoiceId = data.id || data.reference || req.body?.invoice_id;
    if (!invoiceId) return res.status(200).json({ ok: true, note: "no invoice_id" });

    try {
      const inv = await kv.get(`invoice:${invoiceId}`);
      if (!inv) return res.status(200).json({ ok: true, note: "not found" });

      if (event === "deposit.paid" || data.status === "paid") {
        if (inv.status === "paid") return res.status(200).json({ ok: true, note: "already paid" });
        await activatePlan(inv, data.completed_at);
        return res.status(200).json({ ok: true });
      }

      if (event === "deposit.expired" || data.status === "expired") {
        if (inv.status === "pending") {
          inv.status = "expired";
          await kv.set(`invoice:${invoiceId}`, inv, { ex: 60 * 60 * 6 });
        }
        return res.status(200).json({ ok: true });
      }

      return res.status(200).json({ ok: true, note: "ignored" });
    } catch (e) {
      return res.status(200).json({ ok: true, error: e.message });
    }
  }

  // ===== Auth required untuk create & check =====
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Unauthorized" });

  // ===== CHECK (GET ?id=xxx) =====
  if (req.method === "GET") {
    const invoiceId = String(req.query.id || "").trim();
    if (!invoiceId) return res.status(400).json({ error: "id required" });

    const inv = await kv.get(`invoice:${invoiceId}`);
    if (!inv) return res.status(404).json({ error: "Invoice not found" });
    if (inv.user_id !== payload.id) return res.status(403).json({ error: "Not your invoice" });

    if (inv.status === "paid" || inv.status === "expired") {
      return res.status(200).json({
        status: inv.status,
        invoice_id: invoiceId,
        plan: inv.plan,
        quota_limit: inv.quota_limit,
        expired_at: inv.expired_plan_at || null
      });
    }

    try {
      const pix = await pixCheckInvoice(invoiceId);
      if (pix.rate_limited) {
        return res.status(200).json({ status: "pending", rate_limited: true, retry_after: 6 });
      }
      if (pix.status === "paid") {
        const exp = await activatePlan(inv, pix.completed_at);
        return res.status(200).json({
          status: "paid", invoice_id: invoiceId, plan: inv.plan,
          quota_limit: inv.quota_limit, expired_at: exp
        });
      }
      if (pix.status === "expired") {
        inv.status = "expired";
        await kv.set(`invoice:${invoiceId}`, inv, { ex: 60 * 60 * 6 });
        return res.status(200).json({ status: "expired", invoice_id: invoiceId });
      }
      return res.status(200).json({ status: "pending", invoice_id: invoiceId });
    } catch (e) {
      return res.status(200).json({ status: "pending", error: e.message });
    }
  }

  // ===== CREATE (POST body.plan_id) =====
  if (req.method === "POST") {
    const planId = String(req.body?.plan_id || "").trim();
    const plan = getPlan(planId);
    if (!plan) return res.status(400).json({ error: "Invalid plan_id" });

    try {
      const inv = await pixCreateInvoice(plan.price);
      const invoiceId = inv.invoice_id;

      await kv.set(`invoice:${invoiceId}`, {
        invoice_id: invoiceId,
        user_id: payload.id,
        email: payload.email || null,
        username: payload.username || null,
        plan_id: planId,
        plan_name: plan.name,
        plan: plan.plan,
        quota_limit: plan.quota_limit,
        days: plan.days,
        amount: plan.price,
        status: "pending",
        created_at: Date.now(),
        expired_at: inv.expired_at || null
      }, { ex: 60 * 60 * 24 });

      return res.status(200).json({
        success: true,
        invoice_id: invoiceId,
        amount: inv.amount,
        fee: inv.fee,
        total: inv.total,
        qris_image: inv.qris_image,
        payment_link: inv.payment_link,
        expired_at: inv.expired_at
      });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
