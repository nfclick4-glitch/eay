export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { message, model = "google/gemma-4-26b-a4b-it:free", systemPrompt = "" } = req.body;
  const API_KEY = process.env.OPENROUTER_API_KEY;
  if (!API_KEY) return res.status(500).json({ error: "OPENROUTER_API_KEY missing" });

  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${API_KEY}`,
        "HTTP-Referer": "https://xooxogpt-dark.vercel.app",
        "X-Title": "XoXo-Gpt Dark Cyber"
      },
      body: JSON.stringify({
        model,
        messages: [
          ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
          { role: "user", content: message }
        ],
        temperature: 0.7,
        max_tokens: 2048
      })
    });
    const data = await r.json();
    if (data.error) return res.status(429).json({ error: data.error.message });
    const reply = data?.choices?.[0]?.message?.content || "Maaf, tidak ada respon.";
    res.status(200).json({ reply });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
