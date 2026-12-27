'use strict';

const config = require('./config');
const business = require('./business');

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Resolve the public base URL Twilio should use, per request.
// PUBLIC_BASE_URL wins; otherwise trust the proxy headers (ngrok, Railway,
// Render, Fly all set x-forwarded-proto / x-forwarded-host).
function publicBase(req) {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}

function wsUrl(base) {
  return base.replace(/^http/, 'ws') + '/relay';
}

// Inbound call webhook response: hand the call to Conversation Relay.
// Twilio handles speech recognition, text-to-speech and turn-taking;
// our /relay WebSocket only exchanges text.
function voiceTwiml(req) {
  const base = publicBase(req);
  const relay = wsUrl(base);
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Response>\n' +
    `  <Connect action="${base}/voice/handoff" method="POST">\n` +
    `    <ConversationRelay url="${relay}" welcomeGreeting="${escapeXml(business.greeting)}" ` +
    'language="en-US" interruptible="true" dtmfDetection="true" />\n' +
    '  </Connect>\n' +
    '</Response>'
  );
}

// Returned when a call ends with handoff data (the relay sent an "end"
// message carrying handoffData). If a human number is configured we dial it
// with the summary available to the operator; otherwise we record and close
// politely. The handoff itself is already in the store/dashboard either way.
function handoffTwiml(req) {
  const number = config.humanHandoffNumber;
  if (number) {
    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<Response>\n' +
      '  <Say>Connecting you to a member of the team now. One moment.</Say>\n' +
      `  <Dial>${escapeXml(number)}</Dial>\n` +
      '</Response>'
    );
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Response>\n' +
    '  <Say>Thank you. Your request and a summary of this call are with the team, and they will call you back shortly. Goodbye.</Say>\n' +
    '</Response>'
  );
}

module.exports = { voiceTwiml, handoffTwiml, publicBase };
