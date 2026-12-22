import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync('app.js','utf8');
const store=new Map();
let calls=0, queue=Promise.resolve(),now=Date.parse('2026-12-21T23:55:00Z');
const tab=()=>{
  const context=vm.createContext({
    location:{hostname:'example.com'},document:{getElementById:()=>({append(){}}),createElement:()=>({append(){}})},
    Date:class extends Date{constructor(){super(now)}static now(){return now}},
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    navigator:{locks:{request:(_,fn)=>{const next=queue.then(fn);queue=next.catch(()=>{});return next}}},
    setTimeout:(fn,ms)=>{now+=ms;fn()},AbortSignal,
    fetch:async()=>{calls++;return {ok:calls!==1,json:async()=>[]}}
  });
  return vm.runInContext(app.slice(0,app.indexOf('window.addEventListener'))+';call',context);
};
const a=tab(),b=tab();
await Promise.allSettled(Array.from({length:10},(_,i)=>(i%2?a:b)('/details',{})));
assert.equal(calls,5);
await assert.rejects(a('/details',{}),/limit/);
assert.equal(calls,5);
now=Date.parse('2026-12-22T08:00:01Z');
await b('/details',{});
assert.equal(calls,6);
console.log('Cross-tab cap, failed requests and Pacific rollover passed');
