# What to eat today

Click a spot on the map, set a radius of up to 20 km, and the app picks a random restaurant inside that circle. Filters: minimum Google rating (3.5 stars by default), cuisine, price range, and search area. The City menu lists municipalities in the dataset. City and radius filters apply together.

The app is a static site with no build step. It runs from any local web server and is published to GitHub Pages with a local OpenStreetMap snapshot of Aurora, Newmarket, and Richmond Hill. The workflow tests each build before deploying an allowlisted artifact. A daily run retests the local safeguards without deploying, reading Cloud usage, or invoking Google APIs.

Refresh the public restaurant snapshot with `node scripts/prefetch-osm.mjs`, then review and commit `data/osm-restaurants.json`. This uses only OpenStreetMap. Restaurant and boundary data © OpenStreetMap contributors, distributed under the [ODbL](https://www.openstreetmap.org/copyright).

## How it works

The app combines a stored list with up to 10 live lookups per pick:

1. **Stored list.** `scripts/rebuild.mjs` searches Google Places for restaurants with 3.5 stars or more in the Greater Toronto Area. It writes each one's place ID (Google's identifier for one business), location and cuisine types to `data/restaurants.json`. Very dense spots can miss a few places; the script prints a warning when that happens.
2. **Pick.** The app keeps the stored restaurants inside your circle that match your cuisine, then tries them in random order. For each one it makes a Place Details lookup, a live Google request for the restaurant's name, address and whether it has closed permanently. The lookup also asks for the rating, cuisine or price, but only when a filter needs them. It stops at the first restaurant that passes every filter, after at most 10 lookups.

Google's terms allow keeping place IDs indefinitely, but latitude and longitude only for 30 days. So rerun the rebuild at least every 30 days, and keep `data/restaurants.json` out of git history.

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
