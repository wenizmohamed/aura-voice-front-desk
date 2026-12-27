'use strict';
const DemoBrain = require('../src/brain/demoBrain');
const business = require('../src/business');
const number = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
const normalize=txt=>txt.trim()
  .replace(/\b(ten|eleven|10|11)\s+(?:him|i am|a em|a m|a\.m\.|in the morning)\b/gi,(_,s)=>s+' AM')
  .replace(/\b(?:at |make it |make that |change (?:it|that) to |actually |^)(?:eleven|11)(?:\s+(?:instead|please))?(?=[.?!,]?\s*$)/gi,' at 11 AM')
  .replace(/\b(?:book|reserve|schedule) (?:an? |my )?(?:ai|a i) (?:agent )?demo\b/gi,'book an AI agent demo')
  .replace(/\bbook and a i agent\b/gi,'book an AI agent')
  .replace(/\b(my name is|this is|i am|i'm)\s+([a-z][a-z'-]*(?:\s+[a-z][a-z'-]*)?)\s+(?=(?:book|schedule|reserve|please|i need|i want|next monday)\b)/gi,'$1 $2. ').replace(/[’]/g,"'").replace(/\ba\s+i\s+agents?\b/ig,'AI agent').replace(/\b(?:an? |the )?(?:ay|a)[ -]?eye\b/ig,'AI')
  .replace(/\b(?:a\.?\s*m\.?|am)\b(?=\s|$)/ig,v=>v.replace(/[ .]/g,''))
  .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?=\s*(?:a\.?\s*m\b|p\.?\s*m\b|o'clock|thirty))/gi,(_,s)=>''+number[s.toLowerCase()])
  .replace(/\b(\d+)\s+thirty\b/ig,'$1:30')
  .replace(/\b(?:make (?:it|that)|change (?:it|that) to|switch to|at|instead at|actually|sorry,?)\s+(ten|eleven)(?=\s*(?:please|instead|[.!,]|$))/ig,(_,s)=>'at '+number[s.toLowerCase()]+' AM')
  .replace(/^(ten|eleven)(?=\s*(?:please|instead|[.!,]|$))/i,(_,s)=>''+number[s.toLowerCase()]+' AM')
  .replace(/\b(sam reed|sam read|sam reid) (?:i |book |please |can |schedule |next |for )/gi,m=>m.replace(/^(sam (?:reed|read|reid)) /i,'Sam Reed. '))
  .replace(/\b(with|for) (?:an? )?ai demo\b/ig,'$1 an AI agent demo')
  .replace(/\b(?:an? )?(?:a i|ai)\s+(?:demo|consultation)\b/ig,'AI agent demo')
  .replace(/\b(?:discovery call|appointment|meeting) (?:for|with) (?:me|myself)\b/gi,'discovery call');
function exactTime(t) {
 if(!t)return '';
 return (t.h%12||12)+':'+String(t.min).padStart(2,'0')+(t.h>=12?' PM':' AM');
}
function dayCode(d) {
 return d ? [d.y,String(d.m).padStart(2,'0'),String(d.d).padStart(2,'0')].join('-') : '';
}
function titleName(name){return name.replace(/\b[a-z]/g,x=>x.toUpperCase())}
class Desk {
 constructor(){this.reset()}
 reset(){
  this.actions=[];this.transcript=[];this.proposal=null;this.previous='';this.interrupts=0;this.history=[];
  const store={addAction:(_sid,type,summary,data)=>{
    const counts=this.actions.filter(a=>a.type===type).length+1;
    const ref=({booking:'BK',message:'MSG',handoff:'HO',status_request:'ST',sms_preview:'DRAFT'}[type]||'ACT')+'-'+String(counts).padStart(4,'0');
    const item={type,ref,summary,data:{...data}};delete item.data.callerPhone;delete item.data.callbackNumber;
    this.actions.push(item);return item;
  }};
  this.brain=new DemoBrain(store);
  this.session={brainState:this.brain.newState(),from:'Browser visitor',callSid:'Browser session',turns:this.transcript,carrierCapture:true};
 }
 async send(raw){
  const u=String(raw||'').trim().slice(0,360);if(!u)return;
  const st=this.session.brainState;
  const oldStage=st.stage,oldCount=this.actions.length;
  const old=this.proposal;
  let str=normalize(u);
  if(oldStage==='message_confirm'&&/^(?:no|rewrite|change it)/i.test(str))str='no';
  if(oldStage==='booking_confirm'&&/^(?:confirm|yes|go ahead|book it)[.! ]*$/i.test(str))str='yes book it';
  if(oldStage==='intent'&&/^(?:what|which) services/i.test(str))str='services';
  const negative=/\b(do not|don't|no|stop|cancel|not yet|never mind|nope)\b/i;
  const correction=/\b(?:10|11|ten|eleven|\d{1,2}:\d\d|(?:sun|mon|tues|wednes|thurs|fri|satur)day|tomorrow)\b/i;
  if (oldStage==='booking_confirm' && !correction.test(str)&&negative.test(str))str='cancel';
  if (oldStage==='booking_confirm' && !correction.test(str) && /^\s*(?:yes|confirm|book it|go ahead|please book|that works|yep|okay|ok|correct)/i.test(str) && !negative.test(str))str='yes book it';
  if(oldStage==='booking_confirm' && correction.test(str) && /\b(10|11)\b/.test(str))str=str.replace(/\b(?:right|yes|book it|okay|ok|confirm|correct)\b/gi,'');
  if(oldStage==='intent' && /^(?:make (?:it|that)|change (?:it|that) to|instead|at)\s/i.test(u) && this.actions.some(x=>x.type==='booking')){
    const text='The last demo booking is already confirmed. Reset the conversation to try a different time.';
    this.transcript.push({role:'caller',text:u},{role:'agent',text});return {text};
  }
  if(oldStage==='intent' && /\b(?:what are your hours|opening hours|when are you open|what time do you open|working hours)\b/i.test(u))str='opening hours';
  if(oldStage==='intent' && /^\s*(?:book|schedule)\b/i.test(str)&&/\b(?:AI|a i)\b/i.test(str)&&!/\b(?:agent|automation)\b/i.test(str))str='AI agent. '+str;
  this.transcript.push({role:'caller',text:u});
  let result=await this.brain.reply(this.session,str);
  let text=result.text;
  const newActions=this.actions.slice(oldCount);
  const action=newActions.find(a=>a.type!=='sms_preview');
  if(st.stage==='booking_confirm'){
   const a=st.slots;
   const next={name:a.callerName,service:a.service.label,date:dayCode(a.day),time:exactTime(a.time)};
   if(old && old.time!==next.time)this.previous=old.time;
   this.proposal=next;
   if(old && old.time!==next.time)text='Changed to '+next.time+' Gulf Time. Shall I confirm this booking?';
   else text='I have '+next.name+' for a 30-minute call about '+next.service+' on '+new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'}).format(new Date(next.date+'T12:00Z'))+' at '+next.time+' Gulf Time. Shall I confirm?';
  }else if(action?.type==='booking'){
   text='Confirmed in this demo for '+(old?.time||action.data.time)+' Gulf Time. Your reference is '+action.ref+'.';
  }else if(action?.type==='handoff'){
   text='I saved a handoff summary in this demo. The reference is '+action.ref+'.';
  }else if(action?.type==='message'){
   text='I saved your message in this demo. The reference is '+action.ref+'.';
  }else if(action?.type==='status_request'){
   text='Status request saved in this demo. Reference '+action.ref+'.';
  }else if(st.stage==='handoff_reason'){
   text='What should the team know about your request? I’ll prepare a handoff summary here.';
  }else if(st.stage==='message_name'){
   text='Of course. What name should I put on the message?';
  }else if(st.stage==='message_confirm'){
   text='The message reads “'+(st.slots.message||st.slots.messageBody||st.slots.body||u)+'”. Save it in this demo?';
  }else if(st.stage==='intent'&&oldStage!=='intent'&&!action){
   this.proposal=null;this.previous='';text='Request cancelled. No new record was created.';
  }else if(st.stage==='intent'&&/^\s*(yes|confirm|book it|ok|okay)\W*$/i.test(u)&&this.actions.length){
   text='Your last demo record is already saved. I haven’t created another one.';
  }
  if(st.stage==='intent'&&oldStage==='intent' && /\b(?:open|hours)\b/i.test(u)&& !newActions.length) text='The studio is open Sunday to Thursday, from 9 AM to 6 PM Gulf Time. The last booking starts at 5 PM.';
  if(st.stage==='booking_confirm'&&/^(?:repeat|say that again)/i.test(u))text=desk.session.brainState.lastReply;
  if(result.endCall)text='Thanks for trying AURA Voice Front Desk. You can start another request whenever you like.';
  this.transcript.push({role:'agent',text});this.session.brainState.lastReply=text;
  this.history.push({stage:st.stage,previous:oldStage,ref:action?.ref||null});
  return {text,action,stage:st.stage,pending:st.pendingField};
 }
}
module.exports={Desk,normalize,business};
