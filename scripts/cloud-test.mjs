import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash,createHmac} from 'node:crypto';
import {cachedMonthlyUsage,checkUsagePasswordAttempt,monthlyUsage,reserve,verifyHuman} from './cloud-quota.mjs';
const counts = new Map();
const documents = new Map();
let writes = [];
let runMetricsAvailable=true;
let placesReports=0;
let placesCount=125, placesMonitoringAvailable=true;
globalThis.fetch = async (url, options={}) => {
  url=String(url);
  if (url.startsWith('http://metadata.')) return {ok:true,json:async()=>({access_token:'test'})};
  if (url.startsWith('https://api.github.com/')) return {ok:true,json:async()=>({workflow_runs:[{status:'completed',conclusion:'success',head_branch:'main',updated_at:'2026-12-21T12:00:00Z'}]})};
  if (url.startsWith('https://monitoring.googleapis.com/')) {
    const query=new URL(url).searchParams;
    if (query.get('filter').includes('run.googleapis.com/')) {
      if (!runMetricsAvailable) return {ok:false,status:503};
      const filter=query.get('filter');
      assert.match(filter,/service_name="wte-api"/);
      assert.match(filter,/location="us-central1"/);
      const firstPage=!query.has('pageToken');
      const value=filter.includes('request_count') ? {int64Value:firstPage?'40':'3'} :
        filter.includes('cpu') ? {doubleValue:29.3} : {doubleValue:360001};
      const nextPageToken=filter.includes('request_count') && firstPage?'next':undefined;
      return {ok:true,json:async()=>({timeSeries:[{points:[{value}]}],nextPageToken})};
    }
    placesReports++;
    if (!placesMonitoringAvailable) return {ok:false,status:503};
    return {ok:true,json:async()=>({timeSeries:[{resource:{labels:{service:'places.googleapis.com',method:'SearchText'}},points:[{value:{int64Value:String(placesCount)}}]}]})};
  }
  const body=JSON.parse(options.body);
  if (url.endsWith(':beginTransaction')) return {ok:true,json:async()=>({transaction:'tx'})};
  if (url.endsWith(':batchGet')) return {ok:true,json:async()=>body.documents.map(name=>{
    if (counts.has(name)) return {found:{name,fields:{count:{integerValue:String(counts.get(name))}}}};
    if (documents.has(name)) return {found:{name,fields:documents.get(name)}};
    return {missing:name};
  })};
  if (url.endsWith(':commit')) {
    writes=body.writes;
    for (const {update} of writes) {
      if (update.fields.count) counts.set(update.name,Number(update.fields.count.integerValue));
      else documents.set(update.name,update.fields);
    }
    return {ok:true,json:async()=>({})};
  }
  if (url.endsWith(':rollback')) return {ok:true,json:async()=>({})};
  throw Error('Unexpected URL '+url);
};
const now=new Date('2026-12-21T12:00:00Z');
for(let i=0;i<6;i++) await reserve('details','client',now);
await assert.rejects(reserve('details','client',now),/Quota exhausted/);
assert.equal(writes.length,4);
const staleDate=new Date('2026-12-21T15:00:00Z');
await reserve('details','client',staleDate);
assert.equal(placesReports,1);
await reserve('details','client',new Date(+staleDate+1000));
assert.equal(placesReports,1);
placesCount=900;
await assert.rejects(reserve('details','client',new Date(+staleDate+60000)),/Usage check unavailable/);
placesCount=125; placesMonitoringAvailable=false;
await assert.rejects(reserve('details','client',new Date(+staleDate+60000)),/Usage check unavailable/);
placesMonitoringAvailable=true;
console.log('Cloud quota tests passed');

for (const [kind,daily,monthly] of [['details',145,4500],['text',30,900],['captcha',200,6000]]) {
  for (const [period,maximum] of [['day-2026-12-21',daily],['month-2026-12',monthly]]) {
    counts.clear();
    const key='projects/'+(process.env.WTE_PROJECT||'test')+'/databases/(default)/documents/quota/'+kind+'-'+period;
    counts.set(key,maximum-1);
    await reserve(kind,'first',now);
    await assert.rejects(reserve(kind,'second',now),/Quota exhausted/);
    assert.equal(counts.get(key),maximum);
  }
}
counts.clear();
for(let i=0;i<30;i++) await reserve(i%2?'text':'details','shared',new Date(+now+Math.floor(i/6)*60000));
await assert.rejects(reserve('text','shared',new Date(+now+360000)),/Quota exhausted/);
console.log('Global day/month and shared IP daily limits passed');

counts.clear();
for(let i=0;i<16;i++) await reserve('details','unlocked',new Date(+now+Math.floor(i/15)*60000),true);
counts.clear();
for(let i=0;i<75;i++) await reserve('details','unlocked',new Date(+now+Math.floor(i/15)*60000),true);
await assert.rejects(reserve('details','unlocked',new Date(+now+5*60000),true),{scope:'client-day'});
counts.clear();
for(let i=0;i<5;i++) await reserve('unlock','unlocked',new Date(+now+i*60000));
await assert.rejects(reserve('unlock','unlocked',new Date(+now+5*60000)),/Quota exhausted/);
assert.equal(counts.has('projects/'+(process.env.WTE_PROJECT||'test')+'/databases/(default)/documents/quota/details-day-2026-12-21'),false);
const report=await monthlyUsage(now);
assert.equal(report.month,'2026-12');
assert.deepEqual(report.rows[0],{label:'Text Search',used:125,limit:900,remaining:775});
assert.equal(report.rows.length,5);
assert.deepEqual(report.cloudRun,{available:true,rows:[
  {label:'Requests',unit:'requests',used:43,limit:2_000_000,remaining:1_999_957},
  {label:'CPU',unit:'vCPU-seconds',used:29.3,limit:180_000,remaining:179970.7},
  {label:'Memory',unit:'GiB-seconds',used:360001,limit:360_000,remaining:0}
]});
runMetricsAvailable=false;
const degraded=await monthlyUsage(now);
assert.deepEqual(degraded.cloudRun,{available:false});
assert.equal(degraded.rows.length,5);
console.log('Unlocked cap, separate password attempt limit and usage report passed');

for(let i=0;i<5;i++) {
  await checkUsagePasswordAttempt('usage-client',true,now);
  await checkUsagePasswordAttempt('usage-client',false,now);
}
for(const correct of [false,true]) {
  await assert.rejects(checkUsagePasswordAttempt('usage-client',correct,now),{scope:'usage-password-day'});
}
await checkUsagePasswordAttempt('other-client',true,now);
await checkUsagePasswordAttempt('usage-client',true,new Date(+now+86_400_000));

const before=placesReports;
const [firstSnapshot, concurrent]=await Promise.all([cachedMonthlyUsage(now),cachedMonthlyUsage(now)]);
assert.deepEqual(firstSnapshot,concurrent);
assert.equal(firstSnapshot.updatedAt,now.toISOString());
assert.deepEqual(await cachedMonthlyUsage(new Date(+now+299_999)),firstSnapshot);
assert.equal(placesReports,before+1);
assert.equal((await cachedMonthlyUsage(new Date(+now+300_000))).updatedAt,firstSnapshot.refreshAfter);
assert.equal(placesReports,before+2);
console.log('Only failed passwords count, Pacific rollover and five-minute snapshot refresh passed');

const metadata=globalThis.fetch;
let result, calls=0;
globalThis.fetch=async(url,options)=>{
  if(!url.endsWith('/assessments')) return metadata(url,options);
  calls++; assert.equal(JSON.parse(options.body).event.expectedAction,'details');
  return {ok:true,json:async()=>result};
};
const verify=(value='x'.repeat(100),claim=async kind=>assert.equal(kind,'captcha'))=>verifyHuman(value,'details','client','public-test',claim);
assert.equal(await verify(''),false);
await assert.rejects(verify(undefined,async()=>{throw Error('Quota exhausted')}),/Quota exhausted/);
assert.equal(calls,0);
const t={valid:true,hostname:'jiawei-yu-97.github.io',action:'details'};
for (const [patch,score,allowed] of [[{},0.5,true],[{},0.3,false],[{valid:false},1,false],[{hostname:'invalid.example'},1,false],[{action:'filter'},1,false],[{},undefined,false]]) {
  result={tokenProperties:{...t,...patch},riskAnalysis:{score}};
  assert.equal(await verify(),allowed);
}
console.log('Verification identity, action, score and cap passed');

const key=Buffer.alloc(32,7), testPassword='synthetic-test-password';
const usageVerifier=createHmac('sha256',key).update('password:usage:'+testPassword).digest('base64');
const unlockVerifier=createHmac('sha256',key).update('password:unlock:'+testPassword).digest('base64');
process.env.WTE_QUOTA_UNLOCK=JSON.stringify({signingKey:key.toString('base64'),usageVerifier,unlockVerifier});
process.env.WTE_SITE_KEY='public-test';
let handler, assessments=0;
http.createServer=fn=>{handler=fn;return {listen(){}};};
globalThis.fetch=async (url,options)=>{
  if (!String(url).endsWith('/assessments')) return metadata(url,options);
  assessments++;
  return {ok:true,json:async()=>({tokenProperties:{...t,action:'usage'},riskAnalysis:{score:0.9}})};
};
await import('./cloud-server.mjs');
async function usageRequest(body,header={},ip='test-ip',url='/usage') {
  const req={url,method:'POST',headers:{
    origin:'https://jiawei-yu-97.github.io','content-type':'application/json','x-forwarded-for':ip,...header
  },async *[Symbol.asyncIterator](){yield JSON.stringify(body);}};
  const response={};
  await handler(req,{writeHead(status){response.status=status;},end(payload){response.body=JSON.parse(payload);}});
  return response;
}
// An exhausted restaurant verification allowance must never block usage login.
counts.set('projects/test/databases/(default)/documents/quota/verification-day-'+
  new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(new Date())+'-'+
  createHash('sha256').update('test-ip').digest('hex'),15);
await assert.rejects(reserve('captcha','test-ip'),{scope:'client-day'});
for(let i=0;i<3;i++) {
  const unlocked=await usageRequest({password:testPassword},{},'test-ip','/unlock');
  assert.equal(unlocked.status,200);
  assert.match(unlocked.body.grant,/^[\w-]{43}$/);
}
const login=await usageRequest({password:testPassword});
assert.equal(login.status,200);
assert.ok(Date.parse(login.body.expiresAt)-Date.now()>29*60_000);
const grantHeader={'x-usage-grant':login.body.grant};
const refreshed=await usageRequest({},grantHeader);
assert.equal(refreshed.status,200);
assert.equal(refreshed.body.updatedAt,login.body.updatedAt);
assert.equal(await usageRequest({},grantHeader,'different-ip').then(r=>r.status),401);
const past=Date.now()-1000;
const signature=createHmac('sha256',key).update(JSON.stringify(['usage-session','test-ip',past,usageVerifier])).digest('base64url');
assert.equal(await usageRequest({}, {'x-usage-grant':past+'.'+signature}).then(r=>r.status),401);
for (let i=0;i<10;i++) assert.equal((await usageRequest({},grantHeader)).status,200);
for (let i=0;i<4;i++) assert.equal((await usageRequest({password:testPassword})).status,200);
assert.equal((await usageRequest({password:testPassword})).status,429);
assert.equal((await usageRequest({},grantHeader)).status,200);
assert.equal(assessments,0);
console.log('Usage route issues 30-minute grants and rejects expired or different-IP grants');
