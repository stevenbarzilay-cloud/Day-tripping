/* Daytripping — where the photos sit on an album page.
   Pure geometry, no page state: give it the photos of one page (their shapes) and a style, get back a place for
   each one. The board is 4:5; a place is the centre (x as a fraction of the width, y of the height), the width
   (a fraction of the board's width), a tilt, the crop of the picture and its frame, like every other album item.
   The book reads right to left, so the first photo of a row sits on the right. */
(function () {
  'use strict';

  const BOARD_H = 1.25;                                   // the board's height, in board widths

  /* The frames the album draws (style.css .dt-pol): fractions of the framed photo's width. */
  const FRAMES = {pol: {side: .04, top: .04, bottom: .13}, thin: {side: .03, top: .03, bottom: .03}};
  /* Height of a framed photo for each unit of its width, when the picture inside is `a` wide for 1 high. */
  function frameHeight(frame, a) {
    const f = FRAMES[frame] || FRAMES.pol;
    return f.top + f.bottom + (1 - 2 * f.side) / a;
  }

  /* How far each style may crop a picture: a portrait stays a portrait, a landscape a landscape. */
  const CROP = {collage: [.75, 4 / 3], grid: [.62, 1.62], hero: [.7, 1.6], small: [.75, 4 / 3]};
  const crop = (aspect, range) => Math.min(range[1], Math.max(range[0], Number(aspect) > 0 ? Number(aspect) : .75));

  const STYLES = ['collage', 'grid', 'hero'];
  const round = v => Math.round(v * 10000) / 10000;

  function hash(text) {
    let h = 2166136261;
    for (const c of String(text)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  /* The same page always gets the same tilts; "another arrangement" moves to the next seed. */
  function random(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  /* Ways to cut n photos, kept in order, into rows. All of them for a normal page; for a crowded one,
     rows of nearly equal length (enough to find a good fit without trying thousands). */
  function rowSplits(n, maxRow) {
    if (n > 10) {
      const out = [];
      for (let rows = 1; rows <= n; rows++) {
        const base = Math.floor(n / rows), extra = n % rows;
        if (base + (extra ? 1 : 0) > Math.max(maxRow, Math.ceil(n / 4))) continue;
        out.push(Array.from({length: rows}, (_, i) => base + (i < extra ? 1 : 0)));
      }
      return out;
    }
    const out = [];
    const walk = (left, acc) => {
      if (!left) { out.push(acc.slice()); return; }
      for (let k = 1; k <= Math.min(maxRow, left); k++) { acc.push(k); walk(left - k, acc); acc.pop(); }
    };
    walk(n, []);
    return out;
  }

  /* Justified rows: each row spans the box and its photos share one height. When the rows together are too tall
     they all shrink; spare height goes between the rows (spread) or above and below them. */
  function justify(shapes, rows, box, gap, spread) {
    let start = 0;
    const lines = rows.map(count => {
      const part = shapes.slice(start, start + count), first = start;
      start += count;
      return {part, first, h: (box.w - gap * (count - 1)) / part.reduce((s, a) => s + a, 0)};
    });
    const gaps = gap * (rows.length - 1), natural = lines.reduce((s, l) => s + l.h, 0);
    const k = Math.min(1, (box.h - gaps) / natural);
    const spare = box.h - gaps - natural * k;
    const pad = spread ? spare / (rows.length + 1) : 0;
    const boxes = [];
    let y = box.y + (spread ? pad : spare / 2), area = 0, lo = Infinity, hi = 0;
    for (const l of lines) {
      const h = l.h * k, width = l.part.reduce((s, a) => s + a * h, 0) + gap * (l.part.length - 1);
      let x = box.x + box.w - (box.w - width) / 2;
      l.part.forEach((a, i) => {
        const w = a * h;
        boxes[l.first + i] = {cx: x - w / 2, cy: y + h / 2, w, h};
        x -= w + gap; area += w * h;
      });
      lo = Math.min(lo, h); hi = Math.max(hi, h);
      y += h + gap + pad;
    }
    return {boxes, area, rows, score: area / (box.w * box.h) - .12 * (hi / lo - 1)};
  }

  /* Equal rows: every photo equally wide (a landscape simply comes out shorter), a short row centred under the
     others. The calm look of a collage: three photos are two and one, not one big and two small. */
  function uniform(shapes, rows, box, gap) {
    const tall = shapes.map(s => 1 / s);
    let start = 0;
    const lines = rows.map(count => {
      const first = start;
      start += count;
      return {count, first, tallest: Math.max(...tall.slice(first, first + count))};
    });
    const byWidth = Math.min(...lines.map(l => (box.w - gap * (l.count - 1)) / l.count));
    const byHeight = (box.h - gap * (rows.length - 1)) / lines.reduce((s, l) => s + l.tallest, 0);
    const W = Math.min(byWidth, byHeight);
    const used = lines.reduce((s, l) => s + l.tallest * W, 0) + gap * (rows.length - 1);
    const pad = (box.h - used) / (rows.length + 1);
    const boxes = [];
    let y = box.y + pad, area = 0;
    for (const l of lines) {
      const rowH = l.tallest * W;
      const gx = l.count > 1 ? Math.min(gap * 2.4, Math.max(gap, (box.w - l.count * W) / (l.count + 1))) : 0;
      const rowW = l.count * W + gx * (l.count - 1);
      let x = box.x + box.w - (box.w - rowW) / 2;
      for (let i = 0; i < l.count; i++) {
        const h = tall[l.first + i] * W;
        boxes[l.first + i] = {cx: x - W / 2, cy: y + rowH / 2, w: W, h};
        x -= W + gx; area += W * h;
      }
      y += rowH + gap + pad;
    }
    return {boxes, area, rows, score: area / (box.w * box.h) + .04};
  }

  /* The good arrangements, best first: the first is the default, the next ones are "another arrangement". */
  function choices(cands) {
    cands.sort((p, q) => q.score - p.score);
    const best = cands[0].score;
    return cands.filter(c => c.score >= best - .1).slice(0, 4);
  }
  const pick = (cands, variant) => { const good = choices(cands); return good[variant % good.length]; };

  /* A place on the board for a frame of w × h centred at (cx, cy), turned by r degrees, kept inside the edges. */
  function place(id, cx, cy, w, h, r, a, frame, tape) {
    const t = Math.abs(r) * Math.PI / 180;
    const hw = (w * Math.cos(t) + h * Math.sin(t)) / 2, hh = (w * Math.sin(t) + h * Math.cos(t)) / 2, edge = .012;
    cx = hw * 2 > 1 - 2 * edge ? .5 : Math.min(1 - edge - hw, Math.max(edge + hw, cx));
    cy = hh * 2 > BOARD_H - 2 * edge ? BOARD_H / 2 : Math.min(BOARD_H - edge - hh, Math.max(edge + hh, cy));
    return {id, x: round(cx), y: round(cy / BOARD_H), w: round(w), r: Math.round(r * 10) / 10, a: round(a), frame, tape};
  }
  const boxFor = margin => ({x: margin, y: margin, w: 1 - 2 * margin, h: BOARD_H - 2 * margin});

  /* Collage: polaroids, each a little turned, some held by a strip of tape, nudged off the grid. */
  function collage(photos, box, variant, seed) {
    const gap = .05;
    const a = photos.map(p => crop(p.aspect, CROP.collage)), shapes = a.map(x => 1 / frameHeight('pol', x));
    const splits = rowSplits(photos.length, 4);
    const choice = pick([...splits.map(r => uniform(shapes, r, box, gap)), ...splits.map(r => justify(shapes, r, box, gap, true))], variant);
    const rand = random(seed ^ hash('collage' + variant));
    return {score: choice.score, places: choice.boxes.map((b, i) => {
      const side = (i + variant) % 2 ? 1 : -1, w = b.w * (1.03 + rand() * .05);
      return place(photos[i].id, b.cx + (rand() - .5) * .03, b.cy + (rand() - .5) * .03, w, w * frameHeight('pol', a[i]),
        side * (1.2 + rand() * 4.3), a[i], 'pol', rand() < .42 ? 1 + Math.floor(rand() * 3) : 0);
    })};
  }

  /* Mosaic: justified rows in thin white borders, nothing turned, each picture close to its own shape. */
  function grid(photos, box, variant) {
    const gap = .026;
    const a = photos.map(p => crop(p.aspect, CROP.grid)), shapes = a.map(x => 1 / frameHeight('thin', x));
    const choice = pick(rowSplits(photos.length, 4).map(r => justify(shapes, r, box, gap, false)), variant);
    return {score: choice.score, places: choice.boxes.map((b, i) => place(photos[i].id, b.cx, b.cy, b.w, b.h, 0, a[i], 'thin', 0))};
  }

  /* Leading photo: the first photo of the page large (a polaroid with tape), the others smaller beside or under it. */
  function hero(photos, box, variant, seed) {
    const gap = .04, area = box.w * box.h;
    const a0 = crop(photos[0].aspect, CROP.hero), heroShape = 1 / frameHeight('pol', a0);
    const rest = photos.slice(1), ar = rest.map(p => crop(p.aspect, CROP.small)), restShapes = ar.map(x => 1 / frameHeight('thin', x));
    const fit = (b, shape) => { const w = Math.min(b.w, b.h * shape); return {cx: b.x + b.w / 2, cy: b.y + b.h / 2, w, h: w / shape}; };
    const cands = [];
    if (!rest.length) { const h = fit({x: box.x + .02, y: box.y + .02, w: box.w - .04, h: box.h - .04}, heroShape); cands.push({boxes: [h], score: h.w * h.h / area}); }
    else {
      const join = (h, region) => {
        const r = choices(rowSplits(rest.length, 4).map(s => justify(restShapes, s, region, gap * .7, false)))[0];
        const big = h.w * h.h, biggest = Math.max(...r.boxes.map(b => b.w * b.h));
        return {boxes: [h, ...r.boxes], score: (big * 1.35 + r.area) / area - (biggest > big * .55 ? .25 : 0)};
      };
      for (const f of [.5, .56, .62, .68]) {     // the leading photo across the top, the others in rows under it
        cands.push(join(fit({x: box.x, y: box.y, w: box.w, h: box.h * f - gap / 2}, heroShape),
          {x: box.x, y: box.y + box.h * f + gap / 2, w: box.w, h: box.h * (1 - f) - gap / 2}));
      }
      for (const f of [.54, .6, .66]) {          // the leading photo on the right, the others in a column on the left
        cands.push(join(fit({x: box.x + box.w * (1 - f) + gap / 2, y: box.y, w: box.w * f - gap / 2, h: box.h}, heroShape),
          {x: box.x, y: box.y, w: box.w * (1 - f) - gap / 2, h: box.h}));
      }
    }
    const choice = pick(cands, variant), rand = random(seed ^ hash('hero' + variant));
    return {score: choice.score, places: choice.boxes.map((b, i) => i === 0
      ? place(photos[0].id, b.cx, b.cy, b.w, b.h, (variant % 2 ? 1 : -1) * (1 + rand() * 1.5), a0, 'pol', 1 + Math.floor(rand() * 3))
      : place(photos[i].id, b.cx, b.cy, b.w, b.h, 0, ar[i - 1], 'thin', 0))};
  }

  /* The board area a placed photo covers (its frame, untilted), in board widths. */
  function cover(p) {
    const h = p.w * frameHeight(p.frame, p.a), cy = p.y * BOARD_H;
    return {x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: cy - h / 2, y1: cy + h / 2};
  }
  const overlap = (r, q) => Math.max(0, Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0)) * Math.max(0, Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0));
  const MARGINS = {collage: .075, grid: .05, hero: .065};
  const STYLE_FNS = {collage, grid, hero};

  /**
   * Places for the photos of one page.
   * photos: [{id, aspect}] in page order (aspect = width / height of the picture); style: collage | grid | hero.
   * variant picks among the good arrangements (0 is the best); seed keeps a page's tilts its own; avoid lists the
   * rectangles ({x0, x1, y0, y1} in board widths) of words on the page that the photos should leave readable.
   */
  function layout(photos, style, {variant = 0, seed = 0, avoid = []} = {}) {
    if (!photos.length) return [];
    const v = Math.max(0, Math.floor(Number(variant) || 0)), fn = STYLE_FNS[style] || collage, full = boxFor(MARGINS[style] || .075);
    const run = box => fn(photos, box, v, seed);
    const keep = (avoid || []).filter(r => r && [r.x0, r.x1, r.y0, r.y1].every(Number.isFinite) && r.x1 > r.x0 && r.y1 > r.y0);
    if (!keep.length) return run(full).places;
    /* Text, notes and lists on the page stay put; the photos look for the room around them: the whole page if they can
       share it, or the part above, below or beside them. Coverage counts; covering the words costs. */
    // bands across the page that start and end at the page's edges or just past a card: above, below, between, beside
    const gap = .03, right = full.x + full.w, bottom = full.y + full.h, regions = [];
    const edges = (lo, hi, cuts) => [...new Set([lo, hi, ...cuts].map(v => Math.round(Math.min(hi, Math.max(lo, v)) * 1e4) / 1e4))].sort((p, q) => p - q);
    const ys = edges(full.y, bottom, keep.flatMap(r => [r.y0 - gap, r.y1 + gap])), xs = edges(full.x, right, keep.flatMap(r => [r.x0 - gap, r.x1 + gap]));
    for (const a of ys) for (const b of ys) if (b - a >= full.h * .4) regions.push({x: full.x, y: a, w: full.w, h: b - a});
    for (const a of xs) for (const b of xs) if (b - a >= full.w * .42 && b - a < full.w - 1e-6) regions.push({x: a, y: full.y, w: b - a, h: full.h});
    let best = null;
    for (const box of regions) {
      const r = run(box), covered = r.places.reduce((sum, p) => { const c = cover(p); return sum + keep.reduce((t, q) => t + overlap(c, q), 0); }, 0);
      const photoArea = r.places.reduce((sum, p) => { const c = cover(p); return sum + (c.x1 - c.x0) * (c.y1 - c.y0); }, 0);
      const score = r.score * (box.w * box.h) / (full.w * full.h) - 5 * covered / Math.max(photoArea, 1e-6);
      if (!best || score > best.score) best = {score, places: r.places};
    }
    return best.places;
  }
  /* How many genuinely different arrangements a page has (for the "another arrangement" button). */
  function variants(photos, style) {
    if (!photos.length) return 1;
    if (style === 'grid') {
      const box = boxFor(.05), shapes = photos.map(p => 1 / frameHeight('thin', crop(p.aspect, CROP.grid)));
      return choices(rowSplits(photos.length, 4).map(r => justify(shapes, r, box, .026, false))).length;
    }
    return 4;                                    // collages and leading photos also change their tilts
  }

  window.DaytrippingLayout = Object.freeze({layout, variants, frameHeight, styles: STYLES, boardHeight: BOARD_H});
}());
