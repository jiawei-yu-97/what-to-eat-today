"use strict";

const cfg = window.WTE_CONFIG;
let googleMode = cfg.googleEnabled === true && Boolean(cfg.mapsApiKey) && !new URLSearchParams(location.search).has("demo");
const byId = (id) => document.getElementById(id);
const els = {
  badge: byId("mode-badge"), radius: byId("radius"), radiusLabel: byId("radius-label"),
  minRating: byId("min-rating"), city: byId("city"), cuisine: byId("cuisine"), cost: byId("cost-range"),
  cuisineAll: byId("cuisine-all"), filtersToggle: byId("filters-toggle"), filterPanel: byId("filter-panel"),
  modeCity: byId("mode-city"), modeCircle: byId("mode-circle"), cityControl: byId("city-control"),
  circleControl: byId("circle-control"), count: byId("candidate-count"), pick: byId("pick"),
  status: byId("pick-status"), result: byId("result"), dialog: byId("results-dialog"),
  summary: byId("result-summary"), close: byId("close-results"),
};
let data = null;
let mapView = null;
let center = null;
let radius = cfg.defaultRadiusMeters;
let picking = false;



function loadScript(src, attrs = {}) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    Object.assign(s, { src, async: true, ...attrs });
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

// Both map views expose the same small interface: onClick, setCircle, clearCircle.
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
          fillColor: "#bb4d2d", fillOpacity: 0.12, strokeColor: "#bb4d2d", strokeWeight: 2,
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
    clearCircle() { circle?.setMap(null); circle = null; },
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
      if (!circle) circle = L.circle(c, { radius: r, color: "#bb4d2d", fillOpacity: 0.12 }).addTo(map);
      circle.setLatLng(c);
      circle.setRadius(r);
    },
    clearCircle() { circle?.remove(); circle = null; },
    setMarker(pos, title) {
      marker?.remove();
      marker = L.marker(pos, { title }).addTo(map);
    },
  };
}


async function loadData() {
  if (googleMode) {
    const res = await fetch(cfg.dataUrl, { cache: "no-cache" });
    if (res.ok) return res.json();
    if (res.status !== 404) throw new Error(`Restaurant data request failed (HTTP ${res.status}).`);
    googleMode = false;
  }
  if (cfg.osmDataUrl && (!cfg.demoDataUrl || !new URLSearchParams(location.search).has("demo"))) {
    const res = await fetch(cfg.osmDataUrl);
    if (!res.ok) throw new Error(`Could not load OSM data (HTTP ${res.status}).`);
    els.badge.hidden = false;
    els.badge.textContent = "OpenStreetMap data";
    return res.json();
  }
  els.badge.hidden = false;
  const res = await fetch(cfg.demoDataUrl);
  if (!res.ok) throw new Error(`Could not load demo data (HTTP ${res.status}).`);
  return { ...(await res.json()), demo: true };
}

function distanceMeters(a, b) {
  const rad = (degrees) => degrees * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

// A null selection means no cuisine constraint, including untagged restaurants.
function selectedCuisines() {
  const options = [...els.cuisine.querySelectorAll("input[type=checkbox]:not(#cuisine-all)")];
  const selected = options.filter((option) => option.checked);
  return selected.length === options.length ? null : new Set(selected.map((option) => option.value));
}

function candidates(cuisines = selectedCuisines()) {
  const byCity = els.modeCity.checked;
  const city = els.city.value;
  if (cuisines?.size === 0) return [];
  return data.places.filter((place) => {
    if (byCity ? city && place.City !== city : !center || distanceMeters(center, place) > radius) return false;
    return cuisines === null || googleMode || place.c.some((index) => cuisines.has(data.cuisines[index]));
  });
}

function updateCount() {
  const byCity = els.modeCity.checked;
  els.cityControl.hidden = !byCity;
  els.circleControl.hidden = byCity;
  els.radiusLabel.textContent = `${(radius / 1000).toFixed(1)} km`;
  const count = candidates().length;
  els.count.textContent = !byCity && !center
    ? "Click the map to place your search circle."
    : `${count.toLocaleString()} candidate${count === 1 ? "" : "s"}`;
  els.pick.disabled = picking || count === 0;
}

function setCircle(point, meters) {
  center = point;
  radius = Math.min(Math.max(meters, 200), cfg.maxRadiusMeters);
  els.radius.value = String(radius);
  if (!els.modeCity.checked) mapView.setCircle(center, radius, setCircle);
  updateCount();
}

async function fetchDetails(row, filters) {
  if (!googleMode) return data.details[row.id];
  const { Place } = await google.maps.importLibrary("places");
  const place = new Place({ id: row.id });
  const fields = ["displayName", "businessStatus", "formattedAddress", "googleMapsURI"];
  if (filters.cuisines) fields.push("types");
  fields.push("rating", "userRatingCount", "primaryType");
  if (filters.cost) fields.push("priceLevel");
  await place.fetchFields({ fields });
  return {
    name: place.displayName, rating: place.rating, ratingCount: place.userRatingCount,
    primaryType: place.primaryType, status: place.businessStatus, address: place.formattedAddress, url: place.googleMapsURI,
    types: place.types, cost: place.priceLevel,
  };
}

function passes(details, filters) {
  if (!details || (googleMode && details.status !== "OPERATIONAL")) return false;
  if (googleMode && (!(details.rating >= 3.5) || !(details.ratingCount >= 20) ||
      !/restaurant$|^steak_house$/.test(details.primaryType ?? "") ||
      /tim\s*hortons?|starbucks|\bcoffee\b/i.test(details.name))) return false;
  if (filters.minRating && !(details.rating >= filters.minRating)) return false;
  if (filters.cost && details.cost !== filters.cost) return false;
  return !googleMode || filters.cuisines === null || details.types?.some((type) => filters.cuisines.has(type));
}

function shuffle(rows) {
  for (let i = rows.length - 1; i > 0; i--) {
    const random = Math.floor(Math.random() * (i + 1));
    [rows[i], rows[random]] = [rows[random], rows[i]];
  }
  return rows;
}

function mapLink(details, row) {
  if (googleMode && details.url) return details.url;
  const query = [details.name, details.address || row.City, "Ontario"].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query })}`;
}

function showResults(results) {
  els.result.replaceChildren();
  els.summary.textContent = results.length === 3 ? "Three places to try." :
    results.length ? `Found ${results.length} matching ${results.length === 1 ? "place" : "places"}.` :
      "No matches. Try a different area or clear a filter.";
  results.forEach(({ details, row }, index) => {
    const card = document.createElement("article");
    card.className = "result-card";
    const number = document.createElement("span");
    number.className = "result-number";
    number.textContent = String(index + 1).padStart(2, "0");
    const title = document.createElement("h3");
    title.textContent = details.name;
    const meta = document.createElement("p");
    meta.className = "result-meta";
    const stars = details.rating === undefined ? "" : `★ ${details.rating}`;
    const cuisines = row.c.map((i) => formatCuisine(data.cuisines[i])).join(", ");
    meta.textContent = [row.City, cuisines, stars].filter(Boolean).join(" · ");
    const address = document.createElement("p");
    address.textContent = details.address || "";
    const link = document.createElement("a");
    link.className = "map-link";
    Object.assign(link, { href: mapLink(details, row), target: "_blank", rel: "noopener noreferrer", textContent: "Google Maps ↗" });
    card.append(number, title, meta, address, link);
    els.result.appendChild(card);
  });
  els.dialog.showModal();
}

async function pick() {
  if (picking || els.dialog.open) return;
  const filters = { minRating: Number(els.minRating.value), cost: els.cost.value, cuisines: selectedCuisines() };
  const unique = new Map(candidates(filters.cuisines).map((row) => [row.id, row]));
  const pool = shuffle([...unique.values()]);
  const results = [];
  picking = true;
  els.pick.disabled = true;
  els.status.textContent = "Picking restaurants…";
  try {
    const limit = googleMode ? cfg.maxDetailLookupsPerPick : pool.length;
    for (const row of pool.slice(0, limit)) {
      const details = await fetchDetails(row, filters);
      if (passes(details, filters)) results.push({ details, row });
      if (results.length === 3) break;
    }
    els.status.textContent = "";
    showResults(results);
  } catch (error) {
    els.status.textContent = `Could not finish the draw. ${error.message}`;
  } finally {
    picking = false;
    updateCount();
  }
}

function formatCuisine(value) {
  return value.replace(/_restaurant$/, "").replace(/_/g, " ");
}

function addOptions(select, values, format = (value) => value) {
  for (const value of values) select.add(new Option(format(value), value));
}

function initCuisineList() {
  for (const value of data.cuisines) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    Object.assign(input, { type: "checkbox", value, checked: true });
    label.append(input, document.createTextNode(formatCuisine(value)));
    els.cuisine.appendChild(label);
  }
  els.cuisineAll.checked = true;
  els.cuisineAll.addEventListener("change", () => {
    for (const option of els.cuisine.querySelectorAll("input[type=checkbox]:not(#cuisine-all)")) {
      option.checked = els.cuisineAll.checked;
    }
    updateCount();
  });
  els.cuisine.addEventListener("change", (event) => {
    if (event.target === els.cuisineAll) return;
    const cuisines = selectedCuisines();
    els.cuisineAll.checked = cuisines === null;
    els.cuisineAll.indeterminate = Boolean(cuisines?.size);
    updateCount();
  });
}

async function init() {
  const closeFilters = () => { els.filterPanel.hidden = true; els.filtersToggle.setAttribute("aria-expanded", "false"); };
  byId("close-filters").addEventListener("click", closeFilters);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !els.filterPanel.hidden) closeFilters(); });
  els.filtersToggle.addEventListener("click", () => {
    const expanded = els.filterPanel.hidden;
    els.filterPanel.hidden = !expanded;
    els.filtersToggle.setAttribute("aria-expanded", String(expanded));
  });
  try {
    data = await loadData();
    mapView = await (googleMode ? createGoogleMap(document.getElementById("map")) : createDemoMap(document.getElementById("map")));
  } catch (error) {
    els.status.textContent = error.message;
    return;
  }
  const cities = [...new Set(data.places.map((row) => row.City).filter(Boolean))].sort();
  addOptions(els.city, cities);
  initCuisineList();
  els.minRating.disabled = !googleMode && !data.demo;
  els.cost.disabled = !googleMode;

  mapView.onClick((point) => {
    if (!els.modeCity.checked) setCircle(point, radius);
  });
  els.radius.addEventListener("input", () => {
    radius = Number(els.radius.value);
    if (center) setCircle(center, radius);
    else updateCount();
  });
  els.modeCity.addEventListener("change", () => {
    mapView.clearCircle();
    updateCount();
  });
  els.modeCircle.addEventListener("change", () => setCircle(center ?? cfg.center, radius));
  els.city.addEventListener("change", updateCount);
  els.pick.addEventListener("click", pick);
  els.close.addEventListener("click", () => els.dialog.close());
  updateCount();

  if (new URLSearchParams(location.search).has("test") && !googleMode) await pick();
}

init();
