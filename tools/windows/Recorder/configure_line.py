"""Attended setup of an existing dedicated line. No purchase, call or SMS APIs."""
from capture import Client,ENDPOINT,Halt,http,require,seal,CACHE
import re,sys,datetime

def setup(client,inspect_only=False,ask=input):
 account=client.twilio('')
 require(account.get('sid')==client.sid and account.get('status')=='active','Twilio account is inactive or mismatched.')
 rows=client.twilio('/IncomingPhoneNumbers',PageSize=100)['incoming_phone_numbers']
 print('Account type',account.get('type'),' / Incoming numbers',len(rows))
 require(account['type'].lower()!='trial','This is a trial. No number or webhook was changed.')
 choices=[r for r in rows if r.get('capabilities',{}).get('voice') and r.get('capabilities',{}).get('sms') and not r.get('voice_application_sid') and not r.get('trunk_sid')]
 require(choices,'A dedicated voice and SMS number with no attached TwiML app or SIP trunk is required.')
 target=ENDPOINT+'/voice'
 for n,row in enumerate(choices,1):print(n,'Line ending',row['phone_number'][-4:],' / ', 'Connected' if row.get('voice_url')==target and row.get('voice_method')=='POST' else 'Other route')
 if inspect_only:return
 which=ask('Select the existing line number shown above or press Enter to exit: ').strip()
 require(which.isdigit()and 1<=int(which)<=len(choices),'No line selected. No change.')
 row=choices[int(which)-1];number=row['phone_number']
 require(bool(re.fullmatch(r'PN[a-fA-F0-9]{32}',row['sid'])) and row.get('account_sid')==client.sid,'This number does not belong to the configured account.')
 if row.get('voice_url')==target and row.get('voice_method')=='POST':
  print('Already connected.');return
 print('Routing this existing line replaces its current incoming voice handler. Previous settings will be preserved in a protected backup.')
 print('New handler: POST '+target)
 confirm='CONNECT '+number[-4:]
 require(ask('To replace the voice webhook on this line only, type '+confirm+' or press Enter to cancel: ').strip()==confirm,'Cancelled. No changes.')
 # Refuse a stale overwrite if a different operator edited the line while this screen was open.
 now=client.twilio('/IncomingPhoneNumbers',PageSize=100)['incoming_phone_numbers']
 fresh=next((q for q in now if q.get('sid')==row['sid']),None)
 require(fresh and all(fresh.get(k)==row.get(k) for k in ['voice_url','voice_method','voice_application_sid','trunk_sid','phone_number','account_sid']),'The line changed. Review its current route before trying again.')
 stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S')
 seal(CACHE/('previous-voice-route-'+stamp+'.dpapi'),{'voice_url':row.get('voice_url'),'voice_method':row.get('voice_method'),'sid':row['sid']})
 r=http('POST',client.url+'/IncomingPhoneNumbers/'+row['sid']+'.json',auth=(client.sid,client.auth),data={'VoiceUrl':target,'VoiceMethod':'POST'})
 require(r.status_code==200,'The provider did not confirm the route update. Check the number in Twilio before retrying.')
 latest=client.twilio('/IncomingPhoneNumbers',PageSize=100)['incoming_phone_numbers']
 q=next((r for r in latest if r.get('sid')==row['sid']),{})
 require(q.get('voice_url')==target and q.get('voice_method')=='POST','Twilio did not return the expected webhook on readback.')
 live=client.ops('status')
 require(live.get('eligible',0)>0,'The hosted service has not yet observed the new route.')
 print('Twilio and the deployed service both confirmed this line. No call or SMS was initiated.')
if __name__=='__main__':
 try:setup(Client(),inspect_only='--check'in sys.argv)
 except Halt as e:print(str(e));sys.exit(3)
 except Exception as e:print('Setup stopped.',type(e).__name__);sys.exit(1)
