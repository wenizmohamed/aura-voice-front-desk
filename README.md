# BERWAQA Voice Front Desk

**A real-time AI voice receptionist that answers the phone for a real business, does real work, and never leaves a caller in a dead end.**

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/) — Track 1: The Voice AI Agent.

The front desk works for **BERWAQA Gaming Development Services - L.L.C**, a game
development and AI studio in Dubai. When the studio's number rings, the agent
picks up in under a second and can:

- **Book a discovery call** — collects the caller's name, what the project is
  about, and a day/time inside studio hours (Sunday–Thursday, 9–5 Gulf Time),
  reads the summary back, and only books on a confirmed "yes". Every booking
  gets a reference (e.g. `BK-0001`).
- **Take a message** — with read-back confirmation and a reference.
- **Answer real questions** — services, pricing approach, timelines, location,
  NDA policy — from the studio's actual facts, never invented ones.
- **Request a project status update** from the production team.
- **Hand off to a human properly** — captures why, writes a summary of the
  whole conversation, queues it for the team, and (in production) ends the
  Conversation Relay leg with handoff data so Twilio can dial a person.

Every call, transcript, booking, message and handoff lands live on an
**operator dashboard**, so the business sees what its phone line did — the
moment it happens.

## Why it wins on the criteria

- **Technological Implementation** — Twilio Conversation Relay for STT, TTS
  and turn-taking; a WebSocket relay with per-sentence token streaming,
  interruption accounting, DTMF handling, and a tool-calling LLM brain
  (book / message / handoff / status) whose tool results are real store
  actions with real references.
- **Design** — short spoken sentences, read-back confirmations, slot-filling
  that accepts answers in any order ("tomorrow at 10, my name is Sara, it's
  about a mobile game"), graceful silence handling, and a deterministic
  fallback brain that takes over mid-call if the LLM ever fails, so a caller
  never hears dead air.
- **Potential Impact** — small studios and service businesses lose work to
  missed calls. This is a 24/7 front desk that costs a phone number, and the
  dashboard proves the work it did.
- **Innovation** — the handoff is a structured brief, not a transfer into the
  void; and the whole agent runs with **zero API keys in demo mode**, so
  anyone can clone it and hear it work.

## Architecture

```
Caller ──PSTN──► Twilio number ──► POST /voice (TwiML: <ConversationRelay>)
                                        │
                                        ▼
                              WebSocket  /relay   ◄── this server
                              setup / prompt / interrupt / dtmf / error
                              text tokens streamed back per sentence
                                        │
                                        ▼
                              Brain (pluggable)
                              ├─ LLM brain: OpenAI-compatible chat API
                              │   + tools (book, message, handoff, status)
                              └─ Demo brain: deterministic state machine
                                  (no keys; also the live fallback)
                                        │
                                        ▼
                              Store: calls, transcripts, actions
                              (in-memory + append-only JSONL log)
                                        │
                                        ▼
                              Operator dashboard  GET /  (+ /api/state)
```

Twilio owns the audio (speech recognition, text-to-speech, barge-in). This
server only exchanges text, which keeps latency low and the brain swappable:
OpenAI, Gemini, an Anthropic proxy, or a local model — anything with an
OpenAI-compatible chat completions endpoint.

## Quickstart — demo mode (no accounts, no keys)

```bash
npm install
npm start          # http://localhost:3000
npm test           # full end-to-end verification with a simulated caller
```

Open <http://localhost:3000> for the operator dashboard. `npm test` boots
the server and plays three scripted calls over the real Conversation Relay
WebSocket protocol — a booking, a human handoff, and a message — asserting
spoken replies, references, dashboard state and handoff data. 16 checks, all
offline.

## Going live — what you need

| Item | Why | Where |
| --- | --- | --- |
| Twilio account (upgraded) | Conversation Relay is not on trial accounts | See `DEPLOYMENT_RUNBOOK.md` — the hackathon's $25 promo code covers this |
| A Twilio phone number | The number callers and judges dial | Twilio Console → Phone Numbers |
| A public HTTPS host | Twilio must reach `/voice` and `/relay` | ngrok (free, fastest) or Railway/Render/Fly/VPS |
| An LLM API key | The production brain (optional — demo brain works without) | `LLM_API_KEY` in `.env` |

Full mechanical steps, in order, are in **DEPLOYMENT_RUNBOOK.md**.
Submission copy, the video script and the final checklist are in
**SUBMISSION_PACKAGE.md**, **VIDEO_SCRIPT.md** and **SUBMISSION_PLAN.md**.

## Configuration

Copy `.env.example` to `.env`. Highlights:

- `BRAIN_MODE` — `auto` (default), `demo`, or `llm`.
- `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` — any OpenAI-compatible lane.
- `PUBLIC_BASE_URL` — public URL Twilio reaches; derived from proxy headers
  when empty.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` — only
  needed for the judge-triggered outbound call endpoint.
- `HUMAN_HANDOFF_NUMBER` — where live handoffs ring; empty = record + callback.

## Endpoints

| Route | Purpose |
| --- | --- |
| `POST /voice` | Twilio inbound voice webhook → Conversation Relay TwiML |
| `WS /relay` | Conversation Relay WebSocket (setup/prompt/interrupt/dtmf) |
| `POST /voice/handoff` | `<Connect>` action target when a call ends with handoff data |
| `POST /voice/status` | Twilio call status callback |
| `GET /` | Operator dashboard |
| `GET /api/state` | Full state: calls, transcripts, bookings, messages, handoffs |
| `GET /api/calls/:sid` | One call, full transcript |
| `POST /api/trigger-call` | Judge trigger: place an outbound call to `{ "to": "+..." }` |
| `GET /health` | Liveness |

## Project layout

```
src/server.js          HTTP + WebSocket server, all routes
src/twiml.js           Conversation Relay TwiML + handoff TwiML
src/relay.js           Conversation Relay protocol handler, fallback logic
src/brain/index.js     Brain factory (LLM primary, demo fallback)
src/brain/llmBrain.js  Tool-calling LLM brain (OpenAI-compatible)
src/brain/demoBrain.js Deterministic receptionist state machine
src/business.js        The business profile: services, FAQs, hours, slots
src/store.js           Calls/actions store + JSONL audit log
src/outbound.js        Twilio REST outbound-call trigger
public/dashboard.html  Operator console (live transcripts + actions)
test/simulate-call.js  Offline end-to-end verification (npm test)
```

## License

MIT — see `LICENSE`. Built by Mohamed SidAhmed for BERWAQA.
