#!/usr/bin/env node
// Builds data/restaurants.json: every restaurant with 3.5+ stars in a bounding box,
// with location and cuisine types. Google allows keeping place IDs indefinitely and
// latitude/longitude for 30 days, so rerun this at least every 30 days.
//
// Usage:
//   GOOGLE_PLACES_SERVER_KEY=... node scripts/rebuild.mjs --count-only   # free: IDs only
//   GOOGLE_PLACES_SERVER_KEY=... node scripts/rebuild.mjs                # full rebuild
// Options: --bbox south,west,north,east   --max-pro-calls N   --out path

import { writeFile } from "node:fs/promises";

import { loadCities } from "./city.mjs";

if (process.env.WTE_ENABLE_GOOGLE !== "true") {
  console.error("Google requests disabled. No data was fetched.");
  process.exit(1);
}

const KEY = process.env.GOOGLE_PLACES_SERVER_KEY;
if (!KEY) {
  console.error("Set GOOGLE_PLACES_SERVER_KEY.");
  process.exit(1);
}

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};

// Greater Toronto Area, roughly Burlington/Milton to Clarington and up to Georgina.
const [south, west, north, east] = opt("--bbox", "43.40,-80.15,44.35,-78.65").split(",").map(Number);
const COUNT_ONLY = args.includes("--count-only");
const MAX_PRO_CALLS = Number(opt("--max-pro-calls", "4000"));
const OUT = opt("--out", "data/restaurants.json");
const MIN_RATING = 3.5;
const MIN_TILE_DEG = 0.004; // About 400 m; below this a full tile is accepted as is.
const CONCURRENCY = 4;

const CUISINES = [
  "american_restaurant", "barbecue_restaurant", "brazilian_restaurant", "breakfast_restaurant",
  "brunch_restaurant", "chinese_restaurant", "fast_food_restaurant", "french_restaurant",
  "greek_restaurant", "hamburger_restaurant", "indian_restaurant", "indonesian_restaurant",
  "italian_restaurant", "japanese_restaurant", "korean_restaurant", "lebanese_restaurant",
  "mediterranean_restaurant", "mexican_restaurant", "middle_eastern_restaurant", "pizza_restaurant",
  "ramen_restaurant", "seafood_restaurant", "spanish_restaurant", "steak_house", "sushi_restaurant",
  "thai_restaurant", "turkish_restaurant", "vegan_restaurant", "vegetarian_restaurant",
  "vietnamese_restaurant",
];

// "IDs only" field masks are billed as Text Search Essentials (IDs Only), which is free.
// Adding places.location makes the call Text Search Pro (5,000 free per month).
const MASK_IDS = "places.id,nextPageToken";
const MASK_PRO = "places.id,places.location,nextPageToken";

const stats = { freeCalls: 0, proCalls: 0 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function searchPage(type, rect, mask, pageToken) {
  const body = {
    textQuery: type.replace(/_/g, " "),
    includedType: type,
    strictTypeFiltering: true,
    minRating: MIN_RATING,
    pageSize: 20,
    locationRestriction: {
      rectangle: { low: { latitude: rect.s, longitude: rect.w }, high: { latitude: rect.n, longitude: rect.e } },
    },
  };
  if (pageToken) body.pageToken = pageToken;

  for (let attempt = 0; attempt < 5; attempt++) {
    if (mask === MASK_PRO) {
      if (stats.proCalls >= MAX_PRO_CALLS) throw new Error(`Stopped at --max-pro-calls ${MAX_PRO_CALLS}.`);
      stats.proCalls++;
    } else {
      stats.freeCalls++;
    }
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": mask },
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();
    const text = await res.text();
    if (res.status === 429 || res.status >= 500) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    throw new Error(`HTTP ${res.status} for ${type}: ${text}`);
  }
  throw new Error(`Gave up after retries for ${type}.`);
}

// Text Search returns at most 60 results (3 pages of 20) per query.
async function searchTile(type, rect, mask) {
  const places = [];
  let token;
  for (let page = 0; page < 3; page++) {
    const json = await searchPage(type, rect, mask, token);
    places.push(...(json.places ?? []));
    token = json.nextPageToken;
    if (!token) break;
  }
  return { places, full: places.length >= 60 };
}

function split(rect) {
  const mLat = (rect.s + rect.n) / 2;
  const mLng = (rect.w + rect.e) / 2;
  return [
    { s: rect.s, w: rect.w, n: mLat, e: mLng },
    { s: rect.s, w: mLng, n: mLat, e: rect.e },
    { s: mLat, w: rect.w, n: rect.n, e: mLng },
    { s: mLat, w: mLng, n: rect.n, e: rect.e },
  ];
}

// Splits tiles into quarters until each returns fewer than 60 results. Returns leaf tiles.
async function tile(type, root) {
  const leaves = [];
  const queue = [root];
  while (queue.length) {
    const batch = queue.splice(0, CONCURRENCY);
    const results = await Promise.all(batch.map((r) => searchTile(type, r, MASK_IDS)));
    results.forEach((res, i) => {
      const r = batch[i];
      if (res.full && r.n - r.s > MIN_TILE_DEG) queue.push(...split(r));
      else leaves.push({ rect: r, ids: res.places.map((p) => p.id), capped: res.full });
    });
  }
  return leaves;
}

async function main() {
  const root = { s: south, w: west, n: north, e: east };

  console.log("Pass 1: tiling restaurants (free, IDs only)...");
  const leaves = await tile("restaurant", root);
  const ids = new Set(leaves.flatMap((l) => l.ids));
  await writeFile(opt("--ids-out", "data/place-ids.json"), JSON.stringify({ bbox: root, ids: [...ids].sort() }));
  const estPro = leaves.reduce((sum, l) => sum + Math.max(1, Math.ceil(l.ids.length / 20)), 0);
  const capped = leaves.filter((l) => l.capped).length;
  console.log(`  ${ids.size} restaurants with ${MIN_RATING}+ stars in ${leaves.length} tiles.`);
  console.log(`  Estimated Text Search Pro calls for pass 2: ${estPro}.`);
  if (capped) console.log(`  Warning: ${capped} tiles still hit 60 at minimum size; some places may be missing.`);
  if (COUNT_ONLY) return console.log(`Free calls: ${stats.freeCalls}.`);

  const cityAt = await loadCities();
  console.log("Pass 2: locations (Text Search Pro)...");
  const locations = new Map();
  for (let i = 0; i < leaves.length; i += CONCURRENCY) {
    const batch = leaves.slice(i, i + CONCURRENCY).filter((l) => l.ids.length > 0);
    const results = await Promise.all(batch.map((l) => searchTile("restaurant", l.rect, MASK_PRO)));
    for (const res of results) for (const p of res.places) locations.set(p.id, p.location);
  }

  console.log("Pass 3: cuisines (free, IDs only)...");
  const cuisineOf = new Map();
  const usedCuisines = [];
  for (const type of CUISINES) {
    let typeLeaves;
    try {
      typeLeaves = await tile(type, root);
    } catch (err) {
      console.warn(`  Skipping ${type}: ${err.message.slice(0, 120)}`);
      continue;
    }
    const idx = usedCuisines.push(type) - 1;
    let n = 0;
    for (const l of typeLeaves) for (const id of l.ids) {
      if (!cuisineOf.has(id)) cuisineOf.set(id, new Set());
      cuisineOf.get(id).add(idx);
      n++;
    }
    console.log(`  ${type}: ${n}`);
  }

  const places = [...locations].map(([id, loc]) => ({
    id,
    City: cityAt(loc.latitude, loc.longitude),
    lat: Number(loc.latitude.toFixed(5)),
    lng: Number(loc.longitude.toFixed(5)),
    c: [...(cuisineOf.get(id) ?? [])],
  }));
  const out = { generatedAt: new Date().toISOString(), bbox: root, minRating: MIN_RATING, cuisines: usedCuisines, places };
  await writeFile(OUT, JSON.stringify(out));
  console.log(`Wrote ${places.length} places to ${OUT}.`);
  console.log(`Calls: ${stats.freeCalls} free, ${stats.proCalls} Text Search Pro.`);
}

main().catch((err) => {
  console.error(err.message);
  console.error(`Calls so far: ${stats.freeCalls} free, ${stats.proCalls} Text Search Pro.`);
  process.exit(1);
});
