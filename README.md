# What to eat today

Click a spot on the map, set a radius of up to 20 km, and the app picks a random restaurant inside that circle. Filters: minimum Google rating (3.5 stars by default), open at a given time today, and cuisine.

The app is a static site with no build step, so it runs from any local web server and from GitHub Pages.

## How it works

The app combines a stored list with one live lookup per pick:

1. **Stored list.** `scripts/rebuild.mjs` searches Google Places for every restaurant with 3.5 stars or more in the Greater Toronto Area. It writes each one's place ID, location and cuisine types to `data/restaurants.json`.
2. **Pick.** The app keeps the stored restaurants inside your circle that match your cuisine, then tries them in random order. For each one it fetches live details (name, rating, opening hours, open or closed for good) and stops at the first restaurant that passes every filter. It tries at most 10 restaurants per pick.

Google's terms allow keeping place IDs indefinitely and latitude and longitude for 30 days. So rerun the rebuild at least every 30 days, and keep `data/restaurants.json` out of git history. It is listed in `.gitignore`.

## Run it locally

```sh
python3 -m http.server 8000
```

Open http://localhost:8000. With no API key, the app runs in demo mode: 300 made-up restaurants on an OpenStreetMap map.

To use real data:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project with billing turned on, then enable the **Maps JavaScript API** and the **Places API (New)**.
2. Create two API keys:
   - **Browser key:** restricted to the HTTP referrers `http://localhost:8000/*` (and later `https://<you>.github.io/*`) and to the Maps JavaScript API and Places API (New).
   - **Server key:** for the rebuild script only, restricted to the Places API (New). Never put it in a file in this folder.
3. Count the restaurants for free. This step uses only ID searches, which are free:

   ```sh
   GOOGLE_PLACES_SERVER_KEY=... node scripts/rebuild.mjs --count-only
   ```

4. Run the full rebuild. It stops on its own after 4,000 paid Text Search Pro calls; the free allowance is 5,000 a month:

   ```sh
   GOOGLE_PLACES_SERVER_KEY=... node scripts/rebuild.mjs
   ```

5. Create `config.local.js` (ignored by git) with your browser key:

   ```js
   window.WTE_CONFIG.mapsApiKey = "YOUR_BROWSER_KEY";
   ```

Add `?demo` to the URL to switch back to demo data.

## Cost limits

Set daily quotas in Google Cloud Console so a leaked key cannot run up a bill: about 30 Place Details calls and 300 map loads a day, plus a budget alert. Each pick uses 1 to 10 Place Details calls. Rating and opening hours put those calls in Google's Enterprise tier, which has 1,000 free calls a month.

## Not built yet

- GitHub Pages deployment, including a scheduled GitHub Action that reruns the rebuild every few weeks with the server key stored in GitHub Secrets.
