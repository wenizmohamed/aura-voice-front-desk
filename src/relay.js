'use strict';

const store = require('./store');

// Twilio Conversation Relay WebSocket handler.
//
// Protocol (Twilio -> us):  setup | prompt | interrupt | dtmf | error
// Protocol (us -> Twilio):  text  | end (optionally with handoffData)
//
// We never touch audio: Twilio does STT/TTS and turn-taking. This handler
// owns the session lifecycle, transcript logging, interruption accounting,
// and the per-turn brain call with a deterministic fallback.

function splitTokens(text) {
  // Split a reply into sentence-sized tokens so Twilio can start speaking
  // before the full reply is sent (lower perceived latency on a live call).
  const parts = String(text).match(/[^.!?]+[.!?]+\s*|[^.!?]+$/g) || [String(text)];
  return parts.map((p) => p).filter((p) => p.length);
}

function sendText(ws, text) {
  const tokens = splitTokens(text);
  tokens.forEach((token, i) => {
    ws.send(JSON.stringify({ type: 'text', token, last: i === tokens.length - 1 }));
  });
}

function attachRelay(wss, brains, hooks = null) {
  wss.on('connection', (ws) => {
    let session = null;
    let admitted = null;

    const ensureSession = (seed) => {
      if (session) return session;
      const callSid = (seed && seed.callSid) || `LOCAL-${Date.now()}`;
      const call = store.startCall({
        callSid,
        sessionId: seed && seed.sessionId,
        from: seed && seed.from,
        to: seed && seed.to,
        direction: 'inbound',
      });
      call.brain = brains.primary.name;
      session = {
        callSid,
        carrierCapture: !!admitted?.capture,
        from: call.from,
        to: call.to,
        turns: call.turns,
        brainState: brains.primary.newState(),
        fallbackState: brains.fallback.newState(),
        usingFallback: false,
        pendingHandoff: null,
      };
      return session;
    };

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      try {
        if (hooks) {
          if (msg.type === 'setup') {
            if (session || !(admitted=hooks.allow(ws,msg))) { ws.close(1008,'Unmatched call'); return; }
          } else if (!session) { ws.close(1008,'Setup required'); return; }
        }
        switch (msg.type) {
          case 'setup': {
            ensureSession(msg);
            store.addTurn(session.callSid, 'system',
              `Call started (${session.from} -> ${session.to}), brain=${brains.primary.name}`);
            break;
          }

          case 'prompt': {
            ensureSession(msg);
            // Conversation Relay streams partial transcripts with last=false;
            // only the final utterance (last=true) gets a reply.
            if (msg.last === false) break;
            const callerText = (msg.voicePrompt || '').trim();
            store.addTurn(session.callSid, 'caller', callerText);
            if (hooks) hooks.notify(session.callSid,'caller',callerText);

            let result;
            try {
              if (session.usingFallback) throw new Error('already on fallback');
              result = await brains.primary.reply(session, callerText);
            } catch (err) {
              // Never leave a live caller in silence: the deterministic
              // brain answers this turn and the rest of the call.
              console.error('[relay] Using the deterministic fallback.');
              session.usingFallback = true;
              const call = store.getCall(session.callSid);
              if (call) call.brain = 'demo (fallback)';
              result = await brains.fallback.reply(
                { ...session, brainState: session.fallbackState },
                callerText
              );
              session.fallbackState = session.fallbackState; // state mutated in place
            }

            if(hooks && session.carrierCapture && result.bookingRef) {
              void hooks.booked(session.callSid,result,callerText).catch(()=>{});
            }
            store.addTurn(session.callSid, 'agent', result.text);
            if(hooks)hooks.notify(session.callSid,'agent',result.text);
            sendText(ws, result.text);

            if (result.handoff) {
              // End the Conversation Relay leg with handoff data; Twilio
              // then POSTs to the <Connect> action URL (/voice/handoff),
              // which dials a human when one is configured.
              ws.send(JSON.stringify({
                type: 'end',
                handoffData: JSON.stringify(result.handoff),
              }));
            } else if (result.endCall) {
              ws.send(JSON.stringify({ type: 'end' }));
            }
            break;
          }

          case 'interrupt': {
            if (session) {
              store.addInterruption(session.callSid);
            if (hooks) hooks.notify(session.callSid,'interrupt',msg.utteranceUntilInterrupt||'');
              store.addTurn(session.callSid, 'system',
                `Caller interrupted the agent (heard up to: "${msg.utteranceUntilInterrupt || ''}")`);
            }
            break;
          }

          case 'dtmf': {
            ensureSession(msg);
            store.addTurn(session.callSid, 'system', `Caller pressed DTMF ${msg.digit}`);
            if (msg.digit === '0') {
              const result = await brains.fallback.reply(
                { ...session, brainState: session.fallbackState },
                'I want to speak to a human'
              );
              store.addTurn(session.callSid, 'agent', result.text);
              sendText(ws, result.text);
              if (result.handoff) {
                ws.send(JSON.stringify({ type: 'end', handoffData: JSON.stringify(result.handoff) }));
              }
            }
            break;
          }

          case 'error': {
            if (session) store.addTurn(session.callSid, 'system', `Twilio error: ${msg.description || 'unknown'}`);
            console.error('[relay] Twilio reported a session error.');
            break;
          }

          default:
            break;
        }
      } catch (err) {
        console.error('[relay] message handler failed.');
        try {
          sendText(ws, 'Sorry, I had a brief technical hiccup. Could you say that once more?');
        } catch { /* socket already gone */ }
      }
    });

    ws.on('close', () => {
      if (session) store.endCall(session.callSid, 'ended');
    });
    ws.on('error', (err) => {
      console.error('[relay] WebSocket error.');
      if (session) store.endCall(session.callSid, 'error');
    });
  });
}

module.exports = { attachRelay };
