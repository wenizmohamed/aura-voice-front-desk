'use strict';
const http=require('node:http');
const express=require('express');
const store=require('./store');
const {WebSocketServer}=require('ws');
const {waitUntil}=require('@vercel/functions');
const {randomUUID, timingSafeEqual}=require('node:crypto');
const twilio=require('twilio');
const {signed,SessionGate,e164,voiceID}=require('./carrier');
const {snapshotTwiml,config}=require('./live');
const {storage}=require('./private-store');

function auth(req,res,next){
 const expected=process.env.AURA_OPERATOR_TOKEN||'';
 const a=Buffer.from(req.get('authorization')||''),b=Buffer.from('Bearer '+expected);
 if(expected.length<40||a.length!==b.length||!timingSafeEqual(a,b))return res.sendStatus(403);
 return next();
}
function route(req){
 const u=new URL(req.url,'https://desk.invalid');
 const path=u.pathname==='/api/gateway' ? '/'+(u.searchParams.get('operation')||'') : u.pathname;
 return path;
}
function allowedLine(row,base){
 return !!(row?.capabilities.voice && row.capabilities.sms && !row.voiceApplicationSid &&
   row.voiceUrl===base+'/voice' && row.voiceMethod==='POST');
}
function provider(account) {
 if(!account.sid||!account.token)return null;
 return twilio(account.sid,account.token,{autoRetry:false,timeout:11000});
}
function wire(options={}) {
 const base=options.base||process.env.PUBLIC_BASE_URL||'https://aura-voice-front-desk.vercel.app';
 const account=options.account||config({...process.env,PUBLIC_BASE_URL:base,AURA_CAPTURE_SMS:'one-opted-in-receipt'});
 const sec=account.operator;
 const live=options.provider||provider(account);
 const db=options.storage||(sec?.length>=40?storage(sec):null);
 const defer=options.defer||(task=>waitUntil(Promise.resolve(task).catch(()=>console.error('Capture persistence operation failed'))));
 const safe=(action)=>(req,res,next)=>Promise.resolve(action(req,res,next)).catch(()=>res.status(503).json({error:'operation_unavailable'}));
 const app=express();
 app.disable('x-powered-by');app.disable('etag');
 app.use((req,res,next)=>{
   res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
   req.url=route(req);next();
 });
 app.use(express.urlencoded({extended:false,limit:'26kb'}));
 app.use(express.json({limit:'6kb'}));
 const when=()=>Date.now();
 const slot='active';
 const ident=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id);
 const key=(id,suffix)=>{if(!ident(id)) throw Error('Invalid take');return 'takes/'+id+'/'+suffix};
 const lookup=async()=>db?await db.read(slot):null;
 const verify=(req,res,next)=>{
   if(!signed(req,account))return res.sendStatus(403);next();
 };
 app.get('/health',safe(async(_req,res)=>{
   const routeOK=db?await db.read('verified-route'):null;
   res.json({ok:true,service:'AURA Voice Front Desk',version:'1.1.0',protocol:'ConversationRelay',outboundVoice:false,
    inboundConfigured:!!(routeOK?.url===base+'/voice' && when()-routeOK.at<3600000)});
 }));
 app.get('/voice',(_req,res)=>res.type('text/xml').send(snapshotTwiml(base)));
 app.post('/voice',verify,safe(async(req,res)=>{
   const {From:from,To:to,CallSid:id,Direction:direction}=req.body;
   if(!db||!voiceID(id)||direction!=='inbound'||!e164(from)||!e164(to)||from===to)return res.sendStatus(403);
   const a=await lookup();
   const capture=!!(a&&a.expires>when()&&a.expected===from&&a.phone===to);
   const token=capture?a.id:randomUUID();
   const claim={id:token,call:id,from,to,at:when(),capture};
   if(capture) {
     const row=await db.read(key(a.id,'claim'));
     if(row && row.call!==id)return res.status(403).type('text/xml').send('<Response><Reject/></Response>');
     if(!row)await db.write(key(a.id,'claim'),claim);
   }
   // A random per-call path joins the voice request and WebSockets across distinct instances.
   const tx=new twilio.twiml.VoiceResponse();
   const wss=base.replace(/^https:/,'wss:');
   if(capture)tx.start().stream({url:wss+'/media',track:'both_tracks',name:'approved-call'})
     .parameter({name:'take',value:token});
   const relay=tx.connect({action:base+'/voice/handoff',method:'POST'}).conversationRelay({
     url:wss+'/relay',welcomeGreeting:capture?'AURA Voice Front Desk. This call is being recorded. How can I help?':'AURA Voice Front Desk. How can I help?',
     language:'en-US',interruptible:'speech',reportInputDuringAgentSpeech:'speech',dtmfDetection:true
   });
   relay.parameter({name:'take',value:token});
   relay.parameter({name:'purpose',value:capture?'capture':'desk'});
   res.type('text/xml').send(tx.toString());
 }));
 app.post('/voice/handoff',verify,(_req,res)=>res.type('text/xml').send('<Response><Hangup/></Response>'));
 app.post('/voice/status',verify,(_req,res)=>res.sendStatus(204));
 app.post('/voice/sms',verify,safe(async(req,res)=>{
   const a=await lookup();
   if(!a || req.body.To!==a.expected || req.body.From!==a.phone)return res.sendStatus(403);
   const ref=await db.read(key(a.id,'message'));
   if(!ref?.sid||req.body.MessageSid!==ref.sid)return res.sendStatus(403);
   if(['delivered','failed','undelivered'].includes(req.body.MessageStatus)){
     const receipt={state:req.body.MessageStatus,tail:ref.sid.slice(-6),at:when()};
     await db.write(key(a.id,'receipt'),receipt,true);
   }
   res.sendStatus(204);
 }));
 app.use('/ops',options.auth||auth);
 app.get('/ops/status',safe(async(_req,res)=>{
  if(!db || !live)return res.status(503).json({error:'account_setup_required'});
  const acc=await live.api.v2010.accounts(account.sid).fetch();
  const phones=await live.incomingPhoneNumbers.list({limit:40});
  const eligible=phones.filter(n=>allowedLine(n,base));
  if(eligible.length && acc.type!=='Trial')await db.write('verified-route',{at:when(),url:base+'/voice'},true);
  return res.json({base,account:acc.type,active:acc.status==='active',count:phones.length,eligible:eligible.length,
   signedWebhooks:true,outboundVoice:false,recording:'one-inbound-call'});
 }));
 app.post('/ops/probe',safe(async(_req,res)=>{
   if(!db)return res.sendStatus(503);
   const id=randomUUID(),value={id,purpose:'private storage health check'};
   const n='probes/'+id;
   await db.write(n,value);
   const back=await db.read(n);await db.remove([n]);
   res.json({privateReadWrite:back?.id===id,removed:(await db.read(n))===null});
 }));
 app.post('/ops/arm',safe(async(req,res)=>{
   const {expected,phone,oneCall,smsLimit}=req.body;
   if(!e164(expected)||!e164(phone)||expected===phone||oneCall!==true||smsLimit!==1)return res.sendStatus(400);
   if(!live||!db)return res.sendStatus(503);
   const acc=await live.api.v2010.accounts(account.sid).fetch();
   if(acc.status!=='active'||acc.type==='Trial')return res.status(409).json({error:'account_ineligible'});
   const numbers=await live.incomingPhoneNumbers.list({phoneNumber:phone,limit:2});
   if(numbers.length!==1||!allowedLine(numbers[0],base))return res.status(409).json({error:'route_unverified'});
   const current=await lookup();
   if(current&&current.expires>when())return res.status(409).json({error:'capture_in_progress'});
   const a={id:randomUUID(),expected,phone,expires:when()+600000};
   if(current)await expire(current);
   await db.write(slot,a);
   res.json({id:a.id,expires:a.expires});
 }));
 function privateTake(handler){return safe(async(req,res)=>{
   const a=await lookup();
   if(!a||!ident(a.id)||req.get('x-take-id')!==a.id)return res.sendStatus(404);
   return handler(req,res,a);
 })}
 async function expire(a){
   if((await lookup())?.id!==a.id)throw Error('Stale take');
   const paths=['claim','relay-lock','media-lock','send-lock','state','audio','message','receipt','ending'].map(s=>key(a.id,s));
   await db.remove(paths);await db.remove([slot]);
 }
 async function view(a){
   const state=await db.read(key(a.id,'state'));
   if(!state)return {id:a.id,armed:true,events:[],turns:[],interruptions:0,sms:{status:'idle'}};
   if(!state.sms?.tail)return state;
   const receipt=await db.read(key(a.id,'receipt'));
   if(receipt && receipt.tail===state.sms.tail)state.sms={status:receipt.state,tail:receipt.tail,at:receipt.at};
   return state;
 }
 app.get('/ops/view',privateTake(async(_req,res,a)=>res.json(await view(a))));
 app.get('/ops/capture',privateTake(async(_req,res,a)=>{
   const state=await view(a);
   if(!state.ended)return res.status(409).json({error:'call_in_progress'});
   const [claim,media,ref]=await Promise.all(['claim','audio','message'].map(s=>db.read(key(a.id,s))));
   if(!claim||!media?.media?.length||media.call!==claim.call)return res.status(409).json({error:'awaiting_audio'});
   res.json({...state,callSid:claim.call,messageSid:ref?.sid,mediaAt:media.at,media:media.media,
     tracks:media.tracks,streamSid:media.streamId});
 }));
 app.post('/ops/release',privateTake(async(_req,res,a)=>{
   const claim=await db.read(key(a.id,'claim'));
   if(claim && when()-claim.at<135000 && !(await view(a)).ended)return res.sendStatus(409);
   await expire(a);res.sendStatus(204);
 }));
 app.use(['/api/trigger-call','/api/state','/api/calls'],(_req,res)=>res.sendStatus(403));
 app.use((_req,res)=>res.sendStatus(404));
 const server=http.createServer(app);
 const web=new WebSocketServer({noServer:true,maxPayload:65536,perMessageDeflate:false});

 function connect(ws,endpoint){
   const cap=setTimeout(()=>ws.close(1000,'Finished'),135000);cap.unref();
   ws.on('close',()=>clearTimeout(cap));ws.on('error',()=>{});
   if(endpoint==='/pulse'){
    ws.send(JSON.stringify({event:'connected',service:'AURA Voice Front Desk'}));
    const timer=setInterval(()=>{if(ws.readyState===1)ws.send(JSON.stringify({event:'pulse',at:when()}))},7000);
    timer.unref();ws.on('close',()=>clearInterval(timer));return;
   }
   // Buffer setup until the single-use claim is loaded. Socket is signed before upgrade.
   let opening=false,pending=[],ready=false;
   const openingTimer=setTimeout(()=>{if(!ready)ws.close(1008,'Setup timeout')},12000);openingTimer.unref();
   function receive(raw){
    if(ready)return;
    if(pending.length>240){ws.close(1009);return}
    let item;try{item=JSON.parse(raw.toString())}catch{ws.close(1008);return}
    pending.push(raw);
    if(opening || (endpoint==='/media'&&item.event==='connected'))return;
    opening=true;
    async function open(){
      const start=endpoint==='/media'?item.start:item;
      const id=start?.customParameters?.take;
      if(!ident(id)||!voiceID(start?.callSid)||start?.accountSid!==account.sid)throw Error('Invalid call');
      let row;
      if(endpoint==='/relay'&&item.type==='setup'&&item.customParameters?.purpose==='desk'){
        if(!e164(item.from)||!e164(item.to)||item.from===item.to)throw Error('Invalid session');
        row={id,from:item.from,to:item.to,call:start.callSid,capture:false,at:when()};
      }else{
        if(!db)throw Error('Missing storage');
        row=await db.read(key(id,'claim'));
        if(!row||row.call!==start.callSid||!row.capture||when()-row.at>115000)throw Error('No active capture');
        await db.write(key(id,endpoint==='/media'?'media-lock':'relay-lock'),{at:when()});
      }
      if(ws.readyState!==1)return;
      const gate=new SessionGate({...account,phone:row.to,send:async params=>{
        if(!row.capture||params.to!==row.from||params.from!==row.to)throw Error('Unapproved recipient');
        await db.write(key(id,'send-lock'),{at:when()});
        const sent=await account.send(params);
        await db.write(key(id,'message'),{sid:sent.sid,at:when()});
        return sent;
      }});
      gate.inbound.set(row.call,{...row,id:row.call,connected:false,ended:false});
      if(row.capture){
        gate.armed={id,expected:row.from,call:row.call,started:row.at,consumed:true,events:[],expires:row.at+600000,
         sms:{state:'idle'},media:[],interruptions:0,firstTen:false,corrected:false,ended:null};
      }
      if(endpoint==='/media'){
        gate.mediaSocket(ws);
        let saved=false;
        function flush(){
         if(saved||!gate.armed?.media.length)return;saved=true;
         const a=gate.armed;
         const recording={media:a.media,at:a.mediaAt,tracks:a.tracks,call:a.call,streamId:a.streamId};
         defer(db.write(key(id,'audio'),recording));
        }
        ws.on('close',flush);
        ws.on('message',raw=>{try{if(JSON.parse(raw.toString()).event==='stop')flush()}catch{}});
      }else{
        let serial=Promise.resolve();
        const save=()=>{
         if(!row.capture)return;
         const snapshot=gate.snapshot();
         serial=serial.catch(()=>{}).then(()=>db.write(key(id,'state'),snapshot,true));
         defer(serial);
        };
        const add=gate.add.bind(gate);
        gate.add=(type,props)=>{add(type,props);save()};
        gate.relayBus.emit('connection',ws);
        ws.on('close',()=>{setImmediate(()=>{save();store.calls.delete(row.call)})});
        if(row.capture)gate.add('incoming');
      }
      clearTimeout(openingTimer);ready=true;ws.off('message',receive);
      for(const raw of pending)ws.emit('message',raw,false);
      pending=[];
    }
    open().catch(()=>ws.close(1008,'Session refused'));
   }
   ws.on('message',receive);
 }
 server.on('upgrade',(req,socket,head)=>{
   req.url=route(req);
   if(req.url!=='/pulse'&&(!['/relay','/media'].includes(req.url)||!signed(req,account,true))){
     socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');return;
   }
   web.handleUpgrade(req,socket,head,ws=>connect(ws,req.url));
 });
 return server;
}
module.exports={wire,allowedLine,route};
