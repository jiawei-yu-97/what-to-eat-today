import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const output = resolve(process.argv[2] ?? "dist");
await mkdir(resolve(output, "data"), { recursive: true });

// The public site has its own configuration and never loads developer overrides.
const policy = "default-src 'none'; script-src 'self' https://unpkg.com/leaflet@1.9.4/dist/leaflet.js; style-src 'self' https://unpkg.com/leaflet@1.9.4/dist/leaflet.css; img-src 'self' data: https://tile.openstreetmap.org https://unpkg.com/leaflet@1.9.4/dist/images/; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";
const localOverride = /^\s*<script src="config\.local\.js"[^>]*><\/script>$/m;
const html = await readFile("index.html", "utf8");
if (!localOverride.test(html) || !html.includes("<head>")) {
  throw new Error("Review the Pages template before publishing.");
}
await writeFile(resolve(output, "index.html"), html.replace(localOverride, "").replace("<head>", `<head>\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`));
await writeFile(resolve(output, "config.js"), 'window.WTE_CONFIG = Object.freeze({ googleEnabled: false, osmDataUrl: "data/osm-restaurants.json", maxRadiusMeters: 20000, defaultRadiusMeters: 2000, center: { lat: 43.8847, lng: -79.4403 } });\n');
for (const file of ["app.js", "style.css", "data/osm-restaurants.json"]) {
  await copyFile(file, resolve(output, file));
}
