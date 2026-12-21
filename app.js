"use strict";

const cfg = window.WTE_CONFIG;
// Demo mode uses made-up restaurants on an OpenStreetMap map, so it needs no Google key.
// Google's terms do not allow showing Google place data on a non-Google map, so real data
// always uses the Google map.
let demoMode = cfg.googleEnabled !== true || !cfg.mapsApiKey || new URLSearchParams(location.search).has("demo");

const els = {
  badge: document.getElementById("mode-badge"),
  radius: document.getElementById("radius"),
  radiusLabel: document.getElementById("radius-label"),
  minRating: document.getElementById("min-rating"),
  cuisine: document.getElementById("cuisine"),
  city: document.getElementById("city"),
  openAt: document.getElementById("open-at"),
  count: document.getElementById("candidate-count"),
  pick: document.getElementById("pick"),
  result: document.getElementById("result"),
};

let data = null;
let mapView = null;
let center = null;
let radius = cfg.defaultRadiusMeters;

function loadScript(src, attrs = {}) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    Object.assign(s, { src, async: true, ...attrs });
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

// Both map views expose the same small interface: onClick, setCircle, setMarker.
async function createGoogleMap(el) {
  await new Promise((resolve, reject) => {
    window.__wteMapsReady = resolve;
    const params = new URLSearchParams({ key: cfg.mapsApiKey, v: "weekly", loading: "async", callback: "__wteMapsReady" });
    loadScript(`https://maps.googleapis.com/maps/api/js?${params}`).catch(reject);
  });
  const map = new google.maps.Map(el, { center: cfg.center, zoom: 12, clickableIcons: false, streetViewControl: false });
  let circle = null;
  let marker = null;
  return {
    onClick: (cb) => map.addListener("click", (e) => cb(e.latLng.toJSON())),
    // onEdit fires when the user drags the circle or its edge on the map.
    setCircle(c, r, onEdit) {
      if (!circle) {
        circle = new google.maps.Circle({
          map, center: c, radius: r, editable: true, draggable: true,
          fillColor: "#0b6bcb", fillOpacity: 0.12, strokeColor: "#0b6bcb", strokeWeight: 2,
        });
        const emit = () => onEdit(circle.getCenter().toJSON(), circle.getRadius());
        circle.addListener("radius_changed", emit);
        circle.addListener("dragend", emit);
        return;
      }
      if (circle.getRadius() !== r) circle.setRadius(r);
      const cur = circle.getCenter().toJSON();
      if (cur.lat !== c.lat || cur.lng !== c.lng) circle.setCenter(c);
    },
    setMarker(pos, title) {
      marker?.setMap(null);
      marker = new google.maps.Marker({ map, position: pos, title });
    },
  };
}

async function createDemoMap(el) {
  const css = document.createElement("link");
  Object.assign(css, {
    rel: "stylesheet",
    href: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
    integrity: "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H",
    crossOrigin: "",
  });
  document.head.appendChild(css);
  await loadScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", {
    integrity: "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH",
    crossOrigin: "",
  });
  const map = L.map(el).setView([cfg.center.lat, cfg.center.lng], 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);
  let circle = null;
  let marker = null;
  return {
    onClick: (cb) => map.on("click", (e) => cb({ lat: e.latlng.lat, lng: e.latlng.lng })),
    setCircle(c, r) {
      if (!circle) circle = L.circle(c, { radius: r, color: "#0b6bcb", fillOpacity: 0.12 }).addTo(map);
      circle.setLatLng(c);
      circle.setRadius(r);
    },
    setMarker(pos, title) {
      marker?.remove();
      marker = L.marker(pos, { title }).addTo(map);
    },
  };
}

async function loadData() {
  if (!demoMode) {
    const res = await fetch(cfg.dataUrl, { cache: "no-cache" });
    if (res.ok) return res.json();
    if (res.status !== 404) throw new Error(`Restaurant data request failed (HTTP ${res.status}).`);
    demoMode = true;
  }
  els.badge.hidden = false;
  const res = await fetch(cfg.demoDataUrl);
  return { ...(await res.json()), demo: true };
}

function distanceMeters(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function candidates() {
  if (!center) return [];
  const city = els.city.value;
  const cuisine = els.cuisine.value;
  const cuisineIdx = cuisine ? data.cuisines.indexOf(cuisine) : -1;
  return data.places.filter(
    (p) => (!city || p.City === city) && (cuisineIdx < 0 || p.c.includes(cuisineIdx)) && distanceMeters(center, p) <= radius,
  );
}

function updateCount() {
  els.radiusLabel.textContent = `${(radius / 1000).toFixed(1)} km`;
  if (!center) return;
  const n = candidates().length;
  els.count.textContent = `${n} restaurant${n === 1 ? "" : "s"} with 3.5+ stars in this circle.`;
  els.pick.disabled = n === 0;
}

function setCircle(c, r) {
  center = c;
  radius = Math.min(Math.max(r, 200), cfg.maxRadiusMeters);
  els.radius.value = String(radius);
  mapView.setCircle(center, radius, setCircle);
  updateCount();
}

// Opening hours use Google's weekly periods: day 0 is Sunday, and close may fall on a later day.
function isOpenAt(periods, day, minutes) {
  if (!periods || periods.length === 0) return false;
  const week = 7 * 1440;
  const t = day * 1440 + minutes;
  return periods.some((p) => {
    if (!p.close) return true; // Open 24 hours.
    const start = p.open.day * 1440 + p.open.hour * 60 + p.open.minute;
    let end = p.close.day * 1440 + p.close.hour * 60 + p.close.minute;
    if (end <= start) end += week;
    return (t >= start && t < end) || (t + week >= start && t + week < end);
  });
}

// One Place Details call per lookup. The default fields bill as Place Details Pro
// (5,000 free a month). Rating or hours add Place Details Enterprise (1,000 free a month),
// so they are requested only when a filter needs them.
async function fetchDetails(id, { needRating, needHours }) {
  if (data.demo) return data.details[id];
  const { Place } = await google.maps.importLibrary("places");
  const place = new Place({ id });
  const fields = ["displayName", "businessStatus", "formattedAddress", "googleMapsURI", "location"];
  if (needRating) fields.push("rating", "userRatingCount");
  if (needHours) fields.push("regularOpeningHours");
  await place.fetchFields({ fields });
  return {
    name: place.displayName,
    rating: needRating ? place.rating : undefined,
    ratingCount: needRating ? place.userRatingCount : undefined,
    periods: place.regularOpeningHours?.periods ?? null,
    status: String(place.businessStatus),
    address: place.formattedAddress,
    url: place.googleMapsURI,
    location: place.location?.toJSON(),
  };
}

// The stored list holds only 3.5+ star places, so the default filter needs no live rating.
function passes(d, minRating, openAt) {
  if (!d || d.status !== "OPERATIONAL") return false;
  if (d.rating !== undefined && d.rating < minRating) return false;
  if (openAt !== null && !isOpenAt(d.periods, new Date().getDay(), openAt)) return false;
  return true;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function showMessage(text, isError = false) {
  const p = document.createElement("p");
  p.textContent = text;
  if (isError) p.className = "error";
  els.result.replaceChildren(p);
}

function showResult(d, lookups) {
  const card = document.createElement("div");
  card.className = "card";
  const h = document.createElement("h2");
  h.textContent = d.name;
  const rating = document.createElement("p");
  rating.textContent = d.rating !== undefined
    ? `${d.rating} stars (${d.ratingCount ?? "?"} reviews)`
    : "3.5+ stars at the last rebuild";
  const addr = document.createElement("p");
  addr.textContent = d.address ?? "";
  const link = document.createElement("a");
  Object.assign(link, { href: d.url, target: "_blank", rel: "noopener", textContent: "Open in Google Maps" });
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = `Found after ${lookups} detail lookup${lookups === 1 ? "" : "s"}.`;
  card.append(h, rating, addr, link, note);
  els.result.replaceChildren(card);
  if (d.location) mapView.setMarker(d.location, d.name);
}

async function pick() {
  const minRating = Number(els.minRating.value);
  let openAt = null;
  if (els.openAt.value) {
    const [hh, mm] = els.openAt.value.split(":").map(Number);
    openAt = hh * 60 + mm;
  }
  const pool = shuffle(candidates().map((p) => p.id));

  els.pick.disabled = true;
  showMessage("Picking...");
  try {
    let lookups = 0;
    for (const id of pool) {
      if (lookups >= cfg.maxDetailLookupsPerPick) break;
      lookups++;
      const d = await fetchDetails(id, { needRating: minRating > 3.5, needHours: openAt !== null });
      if (passes(d, minRating, openAt)) return showResult(d, lookups);
    }
    showMessage(`No match after ${lookups} lookups. Try a bigger circle or looser filters.`);
  } catch (err) {
    console.error(err);
    showMessage(`Lookup failed: ${err.message}`, true);
  } finally {
    els.pick.disabled = candidates().length === 0;
  }
}

async function init() {
  const el = document.getElementById("map");
  try {
    data = await loadData();
    mapView = await (demoMode ? createDemoMap(el) : createGoogleMap(el));
  } catch (err) {
    showMessage(err.message, true);
    return;
  }
  for (const city of [...new Set(data.places.map((p) => p.City).filter(Boolean))].sort((a, b) => a.localeCompare(b))) {
    const opt = document.createElement("option");
    opt.value = city;
    opt.textContent = city;
    els.city.appendChild(opt);
  }
  for (const c of data.cuisines) {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c.replace(/_restaurant$/, "").replace(/_/g, " ");
    els.cuisine.appendChild(opt);
  }
  mapView.onClick((latLng) => setCircle(latLng, radius));
  els.radius.addEventListener("input", () => {
    radius = Number(els.radius.value);
    if (center) setCircle(center, radius);
    else updateCount();
  });
  els.cuisine.addEventListener("change", updateCount);
  els.city.addEventListener("change", updateCount);
  els.pick.addEventListener("click", pick);

  // ?test=1 places a circle and picks once, for headless checks.
  if (new URLSearchParams(location.search).has("test")) {
    setCircle(cfg.center, 5000);
    await pick();
  }
}

init();
