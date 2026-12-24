'use strict';

const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');

const config = require('./config');
const store = require('./store');
const { createBrains } = require('./brain');
const { attachRelay } = require('./relay');
const { voiceTwiml, handoffTwiml, publicBase } = require('./twiml');
const { triggerCall } = require('./outbound');

function createApp() {
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());

  app.get('/health', (req, res) => {
    res.json({ ok: true, service: 'berwaqa-voice-front-desk', time: new Date().toISOString() });
  });

  // Twilio voice webhook (inbound calls). Twilio POSTs here when the number
  // rings; GET is accepted too so the URL can be smoke-tested in a browser.
  app.all('/voice', (req, res) => {
    res.type('text/xml').send(voiceTwiml(req));
  });

  // Conversation Relay <Connect> action target: hit when the relay leg ends
  // with handoff data.
  app.post('/voice/handoff', (req, res) => {
    res.type('text/xml').send(handoffTwiml(req));
  });

  // Twilio status callback (call lifecycle events). Logged, always 200.
  app.post('/voice/status', (req, res) => {
    const { CallSid, CallStatus } = req.body || {};
    if (CallSid && CallStatus) {
      const call = store.getCall(CallSid);
      if (call) store.addTurn(CallSid, 'system', `Twilio status: ${CallStatus}`);
      if (['completed', 'failed', 'busy', 'no-answer', 'canceled'].includes(CallStatus)) {
        store.endCall(CallSid, CallStatus);
      }
    }
    res.sendStatus(200);
  });

  // Dashboard + API.
  app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'dashboard.html'));
  });
  app.get('/api/state', (req, res) => {
    res.json(store.snapshot());
  });
  app.get('/api/calls/:sid', (req, res) => {
    const call = store.getCall(req.params.sid);
    if (!call) return res.status(404).json({ ok: false, error: 'call_not_found' });
    res.json(call);
  });

  // Judge trigger: place an outbound call to the given number.
  app.post('/api/trigger-call', async (req, res) => {
    const to = (req.body && req.body.to) || '';
    if (!/^\+[1-9]\d{6,14}$/.test(to)) {
      return res.status(400).json({ ok: false, error: 'invalid_to', hint: 'Provide "to" in E.164 format, e.g. +971501234567' });
    }
    try {
      const result = await triggerCall(to, publicBase(req));
      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(502).json({ ok: false, error: 'trigger_failed', message: err.message });
    }
  });

  return app;
}

function start(port) {
  const brains = createBrains(store);
  const app = createApp();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/relay' });
  attachRelay(wss, brains);
  const listenPort = port === undefined ? config.port : port;
  return new Promise((resolve) => {
    server.listen(listenPort, () => {
      const actual = server.address().port;
      console.log(`[server] BERWAQA Voice Front Desk listening on http://localhost:${actual}`);
      console.log(`[server] voice webhook: POST /voice | relay websocket: /relay | dashboard: /`);
      resolve({ server, wss, port: actual });
    });
  });
}

if (require.main === module) {
  start();
}

module.exports = { start, createApp };
