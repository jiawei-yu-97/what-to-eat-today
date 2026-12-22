import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

const output = resolve(process.argv[2] ?? "dist");
await mkdir(output, { recursive: true });

// The public site has its own configuration and never loads developer overrides.
const policy = "default-src 'none'; script-src 'self' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://www.gstatic.com/recaptcha/ https://www.google.com/recaptcha/; frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/; connect-src 'self' https://www.google.com/recaptcha/ https://wte-api-q4lxklcdsq-uc.a.run.app; base-uri 'none'; form-action 'none'";
const localOverride = /<script src="config\.local\.js"[^>]*><\/script>/m;
const html = await readFile("index.html", "utf8");
if (!localOverride.test(html) || !html.includes("<head>")) {
  throw new Error("Review the Pages template before publishing.");
}

for (const file of ["app.js", "style.css", "shortlist.json", "mascot.svg"]) {
  await copyFile(file, resolve(output, file));
}

const hash = createHash("sha256").update(await readFile("shortlist.json")).digest("hex").slice(0,12);
await writeFile(resolve(output, "config.js"), (await readFile("config.js","utf8")).replace('data/google-cache.json', 'shortlist.json?v=' + hash).replace('googleEnabled: false', 'publicIds: true, googleEnabled: false'));
// Change the URLs when bytes change so a new document cannot load stale assets.
let page = html.replace(localOverride, "").replace("<head>", `<head>\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`);
for (const file of ["app.js", "style.css", "config.js"]) {
  const bytes = await readFile(resolve(output, file));
  const version = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  page = page.replace(`"${file}"`, `"${file}?v=${version}"`);
}
await writeFile(resolve(output, "index.html"), page);
