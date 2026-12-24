# Submission Plan — BERWAQA Voice Front Desk

Status as of **December 24, 2026**. Deadline: **January 25, 2027, 5:00 PM PT
(January 26, 2027, 5:00 AM Dubai)**. Target: submit by **January 24**,
a day early.

## Done and verified (no further work needed)

- [x] Hackathon rules, tracks, judging criteria and submission requirements
      read from the official Devpost pages (Dec 24, 2026).
- [x] Registration: Mohamed is joined on Devpost as `wenizmohamed` (solo).
- [x] Full project built: Conversation Relay voice service, LLM brain with
      tools, deterministic demo brain (no keys), operator dashboard,
      outbound judge-trigger endpoint, handoff flow with handoffData.
- [x] Locally verified end to end: `npm test` — 16/16 checks pass, covering
      the TwiML webhook, the dashboard, a full scripted booking call, a
      human handoff (including the relay `end` + handoffData), a message,
      and the credential guard on the trigger endpoint. Live boot + curl
      checks of `/voice`, `/health`, `/api/state` also pass.
- [x] Every Devpost field drafted in `SUBMISSION_PACKAGE.md` (name,
      tagline, Track 1 selection with reasoning, full description,
      built-with, testing instructions, architecture write-up).
- [x] Demo video scripted shot by shot with exact narration
      (`VIDEO_SCRIPT.md`, 2:40 target, live call in the first seconds).
- [x] Deployment written as a mechanical runbook (`DEPLOYMENT_RUNBOOK.md`).
- [x] MIT `LICENSE` in the repo root (the rules require the license to be
      visible at the top of the repo page).

## Remaining steps (in order)

| # | Step | Owner | Effort | Hard date |
| --- | --- | --- | --- | --- |
| 1 | Create the free Twilio account at twilio.com/try-twilio and note the Account SID + Auth Token | **Mohamed only** (his email/identity; no card needed) | ~10 min | ASAP — everything below waits on it |
| 2 | Submit the $25 promo-code request form (linked in the official rules) | Mohamed or agent with his registration details | ~5 min | **Form closes Jan 22, 2027, 12:00 PM PT**; no fulfillment Dec 23–Jan 4 and 3 business days to process, so file it the day the account exists |
| 3 | Upgrade the account with the promo code when it arrives; provision a US voice number (~$1.15/mo) | Agent, using his logged-in Console | ~15 min | Before recording |
| 4 | Deploy the server (Railway per runbook Option B; ngrok Option A for recording day), set env vars incl. an LLM key | Agent | ~30–60 min | — |
| 5 | Wire the number's voice webhook + status callback to the deployment; run the 3-call live smoke test from a real phone | Agent (+ Mohamed's phone for the test calls, or the trigger endpoint) | ~30 min | — |
| 6 | Record the demo video from `VIDEO_SCRIPT.md`; upload public to YouTube with the prepared title/description; add subtitles | Mohamed in front of the camera/mic is **not** required — the "caller" voice can be his or any voice; screen + phone work is agent-prepared | ~1–2 h | Before Jan 24 |
| 7 | Push the repo public on GitHub (`wenizmohamed`), verify MIT shows in the About sidebar and `.env` is not committed | Agent | ~10 min | — |
| 8 | Fill the Devpost submission form from `SUBMISSION_PACKAGE.md` (paste-ready), add the number, repo URL, video URL, dashboard URL and gallery screenshots | Agent | ~20 min | — |
| 9 | **Final submit click** on Devpost | **Mohamed's call** (held for him by instruction) | 1 min | **Jan 25, 2027, 5:00 PM PT** |
| 10 | Keep the host + number alive and the Twilio balance positive through judging | Agent monitors | ~0 | Judging: Feb 4–16, 2027 |

Total remaining effort: **~4–6 hours**, of which Mohamed personally must do
only Step 1 (account sign-up, ~10 minutes) and Step 9 (the submit click).

## What cannot be satisfied from here (named precisely)

1. **The Twilio account itself.** Sign-up requires Mohamed's own email
   verification and identity at twilio.com/try-twilio. No credentials exist
   yet and none may be invented. This also gates the promo-code request
   (Step 2), which is tied to the registered entrant.
2. **The submission's phone-number field.** It can only contain the real
   provisioned number from Step 3. The field text in
   `SUBMISSION_PACKAGE.md` is complete except for that value.
3. **A real recorded demo video.** The script, narration, shot list and
   upload copy are finished; the recording needs the live number from
   Step 3 and a real call, by design (the rules reward a genuine live
   call, and faking one would misrepresent the project).
4. **The final submit click** is reserved to Mohamed per his instruction.

## Risk notes

- **Promo-code timing is the critical path.** The form closes Jan 22 and
  Twilio pauses fulfillment Dec 23 – Jan 4; a late account sign-up is the
  only realistic way this submission misses Conversation Relay access.
- **Trial limits if the promo slips:** 75 voice minutes, 30-day expiry, and
  no Conversation Relay at all on trial — the fallback would be upgrading
  with a small paid balance instead of the promo credit.
- **Prize structure (verified from the official rules):** Track 1 pays
  $7,500 / $3,000; six Honorable Mentions of $1,500 are open to all
  projects; one prize maximum per project. There is no $15,000 "Best
  Overall" or tool-category prize in the official rules.
