# What to eat today

Pages draws three IDs from the Google shortlist. The Cloud Run proxy requests current names, categories and addresses. Filtered searches are intersected with the shortlist. Browser reservations use Pacific days, 15 units per day, 3 per draw or 6 with filters. No Google key is shipped to the browser.

## Local use

Use Node 24 from the repository root. Run `node scripts/build-pages.mjs` then `node scripts/serve.mjs` and visit http://127.0.0.1:8791. Live filters require WTE_ENABLE_GOOGLE=true and GOOGLE_PLACES_SERVER_KEY in the server environment. Keep secrets outside the repository. Local draws request three live details. Changed filters also request a search.

Run `node scripts/expand.mjs` with protected Aggregate access to rebuild the city ID list. The script checks all region counts before replacing the file. It includes operational restaurants rated 3.5 or higher, excludes cafe, coffee_shop and fast_food_restaurant tags and imposes no review minimum. The separate `node scripts/search.mjs --three-cities` search only updates the optional local coordinate cache. The ignored cache holds id, searchCity and latlon with a file-level timestamp. Run `node scripts/purge-cache.mjs` to remove expired data. Keep coordinates out of Git and delete within 30 days. Review [Google terms](https://cloud.google.com/maps-platform/terms/maps-service-terms).

Cloud Run requires a fresh successful usage workflow and Firestore transactions. Daily/monthly ceilings are 145/4500 for details and 30/900 for search. Per IP the combined ceiling is 6 per minute and 30 per day. These limits do not cap the billing account. Local CLI tools use separate reservations. Refresh the container when changing shortlist.json.

## Verification

Run node scripts/test-expand.mjs, node scripts/test-usage.mjs, node scripts/test-rebuild.mjs, node scripts/build-pages.mjs and node scripts/test-pages.mjs dist --release.

Public requests require a one-use reCAPTCHA Enterprise token for the matching action and Pages hostname, with a minimum score of 0.5. The browser site ID is public. Cloud Run uses workload identity for assessments and Secret Manager for Places. Firestore reserves an assessment before calling Google, with ceilings of 200/day and 6,000/month plus 3/minute and 15/day per IP. Missing, invalid or unavailable verification blocks Places. The loopback development server does not require browser verification.
