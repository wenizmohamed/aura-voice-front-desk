# AURA Voice Front Desk

## Track 1 | Voice AI Agent

A small team can miss an enquiry while it is working. AURA Voice Front Desk handles an incoming discovery call and keeps a change of time within the same conversation. A caller can interrupt the readback, correct a 10 AM request to 11 AM and confirm one booking. The operator sees the appointment and the message receipt as separate events.

## How to evaluate

The [service monitor](https://aura-voice-front-desk.vercel.app/) exposes transport status without personal information. The [source repository](https://github.com/wenizmohamed/aura-voice-front-desk) includes the HTTPS voice webhook, ConversationRelay protocol handler, booking logic, receipt checks and operator capture code.

The portable judge flow is to dial the dedicated line, ask for a discovery call, interrupt the time readback and confirm the correction. No outbound phone call is triggered by opening the dashboard. A public dial-in number can only be supplied after the carrier route is active. Capture and SMS are restricted to the operator-approved session.

[Call walkthrough](VIDEO_SCRIPT.md) | [Release checks](SUBMISSION_PLAN.md)
