import { readFile, rename, writeFile, unlink } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export async function purge(file = "data/google-cache.json", now = Date.now()) {
  let raw;
  try { raw = await readFile(file, "utf8"); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  const { places, fetchedAt } = JSON.parse(raw);
  const current = places.filter(row => {
    const age = now - Date.parse(row.fetchedAt ?? fetchedAt);
    return age >= 0 && age < 30 * 86400000;
  });
  if (!current.length) return unlink(file);
  if (current.length === places.length) return;
  await writeFile(file + ".tmp", JSON.stringify({ fetchedAt, places: current }), { mode: 0o600 });
  await rename(file + ".tmp", file);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await purge();
