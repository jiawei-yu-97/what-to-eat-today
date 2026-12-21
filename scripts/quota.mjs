import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
export const daily = 9;
export const free = 1000;
export const monthly = daily * 31;
const root = join(process.env.LOCALAPPDATA || homedir(), "what-to-eat-today", "reservations");
export async function reserve(dir = root, date = new Date()) {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(date);
  const folder = join(dir, day);
  await mkdir(folder, { recursive: true });
  for (let i = 0; i < daily; i++) {
    try {
      await writeFile(join(folder, String(i)), "", { flag: "wx" });
      return;
    } catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  throw Error("Daily search allowance exhausted");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!Number.isInteger(daily) || daily < 1 || monthly > 300 || free !== 1000) throw Error("Unsafe quota policy");
  console.log({ daily, monthly, minimumHeadroomForThisClient: free - monthly });
}
