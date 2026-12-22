import { pathToFileURL } from "node:url";
export const MONTHLY_PLACES_LIMITS = {text:900,details:4500,nearby:900,aggregate:4500};
export function startOfMonth(now) {
  const month = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Los_Angeles"}).format(now).slice(0,7);
  const noon = new Date(month + "-01T12:00:00Z");
  const hour = Number(new Intl.DateTimeFormat("en-GB",{hour:"2-digit",timeZone:"America/Los_Angeles"}).format(noon));
  return new Date(noon.getTime() - hour*3600000).toISOString();
}
export async function check(project, token, request=fetch, now=new Date(), enforce=true) {
  if (!project || !token) throw Error("Missing read-only monitoring identity");
  const url = new URL("https://monitoring.googleapis.com/v3/projects/" + encodeURIComponent(project) + "/timeSeries");
  url.search = new URLSearchParams({
    filter:'metric.type="serviceruntime.googleapis.com/api/request_count" AND resource.type="consumed_api" AND (resource.labels.service="places.googleapis.com" OR resource.labels.service="areainsights.googleapis.com")',
    "interval.startTime":startOfMonth(now), "interval.endTime":now.toISOString(),
    "aggregation.alignmentPeriod":"3600s", "aggregation.perSeriesAligner":"ALIGN_SUM"
  });
  const counts = { text: 0, details: 0, nearby: 0, aggregate: 0 };
  let observed = false;
  do {
    const res = await request(url,{headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(30000)});
    if(!res.ok) throw Error("Monitoring HTTP "+res.status);
    const page = await res.json();
    if(page.executionErrors?.length || page.unreachable?.length) throw Error("Incomplete monitoring response");
    for(const series of page.timeSeries ?? []) {
      const service = series.resource?.labels?.service;
      const method = series.resource?.labels?.method ?? series.metric?.labels?.method;
      let kind;
      if (service === "areainsights.googleapis.com") kind = "aggregate";
      else if (service === "places.googleapis.com") {
        if (typeof method !== "string") throw Error("Unknown Places method");
        if (/(?:^|[./])SearchText$/.test(method)) kind = "text";
        else if (/(?:^|[./])GetPlace$/.test(method)) kind = "details";
        else if (/(?:^|[./])SearchNearby$/.test(method)) kind = "nearby";
        else throw Error("Unknown Places method: " + method);
      } else throw Error("Unknown service");
      for(const point of series.points ?? []) {
        const n = Number(point.value.int64Value);
        if(!Number.isSafeInteger(n) || n < 0) throw Error("Invalid request count");
        observed = true;
        counts[kind] += n;
        if(enforce && counts[kind] >= MONTHLY_PLACES_LIMITS[kind]) throw Error("Monthly request ceiling reached. Pause searches.");
      }
    }
    if(!page.nextPageToken) break;
    url.searchParams.set("pageToken",page.nextPageToken);
  } while(true);
  if(enforce && !observed) throw Error("No monitoring samples. Usage unverified.");
  return counts;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await check(process.env.PROJECT, process.env.ACCESS_TOKEN));
  console.log("Observed API usage below the independent monthly thresholds.");
}

