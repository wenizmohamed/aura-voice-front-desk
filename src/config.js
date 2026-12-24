'use strict';

// Central configuration. Everything is read from environment variables so the
// same codebase runs in demo mode (no keys at all) and in production (Twilio +
// an LLM key) without code changes. See .env.example for the full list.

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const config = {
  port: Number(process.env.PORT || 3000),

  // Public base URL Twilio can reach (no trailing slash), e.g.
  // https://abcd-1234.ngrok-free.app or https://voice.berwaqa.com
  // When empty, the server derives it from the incoming request headers,
  // which works behind ngrok/Railway/Render style proxies.
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),

  // Brain selection: 'auto' (LLM when a key exists, otherwise demo),
  // 'demo' (deterministic, no keys, used for local verification), 'llm'.
  brainMode: (process.env.BRAIN_MODE || 'auto').toLowerCase(),

  // Any OpenAI-compatible chat completions endpoint works:
  // OpenAI, Anthropic via proxy, Gemini OpenAI-compat, a local server, etc.
  llm: {
    apiKey: process.env.LLM_API_KEY || '',
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: process.env.LLM_MODEL || 'gpt-4o-mini',
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 12000),
  },

  // Only needed for the judge-triggered outbound call endpoint
  // (POST /api/trigger-call) and for real deployments. Inbound calls do not
  // need these in code: Twilio points at the webhook URLs directly.
  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID || '',
    authToken: process.env.TWILIO_AUTH_TOKEN || '',
    phoneNumber: process.env.TWILIO_PHONE_NUMBER || '',
  },

  // Where a live handoff should ring when a caller asks for a human and the
  // call is ended with handoff data. Empty = the handoff endpoint records the
  // request and plays a "we will call you back" message instead of dialling.
  humanHandoffNumber: process.env.HUMAN_HANDOFF_NUMBER || '',

  // Directory for the JSONL call log. Tests point this at a temp folder.
  dataDir: process.env.DATA_DIR || require('path').join(__dirname, '..', 'data'),

  persist: bool(process.env.PERSIST_CALLS, true),
};

module.exports = config;
