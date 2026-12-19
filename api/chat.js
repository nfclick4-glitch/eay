export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { message, systemPrompt = "", sessionsId } = req.body;
  if (!message) return res.status(400).json({ error: "Message kosong." });

  const fetchWithTimeout = async (url, options = {}, ms = 15000) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, { ...options, signal: ctrl.signal }); }
    finally { clearTimeout(t); }
  };

  // === PRIORITAS 1: GROQ (super cepat) ===
  const GROQ_KEY = process.env.GROQ_API_KEY;
  if (GROQ_KEY) {
    const MODELS = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
    for (const m of MODELS) {
      try {
        const r = await fetchWithTimeout(
          "https://api.groq.com/openai/v1/chat/completions",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${GROQ_KEY}`
            },
            body: JSON.stringify({
              model: m,
              messages: [
                ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
                { role: "user", content: message }
              ],
              temperature: 0.7,
              max_tokens: 2048
            })
          },
          15000
        );
        const data = await r.json();
        const reply = data?.choices?.[0]?.message?.content;
        if (r.ok && reply) {
          return res.status(200).json({ reply, provider: "groq-" + m });
        }
      } catch (e) {
        console.warn("groq fail:", m, e.message);
      }
    }
  }

  // === PRIORITAS 2: MAIKAVERSE ===
  const MAIKA_KEY = process.env.MAIKA_API_KEY;
  if (MAIKA_KEY) {
    const MODELS = ["brna/deepseek-v4.1-flash", "tknr/z-ai/glm-5.3-flash-free", "brna/gpt-oss-120b"];
    for (const m of MODELS) {
      try {
        const r = await fetchWithTimeout(
          "https://maikaverse.cv/v1/chat/completions",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${MAIKA_KEY}`
            },
            body: JSON.stringify({
              model: m,
              messages: [
                ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
                { role: "user", content: message }
              ],
              temperature: 0.7,
              max_tokens: 2048
            })
          },
          15000
        );
        const data = await r.json();
        const reply = data?.choices?.[0]?.message?.content;
        if (r.ok && reply) return res.status(200).json({ reply, provider: "maika-" + m });
      } catch (e) { console.warn("maika fail:", m, e.message); }
    }
  }

  // === PRIORITAS 3: GEMINI OFFICIAL ===
  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  if (GEMINI_KEY) {
    const MODELS = ["gemini-3.8-flash", "gemini-2.5-flash", "gemini-flash-latest", "gemini-1.5-flash"];
    for (const m of MODELS) {
      try {
        const r = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GEMINI_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: message }] }],
              systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
              generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
            })
          },
          12000
        );
        const data = await r.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (r.ok && reply) return res.status(200).json({ reply, provider: "gemini-" + m });
      } catch (e) { console.warn("gemini fail:", m, e.message); }
    }
  }

  res.status(503).json({ error: "Semua provider AI sibuk. Coba lagi beberapa detik." });
}
