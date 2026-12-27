'use strict';
process.env.PERSIST_CALLS='false';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {once}=require('node:events');
const sdk=require('twilio'),Ws=require('ws');
const {wire}=require('../src/hosted');
const {listen}=require('../src/live');
const {storage}=require('../src/private-store');
const id=p=>p+randomBytes(16).toString('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function memory(){
 const rows=new Map();
 return {
  rows, get:async(p,o)=>{assert.equal(o.access,'private');assert.equal(o.useCache,false);return rows.has(p)?{stream:new Response(rows.get(p)).body,statusCode:200}:null},
  put:async(p,data,o)=>{assert.equal(o.access,'private');if(!o.allowOverwrite&&rows.has(p))throw Error('taken');rows.set(p,data)},
  del:async paths=>{for(const p of paths)rows.delete(p)}
 };
}
test('Private object roundtrip and atomic duplicate protection',async()=>{
 const m=memory(),db=storage(id('localtestvalue-'),m);
 await db.write('takes/test/test',{note:'private-phrase'});
 assert.equal((await db.read('takes/test/test')).note,'private-phrase');
 assert(![...m.rows.values()][0].includes('private-phrase'));
 await assert.rejects(db.write('takes/test/test',{}));await db.remove(['takes/test/test']);
 assert(!await db.read('takes/test/test'));
});
test('Signed webhooks and both WSS legs on independent instances join one take',async t=>{
 const base='https://desk.example.org',from='+12025550102',to='+12025550103';
 const token=id(''),sid=id('AC'),call=id('CA'),stream=id('MZ'),message=id('SM'),secret=id('only-a-unit-test-');
 const memoryStore=memory(),db=storage(secret,memoryStore);
 const deferred=[],outbox=[];let kind='Trial';
 const options={base,account:{base,token,sid,operator:secret,phone:to,send:async o=>{outbox.push(o);return{sid:message,status:'queued'}}},
  auth:(r,s,n)=>r.get('authorization')==='Bearer '+secret?n():s.sendStatus(403),storage:db,defer:promise=>deferred.push(promise),
  provider:{api:{v2010:{accounts:()=>({fetch:async()=>({type:kind,status:'active'})})}},
     incomingPhoneNumbers:{list:async()=>[{voiceUrl:base+'/voice',voiceMethod:'POST',capabilities:{voice:true,sms:true}}]}}};
 const instances=Array.from({length:4},()=>wire(options));
 const ports=await Promise.all(instances.map(s=>listen(s,0,'127.0.0.1')));
 const urls=ports.map(p=>'http://127.0.0.1:'+p);
 const peers=[];
 t.after(()=>{for(const w of peers)w.terminate();for(const s of instances){s.closeAllConnections();s.close()}});
 const control=async(path,body,active)=>fetch(urls[0]+'/ops/'+path,{headers:{'Authorization':'Bearer '+secret,'Content-Type':'application/json','x-take-id':active||''},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
 async function hook(path,data){
  const sig=sdk.getExpectedTwilioSignature(token,base+path,data);
  return fetch(urls[1]+path,{method:'POST',headers:{'X-Twilio-Signature':sig},body:new URLSearchParams(data)});
 }
 async function peer(ix,path){
  const sig=sdk.getExpectedTwilioSignature(token,base+path,{});
  const w=new Ws(urls[ix].replace('http:','ws:')+path,{headers:{'x-twilio-signature':sig}});peers.push(w);await once(w,'open');return w;
 }
 const params={oneCall:true,expected:from,phone:to,smsLimit:1};
 assert.equal((await control('arm',params)).status,409);
 kind='Full';
 const arm=await control('arm',params);assert.equal(arm.status,200);
 const take=(await arm.json()).id;
 assert.equal((await control('arm',params)).status,409);
 const req={AccountSid:sid,From:from,To:to,Direction:'inbound',CallSid:call};
 const voice=await hook('/voice',req);const markup=await voice.text();assert.equal(voice.status,200);
 assert(markup.includes(take)&&markup.includes('both_tracks')&&markup.includes('ConversationRelay'));
 const relay=await peer(2,'/relay'),media=await peer(3,'/media');
 const send=(w,v)=>w.send(JSON.stringify(v));
 send(relay,{type:'setup',accountSid:sid,callSid:call,sessionId:id('VX'),from,to,customParameters:{take,purpose:'capture'}});
 send(media,{event:'connected'});send(media,{event:'start',start:{callSid:call,accountSid:sid,customParameters:{take},streamSid:stream,mediaFormat:{encoding:'audio/x-mulaw',sampleRate:8000,channels:1}}});
 for(const [i,track] of ['inbound','outbound'].entries())send(media,{event:'media',streamSid:stream,sequenceNumber:i+2,media:{track,timestamp:'20',payload:Buffer.alloc(160,255).toString('base64')}});
 async function q(text){
  let answer='';
  return new Promise((resolve,reject)=>{
   const expiry=setTimeout(()=>reject(Error('no response')),2800);
   const rx=b=>{const v=JSON.parse(b);answer+=v.token;if(v.last){clearTimeout(expiry);relay.off('message',rx);resolve(answer)}};
   relay.on('message',rx);send(relay,{type:'prompt',last:true,voicePrompt:text});
  });
 }
 assert.match(await q('This is Sam Reed. Book an AI agent call next Monday at ten AM.'),/10:00/);
 send(relay,{type:'interrupt',utteranceUntilInterrupt:'Let me confirm, Sam'});
 assert.match(await q('Sorry, change that to eleven AM.'),/11:00/);
 await q('Yes, book it. Please text me the confirmation.');
 await wait(100);assert.equal(outbox.length,1);
 const receipt=await hook('/voice/sms',{AccountSid:sid,From:to,To:from,MessageSid:message,MessageStatus:'delivered'});
 assert.equal(receipt.status,204);
 send(media,{event:'stop',streamSid:stream});media.close();relay.close();await wait(130);await Promise.all(deferred);
 const status=await control('capture',null,take);assert.equal(status.status,200);
 const result=await status.json();
 assert.equal(result.interruptions,1);assert.equal(result.sms.status,'delivered');assert.equal(result.booking.time,'11:00');
 assert.equal(result.media.length,2);assert.equal(result.media[0].track,'inbound');assert.equal(result.callSid,call);
 assert.equal((await control('release',{},take)).status,204);
 assert.equal(memoryStore.rows.size,0);
});
