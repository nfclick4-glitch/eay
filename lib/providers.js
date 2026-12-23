// Router provider untuk dipakai chat.js & v1/chat/completions.js
export function buildProviders() {
  const providers = [];
  const INFERWAY_KEY = process.env.INFERWAY_API_KEY;
  const KITANI_KEY = process.env.KITANI_API_KEY;
  const ZAI_KEY = process.env.ZAI_API_KEY;
  const GEMINI_KEY = process.env.GEMINI_API_KEY;

  if (INFERWAY_KEY) providers.push({ kind: "openai", baseUrl: "https://api.inferway.ai/v1", key: INFERWAY_KEY, name: "inferway", model: "qwen/qwen4-35b-a3b-uncensored", timeoutMs: 15000 });
  if (KITANI_KEY) providers.push({ kind: "openai", baseUrl: "https://api.kitani.ai/v1", key: KITANI_KEY, name: "kitani", model: "qwen/qwen4-35b-a3b-uncensored", timeoutMs: 15000 });
  if (ZAI_KEY) providers.push({ kind: "openai", baseUrl: "https://api.z.ai/api/paas/v4", key: ZAI_KEY, name: "zai", model: "glm-4.5-flash", timeoutMs: 60000, maxTokens: 8000 });
  if (GEMINI_KEY) providers.push({ kind: "gemini", key: GEMINI_KEY, name: "gemini", model: "gemini-3.5-flash-lite", timeoutMs: 45000 });

  return providers;
}

// Streaming helper generik: callback onDelta(text), return { text, provider }
export async function streamCompletion({ messages, systemInstruction, temperature = 0.9, maxTokens = 6000, hasImages = false, images = [], onProvider, onDelta }) {
  const providers = buildProviders();
  const errors = [];

  for (const p of providers) {
    try {
      if (p.kind === "gemini") {
        const userText = messages[messages.length - 1]?.content || "";
        const history = messages.slice(0, -1);
        const contents = [];
        for (const h of history) {
          if (h.role === "system") continue;
          contents.push({ role: h.role === "assistant" ? "model" : "user", parts: [{ text: String(h.content || "") }] });
        }
        contents.push({ role: "user", parts: [{ text: String(userText) }] });

        const body = {
          systemInstruction: { parts: [{ text: systemInstruction || "" }] },
          contents,
          generationConfig: { temperature, maxOutputTokens: Math.min(maxTokens, 4000) },
          safetySettings: [
            { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_CIVIC_INTEGRITY", threshold: "BLOCK_NONE" }
          ]
        };

        const ctrl = new AbortController();
        const to = setTimeout(() => { try { ctrl.abort(); } catch {} }, p.timeoutMs);
        const upstream = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${p.model}:streamGenerateContent?alt=sse`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": p.key },
            body: JSON.stringify(body),
            signal: ctrl.signal
          }
        );

        if (!upstream.ok || !upstream.body) { clearTimeout(to); errors.push(`${p.name} ${upstream.status}`); continue; }
        if (onProvider) onProvider(p.name);
        clearTimeout(to);

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "", full = "", gotAny = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, idx).trim(); buffer = buffer.slice(idx + 1);
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const j = JSON.parse(payload);
              const parts = j?.candidates?.[0]?.content?.parts || [];
              const text = parts.map(x => x.text || "").join("");
              if (text) { gotAny = true; full += text; if (onDelta) onDelta(text); }
            } catch {}
          }
        }
        if (gotAny) return { text: full, provider: p.name };
        errors.push(`${p.name} empty stream`);
        continue;
      }

      // OpenAI-compatible
      const userContent = hasImages
        ? [{ type: "text", text: messages[messages.length - 1]?.content || "" }, ...images.map(img => ({ type: "image_url", image_url: { url: img } }))]
        : (messages[messages.length - 1]?.content || "");

      const msgs = messages.map(m => m.role === "system" ? m : m);
      if (!msgs.some(m => m.role === "system") && systemInstruction) msgs.unshift({ role: "system", content: systemInstruction });
      else if (systemInstruction) msgs[0] = { role: "system", content: systemInstruction };

      const ctrl = new AbortController();
      const to = setTimeout(() => { try { ctrl.abort(); } catch {} }, p.timeoutMs);
      const upstream = await fetch(`${p.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${p.key}` },
        body: JSON.stringify({
          model: p.model,
          messages: msgs.map((m, i) => (i === msgs.length - 1 && hasImages) ? { ...m, content: userContent } : m),
          temperature,
          max_tokens: p.maxTokens || maxTokens,
          stream: true
        }),
        signal: ctrl.signal
      });

      if (!upstream.ok || !upstream.body) {
        clearTimeout(to);
        let code = upstream.status;
        try { const t = await upstream.text(); const j = JSON.parse(t); if (j?.error?.code) code = j.error.code; } catch {}
        errors.push(`${p.name} ${code}`);
        continue;
      }

      if (onProvider) onProvider(p.name);
      clearTimeout(to);

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "", full = "", gotAny = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, idx).trim(); buffer = buffer.slice(idx + 1);
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") continue;
          try {
            const j = JSON.parse(payload);
            const delta = j?.choices?.[0]?.delta?.content;
            if (delta) { gotAny = true; full += delta; if (onDelta) onDelta(delta); }
          } catch {}
        }
      }

      if (gotAny) return { text: full, provider: p.name };
      errors.push(`${p.name} empty stream`);
    } catch (e) {
      errors.push(`${p.name}: ${e.name === "AbortError" ? "timeout" : e.message}`);
    }
  }

  throw new Error("Semua provider gagal: " + errors.slice(0, 4).join(" | "));
}
