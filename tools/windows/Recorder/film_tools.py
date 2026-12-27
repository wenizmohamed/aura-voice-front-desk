from pathlib import Path
from functools import lru_cache
from math import sin,cos,pi
from PIL import Image,ImageDraw,ImageFont,ImageColor
import hashlib,wave,math,re,textwrap,json,subprocess as sp
import numpy as np,cv2
RATE=24000
W=1920
HEIGHT=902
cv2.setNumThreads(4)
def read(p):return Path(p).read_text(encoding='utf-8-sig',errors='replace')
def js(p):return json.loads(read(p))
def write(p,s):
 p=Path(p);p.parent.mkdir(parents=True,exist_ok=True);p.write_text(s,encoding='utf8',newline='\n')
def dump(p,d):write(p,json.dumps(d,ensure_ascii=False,indent=2))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def run(args,**opts):
 p=sp.run([str(a)for a in args],capture_output=True,encoding='utf8',errors='replace',**opts)
 if p.returncode:raise RuntimeError(str(args[:5])+' '+str(p.returncode)+' '+(p.stderr+p.stdout)[-1200:])
 return p.stdout
def ff(*args):return run(['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-y',*args])
def probe(p):return json.loads(run(['ffprobe','-v','error','-show_format','-show_streams','-of','json',p]))
def dur(p):return float(probe(p)['format']['duration'])
def save(p,x,r=RATE):
 p=Path(p);p.parent.mkdir(exist_ok=True,parents=True)
 with wave.open(str(p),'wb')as f:
  f.setnchannels(1 if x.ndim==1 else x.shape[1]);f.setsampwidth(2);f.setframerate(r);f.writeframes((np.clip(x,-.9999,.9999)*32767).astype('<i2').tobytes())
def loadwave(p):
 with wave.open(str(p))as f:
  assert f.getsampwidth()==2
  x=np.frombuffer(f.readframes(f.getnframes()),'<i2').astype('float32')/32768
  return (x if f.getnchannels()==1 else x.reshape(-1,f.getnchannels())),f.getframerate()
def stamp(t,sep=','):
 n=round(t*1000);h,n=divmod(n,3600000);m,n=divmod(n,60000);s,ms=divmod(n,1000)
 return f'{h:02}:{m:02}:{s:02}{sep}{ms:03}'
def weight(w):
 return 1.0+len(w)*.67+1.0*bool(re.search('[,.;!?:]$',w))+1.7*bool(re.search('[0-9]',w))
def blocks(text):
 words=text.split()
 def rec(ws):
  s=' '.join(ws);n=len(s)
  if n<=66 and len(ws)<14:return [s]
  seek=round(n/max(2,math.ceil(n/65)))
  def cost(i):
   l=' '.join(ws[:i]);right=' '.join(ws[i:])
   return abs(len(l)-seek)*1.1+26*(len(right)<19)+48*(len(l)>74)-16*(l[-1]in'.,?!:')+8*(ws[i-1].lower()in ('a','the','and','to','for','of','in','is','at'))-6*(ws[i].lower()in ('and','before','to','where','so','that','if','or','by','with'))
  if len(ws)<2:return [s]
  idx=min(range(1,len(ws)),key=cost)
  return [' '.join(ws[:idx])]+rec(ws[idx:])
 return rec(words)
def wrap(s):
 if len(s)<=41:return s
 words=s.split()
 good=[(' '.join(words[:i]),' '.join(words[i:]))for i in range(1,len(words))]
 if not good:return s
 a,b=min(good,key=lambda p:max(len(p[0]),len(p[1]))+9*(max(len(p[0]),len(p[1]))>43)+4*(p[0].split()[-1].lower()in ('the','a','in','at','and','is','with','to','for')))
 return a+'\n'+b
def cues(clips):
 out=[]
 for idx,c in enumerate(clips):
  x,r=loadwave(c['source']);t=c['in'];dur=len(x)/r
  sub=blocks(c['text']);wts=np.array([sum(weight(w)for w in tk.split())for tk in sub])
  locs=(np.cumsum(wts)/sum(wts))[:-1]*dur
  # Snap the boundaries to natural pauses recorded by the voice engine.
  q=int(r/100)
  energy=np.mean((x[:len(x)//q*q].reshape(-1,q))**2,axis=1)
  floor=10*np.log10(np.convolve(energy,np.ones(9)/9,'same')+1e-10)
  ts=np.arange(len(floor))*.01;divs=[0.]
  for l in locs:
   ix=np.argmin(np.maximum(floor,-65.)*.008+np.abs(ts-l)+10*(ts<divs[-1]+.7))
   val=ts[ix]
   if abs(val-l)>.42:val=l
   divs.append(val)
  divs+=[dur]
  for i,txt in enumerate(sub):
   end=divs[i+1]+t
   if i==len(sub)-1:end=min(c['end']-.035,end+.22)
   a=max(0,t+divs[i]-.055);b=end-.085
   if out and out[-1][1]>a-.018:out[-1][1]=a-.018
   out.append([a,b,wrap(txt)])
 return out
def writesrt(p,out):
 for i,(a,b,s)in enumerate(out):
  assert b>a>=0 and (not i or a>=out[i-1][1]-.0001),(i,a,b)
 write(p,'\n\n'.join(f'{n+1}\n{stamp(a)} --> {stamp(b)}\n{s}' for n,(a,b,s)in enumerate(out))+'\n')
def ffinfo(path,target=-14):
 p=sp.run(['ffmpeg','-nostdin','-hide_banner','-i',str(path),'-vn','-af',f'loudnorm=I={target}:TP=-1.5:LRA=9:print_format=json','-f','null','-'],capture_output=True,encoding='utf8',errors='replace')
 if p.returncode!=0:raise RuntimeError(p.stderr[-620:])
 return json.loads(p.stderr[p.stderr.rfind('{'):p.stderr.rfind('}')+1])
def levels(path):
 m=ffinfo(path)
 return {'integrated_lufs':float(m['input_i']),'peak_dbtp':float(m['input_tp']),'range_lu':float(m['input_lra'])}
def norm(p,out,level,seconds):
 d=ffinfo(p,level)
 filt=f"loudnorm=I={level}:TP=-1.6:LRA=9:measured_I={d['input_i']}:measured_LRA={d['input_lra']}:measured_tp={d['input_tp']}:measured_thresh={d['input_thresh']}:offset={d['target_offset']}:linear=true,aresample=48000,apad,atrim=duration={seconds}"
 ff('-i',p,'-af',filt,'-ar','48000','-ac','2','-c:a','pcm_s24le',out)
 e=levels(out)
 if abs(e['integrated_lufs']-level)>.10:
  diff=level-e['integrated_lufs']
  if diff+e['peak_dbtp']<=-1.0:
   tmp=out.with_name(out.stem+'-adj.wav')
   ff('-i',out,'-af',f'volume={diff:.3f}dB','-c:a','pcm_s24le',tmp);tmp.replace(out);e=levels(out)
 return e
@lru_cache(maxsize=200)
def font(px,f='reg'):
 a={'reg':'segoeui','bold':'segoeuib','mono':'consola','mb':'consolab','demi':'seguisb','light':'segoeuil','display':'bahnschrift','serif':'georgiai','black':'seguibl'}
 path=Path('C:/Windows/Fonts')/(a[f]+'.ttf')
 return ImageFont.truetype(str(path),px)
def label(d,at,s,size,f='reg',color='white',anchor='lm',maxw=0):
 ft=font(size,f)
 while maxw and ft.getlength(s)>maxw and size>14:size-=1;ft=font(size,f)
 d.text(at,s,font=ft,fill=color,anchor=anchor)
 return ft.getlength(s)
def bgr(pic):return cv2.cvtColor(np.asarray(pic),cv2.COLOR_RGB2BGR)
def smooth(r):r=max(0,min(1,r));return r*r*(3-2*r)
def ease(r):return (1-cos(pi*min(1,max(0,r))))/2
def easeout(r):return 1-(1-min(1,max(0,r)))**3
def asbgr(s):return ImageColor.getrgb(s)[::-1]
def dot(im,x,y,r,c,width=-1):cv2.circle(im,(round(x),round(y)),r,c,width,cv2.LINE_AA)
def blend(im,x,y,part,a=1):
 h,w=im.shape[:2];ph,pw=part.shape[:2]
 x,y=int(x),int(y);l,t=max(0,x),max(0,y);r,b=min(w,x+pw),min(h,y+ph)
 if r<=l or b<=t:return
 orig=im[t:b,l:r];up=part[t-y:b-y,l-x:r-x]
 if a==1:orig[:]=up
 else:cv2.addWeighted(orig,1-a,up,a,0,orig)
def glide(im,mx,my,mag,width=W,height=HEIGHT,dpr=1):
 cx=min(1920-width/(2*mag),max(width/(2*mag),mx))
 cy=min(1080-height/(2*mag),max(height/(2*mag),my))
 iw,ih=im.shape[1],im.shape[0]
 A=np.float32([[mag/dpr,0,width*.5-cx*mag],[0,mag/dpr,height*.5-cy*mag]])
 a=cv2.warpAffine(im,A,(width,height),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
 return a,cx,cy
