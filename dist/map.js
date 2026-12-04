/* Daytripping — a small vintage map. No dependencies.

   OpenStreetMap raster tiles are re-inked on a canvas in the book's palette (water in dusty blue,
   parks in sage, roads in ivory), then drawn over with a dotted route line, numbered pins, and the
   little camper that marks "us". Everything visual lives on one canvas so the page-turn engine can
   take a picture of it; the pins also exist as invisible buttons for keyboard and screen readers.

   Public API:  DaytrippingMap.create(host, options) -> instance
                DaytrippingMap.still(key)            -> url of the last picture of that map, or ''
                DaytrippingMap.snapshot(spec)        -> Promise<canvas>, for the PDF booklet
   Tile source: OpenStreetMap's own tile server first; if it refuses this device (an error status on several
   tiles in a row while nothing has loaded) the maps switch to CARTO's OpenStreetMap tiles for the rest of the visit.
   window.DT_CONFIG.tileUrl replaces both with one source (used by the tests). */
(function () {
  'use strict';

  const TILE = 256, MIN_Z = 3, MAX_Z = 18;
  const CFG = window.DT_CONFIG || {};
  const SOURCES = CFG.tileUrl ? [{id: 'custom', url: CFG.tileUrl, credit: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright'}] : [
    {id: 'osm', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', credit: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright'},
    {id: 'carto', url: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png', credit: '© OpenStreetMap · © CARTO', href: 'https://carto.com/attributions'}
  ];
  let sourceIndex = 0;
  const health = SOURCES.map(() => ({ok: 0, failed: 0, streak: 0, lastStatus: 0}));
  const C = {
    ink: '#33363f', blue: '#3a4d66', blueSoft: '#8fa5b9', rose: '#86484a', roseSoft: '#c98f8a',
    paper: '#f5efe2', ivory: '#fbf6e8', sand: '#dcc9a0', land: '#ebe1ca', line: '#c6baa1'
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const placed = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);

  /* ───────────── Projection (Web Mercator, world units 0..1) ───────────── */
  const wx = lon => (lon + 180) / 360;
  const wy = lat => { const s = Math.sin(clamp(lat, -85.0511, 85.0511) * Math.PI / 180); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const lonOf = x => x * 360 - 180;
  const latOf = y => { const n = Math.PI - 2 * Math.PI * y; return 180 / Math.PI * Math.atan(.5 * (Math.exp(n) - Math.exp(-n))); };

  /* ───────────── Re-inking a tile ───────────── */
  const RAMP = (() => {
    const stops = [[0, 52, 52, 68], [.5, 176, 160, 134], [.9, 236, 226, 202], [1, 250, 245, 230]];
    const lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      const l = i / 255;
      let k = 0;
      while (k < stops.length - 2 && l > stops[k + 1][0]) k++;
      const a = stops[k], b = stops[k + 1], t = clamp((l - a[0]) / (b[0] - a[0]), 0, 1);
      for (let c = 0; c < 3; c++) lut[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
    }
    return lut;
  })();
  function tone(data) {
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const li = Math.round(.299 * r + .587 * g + .114 * b), l = li / 255;
      let R = RAMP[li * 3], G = RAMP[li * 3 + 1], B = RAMP[li * 3 + 2];
      if (b - r > 20 && b >= g - 10) {                       // water: dusty blue
        const k = Math.min(1.15, l / .78);
        R = R * .15 + 164 * k * .85; G = G * .15 + 189 * k * .85; B = B * .15 + 201 * k * .85;
      } else if (g - r > 8 && g - b > 20) {                  // parks and forest: soft sage
        const k = Math.min(1.1, l / .88);
        R = R * .2 + 196 * k * .8; G = G * .2 + 205 * k * .8; B = B * .2 + 164 * k * .8;
      } else if (r - b > 34 && r - g > 8) {                  // main roads (orange, pink): faded rose-sand
        const k = Math.min(1.12, l / .8);
        R = R * .25 + 222 * k * .75; G = G * .25 + 182 * k * .75; B = B * .25 + 150 * k * .75;
      }
      data[i] = R; data[i + 1] = G; data[i + 2] = B;
    }
  }

  /* ───────────── Tile store (shared by every map) ───────────── */
  const tiles = new Map();          // "z/x/y" -> {state:'wait'|'load'|'ok'|'err', canvas, at}
  const listeners = new Set();
    const queue = [];
  let loading = 0;
  const MAX_TILES = 220, MAX_LOADING = 6;
  const notify = () => listeners.forEach(fn => fn());

  function tileUrl(z, x, y, source) { return (source || SOURCES[sourceIndex]).url.replace('{z}', z).replace('{x}', x).replace('{y}', y).replace('{s}', 'abc'[(x + y) % 3]); }

  /* A tile picture: fetched (so a refusal is visible as a status, not a blank) and decoded off the main thread. */
  async function fetchPicture(url) {
    const res = await fetch(url, {mode: 'cors', credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin'});
    if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), {status: res.status});
    const blob = await res.blob();
    if (window.createImageBitmap) return createImageBitmap(blob);
    const url2 = URL.createObjectURL(blob), img = new Image();
    try { img.src = url2; await img.decode(); return img; } finally { URL.revokeObjectURL(url2); }
  }
  /* Switch to the next source when this one keeps failing while the phone is online. A refusal (an HTTP error
     status) counts quickly; a failure without a status (blocked, unreachable, or a refusal the browser hides) needs
     a little more; a source that has worked before gets more patience than one that never did. */
  function judge(index, ok, status) {
    const h = health[index];
    h.lastStatus = status || (ok ? 200 : 0);
    if (ok) { h.ok++; h.streak = 0; return; }
    h.failed++; h.streak++;
    const refused = status >= 400, fresh = h.ok === 0;
    const enough = refused ? (fresh ? 2 : 4) : (fresh ? 3 : 8);
    if (index === sourceIndex && h.streak >= enough && sourceIndex < SOURCES.length - 1 && navigator.onLine !== false) {
      sourceIndex++;
      for (const [key, entry] of tiles) if (entry.state === 'err' || entry.state === 'wait') tiles.delete(key);
      queue.length = 0;
    }
  }

  function startLoad(key, z, x, y) {
    const entry = tiles.get(key);
    entry.state = 'load'; loading++;
    const index = sourceIndex;
    fetchPicture(tileUrl(z, x, y, SOURCES[index])).then(picture => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = TILE;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        ctx.drawImage(picture, 0, 0, TILE, TILE);
        if (picture.close) picture.close();
        const pixels = ctx.getImageData(0, 0, TILE, TILE);
        tone(pixels.data);
        ctx.putImageData(pixels, 0, 0);
        entry.canvas = canvas; entry.state = 'ok';
        judge(index, true);
      } catch { entry.state = 'err'; judge(index, false, 0); }
    }, error => {
      entry.state = 'err';
      judge(index, false, error && error.status);
    }).finally(() => {
      loading--;
      entry.at = Date.now();
      trim();
      pump();
      notify();
    });
  }
  function pump() {
    while (loading < MAX_LOADING && queue.length) {
      const [key, z, x, y] = queue.pop();                   // newest first: what is on screen now
      const entry = tiles.get(key);
      if (entry && entry.state === 'wait') startLoad(key, z, x, y);
    }
  }
  function trim() {
    if (tiles.size <= MAX_TILES) return;
    for (const [key, entry] of tiles) {
      if (tiles.size <= MAX_TILES * .8) break;
      if (entry.state === 'ok' || entry.state === 'err') tiles.delete(key);
    }
  }
  /* Returns the toned canvas for a tile, asking for it when unknown. */
  function tile(z, x, y, request) {
    const key = SOURCES[sourceIndex].id + ':' + z + '/' + x + '/' + y;
    let entry = tiles.get(key);
    if (!entry) {
      if (!request) return null;
      entry = {state: 'wait', canvas: null, at: 0};
      tiles.set(key, entry);
      queue.push([key, z, x, y]);
    } else if (entry.state === 'err' && request && Date.now() - entry.at > 20000) {
      entry.state = 'wait'; queue.push([key, z, x, y]);   // try again after a while
    }
    if (request) {
      while (queue.length > 48) { const [old] = queue.shift(); const e = tiles.get(old); if (e && e.state === 'wait') tiles.delete(old); }   // keep only the newest asks
      pump();
    }
    return entry.state === 'ok' ? entry.canvas : (entry.state === 'err' ? 'err' : null);
  }

  /* ───────────── Drawing ───────────── */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function pinPath(ctx, x, y, r) {                            // a teardrop whose tip is at (x, y)
    const cy = y - r * 1.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x - r * .35, y - r * .55, x - r, cy + r * .7, x - r, cy);
    ctx.arc(x, cy, r, Math.PI, 0);
    ctx.bezierCurveTo(x + r, cy + r * .7, x + r * .35, y - r * .55, x, y);
    ctx.closePath();
  }

  /* The camper that marks "us": a two-tone retro van with a pennant on the roof. Centre at (0, 0). */
  function drawCamper(ctx) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2;
    // pennant
    ctx.beginPath(); ctx.moveTo(7, -7); ctx.lineTo(7, -15); ctx.stroke();
    ctx.fillStyle = C.rose; ctx.beginPath(); ctx.moveTo(7, -15); ctx.lineTo(14.5, -12.8); ctx.lineTo(7, -10.4); ctx.closePath(); ctx.fill();
    // body
    roundRect(ctx, -15, -8, 30, 15, 5);
    ctx.fillStyle = C.blue; ctx.fill();
    ctx.save(); roundRect(ctx, -15, -8, 30, 15, 5); ctx.clip();
    ctx.fillStyle = C.ivory; ctx.fillRect(-16, -9, 32, 8);   // ivory roof band
    ctx.fillStyle = C.rose; ctx.fillRect(-16, 1.4, 32, 1.6); // stripe
    ctx.restore();
    roundRect(ctx, -15, -8, 30, 15, 5); ctx.stroke();
    // windows
    ctx.fillStyle = C.blueSoft;
    [[-12, 5.2], [-5.6, 5.2], [1, 5.2]].forEach(([x, w]) => { roundRect(ctx, x, -6.3, w, 4.6, 1); ctx.fill(); ctx.stroke(); });
    roundRect(ctx, 7.6, -6.3, 5.2, 4.6, 1); ctx.fill(); ctx.stroke();
    // wheels
    [-8.5, 8.5].forEach(x => {
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(x, 7.2, 3.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.ivory; ctx.beginPath(); ctx.arc(x, 7.2, 1.3, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  }

  const ICONS = {                                             // small glyphs for suggestions, 12×12 around (0, 0)
    pharmacy(ctx) { ctx.fillRect(-1.6, -5, 3.2, 10); ctx.fillRect(-5, -1.6, 10, 3.2); },
    grocery(ctx) { ctx.beginPath(); ctx.moveTo(-5, -1); ctx.lineTo(5, -1); ctx.lineTo(3.4, 4.6); ctx.lineTo(-3.4, 4.6); ctx.closePath(); ctx.fill(); ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(-3, -1); ctx.lineTo(-1.5, -4.6); ctx.lineTo(1.5, -4.6); ctx.lineTo(3, -1); ctx.stroke(); },
    play(ctx) { ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.2 : 5.2; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); },
    search(ctx) { ctx.lineWidth = 1.7; ctx.beginPath(); ctx.arc(-1, -1, 3.4, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(1.4, 1.4); ctx.lineTo(4.8, 4.8); ctx.stroke(); },
    breaks(ctx) { roundRect(ctx, -4.5, -1.5, 7, 6, 1.6); ctx.fill(); ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(3.4, 1.4, 2, -Math.PI / 2, Math.PI / 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-2.5, -3); ctx.lineTo(-2.5, -5); ctx.moveTo(0, -3); ctx.lineTo(0, -5); ctx.stroke(); },
    fuel(ctx) { roundRect(ctx, -4.6, -5, 6.4, 10, 1.2); ctx.fill(); ctx.fillStyle = C.sand; ctx.fillRect(-3.4, -3.6, 4, 2.6); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(1.8, -2); ctx.lineTo(4.2, -0.4); ctx.lineTo(4.2, 3.4); ctx.stroke(); },
    food(ctx) { ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(-3, -5); ctx.lineTo(-3, 5); ctx.moveTo(-4.6, -5); ctx.lineTo(-4.6, -1.6); ctx.quadraticCurveTo(-3, 0.4, -1.4, -1.6); ctx.lineTo(-1.4, -5); ctx.stroke(); ctx.beginPath(); ctx.ellipse(3, -2, 1.8, 3.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(2.4, 0, 1.2, 5); },
    outdoors(ctx) { ctx.beginPath(); ctx.moveTo(0, -5.4); ctx.lineTo(4.6, 2); ctx.lineTo(-4.6, 2); ctx.closePath(); ctx.fill(); ctx.fillRect(-0.8, 2, 1.6, 3.4); },
    sights(ctx) { ctx.beginPath(); ctx.moveTo(-5, -1.6); ctx.lineTo(0, -5.2); ctx.lineTo(5, -1.6); ctx.closePath(); ctx.fill(); ctx.fillRect(-4, 3.4, 8, 1.6); [-3, -0.6, 1.8].forEach(x => ctx.fillRect(x, -1, 1.2, 4.4)); },
    toilets(ctx) { ctx.beginPath(); ctx.arc(-2.6, -3.6, 1.4, 0, Math.PI * 2); ctx.arc(2.6, -3.6, 1.4, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(-3.8, -1.6, 2.4, 6.4); ctx.beginPath(); ctx.moveTo(2.6, -1.8); ctx.lineTo(4.6, 3); ctx.lineTo(0.6, 3); ctx.closePath(); ctx.fill(); ctx.fillRect(1.8, 3, 1.6, 2); }
  };

  const niceScale = meters => {
    const steps = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000];
    return steps.reduce((best, s) => (Math.abs(s - meters) < Math.abs(best - meters) ? s : best), steps[0]);
  };

  function clip(text, n) { return text.length > n ? text.slice(0, n - 1) + '…' : text; }

  /* Paints one frame. Pure: all it needs is the view, the data and a canvas context. Returns what it drew. */
  function paint(ctx, w, h, view, data, opts) {
    opts = opts || {};
    const S = TILE * Math.pow(2, view.zoom);
    const px = lon => (wx(lon) - view.cx) * S + w / 2, py = lat => (wy(lat) - view.cy) * S + h / 2;
    const out = {hits: [], drawn: 0, missing: 0, failed: 0};

    ctx.fillStyle = C.land; ctx.fillRect(0, 0, w, h);

    // tiles (the picture that is already there stands in while a sharper one is on its way)
    const tz = clamp(Math.round(view.zoom), MIN_Z, MAX_Z), n = 1 << tz, ts = S / n;
    const x0 = Math.floor((view.cx - w / 2 / S) * n), x1 = Math.floor((view.cx + w / 2 / S) * n);
    const y0 = Math.max(0, Math.floor((view.cy - h / 2 / S) * n)), y1 = Math.min(n - 1, Math.floor((view.cy + h / 2 / S) * n));
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const tw = ((tx % n) + n) % n;
        const dx = (tx / n - view.cx) * S + w / 2, dy = (ty / n - view.cy) * S + h / 2;
        let got = tile(tz, tw, ty, opts.request !== false);
        if (got === 'err') { out.failed++; got = null; }
        if (got) { ctx.drawImage(got, Math.floor(dx), Math.floor(dy), Math.ceil(ts) + 1, Math.ceil(ts) + 1); out.drawn++; continue; }
        out.missing++;
        for (let up = 1; up <= 4 && tz - up >= MIN_Z; up++) {   // a coarser tile, scaled up
          const parent = tile(tz - up, tw >> up, ty >> up, false);
          if (parent && parent !== 'err') {
            const size = TILE / (1 << up), sx = (tw & ((1 << up) - 1)) * size, sy = (ty & ((1 << up) - 1)) * size;
            ctx.drawImage(parent, sx, sy, size, size, Math.floor(dx), Math.floor(dy), Math.ceil(ts) + 1, Math.ceil(ts) + 1);
            break;
          }
        }
      }
    }

    // no tiles at all: a quiet graticule so the markings still sit on something map-like
    if (!out.drawn) {
      ctx.save(); ctx.strokeStyle = '#cfc3a8'; ctx.lineWidth = 1; ctx.globalAlpha = .7;
      const deg = [1, .5, .25, .1, .05, .02, .01, .005].find(d => d * S / 360 >= 70) || .005;
      const west = lonOf(view.cx - w / 2 / S), east = lonOf(view.cx + w / 2 / S), north = latOf(view.cy - h / 2 / S), south = latOf(view.cy + h / 2 / S);
      ctx.beginPath();
      for (let lon = Math.ceil(west / deg) * deg; lon <= east; lon += deg) { const x = Math.round(px(lon)) + .5; ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let lat = Math.ceil(south / deg) * deg; lat <= north; lat += deg) { const y = Math.round(py(lat)) + .5; ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke(); ctx.restore();
    }

    // route: dotted ink ahead, a solid soft line for the part already travelled
    const path = data.path;
    if (path && path.length > 1) {
      const pts = [];
      let lastX = NaN, lastY = NaN;
      path.forEach(([lat, lon], i) => {
        const x = px(lon), y = py(lat);
        if (i === 0 || i === path.length - 1 || Math.hypot(x - lastX, y - lastY) > 1.6) { pts.push([x, y, i]); lastX = x; lastY = y; }
      });
      const stroke = (from, to, style) => {
        ctx.beginPath(); let started = false;
        for (const p of pts) { if (p[2] < from || p[2] > to) continue; if (!started) { ctx.moveTo(p[0], p[1]); started = true; } else ctx.lineTo(p[0], p[1]); }
        if (started) style();
      };
      ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const passed = data.passedIdx == null ? -1 : data.passedIdx;
      stroke(0, path.length, () => { ctx.strokeStyle = 'rgba(251,246,232,.92)'; ctx.lineWidth = 7; ctx.stroke(); });
      if (passed > 0) stroke(0, passed, () => { ctx.strokeStyle = C.blueSoft; ctx.lineWidth = 3.4; ctx.stroke(); });
      stroke(Math.max(0, passed), path.length, () => {
        ctx.strokeStyle = C.rose; ctx.lineWidth = 3.2;
        ctx.setLineDash(data.approx ? [2, 9] : [9, 7]); ctx.stroke(); ctx.setLineDash([]);
      });
      ctx.restore();
    }

    // where every stop lands on screen (needed first, so names can be laid out under the pins)
    const live = !!(data.us && placed(data.us));
    const stopDraws = [];
    (data.stops || []).forEach(s => {
      if (!placed(s)) return;
      const x = px(s.lon), y = py(s.lat);
      if (x < -30 || y < -60 || x > w + 30 || y > h + 30) return;
      const camper = s.state === 'here' && !live, sel = data.selectedId === s.id, r = sel ? 13 : 11.5;
      stopDraws.push({s, x, y, camper, sel, r});
    });

    // names: the selected one always, the others while they fit
    ctx.font = '600 12.5px "DT Sans", Arial, sans-serif'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl'; ctx.textAlign = 'left';
    const taken = [];
    stopDraws.slice().sort((a, b) => b.sel - a.sel).forEach(({s, x, y, camper, r}) => {
      const text = clip(s.name || '', 16), tw = ctx.measureText(text).width + 14;
      const ax = camper ? x + 25 : x + r + 3, ay = camper ? y - 29 : y - r * 1.9;
      let bx = ax;
      if (bx + tw > w - 4) bx = (camper ? x - 25 : x - r - 3) - tw;     // no room on the right: put it on the left
      const box = {x: bx, y: ay - 11, w: tw, h: 22};
      if (box.x < 2 || box.y < 2 || box.y + box.h > h - 2) return;
      if (!(data.selectedId === s.id) && taken.some(t => box.x < t.x + t.w && box.x + box.w > t.x && box.y < t.y + t.h && box.y + box.h > t.y)) return;
      taken.push(box);
      roundRect(ctx, box.x, box.y, box.w, box.h, 5);
      ctx.fillStyle = 'rgba(251,246,232,.94)'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = C.line; ctx.stroke();
      ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.fillText(text, box.x + tw / 2, box.y + box.h / 2 + .5);
    });
    ctx.direction = 'ltr';

    // places worth a detour
    (data.suggestions || []).forEach(s => {
      const x = px(s.lon), y = py(s.lat);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return;
      const sel = data.selectedId === s.id, r = sel ? 12 : 10;
      ctx.save(); ctx.translate(x, y - r);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = s.added ? C.blueSoft : C.sand; ctx.fill();
      ctx.lineWidth = sel ? 3 : 2; ctx.strokeStyle = sel ? C.blue : C.ivory; ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle = C.ink;
      (ICONS[s.cat] || ICONS.play)(ctx);
      ctx.restore();
      out.hits.push({id: s.id, kind: 'suggestion', x, y: y - r, r: r + 6, tip: [x, y]});
    });

    // stops
    stopDraws.forEach(({s, x, y, camper, sel, r}) => {
      if (camper) { drawUs({x, y, live: false}, s.n); out.hits.push({id: s.id, kind: 'stop', x, y: y - 29, r: 26, tip: [x, y]}); return; }
      pinPath(ctx, x, y, r);
      ctx.fillStyle = s.state === 'past' ? C.blueSoft : (s.state === 'here' ? C.rose : C.ivory);
      ctx.fill();
      ctx.lineWidth = sel ? 3 : 2; ctx.strokeStyle = sel || s.state === 'here' ? C.rose : C.blue; ctx.stroke();
      ctx.fillStyle = s.state === 'past' || s.state === 'here' ? C.ivory : C.blue;
      ctx.font = `italic 700 ${r > 12 ? 14 : 13}px Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(s.n), x, y - r * 1.9 + 1);
      out.hits.push({id: s.id, kind: 'stop', x, y: y - r * 1.9, r: r + 8, tip: [x, y]});
    });

    // "us", live: the camper where the phone says we are
    if (live) {
      const ux = px(data.us.lon), uy = py(data.us.lat);
      drawUs({x: ux, y: uy, live: true, accuracy: data.us.accuracy}, null);
      out.hits.push({id: 'us', kind: 'us', x: ux, y: uy - 29, r: 24, tip: [ux, uy]});
    }

    function drawUs(at, n) {
      if (at.x < -40 || at.y < -60 || at.x > w + 40 || at.y > h + 40) return;
      ctx.save(); ctx.translate(at.x, at.y);
      if (at.live && at.accuracy) {
        const pxr = at.accuracy / (156543.03 * Math.cos(latOf(view.cy) * Math.PI / 180) / Math.pow(2, view.zoom));
        if (pxr > 6) { ctx.beginPath(); ctx.arc(0, 0, Math.min(pxr, 200), 0, Math.PI * 2); ctx.fillStyle = 'rgba(75,97,124,.12)'; ctx.fill(); ctx.strokeStyle = 'rgba(75,97,124,.45)'; ctx.lineWidth = 1; ctx.stroke(); }
      }
      // little tail, then the tag
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-6, -12); ctx.lineTo(6, -12); ctx.closePath(); ctx.fillStyle = C.rose; ctx.fill();
      ctx.translate(0, -29);
      ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.shadowColor = 'rgba(40,30,30,.28)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
      ctx.fillStyle = C.ivory; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 3; ctx.strokeStyle = C.rose; ctx.stroke();
      ctx.save(); ctx.translate(0, 2); ctx.scale(.9, .9); drawCamper(ctx); ctx.restore();
      if (n != null) {
        ctx.beginPath(); ctx.arc(17, 14, 8.5, 0, Math.PI * 2); ctx.fillStyle = C.blue; ctx.fill();
        ctx.fillStyle = C.ivory; ctx.font = 'italic 700 11px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n), 17, 14.5);
      }
      ctx.restore();
    }

    // compass rose, top corner
    if (opts.furniture !== false) {
      ctx.save(); ctx.translate(w - 28, 30);
      ctx.globalAlpha = .85;
      ctx.fillStyle = C.blue;
      ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(4, -3); ctx.lineTo(0, 0); ctx.lineTo(-4, -3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.blueSoft;
      ctx.beginPath(); ctx.moveTo(0, 15); ctx.lineTo(4, 3); ctx.lineTo(0, 0); ctx.lineTo(-4, 3); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-15, 0); ctx.lineTo(-3, -4); ctx.lineTo(0, 0); ctx.lineTo(-3, 4); ctx.closePath(); ctx.moveTo(15, 0); ctx.lineTo(3, -4); ctx.lineTo(0, 0); ctx.lineTo(3, 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = C.blue; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = C.ink; ctx.font = 'italic 700 11px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText('N', 0, -19);
      ctx.restore();
      // scale bar, bottom left
      const mpp = 156543.03 * Math.cos(latOf(view.cy) * Math.PI / 180) / Math.pow(2, view.zoom);
      const meters = niceScale(mpp * 90), len = meters / mpp;
      ctx.save(); ctx.translate(12, h - 16);
      ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, 0); ctx.lineTo(len, 0); ctx.lineTo(len, -4); ctx.stroke();
      ctx.fillStyle = C.ink; ctx.font = '600 11px "DT Sans", Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(251,246,232,.95)'; ctx.shadowBlur = 3;
      ctx.fillText(meters >= 1000 ? meters / 1000 + ' km' : meters + ' m', 0, -8);
      ctx.restore();
    }
    return out;
  }

  /* ───────────── Views stay between visits ───────────── */
  const views = {};                                           // key -> {cx, cy, zoom, auto}
  const stills = {};                                          // key -> {url}
  const instances = new Map();

  function fitView(data, w, h, pad) {
    const list = [];
    (data.stops || []).forEach(s => { if (placed(s)) list.push([s.lat, s.lon]); });
    if (data.path && data.path.length) list.push(...data.path);
    (data.focus || []).forEach(p => list.push(p));
    if (!list.length) return {cx: wx(35.0), cy: wy(31.6), zoom: 7, auto: true};
    const lats = list.map(p => p[0]), lons = list.map(p => p[1]);
    const west = Math.min(...lons), east = Math.max(...lons), south = Math.min(...lats), north = Math.max(...lats);
    const dx = Math.max(1e-6, wx(east) - wx(west)), dy = Math.max(1e-6, wy(south) - wy(north));
    const padX = pad + 24, padTop = pad + 34, padBottom = pad;
    const zx = Math.log2(Math.max(40, w - 2 * padX) / (TILE * dx)), zy = Math.log2(Math.max(40, h - padTop - padBottom) / (TILE * dy));
    const zoom = clamp(Math.min(zx, zy), MIN_Z, list.length === 1 || (dx < 1e-4 && dy < 1e-4) ? 13 : 16);
    // pin heads and the camper tag are drawn above their tips: lower the content a little inside the frame
    const S = TILE * Math.pow(2, zoom);
    return {cx: (wx(west) + wx(east)) / 2, cy: (wy(south) + wy(north)) / 2 - 22 / S, zoom: Math.floor(zoom * 4) / 4, auto: true};
  }

  /* ───────────── The map as an element ───────────── */
  const SVG = {
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
    fit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>'
  };

  function create(slot, options) {
    const key = options.key;
    const old = instances.get(key);
    if (old) old.destroy();

    slot.classList.add('dt-map');
    slot.dataset.map = key;
    slot.tabIndex = 0;
    slot.setAttribute('role', 'group');
    slot.setAttribute('aria-label', options.label || 'מפה');
    slot.replaceChildren();
    const canvas = document.createElement('canvas');
    canvas.className = 'dt-map-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const pins = document.createElement('div'); pins.className = 'dt-map-pins';
    const frame = document.createElement('div'); frame.className = 'dt-map-frame'; frame.setAttribute('aria-hidden', 'true');
    const note = document.createElement('div'); note.className = 'dt-map-note'; note.hidden = true;
    const banner = document.createElement('div'); banner.className = 'dt-map-banner'; banner.hidden = true;
    const controls = document.createElement('div'); controls.className = 'dt-map-controls';
    const credit = document.createElement('a');
    credit.className = 'dt-map-credit'; credit.href = 'https://www.openstreetmap.org/copyright'; credit.target = '_blank'; credit.rel = 'noopener'; credit.textContent = '© OpenStreetMap';
    slot.append(canvas, frame, pins, note, banner, controls, credit);

    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = 1, hits = [], destroyed = false, raf = 0, stillTimer = 0, lastDrawn = {drawn: 0, failed: 0};
    let view = views[key] ? {...views[key]} : null;
    const data = () => options.data() || {};

    function addControl(label, svg, onClick, extra) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dt-map-btn' + (extra ? ' ' + extra : ''); b.setAttribute('aria-label', label); b.title = label; b.innerHTML = svg;
      b.addEventListener('click', e => { e.stopPropagation(); onClick(b); });
      controls.append(b); return b;
    }
    addControl('התקרבות', SVG.plus, () => zoomBy(1));
    addControl('התרחקות', SVG.minus, () => zoomBy(-1));
    addControl('התאמה לכל המסלול', SVG.fit, () => { fit(true); if (options.onUserMove) options.onUserMove(); });
    (options.controls || []).forEach(c => { c.el = addControl(c.label, c.svg, () => c.onClick(c), c.className); });

    function measure() {
      const r = slot.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) return false;
      const nd = Math.min(2, window.devicePixelRatio || 1);
      if (Math.abs(r.width - w) > .5 || Math.abs(r.height - h) > .5 || nd !== dpr) {
        w = r.width; h = r.height; dpr = nd;
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      }
      return true;
    }

    function fit(animate) {
      if (!measure()) return;
      const next = fitView(data(), w, h, 36);
      if (animate) glide(next); else { view = next; changed(false); }
    }

    function changed(user) {
      if (user && view) view.auto = false;
      if (user && options.onUserMove) options.onUserMove();
      views[key] = {...view};
      schedule();
    }

    function schedule() { if (!raf && !destroyed) raf = requestAnimationFrame(draw); }

    function syncPins(list) {
      // one invisible button per pin: Tab reaches it, Enter selects it
      const want = list.filter(p => p.kind !== 'us');
      while (pins.children.length > want.length) pins.lastChild.remove();
      while (pins.children.length < want.length) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'dt-map-pin';
        b.addEventListener('click', e => { if (e.detail === 0 && b.dataset.id) { e.stopPropagation(); options.onPin && options.onPin(b.dataset.id, b.dataset.kind); } });
        pins.append(b);
      }
      const d = data();
      want.forEach((p, i) => {
        const b = pins.children[i];
        b.style.transform = `translate(${(p.x - 15).toFixed(1)}px,${(p.y - 18).toFixed(1)}px)`;
        if (b.dataset.id !== p.id) { b.dataset.id = p.id; b.dataset.kind = p.kind; }
        const stop = p.kind === 'stop' ? (d.stops || []).find(s => s.id === p.id) : (d.suggestions || []).find(s => s.id === p.id);
        const label = stop ? (p.kind === 'stop' ? `תחנה ${stop.n}: ${stop.name}` : `הצעה: ${stop.name}`) : 'סימון במפה';
        if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      });
    }

    function draw() {
      raf = 0;
      if (destroyed || !slot.isConnected) return;
      if (!measure()) return;
      if (!view) { view = fitView(data(), w, h, 36); views[key] = {...view}; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const d = data();
      const result = paint(ctx, w, h, view, d, {});
      hits = result.hits; lastDrawn = result;
      syncPins(hits);
      const src = SOURCES[sourceIndex];
      if (credit.dataset.source !== src.id) { credit.dataset.source = src.id; credit.href = src.href; credit.textContent = src.credit; }
      const offline = !result.drawn && result.failed > 0;
      if (offline !== !note.hidden) {
        note.hidden = !offline;
        if (offline) note.textContent = 'המפה עצמה לא נטענה כרגע · הסימונים והמסלול נשארים';
      }
      slot.classList.toggle('dt-map-placing', !!d.placing);
      if (d.placing) { banner.hidden = false; if (banner.dataset.label !== d.placing.label) { banner.dataset.label = d.placing.label; banner.replaceChildren(); const t = document.createElement('span'); t.textContent = d.placing.label; const c = document.createElement('button'); c.type = 'button'; c.textContent = 'ביטול'; c.addEventListener('click', e => { e.stopPropagation(); options.onCancelPlacing && options.onCancelPlacing(); }); banner.append(t, c); } }
      else { banner.hidden = true; banner.dataset.label = ''; }
      (options.controls || []).forEach(c => { if (c.el && c.pressed) c.el.setAttribute('aria-pressed', String(!!c.pressed())); });
      clearTimeout(stillTimer);
      stillTimer = setTimeout(captureStill, 700);
    }

    function captureStill() {
      if (destroyed || !canvas.width) return;
      try {
        canvas.toBlob(blob => {
          if (!blob || destroyed) return;
          if (stills[key]) URL.revokeObjectURL(stills[key].url);
          stills[key] = {url: URL.createObjectURL(blob)};
        }, 'image/jpeg', .84);
      } catch { /* a tainted canvas has no picture: the page turns without one */ }
    }

    /* ───── motion ───── */
    let anim = 0;
    function stopAnim() { cancelAnimationFrame(anim); anim = 0; }
    function glide(next, ms) {
      stopAnim();
      const from = {...view}, started = performance.now(), dur = ms || 520;
      const step = now => {
        const t = clamp((now - started) / dur, 0, 1), e = 1 - Math.pow(1 - t, 3);
        // travel in a "zoom-aware" way: interpolate in screen terms so the move reads as one smooth swoop
        view = {cx: from.cx + (next.cx - from.cx) * e, cy: from.cy + (next.cy - from.cy) * e, zoom: from.zoom + (next.zoom - from.zoom) * e, auto: next.auto};
        changed(false);
        if (t < 1) anim = requestAnimationFrame(step); else anim = 0;
      };
      anim = requestAnimationFrame(step);
    }
    function zoomAt(x, y, zoom) {
      zoom = clamp(zoom, MIN_Z, MAX_Z);
      const S = TILE * Math.pow(2, view.zoom), S2 = TILE * Math.pow(2, zoom);
      const mx = view.cx + (x - w / 2) / S, my = view.cy + (y - h / 2) / S;
      view = {cx: mx - (x - w / 2) / S2, cy: clamp(my - (y - h / 2) / S2, 0, 1), zoom, auto: false};
      changed(true);
    }
    function zoomBy(delta, x, y) {
      if (!measure() || !view) return;
      const target = clamp(Math.round(view.zoom + delta), MIN_Z, MAX_Z);
      const ax = x == null ? w / 2 : x, ay = y == null ? h / 2 : y;
      const S = TILE * Math.pow(2, view.zoom), S2 = TILE * Math.pow(2, target);
      const mx = view.cx + (ax - w / 2) / S, my = view.cy + (ay - h / 2) / S;
      glide({cx: mx - (ax - w / 2) / S2, cy: clamp(my - (ay - h / 2) / S2, 0, 1), zoom: target, auto: false});
    }
    function focus(lat, lon, zoom) {
      if (!measure()) return;
      const z = zoom == null ? Math.max(view ? view.zoom : 0, 13) : zoom;
      const S = TILE * Math.pow(2, z);
      glide({cx: wx(lon), cy: wy(lat) - 20 / S, zoom: z, auto: false});
    }
    /* Make sure a point is visible without moving the map more than needed. */
    function reveal(lat, lon) {
      if (!measure() || !view) return;
      const S = TILE * Math.pow(2, view.zoom);
      const x = (wx(lon) - view.cx) * S + w / 2, y = (wy(lat) - view.cy) * S + h / 2;
      if (x > 30 && x < w - 30 && y > 50 && y < h - 20) return;
      focus(lat, lon, view.zoom);
    }

    /* ───── pointer: pan, pin drag, pinch, tap, double-tap ───── */
    const pointers = new Map();
    let g = null, lastTap = {t: 0, x: 0, y: 0}, velocity = {x: 0, y: 0, t: 0};
    const local = e => { const r = slot.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const ignored = e => e.target.closest('.dt-map-controls,.dt-map-credit,.dt-map-banner');
    const hitAt = (x, y) => {
      let best = null, bestD = Infinity;
      for (const hp of hits) { const dd = Math.hypot(x - hp.x, y - hp.y); if (dd <= hp.r && dd < bestD) { best = hp; bestD = dd; } }
      return best;
    };
    const lonLatAt = (x, y) => {
      const S = TILE * Math.pow(2, view.zoom);
      return [latOf(clamp(view.cy + (y - h / 2) / S, 0, 1)), lonOf(view.cx + (x - w / 2) / S)];
    };

    slot.addEventListener('pointerdown', e => {
      if (ignored(e) || !view || !measure()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stopAnim();
      const [x, y] = local(e);
      pointers.set(e.pointerId, {x, y});
      try { slot.setPointerCapture(e.pointerId); } catch { /* gone already */ }
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        g = {mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: view.zoom, moved: true};
      } else if (pointers.size === 1) {
        const hit = hitAt(x, y), d = data();
        g = {mode: 'pending', x0: x, y0: y, t0: performance.now(), cx0: view.cx, cy0: view.cy, hit,
          dragPin: hit && hit.kind === 'stop' && d.selectedId === hit.id && !d.placing && options.onMove ? hit : null};
        velocity = {x: 0, y: 0, t: performance.now()};
      }
    });
    slot.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId) || !g) return;
      const [x, y] = local(e);
      const prev = pointers.get(e.pointerId);
      pointers.set(e.pointerId, {x, y});
      if (g.mode === 'pinch' && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, g.z0 + Math.log2((Math.hypot(a.x - b.x, a.y - b.y) || 1) / g.d0));
        return;
      }
      if (g.mode === 'pending') {
        if (Math.hypot(x - g.x0, y - g.y0) < 7) return;
        g.mode = g.dragPin ? 'pin' : 'pan'; g.moved = true;
        slot.classList.add('dt-map-dragging');
      }
      if (g.mode === 'pan') {
        const S = TILE * Math.pow(2, view.zoom), now = performance.now();
        view = {...view, cx: g.cx0 - (x - g.x0) / S, cy: clamp(g.cy0 - (y - g.y0) / S, 0, 1), auto: false};
        const dt = Math.max(1, now - velocity.t);
        velocity = {x: velocity.x * .5 + (x - prev.x) / dt * .5, y: velocity.y * .5 + (y - prev.y) / dt * .5, t: now};
        changed(true);
      } else if (g.mode === 'pin') {
        const [lat, lon] = lonLatAt(x, y - 14);
        g.last = [lat, lon];
        options.onMove(g.hit.id, lat, lon, false);
        schedule();
      }
    });
    const release = e => {
      if (!pointers.has(e.pointerId)) return;
      const [x, y] = local(e);
      pointers.delete(e.pointerId);
      slot.classList.remove('dt-map-dragging');
      const done = g;
      if (!done) return;
      if (done.mode === 'pinch') { if (pointers.size < 2) { g = null; pointers.clear(); } return; }
      g = null;
      if (done.mode === 'pan' && e.type === 'pointerup') {            // a little glide after a flick
        let vx = velocity.x, vy = velocity.y;
        if (Math.hypot(vx, vy) > .25 && performance.now() - velocity.t < 90) {
          const run = now0 => {
            let last = now0;
            const step = now => {
              const dt = Math.min(40, now - last); last = now;
              const f = Math.pow(.94, dt / 16.7);
              vx *= f; vy *= f;
              const S = TILE * Math.pow(2, view.zoom);
              view = {...view, cx: view.cx - vx * dt / S, cy: clamp(view.cy - vy * dt / S, 0, 1), auto: false};
              changed(true);
              if (Math.hypot(vx, vy) > .03) anim = requestAnimationFrame(step); else anim = 0;
            };
            anim = requestAnimationFrame(step);
          };
          anim = requestAnimationFrame(run);
        }
      } else if (done.mode === 'pin') {
        if (done.last) options.onMove(done.hit.id, done.last[0], done.last[1], true);
      } else if (done.mode === 'pending' && e.type === 'pointerup') {
        const now = performance.now(), d = data();
        const hit = hitAt(x, y);
        if (d.placing && !hit) { const [lat, lon] = lonLatAt(x, y); options.onTap && options.onTap(lat, lon); return; }
        if (hit) { options.onPin && options.onPin(hit.id, hit.kind); lastTap.t = 0; return; }
        if (now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 28) { zoomBy(1, x, y); lastTap.t = 0; }
        else { lastTap = {t: now, x, y}; options.onEmptyTap && options.onEmptyTap(); }
      }
    };
    slot.addEventListener('pointerup', release);
    slot.addEventListener('pointercancel', release);
    slot.addEventListener('wheel', e => {
      if (!view || !measure()) return;
      e.preventDefault();
      const [x, y] = local(e);
      zoomAt(x, y, view.zoom - e.deltaY * (e.ctrlKey ? .01 : .0018) * (e.deltaMode ? 16 : 1));
    }, {passive: false});
    slot.addEventListener('keydown', e => {
      if (e.target !== slot || !view || !measure()) return;
      const S = TILE * Math.pow(2, view.zoom), step = 80 / S;
      const moves = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]};
      if (moves[e.key]) { view = {...view, cx: view.cx + moves[e.key][0], cy: clamp(view.cy + moves[e.key][1], 0, 1), auto: false}; changed(true); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === '+' || e.key === '=') { zoomBy(1); e.preventDefault(); }
      else if (e.key === '-') { zoomBy(-1); e.preventDefault(); }
    });

    const resizer = new ResizeObserver(() => { if (measure()) { if (view && view.auto) view = fitView(data(), w, h, 36); schedule(); } });
    resizer.observe(slot);
    listeners.add(schedule);

    const instance = {
      el: slot, key,
      invalidate: schedule,
      fit, focus, reveal, zoomBy,
      fitTo(points) { if (!measure() || !points.length) return; glide({...fitView({focus: points.map(p => [p.lat, p.lon])}, w, h, 36), auto: false}); },
      refit() { if (!view || view.auto) { if (measure()) { view = fitView(data(), w, h, 36); views[key] = {...view}; } } schedule(); },
      get view() { return view; },
      destroy() {
        destroyed = true; stopAnim(); cancelAnimationFrame(raf); clearTimeout(stillTimer);
        resizer.disconnect(); listeners.delete(schedule);
        if (instances.get(key) === instance) instances.delete(key);
      },
      picture(type, quality) { try { return canvas.toDataURL(type || 'image/jpeg', quality || .86); } catch { return ''; } }
    };
    instances.set(key, instance);
    if (measure() && !view) { view = fitView(data(), w, h, 36); views[key] = {...view}; }
    if (slot.isConnected) draw(); else schedule();     // first paint straight away: no blank frame when a page re-renders
    return instance;
  }

  /* A finished canvas of a map at a given size, for the PDF booklet. Waits (briefly) for the tiles. */
  async function snapshot({data, width, height, dpr = 2, waitMs = 5000, view}) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    const v = view || fitView(data, width, height, 36);
    const started = Date.now();
    for (;;) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const r = paint(ctx, width, height, v, data, {fresh: true});
      const pending = [...tiles.values()].some(t => t.state === 'wait' || t.state === 'load');
      if ((!pending && !r.missing) || Date.now() - started > waitMs || (!r.drawn && r.failed && !pending)) break;
      await new Promise(resolve => { const fn = () => { listeners.delete(fn); resolve(); }; listeners.add(fn); setTimeout(fn, 250); });
    }
    return canvas;
  }

  /* A quick picture from whatever tiles are already known: used as the stand-in while a page turns in. */
  function renderStill(key, data, width, height) {
    try {
      const dpr = Math.min(2, window.devicePixelRatio || 1), canvas = document.createElement('canvas');
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const v = views[key] && views[key].zoom ? views[key] : fitView(data, width, height, 36);
      paint(ctx, width, height, v, data, {});
      return canvas.toDataURL('image/jpeg', .8);
    } catch { return ''; }
  }

  window.DaytrippingMap = Object.freeze({
    create, snapshot, fitView, renderStill,
    still: key => (stills[key] && stills[key].url) || '',
    source: () => ({id: SOURCES[sourceIndex].id, credit: SOURCES[sourceIndex].credit, url: SOURCES[sourceIndex].url, health: health.map((h, i) => ({id: SOURCES[i].id, ...h}))}),
    sources: SOURCES,
    instance: key => instances.get(key) || null,
    paint, drawCamper
  });
}());
