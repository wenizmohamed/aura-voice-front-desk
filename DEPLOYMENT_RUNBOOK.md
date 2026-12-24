# Deployment Runbook — BERWAQA Voice Front Desk

Mechanical steps from "code on disk" to "a judge can dial the number".
Follow in order. Estimated total hands-on time: **under 90 minutes**, plus
waiting on Twilio's promo-code processing.

**Two facts that drive the schedule (from the official rules):**

1. Conversation Relay is **not available on Twilio trial accounts**. A trial
   gives 75 voice minutes and expires after 30 days, but the account must be
   **upgraded** for Conversation Relay. The hackathon's **$25 promo code**
   covers the upgrade path.
2. Promo codes: request via the form linked in the rules ("Twilio Promo
   Codes" section of twilio.devpost.com/rules) by **January 22, 2027,
   12:00 PM PT**. Processing takes up to **3 business days**, and Twilio
   does **not** fulfill requests **December 23 – January 4**. Codes expire
   January 25, 2027, 5:00 PM PT. **Request the code the same day the
   account is created.**

---

## Step 1 — Twilio account (the one step only Mohamed can do) · ~10 min

1. Go to <https://www.twilio.com/try-twilio> and sign up (email +
   verification). No credit card is required for the trial.
2. Verify a personal phone number when asked (needed for trial testing).
3. From the Console dashboard, note the **Account SID** and **Auth Token**
   (Console → Account → API keys & tokens). These go into `.env` later —
   never into git.

## Step 2 — Promo code + upgrade · ~5 min + waiting

1. Immediately after registering for the hackathon (done — Devpost account
   `wenizmohamed`), submit the **credit request form** linked from the
   rules page. One code per entrant, first-come first-served.
2. When the code arrives by email (allow 3 business days; nothing is
   fulfilled Dec 23 – Jan 4), upgrade: Console → Billing → upgrade the
   account, then apply the code via **Billing → Add Funds → Promo Code**
   (upgraded accounts) as the rules describe.
3. Confirm in the Console that the account no longer shows "Trial".

## Step 3 — Provision the phone number · ~10 min

1. Console → **Phone Numbers → Manage → Buy a number**.
2. Pick a **Voice-capable** number. Recommendation: a **US number**
   (~$1.15/month): instant provisioning, no regulatory paperwork, and the
   judging panel is largely US-based. (UAE numbers require regulatory
   documents and are slower; not needed for this submission.)
3. Buy it. This is the number that goes on the Devpost form and in the
   video's closing caption.

## Step 4 — Host the server (free path first)

The app is a plain Node server: `npm install && npm start`, listening on
`$PORT`. Twilio needs a public **HTTPS** URL for `/voice` and a public
**WSS** URL for `/relay` (the app derives the WSS URL itself).

**Option A — ngrok on Mohamed's PC (free, fastest, best for recording the
demo video)**

```bash
npm install
npm start                       # terminal 1, port 3000
ngrok http 3000                 # terminal 2 → https://<random>.ngrok-free.app
```

Set `PUBLIC_BASE_URL=https://<random>.ngrok-free.app` in `.env` and restart
the app. Downsides: the free ngrok URL changes on every restart (then
update the Twilio webhook in Step 5 too), and the PC must stay on. Use this
for development and for recording day.

**Option B — Railway (recommended for the judging window, Feb 4–16)**

1. Push this repo to GitHub (Step 7) and import it in Railway
   (railway.app → New Project → Deploy from GitHub).
2. Set environment variables (Step 6) in the service settings; set
   `PUBLIC_BASE_URL` to the Railway domain (`https://<name>.up.railway.app`).
3. Railway's start command: `npm start`. Health check path: `/health`.
   Cost: free trial credit / ~$5 hobby tier covers the judging window.

**Option C — Render / Fly.io / any VPS**: same shape — build `npm install`,
start `npm start`, set the env vars, point `PUBLIC_BASE_URL` at the public
domain. (Render's free tier sleeps when idle, which can eat the first
call's webhook timeout; prefer A or B for judging.)

**Verify the host before touching Twilio:**

```bash
curl https://<HOST>/health
# → {"ok":true,"service":"berwaqa-voice-front-desk",...}

curl -X POST https://<HOST>/voice
# → TwiML whose <ConversationRelay url="wss://<HOST>/relay" .../> uses the
#   PUBLIC host, not localhost. If it says ws://127.0.0.1, PUBLIC_BASE_URL
#   or the proxy headers are wrong — fix before continuing.
```

## Step 5 — Wire the number to the app · ~5 min

Twilio Console → **Phone Numbers → Manage → Active numbers → (the number)**:

- **Voice Configuration → A call comes in:** Webhook, `POST`,
  `https://<HOST>/voice`
- **Status callback URL:** `https://<HOST>/voice/status` (POST)
- Save. Nothing else to configure: the relay WebSocket URL travels inside
  the TwiML the webhook returns.

## Step 6 — Configure the brain · ~5 min

In the host's environment (or `.env` locally):

```bash
BRAIN_MODE=auto
LLM_API_KEY=<key for any OpenAI-compatible lane>
LLM_BASE_URL=https://api.openai.com/v1     # or another lane's base URL
LLM_MODEL=gpt-4o-mini
TWILIO_ACCOUNT_SID=<from Step 1>
TWILIO_AUTH_TOKEN=<from Step 1>
TWILIO_PHONE_NUMBER=<the Step 3 number, E.164>
HUMAN_HANDOFF_NUMBER=<optional: a real phone for live handoffs>
PUBLIC_BASE_URL=https://<HOST>
```

With no `LLM_API_KEY` the agent runs on the deterministic demo brain —
fully functional, zero cost. With a key, the LLM brain leads and the demo
brain covers any failed turn.

## Step 7 — Push the public repo · ~10 min

The rules require a **public** repo with an **open-source license visible at
the top of the repo page**. `LICENSE` (MIT) is already in the repo root.

```bash
cd twilio-voice-ai
git init && git add . && git commit -m "BERWAQA Voice Front Desk — Twilio Voice AI Hackathon"
git remote add origin https://github.com/wenizmohamed/berwaqa-voice-front-desk.git
git push -u origin main
```

Confirm on the GitHub page: the About sidebar shows "MIT License", and the
README renders the architecture section. `.env` is gitignored — verify it
is not in the commit (`git ls-files | grep env` should list only
`.env.example`).

## Step 8 — Live smoke test · ~15 min

From a real mobile phone, dial the Twilio number and run the three calls
from `VIDEO_SCRIPT.md`:

1. **Booking:** "I want to book a discovery call about a mobile game" →
   name → "Sunday at 10 AM" → confirm "yes". Expect a `BK-` reference and
   the booking card on the dashboard.
2. **Facts + barge-in:** ask about pricing, interrupt mid-answer with the
   NDA question. Expect the agent to stop and answer the new question.
3. **Handoff:** "I need to speak to a human about a contract problem" →
   give the reason. Expect an `HO-` reference and the handoff card with a
   written summary on the dashboard.

Then test the judge trigger:

```bash
curl -X POST https://<HOST>/api/trigger-call \
  -H 'Content-Type: application/json' \
  -d '{"to":"+<your mobile, E.164>"}'
# → {"ok":true,"callSid":"CA..."} and your phone rings within seconds.
```

If anything fails, Twilio Console → **Monitor → Logs → Debugger** shows the
exact webhook/Relay error; the table below maps the common ones.

## Step 9 — Keep it alive for judging

- Judging runs **February 4–16, 2027**. The number and host must stay up
  for that whole window — this is why Option B beats ngrok for judging.
- Keep the Twilio balance above zero (the $25 promo covers many test calls;
  Conversation Relay pricing is per-minute — check the Console usage page
  weekly during judging).
- The dashboard stays public (no login) for judging, exactly as the
  submission's testing instructions promise.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Twilio Debugger: 12100 TwiML parse error | `/voice` not returning XML (host down or wrong URL) | `curl -X POST https://<HOST>/voice` must return the ConversationRelay TwiML |
| Call connects, silence, Debugger shows Relay websocket error | `PUBLIC_BASE_URL` wrong, or ngrok restarted and the URL changed | Re-check the `wss://` URL inside the TwiML; update Console webhook if the host changed |
| "Conversation Relay is not available on this account" | Account still on trial | Complete Step 2 (upgrade + promo code) |
| Agent answers but never books | You are on the demo brain and the day/time is outside Sun–Thu 9–5 GST — it will say so | Pick a slot inside studio hours, or set an LLM key for freer language |
| Trigger call returns `twilio_not_configured` | Missing env vars | The response lists exactly which ones; set them and restart |
| First call after idle times out on Render free tier | Service was asleep | Use Option A/B for judging |
