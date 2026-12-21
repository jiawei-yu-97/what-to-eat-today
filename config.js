// Browser settings. Put your own key in config.local.js (git-ignored) while testing locally.
// The browser key is visible to visitors by design: restrict it in Google Cloud Console
// to your site's address (HTTP referrer) and to the Maps JavaScript and Places APIs.
window.WTE_CONFIG = {
  googleEnabled: false, // Keep Google requests off even when a local key is present.
  mapsApiKey: "",
  // Built by scripts/rebuild.mjs. With no key above, the app uses demoDataUrl instead.
  dataUrl: "data/restaurants.json",
  osmDataUrl: "data/osm-restaurants.json",
  demoDataUrl: "data/demo.json",
  maxRadiusMeters: 20000,
  defaultRadiusMeters: 2000,
  // Stop after this many detail lookups per pick, to protect the free allowance.
  maxDetailLookupsPerPick: 10,
  center: { lat: 43.8847, lng: -79.4403 },
};
