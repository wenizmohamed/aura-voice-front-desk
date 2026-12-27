'use strict';
// Privileged recording is scoped to one approved incoming call. A second call
// cannot attach to its media, consume its confirmation or see its transcript.
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { WebSocketServer } = require('ws');
const twilio = require('twilio');
const DemoBrain = require('./brain/demoBrain');
const {attachRelay} = require('./relay');
const store = require('./store');

function mask(input) {
  return String(input || '').replace(/(?:AC|CA|SM|MM|VX|MZ|PN)[0-9a-f]{32}/gi,'[reference]')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi,'[email]')
    .replace(/\+?\d[\d ()-]{7,}\d/g,'[phone]').slice(0,550);
}
function signed(req,account,websocket=false) {
  const sig=req.headers['x-twilio-signature'];
  if (!sig || !account.token || !account.base || !account.sid) return false;
  if (!websocket && (req.body?.AccountSid!==account.sid || !req.is('application/x-www-form-urlencoded'))) return false;
  const expected=account.base+req.url;
  const forms=websocket?[expected,expected+'/',expected.replace(/^https:/,'wss:'),expected.replace(/^https:/,'wss:')+'/']:[expected];
  return forms.some(url=>{
    try { return twilio.validateRequest(account.token,sig,url,websocket?{}:req.body); } catch { return false; }
  });
}

const e164=s=>typeof s==='string' && /^\+[1-9]\d{7,14}$/.test(s);
const voiceID=s=>/^CA[a-f0-9]{32}$/i.test(String(s));
const textID=s=>/^(?:SM|MM)[a-f0-9]{32}$/i.test(String(s));
const dateKey=()=>Date.now();
const words10=/\b(?:10(?::00)?|ten)(?!\d)\b/i;
const words11=/\b(?:11(?::00)?|eleven)(?!\d)\b/i;
function safeClone(turns) {
  return turns.filter(t=>t.role==='caller'||t.role==='agent').map(v=>({at:Date.parse(v.at),role:v.role,text:mask(v.text)}));
}
class SessionGate {
  constructor(options) {
    this.account=options;
    this.armed=null;
    this.inbound=new Map();
    this.seen=new Map();
    this.events=new EventEmitter();
    this.opts=options;
    const fallback=new DemoBrain(store);
    this.brains={primary:fallback,fallback};
    this.relayBus=new EventEmitter();
    attachRelay(this.relayBus,this.brains,{
      allow: (ws,msg)=>this.attach(ws,msg),
      notify:(id,evt,detail)=>this.note(id,evt,detail),
      booked:(id,result,text)=>this.notifyBooking(id,result,text)
    });
  }
  get configured() {return !!(this.account.sid && this.account.token && this.account.base && e164(this.account.phone));}
  arm(expected,ttl=600) {
    if (!this.configured) throw Error('No eligible inbound line configured');
    if (!e164(expected) || expected===this.account.phone) throw Error('Choose the calling mobile, not the desk number');
    if (this.armed && (this.armed.consumed || this.armed.expires>Date.now())) throw Error('A take already exists. No second call can be armed.');
    const now=dateKey();
    this.armed={id:randomUUID(),expected,started:null,expires:now+Math.min(900,Math.max(60,ttl))*1000,consumed:false,
      media:[], events:[], sms:{state:'idle'}, interruptions:0, firstTen:false, corrected:false,ended:null};
    return this.armed.id;
  }
  release(id) {
    if(!this.armed || this.armed.id!==id)return false;
    if(this.armed.consumed && !this.armed.ended && Date.now()-this.armed.started<125000)return false;
    this.armed.media.length=0;
    this.armed=null;return true;
  }
  add(type,fields={}) {
    if (this.armed && this.armed.events.length<300) this.armed.events.push({at:dateKey(),type,...fields});
  }
  accept(params) {
    const {CallSid:id,To:to,From:from,AccountSid:sid,Direction:direction}=params;
    if (!this.configured || !voiceID(id) || to!==this.account.phone || sid!==this.account.sid ||
        direction!=='inbound'||!e164(from)||from===to) return null;
    if (this.inbound.has(id)) {
      const pending=this.inbound.get(id);
      if(pending.from!==from || pending.ended)return null;
      return pending;
    }
    if(this.seen.has(id))return null;
    const a=this.armed;
    const capture=Boolean(a&&!a.consumed&&a.expires>dateKey()&&from===a.expected);
    if(a&&a.consumed&&from===a.expected&&dateKey()-a.started<900000)return null;
    const row={id,from,to,at:dateKey(),capture,connected:false,ended:false};
    if(capture){
      a.consumed=true;a.call=id;a.started=dateKey();
      this.add('incoming');
    }
    this.inbound.set(id,row);this.seen.set(id,row.at);
    return row;
  }
  attach(ws,msg){
    if(msg.type!=='setup'||!voiceID(msg.callSid))return false;
    const call=this.inbound.get(msg.callSid);
    if(!call||call.connected||call.ended||Date.now()-call.at>85000||msg.accountSid!==this.account.sid ||
       msg.from!==call.from||msg.to!==call.to||!/^VX[a-f0-9]{32}$/i.test(String(msg.sessionId)))return false;
    call.connected=true;
    if(call.capture&&this.armed?.call===msg.callSid){
      this.armed.relayAt=dateKey();this.add('relay');
      ws.once('close',()=>this.finish(msg.callSid));
      return {capture:true};
    }
    ws.once('close',()=>this.finish(msg.callSid));
    return {capture:false};
  }
  finish(id) {
    const row=this.inbound.get(id);if(row)row.ended=true;
    if(this.armed?.call===id && !this.armed.ended){
      this.armed.ended=Date.now();this.add('end');
    }
  }
  note(id,type,data) {
    const a=this.armed;if(!a||a.call!==id||a.ended)return;
    const s=mask(data);
    if(type==='interrupt'){
      a.interruptions++;a.interruptAt=Date.now();
      this.add(type,{text:s,bargeInSpeech:Boolean(s.trim())});return;
    }
    if(type==='caller'){
      if(!a.interruptions&&words10.test(s))a.firstTen=true;
      if(a.firstTen && a.interruptions && words11.test(s))a.corrected=true;
    }
    this.add(type,{text:s});
  }
  async notifyBooking(id,result,text) {
    const a=this.armed;
    if(!a || a.call!==id || a.ended || !this.inbound.get(id)?.connected || a.expected!==this.inbound.get(id).from)return;
    const bookings=(store.getCall(id)?.actions||[]).filter(item=>item.type==='booking');
    if(bookings.length!==1)return;
    const b=bookings[0];
    if(!a.booking){
      a.booking={ref:b.ref,date:b.data.date,time:b.data.time};
      this.add('booking',a.booking);
    }
    if (a.sms.state!=='idle'||!a.firstTen||!a.corrected||!a.interruptions||
        b.data.time!=='11:00'||b.ref!==result.bookingRef||!result.smsOptIn ||
        !/\b(?:yes|book it|confirm|go ahead)\b/i.test(text) ||
        !/\b(?:text me|send me (?:the |a |an )?(?:text|sms))\b/i.test(text) ||
        /\b(?:no|not|never|stop|cancel|without|do not|don.t)\b/i.test(text))return;
    // Reserve synchronously. Never retry an uncertain carrier send.
    a.sms={state:'requesting',time:Date.now(),ref:b.ref};this.add('consent');
    try{
      const body='AURA Voice Front Desk | '+b.ref+' | '+b.data.date+' at 11:00 GST. Discovery call, 30 minutes.';
      const response=await this.opts.send({from:this.account.phone,to:a.expected,body,statusCallback:this.account.base+'/voice/sms'});
      if(!textID(response.sid))throw Error('No message reference');
      a.sms.sid=response.sid;
      this.delivery(response.sid,response.status||'queued');
    }catch(err){a.sms.state='failed';this.add('sms',{status:'failed',code:Number(err.code)||0});}
  }
  delivery(id,state) {
    const a=this.armed;
    if(!a||!id||!textID(id)||a.sms.sid!==id||['delivered','failed','undelivered'].includes(a.sms.state))return false;
    if (!['accepted','queued','scheduled','sending','sent','delivered','failed','undelivered'].includes(state))return false;
    if(a.sms.state===state)return true;
    a.sms.state=state;a.sms.updated=dateKey();this.add('sms',{status:state,tail:id.slice(-6)});
    return true;
  }
  mediaSocket(ws) {
    let who,stream,tracks,prior=0;
    const reject=()=>ws.close(1008,'Invalid stream');
    ws.on('message',buf=>{
      let msg;try{msg=JSON.parse(buf.toString('utf8'))}catch{return reject()}
      const a=this.armed;
      if(!a||!a.consumed || Date.now()-a.started>125000)return reject();
      if(msg.event==='connected')return;
      if(msg.event==='start'){
        const s=msg.start||{};
        if(who || a.streamId || s.accountSid!==this.account.sid || s.callSid!==a.call ||
           !/^MZ[a-f0-9]{32}$/i.test(String(s.streamSid)) || s.mediaFormat?.encoding!=='audio/x-mulaw' ||
           Number(s.mediaFormat?.sampleRate)!==8000 || Number(s.mediaFormat?.channels)!==1)return reject();
        who=a.call;stream=a.streamId=s.streamSid;tracks=new Set();
        a.mediaAt=dateKey();this.add('audio');return;
      }
      if(!who||who!==a.call||msg.streamSid!==stream)return reject();
      if(msg.event==='stop'){a.mediaStop=Date.now();this.add('media_end');return;}
      if(msg.event!=='media')return;
      const m=msg.media||{},ts=Number(m.timestamp),sequence=Number(msg.sequenceNumber);
      if(!['inbound','outbound'].includes(m.track)||!Number.isFinite(ts)||ts<0||ts>120000||
         typeof m.payload!=='string'||m.payload.length>22000||!Number.isFinite(sequence)||sequence<=prior||
         a.media.length>18000)return reject();
      prior=sequence;tracks.add(m.track);
      a.media.push({ms:ts,track:m.track,data:m.payload});a.tracks=[...tracks];
    });
    ws.on('error',()=>{});
  }
  snapshot(withMedia=false) {
    const a=this.armed;if(!a)return {armed:false};
    const call=a.call?store.getCall(a.call):null;
    const out={id:a.id,armed:!a.consumed&&a.expires>dateKey(),started:a.started,ended:a.ended,expires:a.expires,
     connected:!!a.relayAt,mediaAt:a.mediaAt,mediaStop:a.mediaStop,tracks:a.tracks||[],interruptions:a.interruptions,firstTen:a.firstTen,
     corrected:a.corrected,actions:call?.actions.filter(r=>r.type==='booking').length||0,
     events:a.events,turns:safeClone(call?.turns||[]),booking:a.booking,
     sms:{status:a.sms.state,tail:a.sms.sid?.slice(-6)||'',at:a.sms.updated||a.sms.time}};
    if(withMedia){out.callSid=a.call;out.messageSid=a.sms.sid;out.media=a.media}
    return out;
  }
}
module.exports={signed,SessionGate,mask,voiceID,textID,e164};
