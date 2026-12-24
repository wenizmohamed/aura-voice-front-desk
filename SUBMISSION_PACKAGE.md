# Devpost Submission Package — BERWAQA Voice Front Desk

Every field of the Twilio Voice AI Hackathon submission form, drafted in
full and ready to paste. Fields that depend on the Twilio account or the
recorded video are marked **[AFTER ACCOUNT]** / **[AFTER VIDEO]** with the
exact value format and where it comes from in `DEPLOYMENT_RUNBOOK.md`.

Deadline: **January 25, 2027, 5:00 PM PT (January 26, 2027, 5:00 AM Dubai)**.

---

## Project name

```
BERWAQA Voice Front Desk
```

## Tagline (short description)

```
An AI voice receptionist that answers a real studio's phone line, books discovery calls, takes messages, and hands off to a human with a written summary — live on an operator dashboard.
```

## Track / category selection

**Track 1: The Voice AI Agent** — the only track this project can enter, and
the right one:

- The official rules define Track 1 as "an interactive, voice-first AI agent
  or automated phone hotline… a booking or support hotline, or workflow
  automation triggered by phone calls." This project is precisely that: a
  working front desk for a real business that books, messages, and escalates.
- Track 2 (The Voice-First NPC) is for a fictional persona or character; this
  agent is an operator, not a character, so Track 2 would fail the Stage One
  theme check.
- Prize reality from the official rules (checked Dec 24, 2026): Track 1 pays
  $7,500 (1st) and $3,000 (2nd), and 6 Honorable Mentions of $1,500 are open
  to all eligible projects. There are no separate "Best Overall" or
  tool-category prizes in the official rules, and each project can win at
  most one prize. The strategy is therefore: maximise the five equally
  weighted criteria inside Track 1 rather than chase category angles.

## Full description (paste into "Description")

```
## The problem

BERWAQA is a small game development and AI studio in Dubai. Like every small
studio, it loses work the same way: a potential client calls while the team
is heads-down in production, nobody picks up, and the caller does not leave
a voicemail — they call the next studio. Hold music and "press 1 for sales"
menus are not a fix; callers hang up on those too.

## What we built

The BERWAQA Voice Front Desk is a real-time AI voice receptionist that
answers the studio's actual phone line, 24/7, and does the work of a front
desk — not a demo of one:

* **Books discovery calls.** It asks what the project is about, takes the
  caller's name, finds a day and time inside studio hours (Sunday–Thursday,
  9–5 Gulf Time), reads the full summary back, and only books after the
  caller confirms. Every booking gets a reference number the caller can
  quote (BK-0001).
* **Takes messages that actually arrive.** Read-back confirmation, a
  reference, and the message is on the team's dashboard the second the call
  ends.
* **Answers from real facts.** Services, pricing approach, timelines,
  location, NDA policy — answered from the studio's real profile. It never
  invents a price or a date.
* **Handles project status requests** and routes them to the production
  team with a reference.
* **Hands off like a professional.** When a caller wants a human, the agent
  captures why, writes a summary of the entire conversation, queues it for
  the team, and ends the Twilio leg with handoff data so the call can be
  bridged to a person. No caller ever reaches a dead end.

Everything lands live on an **operator dashboard**: every call, its full
transcript, every booking, message and handoff, as it happens. The business
doesn't have to trust that the agent worked — it can watch it work.

## How it uses Twilio

* **Conversation Relay** carries the call: Twilio does speech recognition,
  text-to-speech and turn-taking. Our server runs a WebSocket endpoint
  speaking the Relay protocol (setup / prompt / interrupt / dtmf / error),
  streams the agent's reply back in sentence-sized text tokens so speech
  starts sooner, accounts for caller interruptions (barge-in), treats DTMF
  "0" as an operator request, and ends the leg with structured handoffData
  when a human takes over.
* **Programmable Voice** webhooks: the inbound call hits a TwiML endpoint
  that connects the call to Conversation Relay; a status callback keeps the
  dashboard truthful; and a REST endpoint lets judges trigger an outbound
  call to their own phone if they'd rather be called than call.

## The brain: bring your own LLM, never go silent

The conversation brain is pluggable. In production it is an LLM (any
OpenAI-compatible endpoint) with four tools — book_discovery_call,
take_message, request_handoff, request_project_status — that write real
actions with real references. Alongside it ships a complete deterministic
receptionist brain that needs **no API keys at all**: it runs the demo, it
powers the offline test suite, and it silently takes over any turn the LLM
fails on, so a live caller never hears dead air.

## Why it matters

Missed calls are the quiet revenue leak of every small service business.
This is a front desk that costs a phone number, speaks naturally, does
verifiable work, and shows its work. It is running today for a real studio,
in a real city, with real services and real hours — and the same code fronts
any small business by swapping one business-profile file.

## What's next

Calendar invites and email confirmations for bookings, Arabic/English
bilingual greeting and conversation, CRM sync for leads, and outbound
reminder calls the day before each discovery call.
```

## Built with (paste into "Built With")

```
twilio, twilio-conversation-relay, twilio-programmable-voice, node.js,
express, websockets, openai-api, llm, function-calling, javascript,
html, css
```

## Try it / testing access for judges

Dial-in line (goes on the submission form as the project phone number):

```
[AFTER ACCOUNT] The Twilio number provisioned in DEPLOYMENT_RUNBOOK.md
step 3, in E.164 format, e.g. +1 XXX XXX XXXX or +971 ...
```

Testing instructions field (paste, then replace the number):

```
Two ways to test the live agent:

1. CALL IT: dial [AFTER ACCOUNT: the Twilio number] from any phone. The
   agent answers immediately. Try: (a) "I want to book a discovery call
   about a mobile game" and complete the booking — you will be read a
   summary and given a reference like BK-0001; (b) call again and ask for
   a human — you will be asked what it concerns and given a handoff
   reference; (c) ask "how much does a game cost?" for a factual answer.

2. BE CALLED: open [AFTER DEPLOY: dashboard URL]/api/trigger-call is a
   POST endpoint — or use the "Call me" instructions on the project page:
   POST { "to": "+<your number, E.164>" } and the agent calls you within
   seconds. (Requires the Twilio credentials configured per the repo
   README; the dial-in option above always works.)

Watch it work: the operator dashboard at [AFTER DEPLOY: dashboard URL]
shows every call, transcript, booking and handoff live, including yours.
No login is required for the dashboard during judging.
```

## Links

- **Code repository:** `[AFTER REPO PUSH] Public GitHub URL — the repo must
  show the MIT license at the top of the page (LICENSE file is already in
  the repo root).`
- **Demo video:** `[AFTER VIDEO] Public YouTube URL of the under-3-minute
  video recorded from VIDEO_SCRIPT.md.`
- **Project website / dashboard:** `[AFTER DEPLOY] Public dashboard URL
  from DEPLOYMENT_RUNBOOK.md step 4.`

## Architecture write-up (optional field — paste in full)

```
Caller → PSTN → Twilio number
  → POST /voice returns TwiML <Connect><ConversationRelay url="wss://…/relay">
  → Twilio performs STT, TTS and turn-taking; our server exchanges text only.

WebSocket /relay (this repo, src/relay.js):
  setup     → open a session + call record
  prompt    → final caller utterance → brain → reply streamed back as
              sentence-sized {type:"text"} tokens, last=true on the final one
  interrupt → logged against the call (barge-in accounting on the dashboard)
  dtmf      → "0" routes to the human-handoff flow
  end       → when a handoff is queued we end the leg with handoffData;
              Twilio then POSTs /voice/handoff, which dials the configured
              human number or closes with a callback promise.

Brain (src/brain/):
  LLM brain — OpenAI-compatible chat completions + 4 tools mapped 1:1 to
  store actions; tool results (incl. booking references) are fed back to
  the model so spoken confirmations quote real data.
  Demo brain — deterministic state machine implementing the same contract;
  also the per-turn fallback if the LLM errors, and the engine of the
  offline end-to-end test suite (test/simulate-call.js, 16 checks).

Store (src/store.js): in-memory calls/actions + append-only JSONL audit
log; the dashboard (public/dashboard.html) polls /api/state every 1.5s.

Outbound (src/outbound.js): POST /api/trigger-call places a judge-requested
outbound call through the Twilio REST API when credentials are configured,
and refuses with a precise missing-config list when they are not.
```

## Gallery images to capture (after deploy, before submitting)

1. Dashboard during a live call: transcript mid-conversation, "live" chip.
2. Dashboard after the scripted trio: booking card `BK-…`, message card,
   handoff card with the written summary.
3. Phone mid-call next to the dashboard (the same frame as the video open).
4. The repo README architecture diagram section (screenshot of the diagram
   block is acceptable; a drawn diagram is better if time allows).

## Devpost form answers — misc

- **"What was newly created / significantly modified during the period?"**
  (if asked): "The entire project was created during the hackathon period
  (December 2026 – January 2027): the Conversation Relay service, both
  conversation brains, the operator dashboard, and the test suite."
- **Team**: Solo entry, Mohamed SidAhmed (wenizmohamed), Dubai, UAE.
- **Eligibility note**: UAE is not on the rules' exclusion list (Brazil,
  Quebec, Russia, Crimea, Cuba, Iran, North Korea, OFAC-sanctioned
  countries). Confirmed against the official rules on Dec 24, 2026.
