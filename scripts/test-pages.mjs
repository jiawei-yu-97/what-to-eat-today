import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

const output = resolve(process.argv[2] ?? "dist");
assert.deepEqual((await readdir(output, { recursive: true })).map((name) => name.replaceAll(String.fromCharCode(92), "/")).sort(), [
  "app.js", "config.js", "index.html", "shortlist.json", "style.css",
]);
const html = await readFile(resolve(output, "index.html"), "utf8");
assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1].split("?")[0]), ["config.js", "app.js"]);
assert.match(html, /app\.js\?v=[a-f0-9]{12}/);
assert.match(html, /Content-Security-Policy" content="default-src 'none';/);
assert.match(html, /connect-src 'self';/);
assert.doesNotMatch(html, /googleapis|gstatic|config\.local\.js/);
for (const name of ["app.js", "config.js", "index.html", "shortlist.json", "style.css"]) {
  assert.doesNotMatch(await readFile(resolve(output, name), "utf8"), /AIza[\w-]{35}/);
}

const published = JSON.parse(await readFile(resolve(output, "shortlist.json"), "utf8"));
if (process.argv.includes("--release")) {
  for (const city of ["Aurora", "Newmarket", "Richmond Hill"]) {
    assert.ok(published.filter(p => p.searchCity === city).length >= 3, "Missing results for " + city);
  }
}
assert.ok(published.length >= 3);
assert.equal(new Set(published.map(p => p.id)).size, published.length);
for (const row of published) {
  assert.deepEqual(Object.keys(row).sort(), ["id", "searchCity"]);
  assert.match(row.id, /^[a-zA-Z0-9_-]{10,}$/);
  assert.ok(["Aurora", "Newmarket", "Richmond Hill"].includes(row.searchCity));
}
const snapshot = { places: Array.from({ length: 4 }, (_, i) => ({
  id: "test-" + i, lat: 44 + i / 10, lng: -79, searchCity: i ? "Aurora" : "Newmarket",
  fetchedAt: new Date().toISOString()
})) };
snapshot.places.push({ ...snapshot.places[0], id: "expired", fetchedAt: new Date(Date.now() - 30 * 86400000).toISOString() });
const calls = [];
const context = {
  window: {},
  document: { getElementById: () => ({}) },
  location: { search: "?googleEnabled=true" },
  URLSearchParams,
  fetch: async (url) => {
    calls.push(url);
    assert.match(url, /^shortlist[.]json[?]v=[a-f0-9]{12}$/);
    return { ok: true, json: async () => [] };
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
assert.deepEqual(calls, [context.window.WTE_CONFIG.dataUrl]);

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
context.document.getElementById("mode-city").checked = true;
context.snapshot = snapshot;
context.fetch = () => assert.fail("A default draw must not issue a network request.");
context.google = { maps: { importLibrary: () => assert.fail("Default draw requested Google Places.") } };
await runInNewContext(app.replace(/\binit\(\);\s*$/, "data = snapshot; pick()"), { ...context });
const cards = elements.get("result").children;
assert.equal(cards.length, 3);
assert.ok(cards.every((card) => card.children.at(-1).href.startsWith("https://www.google.com/maps/search/?")));
assert.equal(elements.get("results-dialog").open, true);

const ids = cards.map(card => new URL(card.children.at(-1).href).searchParams.get("query_place_id"));
assert.equal(new Set(ids).size, 3);
assert.ok(ids.every(id => id?.startsWith("test-")));
runInNewContext(app.replace(/init\(\);\s*$/, `
  data = snapshot;
  if (candidates().length !== 4) throw Error("Expiry guard failed");
  els.city.value = "Aurora";
  if (candidates().length !== 3) throw Error("City filter failed");
  els.modeCity.checked = false;
  center = {lat:44, lng:-79};
  if (candidates().length !== 1) throw Error("Radius filter failed");
`), { ...context });
const blocked = spawnSync(process.execPath, ["scripts/search.mjs", "Aurora"], {
  encoding: "utf8", env: { ...process.env, GOOGLE_PLACES_SERVER_KEY: "test", WTE_ENABLE_GOOGLE: "" },
});
assert.equal(blocked.status, 1);
assert.match(blocked.stderr, /disabled/);
console.log("Offline draw, city, radius, expiry and release guards passed.");
