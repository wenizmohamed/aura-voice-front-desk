"""Run the approved incoming Voice Front Desk capture. No outbound call function exists here."""
from __future__ import annotations
import argparse,base64,datetime,getpass,hashlib,json,os,re,secrets,shutil,subprocess,sys,time
from pathlib import Path
import requests,win32cred,win32crypt
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
OUT=ROOT.parent
ENDPOINT='https://aura-voice-front-desk.vercel.app'
CRED='AURA/DevpostVoiceFrontDesk/'
CACHE=Path(os.environ['LOCALAPPDATA'])/'AURA'/'VoiceFrontDesk'
if __name__=='__main__':sys.modules['capture']=sys.modules[__name__]
class Halt(Exception):pass
def require(result,why):
 if not result:raise Halt(why)
def secret(label):
 try:
  obj=win32cred.CredRead(CRED+label,win32cred.CRED_TYPE_GENERIC,0)
 except Exception:raise Halt('The '+label+' connection is not available to this Windows user.') from None
 b=obj['CredentialBlob'];return obj['UserName'],(b.decode('utf-16-le') if isinstance(b,bytes)else b)
def seal(path,value):
 path.parent.mkdir(parents=True,exist_ok=True)
 data=json.dumps(value,ensure_ascii=False,separators=(',',':')).encode()
 protected=win32crypt.CryptProtectData(data,'AURA Voice Front Desk',None,None,None,0)
 tmp=path.with_suffix('.writing');tmp.write_bytes(protected);tmp.replace(path)
def unseal(path):return json.loads(win32crypt.CryptUnprotectData(path.read_bytes(),None,None,None,0)[1])
def http(method,url,**kwargs):
 try:return requests.request(method,url,allow_redirects=False,timeout=kwargs.pop('timeout',22),**kwargs)
 except requests.RequestException:raise Halt('Network connection failed. No outbound call will be placed.')from None
class Client:
 def __init__(self):
  self.sid,self.auth=secret('Twilio');self.op=secret('CaptureOperator')[1]
  require(bool(re.fullmatch('AC[0-9a-fA-F]{32}',self.sid)),'Twilio profile is incomplete.')
  self.url='https://api.twilio.com/2010-04-01/Accounts/'+self.sid
 def twilio(self,resource,**params):
  require(resource==''or bool(re.fullmatch(r'/(IncomingPhoneNumbers|OutgoingCallerIds|Calls/CA[0-9a-fA-F]{32}|Messages/(?:SM|MM)[0-9a-fA-F]{32})',resource)),'Unexpected resource')
  r=http('GET',self.url+resource+'.json',auth=(self.sid,self.auth),params=params)
  require(r.status_code==200,'Twilio identity or record check failed. HTTP '+str(r.status_code))
  return r.json()
 def ops(self,resource,take=None,body=None,timeout=20):
  require(resource in ('arm','status','view','capture','release'),'Invalid operator route.')
  headers={'Authorization':'Bearer '+self.op}
  if take:headers['x-take-id']=take
  r=http('POST'if body is not None else'GET',ENDPOINT+'/ops/'+resource,json=body,headers=headers,timeout=timeout)
  if resource=='capture' and r.status_code==409:return None
  require(r.status_code in [200,204],'Operator request '+resource+' returned HTTP '+str(r.status_code)+'. No automatic retry of a reservation or text.')
  return r.json()if r.status_code==200 else {}
 def preflight(self):
  for program in ('ffmpeg','ffprobe'):
   require(bool(shutil.which(program)),program+' is not on PATH.')
  a=self.twilio('');phones=self.twilio('/IncomingPhoneNumbers',PageSize=100)['incoming_phone_numbers']
  online=self.ops('status')
  voice=http('GET',ENDPOINT+'/voice')
  require(voice.status_code==200 and 'wss://aura-voice-front-desk.vercel.app/relay' in voice.text and 'interruptible="speech"' in voice.text,'The public voice endpoint did not return the expected TwiML.')
  require(a.get('sid')==self.sid and a['status']=='active'and online['active'],'Account inactive.')
  require(online.get('base')==ENDPOINT and online.get('outboundVoice') is False,'Voice service or callback origin mismatch.')
  require(online['count']==len(phones) and online['account'].lower()==a['type'].lower(),'Local and hosted account records disagree.')
  print('Service online. Twilio account type %s. Incoming numbers %d.'%(a['type'],len(phones)),flush=True)
  require(a['type'].lower()!='trial','Twilio trial blocks ConversationRelay and Media Streams. A full account and a dedicated voice and SMS number are required. No call has started.')
  require(phones,'No incoming number is assigned to this account.')
  usable=[q for q in phones if q.get('capabilities',{}).get('voice') and q['capabilities'].get('sms') and not q.get('voice_application_sid') and q.get('voice_url')==ENDPOINT+'/voice' and q.get('voice_method')=='POST']
  require(usable and online['eligible']>0,'No voice and SMS line has the required POST webhook at '+ENDPOINT+'/voice.')
  require(len(usable)==1,'More than one matching phone number. Choose a dedicated line before arming.')
  return usable[0]['phone_number']
 def validate(self,raw,expected,phone,timeout=175):
  call=raw.get('callSid','');message=raw.get('messageSid','')
  require(bool(re.fullmatch('CA[0-9a-fA-F]{32}',call or'')) and bool(re.fullmatch('(?:SM|MM)[0-9a-fA-F]{32}',message or'')),'Missing carrier call or SMS ID. No final produced.')
  require(raw.get('connected') and raw.get('ended') and raw.get('mediaAt') and raw.get('firstTen') and raw.get('corrected'),'A complete 10 AM to 11 AM correction was not observed.')
  require(set(raw.get('tracks',[]))=={'inbound','outbound'} and raw.get('media'),'The signed media stream did not capture both tracks.')
  require(raw.get('interruptions',0)>=1 and any(v['type']=='interrupt'and v.get('bargeInSpeech') for v in raw['events']),'Missing mid-sentence interruption event.')
  start=raw['started']
  trail=[(e['type'],e.get('text','')) for e in raw['events']]
  require(any(kind=='caller' and re.search(r'\b(?:ten|10)\b',v,re.I) for kind,v in trail),'No ten o clock request was captured.')
  require(any(kind=='caller' and re.search(r'\b(?:eleven|11)\b',v,re.I) for kind,v in trail),'No eleven o clock correction was captured.')
  require(raw.get('actions')==1 and (raw.get('booking')or{}).get('time')=='11:00','Expected one confirmed booking at 11:00.')
  require(len([o for o in raw['events'] if o['type']=='consent'])==1,'One explicit message request is required.')
  expire=time.monotonic()+timeout
  while True:
   c=self.twilio('/Calls/'+call);m=self.twilio('/Messages/'+message)
   require(c['account_sid']==m['account_sid']==self.sid and c['sid']==call and m['sid']==message,'The provider records are not on the configured account.')
   require(c.get('direction')=='inbound' and c.get('from')==m.get('to')==expected and c.get('to')==m.get('from')==phone,'The receipt is not linked to this inbound caller.')
   body=m.get('body')or''
   require(raw['booking']['ref'] in body and '11:00' in body and raw['booking']['date'] in body,'The receipt does not match the corrected booking.')
   require(c.get('status')not in ('failed','busy','canceled','no-answer') and m.get('status')not in ('failed','undelivered','canceled'),'The carrier did not complete the call or message. No retry or extra message was sent.')
   if c.get('status')=='completed' and m.get('status')=='delivered':break
   require(time.monotonic()<expire,'Waiting for carrier completion. Run the same command later to recheck this take. It will not place another call or send a text.')
   time.sleep(4)
  from email.utils import parsedate_to_datetime
  for remote in [c['start_time'],m['date_created']]:
   require(abs(parsedate_to_datetime(remote).timestamp()-raw['started']/1000)<165,'The carrier timestamps do not belong to this take.')
  require(int(c.get('duration')or 0)>0,'The carrier returned no call duration.')
  raw['sms']={'status':'delivered','tail':message[-6:],'at':raw['sms'].get('at')}
  return {'call':'completed','call_tail':call[-6:],'sms':'delivered','message_tail':message[-6:],'seconds':int(c['duration']),'to':phone,'provider':'Twilio','booking':raw['booking'],'verified_utc':datetime.datetime.now(datetime.timezone.utc).isoformat()}
def public_state(s):
 return {k:s[k]for k in ('connected','started','ended','firstTen','corrected','interruptions','actions','sms','booking','events')if k in s}
def authorized_caller():
 f=CACHE/'caller.dpapi'
 if f.exists():return unseal(f)['expected']
 number=os.getenv('AURA_CALLER_NUMBER','').strip()
 if not number:
  print('One-time setup. Use the mobile YOU will call from. The only SMS recipient is this same mobile, after your opt-in.')
  number=getpass.getpass('Your calling mobile in +country format (hidden): ').strip()
 require(bool(re.fullmatch(r'\+[1-9]\d{7,14}',number)),'Use international format and include the plus sign.')
 seal(f,{'expected':number});return number
def camera(client,phone,expected,session_dir):
 require(phone!=expected,'The calling mobile must differ from the desk line.')
 rec=session_dir/'recording';rec.mkdir(parents=True,exist_ok=True)
 with sync_playwright()as pw:
  b=pw.chromium.launch(headless=True,chromium_sandbox=True,args=['--disable-background-networking','--disable-extensions','--mute-audio'])
  ctx=b.new_context(viewport={'width':1920,'height':1080},record_video_dir=str(rec),record_video_size={'width':1920,'height':1080},service_workers='block')
  try:
   pg=ctx.new_page();pg.goto((ROOT/'operator.html').as_uri());pg.evaluate('document.fonts.ready')
   require(pg.evaluate("typeof window.updateSession === 'function'"),'Dashboard was not ready.')
   import final_edit
   require(all((ROOT/'Audio'/n).exists() for n in ['lines.json','instrumental.wav']+[str(i).zfill(2)+'.wav' for i in range(1,9)]),'The audio kit is incomplete.')
   print('Only this one incoming call will be recorded. By calling, you consent to capturing your voice for this demo.',flush=True)
   print('The optional confirmation is an SMS to your calling mobile, only after you ask for it.',flush=True)
   take=client.ops('arm',body={'phone':phone,'expected':expected,'oneCall':True,'smsLimit':1})['id']
   seal(session_dir/'session.dpapi',dict(take=take,expected=expected,phone=phone))
   print('\nREADY. Dial '+phone+' from your chosen mobile. Aim for 45 seconds.\n'
       '1. Say "This is Sam Reed. Book an AI agent demo next Monday at ten AM."\n'
       '2. Interrupt the readback while the desk is speaking. Say "Sorry, make it eleven AM instead."\n'
       '3. After you hear eleven, say "Yes, book it. Please text me the confirmation."\n'
       '4. Listen for the booking reference. End the call. Leave this window open.\n'
       'Use only a demo name. Do not read a phone number or private information aloud.\n',flush=True)
   deadline=time.monotonic()+600;sync=None;lag=0;first=None;last=None
   while time.monotonic()<deadline:
    try:status=client.ops('view',take,timeout=10)
    except Halt:
     time.sleep(.6);continue
    if status.get('started')and first is None:
     first=time.monotonic();deadline=first+135
     print('Incoming call matched. Capturing the dashboard and both Twilio tracks.',flush=True)
    pg.evaluate('data=>window.updateSession(data)',public_state(status))
    if first and status.get('ended'):
     last=time.monotonic();break
    pg.wait_for_timeout(380 if first else 970)
   if not first:
    try:client.ops('release',take,{})
    except Halt:pass
    seal(session_dir/'expired.dpapi',{'reason':'No inbound call'})
    raise Halt('No matching inbound call in ten minutes. The recorder has disarmed.')
   require(last is not None,'No end event. The take is held for review.')
   pg.wait_for_timeout(420)
   finished=time.monotonic()
   clip=pg.video
  finally:
   ctx.close();b.close()
  path=clip.path()
 require(path.exists()and path.stat().st_size>3000,'No browser recording available.')
 from final_edit import probe
 probe_data=probe(path);duration=float(probe_data['format']['duration'])
 require(probe_data['streams'][0]['width']==1920 and probe_data['streams'][0]['height']==1080,'Unexpected dashboard size.')
 offset=max(0,duration-(finished-first))
 print('Captured 1920x1080. Collecting the signed audio and SMS result.',flush=True)
 seal(session_dir/'video.dpapi',dict(source=str(path),offset=offset))
 data=None
 for _ in range(20):
  data=client.ops('capture',take,timeout=18)
  if data:break
  time.sleep(1.2)
 require(data and data.get('id')==take,'Twilio audio was not available for the matching take.')
 packet=dict(take=take,expected=expected,phone=phone,source=str(path),offset=offset,raw=data)
 seal(session_dir/'capture.dpapi',packet)
 return packet
def progress(client,session_dir):
 protected=session_dir/'capture.dpapi'
 require(protected.exists(),'This take has no completed carrier session. It was not published.')
 packet=unseal(protected);raw=packet['raw']
 if not raw.get('messageSid'):
  fresh=client.ops('capture',packet['take'])
  if fresh and fresh.get('callSid')==raw.get('callSid'):
   packet['raw']=raw=fresh;seal(protected,packet)
 evidence=client.validate(raw,packet['expected'],packet['phone'])
 print('Twilio confirmed a completed inbound call and delivered the one matching SMS. Rendering.',flush=True)
 from final_edit import render
 result=render(packet,evidence,OUT,session_dir)
 if result:
  seal(session_dir/'complete.dpapi',dict(result=str(result),digest=hashlib.sha256(result.read_bytes()).hexdigest()))
  try:client.ops('release',packet['take'],{})
  except Halt:print('The output was saved. The protected remote session is still pending cleanup.')
  print('Review',result,flush=True)
def main():
 cli=argparse.ArgumentParser();cli.add_argument('--check',action='store_true');cli.add_argument('--caller',action='store_true');args=cli.parse_args()
 client=Client()
 if not args.check and not args.caller:
  for folder in sorted(CACHE.glob('take-*'),reverse=True):
   if (folder/'complete.dpapi').exists():
    record=unseal(folder/'complete.dpapi');result=Path(record['result'])
    if result.exists()and hashlib.sha256(result.read_bytes()).hexdigest()==record['digest']:
     print('This one-call capture already produced',result);return
    raise Halt('The prior output was moved or changed. A second call will not be armed automatically.')
   if (folder/'capture.dpapi').exists():
    print('Checking the previous take. No additional call or SMS.');progress(client,folder);return
   if (folder/'session.dpapi').exists() and not (folder/'expired.dpapi').exists():
    previous=unseal(folder/'session.dpapi')
    require((folder/'video.dpapi').exists(),'The last take was interrupted. Inspect the original session before recording again.')
    packet=client.ops('capture',previous['take'])
    require(packet and packet.get('id')==previous['take'],'Waiting for the previous call recording. No new call or text.')
    seal(folder/'capture.dpapi',{**previous,**unseal(folder/'video.dpapi'),'raw':packet})
    progress(client,folder);return
 phone=client.preflight()
 if args.check:print('Line and webhook verified. No recording was started.');return
 if args.caller:
  requested=getpass.getpass('Calling mobile in international format (hidden): ').strip()
  require(bool(re.fullmatch(r'\+[1-9]\d{7,14}',requested))and requested!=phone,'Invalid calling mobile.')
  seal(CACHE/'caller.dpapi',{'expected':requested});return
 expected=authorized_caller();require(phone!=expected,'Select a different calling mobile.')
 folder=CACHE/('take-'+str(int(time.time()))+'-'+secrets.token_hex(3));folder.mkdir(parents=True)
 camera(client,phone,expected,folder);progress(client,folder)
if __name__=='__main__':
 try:main()
 except Halt as exc:print('\nCapture paused. '+str(exc));sys.exit(3)
 except KeyboardInterrupt:print('Capture cancelled. No automatic call or message will be made.');sys.exit(2)
 except Exception as exc:print('Capture could not finish. '+type(exc).__name__+'. The original files were preserved.');sys.exit(1)
