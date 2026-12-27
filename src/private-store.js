'use strict';
// Private object access only. Each object is also encrypted by the application.
// Paths never contain a phone number, caller name or Twilio identifier.
const {randomBytes,createCipheriv,createDecipheriv,hkdfSync}=require('node:crypto');
const {get,put,del}=require('@vercel/blob');
function storage(secret,api={get,put,del}){
 if (!secret || secret.length<40)throw Error('Missing operator configuration');
 const key=hkdfSync('sha256',Buffer.from(secret),'AURA voice capture','take v1',32);
 function name(rel){
   if(!/^[a-z0-9\/-]{1,150}$/i.test(rel))throw Error('Invalid capture path');
   return 'voice-v1/'+rel+'.bin';
 }
 function seal(path,data){
   const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
   c.setAAD(Buffer.from(path));
   const result=Buffer.concat([c.update(JSON.stringify(data)),c.final()]);
   return Buffer.concat([iv,c.getAuthTag(),result]);
 }
 function unseal(path,buf){
   const d=createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));
   d.setAAD(Buffer.from(path));d.setAuthTag(buf.subarray(12,28));
   return JSON.parse(Buffer.concat([d.update(buf.subarray(28)),d.final()]).toString('utf8'));
 }
 async function read(rel){
  const path=name(rel);
  const item=await api.get(path,{access:'private',useCache:false});
  if(!item||item.statusCode===404)return null;
  if(!item.stream)throw Error('Storage unavailable');
  return unseal(path,Buffer.from(await new Response(item.stream).arrayBuffer()));
 }
 async function write(rel,value,replace=false){
  const path=name(rel);
  return api.put(path,seal(path,value),{access:'private',addRandomSuffix:false,allowOverwrite:replace,contentType:'application/octet-stream'});
 }
 async function remove(keys){if(keys.length)await api.del(keys.map(name))}
 return {read,write,remove};
}
module.exports={storage};
