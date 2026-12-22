# What to eat today

Pages draws three named restaurants from named.json, an independent OpenStreetMap snapshot (© OpenStreetMap contributors, [ODbL 1.0](https://www.openstreetmap.org/copyright)). Missing street addresses fall back to the city. Google ratings and operating status do not apply to this list. The optional Google list contains IDs and cities only. Neither public mode calls Places.

## Local use

Use Node 24 from the repository root. Run `node scripts/build-pages.mjs` then `node scripts/serve.mjs` and visit http://127.0.0.1:8791. Live filters require WTE_ENABLE_GOOGLE=true and GOOGLE_PLACES_SERVER_KEY in the server environment. Keep secrets outside the repository. Local draws request three live details. Changed filters also request a search.

Run `node scripts/expand.mjs` with protected Aggregate access to rebuild the city ID list. The script checks all region counts before replacing the file. It includes operational restaurants rated 3.5 or higher, excludes cafe, coffee_shop and fast_food_restaurant tags and imposes no review minimum. The separate `node scripts/search.mjs --three-cities` search only updates the optional local coordinate cache. The ignored cache holds id, searchCity and latlon with a file-level timestamp. Run `node scripts/purge-cache.mjs` to remove expired data. Keep coordinates out of Git and delete within 30 days. Review [Google terms](https://cloud.google.com/maps-platform/terms/maps-service-terms).

Each page requires a recent successful hourly monitor and a local daily and monthly reservation. Text Search is limited to 900 monthly on this machine. The monitor checks project request counts, including errors, and cannot enforce a billing-account spending cap. Live requests can incur charges. GitHub Pages has no access to the private service or Google credentials.

## Verification

Run node scripts/test-expand.mjs, node scripts/test-usage.mjs, node scripts/test-rebuild.mjs, node scripts/build-pages.mjs and node scripts/test-pages.mjs dist --release.
