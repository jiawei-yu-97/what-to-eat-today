import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

const output = resolve(process.argv[2] ?? "dist");
assert.deepEqual((await readdir(output, { recursive: true })).map((name) => name.replaceAll(String.fromCharCode(92), "/")).sort(), [
  "app.js", "config.js", "data", "data/osm-restaurants.json", "index.html", "style.css",
]);
const html = await readFile(resolve(output, "index.html"), "utf8");
assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1].split("?")[0]), ["config.js", "app.js"]);
assert.match(html, /app\.js\?v=[a-f0-9]{12}/);
assert.match(html, /Content-Security-Policy" content="default-src 'none';/);
assert.match(html, /connect-src 'self';/);
assert.doesNotMatch(html, /googleapis|gstatic|config\.local\.js/);
for (const name of ["app.js", "config.js", "data/osm-restaurants.json", "index.html", "style.css"]) {
  assert.doesNotMatch(await readFile(resolve(output, name), "utf8"), /AIza[\w-]{35}/);
}

const snapshot = JSON.parse(await readFile(resolve(output, "data/osm-restaurants.json"), "utf8"));
for (const details of Object.values(snapshot.details)) {
  assert.doesNotMatch(details.name, /tim\s*hortons?|starbucks|\bcoffee\b/i);
}
assert.equal(snapshot.license, "ODbL-1.0");
assert.deepEqual([...new Set(snapshot.places.map((row) => row.City))].sort(), ["Aurora", "Newmarket", "Richmond Hill"]);
assert.equal(new Set(snapshot.places.map((row) => row.id)).size, snapshot.places.length);
assert.ok(snapshot.places.every((row) => snapshot.details[row.id]?.name && Number.isFinite(row.lat) && Number.isFinite(row.lng)));
assert.doesNotMatch(html, /open-at|opening hours/i);

const calls = [];
const context = {
  window: {},
  document: { getElementById: () => ({}) },
  location: { search: "?googleEnabled=true" },
  URLSearchParams,
  fetch: async (url) => {
    calls.push(url);
    assert.match(url, /^data\/osm-restaurants\.json\?v=[a-f0-9]{12}$/);
    return { ok: true, json: async () => ({ places: [] }) };
  },
};
runInNewContext(await readFile(resolve(output, "config.js"), "utf8"), context);
assert.equal(context.window.WTE_CONFIG.googleEnabled, false);
assert.equal(context.window.WTE_CONFIG.mapsApiKey, undefined);
const app = await readFile(resolve(output, "app.js"), "utf8");
assert.doesNotMatch(app, /regularOpeningHours|currentOpeningHours|isOpenAt/);
assert.match(app, /\binit\(\);\s*$/);
const selectedData = await runInNewContext(app.replace(/\binit\(\);\s*$/, "loadData()"), context);
assert.equal(selectedData.places.length, 0);
assert.deepEqual(calls, [context.window.WTE_CONFIG.osmDataUrl]);

const elements = new Map();
function element() {
  return {
    children: [], value: "", checked: false,
    querySelectorAll() { return this.options ?? []; },
    replaceChildren() { this.children = []; },
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.children.push(child); },
    showModal() { this.open = true; },
  };
}
context.document = {
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  },
  createElement: element,
};
assert.doesNotMatch(html, /mode-circle|id="radius"|id="map"|mode-switch/);
context.snapshot = snapshot;
context.fetch = () => assert.fail("A default draw must not issue a network request.");
context.google = { maps: { importLibrary: () => assert.fail("Default draw requested Google Places.") } };
await runInNewContext(app.replace(/\binit\(\);\s*$/, "data = snapshot; pick()"), { ...context });
const cards = elements.get("result").children;
assert.equal(cards.length, 3);
assert.ok(cards.every((card) => card.children.at(-1).href.startsWith("https://www.google.com/maps/search/?")));
assert.equal(elements.get("results-dialog").open, true);

const options = snapshot.cuisines.map((value) => ({ value, checked: true }));
elements.get("cuisine").options = options;
const selected = options.find((option) => snapshot.places.some((row) =>
  row.c.includes(snapshot.cuisines.indexOf(option.value)),
));
context.selectedCuisine = selected.value;
runInNewContext(app.replace(/\binit\(\);\s*$/, `
  data = snapshot;
  if (candidates().length !== snapshot.places.length) throw Error("All cuisines should include untagged places.");
  for (const option of els.cuisine.options) option.checked = option.value === selectedCuisine;
  const subset = candidates();
  if (!subset.length || subset.some((row) => !row.c.some((i) => data.cuisines[i] === selectedCuisine))) {
    throw Error("The cuisine subset returned unexpected rows.");
  }
  for (const option of els.cuisine.options) option.checked = false;
  if (candidates().length) throw Error("No selected cuisines should return no results.");
`), { ...context });

for (const args of [[], ["--count-only"]]) {
  const result = spawnSync(process.execPath, [
    "--import", "data:text/javascript,globalThis.fetch=()=>{throw Error('Unexpected network request')}",
    "scripts/rebuild.mjs", ...args,
  ], {
    encoding: "utf8",
    env: { ...process.env, GOOGLE_PLACES_SERVER_KEY: "synthetic-test-key", WTE_ENABLE_GOOGLE: "" },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Google requests disabled. No data was fetched./);
  assert.doesNotMatch(result.stderr, /Unexpected network request/);
}
console.log("Pages allowlist, CSP, offline data, and both rebuild guards passed.");
