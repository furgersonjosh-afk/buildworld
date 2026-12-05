/* Printer talk for the Entina Tina2 Plus.
   The printer speaks a small OctoPrint-style API (Cura: "Connect OctoPrint",
   API key usually 123). That API is not a public spec, so every call is logged
   for a parent debug panel and parsed defensively.

   On Android, requests use Capacitor's native HTTP plugin so the app can reach
   http:// addresses on the home Wi-Fi. The page itself is https://localhost,
   and a normal browser fetch would be blocked as mixed content.
   On the web site, the same buttons try fetch and, when the browser blocks
   them, tell a grown-up to use the SD card or the Android app. */
(function (root) {
  const DEBUG_KEY = "ballerPrinterDebug";
  const MAX_LOG = 40;
  let watchTimer = null;
  let watchGeneration = 0;
  let scanToken = 0;

  function isNativeApp() {
    try {
      return !!(root.Capacitor && typeof root.Capacitor.isNativePlatform === "function" && root.Capacitor.isNativePlatform());
    } catch (e) {
      return false;
    }
  }

  function loadLog() {
    try {
      const data = JSON.parse(sessionStorage.getItem(DEBUG_KEY) || "[]");
      return Array.isArray(data) ? data : [];
    } catch (e) {
      return [];
    }
  }

  function saveLog(entries) {
    try { sessionStorage.setItem(DEBUG_KEY, JSON.stringify(entries.slice(-MAX_LOG))); } catch (e) {}
    const el = document.getElementById("printerDebug");
    if (el) el.textContent = formatLog(entries);
  }

  function clip(value, max) {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    if (!text) return "";
    return text.length > max ? text.slice(0, max) + "…" : text;
  }

  function debugLog(entry) {
    const entries = loadLog();
    entries.push({
      t: new Date().toISOString(),
      native: isNativeApp(),
      method: entry.method || "GET",
      url: entry.url || "",
      status: entry.status == null ? "" : entry.status,
      ok: !!entry.ok,
      note: clip(entry.note || "", 400),
      body: clip(entry.body || "", 1200)
    });
    while (entries.length > MAX_LOG) entries.shift();
    saveLog(entries);
  }

  function formatLog(entries) {
    return (entries || loadLog()).map((e) => {
      return e.t + " " + e.method + " " + e.url + " status=" + e.status + (e.ok ? " ok" : "") +
        (e.note ? "\n  " + e.note : "") +
        (e.body ? "\n  " + e.body : "");
    }).join("\n\n");
  }

  function clearDebug() {
    saveLog([]);
  }

  function asJson(data) {
    if (data && typeof data === "object") return data;
    if (typeof data !== "string") return null;
    const trimmed = data.trim();
    if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return null;
    try { return JSON.parse(trimmed); } catch (e) { return null; }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const raw = String(reader.result || "");
        const comma = raw.indexOf(",");
        resolve(comma >= 0 ? raw.slice(comma + 1) : raw);
      };
      reader.onerror = () => reject(new Error("Could not read the print file"));
      reader.readAsDataURL(blob);
    });
  }

  function cleanIp(ip) {
    return String(ip || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  }

  function printerUrl(ip, path) {
    const host = cleanIp(ip);
    const p = path.startsWith("/") ? path : "/" + path;
    return "http://" + host + p;
  }

  async function nativeRequest(options) {
    const cap = root.Capacitor;
    if (!cap || typeof cap.nativePromise !== "function") {
      throw new Error("Native HTTP is not ready");
    }
    return cap.nativePromise("CapacitorHttp", "request", options);
  }

  async function request(opts) {
    const method = opts.method || "GET";
    const url = opts.url;
    const headers = Object.assign({ "X-Api-Key": opts.apiKey || "123" }, opts.headers || {});
    const started = Date.now();
    try {
      if (isNativeApp()) {
        const payload = {
          url,
          method,
          headers,
          connectTimeout: opts.connectTimeout || 8000,
          readTimeout: opts.readTimeout || 15000,
          responseType: "text"
        };
        if (opts.dataType) payload.dataType = opts.dataType;
        if (opts.data != null) payload.data = opts.data;
        const res = await nativeRequest(payload);
        const status = res && res.status;
        const data = res && (res.data != null ? res.data : "");
        debugLog({
          method, url, status, ok: status >= 200 && status < 300,
          note: "native " + (Date.now() - started) + "ms",
          body: typeof data === "string" ? data : JSON.stringify(data)
        });
        return { status: status || 0, data, json: asJson(data) };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.readTimeout || 15000);
      const init = { method, headers, signal: ctrl.signal };
      if (opts.form) init.body = opts.form;
      const res = await fetch(url, init);
      clearTimeout(timer);
      const text = await res.text();
      debugLog({
        method, url, status: res.status, ok: res.ok,
        note: "web " + (Date.now() - started) + "ms",
        body: text
      });
      return { status: res.status, data: text, json: asJson(text) };
    } catch (err) {
      const note = (err && err.message) ? err.message : "request failed";
      debugLog({ method, url, status: 0, ok: false, note });
      const error = new Error(note);
      error.cause = err;
      throw error;
    }
  }

  async function getJson(ip, apiKey, path, timeout) {
    return request({
      method: "GET",
      url: printerUrl(ip, path),
      apiKey,
      connectTimeout: timeout || 8000,
      readTimeout: timeout || 8000
    });
  }

  function summarizeVersion(json, text) {
    if (!json || typeof json !== "object") return text ? String(text).slice(0, 180) : "";
    const bits = [];
    if (json.server) bits.push(String(json.server));
    if (json.text) bits.push(String(json.text));
    if (json.api) bits.push("API " + json.api);
    return bits.join(" · ").slice(0, 220);
  }

  function summarizePrinter(json) {
    if (!json || typeof json !== "object") return "";
    const state = json.state || {};
    const text = state.text || state.state || "";
    const flags = state.flags || {};
    if (flags.error) return "The printer reported an error.";
    if (flags.printing) return "It is already printing.";
    if (flags.operational || flags.ready || /operational|ready/i.test(String(text))) return "It looks ready.";
    if (text) return "Status: " + text + ".";
    return "";
  }

  async function testConnection(ip, apiKey) {
    const host = cleanIp(ip);
    if (!host) throw new Error("Type the printer's IP address first.");
    const version = await getJson(host, apiKey, "/api/version", 8000);
    if (!version.status || version.status < 200 || version.status >= 300) {
      throw new Error("The printer did not answer /api/version (status " + (version.status || "none") + ").");
    }
    let printer = null;
    try { printer = await getJson(host, apiKey, "/api/printer", 8000); } catch (e) {}
    const parts = ["The printer answered."];
    const who = summarizeVersion(version.json, typeof version.data === "string" ? version.data : "");
    if (who) parts.push(who);
    if (printer && printer.status >= 200 && printer.status < 300) {
      const extra = summarizePrinter(printer.json);
      if (extra) parts.push(extra);
    } else if (printer) {
      parts.push("It did not share /api/printer (status " + printer.status + "). Upload may still work.");
    }
    return parts.join(" ");
  }

  async function uploadAndPrint(ip, apiKey, blob, filename) {
    const host = cleanIp(ip);
    const url = printerUrl(host, "/api/files/local?print=true");
    if (isNativeApp()) {
      const b64 = await blobToBase64(blob);
      return request({
        method: "POST",
        url,
        apiKey,
        connectTimeout: 20000,
        readTimeout: 180000,
        dataType: "formData",
        headers: { "Content-Type": "multipart/form-data" },
        data: [
          {
            key: "file",
            type: "base64File",
            fileName: filename,
            contentType: blob.type || "application/octet-stream",
            value: b64
          },
          { key: "print", type: "string", value: "true" }
        ]
      });
    }
    const form = new FormData();
    form.append("file", new File([blob], filename, { type: blob.type || "text/plain" }));
    form.append("print", "true");
    return request({
      method: "POST",
      url,
      apiKey,
      form,
      readTimeout: 20000
    });
  }

  function jobSnapshot(json) {
    if (!json || typeof json !== "object") return { text: "", flags: {}, completion: null };
    const state = json.state && typeof json.state === "object" ? json.state : {};
    const text = typeof json.state === "string" ? json.state : (state.text || state.state || json.status || "");
    const progress = json.progress || {};
    let completion = progress.completion;
    if (completion == null) completion = progress.percent;
    const num = Number(completion);
    return {
      text: String(text || ""),
      flags: state.flags || {},
      completion: Number.isFinite(num) ? num : null
    };
  }

  function kidJobMessage(json, polls) {
    const snap = jobSnapshot(json);
    const t = snap.text.toLowerCase();
    const pct = snap.completion == null ? "" : " About " + Math.round(snap.completion) + "% done.";
    const flags = snap.flags || {};
    if (flags.error || /error|fault|failed/.test(t)) return "The printer reported a problem. Ask a grown-up to check it.";
    if (flags.paused || flags.pausing || /pause/.test(t)) return "The printer is paused." + pct;
    if (flags.cancelling || /cancel/.test(t)) return "The printer is stopping the print.";
    if (flags.printing || flags.finishing || /printing/.test(t)) {
      return "Printing." + pct + " Stay nearby and do not touch the hot nozzle.";
    }
    if (snap.completion != null && snap.completion >= 99) return "The print looks finished. SIUUU!";
    if (/complete|finished|done/.test(t)) return "The print looks finished. SIUUU!";
    if (polls < 4) return "The printer has the file. Waiting for it to start…";
    if (flags.operational || /operational|ready|idle/.test(t)) return "The printer is ready. If it did not start, ask a grown-up to press print on the printer.";
    if (snap.text) return "Printer status: " + snap.text + "." + pct;
    return "Waiting to hear from the printer.";
  }

  function stopWatch() {
    watchGeneration += 1;
    if (watchTimer) {
      clearInterval(watchTimer);
      watchTimer = null;
    }
  }

  function watchJob(ip, apiKey, onUpdate) {
    stopWatch();
    const generation = watchGeneration;
    const host = cleanIp(ip);
    let polls = 0;
    const tick = async () => {
      if (generation !== watchGeneration) return;
      polls += 1;
      try {
        const res = await getJson(host, apiKey, "/api/job", 8000);
        if (generation !== watchGeneration) return;
        if (!res.status || res.status < 200 || res.status >= 300 || !res.json) {
          onUpdate("Couldn't ask the printer how far along it is. It may still be printing.", false);
          return;
        }
        const message = kidJobMessage(res.json, polls);
        const done = /finished|problem|ready\. If it did not start|stopping/.test(message);
        onUpdate(message, done);
        if (done) stopWatch();
      } catch (e) {
        if (generation !== watchGeneration) return;
        onUpdate("Couldn't ask the printer how far along it is. It may still be printing.", false);
      }
    };
    tick();
    watchTimer = setInterval(tick, 4000);
  }

  function subnetOf(ip) {
    const host = cleanIp(ip);
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(host);
    if (!m) return "";
    const nums = [m[1], m[2], m[3]].map((n) => Number(n));
    if (nums.some((n) => n > 255)) return "";
    return nums.join(".");
  }

  async function findPrinter(prefix, apiKey, onProgress) {
    if (!isNativeApp()) {
      throw new Error("Finding the printer on Wi-Fi only works in the Baller Prints Android or iPhone app.");
    }
    const base = String(prefix || "").trim().replace(/\.$/, "");
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(base)) {
      throw new Error("Type an address like 192.168.1.50 first, so the app knows which network to check.");
    }
    const token = ++scanToken;
    const hosts = [];
    for (let i = 1; i <= 254; i++) hosts.push(base + "." + i);
    let cursor = 0;
    let found = null;
    let checked = 0;
    async function worker() {
      while (!found && token === scanToken) {
        const index = cursor++;
        if (index >= hosts.length) return;
        const ip = hosts[index];
        try {
          const res = await getJson(ip, apiKey || "123", "/api/version", 700);
          if (res.status >= 200 && res.status < 300) {
            found = { ip, detail: summarizeVersion(res.json, typeof res.data === "string" ? res.data : "") };
            scanToken += 1;
            return;
          }
        } catch (e) {}
        checked += 1;
        if (onProgress && checked % 16 === 0) onProgress(checked, hosts.length);
      }
    }
    const workers = [];
    for (let n = 0; n < 24; n++) workers.push(worker());
    await Promise.all(workers);
    if (!found) throw new Error("No printer answered on " + base + ".x. Check that the tablet and the printer are on the same Wi-Fi.");
    return found;
  }

  function stopScan() {
    scanToken += 1;
  }

  root.BallerPrinter = {
    isNativeApp,
    debugLog,
    formatLog,
    clearDebug,
    testConnection,
    uploadAndPrint,
    watchJob,
    stopWatch,
    findPrinter,
    stopScan,
    subnetOf,
    jobSnapshot,
    kidJobMessage,
    cleanIp
  };
})(typeof window !== "undefined" ? window : globalThis);
