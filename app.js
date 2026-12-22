"use strict";
const city = document.getElementById("city"), pick = document.getElementById("pick"), status = document.getElementById("status"), results = document.getElementById("results"), dialog = document.getElementById("dialog");
let places = [], generation = 0;
const el = id => document.getElementById(id);
const local = location.origin === 'http://127.0.0.1:8791';
if (local) document.querySelector('.footnote').textContent = 'Each draw looks up three restaurants on Google Maps. Filters add a search.';
el('more').hidden = !local;
el('more').onclick = () => el('drawer').showModal();
const options = ['Chinese','Japanese','Korean','Thai','Indian','Italian','Mexican','Vietnamese','Greek','French','Middle Eastern','Caribbean'];
for (const cuisine of options) {
  const label = document.createElement('label'), input = document.createElement('input');
  input.type = 'checkbox'; input.value = cuisine; input.defaultChecked = true;
  label.append(input, cuisine); el('cuisines').append(label);
}
function update() { const count = new Set(places.filter(p => p.searchCity === city.value).map(p => p.id)).size; pick.disabled = count < 3; status.textContent = !city.value ? "Choose a city to get started." : count < 3 ? "Not enough places available in this city yet." : "Ready to discover three places."; }
city.addEventListener("change", update);
pick.addEventListener("click", async () => {
  const current = ++generation;
  let source = places;
  const cuisines = [...document.querySelectorAll('#cuisines input:checked')].map(input => input.value);
  const rating = Number(el('rating').value), price = Number(el('price').value);
  if (local && (rating > 3.5 || price || cuisines.length !== options.length)) {
    if (!cuisines.length) { status.textContent = 'Select at least one cuisine.'; return; }
    city.disabled = pick.disabled = el('more').disabled = true;
    status.textContent = 'Checking Google Places…';
    try {
      const response = await fetch('/filter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({city:city.value,cuisines,rating,price})});
      if (!response.ok) throw Error();
      source = await response.json();
    } catch { status.textContent = 'Live search unavailable. Reset filters to use saved picks.'; return; }
    finally { city.disabled = pick.disabled = el('more').disabled = false; }
    if (source.length < 3) { status.textContent = 'Fewer than three matches. Try wider filters.'; return; }
  }
  update();
  const rows = [...new Map(source.filter(p => p.searchCity === city.value).map(p => [p.id, p])).values()]; for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; } const chosen = rows.slice(0, 3); results.replaceChildren();
  const render = details => { results.replaceChildren(); chosen.forEach((row, i) => { const detail = details.find(d => d.id === row.id); const a = document.createElement('a'); a.href = 'https://www.google.com/maps/search/?' + new URLSearchParams({api:'1', query:'restaurant', query_place_id:row.id}); a.target = '_blank'; a.rel = 'noopener noreferrer'; const number = document.createElement('span'); number.className = 'card-number'; number.textContent = `0${i + 1}`; const name = document.createElement('strong'); name.textContent = detail?.displayName || 'Explore this restaurant'; const info = document.createElement('span'); info.className = 'card-info'; info.textContent = [detail?.primaryTypeDisplayName, detail?.formattedAddress].filter(Boolean).join(' · '); const link = document.createElement('span'); link.className = 'card-link'; link.textContent = 'Explore on Google Maps ↗'; a.append(number, name, info, link); results.appendChild(a); }); };
  const note = dialog.querySelector('.dialog-head p:last-child');
  note.textContent = local ? 'Looking up your three picks…' : 'Open Google Maps to explore each place.';
  render([]); dialog.showModal();
  const detailsUrl = window.WTE_CONFIG.detailsUrl || (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ? '/details' : null);
  if (detailsUrl && chosen.length === 3) { try { const response = await fetch(detailsUrl, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ids:chosen.map(row => row.id)})}); if (!response.ok) throw Error(); const details = await response.json(); if (!Array.isArray(details)) throw Error(); if(current===generation && dialog.open) { render(details); note.textContent="Open Google Maps to explore each place."; } } catch { if(current===generation) note.textContent="Details unavailable. Open the links below."; } } });
document.getElementById("close").addEventListener("click", () => dialog.close());
fetch(window.WTE_CONFIG.dataUrl).then(r => { if (!r.ok) throw Error(); return r.json(); }).then(data => { places = Array.isArray(data) ? data : data.places; update(); }).catch(() => { status.textContent = "Places are unavailable right now. Please try again later."; });
