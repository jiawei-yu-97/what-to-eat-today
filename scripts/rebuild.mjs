import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const cities = new Set(['Aurora', 'Newmarket', 'Richmond Hill']);
const maxAge = 30 * 24 * 60 * 60 * 1000;
export function buildTextSearchRequest(city) {
  if (!cities.has(city)) throw new Error('Unsupported city');
  return { body: { textQuery: `restaurants in ${city}, Ontario`, includedType: 'restaurant', minRating: 3.5, openNow: true }, fieldMask: 'places.id,places.location,places.rating,places.userRatingCount,places.businessStatus,places.currentOpeningHours.openNow,places.primaryType,places.displayName,nextPageToken' };
}
export function normalize(batches, now = Date.now()) {
  if (!Array.isArray(batches)) throw new TypeError('Expected an array of batches');
  const found = new Map();
  for (const batch of batches) {
    const time = Date.parse(batch.fetchedAt);
    if (!cities.has(batch.searchCity) || !Number.isFinite(time) || time > now || now - time >= maxAge || !Array.isArray(batch.places)) continue;
    for (const p of batch.places) {
      const name = typeof p.displayName === 'string' ? p.displayName : p.displayName?.text ?? '';
      const type = p.primaryType ?? '';
      const lat = p.location?.latitude, lng = p.location?.longitude;
      if (!name.trim() || typeof p.id !== 'string' || !p.id || !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180 || !(p.rating >= 3.5) || !(p.userRatingCount >= 20) || p.businessStatus !== 'OPERATIONAL' || p.currentOpeningHours?.openNow !== true || !(type === 'restaurant' || type.endsWith('_restaurant')) || /fast_food|cafe|coffee/i.test(type) || /tim\s*hortons|starbucks/i.test(name)) continue;
      const old = found.get(p.id);
      if (!old || time > old.time) found.set(p.id, { time, value: { id: p.id, searchCity: batch.searchCity, lat, lng, fetchedAt: batch.fetchedAt } });
    }
  }
  return { places: [...found.values()].map(x => x.value) };
}
export function cacheFile(rows) {
  const fetchedAt = rows.map(p=>p.fetchedAt).sort()[0];
  return { fetchedAt, places: rows.map(p=>({id:p.id, searchCity:p.searchCity, latlon:p.latlon ?? [p.lat,p.lng]})) };
}
async function main() {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error('Usage: node scripts/rebuild.mjs <response.json> [...response.json]');
  const batches = (await Promise.all(files.map(async f => JSON.parse(await readFile(f, 'utf8'))))).flat();
  const output = resolve('data/google-cache.json');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(cacheFile(normalize(batches).places), null, 2) + '\n');
  console.log(`Wrote ${output}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(e => { console.error(e.message); process.exitCode = 1; });
