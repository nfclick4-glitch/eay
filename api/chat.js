import { verifyToken } from "./_auth.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!verifyToken(token)) return res.status(401).json({ error: "Unauthorized. Login dulu." });

  const { message, systemPrompt = "", images = [] } = req.body;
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

  const errors = [];

  // Kalau ada gambar -> Qwen (vision) dulu, baru GPT-OSS
  // Kalau teks -> GPT-OSS 120B dulu, baru Qwen
  const models = hasImages
    ? ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"]
    : ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"];

  for (const m of models) {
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
          messages: [
            { role: "system", content: finalSystem },
            { role: "user", content: userContent }
          ],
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
    } catch (e) {
      errors.push(`groq-${m}: ${e.message}`);
    }
  }

  res.status(503).json({
    error: "Groq gagal semua. Detail: " + errors.slice(0, 3).join(" | ")
  });
}
