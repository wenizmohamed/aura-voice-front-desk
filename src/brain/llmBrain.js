'use strict';

const business = require('../business');
const config = require('../config');

// LLM brain: any OpenAI-compatible chat completions endpoint.
//
// The model gets the business profile as its system prompt and four tools
// that map 1:1 onto the store actions (book_discovery_call, take_message,
// request_handoff, request_project_status). Tool results, including the
// booking reference, are fed back so the spoken confirmation quotes real
// data. If the API errors or times out, reply() throws and the relay falls
// back to the demo brain for that turn, so a call never dies on an API blip.

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'book_discovery_call',
      description: 'Book a 30-minute discovery call with the BERWAQA team. Only call after the caller has confirmed the read-back summary.',
      parameters: {
        type: 'object',
        properties: {
          caller_name: { type: 'string' },
          service: { type: 'string', description: 'What the call is about, e.g. "full game development".' },
          date: { type: 'string', description: 'ISO date, YYYY-MM-DD, in Asia/Dubai.' },
          time: { type: 'string', description: '24h time, HH:MM, in Asia/Dubai. Studio hours: Sunday-Thursday, starts between 09:00 and 17:00.' },
        },
        required: ['caller_name', 'service', 'date', 'time'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'take_message',
      description: 'Save a message for the team from the caller.',
      parameters: {
        type: 'object',
        properties: {
          caller_name: { type: 'string' },
          body: { type: 'string' },
        },
        required: ['caller_name', 'body'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'request_handoff',
      description: 'Hand the caller to a human: records a callback request with a summary of the conversation.',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string' },
          caller_name: { type: 'string' },
        },
        required: ['reason'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'request_project_status',
      description: 'Ask the production team for a status update on an existing project.',
      parameters: {
        type: 'object',
        properties: {
          project: { type: 'string' },
        },
        required: ['project'],
      },
    },
  },
];

function systemPrompt() {
  const services = business.services.map((s) => `- ${s.label}: ${s.blurb}`).join('\n');
  const faqs = business.faqs.map((f) => `Q (${f.keywords[0]}): ${f.answer}`).join('\n');
  return [
    `You are the voice front desk for ${business.legalName} (${business.name}), ${business.city}.`,
    business.tagline,
    `Studio hours: ${business.hours}`,
    '',
    'Services:',
    services,
    '',
    'Facts you may quote:',
    faqs,
    '',
    'How to behave on the phone:',
    '- Speak in short, natural sentences. This is a phone call, not a chat window: no lists, no markdown, no long paragraphs.',
    '- Your jobs: book discovery calls, take messages, answer factual questions from the facts above, request project status updates, and hand off to a human with a summary.',
    '- For a booking, collect: caller name, what the call is about, day and time (Asia/Dubai, Sunday-Thursday, between 9 AM and 5 PM). Read the full summary back and only call book_discovery_call after the caller confirms.',
    '- Quote the reference returned by a tool exactly (for example BK-0001).',
    '- If the caller asks for a human, do not argue: ask one short question about what it concerns, then call request_handoff.',
    '- Never invent prices, dates, client names, or project details that are not in the facts above.',
    '- If you do not know something, offer to take a message instead of guessing.',
  ].join('\n');
}

class LlmBrain {
  constructor(store) {
    this.store = store;
    this.name = 'llm';
    this.system = systemPrompt();
  }

  newState() {
    return { messages: [{ role: 'system', content: this.system }] };
  }

  _runTool(session, name, args) {
    const s = this.store;
    switch (name) {
      case 'book_discovery_call': {
        const action = s.addAction(session.callSid, 'booking',
          `Discovery call about ${args.service} with ${args.caller_name} on ${args.date} at ${args.time} (Asia/Dubai)`,
          { callerName: args.caller_name, service: args.service, date: args.date, time: args.time, timezone: business.timezone, callerPhone: session.from });
        return { ok: true, reference: action.ref };
      }
      case 'take_message': {
        const action = s.addAction(session.callSid, 'message',
          `Message from ${args.caller_name}: ${args.body}`,
          { callerName: args.caller_name, body: args.body, callerPhone: session.from });
        return { ok: true, reference: action.ref };
      }
      case 'request_handoff': {
        const summary =
          `Handoff requested by ${args.caller_name || 'the caller'} (${session.from}). Reason given: "${args.reason}". ` +
          `Call so far: ${session.turns.filter((t) => t.role === 'caller').map((t) => t.text).join(' | ') || 'no prior requests'}.`;
        const action = s.addAction(session.callSid, 'handoff', summary,
          { callerName: args.caller_name || null, reason: args.reason, callbackNumber: session.from });
        session.pendingHandoff = { ref: action.ref, reason: args.reason, summary, callbackNumber: session.from };
        return { ok: true, reference: action.ref };
      }
      case 'request_project_status': {
        const action = s.addAction(session.callSid, 'status_request',
          `Status update requested for project "${args.project}" by caller ${session.from}`,
          { project: args.project, callerPhone: session.from });
        return { ok: true, reference: action.ref };
      }
      default:
        return { ok: false, error: `unknown tool ${name}` };
    }
  }

  async _chat(messages) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.llm.timeoutMs);
    try {
      const res = await fetch(`${config.llm.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.llm.apiKey}`,
        },
        body: JSON.stringify({
          model: config.llm.model,
          messages,
          tools: TOOLS,
          tool_choice: 'auto',
          temperature: 0.4,
        }),
      });
      if (!res.ok) throw new Error(`LLM API ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async reply(session, userText) {
    const state = session.brainState;
    state.messages.push({ role: 'user', content: userText });
    let completion = await this._chat(state.messages);
    let message = completion.choices && completion.choices[0] && completion.choices[0].message;
    if (!message) throw new Error('LLM API returned no message');

    // Tool-call loop (bounded): execute tools, feed results back, re-ask.
    for (let round = 0; round < 4 && message.tool_calls && message.tool_calls.length; round++) {
      state.messages.push(message);
      for (const call of message.tool_calls) {
        let args = {};
        try { args = JSON.parse(call.function.arguments || '{}'); } catch { args = {}; }
        const result = this._runTool(session, call.function.name, args);
        state.messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
      }
      completion = await this._chat(state.messages);
      message = completion.choices && completion.choices[0] && completion.choices[0].message;
      if (!message) throw new Error('LLM API returned no message after tool calls');
    }

    const text = (message.content || '').trim();
    if (!text) throw new Error('LLM API returned empty content');
    state.messages.push({ role: 'assistant', content: text });
    const out = { text };
    if (session.pendingHandoff) {
      out.handoff = session.pendingHandoff;
      session.pendingHandoff = null;
    }
    return out;
  }
}

module.exports = LlmBrain;
