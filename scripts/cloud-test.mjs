import assert from 'node:assert/strict';
import {monthlyUsage,reserve,verifyHuman} from './cloud-quota.mjs';
const counts = new Map();
let writes = [];
let runMetricsAvailable=true;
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
    return {ok:true,json:async()=>({timeSeries:[{resource:{labels:{service:'places.googleapis.com',method:'SearchText'}},points:[{value:{int64Value:'125'}}]}]})};
  }
  const body=JSON.parse(options.body);
  if (url.endsWith(':beginTransaction')) return {ok:true,json:async()=>({transaction:'tx'})};
  if (url.endsWith(':batchGet')) return {ok:true,json:async()=>body.documents.map(name=>counts.has(name)?{found:{name,fields:{count:{integerValue:String(counts.get(name))},until:{integerValue:String(Date.now()+10000)}}}}:{missing:name})};
  if (url.endsWith(':commit')) {writes=body.writes;for(const w of writes) counts.set(w.update.name,Number(w.update.fields.count?.integerValue||1));return {ok:true,json:async()=>({})};}
  throw Error('Unexpected URL '+url);
};
const now=new Date('2026-12-21T12:00:00Z');
for(let i=0;i<6;i++) await reserve('details','client',now);
await assert.rejects(reserve('details','client',now),/Quota exhausted/);
assert.equal(writes.length,4);
await assert.rejects(reserve('details','client',new Date('2026-12-21T15:00:00Z')),/stale/);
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
