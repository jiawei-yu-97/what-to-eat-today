# What to eat today

Choose City or Map at the top of the page. More filters opens the left drawer. Default draws sample up to three restaurants from the local snapshot. Google ratings, review counts, prices and current opening status are unavailable in the public build.

The app is a static site with no build step. It runs from any local web server and is published to GitHub Pages with a local OpenStreetMap snapshot of Aurora, Newmarket, and Richmond Hill. The workflow tests each build before deploying an allowlisted artifact. A daily run retests the local safeguards without deploying, reading Cloud usage, or invoking Google APIs.

Refresh the public restaurant snapshot with `node scripts/prefetch-osm.mjs`, then review and commit `data/osm-restaurants.json`. This uses only OpenStreetMap. Restaurant and boundary data © OpenStreetMap contributors, distributed under the [ODbL](https://www.openstreetmap.org/copyright).

## Data sources

The public snapshot includes named OSM restaurants only. City matching uses OSM coordinates and municipal boundaries. Google Places coordinates must not be used for point-in-polygon analysis. Google mode is disabled by default. Its live results require at least 3.5 stars, 20 reviews and operational status. A search-time open flag cannot verify hours at a later draw.

## Run it locally

```sh
python3 -m http.server 8000
```

Open http://localhost:8000. With no API key, the app runs in demo mode: 300 made-up restaurants on an OpenStreetMap map.

Google calls are paused by default. The browser uses demo data unless `googleEnabled` is explicitly true in the local configuration. The rebuild script exits before network access unless `WTE_ENABLE_GOOGLE=true` is set, even in count-only mode. Keep both off while the cost limit is zero. No automatic monthly restart is configured.

For reference, real data requires the following setup:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project with billing turned on, then enable the **Maps JavaScript API** and the **Places API (New)**.
2. Create two API keys:
   - **Browser key:** restricted to the Maps JavaScript API and Places API (New), and to requests from your own pages (HTTP referrers `http://localhost:8000/*`, and later `https://<you>.github.io/*`).
   - **Server key:** for the rebuild script only, restricted to the Places API (New). Never put it in a file in this folder.
3. Count the restaurants. This step requests only place IDs, which Google does not charge for:

   ```sh
   GOOGLE_PLACES_SERVER_KEY=... node scripts/rebuild.mjs --count-only
   ```

   Both modes save the deduplicated first-pass IDs to `data/place-ids.json` (override with `--ids-out`). A full rebuild uses [OpenStreetMap](https://www.openstreetmap.org/copyright) municipal boundaries to assign `City` locally. Unmatched coordinates remain available under All.

4. Run the full rebuild. Requesting locations makes each search a Text Search Pro call, which has 5,000 free calls a month. The script stops after 4,000 of them in one run, but it does not count earlier runs in the same month. `data/restaurants.json` is already in `.gitignore`.

   ```sh
   GOOGLE_PLACES_SERVER_KEY=... node scripts/rebuild.mjs
   ```

5. Create `config.local.js` (ignored by git) with your browser key:

   ```js
   window.WTE_CONFIG.mapsApiKey = "YOUR_BROWSER_KEY";
   ```

Add `?demo` to the URL to switch back to demo data.

## Cost limits

With default filters, a pick usually takes 1 Place Details lookup in Google's Pro price tier, which has 5,000 free calls a month. Setting a minimum rating or price range adds rating or price to the request, which moves it to the Enterprise tier (1,000 free a month). Those picks can take up to 10 lookups. In Google Cloud Console, set daily quotas of about 30 Place Details calls and 300 map loads, so a leaked key hits a daily limit. Add a budget alert to warn you of any spend.

Free allowances are from [Google's pricing page](https://developers.google.com/maps/billing-and-pricing/pricing), checked 2026-12-21.

## Not built yet

- GitHub Pages deployment, including a scheduled GitHub Action that reruns the rebuild every few weeks with the server key stored in GitHub Secrets.
