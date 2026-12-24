# Demo Video Script — BERWAQA Voice Front Desk

**Hard rules from the official hackathon rules:** under 3 minutes (judges
are not required to watch past 3:00), public on YouTube, a live call working
in the first 10–15 seconds, no third-party trademarks or copyrighted music.
Target runtime of this script: **2:40**.

**Setup before recording**

- Deploy per `DEPLOYMENT_RUNBOOK.md`; the Twilio number must be live.
- Screen layout for capture (1080p): left half = the operator dashboard
  (browser, `GET /`), right half = a phone on speaker (a real phone filmed
  by camera, or the Twilio call placed to your own mobile on speaker next
  to the microphone). The dashboard must be readable at YouTube size: zoom
  the browser to 125%.
- Record the calls as real calls. Do not simulate the audio in editing —
  the Presentation criterion is "a live call working end to end".
- Quiet room, phone on a stand, speaker volume high, microphone close to
  the phone. Record screen and room audio together (OBS or equivalent).
- Captions: add subtitles in YouTube Studio after upload (the rules require
  English; the narration below is the caption text).

---

## Shot 1 — Cold open: a real call, answered (0:00–0:18)

- **On screen:** The phone dials the Twilio number. The dashboard is empty.
  The call connects; the dashboard's call card appears with status "live".
- **Audio (the real call, no narration over it):**
  - AGENT: "Hello, and thank you for calling BERWAQA. I am the studio's
    virtual front desk. I can book you a discovery call with the team, take
    a message, tell you about our services, or connect you with a person.
    How can I help you today?"
  - CALLER (you, natural voice): "Hi, I'd like to book a discovery call
    about building a mobile game."
- **Narration (starts at ~0:12, over the tail of the shot):**
  "That's a real phone call, answered by an AI front desk we built for a
  real studio in Dubai — on Twilio Conversation Relay."

## Shot 2 — The booking, completed (0:18–0:50)

- **On screen:** Stay on the same call. The dashboard transcript grows turn
  by turn; the stats strip is visible.
- **Audio (the real call):**
  - AGENT: "Happy to book that… What is the call about? …" (it already has
    the service; it asks the next missing slot: name, then day/time)
  - CALLER: "My name is Sara. Sunday at 10 AM works."
  - AGENT: "Let me confirm: a 30-minute discovery call about mobile game
    development, for Sara, on Sunday … at 10:00 AM Gulf Time. Shall I book
    it?"
  - CALLER: "Yes, book it."
  - AGENT: "Booked. Your reference is BK-0001…"
- **On screen at the reference line:** the booking card pops into the
  dashboard's Bookings panel with the same reference. Circle it with the
  cursor, briefly.
- **Narration (after the call audio, ~0:44):**
  "It doesn't just chat. It books — with a read-back confirmation and a
  reference the caller can quote, written straight into the operator
  dashboard."

## Shot 3 — Barge-in and a real question (0:50–1:20)

- **On screen:** Second call (edit cut). Dashboard shows call #2 live.
- **Audio (the real call):**
  - CALLER: "How much does it cost to build a—" then, interrupting the
    agent mid-answer: "—actually, do you sign an NDA?"
  - AGENT (stops, answers the new question): "Yes, the studio signs NDAs
    before any detailed project discussion. Your idea stays yours."
- **Narration:**
  "Conversation Relay handles speech recognition, text-to-speech and
  turn-taking — including interruptions. The agent answers from the
  studio's real facts: services, hours, pricing approach, NDA policy. It
  never invents a price or a date."

## Shot 4 — The handoff, with a summary (1:20–1:55)

- **On screen:** Third call. Dashboard handoffs panel visible.
- **Audio (the real call):**
  - CALLER: "I need to speak to a human about a contract problem."
  - AGENT: "Of course. So the right person calls you back with the full
    picture, what is it about, in a sentence or two?"
  - CALLER: "There's a payment clause in our agreement that we dispute."
  - AGENT: "Thank you. I have passed this to the team with reference
    HO-0001, together with a summary of our conversation…"
- **On screen:** The handoff card appears in "Messages & handoffs" showing
  the written summary: who called, the reason, and what was said earlier in
  the call. Zoom on it for two seconds.
- **Narration:**
  "And when a caller needs a person, there is no dead end and no blind
  transfer. The team gets a written brief — who called, why, and everything
  already said — and the call leg ends with Twilio handoff data."

## Shot 5 — Under the hood (1:55–2:22)

- **On screen:** The GitHub repo: README architecture diagram, then a quick
  scroll through `src/relay.js` and `src/brain/`, then a terminal running
  `npm test` with all 16 checks passing.
- **Narration:**
  "Under the hood it's a WebSocket relay speaking the Conversation Relay
  protocol, a tool-calling LLM brain — bring your own model — and a
  deterministic fallback brain that needs no API keys at all, so the whole
  thing runs, and is tested, offline. Sixteen end-to-end checks, all
  passing, no phone required."

## Shot 6 — Close (2:22–2:40)

- **On screen:** The dashboard full-frame, all three calls and their
  outcomes visible. The Twilio number appears as a lower-third caption:
  "Judges: call it now — [NUMBER]".
- **Narration:**
  "Small businesses lose work to missed calls every day. This is a front
  desk that costs a phone number, does verifiable work, and shows its
  work. BERWAQA Voice Front Desk — and judges, the number on screen is
  live. Call it."

---

## Upload checklist

- [ ] Runtime under 3:00 (target 2:40). Live call audible by 0:05.
- [ ] No logos/brands on screen except BERWAQA and Twilio (the sponsor).
- [ ] No music track (avoid copyright issues entirely).
- [ ] YouTube visibility: **Public**. Title:
  `BERWAQA Voice Front Desk — an AI receptionist that books the meeting (Twilio Conversation Relay)`
- [ ] YouTube description (paste):

```
An AI voice front desk for BERWAQA, a game development and AI studio in
Dubai, built on Twilio Conversation Relay for the Twilio Voice AI
Hackathon (Track 1: The Voice AI Agent).

It answers the studio's real phone line, books discovery calls with
read-back confirmation and references, takes messages, answers from real
studio facts, and hands off to a human with a written summary — all live
on an operator dashboard.

Code (MIT): [REPO URL]
Call it yourself: [TWILIO NUMBER]
```

- [ ] Subtitles uploaded (narration + call dialogue from this script).
- [ ] Paste the final YouTube URL into `SUBMISSION_PACKAGE.md` and the
  Devpost form.
