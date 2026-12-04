/* Daytripping — geography helpers and the three public map services (routing, search, nearby places).
   No dependencies, no keys. Every call is optional: when a service cannot be reached the caller
   falls back honestly (a straight line, an empty list) and says so in the book.

   Services (all run by the OpenStreetMap community, free for light personal use):
     OSRM      route geometry, distance and driving time
     Nominatim place search and reverse lookup (one request per tap — never as-you-type)
     Overpass  places near us or near the route (pharmacies, shops, fuel, cafés, playgrounds…);
               several public servers are tried in turn, and when none answers the same
               categories are looked up through Nominatim instead (slower: one request a second)
   Override the endpoints with window.DT_CONFIG.services = {osrm, nominatim, overpass} (overpass may be a list). */
(function () {
  'use strict';

  const CFG = (window.DT_CONFIG && window.DT_CONFIG.services) || {};
  const OSRM = (CFG.osrm || 'https://router.project-osrm.org').replace(/\/$/, '');
  const NOMINATIM = (CFG.nominatim || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
  const OVERPASS = [].concat(CFG.overpass || ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']);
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

  /* ───────────── Places near us / near the route ───────────── */
  /* `filters` are Overpass tag filters; `nominatim` are the matching Nominatim "amenity" words for the
     fallback; `unnamed` keeps places that usually have no name (a playground is still a playground). */
  const CATEGORIES = {
    pharmacy: {label: 'בית מרקחת', filters: ['["amenity"="pharmacy"]'], nominatim: ['pharmacy']},
    grocery: {label: 'סופר ומכולת', filters: ['["shop"~"^(supermarket|convenience|greengrocer)$"]'], nominatim: ['supermarket']},
    fuel: {label: 'תחנת דלק', filters: ['["amenity"="fuel"]'], nominatim: ['fuel'], unnamed: true},
    breaks: {label: 'קפה ומאפה', filters: ['["amenity"~"^(cafe|ice_cream)$"]', '["shop"="bakery"]'], nominatim: ['cafe', 'ice_cream']},
    food: {label: 'אוכל', filters: ['["amenity"~"^(restaurant|fast_food)$"]'], nominatim: ['restaurant', 'fast_food']},
    outdoors: {label: 'גן שעשועים וטבע', filters: ['["leisure"="playground"]', '["tourism"~"^(viewpoint|picnic_site)$"]'], nominatim: ['playground', 'viewpoint'], unnamed: true},
    play: {label: 'פעילות מקורה', filters: ['["leisure"~"^(indoor_play|trampoline_park|bowling_alley|miniature_golf)$"]', '["amenity"="library"]'], nominatim: ['indoor_play']},
    sights: {label: 'אטרקציות', filters: ['["tourism"~"^(attraction|museum|zoo|theme_park)$"]'], nominatim: ['attraction', 'museum', 'zoo']},
    toilets: {label: 'שירותים', filters: ['["amenity"="toilets"]'], nominatim: ['toilets'], unnamed: true}
  };
  const KINDS = {
    'amenity=pharmacy': 'בית מרקחת', 'shop=supermarket': 'סופרמרקט', 'shop=convenience': 'מכולת', 'shop=greengrocer': 'ירקן',
    'amenity=fuel': 'תחנת דלק', 'amenity=cafe': 'בית קפה', 'amenity=ice_cream': 'גלידריה', 'shop=bakery': 'מאפייה',
    'amenity=restaurant': 'מסעדה', 'amenity=fast_food': 'אוכל מהיר', 'leisure=playground': 'גן שעשועים',
    'tourism=viewpoint': 'נקודת תצפית', 'tourism=picnic_site': 'חניון פיקניק', 'leisure=indoor_play': 'משחקייה',
    'leisure=trampoline_park': 'פארק טרמפולינות', 'leisure=bowling_alley': 'באולינג', 'leisure=miniature_golf': 'מיני גולף',
    'amenity=library': 'ספרייה', 'tourism=attraction': 'אטרקציה', 'tourism=museum': 'מוזיאון', 'tourism=zoo': 'גן חיות',
    'tourism=theme_park': 'פארק שעשועים', 'amenity=toilets': 'שירותים'
  };
  function kindOf(tags) {
    for (const key of ['amenity', 'shop', 'leisure', 'tourism']) {
      const label = tags[key] && KINDS[key + '=' + tags[key]];
      if (label) return label;
    }
    return '';
  }
  function categoryOf(tags, wanted) {
    for (const cat of wanted || Object.keys(CATEGORIES)) {
      const def = CATEGORIES[cat];
      if (def && def.filters.some(f => {
        const m = f.match(/\["(\w+)"(=|~)"(.+)"\]/);
        if (!m) return false;
        return m[2] === '=' ? tags[m[1]] === m[3] : new RegExp(m[3]).test(tags[m[1]] || '');
      })) return cat;
    }
    return '';
  }

  /* A place as the book shows it. `off` is metres from us (or from the route), `along` metres along the route. */
  function placeFrom({id, tags, lat, lon, cat, path, cum, point}) {
    const kind = kindOf(tags);
    const name = tags['name:he'] || tags.name || tags.brand || (CATEGORIES[cat] && CATEGORIES[cat].unnamed ? kind : '');
    if (!name || !isNum(lat) || !isNum(lon)) return null;
    const here = [lat, lon];
    const near = cum ? nearestOnPath(path, here, cum) : {off: haversine([point.lat, point.lon], here), along: 0};
    const street = tags['addr:street'] ? tags['addr:street'] + (tags['addr:housenumber'] ? ' ' + tags['addr:housenumber'] : '') : '';
    return {
      id, name: String(name).slice(0, 80), lat, lon, cat, kind, off: near.off, along: near.along,
      hours: tags.opening_hours ? String(tags.opening_hours).slice(0, 120) : '',
      phone: String(tags.phone || tags['contact:phone'] || '').split(';')[0].trim().slice(0, 30),
      address: [street, tags['addr:city'] || ''].filter(Boolean).join(', ').slice(0, 80)
    };
  }

  function overpassQuery({path, point, categories, radius}) {
    let around;
    if (path && path.length > 1) {
      const line = thin(path, 60);
      around = `${Math.round(radius)},${line.map(p => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(',')}`;
    } else around = `${Math.round(radius)},${point.lat.toFixed(5)},${point.lon.toFixed(5)}`;
    const blocks = categories.map(c =>
      `(${CATEGORIES[c].filters.map(f => `nwr${f}(around:${around});`).join('')});out center tags 40;`).join('\n');
    return `[out:json][timeout:15];\n${blocks}`;
  }

  /* Overpass: each public server in turn. A server that answers with an error page or a "runtime error" counts as down. */
  async function overpassNearby(spec, signal, onStep) {
    const body = 'data=' + encodeURIComponent(overpassQuery(spec));
    let lastError = null;
    for (const [i, endpoint] of OVERPASS.entries()) {
      if (signal && signal.aborted) throw new DOMException('aborted', 'AbortError');
      onStep && onStep({source: 'overpass', endpoint});
      try {
        // the first server gets a little longer; a family waiting at the roadside should hear back within a minute in all
        const data = await getJSON(endpoint, {signal, method: 'POST', body, timeout: i ? 12000 : 18000, headers: {'Content-Type': 'application/x-www-form-urlencoded'}});
        if (!data || !Array.isArray(data.elements)) throw new Error('not an Overpass answer');
        if (!data.elements.length && data.remark) throw new Error(String(data.remark).slice(0, 120));
        return {elements: data.elements, endpoint};
      } catch (error) {
        if (signal && signal.aborted) throw error;
        lastError = error;
      }
    }
    throw lastError || new Error('no Overpass server answered');
  }

  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); }, {once: true});
  });

  /* Nominatim fallback: one bounded search per kind of place, at most one request a second (the service's rule). */
  async function nominatimNearby({path, point, categories, radius}, signal, onStep) {
    let box;
    if (path && path.length > 1) {
      const b = bounds(path.map(([lat, lon]) => ({lat, lon})));
      const padLat = radius / 111320, padLon = radius / (111320 * Math.cos(rad((b.south + b.north) / 2)));
      box = [b.west - padLon, b.north + padLat, b.east + padLon, b.south - padLat];
    } else {
      const dLat = radius / 111320, dLon = radius / (111320 * Math.cos(rad(point.lat)));
      box = [point.lon - dLon, point.lat + dLat, point.lon + dLon, point.lat - dLat];
    }
    const viewbox = box.map(v => v.toFixed(5)).join(',');
    const found = [];
    let asked = 0, answered = 0;
    for (const cat of categories) {
      for (const word of CATEGORIES[cat].nominatim || []) {
        if (asked++) await sleep(1100, signal);
        onStep && onStep({source: 'nominatim', step: asked});
        try {
          const list = await getJSON(`${NOMINATIM}/search?format=jsonv2&limit=30&accept-language=he&extratags=1&bounded=1&viewbox=${viewbox}&amenity=${encodeURIComponent(word)}`, {signal, timeout: 15000});
          answered++;
          (list || []).forEach(r => found.push({r, cat}));
        } catch (error) {
          if (signal && signal.aborted) throw error;
        }
      }
    }
    if (!answered) throw new Error('Nominatim did not answer');
    return found;
  }

  /* Places around a point (`point`, radius in metres) or along a route (`path`). Returns
     {items, source, endpoint}: items sorted by distance, at most `perCategory` of each kind. */
  /* The first `limit` metres of a path: suggestions are for the stretch just ahead, and a short line keeps the servers quick. */
  function headOf(path, limit) {
    const out = [path[0]];
    let run = 0;
    for (let i = 1; i < path.length; i++) {
      run += haversine(path[i - 1], path[i]);
      out.push(path[i]);
      if (run >= limit) break;
    }
    return out;
  }

  async function nearby({path, point, categories, radius, signal, perCategory = 8, onStep, ahead = 80000}) {
    const wanted = (categories || []).filter(c => CATEGORIES[c]);
    if (path && path.length > 1) path = headOf(path, ahead);
    const byPath = path && path.length > 1;
    if (!wanted.length || (!byPath && !placed(point))) return {items: [], source: 'none'};
    const spec = {path: byPath ? path : null, point, categories: wanted, radius};
    const cum = byPath ? cumulative(path) : null;
    const seen = new Set(), out = [];
    const keep = place => {
      if (!place || !place.cat || seen.has(place.id) || place.off > radius * 1.05) return;
      seen.add(place.id); out.push(place);
    };
    let source = 'overpass', endpoint = '';
    try {
      const answer = await overpassNearby(spec, signal, onStep);
      endpoint = answer.endpoint;
      for (const el of answer.elements) {
        const tags = el.tags || {};
        const lat = isNum(el.lat) ? el.lat : el.center && el.center.lat, lon = isNum(el.lon) ? el.lon : el.center && el.center.lon;
        keep(placeFrom({id: el.type + '/' + el.id, tags, lat, lon, cat: categoryOf(tags, wanted), path, cum, point}));
      }
    } catch (error) {
      if (signal && signal.aborted) throw error;
      source = 'nominatim';
      const found = await nominatimNearby(spec, signal, onStep);
      for (const {r, cat} of found) {
        const tags = Object.assign({}, r.extratags || {}, {[r.category]: r.type});
        if (r.name) tags.name = r.name;
        keep(placeFrom({id: (r.osm_type || 'x')[0] + '/' + r.osm_id, tags, lat: Number(r.lat), lon: Number(r.lon), cat: categoryOf(tags, wanted) || cat, path, cum, point}));
      }
    }
    // around a point: nearest first; along the route: in the order we will pass them
    out.sort((a, b) => byPath ? a.along - b.along : a.off - b.off);
    const items = [];
    wanted.forEach(c => items.push(...out.filter(x => x.cat === c).slice(0, perCategory)));
    return {items, source, endpoint};
  }

  /* ───────────── Opening hours (the common OpenStreetMap forms only) ─────────────
     true = open now, false = closed now, null = unknown or a form this small reader does not handle.
     Handles "24/7", day lists and ranges, several time ranges, ranges past midnight, "off". Public-holiday
     rules (PH/SH) are skipped, so a holiday may read wrong; the page says the hours come from the map. */
  const DAY_NAMES = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  function daySet(text) {
    if (!text) return [0, 1, 2, 3, 4, 5, 6];
    const days = [];
    for (const part of text.split(',')) {
      const [a, b] = part.split('-').map(d => DAY_NAMES.indexOf(d.trim()));
      if (a < 0 || (b !== undefined && b < 0)) return null;
      if (b === undefined) days.push(a);
      else for (let d = a; ; d = (d + 1) % 7) { days.push(d); if (d === b) break; }
    }
    return days;
  }
  function openNow(spec, when) {
    if (!spec || typeof spec !== 'string') return null;
    const text = spec.trim();
    if (text === '24/7') return true;
    const now = when || new Date(), today = now.getDay(), yesterday = (today + 6) % 7, mins = now.getHours() * 60 + now.getMinutes();
    let todayState, spill = false, used = 0;
    for (const raw of text.split(';')) {
      const rule = raw.trim();
      if (!rule) continue;
      if (/^(PH|SH)\b/.test(rule)) continue;
      used++;
      const m = rule.match(/^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*[-,]\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))*)?\s*(.*)$/);
      if (!m) return null;
      const days = daySet(m[1] ? m[1].replace(/\s+/g, '') : '');
      const rest = m[2].trim();
      if (!days) return null;
      if (/^(off|closed)$/i.test(rest)) { if (days.includes(today)) todayState = false; continue; }
      const ranges = rest.split(',').map(r => r.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/));
      if (!rest || ranges.some(r => !r)) return null;
      let openToday = false;
      for (const r of ranges) {
        const from = Number(r[1]) * 60 + Number(r[2]), to = Number(r[3]) * 60 + Number(r[4]);
        if (from > 24 * 60 || to > 48 * 60) return null;
        if (days.includes(today) && (to > from ? mins >= from && mins < to : mins >= from)) openToday = true;
        if (days.includes(yesterday) && to <= from && mins < to) spill = true;
        if (days.includes(yesterday) && to > 24 * 60 && mins < to - 24 * 60) spill = true;
      }
      if (days.includes(today)) todayState = openToday;
    }
    if (!used) return null;
    if (todayState === true || spill) return true;
    return false;                                            // listed days only: a day that is not listed is closed
  }

  /* Links that hand a place to a navigation app. On Android the app opens the scheme links directly. */
  function navLinks(lat, lon) {
    const ll = lat.toFixed(6) + ',' + lon.toFixed(6);
    return {
      waze: `https://waze.com/ul?ll=${ll}&navigate=yes`,
      wazeApp: `waze://?ll=${ll}&navigate=yes`,
      google: `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`,
      googleApp: `google.navigation:q=${ll}`
    };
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
    route, straightRoute, locateWaypoints, search, reverse, nearby, openNow, navLinks, CATEGORIES, KINDS, km, minutes,
    OVERPASS, endpoints: {osrm: OSRM, nominatim: NOMINATIM, overpass: OVERPASS}
  });
}());
