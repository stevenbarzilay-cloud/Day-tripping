/* Daytripping — a small map of the places we were. No dependencies.

   OpenStreetMap raster tiles are re-inked on a canvas in the look the book chose (vintage, pencil, watercolour,
   kraft paper or night), then drawn over with the places: in one of the marker styles (pins, stamps, flags, hearts,
   dots) or as the sticker a place was given, a dotted line between them in the order of the journey, and the little
   camper that marks where we are now. Everything visual lives on one canvas so the page-turn engine can take a
   picture of it; the places also exist as invisible buttons for keyboard and screen readers.

   Public API:  DaytrippingMap.create(host, options) -> instance
                DaytrippingMap.still(key)            -> url of the last picture of that map, or ''
                DaytrippingMap.snapshot(spec)        -> Promise<canvas>, for the printed book and the style previews
                DaytrippingMap.STYLES, MARKERS       -> the looks a book can choose: [{id, name}]
                DaytrippingMap.marker(ctx, spec)     -> one marker on its own (the marker previews)
                DaytrippingMap.viewFor(saved, width) -> a framing saved on one map, for a map of another width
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
  const CAMPER = {ink: '#33363f', blue: '#3a4d66', blueSoft: '#8fa5b9', rose: '#86484a', ivory: '#fbf6e8'};
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const placed = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);

  /* ───────────── The looks ─────────────
     ramp: the tile's lightness -> a colour (land, lettering, the lines of the map). water, park, road: the colour of
     each, and mod: how much it keeps the tile's own light and shade (negative on a dark map). white: plain streets,
     when they need their own colour. Then the colours drawn over the map: land (no tiles yet), grid, ink and furn
     (compass and scale), paper, accent and edge (the markers), soft, and the labels. */
  const STYLE_DEFS = {
    vintage: {name: 'וינטג׳', ramp: [[0, 52, 52, 68], [.5, 176, 160, 134], [.9, 236, 226, 202], [1, 250, 245, 230]],
      water: [164, 189, 201], park: [196, 205, 164], road: [222, 182, 150], mod: 1.25,
      land: '#ebe1ca', grid: '#cfc3a8', ink: '#33363f', furn: '#3a4d66', paper: '#fbf6e8', accent: '#86484a', edge: '#3a4d66', soft: '#8fa5b9',
      labelFill: 'rgba(251,246,232,.94)', labelLine: '#c6baa1', labelInk: '#33363f'},
    pencil: {name: 'עיפרון', ramp: [[0, 74, 66, 60], [.45, 158, 149, 138], [.85, 238, 233, 222], [1, 251, 248, 241]],
      water: [208, 216, 214], park: [226, 227, 208], road: [251, 249, 243], mod: .8,
      land: '#f3eee3', grid: '#d9d1c1', ink: '#3d3833', furn: '#4a4440', paper: '#fdfbf5', accent: '#9a4f3a', edge: '#4a4440', soft: '#a39a8f',
      labelFill: 'rgba(253,251,245,.95)', labelLine: '#cfc6b6', labelInk: '#3d3833'},
    watercolor: {name: 'צבעי מים', ramp: [[0, 58, 64, 80], [.5, 172, 166, 152], [.9, 244, 234, 212], [1, 251, 245, 230]],
      water: [138, 188, 212], park: [172, 208, 148], road: [255, 249, 238], mod: 1.1,
      land: '#f3e8cf', grid: '#d6ccb4', ink: '#38404c', furn: '#2f5d73', paper: '#fffdf7', accent: '#c4594f', edge: '#2f5d73', soft: '#8cb8cc',
      labelFill: 'rgba(255,253,247,.95)', labelLine: '#d0c4aa', labelInk: '#38404c'},
    kraft: {name: 'נייר קראפט', ramp: [[0, 58, 44, 33], [.5, 140, 110, 78], [.9, 200, 168, 124], [1, 212, 182, 138]],
      water: [132, 156, 160], park: [164, 164, 116], road: [236, 219, 182], mod: 1,
      land: '#c9a87a', grid: '#b3935f', ink: '#33271d', furn: '#33271d', paper: '#f6ecd6', accent: '#9c3b34', edge: '#33271d', soft: '#7d8f8d',
      labelFill: 'rgba(246,236,214,.95)', labelLine: '#a98b5e', labelInk: '#33271d'},
    night: {name: 'לילה', ramp: [[0, 236, 226, 204], [.45, 128, 140, 162], [.85, 44, 58, 82], [1, 32, 44, 66]],
      water: [20, 31, 50], park: [37, 56, 62], road: [124, 136, 150], white: [70, 86, 114], mod: -.5, dark: true,
      land: '#22304a', grid: '#34466a', ink: '#ece3cf', furn: '#e8dfc8', paper: '#f4ecd8', accent: '#e0a15a', edge: '#22304a', soft: '#6f84a6',
      labelFill: 'rgba(244,236,216,.95)', labelLine: '#8796b3', labelInk: '#22304a'}
  };
  function ramp(stops) {
    const lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      const l = i / 255;
      let k = 0;
      while (k < stops.length - 2 && l > stops[k + 1][0]) k++;
      const a = stops[k], b = stops[k + 1], t = clamp((l - a[0]) / (b[0] - a[0]), 0, 1);
      for (let c = 0; c < 3; c++) lut[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
    }
    return lut;
  }
  const LOOKS = Object.fromEntries(Object.entries(STYLE_DEFS).map(([id, d]) => [id, {...d, id, lut: ramp(d.ramp)}]));
  const lookOf = id => LOOKS[id] || LOOKS.vintage;
  const MARKER_DEFS = {pins: 'סיכות', stamps: 'חותמות', flags: 'דגלונים', hearts: 'לבבות', dots: 'נקודות'};

  /* Re-inks one tile's pixels in a look. */
  function tone(data, look) {
    const L = look.lut, Wt = look.water, Pk = look.park, Rd = look.road, m = look.mod, white = look.white;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const li = Math.round(.299 * r + .587 * g + .114 * b), l = li / 255;
      let R = L[li * 3], G = L[li * 3 + 1], B = L[li * 3 + 2];
      if (b - r > 20 && b >= g - 10) {                       // water
        const k = Math.min(1.15, 1 + (l - .78) * m);
        R = R * .15 + Wt[0] * k * .85; G = G * .15 + Wt[1] * k * .85; B = B * .15 + Wt[2] * k * .85;
      } else if (g - r > 8 && g - b > 20) {                  // parks and forest
        const k = Math.min(1.1, 1 + (l - .88) * m);
        R = R * .2 + Pk[0] * k * .8; G = G * .2 + Pk[1] * k * .8; B = B * .2 + Pk[2] * k * .8;
      } else if (r - b > 34 && r - g > 8) {                  // main roads (orange, pink)
        const k = Math.min(1.12, 1 + (l - .8) * m);
        R = R * .25 + Rd[0] * k * .75; G = G * .25 + Rd[1] * k * .75; B = B * .25 + Rd[2] * k * .75;
      } else if (white && l > .975) { R = white[0]; G = white[1]; B = white[2]; }   // plain streets on a dark map
      data[i] = R; data[i + 1] = G; data[i + 2] = B;
    }
  }

  /* ───────────── Projection (Web Mercator, world units 0..1) ───────────── */
  const wx = lon => (lon + 180) / 360;
  const wy = lat => { const s = Math.sin(clamp(lat, -85.0511, 85.0511) * Math.PI / 180); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const lonOf = x => x * 360 - 180;
  const latOf = y => { const n = Math.PI - 2 * Math.PI * y; return 180 / Math.PI * Math.atan(.5 * (Math.exp(n) - Math.exp(-n))); };

  /* ───────────── Tile store (shared by every map; a tile is kept once for each look it is drawn in) ───────────── */
  const tiles = new Map();          // "look:source:z/x/y" -> {state:'wait'|'load'|'ok'|'err', canvas, at}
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

  function startLoad(key, z, x, y, look) {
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
        tone(pixels.data, lookOf(look));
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
      const [key, z, x, y, look] = queue.pop();             // newest first: what is on screen now
      const entry = tiles.get(key);
      if (entry && entry.state === 'wait') startLoad(key, z, x, y, look);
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
  function tile(z, x, y, request, look) {
    const key = look + ':' + SOURCES[sourceIndex].id + ':' + z + '/' + x + '/' + y;
    let entry = tiles.get(key);
    if (!entry) {
      if (!request) return null;
      entry = {state: 'wait', canvas: null, at: 0};
      tiles.set(key, entry);
      queue.push([key, z, x, y, look]);
    } else if (entry.state === 'err' && request && Date.now() - entry.at > 20000) {
      entry.state = 'wait'; queue.push([key, z, x, y, look]);   // try again after a while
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
  function heartPath(ctx, r) {                                // a heart whose tip is at (0, 0)
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-r * .25, -r * .4, -r * 1.2, -r * .95, -r * 1.08, -r * 1.6);
    ctx.bezierCurveTo(-r * .96, -r * 2.2, -r * .18, -r * 2.32, 0, -r * 1.72);
    ctx.bezierCurveTo(r * .18, -r * 2.32, r * .96, -r * 2.2, r * 1.08, -r * 1.6);
    ctx.bezierCurveTo(r * 1.2, -r * .95, r * .25, -r * .4, 0, 0);
    ctx.closePath();
  }
  const soft = (ctx, blur, y, alpha) => { ctx.shadowColor = `rgba(30,20,20,${alpha})`; ctx.shadowBlur = blur; ctx.shadowOffsetY = y; };
  const plain = ctx => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };
  function number(ctx, n, x, y, size, color) {
    ctx.fillStyle = color; ctx.font = `italic 700 ${size}px Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(n), x, y + .5);
  }

  /* Where a marker's head is (its centre and reach), for the hit areas and the name labels. */
  function markerHead(kind, x, y, sel, art) {
    if (art) { const s = stickerSize(art, sel); return {x, y: y - 4 - s.h / 2, r: Math.max(s.w, s.h) / 2 + 2}; }
    if (kind === 'stamps') return {x, y, r: (sel ? 14 : 12.5) + 2};
    if (kind === 'flags') { const s = sel ? 1.15 : 1; return {x: x + 9 * s, y: y - 25 * s, r: 14 * s}; }
    if (kind === 'hearts') { const r = sel ? 13.5 : 12; return {x, y: y - r * 1.2, r: r + 3}; }
    if (kind === 'dots') { const r = sel ? 7.5 : 6.5; return {x, y, r: r + 6}; }
    const r = sel ? 13 : 11.5;
    return {x, y: y - r * 1.9, r: r + 2};
  }
  function stickerSize(art, sel) {
    const ratio = art.sw / art.sh || 1;
    let h = sel ? 52 : 46, w = h * ratio;
    if (w > 68) { w = 68; h = w / ratio; }
    return {w, h};
  }
  /* One place's marker, drawn in the book's marker style (or as its sticker) with the look's colours. */
  function drawMarker(ctx, kind, look, x, y, n, sel, seed, art) {
    ctx.save();
    ctx.lineJoin = 'round';
    if (art) {
      const {w, h} = stickerSize(art, sel), bx = x - w / 2, by = y - 4 - h;
      ctx.fillStyle = 'rgba(30,20,20,.22)'; ctx.beginPath(); ctx.ellipse(x, y, 6, 2.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = look.accent; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(x, by + h / 2); ctx.rotate(((seed % 9) - 4) * Math.PI / 180);
      soft(ctx, 5, 2, .3);
      ctx.drawImage(art.img, art.sx, art.sy, art.sw, art.sh, -w / 2, -h / 2, w, h);
      plain(ctx);
      if (sel) { ctx.setLineDash([4, 3]); ctx.lineWidth = 2; ctx.strokeStyle = look.accent; roundRect(ctx, -w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 6); ctx.stroke(); ctx.setLineDash([]); }
      ctx.restore();
      ctx.beginPath(); ctx.arc(bx + w - 1, by + 3, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = look.dark ? look.paper : look.edge; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = look.dark ? look.edge : look.paper; ctx.stroke();
      number(ctx, n, bx + w - 1, by + 3, 10.5, look.dark ? look.edge : look.paper);
    } else if (kind === 'stamps') {
      const r = sel ? 14 : 12.5;
      ctx.translate(x, y); ctx.rotate(((seed % 17) - 8) * Math.PI / 180);
      ctx.beginPath();                                          // the perforated edge of a postage stamp, round
      for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2, rr = r + (i % 2 ? -.4 : 1.2); ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.closePath();
      soft(ctx, 3, 1, .25); ctx.fillStyle = look.accent; ctx.fill(); plain(ctx);
      ctx.setLineDash([1.6, 1.8]); ctx.strokeStyle = look.paper; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(0, 0, r - 3.3, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      if (sel) { ctx.strokeStyle = look.dark ? look.paper : look.edge; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(0, 0, r + 3.6, 0, Math.PI * 2); ctx.stroke(); }
      number(ctx, n, 0, 0, sel ? 14 : 12.5, look.paper);
    } else if (kind === 'flags') {
      const s = sel ? 1.15 : 1;
      ctx.translate(x, y); ctx.scale(s, s);
      ctx.fillStyle = 'rgba(30,20,20,.25)'; ctx.beginPath(); ctx.ellipse(0, 0, 5, 1.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = look.dark ? look.paper : look.ink; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -33); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(.6, -33); ctx.quadraticCurveTo(13, -31, 24, -26.5); ctx.quadraticCurveTo(12, -23.5, .6, -19.5); ctx.closePath();
      soft(ctx, 3, 1, .22); ctx.fillStyle = look.accent; ctx.fill(); plain(ctx);
      if (sel) { ctx.strokeStyle = look.dark ? look.paper : look.edge; ctx.lineWidth = 2; ctx.stroke(); }
      number(ctx, n, 9.5, -26.2, 10.5, look.paper);
    } else if (kind === 'hearts') {
      const r = sel ? 13.5 : 12;
      ctx.translate(x, y);
      heartPath(ctx, r);
      soft(ctx, 3, 1, .25); ctx.fillStyle = look.accent; ctx.fill(); plain(ctx);
      ctx.lineWidth = sel ? 2.6 : 1.5; ctx.strokeStyle = sel ? (look.dark ? look.paper : look.edge) : look.paper; ctx.stroke();
      number(ctx, n, 0, -r * 1.2, sel ? 13 : 12, look.paper);
    } else if (kind === 'dots') {
      const r = sel ? 7.5 : 6.5;
      ctx.translate(x, y);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      soft(ctx, 2, 1, .2); ctx.fillStyle = look.paper; ctx.fill(); plain(ctx);
      ctx.lineWidth = sel ? 3 : 2.3; ctx.strokeStyle = sel ? look.accent : (look.dark ? look.paper : look.ink); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * .42, 0, Math.PI * 2); ctx.fillStyle = look.accent; ctx.fill();
      ctx.font = 'italic 700 12px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.2; ctx.strokeStyle = look.dark ? look.edge : look.paper; ctx.strokeText(String(n), r + 5.5, -r - 3.5);
      ctx.fillStyle = look.dark ? look.paper : look.ink; ctx.fillText(String(n), r + 5.5, -r - 3.5);
    } else {
      const r = sel ? 13 : 11.5;
      pinPath(ctx, x, y, r);
      soft(ctx, 2, 1, .18); ctx.fillStyle = look.paper; ctx.fill(); plain(ctx);
      ctx.lineWidth = sel ? 3 : 2; ctx.strokeStyle = sel ? look.accent : look.edge; ctx.stroke();
      number(ctx, n, x, y - r * 1.9, r > 12 ? 14 : 13, look.edge);
    }
    ctx.restore();
  }

  /* The camper that marks "us": a two-tone retro van with a pennant on the roof. Centre at (0, 0). */
  function drawCamper(ctx) {
    const C = CAMPER;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(7, -7); ctx.lineTo(7, -15); ctx.stroke();
    ctx.fillStyle = C.rose; ctx.beginPath(); ctx.moveTo(7, -15); ctx.lineTo(14.5, -12.8); ctx.lineTo(7, -10.4); ctx.closePath(); ctx.fill();
    roundRect(ctx, -15, -8, 30, 15, 5);
    ctx.fillStyle = C.blue; ctx.fill();
    ctx.save(); roundRect(ctx, -15, -8, 30, 15, 5); ctx.clip();
    ctx.fillStyle = C.ivory; ctx.fillRect(-16, -9, 32, 8);
    ctx.fillStyle = C.rose; ctx.fillRect(-16, 1.4, 32, 1.6);
    ctx.restore();
    roundRect(ctx, -15, -8, 30, 15, 5); ctx.stroke();
    ctx.fillStyle = C.blueSoft;
    [[-12, 5.2], [-5.6, 5.2], [1, 5.2]].forEach(([x, w]) => { roundRect(ctx, x, -6.3, w, 4.6, 1); ctx.fill(); ctx.stroke(); });
    roundRect(ctx, 7.6, -6.3, 5.2, 4.6, 1); ctx.fill(); ctx.stroke();
    [-8.5, 8.5].forEach(x => {
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(x, 7.2, 3.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.ivory; ctx.beginPath(); ctx.arc(x, 7.2, 1.3, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  }
  function searchGlyph(ctx) { ctx.lineWidth = 1.7; ctx.beginPath(); ctx.arc(-1, -1, 3.4, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(1.4, 1.4); ctx.lineTo(4.8, 4.8); ctx.stroke(); }

  const niceScale = meters => {
    const steps = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000];
    return steps.reduce((best, s) => (Math.abs(s - meters) < Math.abs(best - meters) ? s : best), steps[0]);
  };
  const clip = (text, n) => text.length > n ? text.slice(0, n - 1) + '…' : text;
  const seedOf = id => { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };

  /* Paints one frame. Pure: all it needs is the view, the data and a canvas context. Returns what it drew.
     data: {places:[{id, n, name, lat, lon, sticker}], style, marker, line, sticker(id) -> art or null,
            results:[{id, name, lat, lon}], selectedId, us:{lat, lon, accuracy}, focus:[[lat, lon]], placing} */
  function paint(ctx, w, h, view, data, opts) {
    opts = opts || {};
    const look = lookOf(data.style), kind = MARKER_DEFS[data.marker] ? data.marker : 'pins';
    const S = TILE * Math.pow(2, view.zoom);
    const px = lon => (wx(lon) - view.cx) * S + w / 2, py = lat => (wy(lat) - view.cy) * S + h / 2;
    const out = {hits: [], drawn: 0, missing: 0, failed: 0};

    ctx.fillStyle = look.land; ctx.fillRect(0, 0, w, h);

    // tiles (the picture that is already there stands in while a sharper one is on its way)
    const tz = clamp(Math.round(view.zoom), MIN_Z, MAX_Z), n = 1 << tz, ts = S / n;
    const x0 = Math.floor((view.cx - w / 2 / S) * n), x1 = Math.floor((view.cx + w / 2 / S) * n);
    const y0 = Math.max(0, Math.floor((view.cy - h / 2 / S) * n)), y1 = Math.min(n - 1, Math.floor((view.cy + h / 2 / S) * n));
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const tw = ((tx % n) + n) % n;
        const dx = (tx / n - view.cx) * S + w / 2, dy = (ty / n - view.cy) * S + h / 2;
        let got = tile(tz, tw, ty, opts.request !== false, look.id);
        if (got === 'err') { out.failed++; got = null; }
        if (got) { ctx.drawImage(got, Math.floor(dx), Math.floor(dy), Math.ceil(ts) + 1, Math.ceil(ts) + 1); out.drawn++; continue; }
        out.missing++;
        for (let up = 1; up <= 4 && tz - up >= MIN_Z; up++) {   // a coarser tile, scaled up
          const parent = tile(tz - up, tw >> up, ty >> up, false, look.id);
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
      ctx.save(); ctx.strokeStyle = look.grid; ctx.lineWidth = 1; ctx.globalAlpha = .7;
      const deg = [1, .5, .25, .1, .05, .02, .01, .005].find(d => d * S / 360 >= 70) || .005;
      const west = lonOf(view.cx - w / 2 / S), east = lonOf(view.cx + w / 2 / S), north = latOf(view.cy - h / 2 / S), south = latOf(view.cy + h / 2 / S);
      ctx.beginPath();
      for (let lon = Math.ceil(west / deg) * deg; lon <= east; lon += deg) { const x = Math.round(px(lon)) + .5; ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let lat = Math.ceil(south / deg) * deg; lat <= north; lat += deg) { const y = Math.round(py(lat)) + .5; ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke(); ctx.restore();
    }

    // the journey: a dotted line from place to place, in the order they were saved
    const list = (data.places || []).filter(placed);
    if (data.line !== false && list.length > 1) {
      ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      list.forEach((p, i) => { const x = px(p.lon), y = py(p.lat); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.strokeStyle = look.dark ? 'rgba(16,24,40,.5)' : 'rgba(251,246,232,.85)'; ctx.lineWidth = 6.5; ctx.stroke();
      ctx.strokeStyle = look.accent; ctx.lineWidth = 3.2; ctx.setLineDash([2, 9]); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
    }

    // where every place lands on screen (first, so the names can be laid out beside the markers)
    const live = !!(data.us && placed(data.us));
    const marks = [];
    list.forEach(p => {
      const x = px(p.lon), y = py(p.lat);
      if (x < -40 || y < -70 || x > w + 40 || y > h + 30) return;
      const sel = data.selectedId === p.id, art = p.sticker && data.sticker ? data.sticker(p.sticker) : null;
      marks.push({p, x, y, sel, art, head: markerHead(kind, x, y, sel, art)});
    });

    // names: the selected one always, the others while they fit
    if (opts.names !== false) {
      ctx.font = '600 12.5px "DT Sans", Arial, sans-serif'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl'; ctx.textAlign = 'left';
      const taken = [];
      marks.slice().sort((a, b) => b.sel - a.sel).forEach(({p, sel, head}) => {
        const text = clip(p.name || '', 16), tw = ctx.measureText(text).width + 14;
        let bx = head.x + head.r + 3;
        if (bx + tw > w - 4) bx = head.x - head.r - 3 - tw;      // no room on the right: put it on the left
        const box = {x: bx, y: head.y - 11, w: tw, h: 22};
        if (box.x < 2 || box.y < 2 || box.y + box.h > h - 2) return;
        if (!sel && taken.some(t => box.x < t.x + t.w && box.x + box.w > t.x && box.y < t.y + t.h && box.y + box.h > t.y)) return;
        taken.push(box);
        roundRect(ctx, box.x, box.y, box.w, box.h, 5);
        ctx.fillStyle = look.labelFill; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = look.labelLine; ctx.stroke();
        ctx.fillStyle = look.labelInk; ctx.textAlign = 'center'; ctx.fillText(text, box.x + tw / 2, box.y + box.h / 2 + .5);
      });
      ctx.direction = 'ltr';
    }

    // search results: small round marks with a magnifier
    (data.results || []).forEach(s => {
      if (!placed(s)) return;
      const x = px(s.lon), y = py(s.lat);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return;
      const sel = data.selectedId === s.id, r = sel ? 12 : 10;
      ctx.save(); ctx.translate(x, y - r);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = look.soft; ctx.fill();
      ctx.lineWidth = sel ? 3 : 2; ctx.strokeStyle = sel ? look.accent : look.paper; ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle = look.dark ? look.paper : look.ink;
      searchGlyph(ctx);
      ctx.restore();
      out.hits.push({id: s.id, kind: 'result', x, y: y - r, r: r + 6, tip: [x, y]});
    });

    // the places
    marks.forEach(({p, x, y, sel, art, head}) => {
      drawMarker(ctx, kind, look, x, y, p.n, sel, seedOf(p.id), art);
      out.hits.push({id: p.id, kind: 'place', x: head.x, y: head.y, r: head.r + 6, tip: [x, y]});
    });

    // "us": the camper where the phone says we are
    if (live) {
      const ux = px(data.us.lon), uy = py(data.us.lat);
      if (!(ux < -40 || uy < -60 || ux > w + 40 || uy > h + 40)) {
        ctx.save(); ctx.translate(ux, uy);
        if (data.us.accuracy) {
          const pxr = data.us.accuracy / (156543.03 * Math.cos(latOf(view.cy) * Math.PI / 180) / Math.pow(2, view.zoom));
          if (pxr > 6) { ctx.beginPath(); ctx.arc(0, 0, Math.min(pxr, 200), 0, Math.PI * 2); ctx.fillStyle = 'rgba(75,97,124,.12)'; ctx.fill(); ctx.strokeStyle = 'rgba(75,97,124,.45)'; ctx.lineWidth = 1; ctx.stroke(); }
        }
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-6, -12); ctx.lineTo(6, -12); ctx.closePath(); ctx.fillStyle = CAMPER.rose; ctx.fill();
        ctx.translate(0, -29);
        ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2);
        soft(ctx, 8, 2, .28); ctx.fillStyle = CAMPER.ivory; ctx.fill(); plain(ctx);
        ctx.lineWidth = 3; ctx.strokeStyle = CAMPER.rose; ctx.stroke();
        ctx.translate(0, 2); ctx.scale(.9, .9); drawCamper(ctx);
        ctx.restore();
        out.hits.push({id: 'us', kind: 'us', x: ux, y: uy - 29, r: 24, tip: [ux, uy]});
      }
    }

    // compass rose and scale bar
    if (opts.furniture !== false) {
      ctx.save(); ctx.translate(w - 28, 30);
      ctx.globalAlpha = .85;
      ctx.fillStyle = look.furn;
      ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(4, -3); ctx.lineTo(0, 0); ctx.lineTo(-4, -3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = look.soft;
      ctx.beginPath(); ctx.moveTo(0, 15); ctx.lineTo(4, 3); ctx.lineTo(0, 0); ctx.lineTo(-4, 3); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-15, 0); ctx.lineTo(-3, -4); ctx.lineTo(0, 0); ctx.lineTo(-3, 4); ctx.closePath(); ctx.moveTo(15, 0); ctx.lineTo(3, -4); ctx.lineTo(0, 0); ctx.lineTo(3, 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = look.furn; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = look.furn; ctx.font = 'italic 700 11px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText('N', 0, -19);
      ctx.restore();
      const mpp = 156543.03 * Math.cos(latOf(view.cy) * Math.PI / 180) / Math.pow(2, view.zoom);
      const meters = niceScale(mpp * 90), len = meters / mpp;
      ctx.save(); ctx.translate(12, h - 16);
      ctx.strokeStyle = look.furn; ctx.lineWidth = 2; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, 0); ctx.lineTo(len, 0); ctx.lineTo(len, -4); ctx.stroke();
      ctx.fillStyle = look.furn; ctx.font = '600 11px "DT Sans", Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = look.dark ? 'rgba(16,24,40,.95)' : 'rgba(251,246,232,.95)'; ctx.shadowBlur = 3;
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
    (data.places || []).forEach(p => { if (placed(p)) list.push([p.lat, p.lon]); });
    (data.focus || []).forEach(p => list.push(p));
    if (!list.length) return {cx: wx(35.0), cy: wy(31.6), zoom: 7, auto: true};
    const lats = list.map(p => p[0]), lons = list.map(p => p[1]);
    const west = Math.min(...lons), east = Math.max(...lons), south = Math.min(...lats), north = Math.max(...lats);
    const dx = Math.max(1e-6, wx(east) - wx(west)), dy = Math.max(1e-6, wy(south) - wy(north));
    const padX = pad + 28, padTop = pad + 48, padBottom = pad;
    const zx = Math.log2(Math.max(40, w - 2 * padX) / (TILE * dx)), zy = Math.log2(Math.max(40, h - padTop - padBottom) / (TILE * dy));
    const zoom = clamp(Math.min(zx, zy), MIN_Z, list.length === 1 || (dx < 1e-4 && dy < 1e-4) ? 13 : 16);
    // marker heads are drawn above their places: lower the content a little inside the frame
    const S = TILE * Math.pow(2, zoom);
    return {cx: (wx(west) + wx(east)) / 2, cy: (wy(south) + wy(north)) / 2 - 22 / S, zoom: Math.floor(zoom * 4) / 4, auto: true};
  }
  /* A framing saved from a map `saved.w` pixels wide, for a map `width` pixels wide: the same place, the same reach. */
  function viewFor(saved, width) {
    if (!saved || ![saved.cx, saved.cy, saved.zoom].every(Number.isFinite)) return null;
    const scale = saved.w > 20 && width > 20 ? Math.log2(width / saved.w) : 0;
    return {cx: saved.cx, cy: clamp(saved.cy, 0, 1), zoom: clamp(saved.zoom + scale, MIN_Z, MAX_Z), auto: false};
  }

  /* ───────────── The map as an element ───────────── */
  const SVG = {
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
    fit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>'
  };

  /* options: {key, label, data() -> data, view (a saved framing), onPin(id, kind), onTap(lat, lon), onCancelPlacing,
     onMove(id, lat, lon, final), onUserMove(view, size) after the family moved the map, onFit, controls:[{label, svg, onClick, pressed}]} */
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
    let w = 0, h = 0, dpr = 1, hits = [], destroyed = false, raf = 0, stillTimer = 0, moveTimer = 0, movePending = false;
    let view = views[key] ? {...views[key]} : null;
    const data = () => options.data() || {};
    const firstView = () => viewFor(options.view, w) || fitView(data(), w, h, 36);

    function addControl(label, svg, onClick, extra) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dt-map-btn' + (extra ? ' ' + extra : ''); b.setAttribute('aria-label', label); b.title = label; b.innerHTML = svg;
      b.addEventListener('click', e => { e.stopPropagation(); onClick(b); });
      controls.append(b); return b;
    }
    addControl('התקרבות', SVG.plus, () => zoomBy(1));
    addControl('התרחקות', SVG.minus, () => zoomBy(-1));
    addControl('התאמה לכל המקומות', SVG.fit, () => { fit(true); clearTimeout(moveTimer); movePending = false; if (options.onFit) options.onFit(); });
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
    /* The family moved the map: tell the page once things settle (or right away if the map goes), so a chosen framing is kept. */
    function flushMove() {
      if (!movePending) return;
      movePending = false; clearTimeout(moveTimer);
      if (view && options.onUserMove) options.onUserMove({cx: view.cx, cy: view.cy, zoom: view.zoom}, {w, h});
    }
    function reportMove() {
      if (!options.onUserMove) return;
      movePending = true;
      clearTimeout(moveTimer);
      moveTimer = setTimeout(flushMove, 450);
    }
    function changed(user) {
      if (user && view) { view.auto = false; reportMove(); }
      views[key] = {...view};
      schedule();
    }

    function schedule() { if (!raf && !destroyed) raf = requestAnimationFrame(draw); }

    function syncPins(list) {
      // one invisible button per marker: Tab reaches it, Enter selects it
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
        const item = p.kind === 'place' ? (d.places || []).find(s => s.id === p.id) : (d.results || []).find(s => s.id === p.id);
        const label = item ? (p.kind === 'place' ? `מקום ${item.n}: ${item.name}` : `תוצאת חיפוש: ${item.name}`) : 'סימון במפה';
        if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      });
    }

    function draw() {
      raf = 0;
      if (destroyed || !slot.isConnected) return;
      if (!measure()) return;
      if (!view) { view = firstView(); views[key] = {...view}; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const d = data();
      const result = paint(ctx, w, h, view, d, {});
      hits = result.hits;
      syncPins(hits);
      const src = SOURCES[sourceIndex];
      if (credit.dataset.source !== src.id) { credit.dataset.source = src.id; credit.href = src.href; credit.textContent = src.credit; }
      const offline = !result.drawn && result.failed > 0;
      if (offline !== !note.hidden) {
        note.hidden = !offline;
        if (offline) note.textContent = 'המפה עצמה לא נטענה כרגע · המקומות נשארים במקומם';
      }
      slot.classList.toggle('dt-map-dark', !!lookOf(d.style).dark);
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
    function glide(next, ms, user) {
      stopAnim();
      const from = {...view}, started = performance.now(), dur = ms || 520;
      const step = now => {
        const t = clamp((now - started) / dur, 0, 1), e = 1 - Math.pow(1 - t, 3);
        view = {cx: from.cx + (next.cx - from.cx) * e, cy: from.cy + (next.cy - from.cy) * e, zoom: from.zoom + (next.zoom - from.zoom) * e, auto: next.auto};
        changed(false);
        if (t < 1) anim = requestAnimationFrame(step); else { anim = 0; if (user) reportMove(); }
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
      glide({cx: mx - (ax - w / 2) / S2, cy: clamp(my - (ay - h / 2) / S2, 0, 1), zoom: target, auto: false}, 0, true);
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
      if (x > 30 && x < w - 30 && y > 60 && y < h - 20) return;
      focus(lat, lon, view.zoom);
    }

    /* ───── pointer: pan, marker drag, pinch, tap, double-tap ───── */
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
          dragPin: hit && hit.kind === 'place' && d.selectedId === hit.id && !d.placing && options.onMove ? hit : null};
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
      get size() { return {w, h}; },
      destroy() {
        flushMove();
        destroyed = true; stopAnim(); cancelAnimationFrame(raf); clearTimeout(stillTimer); clearTimeout(moveTimer);
        resizer.disconnect(); listeners.delete(schedule);
        if (instances.get(key) === instance) instances.delete(key);
      },
      picture(type, quality) { try { return canvas.toDataURL(type || 'image/jpeg', quality || .86); } catch { return ''; } }
    };
    instances.set(key, instance);
    if (measure() && !view) { view = firstView(); views[key] = {...view}; }
    if (slot.isConnected) draw(); else schedule();     // first paint straight away: no blank frame when a page re-renders
    return instance;
  }

  /* A finished canvas of a map at a given size, for the printed book and the previews. Waits (briefly) for the tiles. */
  async function snapshot({data, width, height, dpr = 2, waitMs = 5000, view, names = true, furniture = true}) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    const v = view || fitView(data, width, height, 36);
    const started = Date.now();
    for (;;) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const r = paint(ctx, width, height, v, data, {names, furniture});
      const pending = [...tiles.values()].some(t => t.state === 'wait' || t.state === 'load');
      if ((!pending && !r.missing) || Date.now() - started > waitMs || (!r.drawn && r.failed && !pending)) break;
      await new Promise(resolve => { const fn = () => { listeners.delete(fn); resolve(); }; listeners.add(fn); setTimeout(fn, 250); });
    }
    return canvas;
  }

  /* A quick picture from whatever tiles are already known: used as the stand-in while a page turns in. */
  function renderStill(key, data, width, height, saved) {
    try {
      const dpr = Math.min(2, window.devicePixelRatio || 1), canvas = document.createElement('canvas');
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const v = views[key] && views[key].zoom ? views[key] : viewFor(saved, width) || fitView(data, width, height, 36);
      paint(ctx, width, height, v, data, {});
      return canvas.toDataURL('image/jpeg', .8);
    } catch { return ''; }
  }

  /* One marker on its own, centred in a small canvas (the marker previews). */
  function marker(ctx, {kind, style, x, y, n = 1, sel = false, art = null}) {
    const look = lookOf(style);
    drawMarker(ctx, MARKER_DEFS[kind] ? kind : 'pins', look, x, y, n, sel, 3, art);
  }

  window.DaytrippingMap = Object.freeze({
    create, snapshot, fitView, viewFor, renderStill, marker,
    STYLES: Object.entries(STYLE_DEFS).map(([id, d]) => ({id, name: d.name, land: d.land, accent: d.accent, dark: !!d.dark})),
    MARKERS: Object.entries(MARKER_DEFS).map(([id, name]) => ({id, name})),
    still: key => (stills[key] && stills[key].url) || '',
    source: () => ({id: SOURCES[sourceIndex].id, credit: SOURCES[sourceIndex].credit, url: SOURCES[sourceIndex].url, health: health.map((h, i) => ({id: SOURCES[i].id, ...h}))}),
    sources: SOURCES,
    instance: key => instances.get(key) || null,
    paint, drawCamper
  });
}());
