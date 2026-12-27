# Recording one incoming call

For an eligible dedicated number, Connect_existing_line.cmd provides an attended setup and verifies the POST endpoint on readback. It makes no change until the operator selects a line and explicitly confirms the route.

The Windows launcher is record_live_twilio_call.cmd. It checks the account and webhook before arming the operator view. It cannot place an outbound call. On first use the operator supplies the mobile they will dial from. The caller must be the person who has agreed to record the call.

## The live exchange

1. Dial the desk from the approved mobile and listen for the recording announcement.
2. Say “This is Sam Reed. Book an AI agent demo next Monday at ten AM.”
3. While the desk reads the request back, interrupt with “Sorry, make it eleven AM instead.”
4. After the desk confirms 11 AM, say “Yes, book it. Please text me the confirmation.”
5. Listen for the booking reference and allow time for the confirmation. End the call after about 45 seconds. No further call is required to check a delayed receipt.

The recording system joins the 1920 by 1080 dashboard capture to the two signed Twilio audio tracks. It compares the carrier record and delivered message to the same caller, booking reference, date and final time before the edit. The opening scene uses the actual call audio. Narration over the replay explains the implementation and the judge flow.

The private workstation kit includes the score and eight timed narration WAVs. To use the source on a different computer, supply your own Audio directory with instrumental.wav, lines.json and the narration tracks referenced by that file. The Python tools use Python 3.12, pywin32, requests, Playwright Chromium, numpy, Pillow and OpenCV, plus FFmpeg and FFprobe on PATH. No recording or private operator file belongs in this repository.

Offline diagnostics never count as carrier evidence. Publish only the independently checked final file.
