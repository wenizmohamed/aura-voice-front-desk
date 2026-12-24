# Pipeline Status — BERWAQA Voice Front Desk (Twilio Voice AI Hackathon)

Updated: **December 24, 2026**. Hard deadline: **January 25, 2027, 5:00 PM PT**
(January 26, 2027, 5:00 AM Dubai). Internal target: submit January 24.

## Done

- [x] Project built and verified locally. `npm test` re-run December 24,
      2026 on the exact snapshot prepared for GitHub: **16/16 checks pass**
      (TwiML webhook, dashboard, scripted booking call, human handoff with
      handoffData, message flow, credential guard on the trigger endpoint).
- [x] Twilio trial account created and verified (Google sign-up,
      weni.mohamed@gmail.com). Trial number **+1 737-250-8034**, $15 trial
      balance. No card added, nothing bought.
- [x] **$25 promo-code request SUBMITTED** (December 24). Twilio reviews
      requests after the holiday pause; distribution resumes after
      **January 4, 2027**. Codes expire January 25, 2027, 5:00 PM PT.
- [x] Deployment artifacts prepared, so go-live is a single step once the
      promo code lands:
  - `.env.example` — every variable the app reads, placeholders only
    (verified: no real values anywhere in the repo).
  - `railway.json` — Railway (runbook Option B, the judging-window host):
    Nixpacks build, `npm start`, health check on `/health`, restart on
    failure.
  - `.nvmrc` — Node 20 (package.json engines: >=18).
  - `.gitignore` — `node_modules/`, `.env`, `data/*.jsonl` excluded.
- [x] Local git snapshot committed: 26 files (source, tests, docs, MIT
      `LICENSE`, deploy config). Verified file list contains no `.env`
      and no credentials; `git ls-files | grep env` lists only
      `.env.example`.

## Blocked — one manual step by Mohamed (GitHub repo creation)

- [ ] **Public repo not yet created.** The connected GitHub integration
      can read and write Mohamed's existing repositories but GitHub
      returned `403 Resource not accessible by integration` on repository
      creation, so the integration cannot create
      `wenizmohamed/berwaqa-voice-front-desk` itself, and no other
      credential path may be used.
      **Mohamed, one minute:** github.com → New repository → name
      `berwaqa-voice-front-desk`, **Public**, do NOT add a README,
      .gitignore or license (all are in the snapshot) → Create.
      Then say the word and the prepared snapshot is pushed in a single
      step and verified (MIT License in the About sidebar, README
      rendering, no `.env`).
      Intended URL: https://github.com/wenizmohamed/berwaqa-voice-front-desk

## Waiting on the promo code (review after January 4, 2027)

Conversation Relay is not available on trial accounts, so everything
live waits for the code:

1. Apply the $25 code and upgrade the account (Console → Billing).
2. Provision the US voice number for the submission (the trial number
   +1 737-250-8034 serves testing until then).
3. Deploy to Railway from the repo, set env vars from `.env.example`
   (Twilio credentials + an LLM key), set `PUBLIC_BASE_URL`.
4. Wire the number's voice webhook to `https://<HOST>/voice` and the
   status callback to `https://<HOST>/voice/status`.
5. Run the 3-call live smoke test from `VIDEO_SCRIPT.md`.
6. Record the demo video from `VIDEO_SCRIPT.md` (2:40, cap 3:00), upload
   public to YouTube with the prepared title/description, add subtitles.

## Waiting on Mohamed

- Create the empty public GitHub repo (above) — the only manual step
  left before the promo code arrives.
- The final Devpost submit click (Step 9 of `SUBMISSION_PLAN.md`) is
  reserved to him by his instruction. Everything on the Devpost form is
  pre-drafted in `SUBMISSION_PACKAGE.md`; the phone-number field gets
  the real provisioned number after the upgrade.

## Hard dates

| Date | Item |
| --- | --- |
| Jan 4, 2027 | Promo-code distribution resumes; request review window opens |
| Jan 22, 2027, 12:00 PM PT | Promo request form closes (already submitted — covered) |
| **Jan 25, 2027, 5:00 PM PT** | **Submission deadline; promo codes expire** |
| Jan 24, 2027 | Internal target: full submission in |
| Feb 4–16, 2027 | Judging — host and number must stay live, balance positive |
