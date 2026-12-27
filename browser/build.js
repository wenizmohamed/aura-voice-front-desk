'use strict';
const fs=require('node:fs');
const esbuild=require('esbuild');
esbuild.buildSync({
 entryPoints:['browser/client.js'],outfile:'public/desk.js',minify:true,bundle:true,platform:'browser',target:'es2020',
 define:{'process.env.BUSINESS_LEGAL_NAME':'undefined','process.env.BUSINESS_EMAIL':'undefined'}
});
const code=fs.readFileSync('public/desk.js','utf8');
if(/speechSynthesis|SpeechSynthesisUtterance|TWILIO_AUTH_TOKEN|process\.env|api\/trigger-call|\/ops\//.test(code))throw Error('Unexpected API in the browser bundle');
console.log('Browser engine built. No speech synthesizer fallback or telephony routes.');
