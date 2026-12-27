'use strict';

const business = require('../business');

// Deterministic demo brain.
//
// A complete receptionist state machine with zero external dependencies:
// intent routing, slot filling (service / name / day / time), read-back
// confirmation, and structured actions (booking, message, handoff, status
// request) written to the store. It exists so the whole voice flow can be
// run and verified locally with NO API keys, and as the safety fallback if
// the LLM is unreachable mid-call in production.

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

function lower(text) {
  return String(text || '').toLowerCase().trim();
}

function titleCase(text) {
  return String(text || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// "Today" as a plain calendar date in the business timezone.
function businessToday() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: business.timezone, year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(new Date());
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

function makeDate(y, m, d) {
  return { y, m, d };
}

function addDays(date, n) {
  const dt = new Date(Date.UTC(date.y, date.m - 1, date.d + n));
  return makeDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function weekdayOf(date) {
  return new Date(Date.UTC(date.y, date.m - 1, date.d)).getUTCDay();
}

function dateLabel(date) {
  const dt = new Date(Date.UTC(date.y, date.m - 1, date.d));
  return dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

function extractName(text, rawText) {
  const patterns = [
    /my name is ([a-z][a-z' -]{1,40})/i,
    /this is ([a-z][a-z' -]{1,40})/i,
    /\bi am ([a-z][a-z' -]{1,40})/i,
    /\bi'm ([a-z][a-z' -]{1,40})/i,
    /\bit is ([a-z][a-z' -]{1,40})/i,
  ];
  for (const re of patterns) {
    const m = String(rawText || '').match(re);
    if (m) {
      const name = m[1].split(/\b(and|from|calling|we|i)\b/i)[0].trim();
      if (name.length >= 2) return titleCase(name);
    }
  }
  return null;
}

function extractService(text) {
  let best = null;
  for (const svc of business.services) {
    for (const kw of svc.keywords) {
      if (text.includes(kw) && (!best || kw.length > best.kwLen)) best = { svc, kwLen: kw.length };
    }
  }
  if (best) return best.svc;
  if (/\bgame\b/.test(text)) return business.services[0];
  return null;
}

function extractDay(text) {
  const today = businessToday();
  if (/\bday after tomorrow\b/.test(text)) return addDays(today, 2);
  if (/\btomorrow\b/.test(text)) return addDays(today, 1);
  if (/\btoday\b/.test(text)) return today;
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${WEEKDAYS[i]}\\b`).test(text)) {
      let delta = (i - weekdayOf(today) + 7) % 7;
      if (/\bnext\b/.test(text) && delta < 3) delta += 7; // "next Tuesday" said on Monday means the far one
      if (delta === 0) delta = 0; // today, time check happens later
      return addDays(today, delta);
    }
  }
  const monthName = MONTHS.findIndex((m) => new RegExp(`\\b${m}\\b`).test(text));
  const dayNumMatch = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (monthName >= 0 && dayNumMatch) {
    let y = today.y;
    const candidate = makeDate(y, monthName + 1, Number(dayNumMatch[1]));
    if (Date.UTC(candidate.y, candidate.m - 1, candidate.d) < Date.UTC(today.y, today.m - 1, today.d)) y += 1;
    return makeDate(y, monthName + 1, Number(dayNumMatch[1]));
  }
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return makeDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  return null;
}

function extractTime(text) {
  text = String(text).toLowerCase()
    .replace(/\bten\b/g, '10').replace(/\beleven\b/g, '11')
    .replace(/\b([ap])\.?\s*m\.?/g, '$1m').replace(/\bo['’]?clock\b/g, '');
  // A partial prompt is ignored by the relay. Parse the final spoken hour.
  const bare = text.match(/(?:\bat\b|\bmake it\b|\bchange (?:that|it) to\b|\binstead\b|^)\s*(10|11)(?=\s*(?:instead|please|on|[.?!,]|$))/);
  if (bare && !/\b(?:am|pm)\b/.test(text)) return { h: Number(bare[1]), min: 0 };

  let m = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (m) {
    let h = Number(m[1]) % 12;
    if (m[3] === 'pm') h += 12;
    return { h, min: Number(m[2] || 0) };
  }
  m = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m) return { h: Number(m[1]), min: Number(m[2]) };
  if (/\bnoon\b/.test(text)) return { h: 12, min: 0 };
  if (/\bmorning\b/.test(text)) return { h: 10, min: 0 };
  if (/\bafternoon\b/.test(text)) return { h: 14, min: 0 };
  if (/\bevening\b/.test(text)) return { h: 16, min: 0 };
  return null;
}

function timeLabel(t) {
  const suffix = t.h >= 12 ? 'PM' : 'AM';
  const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
  return `${h12}:${String(t.min).padStart(2, '0')} ${suffix}`;
}

function slotIsBookable(date, time) {
  if (!business.booking.workdays.includes(weekdayOf(date))) {
    return { ok: false, reason: 'weekend' };
  }
  const start = time.h * 60 + time.min;
  if (start < business.booking.startHour * 60 || start > business.booking.endHour * 60) {
    return { ok: false, reason: 'hours' };
  }
  return { ok: true };
}

function isYes(text) {
  return /\b(yes|yeah|yep|sure|correct|right|confirm|book it|go ahead|sounds good|perfect|ok|okay)\b/.test(text);
}
function isNo(text) {
  return /\b(no|nope|wrong|change|cancel|not right|different)\b/.test(text);
}

const HANDOFF_WORDS = ['human', 'real person', 'a person', 'someone real', 'representative', 'speak to someone', 'talk to someone', 'call me back', 'an agent', 'actual person'];
const BOOKING_WORDS = ['book', 'schedule', 'appointment', 'meeting', 'discovery call', 'consultation', 'new project', 'project idea', 'i want to build', 'we want to build', 'we need', 'i need a game', 'build a game', 'build an app', 'develop'];

class DemoBrain {
  constructor(store) {
    this.store = store;
    this.name = 'demo';
  }

  newState() {
    return {
      stage: 'intent', // intent | booking | booking_confirm | message_name | message_body | message_confirm | handoff_reason | status_project
      slots: {},
      silences: 0,
      lastReply: '',
    };
  }

  async reply(session, userText) {
    const state = session.brainState;
    const raw = String(userText || '');
    const text = lower(raw);
    let out;

    if (!text) {
      state.silences += 1;
      if (state.silences >= 3) {
        out = { text: 'I still cannot hear you, so I will let you go. Please call back any time, or leave a message after calling again. Goodbye for now.', endCall: true };
      } else if (state.silences === 2) {
        out = { text: 'Sorry, I still did not catch that. You can ask me to book a discovery call, take a message, explain our services, or connect you with the team.' };
      } else {
        out = { text: 'Sorry, I did not catch that. Could you say that once more?' };
      }
      state.lastReply = out.text;
      return out;
    }
    state.silences = 0;

    // Global escapes, honoured at any stage.
    if (/\b(repeat|say that again|what did you say)\b/.test(text)) {
      out = { text: state.lastReply || business.greeting };
      return out;
    }
    if (HANDOFF_WORDS.some((w) => text.includes(w)) && state.stage !== 'handoff_reason') {
      state.stage = 'handoff_reason';
      out = { text: 'Of course. What is it about, in a sentence or two?' };
      state.lastReply = out.text;
      return out;
    }
    if (/^(bye|goodbye|that'?s all|thanks,? bye|thank you,? bye)\b/.test(text) && state.stage === 'intent') {
      out = { text: 'Thank you for calling AURA Voice Front Desk. We look forward to speaking again. Goodbye.', endCall: true };
      state.lastReply = out.text;
      return out;
    }
    if (/\bcancel\b/.test(text) && state.stage !== 'intent') {
      state.stage = 'intent';
      state.slots = {};
      out = { text: 'No problem, I have cancelled that. What else can I do for you?' };
      state.lastReply = out.text;
      return out;
    }

    switch (state.stage) {
      case 'booking': out = this._bookingStep(session, text, raw); break;
      case 'booking_confirm': out = this._bookingConfirm(session, text, raw); break;
      case 'message_name': out = this._messageName(session, text, raw); break;
      case 'message_body': out = this._messageBody(session, text, raw); break;
      case 'message_confirm': out = this._messageConfirm(session, text, raw); break;
      case 'handoff_reason': out = this._handoffReason(session, text, raw); break;
      case 'status_project': out = this._statusProject(session, text, raw); break;
      default: out = this._intent(session, text, raw);
    }
    state.lastReply = out.text;
    return out;
  }

  _intent(session, text, raw) {
    const state = session.brainState;
    const name = extractName(text, raw);
    if (name) state.slots.callerName = name;

    if (/\b(status|update on|progress)\b/.test(text) && /\bproject\b/.test(text)) {
      state.stage = 'status_project';
      return { text: 'I can pass that to the production team. Which project or company name is it under?' };
    }
    if (/\b(leave|take) a message\b|\bmessage for\b/.test(text)) {
      if (state.slots.callerName) {
        state.stage = 'message_body';
        return { text: `Thanks, ${state.slots.callerName.split(' ')[0]}. What should the message say?` };
      }
      state.stage = 'message_name';
      return { text: 'Of course, I will take a message. May I have your name first?' };
    }
    const svc = extractService(text);
    if (svc || BOOKING_WORDS.some((w) => text.includes(w))) {
      if (svc) state.slots.service = svc;
      const day = extractDay(text);
      const time = extractTime(text);
      if (day) state.slots.day = day;
      if (time) state.slots.time = time;
      state.stage = 'booking';
      return this._bookingStep(session, '', '');
    }
    for (const faq of business.faqs) {
      if (faq.keywords.some((k) => text.includes(k))) {
        return { text: `${faq.answer} Would you like me to book a short discovery call so the team can go through your project properly?` };
      }
    }
    if (/\b(services|what do you do|what does aura do|offer|help with)\b/.test(text)) {
      const list = business.services.map((s) => s.label).join(', ');
      return { text: `Our team works across ${list}. ${business.tagline} Would you like to book a discovery call about one of these?` };
    }
    if (/^(hi|hello|hey|salaam|good morning|good afternoon)\b/.test(text) && text.length < 30) {
      return { text: 'Hello! I can book a discovery call, take a message, explain our services, or connect you with the team. What would you like to do?' };
    }
    if (/\bthank(s| you)\b/.test(text)) {
      return { text: 'You are very welcome. Is there anything else I can do for you?' };
    }
    return {
      text: 'I can help with three things right away: book a discovery call with the team, take a message, or explain our services. I can also connect you with a person. Which would you like?',
    };
  }

  _bookingStep(session, text, raw) {
    const state = session.brainState;
    const s = state.slots;
    if (text) {
      if (!s.callerName) { const n = extractName(text, raw); if (n) s.callerName = n; }
      if (!s.service) { const svc = extractService(text); if (svc) s.service = svc; }
      if (!s.day) { const d = extractDay(text); if (d) s.day = d; }
      if (!s.time) { const t = extractTime(text); if (t) s.time = t; }
      // A bare short answer while we are waiting for a name is the name.
      if (!s.callerName && state.pendingField === 'name' && raw.trim().split(/\s+/).length <= 3 && raw.trim().length >= 2) {
        s.callerName = titleCase(raw);
      }
      if (!s.service && state.pendingField === 'service' && text.length > 2) {
        s.service = { id: 'general', label: raw.trim(), blurb: '' };
      }
    }

    if (!s.service) {
      state.pendingField = 'service';
      const list = business.services.slice(0, 4).map((x) => x.label).join(', ');
      return { text: `Happy to book that. What is the call about? For example: ${list}.` };
    }
    if (!s.callerName) {
      state.pendingField = 'name';
      return { text: `Great, a discovery call about ${s.service.label}. May I have your name, please?` };
    }
    if (!s.day || !s.time) {
      state.pendingField = 'when';
      const missing = !s.day && !s.time ? 'which day and time suits you' : !s.day ? 'which day suits you' : 'what time suits you';
      return { text: `Thanks, ${s.callerName.split(' ')[0]}. And ${missing}? The studio takes calls Sunday to Thursday, between 9 AM and 5 PM Gulf Time.` };
    }

    const check = slotIsBookable(s.day, s.time);
    if (!check.ok) {
      const why = check.reason === 'weekend'
        ? `${dateLabel(s.day)} is outside the studio's Sunday to Thursday week`
        : `${timeLabel(s.time)} is outside the 9 AM to 5 PM booking window`;
      s.time = null;
      if (check.reason === 'weekend') s.day = null;
      state.pendingField = 'when';
      return { text: `Sorry, ${why}. Could you pick another ${check.reason === 'weekend' ? 'day and time' : 'time'}?` };
    }

    state.stage = 'booking_confirm';
    state.pendingField = null;
    return {
      text: `Let me confirm. ${s.callerName}, a 30-minute call about ${s.service.label} on ${dateLabel(s.day)} at ${timeLabel(s.time)} Gulf Time. Shall I book it?`,
    };
  }

  _bookingConfirm(session, text, raw) {
    const state = session.brainState;
    const s = state.slots;
    // Allow corrections at the confirmation step.
    const newTime = extractTime(text);
    const newDay = extractDay(text);
    if (newDay || (newTime && (!isYes(text) || newTime.h !== s.time.h || newTime.min !== s.time.min))) {
      if (newDay) s.day = newDay;
      if (newTime) s.time = newTime;
      state.stage = 'booking';
      const next = this._bookingStep(session, '', '');
      if (newTime && !newDay && state.stage === 'booking_confirm') {
        return { text: timeLabel(s.time) + ' Gulf Time. Shall I book it?' };
      }
      return next;
    }
    if (isYes(text) && !/\b(?:do not book|don't book|cancel|never mind|no,? don't)\b/.test(text)) {
      const summary = `Discovery call about ${s.service.label} with ${s.callerName} on ${dateLabel(s.day)} at ${timeLabel(s.time)} (Asia/Dubai)`;
      const action = this.store.addAction(session.callSid, 'booking', summary, {
        callerName: s.callerName,
        service: s.service.label,
        date: `${s.day.y}-${String(s.day.m).padStart(2, '0')}-${String(s.day.d).padStart(2, '0')}`,
        time: `${String(s.time.h).padStart(2, '0')}:${String(s.time.min).padStart(2, '0')}`,
        timezone: business.timezone,
        callerPhone: session.from,
      });
      // Prepare a local preview only on an explicit, unambiguous opt-in.
      // The booking and carrier delivery are separate events.
      const optedIn = /\b(text me|send me (?:a |an |the )?(?:text|sms))\b/i.test(text)
        && !/\b(no|not|never|don't|dont|without|stop|cancel)\b/i.test(text);
      if (optedIn && action && !session.carrierCapture) {
        const body = 'AURA Voice Front Desk | ' + action.ref + ' | ' + action.data.date +
          ' at ' + action.data.time + ' GST. Discovery call, 30 minutes.';
        this.store.addAction(session.callSid, 'sms_preview', body, {
          bookingRef: action.ref, consent: 'explicit', delivery: 'not sent'
        });
      }
      state.stage = 'intent';
      state.slots = { callerName: s.callerName };
      return {
        smsOptIn: optedIn,
        bookingRef: action.ref,
        text: 'Booked for ' + timeLabel(s.time) + ' Gulf Time. Your reference is ' + action.ref + '.'
          + (optedIn && !session.carrierCapture ? ' The text is prepared but has not been sent.' : ''),
      };
    }
    if (isNo(text)) {
      state.stage = 'intent';
      state.slots = {};
      return { text: 'No problem, I have not booked anything. What else can I do for you?' };
    }
    return { text: 'Shall I go ahead and book it? Just say yes, or tell me what to change.' };
  }

  _messageName(session, text, raw) {
    const state = session.brainState;
    const n = extractName(text, raw) || titleCase(raw);
    state.slots.callerName = n;
    state.stage = 'message_body';
    return { text: `Thanks, ${n.split(' ')[0]}. What should the message say?` };
  }

  _messageBody(session, text, raw) {
    const state = session.brainState;
    state.slots.messageBody = raw.trim();
    state.stage = 'message_confirm';
    return { text: `Here is the message: "${raw.trim()}" — from ${state.slots.callerName}. Shall I pass it to the team?` };
  }

  _messageConfirm(session, text) {
    const state = session.brainState;
    if (isYes(text)) {
      const action = this.store.addAction(session.callSid, 'message',
        `Message from ${state.slots.callerName}: ${state.slots.messageBody}`,
        { callerName: state.slots.callerName, body: state.slots.messageBody, callerPhone: session.from });
      state.stage = 'intent';
      const keep = state.slots.callerName;
      state.slots = { callerName: keep };
      return { text: `Done, message saved with reference ${action.ref}. The team will see it on the front-desk dashboard right away. Anything else?` };
    }
    if (isNo(text)) {
      state.stage = 'message_body';
      return { text: 'Of course. Tell me the message again and I will replace it.' };
    }
    return { text: 'Shall I pass that message to the team? Say yes, or tell me the message again.' };
  }

  _handoffReason(session, text, raw) {
    const state = session.brainState;
    const reason = raw.trim();
    const name = extractName(text, raw);
    if (name) state.slots.callerName = name;
    const caller = state.slots.callerName || 'the caller';
    const summary =
      `Handoff requested by ${caller} (${session.from}). Reason given: "${reason}". ` +
      `Call so far: ${session.turns.filter((t) => t.role === 'caller').map((t) => t.text).join(' | ') || 'no prior requests'}.`;
    const action = this.store.addAction(session.callSid, 'handoff', summary, {
      callerName: state.slots.callerName || null,
      reason,
      callbackNumber: session.from,
    });
    state.stage = 'intent';
    return {
      text: 'I have recorded your request and a summary for the team. Your reference is ' + action.ref + '.',
      handoff: { ref: action.ref, reason, summary, callbackNumber: session.from },
    };
  }

  _statusProject(session, text, raw) {
    const state = session.brainState;
    const project = raw.trim();
    const action = this.store.addAction(session.callSid, 'status_request',
      `Status update requested for project "${project}" by caller ${session.from}`,
      { project, callerPhone: session.from });
    state.stage = 'intent';
    return {
      text: `Done. I have sent the production team a status request for "${project}", reference ${action.ref}. They reply within studio hours, Sunday to Thursday, 9 to 6. Anything else?`,
    };
  }
}

module.exports = DemoBrain;
