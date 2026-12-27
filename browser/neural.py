"""Generate the browser recording pack from the local Kokoro-FastAPI container. Never use desktop TTS."""
from pathlib import Path
import datetime,sys,json,subprocess as sp,hashlib,requests
from concurrent.futures import ThreadPoolExecutor
base='http://127.0.0.1:18689'
dest=Path('public/speech')
scratch=Path('../../browser-demo/neural');scratch.mkdir(exist_ok=True,parents=True)
lines={
 'welcome':'Welcome to Aura. How can I help? I can book a discovery call, take a message, or prepare a handoff.',
 'ten':'I have a thirty minute discovery call at ten A M, Gulf time. Would you like to change the time, or shall I confirm?',
 'eleven':'I have eleven A M, Gulf time. Shall I confirm this booking?',
 'confirmed':'Your appointment is confirmed in this demo. Your booking reference is on screen.',
 'name':'What name should I use?',
 'when':'Which day and time work for you? You can book Sunday to Thursday, from nine to five, Gulf time.',
 'service':'What would you like to discuss? For example, A I agents, mobile games, or an interactive experience.',
 'cancel':'I’ve cancelled that request. No new record was created.',
 'readback':'Please check the day and time on your screen. Shall I confirm?',
 'hours':'The studio is open from nine A M to six P M, Sunday to Thursday, Gulf time. The last booking starts at five.',
 'handoff':'What should the team know about your request? I’ll prepare a handoff summary here.',
 'message':'What message would you like to leave?',
 'confirm-message':'Please check your message. Shall I save it here in the demo?',
 'saved':'I’ve saved that in this demo. You can download the record from the front desk.',
 'help':'I can book a discovery call, take a message, or help with a handoff. What would you like me to do?',
 'updated':'I’ve updated the conversation. You can check the details on screen.',
 'confirmed-ten':'Confirmed in this demo for ten A M, Gulf time. Your reference is ready.',
 'confirmed-eleven':'Confirmed in this demo for eleven A M, Gulf time. Your reference is ready.',
 'revised-ten':'Changed to ten A M, Gulf time. Shall I confirm this booking?',
 'revised-eleven':'Changed to eleven A M, Gulf time. Shall I confirm this booking?',
 'duplicate':'Your last record is already saved. I haven’t created another one.',
 'location':'Our team is based in Dubai, in the United Arab Emirates, and works with clients worldwide.',
 'pricing':'Pricing depends on scope. The team can give you a quote after a discovery call.',
 'status':'Which company or project is the update for?',
 'services':'We work on game development, A I agents, automation, and immersive experiences. Would you like to book a discovery call?',
 'later':'That time is outside our booking hours. Please choose a time between nine A M and five P M, Gulf time.',
 'workdays':'Please choose a day from Sunday to Thursday, between nine and five, Gulf time.',
 'bye':'Thanks for trying Aura Voice Front Desk. You can start another request whenever you like.',
 'decline':'I haven’t booked anything. Is there something else I can help you with?',
 'unconfirmed':'Before I save the request, please confirm the details or tell me what to change.'
}
def checksum(f):return hashlib.sha256(f.read_bytes()).hexdigest()
def render(record):
 name,line=record
 payload={'model':'kokoro','voice':'af_heart','input':line,'response_format':'wav','speed':1.0,'stream':False}
 r=requests.post(base+'/v1/audio/speech',json=payload,timeout=100)
 if r.status_code!=200:raise ValueError([r.status_code,r.text[:130]])
 raw=scratch/(name+'.wav');raw.write_bytes(r.content)
 assert r.content[:4]==b'RIFF' and len(r.content)>15000,(name,r.content[:20])
 output=scratch/(name+'.mp3')
 sp.run(['ffmpeg','-v','error','-nostdin','-y','-i',raw,'-af','highpass=f=65,loudnorm=I=-16:TP=-1.6:LRA=9','-ar','24000','-ac','1','-c:a','libmp3lame','-b:a','96k',output],check=True)
 duration=float(sp.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',output]))
 assert .65<duration<18,duration
 print(name,round(duration,2),'s',flush=True)
 return {'name':name,'text':line,'seconds':duration,'sha256':checksum(output),'original_wav':checksum(raw)}
if __name__=='__main__':
 assert requests.get(base+'/health',timeout=10).json()['status']=='healthy'
 assert 'af_heart'in [e['id']if isinstance(e,dict)else e for e in requests.get(base+'/v1/audio/voices').json()['voices']]
 with ThreadPoolExecutor(2)as pool:records=list(pool.map(render,lines.items()))
 assert len(set(r['sha256']for r in records))==len(lines)
 assert not set(p.stem for p in dest.glob('*.mp3')).difference(lines)
 for r in records:
  path=dest/(r['name']+'.mp3');path.write_bytes((scratch/path.name).read_bytes())
  assert checksum(path)==r['sha256']
 report=dict(generator='Kokoro-FastAPI',model='kokoro',voice='af_heart',speed=1.0,utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),tracks=records)
 (scratch/'tracks.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf8')
 print('All neural tracks',len(records),flush=True)
