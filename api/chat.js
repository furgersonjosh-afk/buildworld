const {
  textProviders, publicTextModel, ensureTextModelResolved, imageCredentials, applyTextModelOptions, moderateInput,
  corsHeaders, send, readJson, SYSTEM_PROMPT, HOMEWORK_TUTOR_PROMPT, isUnsafeText,
  looksLikeDraw, looksLikeHomework, looksLikeEdit, autocorrectKidText, stripWantPictureFlag, postJson, imageDailyCap, photoDailyCap, messageDailyCap, speakDailyCap, transcribeDailyCap,
  parsePhotoCookie, photoCookieHeader, parseMsgCookie, msgCookieHeader
} = require("./_lib");

const PICTURE_TOOL = [{
  type: "function",
  function: {
    name: "request_picture",
    description: "Call this when the user wants a picture, drawing, or render of something, even if they misspelled words like reneder, drow, pitcher, or genarate. Do not call it for jokes, facts, or ordinary chat.",
    parameters: {
      type: "object",
      properties: { prompt: { type: "string", description: "A short description of the picture to make." } },
      required: ["prompt"]
    }
  }
}];

const SAFE_REFUSAL = "I can't help with that. Want to talk about a build, a car, a game, or something else?";
const HISTORY_CHARS = 4000;
const HISTORY_TURNS = 30;
const MAX_TOKENS = 2500;
const MAX_TOKENS_PHOTO = 4000;

function messageWantsPicture(data){
  const msg = (((data.choices || [])[0] || {}).message) || {};
  const calls = msg.tool_calls || [];
  for(const tc of calls){
    const name = (tc && tc.function && tc.function.name) || (tc && tc.name) || "";
    if(name === "request_picture") return true;
  }
  return false;
}

function extractText(content){
  if(typeof content === "string") return content;
  if(Array.isArray(content)){
    return content.map(p => {
      if(typeof p === "string") return p;
      if(p && p.type === "text") return String(p.text || "");
      return "";
    }).join(" ").trim();
  }
  return "";
}

function extractImageUrl(content){
  if(!Array.isArray(content)) return null;
  for(const p of content){
    if(!p) continue;
    const url = (p.image_url && p.image_url.url) || (p.type === "image_url" && p.url) || p.image_url;
    if(typeof url === "string" && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(url)) return url;
  }
  return null;
}

function sanitizePlayerName(raw){
  const n = String(raw || "").trim();
  if(/^daniel$/i.test(n)) return "Daniel";
  return "Jax";
}

function sanitizeVisionMessage(msg){
  if(!msg || (msg.role !== "user" && msg.role !== "assistant")) return null;
  const text = extractText(msg.content).slice(0, HISTORY_CHARS);
  const img = (msg.role === "user") ? extractImageUrl(msg.content) : null;
  if(img){
    if(img.length > 1800000) return { role: "user", content: text || "Please help me with this homework.", tooBig: true };
    const content = [];
    content.push({ type: "text", text: text || "Please help me with this homework. Read the problem in the photo. Coach me one step at a time and ask me to try that step. Do not tell me the final answer or any last-step result until I have typed my own attempt, or I ask for the answer a second time." });
    content.push({ type: "image_url", image_url: { url: img } });
    return { role: "user", content, hasPhoto: true };
  }
  if(!text) return null;
  return { role: msg.role, content: text };
}

function extractReply(data){
  const msg = (((data.choices || [])[0] || {}).message) || {};
  let t = msg.content;
  if(Array.isArray(t)) t = t.map(p => (p && (p.text || p.content)) || "").join(" ").trim();
  return String(t || "").trim();
}

function sseHeaders(req, extra){
  return Object.assign({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  }, corsHeaders(req), extra || {});
}

function writeSse(res, obj){
  res.write("data: " + JSON.stringify(obj) + "\n\n");
}

function buildMessages(history, homework, playerName){
  let sys = SYSTEM_PROMPT;
  const who = sanitizePlayerName(playerName);
  sys += "\nThe player you are talking to is " + who + ". Address them only as " + who + ". Never use any other name or nickname. If an earlier message called them something else, ignore that and use " + who + ".";
  const messages = [{ role: "system", content: sys }];
  if(homework) messages.push({ role: "system", content: HOMEWORK_TUTOR_PROMPT });
  messages.push(...history);
  return messages;
}

async function completeOnce(creds, payload){
  applyTextModelOptions(payload, creds);
  let data = await postJson(creds.base + "/chat/completions", creds.key, payload);
  let text = extractReply(data);
  let toolDraw = messageWantsPicture(data);
  if(!text && !toolDraw && /gpt-5|gpt-6/i.test(creds.textModel)){
    payload.max_completion_tokens = Math.max(payload.max_completion_tokens || 0, 4000);
    data = await postJson(creds.base + "/chat/completions", creds.key, payload);
    text = extractReply(data);
    toolDraw = messageWantsPicture(data);
  }
  return { data, text, toolDraw, usage: data && data.usage };
}

async function streamOnce(creds, payload, res, req, onMeta){
  applyTextModelOptions(payload, creds);
  payload.stream = true;
  payload.stream_options = { include_usage: true };
  const ctl = new AbortController();
  const timer = setTimeout(()=>ctl.abort(), 55000);
  const close = function(){ try{ ctl.abort(); }catch(e){} };
  req.on("close", close);
  let r;
  try{
    r = await fetch(creds.base + "/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + creds.key, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctl.signal
    });
  }finally{
    clearTimeout(timer);
  }
  if(!r.ok){
    const err = new Error("upstream " + r.status);
    err.status = r.status;
    throw err;
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let text = "";
  let toolDraw = false;
  const toolNames = {};
  let usage = null;
  let model = creds.textModel;
  while(true){
    const chunk = await reader.read();
    if(chunk.done) break;
    buf += dec.decode(chunk.value, {stream:true});
    const parts = buf.split("\n");
    buf = parts.pop();
    for(const line of parts){
      const t = line.trim();
      if(!t.startsWith("data:")) continue;
      const raw = t.slice(5).trim();
      if(raw === "[DONE]") continue;
      let ev;
      try{ ev = JSON.parse(raw); }catch(e){ continue; }
      const choice = ((ev.choices || [])[0] || {});
      const delta = choice.delta || {};
      if(delta.content){
        const piece = typeof delta.content === "string" ? delta.content : extractText(delta.content);
        if(piece){ text += piece; writeSse(res, { delta: piece }); }
      }
      const calls = delta.tool_calls || [];
      for(const tc of calls){
        if(!tc) continue;
        const idx = (tc.index == null) ? 0 : tc.index;
        const name = (tc.function && tc.function.name) || tc.name || "";
        if(name) toolNames[idx] = (toolNames[idx] || "") + name;
        if(toolNames[idx] === "request_picture") toolDraw = true;
      }
      if(ev.usage) usage = ev.usage;
      if(ev.model) model = ev.model;
    }
  }
  req.off && req.off("close", close);
  return { text, toolDraw, usage, model };
}

module.exports = async function handler(req, res){
  if(req.method === "OPTIONS"){
    res.writeHead(204, corsHeaders(req));
    return res.end();
  }
  if(typeof ensureTextModelResolved === "function"){
    try{ await ensureTextModelResolved(); }catch(e){}
  }
  const providers = textProviders();
  const imageReady = !!imageCredentials();
  if(req.method === "GET"){
    const usedPhotos = parsePhotoCookie(req).count;
    const usedMsgs = parseMsgCookie(req).count;
    const photoCap = photoDailyCap();
    const msgCap = messageDailyCap();
    return send(res, 200, {
      ok: true,
      setup: providers.length > 0,
      pictures: imageReady,
      preferredTextProvider: (providers[0] && providers[0].kind) || null,
      textModel: publicTextModel(),
      imageDailyCap: imageDailyCap(),
      photoDailyCap: photoCap,
      photosRemaining: Math.max(0, photoCap - usedPhotos),
      messageDailyCap: msgCap,
      messagesRemaining: Math.max(0, msgCap - usedMsgs),
      speakDailyCap: speakDailyCap(),
      transcribeDailyCap: transcribeDailyCap()
    }, req);
  }
  if(req.method !== "POST") return send(res, 405, { error: "method not allowed" }, req);
  if(!providers.length) return send(res, 503, { setup: false, error: "AI is not set up yet." }, req);

  let body;
  try{ body = await readJson(req); }
  catch(e){ return send(res, 400, { error: "bad request" }, req); }

  const incoming = Array.isArray(body.messages) ? body.messages : [];
  const normalized = incoming.map(sanitizeVisionMessage).filter(Boolean);
  const lastUser = [...normalized].reverse().find(m => m && m.role === "user");
  if(!lastUser) return send(res, 400, { error: "Type a message or attach a photo." }, req);
  if(lastUser.tooBig) return send(res, 400, { error: "That photo is a little too big. Try taking it again." }, req);

  const lastText = extractText(lastUser.content);
  const lastImage = lastUser.hasPhoto ? extractImageUrl(lastUser.content) : null;
  if(isUnsafeText(lastText)){
    return send(res, 200, { text: SAFE_REFUSAL }, req);
  }
  const mod = await moderateInput(lastText, lastImage);
  if(mod.flagged){
    return send(res, 200, { text: SAFE_REFUSAL }, req);
  }

  const hasPhoto = !!lastUser.hasPhoto;
  const photoCap = photoDailyCap();
  const usedPhotos = parsePhotoCookie(req);
  const msgCap = messageDailyCap();
  const usedMsgs = parseMsgCookie(req);
  if(usedMsgs.count >= msgCap){
    return send(res, 429, {
      error: "That's all the chat messages for today. Try again tomorrow.",
      messageDailyCap: msgCap,
      remaining: 0
    }, req);
  }
  let setPhotoCookie = null;
  if(hasPhoto){
    if(usedPhotos.count >= photoCap){
      return send(res, 429, {
        error: "You've used all " + photoCap + " homework photos for today. You can type your question, or try a new photo tomorrow.",
        photoDailyCap: photoCap,
        remaining: 0
      }, req);
    }
    setPhotoCookie = photoCookieHeader(req, usedPhotos.count + 1);
  }

  const history = normalized.slice(-HISTORY_TURNS).map(m => {
    if(m === lastUser) return { role: m.role, content: m.content };
    return { role: m.role, content: extractText(m.content).slice(0, HISTORY_CHARS) };
  });

  const editAsk = looksLikeEdit(lastText);
  const homework = !editAsk && looksLikeHomework(lastText, hasPhoto, !!body.homework);
  const alreadyDraw = !hasPhoto && !editAsk && looksLikeDraw(lastText);
  const messages = buildMessages(history, homework, body.playerName);
  const wantStream = !!body.stream;
  let lastErr = null;
  let sseOpen = false;

  for(const creds of providers){
    try{
      const payload = {
        model: creds.textModel,
        max_completion_tokens: hasPhoto ? MAX_TOKENS_PHOTO : MAX_TOKENS,
        messages
      };
      if(!hasPhoto && !alreadyDraw && !homework){
        payload.tools = PICTURE_TOOL;
        payload.tool_choice = "auto";
      }

      const cookies = [msgCookieHeader(req, usedMsgs.count + 1)];
      if(setPhotoCookie) cookies.push(setPhotoCookie);
      const extra = { "X-BW-Text-Provider": creds.kind, "X-BW-Model": creds.textModel, "Set-Cookie": cookies };

      if(wantStream){
        if(!sseOpen){
          res.writeHead(200, sseHeaders(req, extra));
          if(typeof res.flushHeaders === "function") res.flushHeaders();
          sseOpen = true;
        }
        let result;
        try{
          result = await streamOnce(creds, payload, res, req);
        }catch(e){
          lastErr = e;
          try{
            const once = await completeOnce(creds, Object.assign({}, payload, { stream: false, stream_options: undefined }));
            result = once;
            if(once.text) writeSse(res, { delta: once.text });
          }catch(e2){
            lastErr = e2;
            continue;
          }
        }
        const flagged = stripWantPictureFlag(result.text || "");
        let text = flagged.text;
        if(!text && (result.toolDraw || flagged.draw || alreadyDraw)){
          text = "On it — I'll make that picture.";
        }
        if(!text){
          lastErr = new Error("empty reply");
          continue;
        }
        console.log("bw-chat provider=" + creds.kind + " model=" + creds.textModel + (alreadyDraw || result.toolDraw || flagged.draw ? " draw=1" : "") + " stream=1");
        writeSse(res, {
          done: true,
          text: String(text).trim(),
          provider: creds.kind,
          model: creds.textModel,
          draw: !hasPhoto && (alreadyDraw || result.toolDraw || flagged.draw),
          usage: result.usage || null,
          photoDailyCap: photoCap,
          photosRemaining: hasPhoto ? Math.max(0, photoCap - (usedPhotos.count + 1)) : Math.max(0, photoCap - usedPhotos.count),
          messageDailyCap: msgCap,
          messagesRemaining: Math.max(0, msgCap - (usedMsgs.count + 1))
        });
        return res.end();
      }

      const result = await completeOnce(creds, payload);
      const flagged = stripWantPictureFlag(result.text || "");
      let text = flagged.text;
      if(!text && (result.toolDraw || flagged.draw || alreadyDraw)){
        text = "On it — I'll make that picture.";
      }
      if(!text){
        lastErr = new Error("empty reply");
        continue;
      }
      console.log("bw-chat provider=" + creds.kind + " model=" + creds.textModel + (alreadyDraw || result.toolDraw || flagged.draw ? " draw=1" : ""));
      return send(res, 200, {
        text: String(text).trim(),
        provider: creds.kind,
        model: creds.textModel,
        draw: !hasPhoto && (alreadyDraw || result.toolDraw || flagged.draw),
        usage: result.usage || null,
        photoDailyCap: photoCap,
        photosRemaining: hasPhoto ? Math.max(0, photoCap - (usedPhotos.count + 1)) : Math.max(0, photoCap - usedPhotos.count),
        messageDailyCap: msgCap,
        messagesRemaining: Math.max(0, msgCap - (usedMsgs.count + 1))
      }, req, extra);
    }catch(e){
      lastErr = e;
    }
  }
  if(sseOpen){
    writeSse(res, { error: "I couldn't reach the AI right now. Please try again in a little bit.", done: true });
    return res.end();
  }
  return send(res, 502, { error: "I couldn't reach the AI right now. Please try again in a little bit." }, req);
};
