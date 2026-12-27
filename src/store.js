'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');

// In-memory call store with an append-only JSONL audit log on disk.
// The dashboard reads from here; the brains write actions here.

class Store {
  constructor() {
    this.calls = new Map(); // callSid -> call record
    this.counters = { booking: 0, message: 0, handoff: 0, status: 0 };
    this.logFile = null;
    if (config.persist) {
      try {
        fs.mkdirSync(config.dataDir, { recursive: true });
        this.logFile = path.join(config.dataDir, 'calls.jsonl');
      } catch (err) {
        console.error('[store] persistence disabled:', err.message);
        this.logFile = null;
      }
    }
  }

  _append(event) {
    if (!this.logFile) return;
    try {
      fs.appendFileSync(this.logFile, JSON.stringify(event) + '\n');
    } catch (err) {
      console.error('[store] log write failed:', err.message);
    }
  }

  startCall({ callSid, sessionId, from, to, direction }) {
    const call = {
      callSid,
      sessionId: sessionId || null,
      from: from || 'unknown',
      to: to || 'unknown',
      direction: direction || 'inbound',
      status: 'live',
      startedAt: new Date().toISOString(),
      endedAt: null,
      brain: null,
      turns: [], // {role: 'caller'|'agent'|'system', text, at}
      actions: [], // {type, ref, summary, data, at}
      interruptions: 0,
    };
    this.calls.set(callSid, call);
    this._append({ kind: 'call_started', at: call.startedAt, callSid, from: call.from, to: call.to });
    return call;
  }

  getCall(callSid) {
    return this.calls.get(callSid);
  }

  addTurn(callSid, role, text) {
    const call = this.calls.get(callSid);
    if (!call) return;
    const turn = { role, text, at: new Date().toISOString() };
    call.turns.push(turn);
    this._append({ kind: 'turn', callSid, ...turn });
    return turn;
  }

  addInterruption(callSid) {
    const call = this.calls.get(callSid);
    if (call) call.interruptions += 1;
  }

  addAction(callSid, type, summary, data) {
    const call = this.calls.get(callSid);
    if (!call) return null;
    const counterKey = { booking: 'booking', message: 'message', handoff: 'handoff', status_request: 'status' }[type];
    let ref = null;
    if (counterKey) {
      this.counters[counterKey] += 1;
      const prefix = { booking: 'BK', message: 'MSG', handoff: 'HO', status: 'ST' }[counterKey];
      ref = `${prefix}-${String(this.counters[counterKey]).padStart(4, '0')}`;
    }
    const action = { type, ref, summary, data: data || {}, at: new Date().toISOString() };
    call.actions.push(action);
    this._append({ kind: 'action', callSid, ...action });
    return action;
  }

  endCall(callSid, status) {
    const call = this.calls.get(callSid);
    if (!call) return;
    call.status = status || 'ended';
    call.endedAt = new Date().toISOString();
    this._append({ kind: 'call_ended', at: call.endedAt, callSid, status: call.status });
  }

  snapshot() {
    const calls = [...this.calls.values()].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
    const actions = [];
    for (const call of calls) {
      for (const action of call.actions) actions.push({ callSid: call.callSid, from: call.from, ...action });
    }
    actions.sort((a, b) => (a.at < b.at ? 1 : -1));
    return {
      generatedAt: new Date().toISOString(),
      totals: {
        calls: calls.length,
        live: calls.filter((c) => c.status === 'live').length,
        bookings: actions.filter((a) => a.type === 'booking').length,
        messages: actions.filter((a) => a.type === 'message').length,
        handoffs: actions.filter((a) => a.type === 'handoff').length,
      },
      calls,
      actions,
      bookings: actions.filter((a) => a.type === 'booking'),
      messages: actions.filter((a) => a.type === 'message'),
      handoffs: actions.filter((a) => a.type === 'handoff'),
    };
  }
}

module.exports = new Store();
