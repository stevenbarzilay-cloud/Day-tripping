/* Daytripping — geography helpers and the one public map service the book uses: place search and the name of a
   point (Nominatim, run by the OpenStreetMap community, free for light personal use). No dependencies, no keys.
   Every call is optional: when the service cannot be reached the place is still saved, and its name stays editable.
   One request per tap, never as-you-type. Override the endpoint with window.DT_CONFIG.services = {nominatim}. */
(function () {
  'use strict';

  const CFG = (window.DT_CONFIG && window.DT_CONFIG.services) || {};
  const NOMINATIM = (CFG.nominatim || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
  const EARTH = 6371008.8;
  const rad = d => d * Math.PI / 180;
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const placed = p => !!p && isNum(p.lat) && isNum(p.lon);

  /* Distance in metres between [lat, lon] pairs. */
  function haversine(a, b) {
    const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  async function getJSON(url, {signal, timeout = 12000} = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', () => ctl.abort(), {once: true}); }
    try {
      const res = await fetch(url, {signal: ctl.signal, credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin'});
      if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), {status: res.status});
      return await res.json();
    } finally { clearTimeout(timer); }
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

  /* The name the map knows for a point: a place, or a street and a town. */
  async function reverse(lat, lon, {signal} = {}) {
    const r = await getJSON(`${NOMINATIM}/reverse?format=jsonv2&zoom=17&accept-language=he&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`, {signal});
    const a = (r && r.address) || {};
    const place = a.city || a.town || a.village || a.hamlet || a.suburb || '';
    const street = a.road ? a.road + (a.house_number ? ' ' + a.house_number : '') : '';
    return (r && r.name) || [street, place].filter(Boolean).join(', ') || String((r && r.display_name) || '').split(',')[0].trim() || '';
  }

  function km(meters) {
    if (meters < 950) return Math.round(meters / 10) * 10 + ' מ׳';
    const k = meters / 1000;
    return (k < 10 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)) + ' ק״מ';
  }

  window.DaytrippingGeo = Object.freeze({placed, haversine, search, reverse, km, endpoints: {nominatim: NOMINATIM}});
}());
