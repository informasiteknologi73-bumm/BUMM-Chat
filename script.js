// ====== PENGATURAN ======
const WORKER_URL = "https://long-resonance-a7cc.informasiteknologi73.workers.dev";
const REQUEST_TIMEOUT_MS = 30000; // batas tunggu jawaban
const PING_TIMEOUT_MS = 8000;     // batas tunggu cek koneksi awal

const chatBox = document.getElementById("chat-box");
const form = document.getElementById("chat-form");
const input = document.getElementById("user-input");
const btnSend = document.getElementById("btn-send");
const btnReset = document.getElementById("btn-reset");
const chips = document.getElementById("chips");
const dlg = document.getElementById("pasal-dialog");
const netWarn = document.getElementById("net-warn");
const DEBUG = new URLSearchParams(location.search).has("debug"); // tambahkan ?debug di alamat untuk melihat waktu

const STARTERS = [
  "Bagaimana cara menghitung upah lembur?",
  "Berapa hak cuti tahunan saya?",
  "Izin khusus apa saja yang diberikan perusahaan?",
  "Bagaimana ketentuan cuti hamil dan melahirkan?",
  "Apa saja jenis sanksi dan surat peringatan?",
  "Bagaimana ketentuan pesangon jika terjadi PHK?",
];

let history = [];
let PKB = [];
let INDEX = null;
let busy = false;
let dlgAsk = null;

// ---------- Tampilan dasar ----------
function autoSize() {
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
}
input.addEventListener("input", autoSize);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    btnSend.click();
  }
});

function addMessage(role, text) {
  const div = document.createElement("div");
  div.className = "msg " + role;
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
  return div;
}

function renderBot(el, text) {
  if (!window.marked || !window.DOMPurify) { el.textContent = text; return; }
  const raw = window.marked.parse(text, { breaks: true, gfm: true });
  el.classList.add("md");
  el.innerHTML = window.DOMPurify.sanitize(raw, { ADD_ATTR: ["target"] });
  el.querySelectorAll("table").forEach((t) => {
    t.classList.add("table", "table-sm", "table-bordered");
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    t.parentNode.insertBefore(wrap, t);
    wrap.appendChild(t);
  });
  el.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
}

function addSources(el, chunks) {
  if (!chunks.length) return;
  const box = document.createElement("div");
  box.className = "sources";
  const label = document.createElement("span");
  label.textContent = "Pasal yang dibaca:";
  box.appendChild(label);
  // kelompokkan per pasal (Pasal 2 terdiri atas banyak istilah)
  const groups = [];
  chunks.forEach((c) => {
    let g = groups.find((x) => x.pasal === c.pasal);
    if (!g) { g = { pasal: c.pasal, items: [] }; groups.push(g); }
    g.items.push(c);
  });
  groups.forEach((g) => {
    const b = document.createElement("button");
    b.type = "button";
    const first = g.items[0];
    if (!first.butir) {
      b.textContent = "Pasal " + g.pasal;
      b.title = first.judul;
      b.addEventListener("click", () => openPasal(first.id));
    } else if (g.items.length === 1) {
      b.textContent = "Pasal " + g.pasal + " butir " + first.butir;
      b.title = first.judul;
      b.addEventListener("click", () => openPasal(first.id));
    } else {
      b.textContent = "Pasal " + g.pasal + " (" + g.items.length + " istilah)";
      b.title = first.grup || "";
      b.addEventListener("click", () => openPasalNumber(g.pasal));
    }
    box.appendChild(b);
  });
  el.appendChild(box);
}

function titleCase(s) {
  return (s || "").toLowerCase()
    .replace(/(^|\s|\/|\()([a-z])/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(Dan|Untuk|Dari|Di|Ke|Yang)\b/g, (w) => w.toLowerCase())
    .replace(/\bPhk\b/g, "PHK");
}

// ---------- Dialog isi pasal ----------
function showDialog(title, meta, text, askText) {
  document.getElementById("dlg-title").textContent = title;
  document.getElementById("dlg-meta").textContent = meta;
  document.getElementById("dlg-body").textContent = text;
  dlgAsk = askText;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector(".dlg-body").scrollTop = 0;
}
function openPasal(id) {
  const c = PKB.find((x) => x.id === id);
  if (!c) return;
  const judul = c.judul.replace(/\s+/g, " ");
  if (c.butir) {
    showDialog("Pasal " + c.pasal + " butir " + c.butir + " — " + judul,
      "BAB " + c.bab + " · " + titleCase(c.babtitle) + " · " + (c.grup || "") + " · halaman " + c.page,
      c.text, "Jelaskan arti istilah \"" + judul + "\" menurut Pasal 2 PKB.");
  } else {
    showDialog("Pasal " + c.pasal + " — " + judul,
      "BAB " + c.bab + " · " + titleCase(c.babtitle) + " · halaman " + c.page,
      c.text, "Jelaskan isi Pasal " + c.pasal + " (" + judul + ") secara ringkas dan mudah dipahami.");
  }
}
function openPasalNumber(n) {
  const list = PKB.filter((x) => x.pasal === n);
  if (!list.length) return;
  const c = list[0];
  showDialog("Pasal " + n + " — " + (c.grup || c.judul),
    "BAB " + c.bab + " · " + titleCase(c.babtitle) + " · mulai halaman " + c.page,
    list.map((x) => x.text).join("\n\n"),
    "Jelaskan isi Pasal " + n + " secara ringkas dan mudah dipahami.");
}
document.getElementById("dlg-close").addEventListener("click", () => dlg.close());
dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
document.getElementById("dlg-ask").addEventListener("click", () => {
  if (!dlgAsk) return;
  const q = dlgAsk;
  dlg.close();
  sendQuestion(q);
});

// ---------- Chat ----------
function resetChat() {
  history = [];
  chips.hidden = false;
  chatBox.innerHTML = "";
  addMessage("bot",
    "Halo! Saya Panduan PKB. Tanyakan apa saja tentang hak dan kewajiban Anda di PKB PT BUMM " +
    "(misalnya lembur, cuti, tunjangan, sanksi, atau PHK). Saya akan menjawab berdasarkan pasal-pasalnya " +
    "dan menyebutkan nomor pasal sebagai rujukan.");
}

function buildChips() {
  chips.innerHTML = "";
  STARTERS.forEach((t) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = t;
    b.addEventListener("click", () => sendQuestion(t));
    chips.appendChild(b);
  });
}

const PKB_FILE = "PKB_2025-2027.pdf"; // letakkan di folder yang sama dengan index.html

function addDownloadCard() {
  const div = document.createElement("div");
  div.className = "msg bot filecard";
  const p = document.createElement("p");
  p.textContent = "Berikut file PKB lengkap PT Bina Usaha Mandiri Mizusawa (berlaku 1 Juni 2025 - 31 Mei 2027).";
  const meta = document.createElement("small");
  meta.textContent = "PDF · 82 halaman · sekitar 520 KB";
  const row = document.createElement("div");
  row.className = "filecard-actions";
  const dl = document.createElement("a");
  dl.href = PKB_FILE; dl.setAttribute("download", PKB_FILE); dl.className = "btn-file primary";
  dl.textContent = "Unduh PKB (PDF)";
  const open = document.createElement("a");
  open.href = PKB_FILE; open.target = "_blank"; open.rel = "noopener noreferrer"; open.className = "btn-file";
  open.textContent = "Buka di tab baru";
  row.appendChild(dl); row.appendChild(open);
  div.appendChild(p); div.appendChild(meta); div.appendChild(row);
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
}

const REFUSAL =
  "Maaf, saya hanya bisa menjawab pertanyaan seputar isi PKB PT Bina Usaha Mandiri Mizusawa " +
  "(misalnya lembur, cuti, upah, tunjangan, sanksi, atau PHK). Silakan ajukan pertanyaan yang berkaitan dengan PKB.";
const OFFTOPIC_MIN_SCORE = 3.0;

function isGreeting(t) {
  return /^(halo+|hai+|hi+|hello|selamat (pagi|siang|sore|malam)|terima kasih|makasih|thanks?|ok(e|ay)?)[\s!.,]*$/i.test(t.trim());
}

// true bila pertanyaan jelas tidak berkaitan dengan PKB
function isOffTopic(text) {
  const r = PKBSearch.relevance(INDEX, text);
  if (r.score >= OFFTOPIC_MIN_SCORE) return false;
  // pertanyaan lanjutan yang sangat singkat ("yang tadi bagaimana?") tetap diteruskan
  const hasAnswer = history.some((m) => m.role === "assistant");
  return !(hasAnswer && r.words <= 3);
}

function setBusy(v) {
  busy = v;
  input.disabled = v;
  btnSend.disabled = v;
  btnReset.disabled = v;
}

async function sendQuestion(text) {
  text = (text || "").trim();
  if (!text || busy) return;
  if (!INDEX) { addMessage("bot", "Data PKB belum termuat. Muat ulang halaman."); return; }

  input.value = "";
  autoSize();
  chips.hidden = true;
  addMessage("user", text);

  if (isGreeting(text)) {
    addMessage("bot", "Halo! Silakan tanyakan hal yang berkaitan dengan PKB, misalnya lembur, cuti, tunjangan, sanksi, atau PHK.");
    return;
  }
  if (PKBSearch.isFileRequest(text)) {
    addDownloadCard(); // tidak memanggil AI dan tidak masuk riwayat
    return;
  }
  if (isOffTopic(text)) {
    addMessage("bot", REFUSAL); // tidak memanggil AI dan tidak masuk riwayat
    return;
  }
  history.push({ role: "user", content: text });

  const botDiv = addMessage("bot", "Sedang mencari di PKB...");
  setBusy(true);
  const t0 = performance.now();
  const slowTimer = setTimeout(() => {
    if (botDiv.textContent.startsWith("Sedang mencari")) {
      botDiv.textContent = "Masih diproses... server atau jaringan sedang lambat, mohon tunggu sebentar.";
    }
  }, 10000);

  try {
    const userMsgs = history.filter((m) => m.role === "user").map((m) => m.content);
    const { context, chunks } = PKBSearch.buildContext(INDEX, userMsgs);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(WORKER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-8), context }),
        signal: ctrl.signal,
      });
    } catch (e) {
      const err = new Error(e.name);
      if (e.name === "AbortError") {
        err.userMessage = "Server tidak merespons dalam " + REQUEST_TIMEOUT_MS / 1000 + " detik. " +
          "Akses ke server chatbot mungkin sedang diblokir atau sangat lambat di jaringan ini. " +
          "Coba ganti jaringan atau DNS (1.1.1.1 / 8.8.8.8), lalu kirim ulang pertanyaan.";
      } else {
        err.userMessage = "Tidak bisa menjangkau server chatbot dari jaringan ini (kemungkinan diblokir). " +
          "Coba ganti jaringan atau DNS (1.1.1.1 / 8.8.8.8), lalu kirim ulang pertanyaan.";
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    let data = null;
    try { data = await res.json(); }
    catch (_) { throw new Error("Respons server tidak valid (HTTP " + res.status + ")"); }

    if (!res.ok || data.error) {
      botDiv.textContent = "[Error: " + (data.error || "HTTP " + res.status) + "]";
      history.pop();
    } else {
      renderBot(botDiv, data.reply);
      addSources(botDiv, chunks);
      if (DEBUG) {
        const total = (performance.now() - t0) / 1000;
        const groq = (data.ms || 0) / 1000;
        const note = document.createElement("div");
        note.className = "timing";
        note.textContent = "Waktu: total " + total.toFixed(1) + " dtk | Groq " + groq.toFixed(1) +
          " dtk | jaringan dan lainnya " + Math.max(0, total - groq).toFixed(1) + " dtk";
        botDiv.appendChild(note);
      }
      history.push({ role: "assistant", content: data.reply });
    }
  } catch (err) {
    botDiv.textContent = err.userMessage || "Gagal terhubung ke server: " + err.message;
    history.pop();
  } finally {
    clearTimeout(slowTimer);
    setBusy(false);
    input.focus();
    chatBox.scrollTop = chatBox.scrollHeight;
  }
}

form.addEventListener("submit", (e) => { e.preventDefault(); sendQuestion(input.value); });
btnReset.addEventListener("click", resetChat);

// ---------- Mulai ----------
buildChips();
resetChat();
fetch("pkb.json")
  .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
  .then((data) => { PKB = data; INDEX = PKBSearch.buildIndex(PKB); })
  .catch((err) => addMessage("bot", "Gagal memuat data PKB (pkb.json): " + err.message +
    ". Jika dibuka dari file lokal, jalankan lewat Live Server."));

// ---------- Cek koneksi ke server saat halaman dibuka ----------
function checkServer() {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), PING_TIMEOUT_MS);
  // no-cors: cukup tahu server terjangkau; isi respons tidak dibaca
  fetch(WORKER_URL, { method: "GET", mode: "no-cors", cache: "no-store", signal: c.signal })
    .then(() => { netWarn.hidden = true; })
    .catch(() => { netWarn.hidden = false; })
    .finally(() => clearTimeout(t));
}
document.getElementById("net-retry").addEventListener("click", () => { netWarn.hidden = true; checkServer(); });
checkServer();
