export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { message, systemPrompt = "", sessionsId } = req.body;
  if (!message) return res.status(400).json({ error: "Message kosong." });

  // === IKYYXD PRIMARY ===
  try {
    const url = new URL("https://api.ikyyxd.my.id/ai/gemini");
    url.searchParams.set("text", message);
    if (sessionsId) url.searchParams.set("sessionsId", sessionsId);

    const r = await fetch(url.toString(), { method: "GET" });
    const data = await r.json();

    if (data?.status === true && data?.result) {
      return res.status(200).json({
        reply: data.result,
        sessionsId: data.sessionId || sessionsId || null,
        provider: "ikyyxd"
      });
    }
  } catch (e) {
    console.warn("ikyyxd fail:", e.message);
  }

  // === FALLBACK GEMINI OFFICIAL (no gemini-2.0-flash) ===
  const API_KEY = process.env.GEMINI_API_KEY;
  if (API_KEY) {
    const MODELS = ["gemini-3.8-flash", "gemini-2.5-flash", "gemini-flash-latest", "gemini-1.5-flash"];
    for (const m of MODELS) {
      try {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: message }] }],
              systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
              generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
            })
          }
        );
        const data = await r.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (r.ok && reply) {
          return res.status(200).json({ reply, provider: "gemini-" + m });
        }
      } catch (e) {}
    }
  }

  res.status(503).json({ error: "Semua provider AI sibuk. Coba lagi beberapa detik." });
}
