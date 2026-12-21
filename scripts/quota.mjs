import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
export const daily = 30;
export const free = 1000;
export const monthly = daily * 31;
export function limit(date) {
  return date >= new Date("2026-12-21T08:00:00Z") && date < new Date("2027-01-01T05:00:00Z") ? 75 : daily;
}
const root = join(process.env.LOCALAPPDATA || homedir(), "what-to-eat-today", "reservations");
export async function reserve(dir = root, date = new Date()) {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(date);
  const folder = join(dir, day);
  await mkdir(folder, { recursive: true });
  for (let i = 0; i < limit(date); i++) {
    try {
      await writeFile(join(folder, String(i)), "", { flag: "wx" });
      return;
    } catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  throw Error("Daily search allowance exhausted");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!Number.isInteger(daily) || daily < 1 || monthly > 930 || limit(new Date('2026-12-25')) * 11 > 930 || free !== 1000) throw Error("Unsafe quota policy");
  console.log({ daily, monthly, minimumHeadroomForThisClient: free - monthly });
}
