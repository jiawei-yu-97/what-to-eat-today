import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync('app.js','utf8');
const store=new Map();
let calls=0, queue=Promise.resolve(),now=Date.parse('2026-12-21T23:55:00Z'), responseOverride;
const tab=(hostname='localhost')=>{
  const context=vm.createContext({
    location:{hostname},document:{getElementById:()=>({append(){}}),createElement:()=>({append(){}})},
    Date:class extends Date{constructor(){super(now)}static now(){return now}},
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    navigator:{locks:{request:(_,fn)=>{const next=queue.then(fn);queue=next.catch(()=>{});return next}}},
    setTimeout:(fn,ms)=>{if(ms<10000){now+=ms;fn()}},AbortSignal,
    window:{grecaptcha:{enterprise:{ready:fn=>fn(),execute:async()=> 'captcha-test'}}},
    fetch:async(_url,options)=>{calls++;return responseOverride?.(options) ?? {ok:calls!==1,json:async()=>[]}}
  });
  return vm.runInContext(app.slice(0,app.indexOf('window.addEventListener'))+';({call,dailyLimit})',context);
};
const {call:a}=tab(), {call:b}=tab();
await Promise.allSettled(Array.from({length:10},(_,i)=>(i%2?a:b)('/details',{})));
assert.equal(calls,5);
await assert.rejects(a('/details',{}),/limit/);
assert.equal(calls,5);
now=Date.parse('2026-12-22T08:00:01Z');
await b('/details',{});
assert.equal(calls,6);
console.log('Cross-tab cap, failed requests and Pacific rollover passed');

const {dailyLimit,call:premium}=tab('jiawei-yu-97.github.io');
assert.equal(dailyLimit(),15);
store.set('wte-quota-grant',JSON.stringify({day:'2026-12-22',grant:'a'.repeat(43)}));
assert.equal(dailyLimit(),75);
responseOverride=()=>({status:429,ok:false,json:async()=>({error:'rate',placesReserved:0})});
await assert.rejects(premium('/details',{}),/this minute/);
const beforeFailure=store.get('wte-google-quota-v1');
responseOverride=()=>({status:503,ok:false,json:async()=>({error:'usage-unavailable',placesReserved:0})});
await assert.rejects(premium('/details',{}),/Usage verification/);
assert.equal(JSON.parse(store.get('wte-google-quota-v1')).used,JSON.parse(beforeFailure).used);
responseOverride=({headers})=>{
  assert.equal(headers['X-Quota-Grant'],'a'.repeat(43));
  return {ok:true,json:async()=>[]};
};
for (let i=0;i<24;i++) await premium('/details',{});
await assert.rejects(premium('/details',{}),/daily Google request limit/i);
now=Date.parse('2026-12-23T08:00:01Z');
assert.equal(dailyLimit(),15);
console.log('Unlocked browser cap and Pacific expiration passed');
