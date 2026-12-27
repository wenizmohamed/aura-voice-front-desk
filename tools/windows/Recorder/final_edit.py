"""Assemble the incoming call with an evidence-driven replay and a judge walkthrough."""
from film_tools import *
from bisect import bisect_right
from collections import defaultdict
import base64,shutil,time
from capture import require

HERE=Path(__file__).resolve().parent
AUDIO=HERE/'Audio'
FRAMES=3500
SECONDS=140
FPS=25
DARK='#162e28'
PAPER='#f7f4ed'
ORANGE='#ac4726'
MINT='#dbffa9'

def decode_media(raw):
 # Twilio provides timestamps relative to the start of this stream for each payload.
 # Reconstruct each direction at its own timestamps. Silence is the mu-law value 255.
 buffers={'inbound':bytearray(),'outbound':bytearray()}
 last={'inbound':-1,'outbound':-1}
 for item in raw['media']:
  track=item['track'];at=int(item['ms'])*8
  require(track in buffers and 0<=at<=960000 and at>=last[track],'Invalid or non-monotonic Media Streams timestamp.')
  data=base64.b64decode(item['data'],validate=True)
  require(0<len(data)<=16000,'Invalid media packet size.')
  end=at+len(data);buff=buffers[track]
  if len(buff)<end:buff.extend(b'\xff'*(end-len(buff)))
  buff[at:end]=data;last[track]=at
 audio=[]
 for name,buff in buffers.items():
  require(len(buff)>8000,'No usable '+name+' audio was recorded.')
  pcm=sp.run(['ffmpeg','-v','error','-f','mulaw','-ar','8000','-ac','1','-i','pipe:0','-ar',str(RATE),'-af','highpass=f=75,lowpass=f=3700','-ac','1','-f','f32le','pipe:1'],input=bytes(buff),capture_output=True,check=True)
  x=np.frombuffer(pcm.stdout,'<f4').copy()
  active=x[np.abs(x)>.011]
  require(len(active)>RATE*.18,'A voice track contains only silence. No final produced.')
  x*=min(.89/np.abs(x).max(),.13/np.sqrt((active**2).mean()))
  audio.append(x)
 n=max(len(x)for x in audio)
 duo=np.stack([np.pad(x,(0,n-len(x)))for x in audio],axis=1)
 start=max(0,int(np.flatnonzero(np.abs(duo).max(axis=1)>.012)[0])-int(.12*RATE))
 end=min(n,start+60*RATE)
 require(end-start>15*RATE,'The recording did not contain a full appointment exchange.')
 # Keep the call at natural speed and preserve the overlap on the interruption.
 return duo[start:end],start/RATE

def timing(raw,trim):
 return lambda stamp:round((stamp-raw['mediaAt'])/1000-trim,3)
def dialogue(raw,duo,trim,length):
 when=timing(raw,trim)
 seq=[{'at':raw['mediaAt'],'type':'agent','text':'AURA Voice Front Desk. This call is being recorded. How can I help?'}]+raw['events']
 lines=[];prev=-.03
 activity=[]
 for signal in duo.T:
  samples=signal[:len(signal)//240*240].reshape(-1,240)
  activity.append(np.sqrt((samples**2).mean(axis=1))>.008)
 def speech_start(role,lo,hi):
  frame0=max(0,round(lo*100))
  frame1=round(hi*100)
  locs=np.flatnonzero(activity[role][frame0:frame1])
  return (frame0+int(locs[0]))*.01 if len(locs)else lo
 for j,entry in enumerate(seq):
  kind=entry['type']
  if kind not in ('caller','agent') or not entry.get('text'):continue
  tx=entry['text'];heard=False
  future=seq[j+1:]
  next_event=next((a for a in future if a['type']in ('caller','agent','interrupt','end')),None)
  if kind=='agent' and next_event and next_event['type']=='interrupt'and next_event.get('text'):
   tx=next_event['text'].strip()+'…';heard=True
  stamp=max(0,when(entry['at']))
  if kind=='caller':
   b=min(length,stamp+.10)
   a=speech_start(0,max(0,b-max(2,len(tx.split())*.50)),b)
  else:
   a=speech_start(1,max(0,stamp-.22),min(length,stamp+1.6))
   b=min(length,when(next_event['at']) if next_event else length,a+max(1.1,len(tx.split())*.46))
   if next_event and next_event['type']=='caller':
    b=min(b,speech_start(0,a+.8,max(a+.8,when(next_event['at']))))
   if heard:b=min(b,when(next_event['at']))
  if b-a<.5: a=max(0,b-1.4)
  if b<=0 or a>=length:continue
  lines.append([max(0,a),min(b,length),tx,'Caller'if kind=='caller'else'Desk'])
 lines.sort(key=lambda x:x[0])
 result=[]
 for i,(a,b,phrase,who)in enumerate(lines):
  if i+1<len(lines):b=min(b,lines[i+1][0]-.03)
  if b-a<.22:continue
  phrases=blocks(phrase);n=sum(len(s)for s in phrases)
  u=a
  for s in phrases:
   v=u+(b-a)*(len(s)/max(n,1))
   if v>u+.13:result.append([u,v-.024,wrap(who+': '+s)])
   u=v
 require(any('Caller:'in r[2]for r in result)and any('Desk:'in r[2]for r in result),'The carrier transcript is incomplete.')
 return result

def spoken(duo,trim,raw,scratch):
 length=round(len(duo)/RATE,4)
 mix=np.zeros((RATE*SECONDS,2),np.float32)
 mono=np.clip(duo[:,0]+duo[:,1],-.97,.97)
 mono[-1440:]*=np.linspace(1,0,1440)
 mix[:len(mono),:]=mono[:,None]
 lines=js(AUDIO/'lines.json')
 gap=(SECONDS-length-sum(l['seconds']for l in lines))/len(lines)
 require(gap>.25,'The original take cannot fit the duration limit at natural speech speed.')
 start=length;spoken_cues=[]
 for ix,l in enumerate(lines):
  x,r=loadwave(AUDIO/l['file']);d=len(x)/r;assert r==RATE
  l['start']=start;l['end']=start+d+gap;l['in']=start+min(.48,gap*.21)
  l['out']=l['in']+d;l['source']=str(AUDIO/l['file'])
  active=x[np.abs(x)>.008]
  x*=min(.90/max(abs(x)),.117/np.sqrt((active**2).mean()))
  a=round(l['in']*r)
  mix[a:a+len(x),:]+=x[:,None];start=l['end']
 call_text=dialogue(raw,duo,trim,length)
 allcues=call_text+cues(lines)
 # Give short utterances room to read while keeping the call in sync.
 for ix,c in enumerate(allcues):
  lo=allcues[ix-1][1]+.025 if ix else 0.
  hi=allcues[ix+1][0]-.026 if ix+1<len(allcues) else SECONDS-.01
  target=min(3.45,max(.9,len(c[2])/19.))
  if c[1]-c[0]<target:
   c[1]=min(hi,max(c[1],c[0]+target))
   c[0]=max(lo,min(c[0],c[1]-target))
  if c[1]-c[0]<.76 and ix+1<len(allcues):
   nxt=allcues[ix+1]
   room=min(.6,max(0,nxt[1]-nxt[0]-1.1))
   extra=min(room,.82-(c[1]-c[0]))
   c[1]+=extra;nxt[0]+=extra
 for ix,c in enumerate(allcues[:-1]):c[1]=min(c[1],allcues[ix+1][0]-.014)
 writesrt(scratch/'captions.srt',allcues)
 save(scratch/'recorded-and-voice.wav',mix)
 voice=norm(scratch/'recorded-and-voice.wav',scratch/'voices.wav',-14,SECONDS)
 bed=levels(AUDIO/'instrumental.wav')
 ff('-i',scratch/'voices.wav','-i',AUDIO/'instrumental.wav','-filter_complex','[0:a][1:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.81:attack=4:release=96:level=false:latency=1','-ar','48000','-c:a','pcm_s24le',scratch/'combined.wav')
 norm(scratch/'combined.wav',scratch/'sound.wav',-14,SECONDS)
 return lines,length,{'voice':voice,'bed':bed,'caption_cues':len(allcues)}

def area(tone=PAPER):
 return Image.new('RGB',(1920,1080),tone)
def words(d,x,y,text,size,color,maxwidth,face='demi'):
 label(d,(x,y),text,size,face,color,maxw=maxwidth)
def still(kind,ev,raw):
 im=area();d=ImageDraw.Draw(im)
 words(d,84,67,'AURA Voice Front Desk',36,DARK,730,'bold')
 label(d,(1832,67),'TWILIO   /   TRACK 1',23,'mb',ORANGE,'rm')
 d.line((84,121,1836,121),'#cbd0c9',2)
 if kind in (3,4):
  words(d,83,223,'Booking and delivery',73,DARK,1520,'serif')
  words(d,86,312,'The same appointment connects the operator record and the message receipt.',32,'#525952',1716,'reg')
  b=ev['booking']
  facts=[('01','Appointment',b['ref'],b['date']+'    /    '+b['time']+' GST','One confirmed booking'),('02','Twilio message','Delivered','Message ending '+ev['message_tail'],'Carrier status checked')]
  for i,(num,name,value,sub,foot)in enumerate(facts):
   x=84+i*888
   d.rounded_rectangle((x,402,x+848,884),34,fill=DARK if i else '#fffdfa',outline='#c5ccc3',width=2)
   fg=PAPER if i else DARK;hi=MINT if i else ORANGE
   words(d,x+52,471,num+'    /    '+name.upper(),24,hi,742,'mb')
   words(d,x+48,604,value,87,fg,740)
   words(d,x+52,708,sub,36,fg,741,'reg')
   d.line((x+52,777,x+784,777),'#63756b',2)
   words(d,x+52,827,foot,26,hi,712,'demi')
  words(d,88,965,'Caller number hidden   /   Delivery checked against Twilio',24,'#455b51',1600,'mono')
 elif kind in (5,6):
  words(d,82,226,'How the call travels',73,DARK,1520,'serif')
  words(d,87,316,'ConversationRelay carries the dialogue. The approved Media Stream carries the audio.',32,'#47544c',1750,'reg')
  cells=[('01','Phone','Twilio Voice','POST /voice'),('02','Speech','ConversationRelay','WSS /relay'),('03','Decision','Readback and consent','One appointment'),('04','Delivery','SMS status callback','POST /voice/sms')]
  for j,(n,head,body,detail)in enumerate(cells):
   x=84+447*j;highlight=(j<2 if kind==5 else j>=2)
   d.rounded_rectangle((x,432,x+404,778),radius=26,fill=DARK if highlight else'#fffdfa',outline='#c5ccc3',width=2)
   fg=PAPER if highlight else DARK;hi=MINT if highlight else ORANGE
   words(d,x+32,488,n,25,hi,315,'mb');words(d,x+32,566,head,42,fg,332)
   words(d,x+32,652,body,26,fg,336,'reg')
   words(d,x+32,726,detail,22,hi,338,'mono')
  d.line((95,863,1820,863),'#b5c5bb',3)
  words(d,87,939,'WSS /media   •   Both call tracks   •   Encrypted capture   •   Operator only',27,DARK,1730,'mono')
 else:
  words(d,85,222,'Try the desk.',75,DARK,900,'serif')
  d.rounded_rectangle((84,335,1836,732),42,fill=DARK)
  words(d,153,433,'DIAL THE TWILIO LINE',28,MINT,886,'mb')
  words(d,142,580,ev['to'],104,PAPER,1510)
  words(d,88,823,'Ask for Monday at ten. Interrupt with eleven. Confirm once.',43,DARK,1754)
  words(d,88,930,'No credentials required to dial. Standard call charges may apply.',27,'#526357',1710,'reg')
 return bgr(im)
def movie(src,offset,scratch,lines,seconds,ev,raw,trim,diagnostic):
 cap=cv2.VideoCapture(str(src));fps=cap.get(cv2.CAP_PROP_FPS);nframes=int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
 require(cap.isOpened() and fps>=20,'Missing dashboard capture.')
 require(offset>=0 and nframes/fps-offset>=seconds-4,'The 1080p capture ended before the call.')
 frames={};current=-1;latest=None
 def grab(position):
  nonlocal current,latest
  n=min(nframes-1,max(0,round(fps*(offset+position))))
  if n<current or n>current+6:cap.set(cv2.CAP_PROP_POS_FRAMES,n);current=n-1
  while current<n:
   if current==n-1:
    ok,latest=cap.read()
    if not ok:raise RuntimeError('Frame decode failed')
   else:cap.grab()
   current+=1
  return latest
 anchors=[l['start']for l in lines]
 timing_of=timing(raw,trim)
 flag=next(timing_of(e['at'])for e in raw['events']if e['type']=='interrupt')
 booked=next(timing_of(e['at'])for e in raw['events']if e['type']=='booking')
 cue=[max(0,flag-7),max(0,flag-2),max(0,booked-2)]
 overlays=[]
 for j,(a,b)in enumerate([('The first request','Proposed   /   10:00 AM'),('The interruption','Caller changes the requested time'),('The corrected slot','Confirmed   /   11:00 AM')]):
  im=Image.new('RGB',(1920,112),DARK);d=ImageDraw.Draw(im)
  words(d,69,55,'REPLAY    /    0'+str(j+1),22,MINT,337,'mb')
  words(d,397,53,a,35,PAPER,721);label(d,(1846,55),b,31,'demi',MINT,'rm')
  overlays.append(bgr(im))
 for i in [3,4,5,6,7]:frames[i]=still(i,ev,raw)
 args=['ffmpeg','-v','error','-nostdin','-y','-f','rawvideo','-pix_fmt','bgr24','-s','1920x1080','-r','25','-i','pipe:0','-i',str(scratch/'sound.wav'),'-map','0:v:0','-map','1:a:0','-vf','scale=out_color_matrix=bt709,format=yuv420p,setsar=1','-c:v','libx264','-preset','fast','-threads','8','-crf','15','-g','50','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:a','aac','-b:a','256k','-ar','48000','-ac','2','-movflags','+faststart','-metadata','title=AURA Voice Front Desk','-t','140',str(scratch/'review.mp4')]
 enc=sp.Popen(args,stdin=sp.PIPE)
 try:
  for frame in range(FRAMES):
   t=frame/FPS
   if t<seconds:
    pic=grab(t)
    val=1.0035+.0028*sin(t*1.1)
    pic=glide(pic,960+2*sin(t*.8),540+sin(t*.93),val,width=1920,height=1080)[0]
   else:
    j=bisect_right(anchors,t)-1
    seg=lines[j];u=(t-seg['start'])/(seg['end']-seg['start'])
    if j<3:
     at=cue[j]+min(9,seconds-cue[j]-.15)*u
     orig=grab(max(0,at))
     zoom=1.05+.09*ease(u)
     view=glide(orig,882+37*sin(u*pi)if j<2 else 1090,535+75*u,zoom,width=1920,height=968)[0]
     pic=np.concatenate([view,overlays[j]],axis=0)
    else:
     pic=glide(frames[j],960+5*sin(u*pi),540+5*sin(u*2*pi),1.003+.021*ease(u),width=1920,height=1080)[0]
     if j in [5,6]:
      for x in [490,937,1384]:dot(pic,x+int(36*((t*.75)%1)),604,5,asbgr(ORANGE))
   if diagnostic:
    cv2.rectangle(pic,(0,0),(1919,49),(23,60,155),-1)
    cv2.putText(pic,'OFFLINE PIPELINE TEST    /    SYNTHETIC INPUT    /    NO CARRIER TRAFFIC',(145,34),cv2.FONT_HERSHEY_SIMPLEX,.98,(255,255,255),2,cv2.LINE_AA)
   cv2.line(pic,(0,1077),(int(1919*t/SECONDS),1077),asbgr(ORANGE),5)
   enc.stdin.write(np.ascontiguousarray(pic).data)
 finally:
  cap.release();enc.stdin.close();enc.wait()
 require(enc.returncode==0,'The recording encoder did not finish.')
def verification(scratch,audit,seconds,lines,diagnostic):
 f=scratch/'review.mp4';d=probe(f)
 a=next(s for s in d['streams']if s['codec_type']=='audio')
 v=next(s for s in d['streams']if s['codec_type']=='video')
 require(float(d['format']['duration'])==140 and int(v['nb_frames'])==3500 and v['width']==1920 and v['height']==1080 and v['codec_name']=='h264' and v.get('pix_fmt')=='yuv420p' and a['codec_name']=='aac' and int(a['sample_rate'])==48000,'Media format check failed.')
 vals=levels(f);require(abs(vals['integrated_lufs']+14)<.4 and vals['peak_dbtp']<-.5,'The final audio needs review.')
 require(abs(audit['voice']['integrated_lufs']+14)<.32 and abs(audit['bed']['integrated_lufs']+26)<.32,'Stem levels need review.')
 proc=sp.run(['ffmpeg','-nostdin','-hide_banner','-xerror','-i',str(f),'-vf','crop=1920:994:0:50,freezedetect=n=-60dB:d=1,blackdetect=d=0.12:pic_th=0.98:pix_th=0.09','-f','null','-'],capture_output=True,text=True,encoding='utf-8',errors='replace')
 require(proc.returncode==0 and 'freeze_start' not in proc.stderr and 'black_start'not in proc.stderr,'A black or stationary scene needs review.')
 folder=scratch/'verification';folder.mkdir(exist_ok=True)
 times=sorted(set([.28,4.0,8.,12.,14.5,seconds*.64,seconds-.5]+[l['start']+1.5 for l in lines]+[138.5]))
 cap=cv2.VideoCapture(str(f));sheet=Image.new('RGB',(1560,math.ceil(len(times)/4)*247),DARK);dd=ImageDraw.Draw(sheet)
 for i,t in enumerate(times):
  cap.set(cv2.CAP_PROP_POS_FRAMES,round(t*25));ok,a=cap.read();require(ok and a.std()>12,'Invalid verification frame.')
  pic=Image.fromarray(cv2.cvtColor(a,cv2.COLOR_BGR2RGB))
  pic.save(folder/('frame_%04d.png'%round(t*25)),compress_level=2)
  x=i%4*390;y=i//4*247;sheet.paste(pic.resize((387,217),Image.Resampling.LANCZOS),(x,y))
  words(dd,x+12,y+231,stamp(t,'.')[3:],17,MINT,359,'mono')
 cap.release();sheet.save(folder/'Contact_sheet.jpg',quality=93)
 d['format']['filename']='pipeline-test.mp4'if diagnostic else 'AURA_Voice_Front_Desk_FINAL.mp4'
 dump(folder/'ffprobe.json',d)
 audit.update(duration_seconds=140,width=1920,height=1080,decoded_aac=vals,frames=3500,keyframes=len(times),black_events=0,freeze_events=0,sha256=sha(f),diagnostic=diagnostic)
 dump(folder/'Checks.json',audit)
def render(packet,evidence,out,scratch,diagnostic=False):
 out=Path(out);scratch=Path(scratch);raw=packet['raw']
 require(diagnostic or (evidence['call']=='completed' and evidence['sms']=='delivered' and raw['sms']['status']=='delivered'and not raw.get('test',False)),'Live evidence is missing.')
 if not diagnostic:
  require(all(r not in str(packet['source']).lower() for r in ['rehearsal','test-only','synthetic']),'Only the genuine dashboard recording can be used.')
 duo,trim=decode_media(raw)
 when=timing(raw,trim)
 require(any(e['type']=='booking' and when(e['at'])<len(duo)/RATE for e in raw['events']),'The booking is outside the captured audio.')
 lines,seconds,report=spoken(duo,trim,raw,scratch)
 report.update(call_length=seconds,interruptions=raw['interruptions'],booking=raw['booking'],carrier=evidence)
 movie(packet['source'],packet['offset'],scratch,lines,seconds,evidence,raw,trim,diagnostic)
 verification(scratch,report,seconds,lines,diagnostic)
 out.mkdir(exist_ok=True,parents=True)
 name='Offline_pipeline_test'if diagnostic else 'AURA_Voice_Front_Desk_FINAL'
 file=out/(name+'.mp4')
 if not diagnostic:require(not file.exists(),'A final file already exists. It has been preserved.')
 shutil.copytree(scratch/'verification',out/('Offline_checks'if diagnostic else'Final_verification'),dirs_exist_ok=True)
 shutil.copy2(scratch/'captions.srt',file.with_suffix('.srt'))
 shutil.copy2(scratch/'review.mp4',file)
 require(sha(file)==report['sha256'],'File verification failed after copying.')
 return file
