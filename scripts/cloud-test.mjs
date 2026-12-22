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

