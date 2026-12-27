'use strict';

const config = require('./config');

// Judge-triggered outbound call.
//
// The rules accept either a dial-in number OR a hosted trigger that places
// an outbound call to the judge. This implements the trigger against the
// Twilio REST API. It activates only when TWILIO_ACCOUNT_SID,
// TWILIO_AUTH_TOKEN and TWILIO_PHONE_NUMBER are set; before that it returns
// a precise list of what is missing instead of failing silently.

function missingConfig() {
  const missing = [];
  if (!config.twilio.accountSid) missing.push('TWILIO_ACCOUNT_SID');
  if (!config.twilio.authToken) missing.push('TWILIO_AUTH_TOKEN');
  if (!config.twilio.phoneNumber) missing.push('TWILIO_PHONE_NUMBER');
  if (!config.publicBaseUrl) missing.push('PUBLIC_BASE_URL (or a request through the public tunnel/host)');
  return missing;
}

async function triggerCall(to, publicBase) {
  const missing = missingConfig().filter((m) => !m.startsWith('PUBLIC_BASE_URL') || !publicBase);
  if (missing.length) {
    return { ok: false, status: 400, body: { ok: false, error: 'twilio_not_configured', missing } };
  }
  const base = config.publicBaseUrl || publicBase;
  const form = new URLSearchParams({
    To: to,
    From: config.twilio.phoneNumber,
    Url: `${base}/voice`,
    Method: 'POST',
    StatusCallback: `${base}/voice/status`,
    StatusCallbackMethod: 'POST',
  });
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${config.twilio.accountSid}/Calls.json`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization:
          'Basic ' + Buffer.from(`${config.twilio.accountSid}:${config.twilio.authToken}`).toString('base64'),
      },
      body: form.toString(),
    }
  );
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, status: 502, body: { ok: false, error: 'twilio_api_error', twilio: payload } };
  }
  return { ok: true, status: 201, body: { ok: true, callSid: payload.sid, to, from: config.twilio.phoneNumber } };
}

module.exports = { triggerCall, missingConfig };
