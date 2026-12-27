# AURA Voice Front Desk

An inbound business receptionist for the Twilio Voice AI Hackathon, Track 1. The desk reads an appointment back, handles a caller speaking over it, and records one booking at the corrected time after confirmation.

[Service dashboard](https://aura-voice-front-desk.vercel.app/) | [Service health](https://aura-voice-front-desk.vercel.app/health) | [TwiML](https://aura-voice-front-desk.vercel.app/voice)

## Follow one call

1. An assigned Twilio number sends its signed webhook to POST /voice. The response connects ConversationRelay to the secure /relay WebSocket.
2. ConversationRelay handles speech recognition, interruption and synthesized replies. The Node.js application processes completed utterances, keeps the conversation state and reads the proposed appointment back.
3. The caller can interrupt a 10 AM proposal and say “Make it 11 AM instead.” The first proposal never creates a booking. An affirmative answer to the corrected time creates the reference.
4. The approved capture path can send one confirmation to the calling mobile after an explicit request for a text. The sent message and delivery receipt remain separate facts.
5. For an operator-approved capture, a second, one-way /media stream receives inbound and outbound audio. Private encrypted records join the call, transcript and message across independent server instances. Ordinary calls do not enter the capture session.

The public dashboard shows transport health. The operator view is private. The production gateway rejects outbound call triggers and unsigned webhooks. See [deployment and setup](DEPLOYMENT_RUNBOOK.md) and [the recording guide](VIDEO_SCRIPT.md).

## Software

- Node.js 20 or newer, Express, ws and the official Twilio SDK
- Twilio Voice, ConversationRelay, Media Streams and Programmable Messaging
- Vercel Functions with WebSocket support and private Vercel Blob storage
- Windows operator tools using Python, Playwright, FFmpeg and FFprobe

The hosted correction workflow uses the deterministic booking handler. The repository also retains a configurable LLM adapter and a local no-key test server. The audio recording and release checks do not require access to an LLM service.

## Run the checks

Install dependencies with npm ci and run npm test. The checks cover the existing receptionist flows, webhook validation, both audio directions, single-use consent and receipt matching. The hosted integration test runs independent HTTP and WebSocket server instances against an in-memory private storage double. Its message transport cannot send an SMS.

For a private development session, use the secure server in src/live.js with a dedicated operator token. Hosted traffic enters through api/gateway.js and src/hosted.js. The older server in src/server.js is only a fixture for the original test suite. Do not expose it to the public internet.

## Evidence and license

Use the [release checklist](SUBMISSION_PLAN.md) before publishing media. No call recordings, account secrets, mobile numbers, per-user operator settings or private music stems are included in the repository.

Created by Mohamed Sidahmed. [MIT license](LICENSE). The original credit is preserved in the [first published snapshot](https://github.com/wenizmohamed/aura-voice-front-desk/blob/76f8e02a1aec6efab97c1ea917e764aa734b9ab5/LICENSE).
