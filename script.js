// ====== PENGATURAN ======
const WORKER_URL = "https://long-resonance-a7cc.informasiteknologi73.workers.dev";

const chatBox = document.getElementById("chat-box");
const form = document.getElementById("chat-form");
const input = document.getElementById("user-input");
const btnSend = document.getElementById("btn-send");
const btnReset = document.getElementById("btn-reset");
const chips = document.getElementById("chips");
const dlg = document.getElementById("pasal-dialog");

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
let dlgPasal = null;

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
  chunks.forEach((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Pasal " + c.pasal;
    b.title = c.judul;
    b.addEventListener("click", () => openPasal(c.id));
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
function openPasal(id) {
  const c = PKB.find((x) => x.id === id);
  if (!c) return;
  dlgPasal = c;
  document.getElementById("dlg-title").textContent = "Pasal " + c.pasal + " — " + c.judul.replace(/\s+/g, " ");
  document.getElementById("dlg-meta").textContent = "BAB " + c.bab + " · " + titleCase(c.babtitle) + " · halaman " + c.page;
  document.getElementById("dlg-body").textContent = c.text;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector(".dlg-body").scrollTop = 0;
}
document.getElementById("dlg-close").addEventListener("click", () => dlg.close());
dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
document.getElementById("dlg-ask").addEventListener("click", () => {
  if (!dlgPasal) return;
  const c = dlgPasal;
  dlg.close();
  sendQuestion("Jelaskan isi Pasal " + c.pasal + " (" + c.judul.replace(/\s+/g, " ") + ") secara ringkas dan mudah dipahami.");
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
  if (isOffTopic(text)) {
    addMessage("bot", REFUSAL); // tidak memanggil AI dan tidak masuk riwayat
    return;
  }
  history.push({ role: "user", content: text });

  const botDiv = addMessage("bot", "Sedang mencari di PKB...");
  setBusy(true);

  try {
    const userMsgs = history.filter((m) => m.role === "user").map((m) => m.content);
    const { context, chunks } = PKBSearch.buildContext(INDEX, userMsgs);

    const res = await fetch(WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history.slice(-8), context }),
    });

    let data = null;
    try { data = await res.json(); }
    catch (_) { throw new Error("Respons server tidak valid (HTTP " + res.status + ")"); }

    if (!res.ok || data.error) {
      botDiv.textContent = "[Error: " + (data.error || "HTTP " + res.status) + "]";
      history.pop();
    } else {
      renderBot(botDiv, data.reply);
      addSources(botDiv, chunks);
      history.push({ role: "assistant", content: data.reply });
    }
  } catch (err) {
    botDiv.textContent = "Gagal terhubung ke server: " + err.message;
    history.pop();
  } finally {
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
