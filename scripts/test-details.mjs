import assert from 'node:assert/strict';
import {details} from './details.mjs';
const ids=['a','b','c'], allowed=new Set(ids), env={WTE_ENABLE_GOOGLE:'true',GOOGLE_PLACES_SERVER_KEY:'test'};
let calls=0, claims=0;
const request=async(url,options)=>{
  assert.equal(options.headers['X-Goog-FieldMask'],'displayName,primaryTypeDisplayName,formattedAddress,types');
  assert.equal(claims,3);calls++;
  return {ok:true,json:async()=>({displayName:{text:'Example'},primaryTypeDisplayName:{text:'Thai restaurant'},formattedAddress:'Main St',types:url.includes('/a?')?['restaurant','vietnamese_restaurant']:[]})};
};
const claim=async kind=>{assert.equal(kind,'details');claims++};
for(const bad of [[],['a','a','b'],['a','b','x']]) await assert.rejects(details(bad,allowed,env,request,claim));
await assert.rejects(details(ids,allowed,env,request,async()=>{throw Error('limit')}));
assert.equal(calls,0);
const rows=await details(ids,allowed,env,request,claim);
assert.equal(calls,3);
assert.equal(rows[0].primaryTypeDisplayName,'Vietnamese');
assert.equal(rows[1].primaryTypeDisplayName,'Thai restaurant');
console.log('Details allowlist, field mask and cutoff passed');
