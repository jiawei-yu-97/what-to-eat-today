import { createHash } from 'node:crypto';
import { checkUsage } from './quota.mjs';
const project=process.env.WTE_PROJECT || 'test';
let verified=0;
const base = 'https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents';
const root = 'projects/'+project+'/databases/(default)/documents';
async function token() {
  const r = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {headers:{'Metadata-Flavor':'Google'}, signal:AbortSignal.timeout(5000)});
  if (!r.ok) throw Error('Identity unavailable');
  return (await r.json()).access_token;
}
async function call(path, options={}) {
  const access = await token();
  const r = await fetch(base + path, {...options,headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},signal:AbortSignal.timeout(10000)});
  if (!r.ok) throw Error('Database unavailable: '+r.status);
  return r.json();
}
export async function reserve(kind, ip, date = new Date()) {
  if(date.getTime() < verified || date.getTime()-verified>=60000){await checkUsage(date);verified=date.getTime();}
  const day = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(date);
  const hash = createHash('sha256').update(ip).digest('hex');
  const minute = Math.floor(date.getTime()/60000);
  const scope=kind==='captcha'?'verification':'ip';
  const names = [`quota/${kind}-day-${day}`,`quota/${kind}-month-${day.slice(0,7)}`,`quota/${scope}-day-${day}-${hash}`,`quota/${scope}-minute-${minute}-${hash}`];
  const limits = kind === 'captcha' ? [200,6000,15,3] : kind === 'details' ? [145,4500,30,6] : [30,900,30,6];
  for (let attempt=0; attempt<2; attempt++) {
    const tx = await call(':beginTransaction',{method:'POST',body:'{}'});
    try {
      const rows = await call(':batchGet',{method:'POST',body:JSON.stringify({documents:names.map(n=>root+'/'+n),transaction:tx.transaction})});
      const byName = new Map(rows.map(r=>[r.found?.name || r.missing,r.found]));
      if (names.some(n=>!byName.has(root+'/'+n))) throw Error('Incomplete read');
      const writes = names.map((n,i)=>{
        const doc = byName.get(root+'/'+n), count=doc ? Number(doc.fields?.count?.integerValue) : 0;
        if (!Number.isSafeInteger(count) || count < 0 || count >= limits[i]) throw Error('Quota exhausted');
        return {update:{name:root+'/'+n,fields:{count:{integerValue:String(count+1)}}}};
      });
      await call(':commit',{method:'POST',body:JSON.stringify({transaction:tx.transaction,writes})});
      return;
    } catch(e) { await call(':rollback',{method:'POST',body:JSON.stringify({transaction:tx.transaction})}).catch(()=>{}); if (e.message==='Quota exhausted' || attempt===1) throw e; }
  }
}

export async function verifyHuman(value,action,ip,siteKey=process.env.WTE_SITE_KEY,claim=reserve) {
  if (!siteKey || !['details','filter'].includes(action) || typeof value!=='string' ||
      value.length<40 || value.length>12000 || /[\s,]/.test(value)) return false;
  await claim('captcha',ip);
  const access=await token();
  const r=await fetch('https://recaptchaenterprise.googleapis.com/v1/projects/'+project+'/assessments',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
    headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
    body:JSON.stringify({event:{token:value,siteKey,expectedAction:action}})
  });
  if (!r.ok) throw Error('Assessment HTTP '+r.status);
  const {tokenProperties:t,riskAnalysis:risk}=await r.json();
  return t?.valid===true && t.hostname==='jiawei-yu-97.github.io' && t.action===action &&
    Number.isFinite(risk?.score) && risk.score>=0.5 && risk.score<=1;
}
