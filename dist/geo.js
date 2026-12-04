/* Daytripping — geography helpers and the three public map services (routing, search, nearby places).
   No dependencies, no keys. Every call is optional: when a service cannot be reached the caller
   falls back honestly (a straight line, an empty list) and says so in the book.

   Services (all run by the OpenStreetMap community, free for light personal use):
     OSRM      route geometry, distance and driving time
     Nominatim place search and reverse lookup (one request per tap — never as-you-type)
     Overpass  places near the route (pharmacies, shops, cafés, indoor activities)
   Override the endpoints with window.DT_CONFIG.services = {osrm, nominatim, overpass}. */
(function () {
  'use strict';

  const CFG = (window.DT_CONFIG && window.DT_CONFIG.services) || {};
  const OSRM = (CFG.osrm || 'https://router.project-osrm.org').replace(/\/$/, '');
  const NOMINATIM = (CFG.nominatim || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
  const OVERPASS = CFG.overpass || 'https://overpass-api.de/api/interpreter';
  const EARTH = 6371008.8;
  const rad = d => d * Math.PI / 180;
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const placed = p => !!p && isNum(p.lat) && isNum(p.lon);

  /* ───────────── Geometry (points are {lat, lon}; paths are arrays of [lat, lon]) ───────────── */
  function haversine(a, b) {
    const la = rad(a[0]), lb = rad(b[0]), dl = rad(b[1] - a[1]), dp = lb - la;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(la) * Math.cos(lb) * Math.sin(dl / 2) ** 2;
    return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  const pt = p => [p.lat, p.lon];
  const dist = (p, q) => haversine(pt(p), pt(q));

  /* Local flat projection in metres around a reference latitude: accurate to a few metres over a trip. */
  function flat(ref) {
    const k = Math.cos(rad(ref[0]));
    return p => [rad(p[1] - ref[1]) * k * EARTH, rad(p[0] - ref[0]) * EARTH];
  }

  function cumulative(path) {
    const out = [0];
    for (let i = 1; i < path.length; i++) out.push(out[i - 1] + haversine(path[i - 1], path[i]));
    return out;
  }

  /* Closest point of a polyline to a point: {off: metres away, index: segment, along: metres from the start}. */
  function nearestOnPath(path, point, cum) {
    cum = cum || cumulative(path);
    if (path.length === 1) return {off: haversine(path[0], point), index: 0, along: 0};
    const to = flat(point), origin = [0, 0];
    let best = {off: Infinity, index: 0, along: 0};
    let prev = to(path[0]);
    for (let i = 0; i < path.length - 1; i++) {
      const a = prev, b = to(path[i + 1]);
      prev = b;
      const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
      let t = len2 ? ((origin[0] - a[0]) * dx + (origin[1] - a[1]) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const px = a[0] + t * dx, py = a[1] + t * dy, d = Math.hypot(px, py);
      if (d < best.off) best = {off: d, index: i, along: cum[i] + t * (cum[i + 1] - cum[i])};
    }
    return best;
  }

  /* Douglas–Peucker, tolerance in metres. Keeps the shape of a route with a fraction of its points. */
  function simplify(path, tolerance) {
    if (path.length < 3) return path.slice();
    const to = flat(path[Math.floor(path.length / 2)]);
    const xy = path.map(to);
    const keep = new Uint8Array(path.length);
    keep[0] = keep[path.length - 1] = 1;
    const stack = [[0, path.length - 1]];
    while (stack.length) {
      const [s, e] = stack.pop();
      let worst = -1, index = -1;
      const ax = xy[s][0], ay = xy[s][1], dx = xy[e][0] - ax, dy = xy[e][1] - ay, len2 = dx * dx + dy * dy;
      for (let i = s + 1; i < e; i++) {
        let t = len2 ? ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(xy[i][0] - (ax + t * dx), xy[i][1] - (ay + t * dy));
        if (d > worst) { worst = d; index = i; }
      }
      if (worst > tolerance) { keep[index] = 1; stack.push([s, index], [index, e]); }
    }
    return path.filter((_, i) => keep[i]);
  }
  /* Thin a path to at most `max` points by raising the tolerance until it fits. */
  function thin(path, max) {
    let tolerance = 10, out = path;
    while (out.length > max && tolerance < 50000) { out = simplify(path, tolerance); tolerance *= 1.6; }
    return out;
  }

  /* Where a new stop is cheapest to insert among the placed stops (the first stop stays first).
     Returns k: the new stop goes after placedPoints[k - 1]. */
  function cheapestInsert(points, p) {
    if (points.length < 2) return points.length;
    let best = points.length, cost = dist(points[points.length - 1], p);
    for (let k = 1; k < points.length; k++) {
      const c = dist(points[k - 1], p) + dist(p, points[k]) - dist(points[k - 1], points[k]);
      if (c < cost) { cost = c; best = k; }
    }
    return best;
  }

  function bounds(points) {
    const list = points.filter(placed);
    if (!list.length) return null;
    return {
      south: Math.min(...list.map(p => p.lat)), north: Math.max(...list.map(p => p.lat)),
      west: Math.min(...list.map(p => p.lon)), east: Math.max(...list.map(p => p.lon))
    };
  }

  /* ───────────── Network ───────────── */
  async function getJSON(url, {signal, timeout = 12000, method = 'GET', body, headers} = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', () => ctl.abort(), {once: true}); }
    try {
      const res = await fetch(url, {method, body, headers, signal: ctl.signal, credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin'});
      if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), {status: res.status});
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  /* Index of the route point nearest each waypoint, searching forward so a loop is not confused. */
  function locateWaypoints(path, points) {
    const out = [];
    let from = 0;
    points.forEach((p, k) => {
      if (k === 0) { out.push(0); return; }
      if (k === points.length - 1) { out.push(path.length - 1); return; }
      let best = from, bestD = Infinity;
      for (let i = from; i < path.length; i++) {
        const d = haversine(path[i], pt(p));
        if (d < bestD) { bestD = d; best = i; }
      }
      out.push(best); from = best;
    });
    return out;
  }

  /* Driving route through the placed stops. */
  async function route(points, opts) {
    const list = points.filter(placed);
    if (list.length < 2) throw new Error('need two placed stops');
    const coords = list.map(p => p.lon.toFixed(6) + ',' + p.lat.toFixed(6)).join(';');
    const data = await getJSON(`${OSRM}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`, opts);
    const r = data && data.routes && data.routes[0];
    if (!r || data.code !== 'Ok') throw new Error((data && data.code) || 'no route');
    const path = r.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
    return {
      path, distance: r.distance, duration: r.duration, approx: false, source: 'osrm',
      legs: r.legs.map(l => ({distance: l.distance, duration: l.duration})),
      waypoints: locateWaypoints(path, list)
    };
  }

  /* Honest fallback: straight lines, with a rough driving estimate (road factor 1.25, 60 km/h). */
  function straightRoute(points) {
    const list = points.filter(placed);
    const path = list.map(pt);
    const legs = [];
    for (let i = 1; i < path.length; i++) {
      const d = haversine(path[i - 1], path[i]) * 1.25;
      legs.push({distance: d, duration: d / (60 / 3.6)});
    }
    return {
      path, approx: true, source: 'line', legs, waypoints: path.map((_, i) => i),
      distance: legs.reduce((a, l) => a + l.distance, 0), duration: legs.reduce((a, l) => a + l.duration, 0)
    };
  }

  /* Place search. One request per submit: the public service forbids search-as-you-type. */
  async function search(query, {near, signal} = {}) {
    let url = `${NOMINATIM}/search?format=jsonv2&limit=6&accept-language=he&q=${encodeURIComponent(query)}`;
    if (near && placed(near)) url += `&viewbox=${near.lon - 1.5},${near.lat + 1.5},${near.lon + 1.5},${near.lat - 1.5}`;
    const list = await getJSON(url, {signal});
    return (list || []).filter(r => r.lat && r.lon).map(r => ({
      id: String(r.place_id),
      name: r.name || String(r.display_name || '').split(',')[0].trim(),
      detail: String(r.display_name || ''),
      lat: Number(r.lat), lon: Number(r.lon)
    }));
  }

  async function reverse(lat, lon, {signal} = {}) {
    const r = await getJSON(`${NOMINATIM}/reverse?format=jsonv2&zoom=17&accept-language=he&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`, {signal});
    const a = (r && r.address) || {};
    const place = a.city || a.town || a.village || a.hamlet || a.suburb || '';
    const street = a.road ? a.road + (a.house_number ? ' ' + a.house_number : '') : '';
    return (r && r.name) || [street, place].filter(Boolean).join(', ') || String((r && r.display_name) || '').split(',')[0].trim() || '';
  }

  /* ───────────── Places near the route ───────────── */
  const CATEGORIES = {
    pharmacy: {label: 'בית מרקחת', filters: ['["amenity"="pharmacy"]']},
    grocery: {label: 'סופר או מכולת', filters: ['["shop"~"^(supermarket|convenience)$"]']},
    play: {label: 'פעילות מקורה', filters: ['["leisure"~"^(indoor_play|trampoline_park|bowling_alley|miniature_golf)$"]', '["tourism"="museum"]', '["amenity"="library"]']},
    breaks: {label: 'קפה ופינוק', filters: ['["amenity"~"^(cafe|ice_cream)$"]', '["shop"="bakery"]']}
  };
  const KINDS = {
    'amenity=pharmacy': 'בית מרקחת', 'shop=supermarket': 'סופרמרקט', 'shop=convenience': 'מכולת',
    'leisure=indoor_play': 'משחקייה', 'leisure=trampoline_park': 'פארק טרמפולינות', 'leisure=bowling_alley': 'באולינג',
    'leisure=miniature_golf': 'מיני גולף', 'tourism=museum': 'מוזיאון', 'amenity=library': 'ספרייה',
    'amenity=cafe': 'בית קפה', 'amenity=ice_cream': 'גלידריה', 'shop=bakery': 'מאפייה'
  };
  function kindOf(tags) {
    for (const key of ['amenity', 'shop', 'leisure', 'tourism']) {
      const label = tags[key] && KINDS[key + '=' + tags[key]];
      if (label) return label;
    }
    return '';
  }
  function categoryOf(tags) {
    for (const [cat, def] of Object.entries(CATEGORIES)) {
      if (def.filters.some(f => {
        const m = f.match(/\["(\w+)"(=|~)"(.+)"\]/);
        if (!m) return false;
        return m[2] === '=' ? tags[m[1]] === m[3] : new RegExp(m[3]).test(tags[m[1]] || '');
      })) return cat;
    }
    return '';
  }

  /* Search around a route (or a single point). `radius` in metres. Returns suggestions sorted by closeness. */
  async function nearby({path, point, categories, radius, signal}) {
    const wanted = categories.filter(c => CATEGORIES[c]);
    if (!wanted.length) return [];
    let around;
    if (path && path.length > 1) {
      const line = thin(path, 60);
      around = `${radius},${line.map(p => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(',')}`;
    } else if (point) around = `${radius},${point.lat.toFixed(5)},${point.lon.toFixed(5)}`;
    else return [];
    const blocks = wanted.map(c =>
      `(${CATEGORIES[c].filters.map(f => `nwr${f}(around:${around});`).join('')});out center tags 30;`).join('\n');
    const body = 'data=' + encodeURIComponent(`[out:json][timeout:25];\n${blocks}`);
    const data = await getJSON(OVERPASS, {signal, method: 'POST', body, timeout: 30000, headers: {'Content-Type': 'application/x-www-form-urlencoded'}});
    const cum = path && path.length > 1 ? cumulative(path) : null;
    const seen = new Set(), out = [];
    for (const el of (data && data.elements) || []) {
      const tags = el.tags || {};
      const name = tags['name:he'] || tags.name || tags.brand;
      const lat = isNum(el.lat) ? el.lat : el.center && el.center.lat, lon = isNum(el.lon) ? el.lon : el.center && el.center.lon;
      const id = el.type + '/' + el.id;
      if (!name || !isNum(lat) || !isNum(lon) || seen.has(id)) continue;
      seen.add(id);
      const here = [lat, lon];
      const near = cum ? nearestOnPath(path, here, cum) : {off: haversine([point.lat, point.lon], here), along: 0};
      out.push({id, name: String(name).slice(0, 80), lat, lon, cat: categoryOf(tags), kind: kindOf(tags), off: near.off, along: near.along});
    }
    return out.filter(s => s.cat && wanted.includes(s.cat)).sort((a, b) => a.off - b.off);
  }

  /* ───────────── Formatting for the page ───────────── */
  function km(meters) {
    if (meters < 950) return Math.round(meters / 10) * 10 + ' מ׳';
    const k = meters / 1000;
    return (k < 10 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)) + ' ק״מ';
  }
  function minutes(seconds) {
    const m = Math.max(1, Math.round(seconds / 60));
    if (m < 60) return m + ' דק׳';
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h}:${String(r).padStart(2, '0')} שעות` : (h === 1 ? 'שעה' : h + ' שעות');
  }

  window.DaytrippingGeo = Object.freeze({
    placed, haversine, dist, cumulative, nearestOnPath, simplify, thin, cheapestInsert, bounds,
    route, straightRoute, locateWaypoints, search, reverse, nearby, CATEGORIES, km, minutes
  });
}());
