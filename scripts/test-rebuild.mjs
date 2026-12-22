import assert from 'node:assert/strict';
import { cacheFile, normalize, buildTextSearchRequest } from './rebuild.mjs';
const now = Date.parse('2026-12-21T00:00:00Z');
const place = { id: 'a', location: { latitude: 44, longitude: -79 }, rating: 3.5, userRatingCount: 20, businessStatus: 'OPERATIONAL', currentOpeningHours: { openNow: true }, primaryType: 'chinese_restaurant', displayName: { text: 'Example' } };
const batch = (places, fetchedAt = '2026-12-20T00:00:00Z', searchCity = 'Aurora') => ({ places, fetchedAt, searchCity });
assert.equal(normalize([batch([place, place])], now).places.length, 1);
assert.equal(normalize([batch([{ ...place, userRatingCount: 0, currentOpeningHours: { openNow: false } }])], now).places.length, 1);
for (const patch of [{ rating: 3.4 }, { businessStatus: 'CLOSED_TEMPORARILY' }, { primaryType: 'fast_food_restaurant' }, { primaryType: 'cafe' }, { types: ['restaurant', 'coffee_shop'] }, { types: ['restaurant', 'fast_food_restaurant'] }, { displayName: { text: 'Starbucks' } }, { displayName: { text: 'Tim Hortons' } }, { location: {} }]) assert.equal(normalize([batch([{ ...place, ...patch }])], now).places.length, 0);
assert.equal(normalize([batch([place], '2026-11-20T00:00:00Z'), batch([place], '2026-12-22T00:00:00Z'), batch([place], '2026-12-20T00:00:00Z', 'Toronto')], now).places.length, 0);
assert.equal(normalize([batch([place]), batch([place], '2026-12-21T00:00:00Z', 'Newmarket')], now).places[0].searchCity, 'Newmarket');
assert.match(buildTextSearchRequest('Richmond Hill').fieldMask, /places\.primaryType/);
assert.throws(() => buildTextSearchRequest('Toronto'));
console.log('rebuild tests passed');

const { search } = await import("./search.mjs");
let calls = 0;
const rows = await search("Aurora", { WTE_ENABLE_GOOGLE: "true", GOOGLE_PLACES_SERVER_KEY: "fake" }, async (url, options) => {
  calls++;
  assert.equal(url, "https://places.googleapis.com/v1/places:searchText");
  assert.equal(JSON.parse(options.body).openNow, undefined);
  assert.doesNotMatch(options.headers["X-Goog-FieldMask"], /userRatingCount|currentOpeningHours/);
  assert.match(options.headers["X-Goog-FieldMask"], /places\.types/);
  assert.match(JSON.parse(options.body).textQuery, /Aurora/);
  return { ok: true, json: async () => ({ places: [place], nextPageToken: calls < 3 ? "page" + calls : undefined }) };
}, async () => {});
assert.equal(calls, 3);
assert.equal(rows.length, 1);
assert.deepEqual(Object.keys(rows[0]).sort(), ["fetchedAt","id","lat","lng","searchCity"]);

const { purge } = await import("./purge-cache.mjs");
const { mkdtemp, writeFile, readFile, rmdir } = await import("node:fs/promises");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const folder = await mkdtemp(join(tmpdir(), "restaurant-test-"));
const file = join(folder, "cache.json");
await writeFile(file, JSON.stringify({ places: [place, ...rows] }));
const start = Date.parse(rows[0].fetchedAt);
await purge(file, start);
assert.deepEqual(JSON.parse(await readFile(file, "utf8")).places, rows);
await purge(file, start + 30 * 86400000);
await assert.rejects(readFile(file), { code: "ENOENT" });
await rmdir(folder);
console.log("Search and cache deletion tests passed.");

const { reserve: realReserve, daily, checkUsage } = await import("./quota.mjs");
const healthy = async () => ({ ok: true, json: async () => ({ workflow_runs: [{ status: "completed", conclusion: "success", head_branch: "main", updated_at: "2026-12-21T00:00:00Z" }] }) });
const reserve = (dir, date) => realReserve(dir, date, async () => ({ok:true, json:async()=>({workflow_runs:[{status:"completed",conclusion:"success",head_branch:"main",updated_at:date.toISOString()}]})}));
await checkUsage(new Date("2026-12-21T01:00:00Z"), healthy);
await assert.rejects(checkUsage(new Date("2026-12-21T03:00:00Z"), healthy), /stale/);
await assert.rejects(checkUsage(new Date(), async () => ({ok:false})), /unavailable/);
const testDir = await mkdtemp(join(tmpdir(), "quota-test-"));
const date = new Date("2026-12-01T09:00:00Z");
const attempts = await Promise.allSettled(Array.from({length: daily + 4}, () => reserve(testDir, date)));
assert.equal(attempts.filter(x => x.status === "fulfilled").length, daily);
await assert.rejects(reserve(testDir, date), /exhausted/);
const { rm } = await import("node:fs/promises");
await rm(testDir, {recursive:true});

const { limit } = await import("./quota.mjs");
assert.equal(limit(new Date("2026-12-21T08:00:00Z")), 500);
assert.equal(limit(new Date("2026-12-22T08:00:00Z")), 75);
for (const run of [{status:"in_progress",conclusion:null}, {status:"completed",conclusion:"failure"}, {}]) {
  await assert.rejects(checkUsage(new Date("2026-12-21T01:00:00Z"), async () => ({ok:true,json:async()=>({workflow_runs:[{head_branch:"main",updated_at:"2026-12-21T00:00:00Z",...run}]})})), /stale/);
}
await assert.rejects(checkUsage(new Date(), async () => {throw Error("network");}), /network/);
assert.equal(limit(new Date("2027-01-01T04:59:59Z")), 75);
assert.equal(limit(new Date("2027-01-01T05:00:00Z")), 30);
const shared = await mkdtemp(join(tmpdir(), "shared-"));
const today = new Date("2026-12-24T18:00:00Z");
for (let i = 0; i < 74; i++) await reserve(shared, today);
const env = {WTE_ENABLE_GOOGLE:"true", GOOGLE_PLACES_SERVER_KEY:"fake"};
let sent = 0;
const mock = async () => { sent++; return {ok:true,json:async()=>({places:[place]})}; };
const claim = () => reserve(shared, today);
await search("Aurora", env, mock, claim);
await assert.rejects(search("Newmarket", env, mock, claim), /exhausted/);
assert.equal(sent, 1);
await reserve(shared, new Date("2026-12-25T08:00:00Z"));
await rm(shared, {recursive:true});
console.log("Shared limit, next-day reset and January rollover passed.");

const monthDir = await mkdtemp(join(tmpdir(), "month-"));
const { mkdir } = await import("node:fs/promises");
const slots = join(monthDir, "months", "2027-01");
await mkdir(slots, { recursive:true });
for (let i=0; i<899; i++) await writeFile(join(slots,String(i)), "");
const end = new Date("2027-02-01T07:59:00Z");
const contenders = await Promise.allSettled(Array.from({length:5},()=>reserve(monthDir,end)));
assert.equal(contenders.filter(r=>r.status==="fulfilled").length,1);
await assert.rejects(reserve(monthDir,end), /Monthly/);
await reserve(monthDir,new Date("2027-02-01T08:00:00Z"));
await rm(monthDir,{recursive:true});
console.log("Monthly slot 900, concurrent cutoff and Pacific reset passed.");

assert.deepEqual(cacheFile(rows).places, [{id:"a",searchCity:"Aurora",latlon:[44,-79]}]);

let requests=0;
const filtered = {rating:4,price:2,cuisines:['Japanese']};
const responder=async (_,options)=>{
  requests++;
  const body=JSON.parse(options.body);
  assert.equal(body.minRating,4);
  assert.deepEqual(body.priceLevels,['PRICE_LEVEL_MODERATE']);
  const ok={...place,rating:4,priceLevel:'PRICE_LEVEL_MODERATE',types:['japanese_restaurant']};
  return {ok:true,json:async()=>({places:[ok,{...ok,id:'b',rating:3.9},{...ok,id:'c',types:[]},{...ok,id:'d',priceLevel:'PRICE_LEVEL_EXPENSIVE'}]})};
};
assert.deepEqual((await search('Aurora',env,responder,async()=>{},filtered)).map(p=>p.id),['a']);
await assert.rejects(search('Aurora',env,responder,async()=>{throw Error('blocked')},filtered),/blocked/);
assert.equal(requests,1);
console.log('Cuisine, price, rating and blocked requests passed.');
