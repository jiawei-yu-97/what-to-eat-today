import { mkdir, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
export const daily = 30;
export const free = 1000;
export const monthly = 900;
export function limit(date) {
  if (date >= new Date("2026-12-21T08:00:00Z") && date < new Date("2026-12-22T08:00:00Z")) return 500;
  return date >= new Date("2026-12-21T08:00:00Z") && date < new Date("2027-01-01T05:00:00Z") ? 75 : daily;
}
const root = join(process.env.LOCALAPPDATA || homedir(), "what-to-eat-today", "reservations");
export async function checkUsage(date = new Date(), request = fetch) {
  const url = "https://api.github.com/repos/jiawei-yu-97/what-to-eat-today/actions/workflows/usage.yml/runs?branch=main&per_page=1";
  const response = await request(url, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error("Usage check unavailable");
  const body = await response.json();
  const run = body.workflow_runs?.[0];
  const updated = Date.parse(run?.updated_at);
  if (run?.status !== "completed" || run?.conclusion !== "success" || run?.head_branch !== "main" || !Number.isFinite(updated) || updated > date.getTime() || date.getTime() - updated > 2 * 60 * 60 * 1000) throw Error("Usage check failed or stale");
}
export async function reserve(kind = "text", dir = root, date = new Date(), request = fetch) {
  if (!["text", "details", "aggregate", "nearby"].includes(kind)) { request = arguments.length >= 3 ? date : fetch; date = arguments.length >= 2 ? dir : new Date(); dir = kind; kind = "text"; }
  const limits = { text: [limit(date), 900], details: [145, 4500], aggregate: [145, 4500], nearby: [29, 900] };
  const [dayLimit, monthLimit] = limits[kind];
  await checkUsage(date, request);
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(date);
  const folder = kind === "text" ? join(dir, day) : join(dir, kind, day);
  const month = kind === "text" ? join(dir, "months", day.slice(0,7)) : join(dir, kind, "months", day.slice(0,7));
  await mkdir(month, { recursive: true });
  const used = (await readdir(month)).length;
  if (used >= monthLimit) throw Error("Monthly search allowance exhausted");
  await mkdir(folder, { recursive: true });
  for (let i = 0; i < dayLimit; i++) {
    try {
      await writeFile(join(folder, String(i)), "", { flag: "wx" });
      break;
    } catch (error) { if (error.code !== "EEXIST") throw error;
      if (i === dayLimit-1) throw Error("Daily search allowance exhausted"); }
  }
  for (let i = used; i < monthLimit; i++) {
    try {
      await writeFile(join(month, String(i)), "", { flag: "wx" });
      return;
    } catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  throw Error("Monthly search allowance exhausted");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!Number.isInteger(daily) || daily < 1 || monthly !== 900 || limit(new Date('2026-12-25')) * 11 > 930 || free !== 1000) throw Error("Unsafe quota policy");
  console.log({ daily, monthly, minimumHeadroomForThisClient: free - monthly });
}
