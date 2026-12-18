export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { message, systemPrompt = "" } = req.body;
  if (!message) return res.status(400).json({ error: "Message kosong." });

  const fetchWithTimeout = async (url, options = {}, ms = 15000) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      return await fetch(url, { ...options, signal: ctrl.signal });
    } finally {
      clearTimeout(t);
    }
  };

  // === PRIORITAS 1: MAIKAVERSE (OpenAI-compatible) ===
  const MAIKA_KEY = process.env.MAIKA_API_KEY;
  if (MAIKA_KEY) {
    const MODELS = [
      "brna/deepseek-v4.1-flash",
      "tknr/z-ai/glm-5.3-flash-free",
      "brna/gpt-oss-120b",
      "brna/qwen-3.8-27b"
    ];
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
        if (r.ok && reply) {
          return res.status(200).json({ reply, provider: "maika-" + m });
        }
      } catch (e) {
        console.warn("maika fail:", m, e.message);
      }
    }
  }

  // === PRIORITAS 2: GEMINI OFFICIAL FALLBACK ===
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
        if (r.ok && reply) {
          return res.status(200).json({ reply, provider: "gemini-" + m });
        }
      } catch (e) {
        console.warn("gemini fail:", m, e.message);
      }
    }
  }

  res.status(503).json({ error: "Semua provider AI sibuk atau timeout. Coba lagi beberapa detik." });
}
