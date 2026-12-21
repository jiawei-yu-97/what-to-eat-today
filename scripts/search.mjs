import { reserve } from "./quota.mjs";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { buildTextSearchRequest, normalize } from "./rebuild.mjs";
import { pathToFileURL } from "node:url";

export async function search(searchCity, env = process.env, request = fetch, claim = reserve) {
  if (env.WTE_ENABLE_GOOGLE !== "true" || !env.GOOGLE_PLACES_SERVER_KEY) {
    throw Error("Google requests disabled. No search made.");
  }
  const { body, fieldMask } = buildTextSearchRequest(searchCity);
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
    places.push(...(page.places ?? []));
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
    const age = Date.now() - Date.parse(row.fetchedAt);
    return !areas.includes(row.searchCity) && age >= 0 && age < 30 * 86400000;
  });
  const places = [...new Map([...keep, ...rows].map(row => [row.id, row])).values()];
  await mkdir("data", { recursive: true });
  await writeFile(file + ".tmp", JSON.stringify({ places }), { mode: 0o600 });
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
