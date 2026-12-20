import { verifyToken } from "./_auth.js";

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!verifyToken(token)) return res.status(401).json({ error: "Unauthorized. Login dulu." });

  const { message, systemPrompt = "", images = [], history = [] } = req.body;
  if (!message) return res.status(400).json({ error: "Message kosong." });

  const GROQ_KEY = process.env.GROQ_API_KEY;
  if (!GROQ_KEY) return res.status(500).json({ error: "GROQ_API_KEY not set" });

  const hasImages = Array.isArray(images) && images.length > 0;

  const identityGuard = `\n\n[ATURAN IDENTITAS WAJIB]\nJika ditanya siapa kamu atau siapa yang menciptakanmu, jawab: "gw XoXo-Gpt gw dikembangkan oleh Yagami". Jangan pernah menyebut Gemini, Google, OpenAI, atau nama provider lain.`;
  const finalSystem = (systemPrompt || "You are XoXo-Gpt.") + identityGuard;

  const fetchWithTimeout = async (url, options = {}, ms = 25000) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, { ...options, signal: ctrl.signal }); }
    finally { clearTimeout(t); }
  };

  // Bersihin history: cuma ambil role & content, buang reasoning_content / field aneh lain
  const cleanHistory = Array.isArray(history)
    ? history.slice(-6).map(h => ({ role: h.role === "assistant" ? "assistant" : "user", content: String(h.content || "") }))
    : [];

  const buildMessages = (userContent) => {
    const msgs = [{ role: "system", content: finalSystem }];
    for (const h of cleanHistory) msgs.push(h);
    msgs.push({ role: "user", content: userContent });
    return msgs;
  };

  const errors = [];

  const models = hasImages
    ? ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"]
    : ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"];

  for (const m of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const userContent = hasImages
          ? [{ type: "text", text: message }, ...images.map(img => ({ type: "image_url", image_url: { url: img } }))]
          : message;

        const r = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${GROQ_KEY}`
          },
          body: JSON.stringify({
            model: m,
            messages: buildMessages(userContent),
            temperature: 0.7,
            max_tokens: 2048,
            reasoning_effort: "none"
          })
        });

        const data = await r.json();
        const reply = data?.choices?.[0]?.message?.content;

        if (r.ok && reply) {
          return res.status(200).json({ reply, provider: "groq-" + m });
        }

        errors.push(`groq-${m} ${r.status}`);

        // 429 = rate limit -> tunggu lalu retry
        if (r.status === 429) {
          const retryAfter = Number(r.headers.get("retry-after")) || 2;
          await sleep(Math.min(retryAfter, 5) * 1000);
          continue;
        }

        // 400 = bad request (kemungkinan history / field) -> coba sekali lagi tanpa history
        if (r.status === 400 && attempt === 1) {
          cleanHistory.length = 0;
          continue;
        }

        break;
      } catch (e) {
        errors.push(`groq-${m}: ${e.message}`);
        await sleep(500);
      }
    }
  }

  res.status(503).json({
    error: "Groq gagal semua. Detail: " + errors.slice(0, 4).join(" | ")
  });
}
