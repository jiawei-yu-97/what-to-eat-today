import { pathToFileURL } from "node:url";
export function startOfMonth(now) {
  const month = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Los_Angeles"}).format(now).slice(0,7);
  const noon = new Date(month + "-01T12:00:00Z");
  const hour = Number(new Intl.DateTimeFormat("en-GB",{hour:"2-digit",timeZone:"America/Los_Angeles"}).format(noon));
  return new Date(noon.getTime() - hour*3600000).toISOString();
}
export async function check(project, token, request=fetch, now=new Date()) {
  if (!project || !token) throw Error("Missing read-only monitoring identity");
  const url = new URL("https://monitoring.googleapis.com/v3/projects/" + encodeURIComponent(project) + "/timeSeries");
  url.search = new URLSearchParams({
    filter:'metric.type="serviceruntime.googleapis.com/api/request_count" AND resource.type="consumed_api" AND resource.labels.service="places.googleapis.com"',
    "interval.startTime":startOfMonth(now), "interval.endTime":now.toISOString(),
    "aggregation.alignmentPeriod":"3600s", "aggregation.perSeriesAligner":"ALIGN_SUM"
  });
  let count = 0, observed = false;
  do {
    const res = await request(url,{headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(30000)});
    if(!res.ok) throw Error("Monitoring HTTP "+res.status);
    const page = await res.json();
    if(page.executionErrors?.length || page.unreachable?.length) throw Error("Incomplete monitoring response");
    for(const series of page.timeSeries ?? []) {
      for(const point of series.points ?? []) {
        const n = Number(point.value.int64Value);
        if(!Number.isSafeInteger(n) || n < 0) throw Error("Invalid request count");
        observed = true;
        count += n;
        if(count >= 900) throw Error("Monthly request ceiling reached. Pause searches.");
      }
    }
    if(!page.nextPageToken) break;
    url.searchParams.set("pageToken",page.nextPageToken);
  } while(true);
  if(!observed) throw Error("No monitoring samples. Usage unverified.");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await check(process.env.PROJECT, process.env.ACCESS_TOKEN);
  console.log("Observed Places usage below the shared monthly threshold.");
}
