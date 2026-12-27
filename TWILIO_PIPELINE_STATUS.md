# Deployment evidence

The public dashboard, voice webhook preview, authorized WebSocket handshakes and private object storage round trip were tested on 27 December 2026. Unsigned connections to the relay and media endpoints were denied. The tests placed no calls and sent no SMS.

The deployed service has a separate line eligibility check. Use the operator preflight for the current state. Recording requires an eligible dedicated number, a signed inbound call, both audio tracks and a delivered SMS. The release does not include a carrier receipt or an unverified telephone number.

[Public service](https://aura-voice-front-desk.vercel.app/) | [Source](https://github.com/wenizmohamed/aura-voice-front-desk)
