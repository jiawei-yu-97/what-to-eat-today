import assert from 'node:assert/strict';
import {reserve} from './cloud-quota.mjs';
const counts = new Map();
let writes = [];
globalThis.fetch = async (url, options={}) => {
  if (url.startsWith('http://metadata.')) return {ok:true,json:async()=>({access_token:'test'})};
  if (url.startsWith('https://api.github.com/')) return {ok:true,json:async()=>({workflow_runs:[{status:'completed',conclusion:'success',head_branch:'main',updated_at:'2026-12-21T12:00:00Z'}]})};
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

for (const [kind,daily,monthly] of [['details',145,4500],['text',30,900]]) {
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
