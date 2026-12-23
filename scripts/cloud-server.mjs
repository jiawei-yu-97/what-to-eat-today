import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { search } from './search.mjs';
import { details } from './details.mjs';
import { cachedMonthlyUsage, checkUsagePasswordAttempt, pacificDay, QuotaError, reserve, verifyHuman } from './cloud-quota.mjs';
const origin = 'https://jiawei-yu-97.github.io';
const idPattern = /^[A-Za-z0-9_-]{1,200}$/;
const cache = JSON.parse(await readFile(new URL('../shortlist.json', import.meta.url)));
const allowed = new Set(cache.map(p=>p.id).filter(id=>idPattern.test(id)));
const unlockSecret = JSON.parse(process.env.WTE_QUOTA_UNLOCK || 'null');
const { WTE_QUOTA_UNLOCK, ...cloudEnv } = process.env;
const env = {...cloudEnv,WTE_ENABLE_GOOGLE:'true'};
const signingKey = Buffer.from(unlockSecret?.signingKey || '', 'base64');
const verifiers = {
  unlock:Buffer.from(unlockSecret?.unlockVerifier || '', 'base64'),
  usage:Buffer.from(unlockSecret?.usageVerifier || '', 'base64')
};
const passwordVerifier = (purpose,password) => createHmac('sha256',signingKey).update(`password:${purpose}:${password}`).digest();
const digest = value => createHash('sha256').update(value).digest();
const signGrant = (ip, day) => createHmac('sha256',signingKey).update(JSON.stringify([day,ip])).digest('base64url');
const usageSessionMs=30*60_000;
const signUsageGrant=(ip,expires)=>createHmac('sha256',signingKey)
  .update(JSON.stringify(['usage-session',ip,expires,verifiers.usage.toString('base64')])).digest('base64url');
function validUsageGrant(value,ip,time) {
  if (typeof value!=='string' || !/^\d{13}\.[\w-]{43}$/.test(value)) return false;
  const [expiry,signature]=value.split('.');
  const expires=Number(expiry);
  return expires>time && expires<=time+usageSessionMs &&
    timingSafeEqual(digest(signature),digest(signUsageGrant(ip,expires)));
}
const validKeys = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const requestRates=new Map();
function checkRequestRate(group) {
  const minute=Math.floor(Date.now()/60000);
  const previous=requestRates.get(group);
  const attempts=previous?.minute===minute ? previous.attempts+1 : 1;
  requestRates.set(group,{minute,attempts});
  if (attempts>5) throw new QuotaError('rate');
}
const server = http.createServer(async (req,res)=>{
  const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origin,'Vary':'Origin'});res.end(JSON.stringify(value));};
  if (req.headers.origin!==origin) return send(403,{error:'Forbidden'});
  if(req.method==='OPTIONS') {res.writeHead(204,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, X-Recaptcha-Token, X-Quota-Grant, X-Usage-Grant','Vary':'Origin'});return res.end();}
  if(req.method!=='POST' || !['/filter','/details','/unlock','/usage'].includes(req.url) || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')) return send(400,{error:'Invalid request'});
  let placesReserved=0;
  try {
    let raw=''; for await (const chunk of req) {raw+=chunk;if(raw.length>8192) throw Error('Too large');}
    const body=JSON.parse(raw);
    const ip=(req.headers['x-forwarded-for']||'').split(',').map(x=>x.trim()).filter(Boolean).at(-1);
    if (!ip || ip.length>128) throw Error('Missing client address');
    const date = new Date();
    const day = pacificDay(date);
    const grant = req.headers['x-quota-grant'];
    const unlocked = signingKey.length === 32 && typeof grant === 'string' && /^[\w-]{43}$/.test(grant) &&
      timingSafeEqual(digest(grant),digest(signGrant(ip,day)));
    if (req.url==='/unlock' || req.url==='/usage') {
      const action=req.url.slice(1), verifier=verifiers[action];
      if (signingKey.length!==32 || verifier.length!==32) return send(503,{error:'Access unavailable'});
      if (action==='usage' && req.headers['x-usage-grant']!==undefined) {
        if (!validKeys(body,[])) return send(400,{error:'Invalid usage request'});
        if (!validUsageGrant(req.headers['x-usage-grant'],ip,date.getTime())) return send(401,{error:'Usage session expired'});
        return send(200,await cachedMonthlyUsage(date));
      }
      checkRequestRate(action==='usage'?'usage-login':'app');
      if (!validKeys(body,['password']) || typeof body.password !== 'string' || !body.password || body.password.length>128)
        return send(400,{error:'Invalid password input'});
      if (action==='unlock' && !await verifyHuman(req.headers['x-recaptcha-token'],action,ip)) throw Error('Verification rejected');
      const correct=timingSafeEqual(passwordVerifier(action,body.password),verifier);
      if (action==='usage') {
        await checkUsagePasswordAttempt(ip,correct,date);
        if (!correct) return send(401,{error:'Incorrect password'});
        const report=await cachedMonthlyUsage(date), expires=Date.now()+usageSessionMs;
        return send(200,{...report,grant:expires+'.'+signUsageGrant(ip,expires),expiresAt:new Date(expires).toISOString()});
      }
      await reserve('unlock',ip,date);
      if (!correct) return send(401,{error:'Incorrect password'});
      return send(200,{day,grant:signGrant(ip,day)});
    }
    checkRequestRate('app');
    if (grant && !unlocked) return send(401,{error:'Unlock expired'});
    let verified=false;
    const claim=async kind=>{
      if (!verified) {
        verified=await verifyHuman(req.headers['x-recaptcha-token'],req.url.slice(1),ip,undefined,
          kind=>reserve(kind,ip,date,unlocked));
        if(!verified) throw Error('Verification rejected');
      }
      await reserve(kind==='details'?'details':'text',ip,date,unlocked);
      placesReserved++;
    };
    if(req.url==='/filter') {
      if(!validKeys(body,['city','cuisines','rating','price'])) throw Error('Invalid filters');
      const rows=await search(body.city,env,fetch,claim,{cuisines:body.cuisines,rating:body.rating,price:body.price});
      if(rows.some(p=>!idPattern.test(p.id))) throw Error('Invalid result');
      return send(200,rows.filter(p=>allowed.has(p.id)).map(({id,searchCity})=>({id,searchCity})));
    }
    if(!validKeys(body,['ids']) || !Array.isArray(body.ids) || body.ids.length!==3 || new Set(body.ids).size!==3 || body.ids.some(id=>typeof id!=='string'||!idPattern.test(id))) throw Error('Invalid IDs');
    if(body.ids.some(id=>!allowed.has(id))) throw Error('Unknown IDs');
    return send(200,await details(body.ids,new Set(body.ids),env,fetch,claim));
  } catch(e) {
    if(e.message==='Verification rejected') return send(403,{error:'Verification failed',placesReserved});
    if(e instanceof QuotaError) {
      console.info('Quota limit',req.url,e.scope);
      return send(429,{error:e.scope,placesReserved});
    }
    if (/^(Details HTTP|Search failed with HTTP) 429$/.test(e.message)) {
      console.info('Google Places quota limit',req.url);
      return send(429,{error:'google',placesReserved});
    }
    if (/^(Assessment HTTP|Database unavailable|Details HTTP|Usage check|Identity unavailable|Monitoring HTTP)/.test(e.message)) console.error(e.message);
    return send(503,{error:e.message.startsWith('Usage check')?'usage-unavailable':'Request unavailable',placesReserved});
  }
});
server.listen(Number(process.env.PORT)||8080,'0.0.0.0');
