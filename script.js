const chatBox = document.getElementById("chat-box");
const form = document.getElementById("chat-form");
const input = document.getElementById("user-input");
const btnSend = document.getElementById("btn-send");
const btnReset = document.getElementById("btn-reset");

const chips = document.getElementById("chips");

let history = [];

// Tinggi kotak ketik mengikuti isi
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
chips.addEventListener("click", (e) => {
  if (e.target.tagName !== "BUTTON") return;
  input.value = e.target.textContent;
  autoSize();
  input.focus();
});

function addMessage(role, text) {
  const div = document.createElement("div");
  div.className = "msg " + role;
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
  return div;
}

// Tampilkan jawaban bot sebagai Markdown (tebal, daftar, tabel, dll) dengan aman.
// Hasil Markdown disaring DOMPurify, jadi tidak ada script/HTML berbahaya yang lolos.
function renderBot(el, text) {
  if (!window.marked || !window.DOMPurify) {
    el.textContent = text; // cadangan: tampil sebagai teks biasa
    return;
  }
  const rawHtml = window.marked.parse(text, { breaks: true, gfm: true });
  const cleanHtml = window.DOMPurify.sanitize(rawHtml, { ADD_ATTR: ["target"] });

  el.classList.add("md");
  el.innerHTML = cleanHtml;

  // Tabel: pakai gaya Bootstrap dan bungkus agar bisa digeser di layar sempit
  el.querySelectorAll("table").forEach((t) => {
    t.classList.add("table", "table-sm", "table-bordered");
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    t.parentNode.insertBefore(wrap, t);
    wrap.appendChild(t);
  });

  // Link dibuka di tab baru
  el.querySelectorAll("a").forEach((a) => {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  });
}

function resetChat() {
  history = [];
  chips.hidden = false;
  chatBox.innerHTML = "";
  addMessage("bot", "Halo! Ada yang bisa saya bantu?");
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;

  input.value = "";
  autoSize();
  chips.hidden = true;
  addMessage("user", text);
  history.push({ role: "user", content: text });

  const botDiv = addMessage("bot", "Sedang berpikir...");
  input.disabled = true;
  btnSend.disabled = true;
  btnReset.disabled = true; // cegah reset saat jawaban masih diproses

  try {
    // path relatif: bekerja di http://SERVER/Testbot/ maupun di root
    const res = await fetch("https://long-resonance-a7cc.informasiteknologi73.workers.dev", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history }),
    });

    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      throw new Error("Respons server tidak valid (HTTP " + res.status + ")");
    }

    if (!res.ok || data.error) {
      botDiv.textContent = "[Error: " + (data.error || "HTTP " + res.status) + "]";
      history.pop(); // pesan user gagal diproses, jangan disimpan di riwayat
    } else {
      renderBot(botDiv, data.reply);
      history.push({ role: "assistant", content: data.reply });
    }
  } catch (err) {
    botDiv.textContent = "Gagal terhubung ke server: " + err.message;
    history.pop();
  } finally {
    input.disabled = false;
    btnSend.disabled = false;
    btnReset.disabled = false;
    input.focus();
    chatBox.scrollTop = chatBox.scrollHeight;
  }
});

btnReset.addEventListener("click", resetChat);
resetChat();
