"""Add the checked final cut to this workstation's screening room without publishing it."""
from pathlib import Path
import json,hashlib,re
from datetime import datetime,timezone
def integrate(directory):
 out=Path(directory);room=out.parent
 stem='AURA_Voice_Front_Desk_FINAL';f=out/(stem+'.mp4')
 v=out/'Final_verification'
 if not f.exists()or not(v/'Checks.json').exists():return False
 cfg=json.loads((v/'Checks.json').read_text(encoding='utf8'))
 assert not cfg['diagnostic'] and cfg['carrier']['sms']=='delivered' and cfg['carrier']['call']=='completed'
 assert hashlib.sha256(f.read_bytes()).hexdigest()==cfg['sha256']
 main=room/'index.html'
 if not main.exists():return False
 s=main.read_text(encoding='utf8')
 a=s.index('const files=')+len('const files=');b=s.index('\nconst by=',a)
 rows=json.loads(s[a:b]);entry=next(e for e in rows if e['id']=='voice')
 prefix=out.name+'/';transcript=f.with_suffix('.srt').read_text(encoding='utf8')
 times='WEBVTT\n\n'+re.sub(r'(\d\d:\d\d:\d\d),(\d\d\d)',r'\1.\2',transcript)
 images=sorted(v.glob('frame*.png'));assert len(images)>=12
 entry.update(url=prefix+f.name,srt=prefix+stem+'.srt',sheet=prefix+'Final_verification/Contact_sheet.jpg',img=prefix+'Final_verification/'+images[2].name,warn=False,
   vtt=times,seconds=140,status='Carrier cut',note='Incoming call, real interruption, corrected booking and matching SMS delivery. Check the captions and recording before uploading.',
   chapters=[[0,'Incoming call'],[cfg['call_length'],'Review the change'],[129,'Dial the desk']],
   stats={'Duration':'2:20','Picture':'1920 × 1080','Mix':str(cfg['decoded_aac']['integrated_lufs'])+' LUFS','SMS':'Delivered','Booking':'11:00 GST'})
 entry['links']['Carrier checks']=prefix+'Final_verification/Checks.json'
 s=s[:a]+json.dumps(rows,ensure_ascii=False).replace('</','<\\/')+s[b:]
 s=s.replace('Five cuts + one recording slot','Six cuts').replace('The Voice Front Desk slot stays reserved for the real call until the carrier confirms the booking text.','The carrier cut includes the matching message and appointment evidence.')
 tmp=main.with_suffix('.updated');tmp.write_text(s,encoding='utf8');tmp.replace(main)
 report=room/'Verification.json';r=json.loads(report.read_text(encoding='utf8'))
 r['voice_capture']={'status':'Verified','recorded':True,'check':prefix+'Final_verification/Checks.json'}
 r['films']=[u for u in r['films']if u['movie']!=entry['url']]
 r['films'].append({'movie':entry['url'],'srt':entry['srt'],'extracted_frames_checked':len(images),'sha256':cfg['sha256'],'duration_seconds':140,'status':'Carrier cut','evidence':entry['links']})
 r['cuts']=len(r['films']);r['total_keyframes']=sum(x['extracted_frames_checked']for x in r['films'])
 r['updated_utc']=datetime.now(timezone.utc).isoformat(timespec='seconds')
 tmp=report.with_suffix('.updated');tmp.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf8');tmp.replace(report)
 return True
if __name__=='__main__':integrate(Path(__file__).resolve().parent.parent)
