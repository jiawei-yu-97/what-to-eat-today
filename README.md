# What to eat today

Google-only local migration. This branch runs offline tests and deliberately does not deploy an empty site.

## Data flow

A user-initiated search follows up to three pages of Google Places Text Search for Aurora, Newmarket or Richmond Hill, Ontario. It is a sample. The search city is a query label, not a verified municipal boundary. A repeated ID belongs to the latest search. Open status reflects the search instant.

The local cache contains only ID, search city, coordinates and retrieval time. Rating >= 3.5, at least 20 reviews, operational status, open now and restaurant type are required. Coffee chains and fast food are excluded. Default draws make no API requests. Click a Google Maps link to see the name and current details.

## Local operation

- Node 24. Run node scripts/test-rebuild.mjs, node scripts/build-pages.mjs dist-google and node scripts/test-pages.mjs dist-google.
- scripts/search.mjs takes one quoted city argument. It requires WTE_ENABLE_GOOGLE=true and GOOGLE_PLACES_SERVER_KEY in the local process. Leave disabled under a zero-spend requirement. Use --three-cities for a complete paginated pass and an ID-only shortlist. No retries. Each page consumes a local reservation. A single query can return at most 60 places.
- scripts/rebuild.mjs accepts authorized input batches with searchCity, fetchedAt and places. Use synthetic fixtures for tests. Never commit raw responses or credentials.
- Serve the source directory on loopback only. The browser reads data/google-cache.json. Google Maps and live filters require a separate restricted browser key and explicit googleEnabled in ignored config.local.js. Both can incur charges.
- The app excludes expired rows. Run node scripts/purge-cache.mjs to remove them from disk. Arrange deletion before the 30-day deadline if using real coordinates. No background cleanup is installed.
- The static build includes only the ID shortlist and search labels. It excludes the coordinate cache and local overrides. CI checks the configured daily ceiling against a 31-day month. It has no access to billing metrics. The local reservation counter is machine-specific. Pages deployment requires all three cities. Review the [service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) and [platform terms](https://cloud.google.com/maps-platform/terms) before enabling live access.

The CLI shares one daily request pool across cities. Every page reserves a slot before sending. The cap is 75 during the December 2026 rollout and 30 starting January 1, 2027 (Toronto time). Daily counters reset at Pacific midnight. This machine-local policy cannot measure other clients or billing-account usage.
