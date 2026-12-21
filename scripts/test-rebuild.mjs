import assert from 'node:assert/strict';
import { normalize, buildTextSearchRequest } from './rebuild.mjs';
const now = Date.parse('2026-12-21T00:00:00Z');
const place = { id: 'a', location: { latitude: 44, longitude: -79 }, rating: 3.5, userRatingCount: 20, businessStatus: 'OPERATIONAL', currentOpeningHours: { openNow: true }, primaryType: 'chinese_restaurant', displayName: { text: 'Example' } };
const batch = (places, fetchedAt = '2026-12-20T00:00:00Z', searchCity = 'Aurora') => ({ places, fetchedAt, searchCity });
assert.equal(normalize([batch([place, place])], now).places.length, 1);
for (const patch of [{ rating: 3.4 }, { userRatingCount: 19 }, { businessStatus: 'CLOSED_TEMPORARILY' }, { currentOpeningHours: {} }, { primaryType: 'fast_food_restaurant' }, { primaryType: 'cafe' }, { displayName: { text: 'Starbucks' } }, { displayName: { text: 'Tim Hortons' } }, { location: {} }]) assert.equal(normalize([batch([{ ...place, ...patch }])], now).places.length, 0);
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
  assert.equal(JSON.parse(options.body).openNow, true);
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

const { reserve, daily } = await import("./quota.mjs");
const testDir = await mkdtemp(join(tmpdir(), "quota-test-"));
const date = new Date("2026-12-01T09:00:00Z");
const attempts = await Promise.allSettled(Array.from({length: daily + 4}, () => reserve(testDir, date)));
assert.equal(attempts.filter(x => x.status === "fulfilled").length, daily);
await assert.rejects(reserve(testDir, date), /exhausted/);
const { rm } = await import("node:fs/promises");
await rm(testDir, {recursive:true});
