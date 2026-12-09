// Pencarian pasal PKB (BM25 sederhana, jalan di browser). Tidak butuh server.
(function (root) {
  const STOP = new Set(("yang dan di ke dari untuk pada dengan atau adalah itu ini saya apa bagaimana berapa apakah " +
    "kapan siapa jika bila kalau dalam akan dapat bisa ada tidak oleh sebagai para karena agar sudah telah juga " +
    "lebih sebuah suatu kami kita anda mereka dia tolong mohon jelaskan sebutkan terkait tentang mengenai " +
    "pkb pasal bab seperti kena saat apabila yg dg utk gak nggak ga mau gimana gmn kok dong sih ya dimaksud maksud maksudnya arti artinya definisi pengertian istilah singkatan kepanjangan").split(" "));

  // Kata sehari-hari -> istilah yang dipakai di PKB
  const SYN = {
    gaji: ["upah"], thr: ["tunjangan", "hari", "raya"], resign: ["mengundurkan", "diri"],
    keluar: ["mengundurkan", "diri"], berhenti: ["mengundurkan", "diri", "phk"],
    pecat: ["phk", "pemutusan"], dipecat: ["phk", "pemutusan"], phk: ["pemutusan", "hubungan", "kerja"],
    libur: ["cuti", "istirahat"], melahirkan: ["hamil", "cuti"], lahiran: ["hamil"],
    kontrak: ["pkwt", "waktu", "tertentu"], permanen: ["pkwtt", "tetap"], karyawan: ["pekerja"],
    sp: ["surat", "peringatan", "sanksi"], hukuman: ["sanksi"], bonus: ["penghargaan"],
    bpjs: ["jaminan", "sosial"], telat: ["terlambat", "disiplin"], mangkir: ["indisipliner", "sanksi"],
    demo: ["mogok"], shift: ["jadwal", "kerja"], nikah: ["izin", "khusus"], menikah: ["izin", "khusus"],
    duka: ["izin", "khusus"], meninggal: ["izin", "khusus", "duka"], dokter: ["medical", "sakit"],
    berobat: ["medical"], obat: ["medical"], seragam: ["fasilitas", "sarana"], mutasi: ["rotasi"],
    naik: ["promosi"], jabatan: ["promosi", "grade"], pelatihan: ["pendidikan"], uangpesangon: ["pesangon"],
    haid: ["cuti"], istri: ["izin", "khusus"], suami: ["izin", "khusus"], anak: ["izin", "khusus"]
  };

  function tok(s) {
    return s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !STOP.has(w));
  }
  function stem(w) {
    if (/^\d+$/.test(w) || w.length < 5) return w;
    let r = w.replace(/(nya|lah|kah)$/, ""); if (r.length >= 4) w = r;
    r = w.replace(/(kan|an|i)$/, ""); if (r.length >= 4) w = r;
    r = w.replace(/^(meng|meny|mem|men|me|peng|peny|pem|pen|per|ber|ter|di|ke|se|pe)/, ""); if (r.length >= 4) w = r;
    return w;
  }
  function terms(s, expand) {
    const out = [];
    for (const w of tok(s)) {
      out.push(stem(w));
      if (expand && SYN[w]) for (const x of SYN[w]) out.push(stem(x));
    }
    return out;
  }

  // Niat bertanya definisi ("apa itu ...", "apa yang dimaksud ...") -> cari istilah di Pasal 2
  const DEF_RE = /(apa\s+(itu|yang\s+dimaksud|maksud|arti)|dimaksud|maksudnya|arti(nya)?\b|definisi|pengertian|istilah|singkatan|kepanjangan|jelaskan\s+\w+)/i;
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function buildIndex(pkb) {
    const docs = pkb.map((c) => {
      const body = terms(c.text, false);
      const head = terms(c.judul + " " + (c.babtitle || ""), false);
      const all = body.concat(head, head, head); // judul dihitung lebih berat
      const tf = new Map();
      for (const t of all) tf.set(t, (tf.get(t) || 0) + 1);
      return { tf, len: all.length, head: new Set(head) };
    });
    const df = new Map();
    docs.forEach((d) => d.tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
    const avg = docs.reduce((a, d) => a + d.len, 0) / docs.length;
    return { pkb, docs, df, avg, N: docs.length };
  }

  // userMsgs: daftar pesan pengguna (terbaru di akhir). Pesan sebelumnya bobotnya lebih kecil.
  function queryWeights(userMsgs) {
    const w = new Map();
    const last = userMsgs[userMsgs.length - 1] || "";
    const prev = userMsgs[userMsgs.length - 2] || "";
    for (const t of terms(last, true)) w.set(t, (w.get(t) || 0) + 1);
    for (const t of terms(prev, true)) w.set(t, (w.get(t) || 0) + 0.4);
    return w;
  }

  function search(index, userMsgs, k) {
    const qw = queryWeights(userMsgs);
    const k1 = 1.4, b = 0.4;
    const scores = index.docs.map((d) => {
      let s = 0;
      qw.forEach((wt, t) => {
        const f = d.tf.get(t);
        if (!f) return;
        const n = index.df.get(t);
        const idf = Math.log(1 + (index.N - n + 0.5) / (n + 0.5));
        s += wt * idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / index.avg)));
      });
      // bonus bila istilah pertanyaan muncul di judul pasal / judul bab
      qw.forEach((wt, t) => {
        if (!d.head.has(t)) return;
        const n = index.df.get(t) || 1;
        s += wt * 1.2 * Math.log(1 + (index.N - n + 0.5) / (n + 0.5));
      });
      return s;
    });
    // "Pasal 23" yang disebut langsung pada pertanyaan terakhir
    const last = userMsgs[userMsgs.length - 1] || "";
    const re = /pasal\s*(\d+)/gi; let m; const explicit = [];
    while ((m = re.exec(last))) {
      if (index.pkb.some((c) => c.pasal === m[1]) && !explicit.includes(m[1])) explicit.push(m[1]);
    }
    if (explicit.length) {
      const picked = [];
      for (const n of explicit.slice(0, k)) {
        index.pkb.forEach((c, i) => { if (c.pasal === Cn(index, n) && !picked.includes(i)) picked.push(i); });
      }
      return picked.map((i) => ({ chunk: index.pkb[i], score: 1000 }));
    }
    // Pertanyaan definisi: istilah Pasal 2 yang disebut persis diprioritaskan (yang terpanjang menang)
    if (DEF_RE.test(last)) {
      const low = last.toLowerCase();
      const found = [];
      index.pkb.forEach((c, i) => {
        if (!c.butir) return;
        const t = c.judul.toLowerCase();
        if (new RegExp("(^|[^a-z0-9])" + escRe(t) + "([^a-z0-9]|$)").test(low)) found.push({ i, t });
      });
      found.filter((a) => !found.some((b) => b.t !== a.t && b.t.includes(a.t))).forEach((x) => { scores[x.i] += 500; });
    }
    return scores
      .map((s, i) => ({ s, i }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, k)
      .map((x) => ({ chunk: index.pkb[x.i], score: x.s }));
  }

  // Pasal panjang: ambil bagian yang paling relevan saja
  function excerpt(chunk, qTerms, limit) {
    if (chunk.text.length <= limit) return chunk.text;
    const wins = []; let cur = "";
    for (const ln of chunk.text.split("\n")) {
      if (cur && cur.length + ln.length > 900) { wins.push(cur); cur = ""; }
      cur += (cur ? "\n" : "") + ln;
    }
    if (cur) wins.push(cur);
    const sc = wins.map((w, i) => {
      const set = new Set(terms(w, false)); let s = 0;
      qTerms.forEach((_, t) => { if (set.has(t)) s++; });
      return { i, s };
    });
    const pick = new Set([0]); let total = wins[0].length;
    for (const x of sc.slice().sort((a, b) => b.s - a.s || a.i - b.i)) {
      if (pick.has(x.i) || total + wins[x.i].length > limit) continue;
      pick.add(x.i); total += wins[x.i].length;
    }
    return [...pick].sort((a, b) => a - b).map((i) => wins[i]).join("\n[...]\n");
  }

  function buildContext(index, userMsgs, opt) {
    const o = Object.assign({ k: 3, perPasal: 7500, total: 10000 }, opt || {});
    const qTerms = queryWeights(userMsgs);
    let hits = search(index, userMsgs, o.k);
    // Pertanyaan definisi dengan istilah persis: cukup istilahnya + satu pasal pendukung
    if (hits.length && hits[0].score >= 500 && hits[0].score < 1000 && hits[0].chunk.butir) {
      const exact = hits.filter((h) => h.score >= 500);
      hits = exact.concat(hits.filter((h) => h.score < 500).slice(0, 1));
    }
    const ctx = []; const used = []; let size = 0;
    for (const h of hits) {
      const text = excerpt(h.chunk, qTerms, o.perPasal);
      if (ctx.length && size + text.length > o.total) continue;
      ctx.push({ pasal: h.chunk.pasal, butir: h.chunk.butir, judul: h.chunk.judul, bab: h.chunk.bab, babtitle: h.chunk.babtitle, page: h.chunk.page, text });
      used.push(h.chunk); size += text.length;
    }
    return { context: ctx, chunks: used };
  }

  // Nomor pasal pada daftar chunk dicocokkan sebagai teks (mis. "2", "17A")
  function Cn(index, n) { return String(n); }

  // Skor terbaik untuk satu pesan saja (tanpa riwayat) + jumlah kata bermakna.
  // Dipakai untuk menolak pertanyaan yang jelas di luar PKB sebelum memanggil AI.
  function relevance(index, msg) {
    const hits = search(index, [msg], 1);
    return { score: hits.length ? hits[0].score : 0, words: tok(msg).length };
  }

  // Permintaan untuk mendapatkan file / dokumen PKB secara utuh
  function isFileRequest(text) {
    const t = " " + text.toLowerCase().replace(/[^a-z0-9\s]/g, " ") + " ";
    if (!/\b(pkb|perjanjian kerja bersama)\b/.test(t)) return false;
    const words = t.trim().split(/\s+/).length;
    const isQuestion = /\b(apa|apakah|bagaimana|berapa|kapan|siapa|mengapa|kenapa|ringkas|ringkasan|isi|tentang|jelas|jelaskan|pasal|cuti|lembur|upah|sanksi|pesangon)\b/.test(t);
    const strong = /\b(file|berkas|pdf|softcopy|soft copy|salinan|unduh|download|donlot)\b/.test(t);
    const link = /\b(link|tautan)\b/.test(t);
    const weak = /\b(dokumen|full|lengkap|utuh|keseluruhan|seluruh|seluruhnya|naskah|buku)\b/.test(t);
    const ask = /\b(minta|mau|ingin|butuh|kirim|kirimkan|berikan|kasih|beri|download|unduh|donlot)\b/.test(t);
    const send = /\b(minta|kirim|kirimkan|berikan|kasih|beri)\b/.test(t);
    if (strong) return true;
    if (link) return words <= 6 && !isQuestion;
    if (weak && ask) return true;
    return send && words <= 5 && !isQuestion; // "tolong kirimkan PKB-nya"
  }

  const api = { buildIndex, buildContext, search, relevance, isFileRequest };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PKBSearch = api;
})(typeof window !== "undefined" ? window : globalThis);
