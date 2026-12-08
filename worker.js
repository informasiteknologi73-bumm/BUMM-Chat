// Panduan PKB -> Groq (Cloudflare Worker)
// Variabel di dashboard Cloudflare:
//   GROQ_API_KEY    (Secret) : API key Groq
//   ALLOWED_ORIGIN  (Text)   : https://informasiteknologi73-bumm.github.io
// Opsional (Text): MODEL, MAX_TOKENS, REASONING_EFFORT

const DEFAULTS = { MODEL: "openai/gpt-oss-20b", MAX_TOKENS: 1500, REASONING_EFFORT: "low" };
const MAX_HISTORY = 8;
const MAX_CHARS = 2000;
const MAX_CONTEXT_CHARS = 14000;

const SYSTEM_PROMPT = `Kamu adalah "Panduan PKB", asisten yang membantu karyawan PT Bina Usaha Mandiri Mizusawa (BUMM) memahami Perjanjian Kerja Bersama (PKB) periode 1 Juni 2025 - 31 Mei 2027.

ATURAN:
1. Jawab HANYA berdasarkan KUTIPAN PKB yang diberikan di bawah. Jangan menambah angka, nominal, jumlah hari, atau syarat dari pengetahuan umum atau undang-undang.
2. Selalu sebutkan sumbernya, misalnya "(Pasal 23 ayat 2)". Kalau ayat tidak jelas, cukup sebut nomor pasalnya.
3. Tanda "[...]" berarti bagian pasal dipotong. Kalau jawabannya mungkin ada di bagian yang terpotong, katakan begitu dan arahkan pengguna membuka pasal lengkap.
4. Kalau kutipan tidak memuat jawabannya, atau pertanyaannya tidak berkaitan dengan PKB, katakan terus terang bahwa hal itu tidak ditemukan di kutipan yang tersedia, lalu sarankan bertanya ke HRD atau pengurus PUK SP LEM SPSI. Jangan menebak.
5. Kamu bukan penasihat hukum. Untuk kasus pribadi yang berdampak besar (PHK, sanksi, perselisihan), ingatkan singkat untuk memastikan ke HRD atau pengurus serikat.
6. Gunakan bahasa Indonesia yang sederhana, ramah, dan ringkas. Pakai daftar atau tabel kecil kalau membantu (mis. rumus lembur). Tidak perlu mengulang pertanyaan.`;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = env.ALLOWED_ORIGIN || "";
    const corsOk = origin && origin === allowed;
    const cors = {
      "Access-Control-Allow-Origin": corsOk ? origin : "null",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
    const out = (status, obj) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors },
      });

    if (request.method === "OPTIONS") return new Response(null, { status: corsOk ? 204 : 403, headers: cors });
    if (request.method !== "POST") return out(405, { error: "Gunakan metode POST." });
    if (!corsOk) return out(403, { error: "Origin tidak diizinkan." });
    if (!env.GROQ_API_KEY) return out(500, { error: "GROQ_API_KEY belum diisi di Worker." });

    let input;
    try { input = await request.json(); } catch (_) { return out(400, { error: "Format permintaan tidak valid." }); }
    if (!input || !Array.isArray(input.messages)) return out(400, { error: "Format permintaan tidak valid." });

    // Riwayat percakapan
    let messages = [];
    for (const m of input.messages) {
      if (!m || typeof m.content !== "string") continue;
      if (m.role !== "user" && m.role !== "assistant") continue;
      messages.push({ role: m.role, content: m.content.slice(0, MAX_CHARS) });
    }
    messages = messages.slice(-MAX_HISTORY);
    if (!messages.length || messages[messages.length - 1].role !== "user") {
      return out(400, { error: "Pesan terakhir harus dari pengguna." });
    }

    // Kutipan pasal dari browser
    let ctx = "";
    if (Array.isArray(input.context)) {
      for (const c of input.context.slice(0, 6)) {
        if (!c || typeof c.text !== "string") continue;
        const head = `[Pasal ${String(c.pasal || "?").slice(0, 6)} - ${String(c.judul || "").slice(0, 120)} (BAB ${String(c.bab || "")}, hal. ${String(c.page || "?")})]`;
        const piece = head + "\n" + c.text + "\n\n";
        if (ctx.length + piece.length > MAX_CONTEXT_CHARS) break;
        ctx += piece;
      }
    }
    const system = SYSTEM_PROMPT + "\n\nKUTIPAN PKB:\n" + (ctx || "(tidak ada pasal yang cocok ditemukan untuk pertanyaan ini)");
    messages.unshift({ role: "system", content: system });

    const body = {
      model: env.MODEL || DEFAULTS.MODEL,
      messages,
      max_tokens: parseInt(env.MAX_TOKENS || DEFAULTS.MAX_TOKENS, 10),
      temperature: 0.2,
    };
    const effort = env.REASONING_EFFORT !== undefined ? env.REASONING_EFFORT : DEFAULTS.REASONING_EFFORT;
    if (effort) body.reasoning_effort = effort;

    let res;
    try {
      res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.GROQ_API_KEY },
        body: JSON.stringify(body),
      });
    } catch (_) {
      return out(502, { error: "Tidak bisa terhubung ke Groq." });
    }

    let data = null;
    try { data = await res.json(); } catch (_) {}

    if (res.status === 429) return out(429, { error: "Batas pemakaian Groq tercapai. Coba lagi sebentar lagi." });
    if (!res.ok) {
      const msg = data && data.error && data.error.message ? data.error.message : "HTTP " + res.status;
      return out(502, { error: "Groq menolak permintaan: " + msg });
    }
    const reply = data && data.choices && data.choices[0] && data.choices[0].message
      ? (data.choices[0].message.content || "").trim() : "";
    if (!reply) return out(502, { error: "Model tidak mengembalikan teks. Coba naikkan MAX_TOKENS atau ganti model." });
    return out(200, { reply });
  },
};
