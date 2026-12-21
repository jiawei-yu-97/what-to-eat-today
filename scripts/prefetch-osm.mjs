import { readFile, writeFile } from "node:fs/promises";
import { loadCities } from "./city.mjs";

const query = '[out:json][timeout:60];nwr["amenity"="restaurant"]["name"](43.82,-79.52,44.09,-79.36);out center;';
const source = process.argv[2];
let raw;
if (source) {
  raw = JSON.parse(await readFile(source, "utf8"));
} else {
  const url = new URL("https://overpass-api.de/api/interpreter");
  url.searchParams.set("data", query);
  const response = await fetch(url, {
    headers: { "User-Agent": "WhatToEatToday/1.0 (github.com/jiawei-yu-97/what-to-eat-today)" },
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) throw new Error(`Overpass failed (HTTP ${response.status})`);
  raw = await response.json();
}
if (raw.remark || !raw.elements?.length) throw new Error(raw.remark || "Missing restaurant records.");
const cityAt = await loadCities();
const cities = new Set(["Aurora", "Newmarket", "Richmond Hill"]);
const ids = new Set();
const names = new Set();
const rows = [];
for (const item of raw.elements) {
  const { lat, lon } = item.center ?? item;
  const tags = item.tags ?? {};
  if (tags.amenity !== "restaurant") continue;
  if (/tim\s*hortons?|starbucks|\bcoffee\b|bubble\s*tea/i.test([tags.name, tags.brand, tags.operator].join(" "))) continue;
  if (/^(coffee_shop|coffee|bubble_tea|ice_cream|dessert|donut|tea)$/i.test(tags.cuisine?.trim())) continue;
  if (tags.disused === "yes" || tags.abandoned === "yes" || tags.opening_hours === "off") continue;
  const City = cityAt(lat, lon);
  if (!cities.has(City) || !tags.name?.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  const id = `${item.type}/${item.id}`;
  const duplicate = `${tags.name.trim().toLowerCase()}/${lat.toFixed(4)}/${lon.toFixed(4)}`;
  if (ids.has(id) || names.has(duplicate)) continue;
  ids.add(id);
  names.add(duplicate);
  const cuisine = [...new Set((tags.cuisine ?? "").split(";").map((part) => part.trim()).filter(Boolean))];
  const address = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  rows.push({ id, lat, lng: lon, City, cuisine, name: tags.name.trim(), address });
}
if ([...cities].some((city) => rows.filter((row) => row.City === city).length < 3)) {
  throw new Error("OSM snapshot does not have enough restaurants for all three cities.");
}
rows.sort((a, b) => a.id.localeCompare(b.id));
const cuisines = [...new Set(rows.flatMap((row) => row.cuisine))].sort();
const places = rows.map(({ id, lat, lng, City, cuisine }) => ({ id, lat, lng, City, c: cuisine.map((name) => cuisines.indexOf(name)) }));
const details = Object.fromEntries(rows.map(({ id, name, address }) => [id, { name, address }]));
const snapshot = {
  source: "OpenStreetMap contributors", license: "ODbL-1.0",
  generatedAt: raw.osm3s?.timestamp_osm_base ?? new Date().toISOString(), cuisines, places, details,
};
await writeFile("data/osm-restaurants.json", JSON.stringify(snapshot) + "\n");
for (const city of cities) console.log(city, places.filter((row) => row.City === city).length);
