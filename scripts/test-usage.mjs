import assert from "node:assert/strict";
import {check,startOfMonth} from "./check-usage.mjs";
assert.equal(startOfMonth(new Date("2027-01-01T07:00Z")), "2026-12-01T08:00:00.000Z");
assert.equal(startOfMonth(new Date("2027-07-11T07:00Z")), "2027-07-01T07:00:00.000Z");
const page = (n,nextPageToken) => ({ok:true,json:async()=>({timeSeries:[{resource:{labels:{service:"places.googleapis.com"}},metric:{labels:{method:"SearchText"}},points:[{value:{int64Value:String(n)}}]}],nextPageToken})});
await check("test","fake",async()=>page(899));
await assert.rejects(check("test","fake",async url=>url.searchParams.has("pageToken")?page(1):page(899,"next")),/ceiling/);
await assert.rejects(check("test","fake",async()=>({ok:true,json:async()=>({})})),/unverified/);
await assert.rejects(check("test",""),/identity/);
assert.equal((await check("test","fake",async()=>page(900),new Date(),false)).text,900);
assert.equal((await check("test","fake",async()=>({ok:true,json:async()=>({})}),new Date(),false)).text,0);
console.log("Monitoring threshold and missing-data tests passed.");

for(const [kind,method,limit] of [['details','GetPlace',4500],['nearby','SearchNearby',900],['aggregate','ComputeInsights',4500]]) {
  const fake=n=>async()=>({ok:true,json:async()=>({timeSeries:[{resource:{labels:{service:kind==='aggregate'?'areainsights.googleapis.com':'places.googleapis.com',method:'v1.'+method}},points:[{value:{int64Value:String(n)}}]}]})});
  assert.equal((await check("test","fake",fake(limit-1)))[kind],limit-1);
  await assert.rejects(check("test","fake",fake(limit)),/ceiling/);
}
