export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { cmd } = req.body || {};
  if (!cmd) return res.status(400).json({ error: "Command kosong." });

  const trimmed = cmd.trim();

  // === Built-in commands ===
  if (trimmed === "help") {
    return res.status(200).json({ output: [
      "Available commands:",
      "  help                — daftar perintah",
      "  clear               — bersihkan console",
      "  ls                  — list pseudo-files",
      "  pwd                 — working directory",
      "  whoami              — username sekarang",
      "  date                — waktu sekarang",
      "  echo <text>         — print text",
      "  js <kode>           — eval JavaScript (server sandbox)",
      "  api <path>          — fetch /api/<path>",
      "  chat <pesan>        — kirim ke AI",
      "  env                 — list safe env vars"
    ], type: "info" });
  }

  if (trimmed === "ls") {
    return res.status(200).json({ output: [
      "api/           public/         vercel.json",
      "package.json   bot.js          register.js",
      "verify.js      login.js        me.js",
      "exec.js        redeem.js       forgot.js"
    ] });
  }

  if (trimmed === "pwd") return res.status(200).json({ output: "/home/xoxo-gpt" });

  if (trimmed === "date") return res.status(200).json({ output: new Date().toString() });

  if (trimmed === "env") {
    const safe = ["NODE_ENV", "VERCEL_ENV", "VERCEL_REGION", "VERCEL_URL"];
    const out = safe.map(k => k + "=" + (process.env[k] || "(unset)"));
    return res.status(200).json({ output: out });
  }

  if (trimmed.startsWith("echo ")) {
    return res.status(200).json({ output: trimmed.slice(5) });
  }

  // === JS sandbox (server-side, via Function) ===
  if (trimmed.startsWith("js ")) {
    const code = trimmed.slice(3);
    try {
      const fn = new Function("return (" + code + ")");
      const result = fn();
      return res.status(200).json({ output: "=> " + (typeof result === "object" ? JSON.stringify(result) : String(result)), type: "info" });
    } catch (e) {
      return res.status(200).json({ output: "Error: " + e.message, type: "err" });
    }
  }

  // === API proxy ===
  if (trimmed.startsWith("api ")) {
    const path = trimmed.slice(4).trim();
    if (!path) return res.status(200).json({ output: "Usage: api <path>", type: "err" });
    try {
      const url = path.startsWith("/") ? path : "/" + path;
      const full = new URL(url, "https://" + (req.headers.host || "localhost"));
      const r = await fetch(full.toString());
      const data = await r.json().catch(() => r.text());
      return res.status(200).json({ output: ["HTTP " + r.status, typeof data === "string" ? data : JSON.stringify(data, null, 2)].join("\n") });
    } catch (e) {
      return res.status(200).json({ output: "Fetch error: " + e.message, type: "err" });
    }
  }

  // === Chat ===
  if (trimmed.startsWith("chat ")) {
    const msg = trimmed.slice(5);
    if (!msg) return res.status(200).json({ output: "Usage: chat <pesan>", type: "err" });
    try {
      const r = await fetch("https://" + (req.headers.host || "localhost") + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, systemPrompt: "You are XoXo-Gpt. Direct, technical." })
      });
      const data = await r.json();
      return res.status(200).json({ output: data.error ? "AI error: " + data.error : (data.reply || "(empty)") });
    } catch (e) {
      return res.status(200).json({ output: "AI fetch error: " + e.message, type: "err" });
    }
  }

  return res.status(200).json({ output: "Command tidak dikenal: " + trimmed + " (ketik `help`)", type: "err" });
}
