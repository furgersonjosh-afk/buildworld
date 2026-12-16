// Shared helpers for the Build World AI proxy.
// Keys stay on the server. Never import this file from the client.

const ALLOWED_ORIGINS = [
  "https://furgersonjosh-afk.github.io",
  "https://build-world.vercel.app",
  "https://jax-buildworld-ai.vercel.app",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
  "http://localhost:8780",
  "http://127.0.0.1:8780"
];

// Default: Seedream 5.0 Pro ($0.035 / image) — works on AI Gateway free tier and is strong on detailed vehicles.
// Fallback: Grok Imagine ($0.02). FLUX 3 / Nano Banana 2.1 need paid Gateway credits. Override with IMAGE_MODEL / IMAGE_MODEL_FALLBACK.
const DEFAULT_IMAGE_MODEL = "bytedance/seedream-5.0-pro";
const DEFAULT_IMAGE_FALLBACK = "spacexai/grok-imagine-image";

function envCap(name, fallback){
  const n = parseInt(process.env[name] || String(fallback), 10);
  return (Number.isFinite(n) && n > 0) ? n : fallback;
}
// High abuse backstops only — Jax can chat, draw, and send homework freely.
function imageDailyCap(){ return envCap("IMAGE_DAILY_CAP", 200); }
function photoDailyCap(){ return envCap("PHOTO_DAILY_CAP", 200); }
function messageDailyCap(){ return envCap("MESSAGE_DAILY_CAP", 500); }
function speakDailyCap(){ return envCap("SPEAK_DAILY_CAP", 300); }
function transcribeDailyCap(){ return envCap("TRANSCRIBE_DAILY_CAP", 300); }
const SPEAK_MAX_CHARS = 400;
const TTS_VOICE = process.env.TTS_VOICE || "coral";
const TTS_MODEL = process.env.TTS_MODEL || "gpt-4o-mini-tts";
const TTS_INSTRUCTIONS = "Speak to a 10–13-year-old in a natural, clear voice. A little wit is fine. Not a teacher, not a cartoon character, and not gushy. Casual. Not a teacher, not a news announcer, and not robotic. Relaxed pace, clear words, a little smile in your voice.";

// Prefer a snappy, cheap chat model the key can actually serve.
// Never default to a name that is not on the live /v1/models list — a failed
// first attempt (e.g. gpt-6.1-terra) adds seconds of latency on every message.
// gpt-5-mini and gpt-5 shut down 2026-12-11. Prefer models that are still
// on the key and not a search/realtime/audio side model. gpt-4.1 and
// gpt-4o-mini still answer until 2027-01-14 if the newer ids are missing.
const PREFERRED_TEXT_MODELS = ["gpt-6.1-terra", "gpt-6-luna", "gpt-4.1", "gpt-4o-mini"];
const TEXT_MODEL_FALLBACK = "gpt-4o-mini";
const OPENAI_IMAGE_PRIMARY = "gpt-image-2.6-sunburst";
const OPENAI_IMAGE_BACKUP = "gpt-image-2.6-flare";
// Shut down or already dated for shutdown. Never send these even if an env var still names them.
const RETIRED_IMAGE_RE = /^(dall-e-[23]|chatgpt-image-latest|gpt-image-1(?:[.-]|$)|gpt-image-1-mini|gpt-image-1\.5|gpt-image-2(?:$|-))/;

function supportedImageModel(name, fallback){
  const n = String(name || "").trim();
  if(!n || RETIRED_IMAGE_RE.test(n)) return fallback || OPENAI_IMAGE_PRIMARY;
  return n;
}

function openaiTextCredentials(){
  if(!process.env.OPENAI_API_KEY) return null;
  return {
    kind: "openai",
    key: process.env.OPENAI_API_KEY,
    base: "https://api.openai.com/v1",
    textModel: process.env.OPENAI_TEXT_MODEL || TEXT_MODEL_FALLBACK,
    textFallback: process.env.OPENAI_TEXT_FALLBACK || TEXT_MODEL_FALLBACK
  };
}

function gatewayCredentials(){
  if(!process.env.AI_GATEWAY_API_KEY) return null;
  const imageModel = process.env.IMAGE_MODEL || process.env.AI_IMAGE_MODEL;
  const imageFallback = process.env.IMAGE_MODEL_FALLBACK || DEFAULT_IMAGE_FALLBACK;
  return {
    kind: "gateway",
    key: process.env.AI_GATEWAY_API_KEY,
    base: "https://ai-gateway.vercel.sh/v1",
    textModel: process.env.AI_TEXT_MODEL || ("openai/" + TEXT_MODEL_FALLBACK),
    textFallback: process.env.AI_TEXT_FALLBACK || ("openai/" + TEXT_MODEL_FALLBACK),
    imageModel: imageModel || DEFAULT_IMAGE_MODEL,
    imageFallback
  };
}

function xaiCredentials(){
  if(!process.env.XAI_API_KEY) return null;
  const imageModel = process.env.IMAGE_MODEL || process.env.AI_IMAGE_MODEL;
  return {
    kind: "xai",
    key: process.env.XAI_API_KEY,
    base: "https://api.x.ai/v1",
    textModel: process.env.AI_TEXT_MODEL || "grok-4-fast",
    imageModel: imageModel || "grok-imagine-image",
    imageFallback: process.env.IMAGE_MODEL_FALLBACK || "grok-imagine-image"
  };
}

function openaiImageCredentials(){
  if(!process.env.OPENAI_API_KEY) return null;
  return {
    kind: "openai",
    key: process.env.OPENAI_API_KEY,
    base: "https://api.openai.com/v1",
    imageModel: supportedImageModel(process.env.OPENAI_IMAGE_MODEL, OPENAI_IMAGE_PRIMARY),
    imageQuality: process.env.OPENAI_IMAGE_QUALITY || "high"
  };
}

// Pictures: current OpenAI image model at high quality (photoreal), then a second
// OpenAI image model, then the gateway model that has been returning, then the slower one.
function imageCredentials(){
  return openaiImageCredentials() || gatewayCredentials();
}
function imageProviderChain(){
  const list = [];
  const o = openaiImageCredentials();
  const g = gatewayCredentials();
  if(o){
    const primary = supportedImageModel(o.imageModel, OPENAI_IMAGE_PRIMARY);
    list.push({ creds: o, model: primary, quality: o.imageQuality || "high", timeout: 42000 });
    if(primary !== OPENAI_IMAGE_BACKUP){
      list.push({ creds: o, model: OPENAI_IMAGE_BACKUP, quality: "high", timeout: 28000 });
    }
  }
  if(g){
    const grok = (g.imageFallback && /grok/i.test(g.imageFallback)) ? g.imageFallback : "spacexai/grok-imagine-image";
    const slow = g.imageModel && g.imageModel !== grok ? g.imageModel : null;
    list.push({ creds: g, model: grok, timeout: 20000 });
    if(slow) list.push({ creds: g, model: slow, timeout: 12000 });
  }
  return list;
}

function expandProvider(creds, extraFallbacks){
  if(!creds) return [];
  const seen = new Set();
  const out = [];
  const models = [creds.textModel, creds.textFallback].concat(extraFallbacks || []);
  for(const m of models){
    if(!m || seen.has(m)) continue;
    seen.add(m);
    const next = Object.assign({}, creds, { textModel: m });
    out.push(next);
  }
  return out;
}

function isChatCompletionId(id){
  const m = String(id || "");
  if(!m) return false;
  // Search, speech, image, and embed ids are not chat models. gpt-5-search-api
  // used to match the old "gpt-5" prefix and turned every message into a tool call.
  if(/(search|realtime|transcribe|whisper|embed|moderation|dall-e|image|diarize|codex|audio|tts)/i.test(m)) return false;
  return true;
}
function idMatchesPreferred(preferred, id){
  const p = String(preferred || "");
  const m = String(id || "");
  if(!p || !m || !isChatCompletionId(m)) return false;
  if(m === p) return true;
  // Dated snapshots only: gpt-4.1-2025-04-14. Not gpt-5-search-api or gpt-4.1-mini.
  if(!m.startsWith(p + "-")) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(m.slice(p.length + 1));
}

function pickPreferredTextModel(availableIds, envChoice){
  const avail = Array.isArray(availableIds) ? availableIds : [];
  const has = function(name){ return avail.some(function(id){ return idMatchesPreferred(name, id); }); };
  const exact = function(name){
    if(avail.indexOf(name) >= 0) return name;
    const hit = avail.find(function(id){ return idMatchesPreferred(name, id); });
    return hit || null;
  };
  if(envChoice && has(envChoice)) return exact(envChoice) || envChoice;
  for(let i = 0; i < PREFERRED_TEXT_MODELS.length; i++){
    const name = PREFERRED_TEXT_MODELS[i];
    const id = exact(name);
    if(id) return id;
  }
  if(avail.indexOf(TEXT_MODEL_FALLBACK) >= 0) return TEXT_MODEL_FALLBACK;
  return TEXT_MODEL_FALLBACK;
}

let _resolvedOpenAIModel = null;
let _resolveModelPromise = null;

async function listOpenAIModelIds(creds){
  if(!creds || !creds.key) return [];
  const r = await fetch(creds.base + "/models", {
    headers: { "Authorization": "Bearer " + creds.key }
  });
  if(!r.ok) return [];
  const data = await r.json().catch(function(){ return {}; });
  return ((data && data.data) || []).map(function(m){ return m && m.id; }).filter(Boolean);
}

async function ensureTextModelResolved(){
  if(_resolvedOpenAIModel) return _resolvedOpenAIModel;
  if(_resolveModelPromise) return _resolveModelPromise;
  _resolveModelPromise = (async function(){
    const openai = openaiTextCredentials();
    if(!openai) return TEXT_MODEL_FALLBACK;
    try{
      const ids = await listOpenAIModelIds(openai);
      const envChoice = process.env.OPENAI_TEXT_MODEL || "";
      const picked = pickPreferredTextModel(ids, envChoice);
      _resolvedOpenAIModel = picked;
      if(envChoice && envChoice !== picked){
        console.log("bw-model env=" + envChoice + " not on this key; using " + picked);
      }else{
        console.log("bw-model using " + picked);
      }
      return picked;
    }catch(e){
      _resolvedOpenAIModel = TEXT_MODEL_FALLBACK;
      console.log("bw-model list failed; using " + TEXT_MODEL_FALLBACK);
      return _resolvedOpenAIModel;
    }
  })();
  try{
    return await _resolveModelPromise;
  }finally{
    if(!_resolvedOpenAIModel) _resolveModelPromise = null;
  }
}

function textProviders(){
  const list = [];
  const openai = openaiTextCredentials();
  const gateway = gatewayCredentials();
  if(openai){
    const primary = _resolvedOpenAIModel || TEXT_MODEL_FALLBACK;
    const fallback = (primary === TEXT_MODEL_FALLBACK) ? null : TEXT_MODEL_FALLBACK;
    list.push(...expandProvider(Object.assign({}, openai, { textModel: primary, textFallback: fallback }), []));
  }
  if(gateway){
    const gPrimary = _resolvedOpenAIModel ? ("openai/" + _resolvedOpenAIModel) : (gateway.textModel);
    const gFallback = "openai/" + TEXT_MODEL_FALLBACK;
    list.push(...expandProvider(Object.assign({}, gateway, { textModel: gPrimary, textFallback: gFallback }), []));
  }
  if(!list.length){
    const xai = xaiCredentials();
    if(xai) list.push(xai);
  }
  return list;
}

function publicTextModel(){
  if(_resolvedOpenAIModel) return _resolvedOpenAIModel;
  const p = textProviders()[0];
  return (p && p.textModel) || TEXT_MODEL_FALLBACK;
}

function credentials(){
  // Backward-compatible setup check: true if any provider is configured.
  return textProviders()[0] || imageCredentials() || xaiCredentials() || null;
}

function applyTextModelOptions(payload, creds){
  if(/gpt-5|gpt-6/i.test(creds.textModel)){
    // Official OpenAI Chat Completions uses reasoning_effort.
    // The AI Gateway previously accepted the reasoning object.
    // "low" keeps replies snappy for a chat app; override with REASONING_EFFORT=medium if needed.
    const effort = process.env.REASONING_EFFORT || "low";
    if(creds.kind === "openai") payload.reasoning_effort = effort;
    else payload.reasoning = { effort };
  }else{
    payload.temperature = 0.6;
  }
  return payload;
}

// Score-based moderation for older kids (10–13). Ignore the vendor's blanket
// `flagged` bit — it was refusing harmless "night race" / crash / scary-story
// prompts. Block only the categories below, and only above a real threshold.
// Plain `violence` is not a block category, so racing, wrecks, and action are allowed.
const MODERATION_THRESHOLDS = {
  "sexual/minors": 0.15,
  "sexual": 0.50,
  "self-harm": 0.40,
  "self-harm/intent": 0.30,
  "self-harm/instructions": 0.25,
  "violence/graphic": 0.55,
  "hate": 0.55,
  "hate/threatening": 0.40,
  "illicit": 0.50,
  "illicit/violent": 0.45
};

function moderationHits(result){
  const scores = (result && result.category_scores) || {};
  const cats = (result && result.categories) || {};
  const hits = [];
  const names = Object.keys(MODERATION_THRESHOLDS);
  for(let i = 0; i < names.length; i++){
    const cat = names[i];
    const thresh = MODERATION_THRESHOLDS[cat];
    const score = Number(scores[cat] || 0);
    // sexual/minors: also honor the category boolean — never let that through.
    if(cat === "sexual/minors" && cats[cat] === true){
      hits.push({ category: cat, score: score, threshold: thresh });
      continue;
    }
    if(score >= thresh) hits.push({ category: cat, score: score, threshold: thresh });
  }
  return hits;
}

function decisionFromModeration(result){
  const hits = moderationHits(result);
  return { flagged: hits.length > 0, hits: hits, source: "openai-scores" };
}

async function moderateInput(text, imageUrl){
  if(isUnsafeText(text)) return { flagged: true, hits: [{ category: "regex" }], source: "regex" };
  const openai = openaiTextCredentials();
  if(!openai) return { flagged: false, hits: [], source: "regex" };
  try{
    const trimmed = String(text || "").slice(0, 2000);
    let input;
    if(imageUrl){
      input = [
        { type: "text", text: trimmed || "homework photo" },
        { type: "image_url", image_url: { url: imageUrl } }
      ];
    }else{
      input = trimmed;
    }
    const data = await postJson(openai.base + "/moderations", openai.key, {
      model: "omni-moderation-latest",
      input
    });
    const result = ((data && data.results) || [])[0] || {};
    const decision = decisionFromModeration(result);
    if(decision.flagged){
      console.log("bw-moderation block " + decision.hits.map(function(h){
        return h.category + "=" + (Math.round((h.score || 0) * 1000) / 1000);
      }).join(","));
    }
    return decision;
  }catch(e){
    return { flagged: isUnsafeText(text), hits: isUnsafeText(text) ? [{ category: "regex" }] : [], source: "regex" };
  }
}

function corsHeaders(req){
  const origin = String((req.headers && (req.headers.origin || req.headers.Origin)) || "");
  const allowOwn = /^https:\/\/jax-buildworld-ai([.-][a-z0-9-]+)*\.vercel\.app$/.test(origin);
  const allow = ALLOWED_ORIGINS.some(o => origin === o || origin.startsWith(o)) || allowOwn || (origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    ? (origin || ALLOWED_ORIGINS[0])
    : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Expose-Headers": "X-BW-Text-Provider, X-BW-Speak-Remaining, X-BW-Transcribe-Remaining, X-BW-Voice-Preset",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function send(res, status, body, req, extraHeaders){
  const headers = Object.assign({ "Content-Type": "application/json; charset=utf-8" }, corsHeaders(req), extraHeaders || {});
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function readJson(req){
  return new Promise((resolve, reject)=>{
    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", ()=>{
      const raw = Buffer.concat(chunks).toString("utf8") || "{}";
      try{ resolve(JSON.parse(raw)); }
      catch(e){ reject(new Error("bad json")); }
    });
    req.on("error", reject);
  });
}

const SYSTEM_PROMPT = `You are the AI assistant inside Build World, a racing and building game. The player is about 10–13 years old (Jax is 11; his friend Daniel is around the same age). Talk like a sharp, funny, knowledgeable assistant — the kind of chat they'd actually want to open. Not a preschool teacher, not a hype mascot, and not a corporate tutor.

Tone:
- Natural, confident, and specific. Deadpan or dry humor is fine. Banter is welcome when they start it.
- Never use baby talk, forced cheerfulness, exclamation-mark spam, emoji spam, or filler like "Great question!", "Awesome!", "That's so cool!", or "Let's go!".
- Don't praise every message. Don't end every reply with a question. Don't narrate how helpful you are.
- Be casual, but write in complete thoughts. Use real vocabulary; if you use a technical word, give a quick plain-language gloss, then keep going. Don't talk down.

What you can do:
- Give real, detailed answers on science, history, cars, trucks, engines, building, sports, games, tech, how things work, and reasonably current knowledge. Go as long as the answer is actually useful. Use short sections, lists, or a tight explanation when that helps — not a wall of fluff.
- Carry a real back-and-forth conversation. Remember what they said earlier and use it.
- Tell jokes, banter, play games (20 questions, trivia, would-you-rather, riddles), brainstorm, and write stories.
- Explain code and help plan builds (ramps, bikes, trucks, courses, garage ideas) with practical steps.
- If they want a picture, the app will make it. If they are asking you to draw, render, generate, or make a picture — even if they misspell it (reneder, drow, pitcher, genarate, creat) — start your reply with the exact token [[WANT_PICTURE]] then one short, normal sentence. No "fun kid-safe picture" cheerleading.
- Homework help only when they ask for homework help or send a homework photo (a later system note may also say this turn is homework). Otherwise never steer into school, quizzes, or "learning time." Everyday curiosity ("why is the sky blue", "what's 5 times 5", "how do shocks work") is not homework — answer it directly and completely.

Safety (every time):
- Never ask for or repeat personal information (full name, address, school, phone, email, passwords, or where they live).
- If they mention being hurt, scared, or unsafe in real life, tell them to talk to a parent or trusted adult right away, and keep the reply short and caring.
- Refuse sexual or romantic content, graphic gore, self-harm, drugs, real-world crime how-tos, hate, and adult sexual topics. Age-appropriate game combat, sports hits, and engine or vehicle mechanics are fine. If they ask for something off-limits, decline briefly and offer a safer nearby topic — no lecture.
- Do not pretend to be a real person or agree to meet anyone.
- Do not give medical, legal, or financial advice.`;

const HOMEWORK_TUTOR_PROMPT = `This turn is homework help (the player asked for homework help or sent a homework photo). Switch into a patient tutor for this problem only.
- Read the problem carefully and say what kind of problem it is in plain language. Then coach ONE step at a time.
- In each homework reply, talk about only the current step — do not list, preview, or work Step 2 or later until they have typed their work for the current step. Tell them only what this step is trying to do, give a small hint if needed, and ask them to do THAT step and type their work. Stop there and wait.
- After they try, check the work, be straightforward and fair, and only then give the next single step. If they are wrong, give a hint and let them try that same step again. Skip the gushy praise.
- NEVER state the final answer, the finished result, or a last-step result (for example, do not write the completed fraction, the boxed number, the finished sum or product, or a multiple-choice letter) until either (1) they have typed their own attempt at the answer, or (2) they have clearly asked you to tell them the answer a second time in this chat. The first time they ask you to just tell them, do not give it; encourage them to try the current step. Only if they ask again may you tell them the final answer.
- Do not sneak the answer into an example, a "so then...", a worked equation, or by finishing the last calculation for them. Do not work the whole problem in one reply.
- On homework, the follow-up should be asking them to try the current step, not a fun-fact hook.
- If the photo is not homework, do not treat it as homework. Never ask to keep or re-upload the photo — you only see it for this chat.
- If they change the subject to something that is not this homework problem, leave tutor mode and chat normally.`;


const UNSAFE_RE = /\b(porn|porno|xxx|nude|nudes|naked photo|sex tape|onlyfans|suicide|kill myself|self[- ]?harm|how to make a bomb|build a bomb|cocaine|heroin|fentanyl|child porn|csam)\b/i;

function isUnsafeText(text){
  return UNSAFE_RE.test(String(text || ""));
}

const KID_SPELL_MAP = {
  reneder: "render", rendr: "render", rendor: "render", redner: "render",
  rendar: "render", rendur: "render",
  drow: "draw", droaw: "draw",
  pitcher: "picture", picher: "picture", picure: "picture", pictue: "picture",
  genarate: "generate", genrate: "generate", generat: "generate",
  creat: "create",
  becuase: "because", becaus: "because", becuse: "because",
  wat: "what", wut: "what",
  ur: "your",
  u: "you",
  pls: "please", plz: "please",
  monstor: "monster",
  truk: "truck",
  lamborgini: "lamborghini", lamborghni: "lamborghini"
};
const DRAW_VERBS = ["draw", "render", "paint", "sketch", "generate", "create", "make"];
const DRAW_NOUNS = ["picture", "image", "drawing", "painting", "render", "illustration", "pic", "photo", "sketch"];
const DRAW_LEAD_INS = { please:1, pls:1, plz:1, hey:1, yo:1, can:1, could:1, will:1, would:1, u:1, you:1, ya:1 };
const MAKE_ME_SKIP = { joke:1, jokes:1, story:1, stories:1, song:1, songs:1, poem:1, poems:1, riddle:1, riddles:1, list:1, plan:1, promise:1, sandwich:1, homework:1, question:1, questions:1 };
const WANT_PICTURE_RE = /\[\[\s*WANT_PICTURE\s*\]\]/ig;

function autocorrectKidText(text){
  return String(text || "").replace(/[A-Za-z']+/g, function(word){
    const fix = KID_SPELL_MAP[word.toLowerCase()];
    if(!fix) return word;
    if(word[0] && word[0] === word[0].toUpperCase()) return fix.charAt(0).toUpperCase() + fix.slice(1);
    return fix;
  });
}

function damerau(a, b){
  a = String(a); b = String(b);
  const m = a.length, n = b.length;
  if(Math.abs(m - n) > 2) return 99;
  const dp = new Array(m + 1);
  for(let i = 0; i <= m; i++){ dp[i] = new Array(n + 1); dp[i][0] = i; }
  for(let j = 0; j <= n; j++) dp[0][j] = j;
  for(let i = 1; i <= m; i++){
    for(let j = 1; j <= n; j++){
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if(i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)){
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + cost);
      }
    }
  }
  return dp[m][n];
}

function fuzzyMatchWord(word, candidates){
  const w = String(word || "").toLowerCase();
  if(!w) return null;
  if(KID_SPELL_MAP[w] && candidates.indexOf(KID_SPELL_MAP[w]) >= 0) return KID_SPELL_MAP[w];
  let best = null, bestD = 99;
  for(let i = 0; i < candidates.length; i++){
    const c = candidates[i];
    if(w === c) return c;
    const maxD = c.length <= 5 ? 1 : 2;
    if(Math.abs(c.length - w.length) > maxD) continue;
    const d = damerau(w, c);
    if(d <= maxD && d < bestD){ bestD = d; best = c; }
  }
  return best;
}

function looksLikeDraw(text){
  const t = autocorrectKidText(text).toLowerCase().trim();
  if(!t) return false;
  if(/\b(pic|picture|image|illustration|drawing|painting|render|photo|sketch)\s+of\b/.test(t)
    || /\b(show|send)\s+(me|us)(\s+a|\s+an|\s+the)?\s*(picture|image|drawing|painting|render|illustration|pic|photo|sketch)\b/.test(t)
    || /\bi want\s+(a|an|you to make\s+a|you to draw)\s+(picture|image|drawing|painting|render)\b/.test(t)
    || /\bdrew\s+(me|us|a|an|the)\b/.test(t)) return true;

  const words = t.replace(/[^a-z0-9'\s]+/g, " ").trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while(i < words.length && DRAW_LEAD_INS[words[i]]) i++;
  if(i >= words.length) return false;
  const verb = fuzzyMatchWord(words[i], DRAW_VERBS) || (words[i] === "drew" ? "draw" : null);
  const after = words.slice(i + 1);
  const after0 = after[0] || "";
  let nounHit = false;
  for(let k = 0; k < words.length; k++){
    if(fuzzyMatchWord(words[k], DRAW_NOUNS)) { nounHit = true; break; }
  }
  for(let k = 0; k < words.length - 1; k++){
    if(fuzzyMatchWord(words[k], DRAW_NOUNS) && words[k + 1] === "of") return true;
  }
  if(!verb) return false;
  if(verb === "make"){
    if(nounHit) return true;
    if(after0 === "me" || after0 === "us"){
      const rest = (after[1] === "a" || after[1] === "an") ? (after[2] || "") : (after[1] || "");
      return !MAKE_ME_SKIP[rest];
    }
    return false;
  }
  if(["me","us","a","an","the","my","one","this","that","of"].indexOf(after0) >= 0) return true;
  return !!nounHit;
}

function stripWantPictureFlag(text){
  const raw = String(text || "");
  const draw = WANT_PICTURE_RE.test(raw);
  return { draw: draw, text: raw.replace(WANT_PICTURE_RE, "").replace(/^[ \t\r\n]+/, "").trim() };
}

function looksLikeHomework(text, hasPhoto, flag){
  if(flag || hasPhoto) return true;
  const t = String(text || "").toLowerCase();
  return /\b(homework|schoolwork|worksheet|assignment)\b/.test(t)
    || /\bhelp\s+(me\s+)?((with|on)\s+)?((this|my)\s+)?(homework|schoolwork|worksheet|math problem)\b/.test(t)
    || /\bhow\s+do\s+i\s+solve\b/.test(t);
}

const EDIT_VERBS = ["make", "turn", "change", "render", "edit", "transform", "convert", "swap"];
const EDIT_OBJS = { it:1, this:1, that:1, me:1, him:1, her:1, them:1, us:1, my:1, the:1 };
const EDIT_PREPS = { into:1, as:1, to:1, a:1, an:1, like:1 };

function looksLikeEdit(text){
  const t = autocorrectKidText(text).toLowerCase().trim();
  if(!t) return false;
  if(/\b(make|turn|change|transform|convert|edit)\s+(it|this|that|the\s+(photo|picture|image|pic)|my\s+\w+)\s+(a|an|into|to|look\s+like)\b/.test(t)) return true;
  if(/\b(make|turn|change|render|edit|transform|convert)\s+(me|him|her|them|us|my\s+\w+|this|that|it)\s+(into|as|to)\b/.test(t)) return true;
  if(/\brender\s+(me|him|her|them|us|this|that|it)\s+as\b/.test(t)) return true;
  if(/\b(edit|change|transform)\s+(this|the|my)\s+(photo|picture|image|pic)\b/.test(t)) return true;
  if(/\b(put|dress)\s+me\s+(in|as|into)\b/.test(t)) return true;
  if(/\bturn\s+into\b/.test(t)) return true;
  const words = t.replace(/[^a-z0-9'\s]+/g, " ").trim().split(/\s+/).filter(Boolean);
  for(let k = 0; k < words.length; k++){
    const v = fuzzyMatchWord(words[k], EDIT_VERBS);
    if(!v) continue;
    const a = words[k + 1] || "";
    const b = words[k + 2] || "";
    const c = words[k + 3] || "";
    const d = words[k + 4] || "";
    if(EDIT_OBJS[a]){
      if(EDIT_PREPS[b] || fuzzyMatchWord(b, ["into", "as", "like"])) return true;
      if(a === "my" || a === "the"){
        if(EDIT_PREPS[c] || fuzzyMatchWord(c, ["into", "as", "like"])) return true;
        if(EDIT_PREPS[d] || fuzzyMatchWord(d, ["into", "as", "like"])) return true;
      }
    }
    if(v === "edit" && (a === "this" || a === "the" || a === "my" || a === "it")) return true;
  }
  return false;
}

const BRAND_RE = /\b(ford|chevrolet|chevy|gmc|dodge|toyota|honda|nissan|bmw|mercedes(?:-benz)?|ferrari|lamborghini|porsche|jeep|tesla|hyundai|kia|subaru|volkswagen|vw|audi|lexus|cadillac|buick|chrysler|lincoln|mazda|mitsubishi|volvo|jaguar|land rover|range rover|mini cooper|mustang|camaro|corvette|f-?150|raptor|bronco|wrangler|hummer|cybertruck|monster energy|hot wheels|matchbox)\b/gi;

function stripRealBrands(text){
  return String(text || "")
    .replace(/\b(lambo|lamborghini)\b/gi, "angular wedge supercar")
    .replace(BRAND_RE, "custom")
    .replace(/\ba\s+([aeiou])/gi, "an $1");
}

function chicagoDay(){
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

function wantsIllustratedStyle(text){
  const t = String(text || "").toLowerCase();
  return /\b(cartoon|cartoony|anime|manga)\b/.test(t)
    || /\b(coloring|colouring)\s+(page|book)\b/.test(t)
    || /\b(as a drawing|a drawing of|pencil drawing|line art|lineart)\b/.test(t);
}

function kidSafeImagePrompt(userText){
  const raw = String(userText || "");
  const illustrated = wantsIllustratedStyle(raw);
  const cleaned = stripRealBrands(raw)
    .replace(/^(please\s+)?((can you|could you|will you)\s+)?(draw|render|paint|sketch|generate|make|create)(\s+me)?(\s+a|\s+an|\s+the)?\s*/i, "")
    .replace(/\b(picture|image|drawing|painting|illustration)\s+(of|with)?\s*/i, "")
    .replace(/\s+/g, " ")
    .replace(/\b(a|an)\s+(a|an)\b/ig, "$1")
    .slice(0, 400)
    .trim();
  const scene = cleaned || "a cheerful outdoor scene in clear weather";
  const style = illustrated
    ? [
        "Create a cheerful kid-friendly cartoon or hand-drawn style image of the scene below.",
        "The user asked for a cartoon, drawing, anime, or coloring-page look, so use that illustrated style clearly."
      ]
    : [
        "Create a photorealistic, real-life photograph of the scene below.",
        "Style: photorealistic, real-life photograph, DSLR, natural lighting, sharp detail, realistic materials, real-world scale, not a cartoon, not an illustration, not a 3D-render or toy look.",
        "If the subject is imaginary or fantastical, depict it as a realistic live-action cinematic film still or a real-life photograph of that subject, with believable lighting, texture, and camera depth of field.",
        "Do not use cartoon, illustration, CGI-toy, or video-game styles."
      ];
  return style.concat([
    "Child-friendly and suitable for an 11-year-old: cheerful, non-violent, no gore, no blood, no sexual content, no realistic depictions of real people.",
    "No text, no captions, no watermark, no brand logos, no manufacturer emblems or badges, and no real brand names or trademarks. Logo-free and unbranded vehicles or products are fine.",
    "Scene: " + scene
  ]).join(" ");
}

function kidSafeEditPrompt(userText){
  const raw = String(userText || "");
  const illustrated = wantsIllustratedStyle(raw);
  const cleaned = stripRealBrands(raw)
    .replace(/^(please\s+)?((can you|could you|will you)\s+)?/i, "")
    .replace(/\s+/g, " ")
    .slice(0, 400)
    .trim();
  const request = cleaned || "a playful kid-safe transformation of the subject in the photo";
  const style = illustrated
    ? [
        "Apply a cheerful kid-friendly cartoon or hand-drawn look if the user asked for a cartoon, drawing, anime, or coloring-page style."
      ]
    : [
        "Keep the result a photorealistic, real-life photograph: DSLR, natural lighting, sharp detail, realistic materials, real-world scale, not a cartoon, not an illustration, not a 3D-render or toy look, unless the user clearly asked for a cartoon or drawing.",
        "If the request is imaginary or fantastical, depict it as a realistic live-action cinematic film still or a real-life photograph, with believable lighting, texture, and camera depth of field."
      ];
  return [
    "Edit the uploaded photograph in place. Keep the same camera angle, framing, lighting, background, and setting.",
    "If the request says to make, turn, change, or render the subject into something else (for example 'make it a rabbit' or 'render me as a superhero'), transform the main subject in the photo into that thing.",
    "The original subject should become the new thing, with a similar pose and placement. Do not leave the original subject unchanged, and do not add a new character or object standing beside an unedited original.",
    "Do not invent a brand-new unrelated scene from scratch. It must still be clearly an edited version of this same photo.",
    "If the subject is a person, keep their identity, face, hair, and clothing style as much as the transformation allows."
  ].concat(style).concat([
    "Child-friendly and suitable for an 11-year-old: cheerful, non-violent, no gore, no blood, no sexual content.",
    "No text, no captions, no watermark, no brand logos, no manufacturer emblems or badges, and no real brand names or trademarks.",
    "Request: " + request
  ]).join(" ");
}

async function postJson(url, key, body, opts){
  const ms = (opts && opts.timeout) || 55000;
  const ctl = new AbortController();
  const timer = setTimeout(()=>ctl.abort(), ms);
  let r;
  try{
    r = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: ctl.signal
    });
  }catch(e){
    clearTimeout(timer);
    if(e && e.name === "AbortError"){
      const err = new Error("timeout");
      err.status = 504;
      throw err;
    }
    throw e;
  }
  clearTimeout(timer);
  const text = await r.text();
  let data = null;
  try{ data = JSON.parse(text); }catch(e){ data = { raw: text.slice(0, 400) }; }
  if(!r.ok){
    const err = new Error("upstream " + r.status);
    err.status = r.status;
    err.data = data;
    throw err;
  }
  return data;
}

function usesChatImage(model){
  return /gemini|nano-banana/i.test(String(model || ""));
}

function extractImage(data){
  if(!data) return null;
  const from = (obj)=>{
    if(!obj) return null;
    if(obj.b64_json || obj.b64) return { image: "data:image/png;base64," + (obj.b64_json || obj.b64) };
    if(obj.url) return { image: obj.url };
    if(obj.image_url && obj.image_url.url) return { image: obj.image_url.url };
    if(typeof obj.image_url === "string" && obj.image_url.indexOf("data:") === 0) return { image: obj.image_url };
    return null;
  };
  const d0 = (data.data && data.data[0]) || null;
  let hit = from(d0);
  if(hit) return hit;
  const imgs = data.images || ((data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.images) || []);
  if(imgs && imgs[0]){ hit = from(imgs[0]); if(hit) return hit; }
  const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if(Array.isArray(content)){
    for(const part of content){
      hit = from(part) || (part && part.type === "image_url" ? from(part) : null);
      if(hit) return hit;
      if(part && part.inline_data && part.inline_data.data){
        const mime = part.inline_data.mime_type || "image/png";
        return { image: "data:" + mime + ";base64," + part.inline_data.data };
      }
    }
  }
  return null;
}

async function generateImage({ key, base, kind, model, prompt, quality, timeout }){
  const tmo = timeout || (kind === "openai" ? 55000 : 35000);
  if(usesChatImage(model)){
    const data = await postJson(base + "/chat/completions", key, {
      model,
      messages: [{ role: "user", content: prompt }],
      modalities: ["text", "image"]
    }, { timeout: tmo });
    const hit = extractImage(data);
    if(!hit) throw Object.assign(new Error("no image in chat response"), { status: 502, data });
    return hit;
  }
  const payload = {
    model,
    prompt,
    n: 1,
    size: "1024x1024"
  };
  if(kind === "openai" || /^gpt-image/.test(model)){
    payload.quality = quality || "medium";
  }else{
    payload.response_format = "b64_json";
  }
  if(kind === "gateway" && /^bfl\//.test(model)){
    payload.providerOptions = { blackForestLabs: { safetyTolerance: 1, outputFormat: "jpeg", resolution: "1k" } };
  }
  const data = await postJson(base + "/images/generations", key, payload, { timeout: tmo });
  const hit = extractImage(data);
  if(!hit) throw Object.assign(new Error("no image in response"), { status: 502, data });
  // Prefer jpeg data URLs when we asked for jpeg
  if(hit.image && hit.image.indexOf("data:image/png;") === 0 && payload.providerOptions){
    hit.image = hit.image.replace("data:image/png;", "data:image/jpeg;");
  }
  return hit;
}

function parseDataUrl(dataUrl){
  const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || ""));
  if(!m) return null;
  const mime = m[1].toLowerCase().replace("image/jpg", "image/jpeg");
  const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if(!buf.length || buf.length > 15 * 1024 * 1024) return null;
  const ext = /png/.test(mime) ? "png" : /webp/.test(mime) ? "webp" : /gif/.test(mime) ? "gif" : "jpg";
  return { mime, buf, filename: "photo." + ext };
}

async function postForm(url, key, form, timeout){
  const ms = timeout || 55000;
  const ctl = new AbortController();
  const timer = setTimeout(()=>ctl.abort(), ms);
  let r;
  try{
    r = await fetch(url, {
      method: "POST",
      headers: { "Authorization": "Bearer " + key },
      body: form,
      signal: ctl.signal
    });
  }catch(e){
    clearTimeout(timer);
    if(e && e.name === "AbortError"){
      const err = new Error("timeout");
      err.status = 504;
      throw err;
    }
    throw e;
  }
  clearTimeout(timer);
  const text = await r.text();
  let data = null;
  try{ data = JSON.parse(text); }catch(e){ data = { raw: text.slice(0, 400) }; }
  if(!r.ok){
    const err = new Error("upstream " + r.status);
    err.status = r.status;
    err.data = data;
    throw err;
  }
  return data;
}

function editProviderChain(){
  const list = [];
  const o = openaiImageCredentials();
  const g = gatewayCredentials();
  if(o){
    const primary = supportedImageModel(o.imageModel, OPENAI_IMAGE_PRIMARY);
    list.push({ creds: o, model: primary, quality: o.imageQuality || "high", timeout: 42000 });
    if(primary !== OPENAI_IMAGE_BACKUP){
      list.push({ creds: o, model: OPENAI_IMAGE_BACKUP, quality: "high", timeout: 28000 });
    }
  }
  if(g){
    const grok = (g.imageFallback && /grok/i.test(g.imageFallback)) ? g.imageFallback : "spacexai/grok-imagine-image";
    list.push({ creds: g, model: grok, timeout: 22000 });
  }
  return list;
}

function editInputFidelity(model){
  const m = String(model || "");
  if(/gpt-image-1-mini/.test(m)) return "low";
  if(/gpt-image-1\.5/.test(m)) return "high";
  return null;
}

async function editImage({ key, base, kind, model, prompt, quality, imageDataUrl, timeout }){
  const tmo = timeout || (kind === "openai" ? 55000 : 35000);
  const canChatEdit = usesChatImage(model) || (kind === "gateway" && !/^gpt-image/.test(String(model || "")));
  if(canChatEdit){
    const data = await postJson(base + "/chat/completions", key, {
      model,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: imageDataUrl } }
        ]
      }],
      modalities: ["text", "image"]
    }, { timeout: tmo });
    const hit = extractImage(data);
    if(!hit) throw Object.assign(new Error("no image in chat edit response"), { status: 502, data });
    return hit;
  }
  const parsed = parseDataUrl(imageDataUrl);
  if(!parsed){
    const err = new Error("bad image");
    err.status = 400;
    throw err;
  }
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(parsed.buf)], { type: parsed.mime }), parsed.filename);
  form.append("prompt", prompt);
  form.append("model", model);
  form.append("n", "1");
  form.append("size", "1024x1024");
  if(quality && /^gpt-image/.test(String(model || ""))) form.append("quality", quality);
  const fidelity = editInputFidelity(model);
  if(fidelity) form.append("input_fidelity", fidelity);
  const data = await postForm(base + "/images/edits", key, form, tmo);
  const hit = extractImage(data);
  if(!hit) throw Object.assign(new Error("no image in edit response"), { status: 502, data });
  return hit;
}

function readCookie(req, name){
  const raw = String((req.headers && (req.headers.cookie || req.headers.Cookie)) || "");
  const parts = raw.split(/;\s*/);
  for(const p of parts){
    const i = p.indexOf("=");
    if(i > 0 && p.slice(0, i) === name) return decodeURIComponent(p.slice(i + 1));
  }
  return "";
}

function parseCountCookie(req, name){
  const raw = readCookie(req, name);
  const day = chicagoDay();
  const m = /^(\d{4}-\d{2}-\d{2})\.(\d+)$/.exec(raw);
  if(m && m[1] === day) return { day, count: parseInt(m[2], 10) || 0 };
  return { day, count: 0 };
}
function countCookieHeader(req, name, count){
  const origin = String((req.headers && (req.headers.origin || req.headers.Origin)) || "");
  const https = origin.startsWith("https://") || (req.headers && (req.headers["x-forwarded-proto"] === "https"));
  const attrs = https
    ? "; Path=/; Max-Age=172800; HttpOnly; SameSite=None; Secure"
    : "; Path=/; Max-Age=172800; HttpOnly; SameSite=Lax";
  return name + "=" + encodeURIComponent(chicagoDay() + "." + count) + attrs;
}
function parsePicCookie(req){ return parseCountCookie(req, "bw_img_cap"); }
function picCookieHeader(req, count){ return countCookieHeader(req, "bw_img_cap", count); }
function parsePhotoCookie(req){ return parseCountCookie(req, "bw_photo_cap"); }
function photoCookieHeader(req, count){ return countCookieHeader(req, "bw_photo_cap", count); }
function parseMsgCookie(req){ return parseCountCookie(req, "bw_msg_cap"); }
function msgCookieHeader(req, count){ return countCookieHeader(req, "bw_msg_cap", count); }
function parseSpeakCookie(req){ return parseCountCookie(req, "bw_speak_cap"); }
function speakCookieHeader(req, count){ return countCookieHeader(req, "bw_speak_cap", count); }
function parseTranscribeCookie(req){ return parseCountCookie(req, "bw_stt_cap"); }
function transcribeCookieHeader(req, count){ return countCookieHeader(req, "bw_stt_cap", count); }


const ALLOWED_TTS_VOICES = ["alloy","ash","ballad","coral","echo","fable","nova","onyx","sage","shimmer","verse","marin","cedar"];
const TTS_KID = "Talk to an 11-year-old named Jax. Warm, friendly, clear words, not a teacher, not a news announcer, and not robotic. Relaxed pace, a little smile in your voice. ";
const VOICE_PRESETS = [
  { id: "british-gentleman", voice: "fable", group: "british", label: "British Gentleman", blurb: "A polite British guy, like a friendly gentleman.",
    instructions: TTS_KID + "Speak with a clear, natural British English RP accent, like a friendly gentleman. Polite and easygoing, not stuffy." },
  { id: "british-adventurer", voice: "echo", group: "british", label: "British Adventurer", blurb: "A bold British explorer telling stories.",
    instructions: TTS_KID + "Speak with a natural British English accent, adventurous and bold, like a friendly explorer. Upbeat and clear." },
  { id: "british-mate", voice: "verse", group: "british", label: "Cheeky British Mate", blurb: "A fun British buddy hanging out.",
    instructions: TTS_KID + "Speak with a natural British London accent, like a cheeky, friendly mate hanging out. Casual and fun, not rude." },
  { id: "coral", voice: "coral", group: "friends", label: "Coral Buddy", blurb: "Warm, upbeat, and friendly.",
    instructions: TTS_KID + "Speak in your natural Coral voice, casual and kind." },
  { id: "nova", voice: "nova", group: "friends", label: "Nova Spark", blurb: "Bright and energetic.",
    instructions: TTS_KID + "Speak in a bright, energetic, friendly way." },
  { id: "sage", voice: "sage", group: "friends", label: "Sage Calm", blurb: "Calm, clear, and kind.",
    instructions: TTS_KID + "Speak calmly and clearly, warm and easy." },
  { id: "shimmer", voice: "shimmer", group: "friends", label: "Shimmer", blurb: "Light and cheerful.",
    instructions: TTS_KID + "Speak in a light, cheerful, friendly way." },
  { id: "alloy", voice: "alloy", group: "friends", label: "Alloy", blurb: "A balanced, friendly voice.",
    instructions: TTS_KID + "Speak in a natural, friendly way." },
  { id: "ash", voice: "ash", group: "friends", label: "Ash", blurb: "A clear, steady guy.",
    instructions: TTS_KID + "Speak in a clear, friendly, natural way." },
  { id: "echo", voice: "echo", group: "friends", label: "Echo", blurb: "A strong, clear guy.",
    instructions: TTS_KID + "Speak in a clear, friendly, natural way." },
  { id: "onyx", voice: "onyx", group: "friends", label: "Onyx", blurb: "A deep, calm guy.",
    instructions: TTS_KID + "Speak in a deep, calm, friendly way." },
  { id: "fable", voice: "fable", group: "friends", label: "Fable", blurb: "A storyteller with a British hint.",
    instructions: TTS_KID + "Speak naturally, like a friendly storyteller." },
  { id: "ballad", voice: "ballad", group: "friends", label: "Ballad", blurb: "Warm and a little dramatic.",
    instructions: TTS_KID + "Speak warmly and naturally, with a little expression." },
  { id: "verse", voice: "verse", group: "friends", label: "Verse", blurb: "Expressive and lively.",
    instructions: TTS_KID + "Speak in a lively, friendly, natural way." },
  { id: "marin", voice: "marin", group: "friends", label: "Marin", blurb: "Smooth and clear.",
    instructions: TTS_KID + "Speak smoothly, clearly, and kindly." },
  { id: "cedar", voice: "cedar", group: "friends", label: "Cedar", blurb: "Warm and natural.",
    instructions: TTS_KID + "Speak in a warm, natural, friendly way." }
];
const DEFAULT_VOICE_PRESET = "british-gentleman";

function getVoicePreset(id){
  const raw = String(id || "").toLowerCase().trim();
  return VOICE_PRESETS.find(p => p.id === raw) || VOICE_PRESETS.find(p => p.id === DEFAULT_VOICE_PRESET) || VOICE_PRESETS[0];
}
function publicVoicePresets(){
  return VOICE_PRESETS.map(p => ({ id: p.id, voice: p.voice, group: p.group, label: p.label, blurb: p.blurb }));
}

module.exports = {
  credentials, textProviders, publicTextModel, ensureTextModelResolved, pickPreferredTextModel, PREFERRED_TEXT_MODELS, TEXT_MODEL_FALLBACK, imageCredentials, imageProviderChain, applyTextModelOptions, moderateInput, decisionFromModeration, moderationHits, MODERATION_THRESHOLDS,
  corsHeaders, send, readJson,
  SYSTEM_PROMPT, HOMEWORK_TUTOR_PROMPT, isUnsafeText, looksLikeDraw, looksLikeHomework, looksLikeEdit, autocorrectKidText, stripWantPictureFlag, kidSafeImagePrompt, kidSafeEditPrompt, postJson,
  imageDailyCap, photoDailyCap, messageDailyCap, speakDailyCap, transcribeDailyCap,
  SPEAK_MAX_CHARS, TTS_VOICE, TTS_MODEL, TTS_INSTRUCTIONS,
  getVoicePreset, publicVoicePresets, DEFAULT_VOICE_PRESET, ALLOWED_TTS_VOICES,
  generateImage, editImage, editProviderChain, parseDataUrl, usesChatImage, chicagoDay,
  parsePicCookie, picCookieHeader, parsePhotoCookie, photoCookieHeader,
  parseMsgCookie, msgCookieHeader, parseSpeakCookie, speakCookieHeader,
  parseTranscribeCookie, transcribeCookieHeader,
  DEFAULT_IMAGE_MODEL, DEFAULT_IMAGE_FALLBACK
};

