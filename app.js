"use strict";

const cfg = window.WTE_CONFIG;
const googleMode = cfg.googleEnabled === true && Boolean(cfg.mapsApiKey);
const byId = (id) => document.getElementById(id);
const els = {
  badge: byId("mode-badge"),
  minRating: byId("min-rating"), city: byId("city"), cuisine: byId("cuisine"), cost: byId("cost-range"),
  cuisineAll: byId("cuisine-all"), filtersToggle: byId("filters-toggle"), filterPanel: byId("filter-panel"),
  count: byId("candidate-count"), pick: byId("pick"),
  status: byId("pick-status"), result: byId("result"), dialog: byId("results-dialog"),
  summary: byId("result-summary"), close: byId("close-results"),
};
let data = null;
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

const cities = ["Aurora", "Newmarket", "Richmond Hill"];
const cuisines = ["chinese", "indian", "italian", "japanese", "korean", "mexican", "thai", "vietnamese"].map(x => x + "_restaurant");
function fresh(row) {
  if (cfg.publicIds && !("fetchedAt" in row)) return true;
  const age = Date.now() - Date.parse(row.fetchedAt);
  return age >= 0 && age < 30 * 86400000;
}
async function loadData() {
  const res = await fetch(cfg.dataUrl, { cache: "no-store" });
  if (!res.ok) throw new Error("No local Google Maps results. Search a city first.");
  const payload = await res.json();
  const places = cfg.publicIds ? payload : payload.places;
  return { places: places.filter(fresh) };
}

// A null selection means no cuisine constraint, including untagged restaurants.
function selectedCuisines() {
  const options = [...els.cuisine.querySelectorAll("input[type=checkbox]:not(#cuisine-all)")];
  const selected = options.filter((option) => option.checked);
  return selected.length === options.length ? null : new Set(selected.map((option) => option.value));
}

function candidates(cuisines = selectedCuisines()) {
  const city = els.city.value;
  if (cuisines?.size === 0) return [];
  return data.places.filter((place) => {
    if (!fresh(place)) return false;
    return !city || place.searchCity === city;
  });
}

function updateCount() {
  const count = candidates().length;
  els.count.textContent = `${count.toLocaleString()} candidate${count === 1 ? "" : "s"}`;
  els.pick.disabled = picking || count === 0;
}

async function fetchDetails(row, filters) {
  if (!googleMode) throw new Error("Live filters are disabled.");
  if (!window.google?.maps) await loadScript("https://maps.googleapis.com/maps/api/js?" + new URLSearchParams({ key: cfg.mapsApiKey, libraries: "places" }));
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
  const params = new URLSearchParams({ api: "1", query: "restaurant", query_place_id: row.id });
  return "https://www.google.com/maps/search/?" + params;
}

function showResults(results) {
  els.result.replaceChildren();
  els.summary.textContent = results.length === 3 ? "Open Google Maps for names and current hours." :
    results.length ? `Found ${results.length} matching ${results.length === 1 ? "place" : "places"}.` :
      "No matches. Try a different city or clear a filter.";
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
    meta.textContent = ["Search area: " + row.searchCity, stars].filter(Boolean).join(" · ");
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
    const live = filters.minRating || filters.cost || filters.cuisines;
    if (live && !googleMode) throw new Error("Live filters are disabled.");
    for (const row of pool.slice(0, live ? cfg.maxDetailLookupsPerPick : 3)) {
      const details = live ? await fetchDetails(row, filters) : { name: "Restaurant " + (results.length + 1) };
      if (!live || passes(details, filters)) results.push({ details, row });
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
  for (const value of cuisines) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    Object.assign(input, { type: "checkbox", value, checked: true, disabled: !googleMode });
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

  initCuisineList();
  els.minRating.disabled = els.cost.disabled = els.cuisineAll.disabled = !googleMode;
  data = { places: [] };
  try {
    data = await loadData();
    const available = [...new Set(data.places.map(row => row.searchCity))];
    addOptions(els.city, available);
    if (available.length === 1) els.city.value = available[0];
    byId("area-label").textContent = available.join(" / ") + " · Google Maps";
    if (!data.places.length) els.status.textContent = "No current results. Refresh the local search.";
  } catch (error) {
    els.status.textContent = error.message;
  }
  setInterval(() => {
    data.places = data.places.filter(fresh);
    updateCount();
  }, 60000);
  els.city.addEventListener("change", updateCount);
  els.pick.addEventListener("click", pick);
  els.close.addEventListener("click", () => els.dialog.close());
  updateCount();

}

init();
