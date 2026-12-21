import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

const output = resolve(process.argv[2] ?? "dist");
assert.deepEqual((await readdir(output, { recursive: true })).map((name) => name.replaceAll(String.fromCharCode(92), "/")).sort(), [
  "app.js", "config.js", "data", "data/demo.json", "index.html", "style.css",
]);
const html = await readFile(resolve(output, "index.html"), "utf8");
assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1]), ["config.js", "app.js"]);
assert.match(html, /Content-Security-Policy" content="default-src 'none';/);
assert.match(html, /connect-src 'self';/);
assert.doesNotMatch(html, /googleapis|gstatic|config\.local\.js/);
for (const name of ["app.js", "config.js", "data/demo.json", "index.html", "style.css"]) {
  assert.doesNotMatch(await readFile(resolve(output, name), "utf8"), /AIza[\w-]{35}/);
}

const calls = [];
const context = {
  window: {},
  document: { getElementById: () => ({}) },
  location: { search: "?googleEnabled=true" },
  URLSearchParams,
  fetch: async (url) => {
    calls.push(url);
    assert.equal(url, "data/demo.json");
    return { json: async () => ({ places: [] }) };
  },
};
runInNewContext(await readFile(resolve(output, "config.js"), "utf8"), context);
assert.equal(context.window.WTE_CONFIG.googleEnabled, false);
assert.equal(context.window.WTE_CONFIG.mapsApiKey, undefined);
const app = await readFile(resolve(output, "app.js"), "utf8");
assert.match(app, /\binit\(\);\s*$/);
const selectedData = await runInNewContext(app.replace(/\binit\(\);\s*$/, "loadData()"), context);
assert.equal(selectedData.demo, true);
assert.deepEqual(calls, ["data/demo.json"]);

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
console.log("Pages allowlist, CSP, demo mode, and both rebuild guards passed.");
