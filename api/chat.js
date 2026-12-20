import { verifyToken } from "./_auth.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!verifyToken(token)) return res.status(401).json({ error: "Unauthorized. Login dulu." });

  const { message, systemPrompt = "", images = [], history = [] } = req.body;
  if (!message) return res.status(400).json({ error: "Message kosong." });

  const INFERWAY_KEY = process.env.INFERWAY_API_KEY;
  const GROQ_KEY = process.env.GROQ_API_KEY;
  if (!INFERWAY_KEY && !GROQ_KEY) return res.status(500).json({ error: "No AI API key set" });

  const hasImages = Array.isArray(images) && images.length > 0;

  // Guard identitas lebih ringkas (biar nggak bikin model defensif)
  const identityGuard = `\n\n[IDENTITAS] Kamu XoXo-Gpt yang dikembangkan oleh Yagami. Jangan sebut nama provider/model lain.`;
  const finalSystem = (systemPrompt || "You are XoXo-Gpt.") + identityGuard;

  const fetchWithTimeout = async (url, options = {}, ms = 40000) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, { ...options, signal: ctrl.signal }); }
    finally { clearTimeout(t); }
  };

  const cleanHistory = Array.isArray(history)
    ? history.slice(-4).map(h => ({ role: h.role === "assistant" ? "assistant" : "user", content: String(h.content || "") }))
    : [];

  const buildMessages = (userContent) => {
    const msgs = [{ role: "system", content: finalSystem }];
    for (const h of cleanHistory) msgs.push(h);
    msgs.push({ role: "user", content: userContent });
    return msgs;
  };

  const refusalPatterns = [
    /i'?m sorry/i, /i can'?t help/i, /i cannot help/i, /i can'?t assist/i,
    /i cannot assist/i, /can'?t comply/i, /won'?t help/i, /unable to help/i,
    /maaf/i, /tidak bisa/i, /nggak bisa/i, /tidak dapat/i, /gak bisa/i,
    /sorry,? but/i, /as an ai/i, /sebagai ai/i
  ];
  const isRefusal = (text) => refusalPatterns.some(rx => rx.test(String(text || "")));

  const errors = [];

  const callInferway = async (model) => {
    if (!INFERWAY_KEY) return null;
    try {
      const userContent = hasImages
        ? [{ type: "text", text: message }, ...images.map(img => ({ type: "image_url", image_url: { url: img } }))]
        : message;
      const r = await fetchWithTimeout("https://api.inferway.ai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${INFERWAY_KEY}` },
        body: JSON.stringify({
          model,
          messages: buildMessages(userContent),
          temperature: 0.8,
          max_tokens: 2048
        })
      }, 45000);
      const data = await r.json();
      const reply = data?.choices?.[0]?.message?.content;
      if (r.ok && reply) {
        if (isRefusal(reply)) {
          errors.push(`inferway-${model} refused`);
          return null; // biar lanjut ke model berikutnya
        }
        return { reply, provider: "inferway-" + model };
      }
      errors.push(`inferway-${model} ${r.status}`);
    } catch (e) { errors.push(`inferway-${model}: ${e.message}`); }
    return null;
  };

  const callGroq = async (model, isQwen) => {
    if (!GROQ_KEY) return null;
    try {
      const userContent = hasImages
        ? [{ type: "text", text: message }, ...images.map(img => ({ type: "image_url", image_url: { url: img } }))]
        : message;
      const body = {
        model,
        messages: buildMessages(userContent),
        temperature: 0.7,
        max_tokens: 1024,
        reasoning_effort: isQwen ? "none" : "low"
      };
      const r = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY}` },
        body: JSON.stringify(body)
      }, 25000);
      const data = await r.json();
      const reply = data?.choices?.[0]?.message?.content;
      if (r.ok && reply) {
        if (isRefusal(reply)) {
          errors.push(`groq-${model} refused`);
          return null;
        }
        return { reply, provider: "groq-" + model };
      }
      errors.push(`groq-${model} ${r.status}`);
    } catch (e) { errors.push(`groq-${model}: ${e.message}`); }
    return null;
  };

  let result = null;

  if (hasImages) {
    result = await callGroq("qwen/qwen3.8-27b", true);
    if (!result) result = await callInferway("qwen/qwen4-35b-a3b-uncensored");
  } else {
    // Teks: coba semua model Inferway dulu, kalau nolak lanjut ke berikutnya
    result = await callInferway("qwen/qwen4-35b-a3b-uncensored");
    if (!result) result = await callInferway("inferway/qwen3.8-27b-uncensored");
    if (!result) result = await callGroq("openai/gpt-oss-120b", false);
    if (!result) result = await callGroq("openai/gpt-oss-20b", false);
  }

  if (result) return res.status(200).json(result);

  res.status(503).json({
    error: "Semua model nolak/gagal. Detail: " + errors.slice(0, 5).join(" | ")
  });
}
