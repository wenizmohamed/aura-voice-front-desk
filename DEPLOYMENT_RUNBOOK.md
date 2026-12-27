# Voice service deployment

The production project is aura-voice-front-desk on Vercel. The public origin is https://aura-voice-front-desk.vercel.app. The function runs in iad1. Vercel can assign different servers to a single call, so the signed request, media stream and conversation use a private shared session record.

## Required configuration

Use the official Twilio Console and Vercel project settings. Keep all secrets outside source control.

- A dedicated Twilio number with voice and SMS capabilities on an eligible account, with the necessary sender permissions for the destination.
- The voice URL must be https://aura-voice-front-desk.vercel.app/voice with HTTP POST. A TwiML App must not override the number’s voice URL. The optional call status endpoint is /voice/status.
- Use TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN as sensitive production variables. Twilio request signature validation requires the account auth token. User API keys are not a substitute for signature verification.
- Use a dedicated AURA_OPERATOR_TOKEN of at least 40 random characters and link a private Vercel Blob store in production. Never expose BLOB_READ_WRITE_TOKEN to the browser.
- Use the same operator credential on the Windows capture host. The recorder expects Windows Generic Credentials named AURA/DevpostVoiceFrontDesk/Twilio and AURA/DevpostVoiceFrontDesk/CaptureOperator. Credentials are read only by the recorder. Its dashboard never receives them.

## Verification

GET /health returns deployment status. GET /voice previews call instructions without starting a call. /pulse exposes a WebSocket heartbeat without call content. Unsigned /relay and /media upgrades must return 403. GET /ops/status requires the operator credential and checks the Twilio account and number configuration.

An open socket does not establish carrier connectivity. Verify the line, signature, actual call record and delivery result before publishing. The [Twilio Voice trial restrictions](https://www.twilio.com/docs/usage/trials/try-out-voice) list unavailable verbs. The capture tool stops on an ineligible account.

## Recording boundaries

Only one approved caller may enter a recording window. Keep the number off unrelated business routing. Use a demonstration name, record only your own approved call and request one message from the verified device. An audible disclosure precedes the captured exchange. The operator can review the media after the call. Never include a private caller number or credentials in public screenshots.
