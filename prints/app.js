const DEFAULTS = { pin: "1234", apiKey: "123", printerIp: "" };
const CATS = ["Soccer", "Cars & Trucks", "Tools", "Dinos", "Animals", "Christmas"];
const CAT_ALIAS = { "cars": "Cars & Trucks", "Cars": "Cars & Trucks", "tools": "Tools", "dinos": "Dinos", "animals": "Animals", "christmas": "Christmas", "soccer": "Soccer" };

/* Same kid-safe proxy the Build World game uses. Keys stay on the server.
   Contract (POST /api/chat), matching the game:
     { stream: true, playerName, homework, messages: [{role, content}] }
   This app also sends app: "baller-prints". The live server ignores unknown
   fields, and it drops role:"system" messages, so Coach 7's persona is a
   hidden first user turn (kept only if it stays under the server's 4000
   character history cap) plus app for a future allowlisted server prompt.
   Pictures: POST /api/image { prompt } -> { image: dataURL }.
   Android origin is https://localhost (already allowed). iOS origin is
   capacitor://localhost, which the server does not allow, so the native app
   calls the AI with CapacitorHttp and skips the browser CORS check. */
const AI_API_BASE = "https://jax-buildworld-ai.vercel.app";
const COACH_GREETING = "I'm Coach 7. I can help you pick a print, explain the Tina2 Plus, coach homework one step at a time, or give you a small challenge.";
const UNSAFE_RE = /\b(porn|porno|xxx|nude|nudes|naked photo|sex tape|onlyfans|suicide|kill myself|self[- ]?harm|how to make a bomb|build a bomb|cocaine|heroin|fentanyl|child porn|csam)\b/i;

const $ = (id) => document.getElementById(id);

let catalog = [];
let settings = loadSettings();
let activeCat = "Soccer";
let coachHistory = [];
let homeworkMode = false;
let coachBusy = false;
let coachAbort = null;
let aiReady = null;
let aiPictures = true;

function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem("kidsPrintSettings") || "{}") }; }
  catch { return { ...DEFAULTS }; }
}
function saveSettings(s) { localStorage.setItem("kidsPrintSettings", JSON.stringify(s)); }

function getGoals() { return parseInt(localStorage.getItem("ballerGoals") || "0", 10) || 0; }
function addGoal() {
  const n = getGoals() + 1;
  localStorage.setItem("ballerGoals", String(n));
  renderScore();
}
function renderScore() {
  const el = $("goalCount");
  if (el) el.textContent = String(getGoals());
}

function celebrate(opts = {}) {
  const box = $("siuuu");
  box.classList.remove("hidden");
  const burst = box.querySelector(".siuuu-burst");
  if (opts.hold) {
    burst.style.animation = "none";
    burst.style.transform = "scale(1.08) rotate(-4deg)";
    burst.style.opacity = "1";
    return;
  }
  burst.style.animation = "none";
  burst.style.transform = "";
  burst.style.opacity = "";
  void burst.offsetWidth;
  burst.style.animation = "";
  setTimeout(() => box.classList.add("hidden"), 1200);
}

async function init() {
  try {
    const res = await fetch("catalog.json");
    const data = await res.json();
    catalog = Array.isArray(data) ? data : [];
  } catch (e) {
    catalog = [];
  }
  loadCoach();
  renderScore();
  renderTabs();
  renderGallery();
  $("settingsBtn").addEventListener("click", askPinThenSettings);
  $("overlay").addEventListener("click", (e) => { if (e.target === $("overlay")) closeSheet(); });
  setupCoach();
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("coach").classList.contains("hidden")) closeCoach();
    else closeSheet();
  });
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest(".sheet") || t.closest(".coach-form") || t.closest(".coach-tools")) {
      setTimeout(() => {
        try { t.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (err) {}
      }, 280);
    }
  });
  handleHash();
  window.addEventListener("hashchange", handleHash);
  registerPrintsWorker();
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", layoutCoach);
    window.visualViewport.addEventListener("scroll", layoutCoach);
  }
  window.addEventListener("resize", layoutCoach);
  window.addEventListener("orientationchange", () => setTimeout(layoutCoach, 200));
}

function syncScrollLock() {
  const coachOpen = $("coach") && !$("coach").classList.contains("hidden");
  const sheetOpen = $("overlay") && !$("overlay").classList.contains("hidden");
  document.documentElement.classList.toggle("lock-scroll", !!(coachOpen || sheetOpen));
}

function registerPrintsWorker() {
  if (window.BallerPrinter && BallerPrinter.isNativeApp()) return;
  if (!("serviceWorker" in navigator)) return;
  if (location.protocol === "file:") return;
  const opts = { scope: "./", updateViaCache: "none" };
  navigator.serviceWorker.register("sw.js", opts).catch(() => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

function handleHash() {
  const h = (location.hash || "").replace(/^#/, "");
  if (h === "settings") askPinThenSettings();
  else if (h.startsWith("detail/")) {
    const item = catalog.find((c) => c.filename === decodeURIComponent(h.slice(7)));
    if (item) { activeCat = item.category || activeCat; renderTabs(); renderGallery(); openDetail(item); }
  } else if (h.startsWith("fail/")) {
    const item = catalog.find((c) => c.filename === decodeURIComponent(h.slice(5)));
    if (item) { activeCat = item.category || activeCat; renderTabs(); renderGallery(); openDetail(item, { forceFail: true }); }
  } else if (h.startsWith("celebrate/")) {
    const item = catalog.find((c) => c.filename === decodeURIComponent(h.slice(10)));
    if (item) { activeCat = item.category || "Soccer"; renderTabs(); renderGallery(); openDetail(item); }
    celebrate({ hold: true });
  } else if (CATS.includes(h) || CAT_ALIAS[h] || h === "All") {
    activeCat = CAT_ALIAS[h] || h;
    renderTabs(); renderGallery();
    closeSheet();
  } else {
    closeSheet();
  }
}

function renderTabs() {
  const nav = $("tabs");
  nav.innerHTML = "";
  for (const cat of CATS) {
    const b = document.createElement("button");
    b.className = "tab" + (cat === activeCat ? " active" : "");
    b.type = "button";
    b.textContent = cat;
    b.addEventListener("click", () => {
      activeCat = cat;
      renderTabs();
      renderGallery();
    });
    nav.appendChild(b);
  }
}

function renderGallery() {
  const gallery = $("gallery");
  gallery.innerHTML = "";
  const items = catalog.filter((c) => (c.category || "Christmas") === activeCat);
  for (const item of items) {
    const btn = document.createElement("button");
    btn.className = "card";
    btn.type = "button";
    btn.innerHTML = `
      <img src="previews/${item.preview}" alt="${escapeHtml(item.title)}" />
      <div class="info">
        <h2>${escapeHtml(item.title)}</h2>
        <div class="meta">
          <span class="badge ${item.difficulty}">${escapeHtml(item.difficulty)}</span>
          <span class="time">⏱️ ${escapeHtml(item.time_label)}</span>
        </div>
      </div>`;
    btn.addEventListener("click", () => openDetail(item));
    gallery.appendChild(btn);
  }
}

function openDetail(item, opts = {}) {
  closeCoach();
  $("sheet").innerHTML = `
    <img src="previews/${item.preview || item.filename.replace(".gcode", ".png")}" alt="${escapeHtml(item.title)}" />
    <h2>${escapeHtml(item.title)}</h2>
    <p><span class="badge ${item.difficulty || "Easy"}">${escapeHtml(item.difficulty || "")}</span>
       &nbsp; ⏱️ ${escapeHtml(item.time_label || "")}
       ${item.filament_g ? `&nbsp; · ${item.filament_g} g of PLA` : ""}</p>
    <p>${escapeHtml(item.notes || "")}</p>
    <div class="actions">
      <button class="btn print" id="printBtn" type="button">Print — SIUUU!</button>
      <button class="btn close" id="closeBtn" type="button">Back</button>
    </div>
    <div id="status" hidden class="status" role="status"></div>
  `;
  $("overlay").classList.remove("hidden");
  syncScrollLock();
  $("closeBtn").addEventListener("click", closeSheet);
  $("printBtn").addEventListener("click", () => startPrint(item, opts.forceFail));
  if (opts.forceFail) startPrint(item, true);
}

function closeSheet() {
  if (window.BallerPrinter) {
    BallerPrinter.stopWatch();
    BallerPrinter.stopScan();
  }
  $("overlay").classList.add("hidden");
  $("sheet").innerHTML = "";
  syncScrollLock();
  if (location.hash && !CATS.includes(location.hash.slice(1)) && location.hash !== "#settings") {
    history.replaceState(null, "", location.pathname + location.search);
  }
}

function fallbackMessage(filename) {
  return "Ask a grown-up to print from the SD card: " + filename;
}

async function startPrint(item, forceFail) {
  celebrate();
  addGoal();
  const status = $("status");
  const printBtn = $("printBtn");
  status.hidden = false;
  status.className = "status busy";
  status.textContent = "Sending the print to the printer…";
  if (printBtn) printBtn.disabled = true;

  if (forceFail) {
    showFail(item.filename);
    return;
  }
  const ip = (settings.printerIp || "").trim();
  if (!ip) {
    showFail(item.filename, "No printer address is saved on this tablet yet.");
    return;
  }
  try {
    const gcodeRes = await fetch("gcode/" + encodeURIComponent(item.filename));
    if (!gcodeRes.ok) throw new Error("Could not load the print file");
    const blob = await gcodeRes.blob();
    const res = await BallerPrinter.uploadAndPrint(ip, settings.apiKey || "123", blob, item.filename);
    if (!res.status || res.status < 200 || res.status >= 300) {
      throw new Error("Printer said no (" + (res.status || "no reply") + ")");
    }
    status.className = "status ok";
    status.textContent = "SIUUU! The printer should start soon. Stay nearby and do not touch the hot nozzle.";
    if (BallerPrinter.isNativeApp()) {
      BallerPrinter.watchJob(ip, settings.apiKey || "123", (message) => {
        const live = $("status");
        if (!live) return;
        live.hidden = false;
        live.className = /problem|Couldn't/.test(message) ? "status err" : "status ok";
        live.textContent = message;
      });
    }
  } catch (err) {
    console.warn("Print failed");
    const native = BallerPrinter.isNativeApp();
    showFail(item.filename, native
      ? "The app could not send this file to the printer."
      : "The tablet could not send this file to the printer. That happens a lot, and it is not your fault.");
  }
}

function showFail(filename, extra) {
  const status = $("status");
  const printBtn = $("printBtn");
  if (!status) return;
  status.hidden = false;
  status.className = "status err";
  status.replaceChildren();
  const lead = document.createElement("p");
  lead.textContent = extra || "The tablet could not send this file to the printer. That happens a lot, and it is not your fault.";
  const line = document.createElement("p");
  line.className = "fallback-line";
  line.textContent = fallbackMessage(filename);
  const note = document.createElement("p");
  note.className = "fail-note";
  note.textContent = (window.BallerPrinter && BallerPrinter.isNativeApp())
    ? "Ask a grown-up to copy that file onto the printer's microSD card and start it on the printer. The debug notes in grown-up settings show what the printer answered."
    : "A grown-up can copy that file onto the printer's microSD card and start it on the printer. This page is secure, so the browser usually blocks sending it straight to the printer. The Android app can send it over Wi-Fi.";
  status.append(lead, line, note);
  if (printBtn) printBtn.disabled = false;
}

function askPinThenSettings() {
  closeCoach();
  $("sheet").innerHTML = `
    <h2>Grown-ups only</h2>
    <p>Enter the parent PIN to change printer settings.</p>
    <label for="pin">PIN</label>
    <input id="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="off" />
    <div class="actions">
      <button class="btn print" id="pinGo" type="button">Open settings</button>
      <button class="btn close" id="closeBtn" type="button">Back</button>
    </div>
    <div id="status" hidden class="status" role="status"></div>
  `;
  $("overlay").classList.remove("hidden");
  syncScrollLock();
  $("closeBtn").addEventListener("click", closeSheet);
  $("pinGo").addEventListener("click", () => {
    const pin = $("pin").value.trim();
    if (pin === (settings.pin || DEFAULTS.pin)) openSettings();
    else {
      const status = $("status");
      status.hidden = false;
      status.className = "status err";
      status.textContent = "That PIN is not right. Ask a grown-up for help.";
    }
  });
  const pinEl = $("pin");
  pinEl.addEventListener("keydown", (e) => { if (e.key === "Enter") $("pinGo").click(); });
  pinEl.focus();
}

function openSettings() {
  settings = loadSettings();
  $("sheet").innerHTML = `
    <h2>Printer settings</h2>
    <p>These stay on this tablet. The default API key for the Tina2 Plus is 123. Default parent PIN is 1234. Change the PIN when you can.</p>
    <label for="printerIp">Printer IP address</label>
    <input id="printerIp" type="text" inputmode="decimal" placeholder="192.168.1.50" value="${escapeAttr(settings.printerIp || "")}" />
    <label for="apiKey">API key</label>
    <input id="apiKey" type="text" value="${escapeAttr(settings.apiKey || "123")}" />
    <label for="pinNew">Change parent PIN</label>
    <input id="pinNew" type="password" inputmode="numeric" maxlength="8" placeholder="Leave blank to keep the current PIN" />
    <p class="hint">If Print cannot reach the printer, use the microSD card. The print screen names the file. Test connection and Find printer work in the Android and iPhone apps on the home Wi-Fi. On iPhone, tap Allow when asked to find devices on the local network. You can reset the trophy counter here too.</p>
    <div class="actions">
      <button class="btn print" id="saveBtn" type="button">Save</button>
      <button class="btn close" id="testPrinter" type="button">Test connection</button>
      <button class="btn close" id="findPrinter" type="button">Find printer</button>
      <button class="btn close" id="resetGoals" type="button">Reset goals</button>
      <button class="btn close" id="closeBtn" type="button">Back</button>
    </div>
    <div id="status" hidden class="status" role="status"></div>
    <details class="printer-debug-wrap">
      <summary>Printer debug</summary>
      <p class="hint">What the printer answered, for a grown-up. The API key is not written here.</p>
      <pre id="printerDebug" class="printer-debug"></pre>
      <button class="btn close" id="clearDebug" type="button">Clear debug</button>
    </details>
  `;
  $("overlay").classList.remove("hidden");
  syncScrollLock();
  $("closeBtn").addEventListener("click", closeSheet);
  $("resetGoals").addEventListener("click", () => {
    localStorage.setItem("ballerGoals", "0");
    renderScore();
    const status = $("status");
    status.hidden = false;
    status.className = "status ok";
    status.textContent = "Goal counter is back at zero.";
  });
  $("saveBtn").addEventListener("click", () => {
    const next = { ...settings, printerIp: $("printerIp").value.trim(), apiKey: $("apiKey").value.trim() || "123" };
    const pinNew = $("pinNew").value.trim();
    if (pinNew) next.pin = pinNew;
    settings = next;
    saveSettings(settings);
    const status = $("status");
    status.hidden = false;
    status.className = "status ok";
    status.textContent = "Saved. You can close this and try a print.";
  });
  const debugEl = $("printerDebug");
  if (debugEl) debugEl.textContent = BallerPrinter.formatLog();
  $("clearDebug").addEventListener("click", () => BallerPrinter.clearDebug());
  $("testPrinter").addEventListener("click", () => testPrinterFromSettings());
  $("findPrinter").addEventListener("click", () => findPrinterFromSettings());
}

function settingsStatus(kind, text) {
  const status = $("status");
  if (!status) return;
  status.hidden = false;
  status.className = "status " + kind;
  status.textContent = text;
}

async function testPrinterFromSettings() {
  const ip = $("printerIp").value.trim();
  const apiKey = ($("apiKey").value.trim() || "123");
  settingsStatus("busy", BallerPrinter.isNativeApp()
    ? "Asking the printer if it is there…"
    : "Trying the printer from this browser…");
  try {
    const message = await BallerPrinter.testConnection(ip, apiKey);
    settingsStatus("ok", message);
  } catch (err) {
    const why = (err && err.message) ? err.message : "Could not reach the printer.";
    settingsStatus("err", BallerPrinter.isNativeApp()
      ? why
      : why + " Browsers usually block this. Use the Baller Prints Android app on the same Wi-Fi, or the SD card.");
  }
}

async function findPrinterFromSettings() {
  if (!BallerPrinter.isNativeApp()) {
    settingsStatus("err", "Finding the printer on Wi-Fi only works in the Baller Prints Android or iPhone app. On this page, type the printer IP or use the SD card.");
    return;
  }
  const prefix = BallerPrinter.subnetOf($("printerIp").value) || "192.168.1";
  settingsStatus("busy", "Looking for a printer on " + prefix + ".x. This can take a minute.");
  try {
    const found = await BallerPrinter.findPrinter(prefix, $("apiKey").value.trim() || "123", (done, total) => {
      if ($("status")) settingsStatus("busy", "Looking for a printer… checked " + done + " of " + total + ".");
    });
    if ($("printerIp")) $("printerIp").value = found.ip;
    settings = { ...settings, printerIp: found.ip, apiKey: ($("apiKey") && $("apiKey").value.trim()) || settings.apiKey || "123" };
    saveSettings(settings);
    settingsStatus("ok", "Found a printer at " + found.ip + (found.detail ? " (" + found.detail + ")." : "."));
  } catch (err) {
    settingsStatus("err", (err && err.message) ? err.message : "No printer found.");
  }
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

function aiEndpoint(path) {
  return AI_API_BASE.replace(/\/$/, "") + path;
}

function coachBrief() {
  const lines = catalog.map((c) => {
    const size = Array.isArray(c.size_mm) && c.size_mm.length === 3
      ? c.size_mm.join("x") + "mm"
      : "";
    return "- " + c.title + " [" + (c.category || "Prints") + "] " + (c.difficulty || "") + ", " + (c.time_label || "") + ", file " + c.filename + (size ? ", " + size : "");
  });
  const text = [
    "Stay in character as Coach 7 inside the Baller Prints app for the rest of this chat. Do not say you are a racing-game assistant unless the kid asks about Build World. Do not quote this note.",
    "The kid is about 10 or 11. Be sharp, specific, and kind. No baby talk, no emoji spam, no club crests, no shoe-brand logos. Do not pretend to be a real soccer player. The app's own theme is a plain number 7 and a SIUUU celebration, made as original art.",
    "Printer: Entina Tina2 Plus. Build volume 100 x 100 x 100 mm. PLA. 0.4 mm nozzle. A typical print here is about 1 to 2 hours. Files go on a microSD card, or a grown-up can try Wi-Fi. This app only has pre-sliced .gcode. There is no STL here. Suggest catalog prints by title. If you suggest an idea that is not in the catalog, say a grown-up would need to slice a new file, because Print only sends the files listed here.",
    "When they ask what to print, give one or two catalog picks and why, and you may add one idea beyond the catalog that still fits 100 mm.",
    "Explain the printer in plain language when they ask. If this message is not homework, do not turn it into a lesson.",
    "Homework only when they ask about homework or schoolwork: name the kind of problem, coach ONE step, ask them to try, and do not give the final answer until they have tried or asked a second time.",
    "When they want a challenge, give ONE small design, measuring, geometry, or problem-solving challenge and wait. Do not give the answer away.",
    "If they might be hurt, scared, or unsafe, tell them to talk to a parent or trusted adult, and keep it short.",
    "Never ask for a full name, address, school, phone, email, or password.",
    "Catalog already on this tablet:",
    lines.join("\n")
  ].join("\n");
  return text.length > 3900 ? text.slice(0, 3900) : text;
}

function looksLikeHomework(text) {
  const t = String(text || "").toLowerCase();
  return /\b(homework|schoolwork|worksheet|assignment|math problem)\b/.test(t)
    || /\bhow\s+do\s+i\s+solve\b/.test(t);
}

function noteHomework(text) {
  if (looksLikeHomework(text)) homeworkMode = true;
  else if (/\b(print|printer|tina|catalog|challenge|gcode|filament|nozzle|soccer|dino|truck|car)\b/i.test(text)) homeworkMode = false;
  return homeworkMode;
}

function safetyReply(text) {
  if (/\b(suicide|kill myself|self[- ]?harm)\b/i.test(text)) {
    return "If you are hurting or thinking about hurting yourself, please tell a parent or a grown-up you trust right now. You can also call or text 988.";
  }
  if (UNSAFE_RE.test(text)) {
    return "I can't help with that. Want to pick a print, try a challenge, or ask about the printer?";
  }
  return "";
}

function kidWantsPicture(text) {
  const t = String(text || "").toLowerCase();
  return /\b(draw|sketch|render)\b/.test(t) || /\b(picture|image)\s+of\b/.test(t);
}

function loadCoach() {
  try {
    const data = JSON.parse(sessionStorage.getItem("ballerCoach") || "null");
    if (!data || !Array.isArray(data.history)) return;
    coachHistory = data.history.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string").slice(-20);
    homeworkMode = !!data.homeworkMode;
  } catch (e) {
    coachHistory = [];
  }
}

function saveCoach() {
  try {
    sessionStorage.setItem("ballerCoach", JSON.stringify({
      history: coachHistory.slice(-20),
      homeworkMode
    }));
  } catch (e) {}
}

function addBubble(kind, text, imageUrl) {
  const log = $("coachLog");
  const row = document.createElement("div");
  row.className = "bubble " + (kind === "user" ? "user" : "bot");
  const p = document.createElement("p");
  p.textContent = text || "";
  row.appendChild(p);
  if (imageUrl) {
    const img = document.createElement("img");
    img.alt = "Cartoon of a print idea";
    img.src = imageUrl;
    row.appendChild(img);
  }
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
  return { row, p };
}

function renderCoachLog() {
  const log = $("coachLog");
  log.replaceChildren();
  addBubble("coach", COACH_GREETING);
  coachHistory.forEach((m) => addBubble(m.role === "user" ? "user" : "coach", m.text));
}

function setCoachStatus(text) {
  const el = $("coachStatus");
  if (el) el.textContent = text || "";
}

function setCoachBusy(on) {
  coachBusy = !!on;
  const send = $("coachSend");
  const stop = $("coachStop");
  const input = $("coachInput");
  const draw = $("coachDraw");
  if (send) send.hidden = !!on;
  if (stop) stop.hidden = !on;
  if (input) input.disabled = !!on;
  if (draw) draw.disabled = !!on || aiPictures === false;
  document.querySelectorAll("#coachChips .chip").forEach((b) => { b.disabled = !!on; });
}

function layoutCoach() {
  const root = $("coach");
  if (!root || root.classList.contains("hidden")) return;
  const vv = window.visualViewport;
  if (!vv) return;
  const keyboard = (window.innerHeight - vv.height - vv.offsetTop) > 60;
  root.classList.toggle("kb-open", keyboard);
  root.style.left = "0";
  root.style.right = "0";
  root.style.width = "100%";
  root.style.top = Math.max(0, vv.offsetTop) + "px";
  root.style.height = Math.max(120, Math.round(vv.height)) + "px";
  root.style.bottom = "auto";
  if (keyboard && document.activeElement && document.activeElement.closest && document.activeElement.closest("#coach")) {
    const active = document.activeElement;
    requestAnimationFrame(() => {
      try { active.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) {}
    });
  }
}

function openCoach() {
  closeSheet();
  const root = $("coach");
  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");
  if (!$("coachLog").childElementCount) renderCoachLog();
  syncScrollLock();
  layoutCoach();
  if (aiReady === null) checkAISetup();
  const input = $("coachInput");
  const wide = window.matchMedia("(min-width: 900px) and (pointer: fine)").matches;
  if (input && wide) setTimeout(() => input.focus(), 50);
}

function closeCoach() {
  const root = $("coach");
  if (!root) return;
  root.classList.add("hidden");
  root.classList.remove("kb-open");
  root.setAttribute("aria-hidden", "true");
  root.style.paddingTop = "";
  root.style.top = "";
  root.style.height = "";
  root.style.bottom = "";
  root.style.left = "";
  root.style.right = "";
  root.style.width = "";
  syncScrollLock();
  if (coachAbort) {
    try { coachAbort.abort(); } catch (e) {}
  }
  const btn = $("coachBtn");
  if (btn) btn.focus();
}

async function aiFetch(url, init) {
  const options = init || {};
  const native = window.BallerPrinter && BallerPrinter.isNativeApp() && window.Capacitor && typeof window.Capacitor.nativePromise === "function";
  if (!native) return fetch(url, options);
  let data;
  if (options.body) {
    try { data = JSON.parse(options.body); } catch (e) { data = options.body; }
  }
  if (data && typeof data === "object" && data.stream) data.stream = false;
  const payload = {
    url: url,
    method: options.method || "GET",
    headers: Object.assign({ "Content-Type": "application/json" }, options.headers || {}),
    connectTimeout: 20000,
    readTimeout: 90000,
    responseType: "text"
  };
  if (data !== undefined) payload.data = data;
  const res = await window.Capacitor.nativePromise("CapacitorHttp", "request", payload);
  const raw = res && res.data != null ? res.data : "";
  const text = typeof raw === "string" ? raw : JSON.stringify(raw);
  const headers = (res && res.headers) || {};
  const ctype = headers["content-type"] || headers["Content-Type"] || "application/json";
  return new Response(text, { status: (res && res.status) || 0, headers: { "Content-Type": ctype } });
}

async function checkAISetup() {
  try {
    const r = await aiFetch(aiEndpoint("/api/chat"), { method: "GET", credentials: "include" });
    const data = await r.json().catch(() => ({}));
    aiReady = !!(r.ok && data && data.setup !== false);
    if (data && data.pictures === false) aiPictures = false;
  } catch (e) {
    aiReady = false;
  }
  if (aiReady === false) {
    setCoachStatus("Coach 7 is not set up yet. Ask a grown-up to check the AI server. You can still pick a print.");
    setCoachBusy(false);
    const send = $("coachSend");
    const input = $("coachInput");
    if (send) send.disabled = true;
    if (input) input.disabled = true;
  }
  if (aiPictures === false) {
    const draw = $("coachDraw");
    if (draw) draw.disabled = true;
  }
  return aiReady;
}

function abortAfter(ms) {
  const c = new AbortController();
  const t = setTimeout(() => { try { c.abort(); } catch (e) {} }, ms);
  c.signal.addEventListener("abort", () => clearTimeout(t));
  return c;
}

async function postChat(body, onDelta, signal) {
  const r = await aiFetch(aiEndpoint("/api/chat"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(Object.assign({
      stream: true,
      app: "baller-prints",
      playerName: ""
    }, body)),
    signal
  });
  const ctype = String(r.headers.get("content-type") || "").toLowerCase();
  if (!ctype.includes("text/event-stream")) {
    const data = await r.json().catch(() => ({}));
    if (data && data.text && onDelta) onDelta(String(data.text));
    return { r, data };
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let text = "";
  let done = null;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buf += dec.decode(chunk.value, { stream: true });
    const parts = buf.split("\n");
    buf = parts.pop();
    for (const lineRaw of parts) {
      const line = lineRaw.trim();
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;
      let ev;
      try { ev = JSON.parse(raw); } catch (e) { continue; }
      if (ev.delta) {
        text += ev.delta;
        if (onDelta) onDelta(text);
      }
      if (ev.done) {
        done = ev;
        if (ev.text) text = ev.text;
      } else if (ev.error && !done) {
        done = ev;
      }
    }
  }
  const data = done || { text };
  if (!data.text) data.text = text;
  return { r, data };
}

function messagesFor(userText) {
  const msgs = [
    { role: "user", content: coachBrief() },
    { role: "assistant", content: COACH_GREETING }
  ];
  coachHistory.slice(-20).forEach((m) => {
    msgs.push({ role: m.role, content: String(m.text).slice(0, 4000) });
  });
  msgs.push({ role: "user", content: userText });
  return msgs;
}

async function sendCoach(text) {
  const raw = String(text || "").trim();
  if (!raw || coachBusy) return;
  if (aiReady === false) {
    setCoachStatus("Coach 7 is not set up yet. Ask a grown-up to check the AI server. You can still pick a print.");
    return;
  }
  const blocked = safetyReply(raw);
  addBubble("user", raw);
  const input = $("coachInput");
  if (input) input.value = "";
  if (blocked) {
    addBubble("coach", blocked);
    coachHistory.push({ role: "user", text: raw });
    coachHistory.push({ role: "assistant", text: blocked });
    saveCoach();
    return;
  }
  const homework = noteHomework(raw);
  const ac = abortAfter(70000);
  coachAbort = ac;
  setCoachBusy(true);
  setCoachStatus("");
  const thinking = addBubble("coach", "Thinking…");
  thinking.row.classList.add("thinking");
  let reply = "";
  let draw = false;
  try {
    const hit = await postChat({
      homework,
      messages: messagesFor(raw)
    }, (t) => {
      reply = String(t).replace(/\[\[\s*WANT_PICTURE\s*\]\]/ig, "");
      thinking.row.classList.remove("thinking");
      thinking.p.textContent = reply;
      $("coachLog").scrollTop = $("coachLog").scrollHeight;
    }, ac.signal);
    const r = hit.r;
    const data = hit.data || {};
    if (r && (r.status === 503 || data.setup === false)) {
      aiReady = false;
      reply = "Coach 7 is not set up yet. Ask a grown-up to check the AI server. You can still pick a print.";
    } else if (r && r.status === 429) {
      reply = data.error || "That's all the chat messages for today. Try again tomorrow.";
    } else if (r && !r.ok && !data.text) {
      reply = "I couldn't get a reply just now. Want to try again?";
    } else {
      reply = String(data.text || "").replace(/\[\[\s*WANT_PICTURE\s*\]\]/ig, "").trim();
      draw = !!(data.draw && kidWantsPicture(raw));
      if (!reply) reply = "I got stuck on that one. Try asking again.";
    }
  } catch (e) {
    const shown = thinking.p.textContent && thinking.p.textContent !== "Thinking…" ? thinking.p.textContent : "";
    if (e && e.name === "AbortError") reply = reply || shown || "Stopped.";
    else reply = "I couldn't reach Coach 7 right now. Check the Wi-Fi and try again. You can still pick a print from the gallery.";
  } finally {
    if (coachAbort === ac) coachAbort = null;
    setCoachBusy(false);
  }
  thinking.row.classList.remove("thinking");
  thinking.p.textContent = reply;
  coachHistory.push({ role: "user", text: raw });
  coachHistory.push({ role: "assistant", text: reply });
  if (coachHistory.length > 20) coachHistory = coachHistory.slice(-20);
  saveCoach();
  if (draw) await drawIdea(raw, thinking.row);
}

function ideaPrompt(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, 280);
  return ("Cartoon drawing of a 3D-printed toy idea for a kid: " + (clean || "a mini number 7 soccer trophy") + ". Plastic object on a table, no text, no logos, no real people.").slice(0, 500);
}

async function drawIdea(seedText, existingRow) {
  if (coachBusy) return;
  if (aiPictures === false) {
    setCoachStatus("Pictures are not set up yet. We can still talk about the idea.");
    return;
  }
  const input = $("coachInput");
  const typed = input && input.value.trim();
  const last = [...coachHistory].reverse().find((m) => m && m.text);
  const idea = seedText || typed || (last && last.text) || "a mini number 7 soccer trophy";
  const blocked = safetyReply(idea);
  if (blocked) {
    addBubble("coach", blocked);
    return;
  }
  setCoachBusy(true);
  setCoachStatus("Drawing a cartoon of that idea…");
  const bubble = existingRow ? null : addBubble("coach", "Drawing a cartoon of that idea…");
  const host = existingRow || bubble.row;
  try {
    const ctrl = abortAfter(90000);
    const r = await aiFetch(aiEndpoint("/api/image"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: ideaPrompt(idea) }),
      signal: ctrl.signal
    });
    const data = await r.json().catch(() => ({}));
    const caption = "Here's a cartoon of that idea. It is only a picture, not a file the printer can use yet.";
    if (r.status === 429) {
      const msg = data.error || "That's all the pictures for today. We can still talk about the idea.";
      if (bubble) bubble.p.textContent = msg;
      else addBubble("coach", msg);
      return;
    }
    if (!data.image) {
      const msg = data.error || "I couldn't draw that just now. Want to try again?";
      if (bubble) bubble.p.textContent = msg;
      else addBubble("coach", msg);
      return;
    }
    if (bubble) bubble.p.textContent = caption;
    const img = document.createElement("img");
    img.alt = "Cartoon of a print idea";
    img.src = String(data.image);
    host.appendChild(img);
    $("coachLog").scrollTop = $("coachLog").scrollHeight;
    coachHistory.push({ role: "assistant", text: caption });
    if (coachHistory.length > 20) coachHistory = coachHistory.slice(-20);
    saveCoach();
  } catch (e) {
    const msg = "I couldn't draw that just now. Check the Wi-Fi and try again.";
    if (bubble) bubble.p.textContent = msg;
    else addBubble("coach", msg);
  } finally {
    setCoachBusy(false);
    setCoachStatus("");
  }
}

function setupCoach() {
  $("coachBtn").addEventListener("click", openCoach);
  $("coachClose").addEventListener("click", closeCoach);
  $("coach").addEventListener("click", (e) => { if (e.target === $("coach")) closeCoach(); });
  $("coachForm").addEventListener("submit", (e) => {
    e.preventDefault();
    sendCoach($("coachInput").value);
  });
  $("coachStop").addEventListener("click", () => {
    if (coachAbort) {
      try { coachAbort.abort(); } catch (e) {}
    }
  });
  $("coachDraw").addEventListener("click", () => drawIdea());
  document.querySelectorAll("#coachChips .chip").forEach((b) => {
    b.addEventListener("click", () => sendCoach(b.getAttribute("data-prompt") || b.textContent));
  });
  const input = $("coachInput");
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const form = $("coachForm");
      if (typeof form.requestSubmit === "function") form.requestSubmit();
      else sendCoach(input.value);
    }
  });
  input.addEventListener("focus", () => {
    setTimeout(layoutCoach, 50);
    setTimeout(layoutCoach, 320);
    setTimeout(layoutCoach, 640);
  });
  input.addEventListener("blur", () => setTimeout(layoutCoach, 200));
}

init();
