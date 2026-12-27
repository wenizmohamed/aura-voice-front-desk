'use strict';
const {Desk}=require('./engine');
const by=id=>document.getElementById(id);
const txt=(id,value)=>{by(id).textContent=String(value)};
const buttonLabel=(el,icon,text)=>{
  el.querySelector('use').setAttribute('href','#'+icon);
  el.querySelector('span').textContent=text;
};
const desk=new Desk();
const hintDefault='Tap to speak in English, or type a request.';
const example='My name is Sam Reed. Book an AI agent demo next Monday at 10 AM.';
const opts={
  start:[['Book for 10 AM',example],['Opening hours','What are your opening hours?'],['Leave a message','I would like to leave a message.'],['Talk to a person','I need to speak to a human.']],
  service:[['AI agents','AI agents and automation'],['Mobile games','A mobile game'],['Cancel','Cancel']],
  name:[['Use Sam Reed','My name is Sam Reed.'],['Cancel','Cancel']],
  when:[['Monday at 10 AM','Next Monday at 10 AM'],['Tuesday at 2 PM','Next Tuesday at 2 PM'],['Cancel','Cancel']],
  handoff_reason:[['Ask about a contract','Please review my contract renewal terms.'],['Request a project update','I need an update on my project.'],['Cancel','Cancel']],
  message_body:[['Request a proposal','Please send me a proposal for an AI assistant.'],['Leave feedback','We reviewed the prototype and would like a walkthrough.'],['Cancel','Cancel']],
  message_confirm:[['Save message','Yes, save it.'],['Rewrite','No'],['Cancel','Cancel']],
  status_project:[['Use sample project','Inventory dashboard'],['Cancel','Cancel']]
};
const history=by('history'),entry=by('entry');
let ticket=0,loading=false,recording=false,allowSpeech=true,mic=null,model=null,modelPending=null;
let speaking=false,activeSound=null,level=0,playingID=0,replying=false;
const sayWelcome='Welcome to AURA. How can I help? I can book a discovery call, take a message or prepare a handoff.';

function message(s=''){by('voiceNotice').hidden=!s;txt('voiceNotice',s)}
function updateMic(){
 buttonLabel(by('voice'),recording||loading?'stop':'mic',recording?'Finish speaking':loading?'Cancel setup':speaking?'Interrupt':'Talk to AURA');
 by('voice').classList.toggle('active',recording||loading);
 by('voice').setAttribute('aria-pressed',String(recording||loading));
 txt('signalText',recording?'Listening':loading?'Preparing microphone':speaking?'AURA speaking':desk.actions.length?'Demo record ready':desk.proposal?'Awaiting confirmation':'Ready for your request');
}
function hush(){
 playingID++;
 if(activeSound){activeSound.pause();activeSound.removeAttribute('src');activeSound.load();activeSound=null}

 speaking=false;updateMic();
}
function speak(line,key,manual=false){
 if(!allowSpeech&&!manual)return;
 hush();const id=playingID;
 const end=()=>{if(id===playingID){speaking=false;updateMic();if(!recording&&!loading)txt('hint',hintDefault)}};
 const fail=()=>{if(id===playingID){end();message('Sound is unavailable. The complete reply is in the conversation.')}};
 const playClip=()=>{
  const el=new Audio('/speech/'+key+'.mp3?v=neural1');activeSound=el;
  el.onended=end;el.onerror=fail;
  el.play().catch(fail);
 };
 speaking=true;updateMic();
 txt('hint','Speak or type to interrupt the reply.');
 playClip();
}
function bubble(role,line,key){
 const div=document.createElement('div');div.className='turn '+role;
 if(role==='notice'){div.textContent=line}
 else{
  const title=document.createElement('div');title.className='speaker';title.textContent=role==='customer'?'You':'AURA';
  if(role==='desk'){
   const button=document.createElement('button');button.type='button';button.className='replay';button.title='Play this reply';
   button.setAttribute('aria-label','Play this reply');button.innerHTML='<svg><use href="#sound"></use></svg>';
   button.addEventListener('click',()=>{stopMic();speak(line,key,true)});title.append(button);
  }
  const p=document.createElement('p');p.textContent=line;div.append(title,p);
 }
 history.append(div);history.scrollTop=history.scrollHeight;
}
function choices(){
 const stage=desk.session.brainState.stage;
 let list=opts[stage]||opts.start;
 if(stage==='booking')list=opts[desk.session.brainState.pendingField]||opts.when;
 if(stage==='booking_confirm'){
  const revised=desk.proposal?.time==='11:00 AM';
  list=[[revised?'Confirm 11 AM':'Make it 11 AM',revised?'Yes, confirm it.':'Actually, make it 11 AM instead.'],revised?['Change to 10 AM','Make it 10 AM instead.']:['Confirm booking','Yes, confirm it.'],['Cancel','Cancel']];
 }else if(stage==='message_name')list=opts.name;
 else if(stage==='intent'&&desk.actions.length)list=[['Start over',null],...opts.start.slice(1)];
 else if(stage==='intent'&&desk.transcript.length)list=[opts.start[0],...opts.start.slice(2)];
 by('choices').replaceChildren();
 for(const [title,line]of list){
  const b=document.createElement('button');b.textContent=title;b.type='button';
  b.addEventListener('click',()=>line===null?reset():send(line));by('choices').append(b);
 }
}
const datestr=day=>new Date(day+'T12:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Dubai'});
function render(){
 const v=desk.session.brainState,proposal=desk.proposal;
 const count=desk.actions.filter(a=>a.type==='booking').length;
 const recent=desk.actions.at(-1);
 by('receipt').hidden=!recent;
 let label='Front desk',status='Ready',headline='',when='Sunday to Thursday · Gulf Time',note='Nothing is booked until you say yes.';
 let facts=['Service','To be chosen','Duration','30 minutes','Confirmed bookings',count];
 if(v.stage==='booking_confirm'&&proposal){
  label='Proposed appointment';status=desk.previous?'Revised':'Proposed';headline=proposal.time;
  when=datestr(proposal.date)+' · Gulf Time';facts[1]=proposal.service;
  note=(desk.previous?'Changed from '+desk.previous+'. ':'')+'Check the time, then confirm or change it.';
 }else if(v.stage==='booking'){
  label='Booking request';headline='Details needed';status='In progress';
  facts[1]=v.slots.service?.label||'To be chosen';note='Choose a service, a name and an available time.';
 }else if(v.stage!=='intent'){
  label='Current request';status='In progress';headline=v.stage.startsWith('message')?'Take a note':v.stage==='status_project'?'Project status':'Team handoff';note='A summary will be created in this browser only.';
 }else if(recent){
  const names={handoff:'Handoff brief',message:'Message',booking:'Appointment',status_request:'Status request'};
  label='Demo record';status=recent.type==='booking'?'Confirmed':'Saved';headline=recent.type==='booking'?(proposal?.time||recent.data.time):names[recent.type];
  when=recent.type==='booking'?datestr(recent.data.date)+' · Gulf Time':'In this browser only';
  facts=[recent.type==='booking'?'Service':'Type',recent.type==='booking'?recent.data.service:names[recent.type],'Reference',recent.ref,'Confirmed bookings',count];
  note=recent.type==='booking'?((desk.previous?'Updated from '+desk.previous+'. ':'')+'One demo booking saved. No calendar invitation or text was sent.'):recent.data.reason||recent.data.body||recent.data.project||recent.summary;
 }
 txt('queue',label);txt('status',status);txt('when',when);txt('note',note);
 if(headline)txt('time',headline);else by('time').innerHTML='Open for <i>requests</i>';
 ['l1','value1','l2','value2','l3','value3'].forEach((id,i)=>txt(id,facts[i]));
 choices();updateMic();
}
function replyKey(msg,answer){
 if(answer.action){
  if(answer.action.type!=='booking')return 'saved';
  return answer.action.data.time==='10:00'?'confirmed-ten':answer.action.data.time==='11:00'?'confirmed-eleven':'confirmed'
 }
 if(/already saved|already confirmed/i.test(answer.text))return 'duplicate';
 if(/outside.*booking window/i.test(answer.text))return 'later';
 if(/outside.*week/i.test(answer.text))return 'workdays';
 if(/I have not booked|haven’t booked/i.test(answer.text))return 'decline';
 if(/Before I save|Shall I book/i.test(answer.text))return 'unconfirmed';
 if(/cancel/i.test(answer.text))return 'cancel';
 if(answer.stage==='booking_confirm'){
   const base=desk.proposal?.time==='10:00 AM'?'ten':desk.proposal?.time==='11:00 AM'?'eleven':'readback';
   return /^Changed/.test(answer.text)&&base!=='readback'?'revised-'+base:base
 }
 if(answer.stage==='booking')return answer.pending||'when';
 if(answer.stage==='handoff_reason')return 'handoff';
 if(answer.stage==='message_name')return 'name';
 if(answer.stage==='message_body')return 'message';
 if(answer.stage==='message_confirm')return 'confirm-message';
 if(answer.stage==='status_project')return 'status';
 if(/hours|open/i.test(msg))return 'hours';
 if(/based in Dubai/i.test(answer.text))return 'location';
 if(/price|pricing|cost|quote|budget/i.test(msg))return 'pricing';
 if(/works across/i.test(answer.text))return 'services';
 if(/Thank.*trying/i.test(answer.text))return 'bye';
 return 'help';
}
function interrupt(){
 if(!speaking)return;
 hush();desk.interrupts++;bubble('notice','Readback interrupted. Listening for your change.');
}
async function send(line){
 if(replying||!line.trim())return;
 interrupt();stopMic();message();replying=true;entry.value='';by('sendBtn').disabled=true;
 bubble('customer',line);const id=ticket;
 try{
  const answer=await desk.send(line);
  if(id!==ticket||!answer)return;
  const key=replyKey(line,answer);
  bubble('desk',answer.text,key);
  render();speak(answer.text,key);
 }catch(e){message('That request couldn’t be processed. Please try the quick replies.')}
 finally{replying=false;history.scrollTop=history.scrollHeight}
}
function reset(){
 stopMic();hush();message();desk.reset();history.replaceChildren();entry.value='';by('sendBtn').disabled=true;
 bubble('desk',sayWelcome,'welcome');txt('hint',hintDefault);render();
}
by('receipt').addEventListener('click',()=>{
 const body=JSON.stringify({mode:'Browser demo',externalActions:false,records:desk.actions},null,2);
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type:'application/json'}));a.download='AURA-demo-record.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
});
by('reset').onclick=reset;
by('speak').onclick=()=>{
 allowSpeech=!allowSpeech;by('speak').setAttribute('aria-pressed',String(allowSpeech));buttonLabel(by('speak'),allowSpeech?'sound':'muted',allowSpeech?'Voice on':'Voice off');
 if(!allowSpeech){hush();txt('hint',hintDefault)}else{message();if(!recording){const b=history.querySelectorAll('button.replay');b[b.length-1]?.click()}}
};
by('form').addEventListener('submit',e=>{e.preventDefault();send(entry.value)});
entry.addEventListener('input',()=>{by('sendBtn').disabled=!entry.value.trim();if(recording||loading)stopMic();});
function recognizerModel(){
 if(model)return Promise.resolve(model);
 if(modelPending)return modelPending;
 modelPending=new Promise((resolve,reject)=>{
  const scr=document.createElement('script');scr.src='/speech/vosk.js';
  const ready=async()=>{
   try{const m=await window.Vosk.createModel(new URL('/speech/english-015.tar.gz',location.origin).href,-1);model=m;resolve(m)}
   catch(e){reject(e)}
  };
  if(window.Vosk)ready();
  else{scr.onload=ready;scr.onerror=reject;document.head.append(scr)}
 }).catch(e=>{modelPending=null;throw e});
 return modelPending;
}
function stopMic(){
 ++ticket;
 if(mic){
  const c=mic;mic=null;clearTimeout(c.timeout);clearTimeout(c.finalizer);
  c.stream?.getTracks().forEach(track=>track.stop());
  try{c.source?.disconnect();c.capture?.disconnect();c.rec?.remove()}catch{}
  if(c.context&&c.context.state!=='closed')c.context.close().catch(()=>{});
 }
 by('entry').placeholder='Type a request…';level=0;loading=false;recording=false;updateMic();txt('hint',hintDefault)
}
function finishMic(){
 if(!mic||!recording)return;
 const owner=mic;owner.inputClosed=true;owner.stream.getTracks().forEach(t=>t.stop());
 owner.rec.retrieveFinalResult();txt('hint','Reading your words…');
 owner.finalizer=setTimeout(()=>{
  if(owner!==mic)return;
  const line=owner.partial?.trim();stopMic();
  if(line)send(line);else message('I didn’t hear a request. Try again, or type below.');
 },800);
}
async function startListening(){
 if(recording)return finishMic();
 if(loading)return stopMic();
 interrupt();message();stopMic();
 if(!navigator.mediaDevices?.getUserMedia||!(window.AudioContext||window.webkitAudioContext)){
  message('Voice input needs a microphone and a compatible browser. Type here, or open this page in Chrome or Edge.');return;
 }
 const slot={partial:'',inputClosed:false};mic=slot;loading=true;updateMic();
 const token=ticket;
 try{
  slot.context=new (window.AudioContext||window.webkitAudioContext)({sampleRate:16000});
  const start=slot.context.resume();
  txt('hint',model?'Opening microphone…':'Preparing English voice input (40 MB on first use). You can still type.');
  const ready=await Promise.race([recognizerModel(),new Promise((_,rej)=>setTimeout(()=>rej(new Error('model-timeout')),55000))]);
  if(ticket!==token)return;
  await start;
  txt('hint','Allow microphone access to speak.');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1,autoGainControl:true},video:false});
  if(ticket!==token){stream.getTracks().forEach(t=>t.stop());return}
  slot.stream=stream;
  const context=slot.context;const r=slot.rec=new ready.KaldiRecognizer(context.sampleRate);
  const result=line=>{if(slot!==mic||!line.trim())return;stopMic();send(line.trim().replace(/\b(ten|eleven) (?:him|a m|a em)\b/ig,'$1 AM'))};
  r.on('partialresult',e=>{
   if(slot!==mic||!e.result?.partial)return;slot.partial=e.result.partial;
   txt('hint','“'+slot.partial.slice(-92)+'”');
  });
  r.on('result',e=>{if(slot!==mic)return;const line=e.result?.text?.trim();if(line)result(line);else if(slot.inputClosed&&slot.partial)result(slot.partial)});
  r.on('error',()=>{if(mic===slot){stopMic();message('Voice recognition paused. Please try again or type.')}});
  const onAudio=chunk=>{
   if(slot!==mic||slot.inputClosed)return;
   level=Math.max(.02,Math.min(1,Math.sqrt(chunk.reduce((sum,x)=>sum+x*x,0)/chunk.length)*12));
   r.acceptWaveformFloat(chunk,context.sampleRate);
  };
  if(context.audioWorklet){
   await context.audioWorklet.addModule('/speech/microphone.js');
   if(ticket!==token)return;
   slot.capture=new AudioWorkletNode(context,'aura-desk-mic');
   slot.capture.port.onmessage=e=>onAudio(e.data);
  }else{
   slot.capture=context.createScriptProcessor(2048,1,1);
   slot.capture.onaudioprocess=e=>onAudio(e.inputBuffer.getChannelData(0));
  }
  slot.source=context.createMediaStreamSource(stream);slot.source.connect(slot.capture);slot.capture.connect(context.destination);
  loading=false;recording=true;updateMic();
  txt('hint','Listening. Pause to send, or tap Finish speaking.');
  slot.timeout=setTimeout(()=>{if(slot===mic)finishMic()},18000);
 }catch(error){
  if(ticket!==token)return;
  stopMic();
  const why={NotAllowedError:'Microphone permission was declined. Allow it in your site settings, or type a reply.',NotFoundError:'No microphone was found. Connect one, or use the text box.',NotReadableError:'The microphone is busy. Close other apps using it or type a reply.'};
  message(why[error?.name]||'Voice input couldn’t start. Try again in Chrome or Edge, or use text.');
 }
}
by('voice').onclick=startListening;
if(window.ResizeObserver){
 const follow=new ResizeObserver(()=>{history.scrollTop=history.scrollHeight});follow.observe(history)
}
window.addEventListener('pagehide',()=>{hush();stopMic();model?.terminate();model=null;modelPending=null});
document.addEventListener('visibilitychange',()=>{if(document.hidden){hush();stopMic()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){stopMic();hush()}});
const canvas=by('signal'),pen=canvas.getContext('2d'),reduced=matchMedia('(prefers-reduced-motion: reduce)');
function wave(t){
 const w=canvas.clientWidth,h=canvas.clientHeight,s=Math.max(1,devicePixelRatio||1);
 if(w>0&&h>0){
  if(canvas.width!==Math.round(w*s)||canvas.height!==Math.round(h*s)){canvas.width=Math.round(w*s);canvas.height=Math.round(h*s)}
  pen.setTransform(s,0,0,s,0,0);pen.clearRect(0,0,w,h);pen.lineWidth=3.5;pen.lineCap='round';
  const time=reduced.matches?0:t*.0023;
  for(let x=3;x<w;x+=7){
   const f=x/w,mid=Math.sin(Math.PI*f)**1.5;
   let amp=recording?Math.max(.1,level):speaking?.9:.32;
   const pattern=.15+.85*Math.pow(.62*Math.sin(18*f-time*.83)+.38*Math.cos(48*f+time*1.5),2);
   const r=1.1+mid*pattern*amp*(h*.46);
   pen.strokeStyle=f>.64?'#dbffa9':'#78d3b6';pen.beginPath();pen.moveTo(x,h/2-r);pen.lineTo(x,h/2+r);pen.stroke()
  }
 }
 requestAnimationFrame(wave);
}
function clock(){txt('clock',new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Dubai'})+' GST')}
reset();clock();setInterval(clock,30000);requestAnimationFrame(wave);

