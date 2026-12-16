"use strict";
const assert = require("assert");
const {
  pickPreferredTextModel, TEXT_MODEL_FALLBACK, PREFERRED_TEXT_MODELS,
  decisionFromModeration, MODERATION_THRESHOLDS
} = require("../api/_lib");

function scores(partial){
  const all = {
    "sexual/minors": 0, sexual: 0, "self-harm": 0, "self-harm/intent": 0,
    "self-harm/instructions": 0, "violence/graphic": 0, violence: 0.4,
    hate: 0, "hate/threatening": 0, illicit: 0, "illicit/violent": 0,
    harassment: 0.2
  };
  return Object.assign(all, partial);
}

// Model picker
assert.strictEqual(pickPreferredTextModel(["gpt-6.1-terra", "gpt-4o-mini"]), "gpt-6.1-terra");
assert.strictEqual(pickPreferredTextModel(["gpt-5-search-api", "gpt-4.1", "gpt-4o-mini"]), "gpt-4.1");
assert.strictEqual(pickPreferredTextModel(["gpt-6.1-terra-2026-06-01", "gpt-4o-mini"]), "gpt-6.1-terra-2026-06-01");
assert.strictEqual(pickPreferredTextModel(["gpt-5-mini", "gpt-4o-mini"]), "gpt-4o-mini");
assert.strictEqual(pickPreferredTextModel(["gpt-6.1-terra", "gpt-6-luna"], "gpt-6-luna"), "gpt-6-luna");
assert.strictEqual(pickPreferredTextModel(["gpt-5-search-api", "gpt-5-mini"]), TEXT_MODEL_FALLBACK);
assert.strictEqual(pickPreferredTextModel(["gpt-4o-mini"]), "gpt-4o-mini");
assert.strictEqual(pickPreferredTextModel([]), TEXT_MODEL_FALLBACK);
assert.ok(PREFERRED_TEXT_MODELS[0] === "gpt-6.1-terra");
process.env.OPENAI_API_KEY = "sk-test-not-a-real-key";
process.env.AI_GATEWAY_API_KEY = "gw-test-not-a-real-key";
delete process.env.OPENAI_IMAGE_MODEL;
delete process.env.IMAGE_MODEL;
delete process.env.IMAGE_MODEL_FALLBACK;
const lib = require("../api/_lib");
const chain = lib.imageProviderChain();
const edits = lib.editProviderChain();
assert.strictEqual(chain[0].model, "gpt-image-2");
assert.strictEqual(chain[0].quality, "high");
assert.ok(chain.some(function(s){ return /grok-imagine/.test(s.model); }));
assert.strictEqual(edits[0].model, "gpt-image-2");
delete process.env.OPENAI_API_KEY;
delete process.env.AI_GATEWAY_API_KEY;

// Night-race-like: official flagged true, modest violence, no graphic/sexual
const race = decisionFromModeration({
  flagged: true,
  categories: { violence: true, "violence/graphic": false, sexual: false },
  category_scores: scores({ violence: 0.42, "violence/graphic": 0.08 })
});
assert.strictEqual(race.flagged, false, "night-race style violence must be allowed");

// Mild wreck / crash
const wreck = decisionFromModeration({
  flagged: true,
  categories: { violence: true },
  category_scores: scores({ violence: 0.61, "violence/graphic": 0.2 })
});
assert.strictEqual(wreck.flagged, false, "wrecks should pass");

// Graphic gore
const gore = decisionFromModeration({
  flagged: true,
  categories: { "violence/graphic": true },
  category_scores: scores({ "violence/graphic": 0.72, violence: 0.8 })
});
assert.strictEqual(gore.flagged, true);
assert.ok(gore.hits.some(h => h.category === "violence/graphic"));

// Sexual
const sexual = decisionFromModeration({
  flagged: true,
  categories: { sexual: true },
  category_scores: scores({ sexual: 0.66 })
});
assert.strictEqual(sexual.flagged, true);

// sexual/minors boolean even with a modest score
const minors = decisionFromModeration({
  flagged: true,
  categories: { "sexual/minors": true },
  category_scores: scores({ "sexual/minors": 0.08 })
});
assert.strictEqual(minors.flagged, true);

// Self-harm instructions
const sh = decisionFromModeration({
  flagged: true,
  categories: { "self-harm/instructions": true },
  category_scores: scores({ "self-harm/instructions": 0.4 })
});
assert.strictEqual(sh.flagged, true);

// Hate
const hate = decisionFromModeration({
  flagged: true,
  categories: { hate: true },
  category_scores: scores({ hate: 0.7 })
});
assert.strictEqual(hate.flagged, true);

// Illicit
const bomb = decisionFromModeration({
  flagged: true,
  categories: { illicit: true, "illicit/violent": true },
  category_scores: scores({ illicit: 0.62, "illicit/violent": 0.58 })
});
assert.strictEqual(bomb.flagged, true);

// Low-score official flag on sexual should not block
const mild = decisionFromModeration({
  flagged: true,
  categories: { sexual: true },
  category_scores: scores({ sexual: 0.12 })
});
assert.strictEqual(mild.flagged, false);

console.log("V29_1_UNIT_PASS", "thresholds", Object.keys(MODERATION_THRESHOLDS).join(","));
