import { verifyApiKey, deductBalance } from "../../lib/apikey.js";
import { streamCompletion } from "../../lib/providers.js";

export const config = { api: { bodyParser: false } };

async function readBody(req) {
  return new Promise(resolve => {
    let data = "";
    req.on("data", c => data += c);
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch { resolve({}); } });
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const auth = await verifyApiKey(req);
  if (auth.error) {
    const code = auth.error === "insufficient_balance" ? 402 : auth.error === "rate_limit" ? 429 : 401;
    return res.status(code).json({ error: auth.error });
  }

  const body = await readBody(req);
  const { model = "xoxo-4.0e", messages = [], stream = true, temperature = 0.9, max_tokens = 4000 } = body || {};
  if (!Array.isArray(messages) || !messages.length)
    return res.status(400).json({ error: "messages required" });

  let systemInstruction = "";
  const hist = [];
  for (const m of messages) {
    if (m.role === "system") systemInstruction += (systemInstruction ? "\n" : "") + String(m.content || "");
    else hist.push({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") });
  }

  if (stream) {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") res.flushHeaders();
  }

  let usedProvider = "";
  try {
    const result = await streamCompletion({
      messages: hist,
      systemInstruction,
      temperature,
      maxTokens: max_tokens,
      onProvider: (name) => {
        usedProvider = name;
        if (stream) res.write(`data: ${JSON.stringify({ x_provider: name })}\n\n`);
      },
      onDelta: (txt) => {
        if (stream) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: txt } }] })}\n\n`);
      }
    });

    const promptTokens = messages.reduce((a, m) => a + Math.ceil(String(m.content || "").length / 4), 0);
    const completionTokens = Math.ceil(String(result.text || "").length / 4);
    const totalTokens = promptTokens + completionTokens;
    const remaining = await deductBalance(auth.userId, auth.hash, totalTokens);

    if (stream) {
      res.write(`data: ${JSON.stringify({ usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens, remaining_balance: remaining } })}\n\n`);
      res.write(`data: [DONE]\n\n`);
      res.end();
    } else {
      res.status(200).json({
        id: "chatcmpl-" + Date.now(),
        object: "chat.completion",
        model,
        provider: usedProvider || result.provider || "unknown",
        choices: [{ index: 0, message: { role: "assistant", content: result.text }, finish_reason: "stop" }],
        usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens, remaining_balance: remaining }
      });
    }
  } catch (e) {
    if (stream) {
      res.write(`data: ${JSON.stringify({ error: e.message })}\n\n`);
      res.end();
    } else {
      res.status(500).json({ error: e.message });
    }
  }
}
