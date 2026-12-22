# What to eat today

Choose Aurora, Newmarket or Richmond Hill and draw three distinct Google Maps links. The published site loads a static shortlist once. Drawing again does not call Places. Search cities reflect the query, not verified municipal boundaries. Results are sampled, and opening status reflects the time of search.

## Local use

Use Node 24 from the repository root. Run `node scripts/build-pages.mjs` then `node scripts/serve.mjs` and visit http://127.0.0.1:8791. Live filters require WTE_ENABLE_GOOGLE=true and GOOGLE_PLACES_SERVER_KEY in the server environment. Keep secrets outside the repository. Only changed filters trigger live requests on a draw. Reset all to use the saved shortlist.

Run `node scripts/search.mjs --three-cities` for a manual search of up to three pages per city. Each result must be an operational restaurant open at search time with at least 20 reviews and 3.5 stars. Cafe and fast-food primary types and selected chains are excluded. The ignored cache holds id, searchCity and latlon with a file-level timestamp. Run `node scripts/purge-cache.mjs` to remove expired data. Keep coordinates out of Git and delete within 30 days. Review [Google terms](https://cloud.google.com/maps-platform/terms/maps-service-terms).

Each page requires a recent successful hourly monitor and a local daily and monthly reservation. The monthly limit of 900 covers this machine. The monitor checks project request counts, including errors, and cannot enforce a billing-account spending cap. Live requests can incur charges. GitHub Pages has no access to the private service or Google credentials.

## Verification

Run node scripts/test-usage.mjs, node scripts/test-rebuild.mjs, node scripts/build-pages.mjs and node scripts/test-pages.mjs dist --release.
