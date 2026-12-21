import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { buildTextSearchRequest, normalize } from "./rebuild.mjs";
import { pathToFileURL } from "node:url";

export async function search(searchCity, env = process.env, request = fetch) {
  if (env.WTE_ENABLE_GOOGLE !== "true" || !env.GOOGLE_PLACES_SERVER_KEY) {
    throw Error("Google requests disabled. No search made.");
  }
  const { body, fieldMask } = buildTextSearchRequest(searchCity);
  const fetchedAt = new Date().toISOString();
  const response = await request("https://places.googleapis.com/v1/places:searchText", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": env.GOOGLE_PLACES_SERVER_KEY,
      "X-Goog-FieldMask": fieldMask },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw Error("Search failed with HTTP " + response.status);
  const { places = [] } = await response.json();
  return normalize([{ searchCity, fetchedAt, places }]).places;
}

async function main(city) {
  const file = "data/google-cache.json";
  const rows = await search(city);
  const old = await readFile(file, "utf8").then(JSON.parse).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return { places: [] };
  });
  const keep = old.places.filter(row => {
    const age = Date.now() - Date.parse(row.fetchedAt);
    return row.searchCity !== city && age >= 0 && age < 30 * 86400000;
  });
  const places = [...new Map([...keep, ...rows].map(row => [row.id, row])).values()];
  await mkdir("data", { recursive: true });
  await writeFile(file + ".tmp", JSON.stringify({ places }), { mode: 0o600 });
  await rename(file + ".tmp", file);
  console.log(rows.length + " eligible results for " + city);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
