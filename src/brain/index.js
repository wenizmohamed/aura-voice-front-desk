'use strict';

const config = require('../config');
const DemoBrain = require('./demoBrain');
const LlmBrain = require('./llmBrain');

// Brain factory.
//
// A "brain" turns one caller utterance into one spoken reply plus optional
// structured actions. Two implementations share the interface:
//   reply(session, userText) -> Promise<{ text, endCall?, handoff? }>
//   newState()               -> per-call conversation state
//
// The relay always keeps a DemoBrain instance as the per-turn fallback: if
// the LLM errors, that turn is answered by the deterministic brain instead
// of going silent on a live caller.

function createBrains(store) {
  const demo = new DemoBrain(store);
  let primary = demo;
  let mode = 'demo';

  const wantLlm = config.brainMode === 'llm' || (config.brainMode === 'auto' && config.llm.apiKey);
  if (wantLlm) {
    if (!config.llm.apiKey) {
      console.warn('[brain] BRAIN_MODE=llm but LLM_API_KEY is empty; using demo brain.');
    } else {
      primary = new LlmBrain(store);
      mode = 'llm';
    }
  }
  console.log(`[brain] primary=${primary.name} mode=${config.brainMode} fallback=demo`);
  return { primary, fallback: demo, mode };
}

module.exports = { createBrains };
