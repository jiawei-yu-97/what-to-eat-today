import { createHash } from 'node:crypto';
import { checkUsage } from './quota.mjs';
import { check, cloudRunUsage, MONTHLY_PLACES_LIMITS } from './check-usage.mjs';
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
export const pacificDay = date => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(date);
const CAPTCHA_MONTHLY_LIMIT=6000;
export class QuotaError extends Error {
  constructor(scope) { super('Quota exhausted'); this.scope=scope; }
}
export async function reserve(kind, ip, date = new Date(), unlocked = false) {
  if ((kind==='details'||kind==='text') && (date.getTime() < verified || date.getTime()-verified>=60000)) {
    await checkUsage(date); verified=date.getTime();
  }
  const day = pacificDay(date);
  const hash = createHash('sha256').update(ip).digest('hex');
  const minute = Math.floor(date.getTime()/60000);
  const scope=kind==='captcha'?'verification':(['unlock','usage'].includes(kind)?kind+'-ip':'ip');
  const names = [`quota/${kind}-day-${day}`,`quota/${kind}-month-${day.slice(0,7)}`,`quota/${scope}-day-${day}-${hash}`,`quota/${scope}-minute-${minute}-${hash}`];
  const limits = {
    captcha: [200,CAPTCHA_MONTHLY_LIMIT,unlocked?75:15,unlocked?8:3],
    unlock: [50,500,5,2],
    usage: [20,200,5,2],
    details: [145,MONTHLY_PLACES_LIMITS.details,unlocked?75:30,unlocked?15:6],
    text: [30,MONTHLY_PLACES_LIMITS.text,unlocked?75:30,unlocked?15:6]
  }[kind];
  for (let attempt=0; attempt<2; attempt++) {
    const tx = await call(':beginTransaction',{method:'POST',body:'{}'});
    try {
      const rows = await call(':batchGet',{method:'POST',body:JSON.stringify({documents:names.map(n=>root+'/'+n),transaction:tx.transaction})});
      const byName = new Map(rows.map(r=>[r.found?.name || r.missing,r.found]));
      if (names.some(n=>!byName.has(root+'/'+n))) throw Error('Incomplete read');
      const writes = names.map((n,i)=>{
        const doc = byName.get(root+'/'+n), count=doc ? Number(doc.fields?.count?.integerValue) : 0;
        if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid quota counter');
        if (count >= limits[i]) throw new QuotaError(['project-day','project-month','client-day','rate'][i]);
        return {update:{name:root+'/'+n,fields:{count:{integerValue:String(count+1)}}}};
      });
      await call(':commit',{method:'POST',body:JSON.stringify({transaction:tx.transaction,writes})});
      return;
    } catch(e) { await call(':rollback',{method:'POST',body:JSON.stringify({transaction:tx.transaction})}).catch(()=>{}); if (e instanceof QuotaError || attempt===1) throw e; }
  }
}

export async function verifyHuman(value,action,ip,siteKey=process.env.WTE_SITE_KEY,claim=reserve) {
  if (!siteKey || !['details','filter','unlock','usage'].includes(action) || typeof value!=='string' ||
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

export async function monthlyUsage(date = new Date()) {
  const month=pacificDay(date).slice(0,7);
  const name=root+'/quota/captcha-month-'+month;
  const access=await token();
  const [counts, captcha, cloudRun]=await Promise.all([
    check(project,access,fetch,date,false),
    call(':batchGet',{method:'POST',body:JSON.stringify({documents:[name]})}),
    cloudRunUsage(project,access,fetch,date)
      .then(rows=>({available:true,rows}))
      .catch(()=>({available:false}))
  ]);
  const record=captcha.find(row=>row.found?.name===name || row.missing===name);
  const assessments=record?.missing ? 0 : Number(record?.found?.fields?.count?.integerValue);
  if (!Number.isSafeInteger(assessments) || assessments<0) throw Error('Invalid verification count');
  const rows=[
    ['Text Search','text'], ['Place Details','details'], ['Nearby Search','nearby'], ['Places Aggregate','aggregate']
  ].map(([label,key])=>({label,used:counts[key],limit:MONTHLY_PLACES_LIMITS[key]}));
  rows.push({label:'reCAPTCHA assessments',used:assessments,limit:CAPTCHA_MONTHLY_LIMIT});
  return {month,rows:rows.map(row=>({...row,remaining:Math.max(0,row.limit-row.used)})),cloudRun};
}
