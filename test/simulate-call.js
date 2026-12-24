'use strict';

// End-to-end verification without a phone, a Twilio account, or any API key.
//
// Boots the real server on an ephemeral port, then:
//   1. checks GET /health
//   2. checks POST /voice returns Conversation Relay TwiML pointing at /relay
//   3. checks GET / serves the dashboard
//   4. plays a scripted caller over the real /relay WebSocket, speaking the
//      exact JSON protocol Twilio Conversation Relay uses, and walks a full
//      booking: intent + service + name + day/time in one utterance, then
//      confirmation. Asserts the spoken confirmation carries a booking
//      reference and that /api/state shows the booking action.
//   5. plays a second call that asks for a human and asserts a handoff
//      action with a summary is recorded and the relay ends the leg with
//      handoffData.
//   6. plays a third call that leaves a message and asserts the message.
//
// Run: npm test

process.env.BRAIN_MODE = 'demo';
process.env.PERSIST_CALLS = 'false';

const assert = require('assert');
const WebSocket = require('ws');
const { start } = require('../src/server');

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (err) {
    results.push(`FAIL  ${name}\n      ${err.message}`);
    process.exitCode = 1;
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// A minimal Conversation Relay peer: collects agent text tokens until the
// final token of a reply, exactly like Twilio would before speaking.
class SimulatedCaller {
  constructor(port, callSid, from) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
    this.callSid = callSid;
    this.from = from;
    this.buffer = '';
    this.waiters = [];
    this.ended = null;
    this.ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'text') {
        this.buffer += msg.token;
        if (msg.last) {
          const reply = this.buffer;
          this.buffer = '';
          const waiter = this.waiters.shift();
          if (waiter) waiter(reply);
        }
      } else if (msg.type === 'end') {
        this.ended = msg;
        const waiter = this.waiters.shift();
        if (waiter) waiter(null);
      }
    });
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
    this.ws.send(JSON.stringify({
      type: 'setup',
      sessionId: `sess-${this.callSid}`,
      callSid: this.callSid,
      from: this.from,
      to: '+97140000000',
      direction: 'inbound',
      callStatus: 'ringing',
    }));
    await sleep(50);
  }

  say(text) {
    const replyPromise = new Promise((resolve) => this.waiters.push(resolve));
    this.ws.send(JSON.stringify({ type: 'prompt', voicePrompt: text, last: true }));
    return replyPromise;
  }

  interrupt() {
    this.ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: 'partial words' }));
  }

  hangUp() {
    this.ws.close();
  }
}

(async () => {
  const { server, port } = await start(0);
  const base = `http://127.0.0.1:${port}`;
  console.log(`[test] server booted on ${base}`);

  try {
    // 1. health
    const health = await (await fetch(`${base}/health`)).json();
    check('GET /health returns ok', () => assert.strictEqual(health.ok, true));

    // 2. voice webhook TwiML
    const twiml = await (await fetch(`${base}/voice`, { method: 'POST' })).text();
    check('POST /voice returns ConversationRelay TwiML', () => {
      assert.ok(twiml.includes('<ConversationRelay'), 'missing ConversationRelay element');
      assert.ok(twiml.includes('/relay'), 'missing relay websocket url');
      assert.ok(twiml.includes('welcomeGreeting='), 'missing welcome greeting');
      assert.ok(twiml.includes('/voice/handoff'), 'missing handoff action url');
    });

    // 3. dashboard
    const dash = await (await fetch(`${base}/`)).text();
    check('GET / serves the operator dashboard', () => {
      assert.ok(dash.includes('BERWAQA Voice Front Desk'), 'dashboard title missing');
      assert.ok(dash.includes('/api/state'), 'dashboard does not poll the state API');
    });

    // 4. scripted booking call
    const caller = new SimulatedCaller(port, 'CA_TEST_BOOKING', '+971501112223');
    await caller.open();
    let reply = await caller.say('Hi, I would like to book a discovery call about building a mobile game');
    check('booking flow asks for the caller name', () => {
      assert.ok(/name/i.test(reply), `unexpected reply: ${reply}`);
    });
    reply = await caller.say('My name is Sara Ahmed');
    check('booking flow asks for day and time', () => {
      assert.ok(/day|time/i.test(reply), `unexpected reply: ${reply}`);
    });
    caller.interrupt(); // barge-in must not break the session
    // Sunday is always inside BERWAQA's Sunday-Thursday working week,
    // whatever date this test happens to run on.
    reply = await caller.say('Sunday at 10 am');
    check('booking flow reads back a confirmation summary', () => {
      assert.ok(/confirm|shall i book/i.test(reply), `unexpected reply: ${reply}`);
      assert.ok(/Sara/.test(reply), 'summary missing caller name');
      assert.ok(/mobile game/i.test(reply), 'summary missing service');
      assert.ok(/Sunday/.test(reply), 'summary missing day');
      assert.ok(/10:00 AM/.test(reply), 'summary missing time');
    });
    reply = await caller.say('Yes, book it');
    let bookingRef = null;
    check('booking confirmed with a reference', () => {
      const m = reply.match(/BK-\d{4}/);
      assert.ok(m, `no booking reference in reply: ${reply}`);
      bookingRef = m[0];
    });
    caller.hangUp();
    await sleep(100);

    let state = await (await fetch(`${base}/api/state`)).json();
    check('booking action recorded in /api/state', () => {
      const booking = state.bookings.find((b) => b.ref === bookingRef);
      assert.ok(booking, 'booking not found in state');
      assert.strictEqual(booking.data.callerName, 'Sara Ahmed');
      assert.strictEqual(booking.data.time, '10:00');
      assert.ok(/mobile game/i.test(booking.data.service), 'wrong service stored');
    });
    check('transcript captured caller and agent turns', () => {
      const call = state.calls.find((c) => c.callSid === 'CA_TEST_BOOKING');
      assert.ok(call, 'call missing');
      assert.ok(call.turns.some((t) => t.role === 'caller' && /mobile game/i.test(t.text)));
      assert.ok(call.turns.some((t) => t.role === 'agent' && /BK-\d{4}/.test(t.text)));
      assert.strictEqual(call.interruptions, 1, 'interruption was not accounted');
    });

    // 5. handoff call
    const caller2 = new SimulatedCaller(port, 'CA_TEST_HANDOFF', '+971509998887');
    await caller2.open();
    reply = await caller2.say('I need to speak to a human about a contract problem');
    check('handoff flow asks what it concerns', () => {
      assert.ok(/right person|what is it about/i.test(reply), `unexpected reply: ${reply}`);
    });
    const endPromise = new Promise((resolve) => {
      const iv = setInterval(() => {
        if (caller2.ended) { clearInterval(iv); resolve(caller2.ended); }
      }, 25);
    });
    reply = await caller2.say('Our signed agreement has a payment clause we dispute');
    const endMsg = await Promise.race([endPromise, sleep(2000).then(() => null)]);
    check('handoff reply promises a callback with a reference', () => {
      assert.ok(/HO-\d{4}/.test(reply), `unexpected reply: ${reply}`);
    });
    check('relay ends the leg with handoffData', () => {
      assert.ok(endMsg && endMsg.handoffData, 'no end/handoffData received');
      const data = JSON.parse(endMsg.handoffData);
      assert.ok(/payment clause/.test(data.reason), 'handoff reason not carried through');
      assert.ok(/summary/i.test(JSON.stringify(data)) || data.summary, 'handoff summary missing');
    });
    caller2.hangUp();
    await sleep(100);

    // 6. message call, all-in-one utterance for name + flow
    const caller3 = new SimulatedCaller(port, 'CA_TEST_MESSAGE', '+971507776665');
    await caller3.open();
    reply = await caller3.say('Can I leave a message please');
    reply = await caller3.say('My name is Omar Khalid');
    reply = await caller3.say('Please tell the team the demo build is approved and we can start Monday');
    check('message flow reads the message back', () => {
      assert.ok(/demo build is approved/.test(reply), `unexpected reply: ${reply}`);
    });
    reply = await caller3.say('Yes');
    check('message saved with a reference', () => {
      assert.ok(/MSG-\d{4}/.test(reply), `unexpected reply: ${reply}`);
    });
    caller3.hangUp();
    await sleep(100);

    state = await (await fetch(`${base}/api/state`)).json();
    check('final state totals: 3 calls, 1 booking, 1 message, 1 handoff', () => {
      assert.strictEqual(state.totals.calls, 3);
      assert.strictEqual(state.totals.bookings, 1);
      assert.strictEqual(state.totals.messages, 1);
      assert.strictEqual(state.totals.handoffs, 1);
    });

    // 7. trigger-call guard rails (no Twilio credentials in this environment)
    const trigger = await (await fetch(`${base}/api/trigger-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '+971501234567' }),
    })).json();
    check('POST /api/trigger-call refuses cleanly without Twilio credentials', () => {
      assert.strictEqual(trigger.ok, false);
      assert.strictEqual(trigger.error, 'twilio_not_configured');
      assert.ok(trigger.missing.includes('TWILIO_ACCOUNT_SID'));
    });
  } finally {
    server.close();
  }

  console.log('\n' + results.join('\n'));
  console.log(process.exitCode ? '\n[test] FAILURES PRESENT' : '\n[test] ALL CHECKS PASSED');
  process.exit(process.exitCode || 0);
})().catch((err) => {
  console.error('[test] crashed:', err);
  console.log('\n' + results.join('\n'));
  process.exit(1);
});
