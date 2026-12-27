'use strict';
const express=require('express');
const http=require('node:http');
const path=require('node:path');
const {timingSafeEqual}=require('node:crypto');
const twilio=require('twilio');
const {WebSocketServer}=require('ws');
const {SessionGate,signed,e164}=require('./carrier');
const {voiceTwiml}=require('./twiml');
const store=require('./store');

function config(env=process.env){
 const base=(env.PUBLIC_BASE_URL||'').replace(/\/+$/,'');
 if(base&&(!/^https:\/\/[a-zA-Z0-9.-]+$/.test(base)||new URL(base).origin!==base))throw Error('PUBLIC_BASE_URL must be a bare HTTPS origin');
 const account={base,phone:env.TWILIO_PHONE_NUMBER||'',sid:env.TWILIO_ACCOUNT_SID||'',token:env.TWILIO_AUTH_TOKEN||''};
 const client=account.sid&&account.token?twilio(account.sid,account.token,{autoRetry:false,timeout:12000}):null;
 return {...account,operator:env.AURA_OPERATOR_TOKEN||'',send:params=>{
  if(!client||env.AURA_CAPTURE_SMS!=='one-opted-in-receipt')throw Error('No SMS permission');
  return client.messages.create(params);
 }};
}
function snapshotTwiml(base,withAudio=false) {
 const uri=base.replace(/^https:/,'wss:');
 const voice=new twilio.twiml.VoiceResponse();
 if(withAudio)voice.start().stream({url:uri+'/media',track:'both_tracks',name:'approved-call'});
 voice.connect({action:base+'/voice/handoff',method:'POST'}).conversationRelay({
   url:uri+'/relay',welcomeGreeting:withAudio?'AURA Voice Front Desk. This call is being recorded. How can I help?':'AURA Voice Front Desk. How can I help?',
   language:'en-US',interruptible:'speech',reportInputDuringAgentSpeech:'speech',dtmfDetection:true
 });
 return voice.toString();
}
function protectedBy(secret){
 return(req,res,next)=>{
  const got=Buffer.from(req.get('authorization')||''),expected=Buffer.from('Bearer '+secret);
  if(secret.length<32||got.length!==expected.length||!timingSafeEqual(got,expected))return res.sendStatus(403);
  next();
 };
}
function createLive(account=config()){
 const gate=new SessionGate(account);
 const app=express();app.disable('x-powered-by');app.disable('etag');
 app.use(express.urlencoded({extended:false,limit:'32kb'}));
 app.use((req,res,next)=>{
  res.set('Cache-Control','no-store');res.set('X-Content-Type-Options','nosniff');
  res.set('Referrer-Policy','no-referrer');res.set('X-Frame-Options','DENY');
  res.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' wss:; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  next();
 });
 app.get('/',(req,res)=>res.sendFile(path.resolve(__dirname,'../public/studio.html')));
 app.get('/health',(req,res)=>res.json({ok:true,service:'AURA Voice Front Desk',protocol:'ConversationRelay',
    version:'1.1.0',inboundConfigured:gate.configured,recording:'operator-controlled',outboundVoice:false}));
 app.get('/voice',(req,res)=>{
  if(!account.base)return res.sendStatus(503);
  res.type('text/xml').send(snapshotTwiml(account.base));
 });
 function valid(req,res,next){if(!signed(req,account))return res.sendStatus(403);next()}
 app.post('/voice',valid,(req,res)=>{
   const row=gate.accept(req.body);
   if(!row)return res.status(403).type('text/xml').send('<Response><Reject/></Response>');
   res.type('text/xml').send(snapshotTwiml(account.base,row.capture));
 });
 app.post('/voice/sms',valid,(req,res)=>{
  if(req.body.To!==gate.armed?.expected||req.body.From!==account.phone||!gate.armed?.sms.sid||req.body.MessageSid!==gate.armed.sms.sid)return res.sendStatus(403);
  gate.delivery(req.body.MessageSid,req.body.MessageStatus);
  res.sendStatus(204);
 });
 app.post('/voice/status',valid,(req,res)=>{
   if(['completed','busy','failed','no-answer','canceled'].includes(req.body.CallStatus))gate.finish(req.body.CallSid);
   res.sendStatus(204);
 });
 app.post('/voice/handoff',valid,(req,res)=>{
   gate.finish(req.body.CallSid);
   res.type('text/xml').send('<Response><Hangup/></Response>');
 });
 app.use(['/api/state','/api/calls','/ops','/api/trigger-call'],(_req,res)=>res.sendStatus(403));
 const external=http.createServer(app);
 const sockets=new WebSocketServer({noServer:true,maxPayload:65536,perMessageDeflate:false});
 const heartbeats=new Set();
 external.on('upgrade',(req,socket,head)=>{
  const health=req.url==='/pulse';
  const validPath=req.url==='/media'||req.url==='/relay';
  if(!health&&(!validPath||!gate.configured||!signed(req,account,true))){
   socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');return;
  }
  if(health && heartbeats.size>75){socket.destroy();return}
  sockets.handleUpgrade(req,socket,head,ws=>{
   if(health){
    heartbeats.add(ws);
    ws.on('error',()=>{});ws.on('close',()=>heartbeats.delete(ws));
    ws.send(JSON.stringify({service:'AURA Voice Front Desk',event:'connected',inboundConfigured:gate.configured}));
   }else{
    const cap=setTimeout(()=>ws.close(1000,'Session finished'),130000);cap.unref();
    ws.on('close',()=>clearTimeout(cap));
    if(req.url==='/media')gate.mediaSocket(ws);
    else gate.relayBus.emit('connection',ws);
   }
  });
 });
 const ticker=setInterval(()=>{
  for(const ws of heartbeats)if(ws.readyState===1)ws.send(JSON.stringify({event:'pulse',at:Date.now()}));
  const now=Date.now();
  for(const [id,v] of gate.inbound)if(now-v.at>1800000){gate.inbound.delete(id);store.calls.delete(id)}
  for(const [id,at] of gate.seen)if(now-at>86400000)gate.seen.delete(id);
  if(gate.armed && (gate.armed.started?now-gate.armed.started>1800000:now>gate.armed.expires))gate.release(gate.armed.id);
 },4000);
 ticker.unref();
 external.on('close',()=>clearInterval(ticker));
 const admin=express();admin.disable('x-powered-by');
 admin.use((req,res,next)=>{res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});next()});
 admin.use(protectedBy(account.operator));
 admin.use(express.json({limit:'5kb'}));
 admin.get('/operator',(_req,res)=>res.sendFile(path.resolve(__dirname,'../public/operator.html')));
 admin.get('/desk',(_req,res)=>res.sendFile(path.resolve(__dirname,'../public/dashboard.html')));
 admin.get('/api/state',(_req,res)=>res.json(store.snapshot()));
 admin.get('/ops/status',(_req,res)=>res.json({base:account.base,configured:gate.configured,phone:account.phone,armed:!!gate.armed}));
 admin.get('/ops/view',(_req,res)=>res.json(gate.snapshot()));
 admin.post('/ops/arm',(req,res)=>{
  if(!e164(req.body.expected)||req.body.oneCall!==true||req.body.smsLimit!==1)return res.sendStatus(400);
  try{res.json({id:gate.arm(req.body.expected)})}catch{res.sendStatus(409)}
 });
 admin.post('/ops/release',(req,res)=>res.sendStatus(gate.release(req.body.id)?204:409));
 admin.post('/ops/receipt',(req,res)=>{
  if(!gate.armed||gate.armed.id!==req.body.id||!gate.armed.sms.sid)return res.sendStatus(404);
  if(!gate.delivery(req.body.sid,req.body.status))return res.sendStatus(409);
  res.sendStatus(204);
 });
 admin.get('/ops/capture',(req,res)=>{
  if(!gate.armed||req.get('x-take-id')!==gate.armed.id||!gate.armed.ended)return res.sendStatus(409);
  res.json(gate.snapshot(true));
 });
 return {external,admin:http.createServer(admin),gate,sockets};
}
function listen(instance,port,host) {
 return new Promise((resolve,reject)=>instance.once('error',reject).listen(port,host,()=>resolve(instance.address().port)));
}
async function openLive(){
 if(!process.env.AURA_OPERATOR_TOKEN||process.env.AURA_OPERATOR_TOKEN.length<32)throw Error('A private operator key is required.');
 const built=createLive();
 const appPort=await listen(built.external,Number(process.env.PORT||8394),process.env.PUBLIC_BIND||'127.0.0.1');
 const adminPort=await listen(built.admin,Number(process.env.OPERATOR_PORT||8395),'127.0.0.1');
 console.log('AURA Voice Front Desk. Public port '+appPort+'. Private operator port '+adminPort+'.');
 return built;
}
module.exports={createLive,config,snapshotTwiml,listen,openLive};
if(require.main===module)openLive().catch(e=>{console.error('Voice desk startup failed',e.code||e.name);process.exitCode=1});
