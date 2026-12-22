import { reserve } from "./quota.mjs";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { buildTextSearchRequest, normalize, cacheFile } from "./rebuild.mjs";
import { pathToFileURL } from "node:url";

export async function search(searchCity, env = process.env, request = fetch, claim = reserve, filters = null) {
  if (env.WTE_ENABLE_GOOGLE !== "true" || !env.GOOGLE_PLACES_SERVER_KEY) {
    throw Error("Google requests disabled. No search made.");
  }
  let { body, fieldMask } = buildTextSearchRequest(searchCity);
  if (filters) {
    const {rating,price,cuisines} = filters;
    const allowed = ['Chinese','Japanese','Korean','Thai','Indian','Italian','Mexican','Vietnamese','Greek','French','Middle Eastern','Caribbean'];
    if (![3.5,4,4.5].includes(rating) || ![0,1,2,3,4].includes(price) || !Array.isArray(cuisines) || !cuisines.length || cuisines.some(c=>!allowed.includes(c))) throw Error("Invalid filters");
    const custom = new Set(cuisines).size < allowed.length;
    if (!custom && !price && rating===3.5) throw Error("Use the local shortlist");
    if (custom) body.textQuery = cuisines.join(" or ") + " " + body.textQuery;
    body.minRating = rating;
    if (price) body.priceLevels = [["","PRICE_LEVEL_INEXPENSIVE","PRICE_LEVEL_MODERATE","PRICE_LEVEL_EXPENSIVE","PRICE_LEVEL_VERY_EXPENSIVE"][price]];
    fieldMask += ",places.priceLevel,places.types";
  }
  const fetchedAt = new Date().toISOString();
  const places = [];
  const tokens = new Set();
  let pageToken;
  do {
    await claim();
    const response = await request("https://places.googleapis.com/v1/places:searchText", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": env.GOOGLE_PLACES_SERVER_KEY,
        "X-Goog-FieldMask": fieldMask },
      body: JSON.stringify({ ...body, pageSize: 20, pageToken })
    });
    if (!response.ok) throw Error("Search failed with HTTP " + response.status);
    const page = await response.json();
    places.push(...(page.places ?? []).filter(p => !filters || (
      p.rating >= filters.rating && (!filters.price || body.priceLevels.includes(p.priceLevel)) &&
      (new Set(filters.cuisines).size === 12 || filters.cuisines.some(c => p.types?.includes(c.toLowerCase().replaceAll(" ","_")+"_restaurant")))
    )));
    pageToken = page.nextPageToken;
    if (pageToken && (tokens.has(pageToken) || tokens.size >= 2)) throw Error("Incomplete pagination");
    if (pageToken) tokens.add(pageToken);
  } while (pageToken);
  return normalize([{ searchCity, fetchedAt, places }]).places;
}

async function main(city) {
  const file = "data/google-cache.json";
  const areas = city === "--three-cities" ? ["Aurora", "Newmarket", "Richmond Hill"] : [city];
  const rows = [];
  for (const area of areas) {
    const matches = await search(area);
    if (!matches.length) throw Error("Empty search for " + area);
    rows.push(...matches);
  }
  const old = await readFile(file, "utf8").then(JSON.parse).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return { places: [] };
  });
  const keep = old.places.filter(row => {
    const age = Date.now() - Date.parse(row.fetchedAt ?? old.fetchedAt);
    return !areas.includes(row.searchCity) && age >= 0 && age < 30 * 86400000;
  });
  const places = [...new Map([...keep.map(p=>({...p,fetchedAt:p.fetchedAt??old.fetchedAt})), ...rows].map(row => [row.id, row])).values()];
  await mkdir("data", { recursive: true });
  await writeFile(file + ".tmp", JSON.stringify(cacheFile(places)), { mode: 0o600 });
  await rename(file + ".tmp", file);
  if (areas.length === 3) {
    const ids = places.map(({ id, searchCity }) => ({ id, searchCity }));
    await writeFile("shortlist.json", JSON.stringify(ids, null, 2) + "\n");
  }
  console.log(rows.length + " eligible results for " + city);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
