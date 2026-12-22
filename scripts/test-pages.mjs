import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const out = process.argv[2] ?? "dist";
const html = await readFile(`${out}/index.html`, "utf8"), app = await readFile(`${out}/app.js`, "utf8"), rows = JSON.parse(await readFile(`${out}/shortlist.json`, "utf8"));
assert.doesNotMatch(html, /config\.local|googleapis|gstatic/);
assert.doesNotMatch(app, /googleapis|fetchFields|mapsApiKey/);
assert.match(app, /query_place_id/);
assert.match(app, /slice\(0, 3\)/);
assert.equal(new Set(rows.map(p => p.id)).size, rows.length);
for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ["id", "searchCity"]);
for (const city of ["Aurora", "Newmarket", "Richmond Hill"]) { assert.ok(html.includes(city)); if (process.argv.includes("--release")) assert.ok(rows.filter(p => p.searchCity === city).length >= 3, `Missing results for ${city}`); }
console.log("Static page and release guards passed.");

const named = JSON.parse(await readFile(out + '/named.json','utf8'));
assert.equal(named.license,'ODbL-1.0');
assert.ok(named.places.every(p=>p.displayName.trim() && p.formattedAddress.includes(p.searchCity)));
for (const city of ['Aurora','Newmarket','Richmond Hill']) assert.ok(named.places.filter(p=>p.searchCity===city).length>=6);
assert.match(html,/OpenStreetMap contributors/);
assert.match(await readFile(out+'/mascot.svg','utf8'),/<svg/);
