'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const sdk=require('twilio');
const Ws=require('ws');
process.env.PERSIST_CALLS='false';
const {createLive,listen,snapshotTwiml}=require('../src/live');
const {mask}=require('../src/carrier');
const fake=p=>p+randomBytes(16).toString('hex');
const desk='+12025550100',caller='+12025550115';
const testAccount={base:'https://desk.example.org',phone:desk,token:fake(''),sid:fake('AC'),operator:fake('')};
const xml=snapshotTwiml(testAccount.base,true);

test('TwiML starts audio only for an approved take, with speech barge-in',()=>{
 assert.match(xml,/track="both_tracks"/);assert.match(xml,/wss:\/\/desk.example.org\/media/);
 assert.match(xml,/ConversationRelay/);assert.match(xml,/interruptible="speech"/);
 assert(!snapshotTwiml(testAccount.base,false).includes('<Stream'));
 assert(!xml.includes('<Dial'));assert(!xml.includes(testAccount.token));
});
test('Caller identity and provider references are removed from transcript views',()=>{
 const text=mask('call '+fake('CA')+' from '+caller+' during 10 AM');
 assert(!text.includes(caller));assert(text.includes('10 AM'));assert(text.includes('[reference]'));
});
async function setup(t){
 const sends=[];const msg=fake('SM');const ac={...testAccount,send:async v=>{sends.push(v);return {sid:msg,status:'queued'}}};
 const svc=createLive(ac),port=await listen(svc.external,0,'127.0.0.1'),adminPort=await listen(svc.admin,0,'127.0.0.1');
 const url='http://127.0.0.1:'+port;
 t.after(()=>{for(const peer of svc.sockets.clients)peer.terminate();svc.sockets.close();for(const server of [svc.external,svc.admin]){server.closeAllConnections();server.close()}});
 function signature(path,fields={}){
   return sdk.getExpectedTwilioSignature(ac.token,ac.base+path,fields);
 }
 const id=fake('CA');
 const basic={CallSid:id,From:caller,To:desk,AccountSid:ac.sid,Direction:'inbound'};
 const webhook=(path='/voice',data=basic,ok=true)=>fetch(url+path,{method:'POST',headers:{'X-Twilio-Signature':ok?signature(path,data):'wrong'},body:new URLSearchParams(data)});
 const control=(path,body)=>fetch('http://127.0.0.1:'+adminPort+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','Authorization':'Bearer '+ac.operator},body:body?JSON.stringify(body):undefined});
 async function socket(path){
   const s=new Ws(url.replace('http:','ws:')+path,{headers:{'X-Twilio-Signature':signature(path)}});
   await once(s,'open');return s;
 }
 function send(w,v){w.send(JSON.stringify(v))}
 async function ask(ws,text){
   return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('reply timed out')),1900);
    let out='';
    const listener=(b)=>{const v=JSON.parse(b);if(v.type!=='text')return;out+=v.token;if(v.last){clearTimeout(timer);ws.off('message',listener);resolve(out)}};
    ws.on('message',listener);send(ws,{type:'prompt',last:true,voicePrompt:text});
   });
 }
 const arm=async()=>{const r=await control('/ops/arm',{expected:caller,oneCall:true,smsLimit:1});assert.equal(r.status,200);return(await r.json()).id};
 const open=async()=>{
   const twiml=await webhook();assert.equal(twiml.status,200);assert((await twiml.text()).includes('<Stream'));
   const ws=await socket('/relay');
   send(ws,{type:'setup',callSid:id,accountSid:ac.sid,sessionId:fake('VX'),from:caller,to:desk});
   return ws;
 };
 return {sends,ac,msg,id,basic,url,svc,control,webhook,arm,open,socket,ask,send};
}
test('Public routes deny unauthorized calls, data access and media upgrades',async t=>{
 const a=await setup(t);
 for(const path of ['/ops/status','/api/state','/api/trigger-call','/api/calls/example'])assert.equal((await fetch(a.url+path)).status,403);
 assert.equal((await a.webhook('/voice',a.basic,false)).status,403);
 for(const path of ['/relay','/media']){
  const peer=new Ws(a.url.replace('http:','ws:')+path);
  await assert.rejects(once(peer,'open'),/403/);
 }
 assert.equal((await a.webhook('/voice',{...a.basic,Direction:'outbound-api'})).status,403);
 assert.equal(a.sends.length,0);
});
test('Another number cannot join a take or send SMS',async t=>{
 const a=await setup(t);await a.arm();
 const resp=await a.webhook('/voice',{...a.basic,From:'+12025550129'});
 assert(!((await resp.text()).includes('<Stream')));assert.equal(a.svc.gate.snapshot().armed,true);
 const w=await a.socket('/relay');const closed=once(w,'close');
 a.send(w,{type:'setup',callSid:a.id,from:caller,to:desk,sessionId:fake('VX'),accountSid:a.ac.sid});
 assert.equal((await closed)[0],1008);assert.equal(a.sends.length,0);
});
test('One signed inbound call, corrected booking, opt-in, delivery and both audio tracks',async t=>{
 const a=await setup(t);await a.arm();const w=await a.open();
 const original=await a.ask(w,'This is Sam Reed. Book an AI agent demo next Monday at ten a.m.');
 assert.match(original,/10:00 AM/);
 a.send(w,{type:'interrupt',utteranceUntilInterrupt:'Let me confirm. Sam Reed, a call'});
 const change=await a.ask(w,'Sorry, make it eleven a.m. instead.');
 assert.match(change,/11:00 AM/);assert.equal(a.svc.gate.snapshot().actions,0);
 const res=await a.ask(w,'Yes, book it. Please text me the confirmation.');assert.match(res,/BK-/);
 const view=a.svc.gate.snapshot();assert.equal(view.booking.time,'11:00');assert.equal(view.actions,1);assert.equal(view.interruptions,1);
 assert.equal(a.sends.length,1);assert.equal(a.sends[0].to,caller);assert.equal(a.sends[0].from,desk);
 assert.equal(a.sends[0].statusCallback,a.ac.base+'/voice/sms');
 await a.ask(w,'Yes, please text me.');assert.equal(a.sends.length,1);
 const receipt={AccountSid:a.ac.sid,From:desk,To:caller,MessageSid:a.msg,MessageStatus:'delivered'};
 assert.equal((await a.webhook('/voice/sms',{...receipt,MessageSid:fake('SM')})).status,403);
 assert.equal((await a.webhook('/voice/sms',receipt,false)).status,403);
 assert.equal((await a.webhook('/voice/sms',receipt)).status,204);
 assert.equal(a.svc.gate.snapshot().sms.status,'delivered');
 assert.equal((await a.webhook('/voice',{...a.basic,CallSid:fake('CA')})).status,403);
 const m=await a.socket('/media');const stream=fake('MZ');
 a.send(m,{event:'start',start:{streamSid:stream,callSid:a.id,accountSid:a.ac.sid,mediaFormat:{encoding:'audio/x-mulaw',sampleRate:8000,channels:1}}});
 for(const [i,track] of ['inbound','outbound'].entries())a.send(m,{event:'media',streamSid:stream,sequenceNumber:i+2,media:{track,timestamp:10,payload:Buffer.alloc(160,255).toString('base64')}});
 a.send(m,{event:'stop',streamSid:stream});
 await new Promise(r=>setTimeout(r,90));
 assert.deepEqual(a.svc.gate.snapshot().tracks,['inbound','outbound']);
 assert(!('media'in a.svc.gate.snapshot()));assert(!JSON.stringify(a.svc.gate.snapshot()).includes(caller));
 w.close();m.close();
});
test('No SMS for an opt-out, no correction or no real interruption',async t=>{
 for(const [corrected,barge,response]of[[true,true,'Yes, book it, do not text me.'],[false,true,'Yes, book it and text me.'],[true,false,'Yes, book it and text me.']]){
  const a=await setup(t);await a.arm();const w=await a.open();
  await a.ask(w,'This is Sam Reed. Book an AI agent demo next Monday at 10 AM.');
  if(barge)a.send(w,{type:'interrupt',utteranceUntilInterrupt:'Let me confirm.'});
  if(corrected)await a.ask(w,'Make it 11 AM.');
  await a.ask(w,response);assert.equal(a.sends.length,0);w.close();
 }
});
