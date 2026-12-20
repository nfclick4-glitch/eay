import { verifyToken } from "./_auth.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!verifyToken(token)) return res.status(401).json({ error: "Unauthorized. Login dulu." });

  const { message, systemPrompt = "", sessionsId, images = [] } = req.body;
  if (!message) return res.status(400).json({ error: "Message kosong." });

  const fetchWithTimeout = async (url, options = {}, ms = 15000) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, { ...options, signal: ctrl.signal }); }
    finally { clearTimeout(t); }
  };

  const errors = [];

  // PRIORITAS 1: GROQ VISION (kalau ada gambar)
  const GROQ_KEY = process.env.GROQ_API_KEY;
  if (GROQ_KEY && images.length) {
    for (const m of ["meta-llama/llama-4-scout-17b-16e-instruct", "llama-3.2-11b-vision-preview"]) {
      try {
        const content = [
          { type: "text", text: message },
          ...images.map(img => ({ type: "image_url", image_url: { url: img } }))
        ];
        const r = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY}` },
          body: JSON.stringify({
            model: m,
            messages: [
              ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
              { role: "user", content }
            ],
            temperature: 0.7, max_tokens: 2048
          })
        }, 20000);
        const data = await r.json();
        const reply = data?.choices?.[0]?.message?.content;
        if (r.ok && reply) return res.status(200).json({ reply, provider: "groq-vision-" + m });
        errors.push("groq-vision-" + m + " " + r.status);
      } catch (e) { errors.push("groq-vision-" + m + ": " + e.message); }
    }
  }

  // PRIORITAS 2: IKYYXD GEMINI
  try {
    const url = new URL("https://api.ikyyxd.my.id/ai/gemini");
    const prompt = systemPrompt ? `[SYSTEM]\n${systemPrompt}\n\n[USER]\n${message}` : message;
    url.searchParams.set("text", prompt);
    if (sessionsId) url.searchParams.set("sessionsId", sessionsId);
    const r = await fetchWithTimeout(url.toString(), { method: "GET" }, 12000);
    const data = await r.json();
    if (data?.status === true && data?.result) {
      return res.status(200).json({ reply: data.result, sessionsId: data.sessionId || sessionsId || null, provider: "ikyyxd" });
    }
    errors.push("ikyyxd fail");
  } catch (e) { errors.push("ikyyxd: " + e.message); }

  // PRIORITAS 3: GROQ TEXT
  if (GROQ_KEY) {
    for (const m of ["llama-3.1-8b-instant", "llama-3.3-70b-versatile", "gemma2-9b-it"]) {
      try {
        const r = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY}` },
          body: JSON.stringify({
            model: m,
            messages: [
              ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
              { role: "user", content: message }
            ],
            temperature: 0.7, max_tokens: 2048
          })
        }, 15000);
        const data = await r.json();
        const reply = data?.choices?.[0]?.message?.content;
        if (r.ok && reply) return res.status(200).json({ reply, provider: "groq-" + m });
        errors.push("groq-" + m + " " + r.status);
      } catch (e) { errors.push("groq-" + m + ": " + e.message); }
    }
  }

  // PRIORITAS 4: MAIKAVERSE
  const MAIKA_KEY = process.env.MAIKA_API_KEY;
  if (MAIKA_KEY) {
    for (const m of ["brna/deepseek-v4.1-flash", "tknr/z-ai/glm-5.3-flash-free"]) {
      try {
        const r = await fetchWithTimeout("https://maikaverse.cv/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${MAIKA_KEY}` },
          body: JSON.stringify({
            model: m,
            messages: [
              ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
              { role: "user", content: message }
            ],
            temperature: 0.7, max_tokens: 2048
          })
        }, 15000);
        const data = await r.json();
        const reply = data?.choices?.[0]?.message?.content;
        if (r.ok && reply) return res.status(200).json({ reply, provider: "maika-" + m });
        errors.push("maika-" + m + " " + r.status);
      } catch (e) { errors.push("maika-" + m + ": " + e.message); }
    }
  }

  // PRIORITAS 5: GEMINI OFFICIAL (support vision juga)
  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  if (GEMINI_KEY) {
    for (const m of ["gemini-2.0-flash", "gemini-1.5-flash"]) {
      try {
        const parts = [{ text: message }];
        for (const img of images) {
          const match = img.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (match) parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
        }
        const r = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GEMINI_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
              generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
            })
          }, 15000);
        const data = await r.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (r.ok && reply) return res.status(200).json({ reply, provider: "gemini-" + m });
        errors.push("gemini-" + m + " " + r.status);
      } catch (e) { errors.push("gemini-" + m + ": " + e.message); }
    }
  }

  res.status(503).json({ error: "Semua provider AI sibuk. Coba lagi. Detail: " + errors.slice(0, 3).join(" | ") });
}
