import { readFile } from 'node:fs/promises';

// Municipal boundaries are OSM administrative relations, assembled from member ways.
export async function loadCities() {
  let data;
  if (process.env.OSM_BOUNDARIES) {
    data = JSON.parse(await readFile(process.env.OSM_BOUNDARIES, 'utf8'));
  } else {
    const query = '[out:json][timeout:90];rel[boundary=administrative][admin_level~"^(6|8)$"](43.40,-80.15,44.35,-78.65);out geom;';
    const response = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'what-to-eat-today/1.0 (municipal boundary lookup)' }, body: new URLSearchParams({ data: query }) });
    if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
    data = await response.json();
  }
  if (data.remark || !data.elements?.length) throw new Error(data.remark || 'Missing OSM boundaries');
  // Single-tier municipalities take precedence over former Toronto boroughs.
  const singleTier = ['Toronto', 'Barrie', 'Hamilton', 'Kawartha Lakes'];
  const cities = data.elements.filter(e => e.tags?.name && (e.tags.admin_level === '8' || singleTier.includes(e.tags.name)) && e.members && e.bounds).map(e => {
    const rings = {};
    for (const role of ['outer', 'inner']) {
      const ways = e.members.filter(m => (m.role || 'outer') === role && m.geometry?.length).map(m => m.geometry.slice());
      rings[role] = [];
      const same = (a,b) => a.lat === b.lat && a.lon === b.lon;
      while (ways.length) {
        const ring = ways.pop();
        while (!same(ring[0], ring.at(-1))) {
          const i = ways.findIndex(w => same(w[0], ring.at(-1)) || same(w.at(-1), ring.at(-1)));
          if (i < 0) break;
          const way = ways.splice(i, 1)[0];
          if (!same(way[0], ring.at(-1))) way.reverse();
          ring.push(...way.slice(1));
        }
        if (ring.length >= 4 && same(ring[0], ring.at(-1))) rings[role].push(ring);
      }
    }
    return { name: e.tags.name, bounds: e.bounds, rings };
  });
  cities.sort((a,b) => Number(singleTier.includes(b.name)) - Number(singleTier.includes(a.name)));
  const inside = (ring, lat, lng) => {
    let hit = false;
    for (let i=0,j=ring.length-1; i<ring.length; j=i++) {
      const a=ring[i], b=ring[j];
      if ((a.lat > lat) !== (b.lat > lat) && lng < (b.lon-a.lon)*(lat-a.lat)/(b.lat-a.lat)+a.lon) hit=!hit;
    }
    return hit;
  };
  return (lat,lng) => {
    for (const city of cities) {
      const b=city.bounds;
      if (lat < b.minlat || lat > b.maxlat || lng < b.minlon || lng > b.maxlon) continue;
      if (city.rings.outer.some(r => inside(r,lat,lng)) && !city.rings.inner.some(r => inside(r,lat,lng))) return city.name;
    }
    return null;
  };
}

