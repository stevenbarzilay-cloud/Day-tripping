/* Daytripping — the printed book. No dependencies.

   Turns a book's content (its cover, chapters and their album pages, moments, places and the food we ate) into a
   designed book and a real PDF file. Every page is drawn on a canvas, so the look is the same on every device and does
   not depend on a print dialog. The PDF holds one picture per page (text is not selectable): that is the price of
   keeping the exact design and Hebrew lettering anywhere.

     DaytrippingBooklet.export(content, {onProgress, signal}) -> Promise<Blob>   (application/pdf)
     DaytrippingBooklet.preview(content, {onProgress, signal, width}) -> Promise<{pages: [Blob], ...}>   (image/jpeg)

   content.print chooses the size (A5 or A4, the same design), how it prints (page by page, with bleed and crop marks
   for a print shop if asked, or a booklet for a home printer) and the paper (warm, or white to save ink).
   Everything is laid out in millimetres on an A5 page (148 × 210). */
(function () {
  'use strict';

  /* The sheet: A5 in mm, drawn at 200 dpi. The covers are also drawn for the screen, on sheets of its shape (withSheet). */
  const M = 14, DPI = 200;
  let W = 148, H = 210, CW = W - 2 * M;
  let PX_W = Math.round(W / 25.4 * DPI), PX_H = Math.round(H / 25.4 * DPI);
  let U = PX_W / W;
  let WHITE = false;   // white paper for a book printed at home (no tint, no grain)
  const C = {
    paper: '#f5efe2', paperDeep: '#ece3d0', ink: '#33363f', inkSoft: '#585b66', muted: '#6b665c', line: '#c6baa1', lineSoft: '#ddd3be',
    blue: '#4b617c', blueDeep: '#3a4d66', blueSoft: '#8fa5b9', bluePale: '#e1e7ec', rose: '#9a5a5a', roseDeep: '#86484a', roseSoft: '#efe0da',
    sand: '#dcc9a0', sandSoft: '#ece2c8', ivory: '#fbf6e8', cookbook: '#f2e6ce'
  };
  const FONT = {
    sans: '"DT Sans", "Noto Sans Hebrew", Arial, sans-serif',
    serif: '"DT Serif", "Noto Serif Hebrew", Georgia, serif',
    latin: 'Georgia, "Times New Roman", serif',
    caps: 'Arial, Helvetica, sans-serif'
  };
  const hasHebrew = s => /[֐-׿]/.test(s);

  /* ───────────── Loading ───────────── */
  const loadImage = url => new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  });
  const safeImage = async url => { try { return await loadImage(url); } catch { return null; } };
  /* A phone photo can be 12 megapixels; a polaroid in the booklet is ~400 px wide. Shrinking each one as it
     is loaded keeps the whole booklet from holding hundreds of megabytes of decoded pixels at once. */
  async function smallPhoto(url, maxSide = 1100) {
    const img = await safeImage(url);
    if (!img) return null;
    const s = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    if (s >= 1) return img;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  /* ───────────── Drawing helpers (all in mm) ───────────── */
  function font(ctx, size, {weight = 400, style = 'normal', family = 'sans'} = {}) {
    ctx.font = `${style} ${weight} ${size}px ${FONT[family]}`;
  }
  function wrap(ctx, text, maxWidth) {
    const words = String(text).split(/\s+/).filter(Boolean), lines = [];
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (line && ctx.measureText(t).width > maxWidth) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines;
  }
  /* Text anchored at its reading start: right edge for Hebrew, left edge for Latin. */
  function text(ctx, str, x, y, {size = 4, weight = 400, style = 'normal', family = 'sans', color = C.ink, align, tracking = 0, alpha = 1} = {}) {
    const rtl = hasHebrew(str);
    font(ctx, size, {weight, style, family});
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = align || (rtl ? 'right' : 'left');
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    if ('letterSpacing' in ctx) ctx.letterSpacing = tracking ? tracking + 'px' : '0px';
    ctx.fillText(str, x, y);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.globalAlpha = 1;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function coverFit(ctx, img, x, y, w, h, focusX = .5, focusY = .5) {
    const s = Math.max(w / img.width, h / img.height), sw = w / s, sh = h / s;
    const sx = (img.width - sw) * focusX, sy = (img.height - sh) * focusY;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }
  function tape(ctx, x, y, w, h, angle, color) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle * Math.PI / 180);
    ctx.globalAlpha = .72; ctx.fillStyle = color; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.globalAlpha = .28; ctx.strokeStyle = '#fff'; ctx.lineWidth = .35;
    for (let i = -w / 2 + 1.5; i < w / 2; i += 2.6) { ctx.beginPath(); ctx.moveTo(i, -h / 2); ctx.lineTo(i + 1.4, h / 2); ctx.stroke(); }
    ctx.globalAlpha = .35; ctx.strokeStyle = '#8a7b60'; ctx.lineWidth = .25; ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
  function shadowed(ctx, fn, blur = 2.2, dy = .9, alpha = .22) {
    ctx.save();
    ctx.shadowColor = `rgba(50,38,38,${alpha})`; ctx.shadowBlur = blur * U; ctx.shadowOffsetY = dy * U;
    fn(); ctx.restore();
  }
  /* The camper from the map (shared drawing), at (x, y) with the given width in mm. */
  function camper(ctx, x, y, width) {
    ctx.save(); ctx.translate(x, y); const s = width / 34; ctx.scale(s, s);
    if (window.DaytrippingMap && window.DaytrippingMap.drawCamper) window.DaytrippingMap.drawCamper(ctx);
    ctx.restore();
  }

  /* ───────────── The scratch canvas used to measure text during layout ───────────── */
  const scratch = document.createElement('canvas').getContext('2d');

  /* ───────────── Layout: pages are lists of draw functions ───────────── */
  function Layout(assets) {
    const pages = [];
    let cur = null;
    const api = {
      pages,
      get page() { return cur; },
      /* A new page. `head` draws the title block and returns where content starts. */
      start(section, head, opts) {
        cur = {section, bg: (opts && opts.bg) || 'paper', draws: [], y: M, number: pages.length + 1, head, opts: opts || {}, continued: false};
        pages.push(cur);
        if (head) cur.y = head(cur, false);
        return cur;
      },
      /* Make room for `h` mm; when the page is full, carry on a fresh one with the same header. */
      room(h) {
        if (cur.y + h <= H - 24) return cur;
        const head = cur.head, section = cur.section, opts = cur.opts;
        cur = {section, bg: cur.bg, draws: [], y: M, number: pages.length + 1, head, opts, continued: true};
        pages.push(cur);
        if (head) cur.y = head(cur, true);
        return cur;
      },
      draw(fn) { cur.draws.push(fn); },
      assets
    };
    return api;
  }

  /* Common page furniture: header, footer with the little road. */
  function headBlock(eyebrow, titleLines, {color = C.ink} = {}) {
    return (page, continued) => {
      let y = 17;
      const ey = y;
      page.draws.push(ctx => {
        text(ctx, eyebrow, W - M, ey, {size: 2.7, family: 'caps', color: C.roseDeep, tracking: 1.1, align: 'right'});
      });
      y += 11;
      const size = continued ? 8 : 11;
      titleLines.forEach((line, i) => {
        const yy = y + i * size * 1.22;
        page.draws.push(ctx => text(ctx, line, W - M, yy, {size, weight: 700, family: 'serif', color}));
      });
      y += (titleLines.length - 1) * size * 1.22;
      if (continued) { const yy = y + 5.5; page.draws.push(ctx => text(ctx, '· המשך', W - M, yy, {size: 3.4, color: C.muted})); y += 5.5; }
      return y + 8;
    };
  }
  function footer(ctx, page, total, label) {
    const y = H - 12;
    // the dashed road, with the camper a little further along on every page
    ctx.save();
    ctx.strokeStyle = C.line; ctx.lineWidth = .45; ctx.setLineDash([1.2, 1.4]);
    ctx.beginPath(); ctx.moveTo(M + 22, y - 3.4); ctx.lineTo(W - M - 18, y - 3.4); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
    const t = total > 1 ? (page.number - 1) / (total - 1) : 0;
    const cx = (W - M - 18) - t * (W - 2 * M - 40);
    camper(ctx, cx, y - 5, 8.5);
    text(ctx, String(page.number).padStart(2, '0'), W - M, y + 1.4, {size: 4.6, style: 'italic', family: 'latin', color: C.roseDeep, align: 'right'});
    text(ctx, 'DAYTRIPPING · ' + label, M, y + 1.2, {size: 2.4, family: 'caps', color: C.muted, tracking: .9, align: 'left'});
  }

  /* Paper: warm ivory with a faint grain and a hand-drawn-ish border. */
  function paper(ctx, grain, color = C.paper) {
    ctx.fillStyle = color; ctx.fillRect(0, 0, W, H);
    if (grain) {
      ctx.globalAlpha = .45;
      const t = 12;
      for (let y = 0; y < H; y += t) for (let x = 0; x < W; x += t) ctx.drawImage(grain, x, y, t, t);
      ctx.globalAlpha = 1;
    }
  }
  function frame(ctx) {
    ctx.save();
    ctx.strokeStyle = C.line; ctx.lineWidth = .35; ctx.setLineDash([2.2, 1.4]);
    roundRect(ctx, 6.5, 6.5, W - 13, H - 13, 3); ctx.stroke();
    ctx.restore();
  }

  function sticker(ctx, sprite, index, x, y, size, angle = 0) {
    if (!sprite) return;
    const cell = sprite.width / 3, sx = (index % 3) * cell, sy = Math.floor(index / 3) * (sprite.height / 2);
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle * Math.PI / 180);
    shadowed(ctx, () => ctx.drawImage(sprite, sx, sy, cell, sprite.height / 2, -size / 2, -size / 2, size, size), 1.2, .5, .16);
    ctx.restore();
  }

  /* ───────────── Sections ───────────── */
  function polaroid(ctx, img, x, y, w, h, angle, caption) {
    ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(angle * Math.PI / 180);
    shadowed(ctx, () => { ctx.fillStyle = '#fffdf6'; ctx.fillRect(-w / 2, -h / 2, w, h); }, 2.4, 1, .26);
    ctx.fillStyle = '#fffdf6'; ctx.fillRect(-w / 2, -h / 2, w, h);
    const m = 3, ph = h - m - 11;
    ctx.save(); ctx.beginPath(); ctx.rect(-w / 2 + m, -h / 2 + m, w - 2 * m, ph); ctx.clip();
    if (img) coverFit(ctx, img, -w / 2 + m, -h / 2 + m, w - 2 * m, ph); else { ctx.fillStyle = C.sandSoft; ctx.fillRect(-w / 2 + m, -h / 2 + m, w - 2 * m, ph); }
    ctx.restore();
    ctx.strokeStyle = '#0000001a'; ctx.lineWidth = .25; ctx.strokeRect(-w / 2 + m, -h / 2 + m, w - 2 * m, ph);
    if (caption) text(ctx, caption, 0, h / 2 - 3.6, {size: 3, style: 'italic', family: 'latin', color: C.inkSoft, align: 'center'});
    ctx.restore();
    tape(ctx, x + w / 2 + (angle > 0 ? -5 : 5), y + 1.2, 16, 5.2, angle > 0 ? -8 : 8, angle > 0 ? C.sand : C.blueSoft);
  }

  /* Wraps a title into at most `max` lines at the largest size (down to `min`) where it fits. */
  function fitLines(str, size, min, width, max, opts) {
    for (let s = size; ; s -= .5) {
      font(scratch, s, opts); scratch.direction = hasHebrew(str) ? 'rtl' : 'ltr';
      const lines = String(str).split('\n').flatMap(par => par.trim() ? wrap(scratch, par, width) : []);
      if (lines.length <= max || s <= min) return {size: s, lines: lines.slice(0, max)};
    }
  }
  const pad2 = n => String(n).padStart(2, '0');

  function buildCover(L) {
    L.start('COVER', null, {bg: 'cover'});
    L.draw(ctx => drawCover(ctx, 'front', L.assets.cover, L.assets.front, H));
  }

  /* Contents: the parts of the book with the page each one starts on (known once the whole book is laid out). */
  function buildContents(L, content, starts) {
    const bk = content.book, n = content.counts;
    L.start('CONTENTS', headBlock(bk.eyebrow || 'OUR TRAVEL JOURNAL', ['מה יש', 'בספר הזה.']));
    const p = L.page, lede = bk.sub ? bk.sub.replace(/\n/g, ' ') : bk.credit;
    let y = p.y;
    if (lede) {
      const ly = y, lines = (font(scratch, 4), scratch.direction = 'rtl', wrap(scratch, lede, CW));
      p.draws.push(ctx => lines.forEach((l, i) => text(ctx, l, W - M, ly + i * 6.4, {size: 4, color: C.inkSoft})));
      y += 6.4 * lines.length + 5;
    }
    const facts = [[n.chapters, n.chapters === 1 ? 'פרק אחד' : 'פרקים'], [n.photos, 'תמונות'], [n.places, 'מקומות']];
    const bx = (CW - 8) / 3;
    facts.forEach(([v, label], i) => {
      const x = W - M - bx * (i + 1) - 4 * i, yy = y;
      p.draws.push(ctx => {
        roundRect(ctx, x, yy, bx, 22, 1.8); ctx.fillStyle = i === 1 ? C.roseSoft : C.sandSoft; ctx.fill();
        text(ctx, String(v), x + bx / 2, yy + 11.5, {size: 10, style: 'italic', family: 'latin', color: C.roseDeep, align: 'center'});
        text(ctx, label, x + bx / 2, yy + 18.4, {size: 3.2, color: C.inkSoft, align: 'center'});
      });
    });
    p.y = y + 32;
    const rows = [
      ...(content.places.length ? [{key: 'places', name: 'המקומות שלנו', hint: 'מפה של כל הדרך'}] : []),
      ...content.chapters.map((c, i) => ({key: 'ch' + i, name: c.title, hint: [c.sub, c.date].filter(Boolean).join(' · ')})),
      ...(content.dishes.length ? [{key: 'food', name: 'מה אכלנו', hint: content.dishes.length === 1 ? 'מנה אחת והמתכון שלה' : content.dishes.length + ' מנות והמתכונים שלהן'}] : [])
    ];
    rows.forEach(r => {
      L.room(11.5);
      const yy = L.page.y;
      L.draw(ctx => {
        let name = r.name;
        font(ctx, 5.2, {weight: 700, family: 'serif'}); ctx.direction = hasHebrew(name) ? 'rtl' : 'ltr';
        while (name.length > 3 && ctx.measureText(name).width > CW - 30) name = name.slice(0, -2) + '…';
        text(ctx, name, W - M, yy, {size: 5.2, weight: 700, family: 'serif', color: C.blueDeep});
        if (r.hint) text(ctx, r.hint.length > 70 ? r.hint.slice(0, 68) + '…' : r.hint, W - M, yy + 4.6, {size: 3, color: C.muted});
        font(ctx, 5.2, {weight: 700, family: 'serif'}); ctx.direction = hasHebrew(name) ? 'rtl' : 'ltr';
        const end = Math.max(M + 16, W - M - ctx.measureText(name).width - 4);
        ctx.save(); ctx.strokeStyle = C.line; ctx.setLineDash([.9, 1.5]); ctx.lineWidth = .4;
        ctx.beginPath(); ctx.moveTo(end, yy - .6); ctx.lineTo(M + 12, yy - .6); ctx.stroke(); ctx.restore();
        text(ctx, pad2(starts[r.key] || ''), M, yy, {size: 5, style: 'italic', family: 'latin', color: C.roseDeep, align: 'left'});
      });
      L.page.y += 11.5;
    });
    if (L.page.y < H - 64) L.page.draws.push(ctx => sticker(ctx, L.assets.stickers, 5, M + 12, H - 38, 24, -9));
  }

  /* Our places: the map as a taped print, then every place, chapter by chapter, with the number it has on the map. */
  function buildPlaces(L, content, mapCanvas) {
    L.start('OUR PLACES', headBlock('WHERE WE WERE', ['המקומות', 'שלנו.']));
    const p = L.page, y0 = p.y;
    const rows = content.places.map(s => ({s, noteLines:(() => { font(scratch, 3.4); scratch.direction = hasHebrew(s.note) ? 'rtl' : 'ltr'; return s.note ? wrap(scratch, s.note, CW - 16) : []; })()}));
    // a short list fits under the map on the same page: the map gives up a little height for it
    const listH = rows.reduce((sum, r, i) => sum + (i && r.s.chapter === rows[i - 1].s.chapter ? 0 : 8) + 8 + r.noteLines.length * 4.6 + 1.2, 0);
    const natural = mapCanvas ? Math.min(84, CW * mapCanvas.height / mapCanvas.width) : 0, room = H - 24 - y0 - 9 - listH;
    const mh = mapCanvas ? (room >= 58 && room < natural ? room : natural) : 0;
    if (mapCanvas) {
      p.draws.push(ctx => {
        shadowed(ctx, () => { ctx.fillStyle = '#fffdf6'; roundRect(ctx, M - 1.5, y0 - 1.5, CW + 3, mh + 3, 1.2); ctx.fill(); }, 2.2, .9, .22);
        ctx.save(); roundRect(ctx, M, y0, CW, mh, .8); ctx.clip();
        ctx.drawImage(mapCanvas, M, y0, CW, mh);
        ctx.restore();
        ctx.strokeStyle = '#0000001f'; ctx.lineWidth = .25; roundRect(ctx, M, y0, CW, mh, .8); ctx.stroke();
        tape(ctx, M + 16, y0 - .5, 20, 6, -5, C.sand); tape(ctx, W - M - 16, y0 + mh + .5, 20, 6, -5, C.blueSoft);
        text(ctx, '© OpenStreetMap', W - M - 1.8, y0 + mh - 1.4, {size: 2, family: 'caps', color: '#4a4437', alpha: .85, align: 'right'});
      });
      p.y = y0 + mh + 9;
    }
    let chapter = null;
    rows.forEach(({s, noteLines}) => {
      if (s.chapter !== chapter) {
        chapter = s.chapter;
        L.room(19);
        const yy = L.page.y + 3, name = chapter;
        L.draw(ctx => text(ctx, name, W - M, yy, {size: 4.6, weight: 700, family: 'serif', color: C.blueDeep}));
        L.page.y += 8;
      }
      const h = 8 + noteLines.length * 4.6;
      L.room(h);
      const pg = L.page, yy = pg.y;
      pg.draws.push(ctx => {
        text(ctx, pad2(s.n), W - M, yy + 5, {size: 7, style: 'italic', family: 'latin', color: s.placed ? C.roseDeep : '#a8a39a', align: 'right'});
        text(ctx, s.name, W - M - 13, yy + 3.6, {size: 4.5, weight: 700, color: C.ink});
        noteLines.forEach((l, k) => text(ctx, l, W - M - 13, yy + 8.2 + k * 4.6, {size: 3.4, color: C.muted}));
        ctx.save(); ctx.strokeStyle = C.lineSoft; ctx.lineWidth = .3; ctx.beginPath(); ctx.moveTo(M, yy + h - .8); ctx.lineTo(W - M, yy + h - .8); ctx.stroke(); ctx.restore();
      });
      pg.y += h + 1.2;
    });
  }

  /* A line of text cut to a width, with an ellipsis. */
  function clipTo(str, width, size, opts) {
    font(scratch, size, opts); scratch.direction = hasHebrew(str) ? 'rtl' : 'ltr';
    if (scratch.measureText(str).width <= width) return str;
    let t = String(str);
    while (t.length > 1 && scratch.measureText(t + '…').width > width) t = t.slice(0, -1);
    return t.trim() + '…';
  }
  /* The page that opens a chapter: its number and title, the map of its places as the family framed it, and the places,
     numbered as on the map. */
  function buildOpener(L, ch, mapCanvas) {
    const o = ch.opener, title = fitLines(ch.title, 14, 8, CW - 22, 2, {weight: 700, family: 'serif'});
    const meta = [ch.sub && ch.sub !== ch.title ? ch.sub : '', ch.date].filter(Boolean).join(' · ');
    const list = o.places.slice(0, 14), cols = list.length > 5 ? 2 : 1, rows = Math.ceil(list.length / cols);
    const top = 18, lead = title.size * 1.14, titleY = top + 13;
    const mapY = titleY + (title.lines.length - 1) * lead + (meta ? 12 : 7);
    const mapH = Math.max(70, H - 27 - rows * 6.4 - 9 - mapY);
    L.start('CHAPTER ' + pad2(ch.n), null);
    L.draw(ctx => {
      text(ctx, 'CHAPTER ' + pad2(ch.n) + ' · WHERE WE WERE', W - M, top, {size: 2.7, family: 'caps', color: C.roseDeep, tracking: 1.1, align: 'right'});
      text(ctx, pad2(ch.n), M, titleY + 1, {size: 17, style: 'italic', family: 'latin', color: '#e2cdc4', align: 'left'});
      title.lines.forEach((l, i) => text(ctx, l, W - M, titleY + i * lead, {size: title.size, weight: 700, family: 'serif', color: C.ink, align: 'right'}));
      if (meta) text(ctx, clipTo(meta, CW - 22, 3.7), W - M, titleY + (title.lines.length - 1) * lead + 7, {size: 3.7, color: C.muted, align: 'right'});
      shadowed(ctx, () => { ctx.fillStyle = '#fffdf6'; roundRect(ctx, M - 2.2, mapY - 2.2, CW + 4.4, mapH + 4.4, 1.2); ctx.fill(); }, 2.6, 1.1, .24);
      ctx.save(); roundRect(ctx, M, mapY, CW, mapH, .8); ctx.clip();
      if (mapCanvas) coverFit(ctx, mapCanvas, M, mapY, CW, mapH); else { ctx.fillStyle = C.sandSoft; ctx.fillRect(M, mapY, CW, mapH); }
      ctx.restore();
      ctx.strokeStyle = '#0000001f'; ctx.lineWidth = .25; roundRect(ctx, M, mapY, CW, mapH, .8); ctx.stroke();
      tape(ctx, M + 15, mapY - .6, 22, 6.5, -6, C.sand); tape(ctx, W - M - 15, mapY + mapH + .6, 22, 6.5, -6, C.blueSoft);
      text(ctx, '© OpenStreetMap', W - M - 1.8, mapY + mapH - 1.6, {size: 2, family: 'caps', color: '#4a4437', alpha: .85, align: 'right'});
      const ly = mapY + mapH + 10.5, colW = CW / cols;
      list.forEach((pl, i) => {
        const c = Math.floor(i / rows), r = i % rows, x = W - M - c * colW, yy = ly + r * 6.4;
        text(ctx, pad2(pl.n), x, yy, {size: 4.4, style: 'italic', family: 'latin', color: pl.placed ? C.roseDeep : '#a8a39a', align: 'right'});
        text(ctx, clipTo(pl.name, colW - 13, 3.8, {weight: 700}), x - 8.5, yy, {size: 3.8, weight: 700, color: C.ink, align: 'right'});
      });
    });
  }

  /* The album pages exactly as the family arranged them (stickers, photos, notes, text, lists): one booklet page each. */
  const BOARD_W = 108, BOARD_H = BOARD_W * 1.25;
  function boardCard(ctx, it, w) {
    const lineX = (str, pad) => hasHebrew(str) ? w / 2 - pad : -w / 2 + pad;
    if (it.kind === 'list') {
      const padX = .07 * w, titleSize = .09 * w, rowSize = .074 * w, boxS = .052 * w, textPad = padX + .09 * w, innerW = w - padX - textPad;
      font(ctx, rowSize);
      const rows = (it.rows.length ? it.rows : [{text: 'אין פריטים', done: false}]).map(r => ({...r, lines: wrap(ctx, r.text, innerW)}));
      const head = .02 * w + .06 * w + titleSize * 1.3 + .035 * w;
      const h = head + rows.reduce((s, r) => s + r.lines.length * rowSize * 1.32 + .026 * w, 0) + .05 * w;
      shadowed(ctx, () => { ctx.fillStyle = '#fffdf6'; ctx.fillRect(-w / 2, -h / 2, w, h); }, 1.4, .5, .2);
      ctx.fillStyle = '#fffdf6'; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = C.blueSoft; ctx.fillRect(-w / 2, -h / 2, w, .02 * w);
      let y = -h / 2 + .02 * w + .06 * w + titleSize;
      text(ctx, it.title, w / 2 - padX, y, {size: titleSize, weight: 700, family: 'serif', color: C.blueDeep});
      ctx.strokeStyle = C.line; ctx.lineWidth = .25; ctx.beginPath(); ctx.moveTo(-w / 2 + padX, y + .03 * w); ctx.lineTo(w / 2 - padX, y + .03 * w); ctx.stroke();
      y += .035 * w + titleSize * .3;
      rows.forEach(r => {
        const top = y + .013 * w, bx = w / 2 - padX - boxS;
        ctx.save(); ctx.strokeStyle = r.done ? C.blue : C.inkSoft; ctx.lineWidth = .3; ctx.fillStyle = r.done ? C.blue : 'rgba(0,0,0,0)';
        roundRect(ctx, bx, top, boxS, boxS, .6); if (r.done) ctx.fill(); ctx.stroke();
        if (r.done) { ctx.strokeStyle = C.ivory; ctx.lineWidth = .5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(bx + boxS * .2, top + boxS * .52); ctx.lineTo(bx + boxS * .42, top + boxS * .78); ctx.lineTo(bx + boxS * .82, top + boxS * .24); ctx.stroke(); }
        ctx.restore();
        r.lines.forEach((l, k) => text(ctx, l, hasHebrew(l) ? w / 2 - textPad : -w / 2 + padX, top + boxS * .85 + k * rowSize * 1.32, {size: rowSize, color: r.done ? C.muted : C.ink}));
        y += r.lines.length * rowSize * 1.32 + .026 * w;
      });
      return;
    }
    const style = it.kind === 'note' ? 'note' : it.style, plain = style === 'plain', tag = style === 'tag', padX = .07 * w, padY = .06 * w, bar = style === 'note' ? .014 * w : 0;
    const size = (plain ? .11 : .085) * w, lh = size * 1.4, weight = plain ? 700 : 400;
    font(ctx, size, {family: 'serif', weight});
    const lines = String(it.text || '').split('\n').flatMap(par => par.trim() ? wrap(ctx, par, w - 2 * padX - bar) : ['']);
    const titleH = it.kind === 'note' && it.title ? .058 * w * 1.7 : 0;
    const h = padY * 2 + titleH + lines.length * lh;
    if (style === 'note') {
      shadowed(ctx, () => { ctx.fillStyle = '#fffdf6'; ctx.fillRect(-w / 2, -h / 2, w, h); }, 1.4, .5, .2);
      ctx.fillStyle = '#fffdf6'; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = C.rose; ctx.fillRect(w / 2 - bar, -h / 2, bar, h);
    } else if (tag) {
      ctx.fillStyle = C.sandSoft; roundRect(ctx, -w / 2, -h / 2, w, h, .04 * w); ctx.fill();
      ctx.save(); ctx.strokeStyle = C.line; ctx.lineWidth = .3; ctx.setLineDash([1.2, 1]); roundRect(ctx, -w / 2 + .6, -h / 2 + .6, w - 1.2, h - 1.2, .04 * w); ctx.stroke(); ctx.restore();
    }
    if (titleH) text(ctx, it.title, w / 2 - padX - bar, -h / 2 + padY + .058 * w * 1.1, {size: .058 * w, weight: 700, color: C.roseDeep});
    const y0 = -h / 2 + padY + titleH + size * .95;
    lines.forEach((l, k) => text(ctx, l, tag ? 0 : lineX(l, padX + bar), y0 + k * lh, {size, weight, family: 'serif', color: C.ink, align: tag ? 'center' : undefined}));
  }
  /* A photo in its frame, drawn to the same proportions as the album on screen (style.css .dt-pol): a polaroid with a
     caption strip, or a thin white border; the picture cropped to the shape the page chose for it. */
  const TAPES = [null, C.sand, C.blueSoft, '#c99a93'];
  function boardPhoto(ctx, img, w, it) {
    const thin = it.frame === 'thin', side = (thin ? .03 : .04) * w, top = side, bottom = (thin ? .03 : .13) * w;
    const pw = w - 2 * side, ph = pw / (it.a || .8), h = top + ph + bottom;
    shadowed(ctx, () => { ctx.fillStyle = '#fffdf6'; ctx.fillRect(-w / 2, -h / 2, w, h); }, thin ? 1.4 : 2.2, thin ? .5 : .9, thin ? .2 : .24);
    ctx.fillStyle = '#fffdf6'; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.save(); ctx.beginPath(); ctx.rect(-w / 2 + side, -h / 2 + top, pw, ph); ctx.clip();
    if (img) coverFit(ctx, img, -w / 2 + side, -h / 2 + top, pw, ph); else { ctx.fillStyle = C.sandSoft; ctx.fillRect(-w / 2 + side, -h / 2 + top, pw, ph); }
    ctx.restore();
    ctx.strokeStyle = '#0000001a'; ctx.lineWidth = .2; ctx.strokeRect(-w / 2 + side, -h / 2 + top, pw, ph);
    if (!thin && it.caption) text(ctx, it.caption, 0, h / 2 - bottom * .36, {size: .064 * w, style: 'italic', family: 'latin', color: C.inkSoft, align: 'center'});
    if (TAPES[it.tape]) tape(ctx, 0, -h / 2 + .005 * w, .34 * w, .09 * w, [-4, 5, -2][it.tape - 1], TAPES[it.tape]);
  }
  function drawBoardItem(ctx, it, X0, Y0, imgs, a) {
    const w = it.w * BOARD_W;
    ctx.save();
    ctx.translate(X0 + it.x * BOARD_W, Y0 + it.y * BOARD_H);
    ctx.rotate(it.r * Math.PI / 180);
    if (it.flip) ctx.scale(-1, 1);
    if (it.kind === 'sticker') {
      if (it.sprite >= 0) sticker(ctx, a.stickers, it.sprite, 0, 0, w, 0);
      else {
        const img = imgs.get(it.src);
        if (img) { const h = w * (img.height / img.width); shadowed(ctx, () => ctx.drawImage(img, -w / 2, -h / 2, w, h), 1.1, .5, .22); }
      }
    } else if (it.kind === 'photo') {
      boardPhoto(ctx, imgs.get(it.url), w, it);
    } else boardCard(ctx, it, w);
    ctx.restore();
  }
  /* A chapter: its album pages exactly as the family arranged them, then the moments that are not on a page. */
  function buildChapter(L, ch, imgs, a) {
    const title = fitLines(ch.sub || ch.title, 11, 8, CW, 2, {weight: 700, family: 'serif'}).lines;
    const list = ch.pages.length ? ch.pages : [[]];
    list.forEach((items, k) => {
      const head = headBlock('CHAPTER ' + pad2(ch.n) + ' · THE FAMILY SCRAPBOOK' + (list.length > 1 ? ` · ${k + 1}/${list.length}` : ''), title);
      L.start('CHAPTER ' + pad2(ch.n), k ? page => head(page, true) : head);
      if (!k && ch.sub && ch.title) { const yy = L.page.y - 4.5; L.draw(ctx => text(ctx, ch.title + (ch.date ? ' · ' + ch.date : ''), W - M, yy, {size: 3.4, color: C.muted})); L.page.y += 2; }
      buildBoard(L, items, imgs, a);
    });
    if (ch.notes.length) buildMoments(L, ch);
  }
  function buildMoments(L, ch) {
    L.start('CHAPTER ' + pad2(ch.n) + ' · MOMENTS', headBlock('CHAPTER ' + pad2(ch.n) + ' · IN OUR OWN WORDS', ['במילים', 'שלנו.']));
    ch.notes.forEach((nt, i) => {
      const quote = nt.type === 'ציטוט', size = quote ? 5.4 : 4.4, lh = size * 1.55;
      font(scratch, size, {family: 'serif', weight: quote ? 700 : 400}); scratch.direction = 'rtl';
      const lines = String(nt.text).split('\n').flatMap(par => par.trim() ? wrap(scratch, par, CW - 6) : ['']);
      const h = 7 + lines.length * lh + 6;
      // a long story continues on the next page, a few lines at a time
      let at = 0, first = true;
      while (at < lines.length) {
        L.room(Math.min(h, 7 + lh * 3 + 6));
        const pg = L.page, room = Math.max(1, Math.floor((H - 24 - pg.y - 13) / lh)), part = lines.slice(at, at + room), yy = pg.y, head = first;
        pg.draws.push(ctx => {
          if (head) text(ctx, nt.type + (nt.who ? ' · ' + nt.who : ''), W - M, yy + 3, {size: 3, weight: 700, color: quote ? C.roseDeep : C.blue});
          part.forEach((l, k) => text(ctx, l, W - M - (quote ? 2 : 0), yy + 9.5 + k * lh, {size, weight: quote ? 700 : 400, family: 'serif', color: quote ? C.blueDeep : C.ink}));
          if (quote && head) text(ctx, '“', W - M + 3.5, yy + 12, {size: 12, family: 'latin', color: C.rose, align: 'right', alpha: .55});
        });
        pg.y += 7 + part.length * lh + 6;
        at += part.length; first = false;
        if (at < lines.length) L.room(H);
      }
      if (i < ch.notes.length - 1) { const pg = L.page, yy = pg.y - 3; pg.draws.push(ctx => { ctx.save(); ctx.strokeStyle = C.lineSoft; ctx.lineWidth = .3; ctx.setLineDash([.8, 1.4]); ctx.beginPath(); ctx.moveTo(M + 30, yy); ctx.lineTo(W - M - 30, yy); ctx.stroke(); ctx.restore(); }); }
    });
  }

  /* The food we ate: a small cover, then a page for every dish with its picture and its recipe. */
  function buildFoodCover(L, content) {
    L.start('WHAT WE ATE', null, {bg: 'cookbook', bare: true});
    const a = L.assets, count = content.dishes.length;
    L.draw(ctx => {
      if (a.kitchen) coverFit(ctx, a.kitchen, 0, 62, W, H - 62, .5, .5);
      const g = ctx.createLinearGradient(0, 56, 0, 92); g.addColorStop(0, C.cookbook); g.addColorStop(1, 'rgba(242,230,206,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 56, W, 40);
      text(ctx, 'WHAT WE ATE ON THE WAY', W - M, 20, {size: 2.7, family: 'caps', color: C.roseDeep, tracking: 1.1, align: 'right'});
      text(ctx, 'מה אכלנו', W - M, 38, {size: 13, weight: 700, family: 'serif', color: C.ink});
      text(ctx, 'בדרך.', W - M, 53, {size: 13, weight: 700, family: 'serif', color: C.ink});
      text(ctx, count === 1 ? 'מנה אחת שאהבנו, והמתכון שלה.' : `${count} מנות שאהבנו, והמתכונים שלהן.`, W - M, 66, {size: 4, color: C.inkSoft});
    });
  }
  function buildDish(L, d, index, imgs) {
    const title = fitLines(d.name, 11, 7.5, CW, 2, {weight: 700, family: 'serif'}).lines;
    L.start('WHAT WE ATE · ' + pad2(index + 1), headBlock('WHAT WE ATE · ' + pad2(index + 1), title));
    const p = L.page, meta = [d.chapter, d.where].filter(Boolean).join(' · ');
    if (meta) { const yy = p.y - 2; L.draw(ctx => text(ctx, meta, W - M, yy, {size: 3.8, color: C.muted})); p.y += 5; }
    const img = d.img ? imgs.get(d.img) : null;
    if (img) {
      const ratio = img.height / img.width, pw = ratio > 1 ? 54 : 72, ph = Math.min(66, pw * ratio), y = p.y + 2;
      p.draws.push(ctx => polaroid(ctx, img, W - M - pw - 6, y, pw + 6, ph + 14, -1.5, ''));
      p.y = y + ph + 22;
    }
    if (d.note) {
      font(scratch, 4.2, {family: 'serif'}); scratch.direction = 'rtl';
      const lines = wrap(scratch, d.note, CW);
      L.room(lines.length * 6.2 + 4);
      const yy = L.page.y;
      L.draw(ctx => lines.forEach((l, k) => text(ctx, l, W - M, yy + k * 6.2, {size: 4.2, family: 'serif', color: C.inkSoft})));
      L.page.y += lines.length * 6.2 + 5;
    }
    const r = d.recipe;
    if (!r) return;
    const sec = title => {
      L.room(16); const y = L.page.y;
      L.draw(ctx => { text(ctx, title, W - M, y, {size: 5.2, weight: 700, family: 'serif', color: C.blueDeep}); ctx.save(); ctx.strokeStyle = C.line; ctx.lineWidth = .35; ctx.beginPath(); ctx.moveTo(M, y + 2.2); ctx.lineTo(W - M, y + 2.2); ctx.stroke(); ctx.restore(); });
      L.page.y += 9;
    };
    if (r.ingredients.length) {
      sec('מצרכים');
      // two columns for a long list, read row by row; a label ("לרוטב:") starts a row of its own across both
      const label = t => /:$/.test(t);
      const cols = r.ingredients.filter(t => !label(t)).length > 8 ? 2 : 1, colW = (CW - (cols - 1) * 6) / cols;
      const rows = [];
      let run = [];
      const flush = () => { for (let i = 0; i < run.length; i += cols) rows.push(run.slice(i, i + cols)); run = []; };
      for (const t of r.ingredients) { if (label(t)) { flush(); rows.push([t]); } else run.push(t); }
      flush();
      rows.forEach((row, k) => {
        const head = label(row[0]);
        if (head && k) L.page.y += 2;
        L.room(head ? 13 : 6.4);
        const y = L.page.y;
        row.forEach((item, c) => {
          const x = W - M - c * (colW + 6), w = head ? CW : colW;
          let t = item;
          L.draw(ctx => {
            font(ctx, 4); ctx.direction = hasHebrew(t) ? 'rtl' : 'ltr';
            while (t.length > 3 && ctx.measureText(t).width > w - 6) t = t.slice(0, -2) + '…';
            if (head) { text(ctx, t, x - 1, y, {size: 4, weight: 700, color: C.blueDeep}); return; }
            text(ctx, '•', x - 1, y, {size: 4, color: C.roseDeep, align: 'right'});
            text(ctx, t, x - 5, y, {size: 4});
          });
        });
        L.page.y += 6.4;
      });
      L.page.y += 4;
    }
    if (r.steps.length) {
      sec('אופן ההכנה');
      r.steps.forEach((step, i) => {
        font(scratch, 4); scratch.direction = 'rtl';
        const lines = wrap(scratch, step, CW - 11), h = lines.length * 5.5 + 3.2;
        L.room(h);
        const pg = L.page, y = pg.y;
        pg.draws.push(ctx => {
          ctx.beginPath(); ctx.arc(W - M - 3.4, y - 1, 3.5, 0, Math.PI * 2); ctx.fillStyle = C.blue; ctx.fill();
          text(ctx, String(i + 1), W - M - 3.4, y + .3, {size: 4, weight: 700, style: 'italic', family: 'latin', color: C.ivory, align: 'center'});
          lines.forEach((l, k) => text(ctx, l, W - M - 10, y + k * 5.5, {size: 4}));
        });
        pg.y += h;
      });
    }
    const tip = [r.note, r.source ? 'מקור: ' + r.source : ''].filter(Boolean).join(' · ');
    if (tip) {
      font(scratch, 3.6); scratch.direction = 'rtl';
      const lines = wrap(scratch, tip, CW - 12), h = lines.length * 5 + 9;
      L.room(h + 6);
      const pg = L.page, y = pg.y + 3;
      pg.draws.push(ctx => {
        ctx.save(); ctx.translate(M + CW / 2, y + h / 2); ctx.rotate(-.9 * Math.PI / 180);
        shadowed(ctx, () => { ctx.fillStyle = C.sandSoft; ctx.fillRect(-CW / 2, -h / 2, CW, h); }, 1.6, .6, .18);
        ctx.fillStyle = C.sandSoft; ctx.fillRect(-CW / 2, -h / 2, CW, h);
        ctx.restore();
        lines.forEach((l, k) => text(ctx, l, W - M - 6, y + 7 + k * 5, {size: 3.6, style: 'italic', color: C.inkSoft}));
        tape(ctx, W - M - 10, y, 16, 5, -6, C.rose);
      });
      pg.y += h + 8;
    }
  }
  function buildBoard(L, items, imgs, a) {
    const p = L.page, X0 = (W - BOARD_W) / 2, Y0 = p.y - 1;
    p.draws.push(ctx => {
      shadowed(ctx, () => { ctx.fillStyle = '#fbf6e8'; ctx.fillRect(X0, Y0, BOARD_W, BOARD_H); }, 2.2, .9, .22);
      ctx.fillStyle = '#fbf6e8'; ctx.fillRect(X0, Y0, BOARD_W, BOARD_H);
      if (a.grain && !WHITE) { ctx.save(); ctx.beginPath(); ctx.rect(X0, Y0, BOARD_W, BOARD_H); ctx.clip(); ctx.globalAlpha = .35; for (let y = Y0; y < Y0 + BOARD_H; y += 12) for (let x = X0; x < X0 + BOARD_W; x += 12) ctx.drawImage(a.grain, x, y, 12, 12); ctx.restore(); }
      ctx.strokeStyle = C.line; ctx.lineWidth = .3; ctx.strokeRect(X0 + 1.6, Y0 + 1.6, BOARD_W - 3.2, BOARD_H - 3.2);
      tape(ctx, X0 + 18, Y0 - .4, 20, 6, -5, C.sand); tape(ctx, X0 + BOARD_W - 18, Y0 + BOARD_H + .4, 20, 6, -5, C.blueSoft);
      ctx.save(); ctx.beginPath(); ctx.rect(X0, Y0, BOARD_W, BOARD_H); ctx.clip();
      if (!items.length) text(ctx, 'העמוד מחכה לרגעים שלכם.', X0 + BOARD_W / 2, Y0 + BOARD_H / 2, {size: 4.6, family: 'serif', weight: 700, color: C.muted, align: 'center'});
      items.forEach(it => drawBoardItem(ctx, it, X0, Y0, imgs, a));
      ctx.restore();
    });
  }

  const spare = [
    {eyebrow: 'ROOM FOR MORE', title: ['מקום לעוד', 'קצת מהדרך.'], grid: false, sticker: 4},
    {eyebrow: 'SKETCHES & TICKETS', title: ['כאן מציירים,', 'מדביקים, מקשקשים.'], grid: true, sticker: 1},
    {eyebrow: 'ONE LAST THING', title: ['ומה עוד', 'רצינו לזכור?'], grid: false, sticker: 2}
  ];
  function buildNotesPage(L, a, n) {
    const v = spare[n % spare.length];
    L.start('NOTES', headBlock(v.eyebrow, v.title));
    const p = L.page, top = p.y;
    p.draws.push(ctx => {
      ctx.save(); ctx.strokeStyle = C.line; ctx.setLineDash([.8, 1.6]); ctx.lineWidth = .35;
      if (v.grid) {
        for (let y = top + 2; y < H - 40; y += 8) for (let x = M; x <= W - M + .1; x += 8) { ctx.beginPath(); ctx.arc(x, y, .35, 0, Math.PI * 2); ctx.fillStyle = C.line; ctx.fill(); }
      } else {
        for (let y = top + 4; y < H - 40; y += 9) { ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke(); }
      }
      ctx.restore();
      sticker(ctx, a.stickers, v.sticker, M + 14, H - 36, 22, -7);
      text(ctx, 'לא צריך שיקרה משהו גדול', W - M, H - 36, {size: 4.6, weight: 700, family: 'serif', color: C.blueDeep});
      text(ctx, 'כדי שיהיה מה לזכור.', W - M, H - 29, {size: 4.6, weight: 700, family: 'serif', color: C.blueDeep});
    });
  }

  function buildBack(L) {
    L.start('THE END', null, {bg: 'back'});
    L.draw(ctx => drawCover(ctx, 'back', L.assets.cover, L.assets.back, H));
  }

  /* ───────────── Covers: the front and the back, in a few designs ─────────────
     Each design is one drawing. It makes the printed book's covers and, at the shape of the screen's page, the app's own
     covers, so what the family sees is what gets printed. Sizes are in mm on a sheet 148 mm wide; its height follows the
     page (210 mm in print). B is where a design ends: the foot of the sheet in print, and above the app's own buttons on
     the screen. */
  const CLOTHS = {
    navy: {name: 'כחול לילה', base: '#2d3a4e', ink: '#f3ead6', soft: '#cdc5b2'},
    rose: {name: 'חמרה', base: '#7b4245', ink: '#f7eadc', soft: '#e6cbbe'},
    olive: {name: 'זית', base: '#525d3c', ink: '#f2ebd3', soft: '#d8d9bc'},
    ochre: {name: 'חרדל', base: '#8f652e', ink: '#fdf6e6', soft: '#f3e0bd'},
    linen: {name: 'פשתן', base: '#e3d6b8', ink: '#33404f', soft: '#5f5a50', light: true}
  };
  const FRONTS = {art: 'ציור מלא', frame: 'חלון', label: 'תווית', map: 'מפה', postcard: 'גלויה'};
  const BACKS = {road: 'לא סוף הדרך', stats: 'המסע במספרים', mosaic: 'פסיפס תמונות', quote: 'ציטוט מהדרך', art: 'תמונה וסיום'};
  const clothOf = id => CLOTHS[id] || CLOTHS.navy;

  /* A sheet of another size for a moment (a cover drawn for the screen), always put back as it was. */
  function withSheet(w, h, u, fn) {
    const keep = {W, H, CW, U, PX_W, PX_H};
    W = w; H = h; CW = W - 2 * M; U = u; PX_W = Math.round(w * u); PX_H = Math.round(h * u);
    try { return fn(); } finally { ({W, H, CW, U, PX_W, PX_H} = keep); }
  }
  /* The same "random" every time, so a cover looks the same on the screen and on paper. */
  const rng = seed => () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /* Book cloth: a fine weave, lit from one corner. */
  function cloth(ctx, look) {
    ctx.fillStyle = look.base; ctx.fillRect(0, 0, W, H);
    const r = rng(11), step = Math.max(.45, 1.5 / U), th = Math.max(.12, .8 / U);
    for (let y = 0; y < H; y += step) { ctx.globalAlpha = .025 + r() * .05; ctx.fillStyle = r() < .5 ? '#fff' : '#000'; ctx.fillRect(0, y, W, th); }
    for (let x = 0; x < W; x += step) { ctx.globalAlpha = .02 + r() * .04; ctx.fillStyle = r() < .5 ? '#fff' : '#000'; ctx.fillRect(x, 0, th, H); }
    ctx.globalAlpha = 1;
    const g = ctx.createRadialGradient(W * .3, H * .16, 4, W * .5, H * .5, Math.hypot(W, H) * .64);
    g.addColorStop(0, 'rgba(255,255,255,.09)'); g.addColorStop(.55, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.22)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  function grainIn(ctx, grain, x, y, w, h, alpha = .4) {
    if (!grain) return;
    ctx.save(); ctx.globalAlpha = alpha;
    for (let gy = y; gy < y + h; gy += 12) for (let gx = x; gx < x + w; gx += 12) ctx.drawImage(grain, gx, gy, 12, 12);
    ctx.restore();
  }
  function picture(ctx, pic, x, y, w, h, fx, fy) {
    if (pic && pic.img) coverFit(ctx, pic.img, x, y, w, h, fx ?? pic.fx, fy ?? pic.fy);
    else { ctx.fillStyle = C.sandSoft; ctx.fillRect(x, y, w, h); }
  }
  function road(ctx, x1, x2, y, color) {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = .35; ctx.setLineDash([1.2, 1.4]);
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); ctx.restore();
  }
  function ornament(ctx, x, y, color) {
    ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = .3; ctx.globalAlpha = .85;
    ctx.beginPath(); ctx.moveTo(x - 16, y); ctx.lineTo(x - 3.4, y); ctx.moveTo(x + 3.4, y); ctx.lineTo(x + 16, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y - 1.7); ctx.lineTo(x + 1.7, y); ctx.lineTo(x, y + 1.7); ctx.lineTo(x - 1.7, y); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function volumeStamp(ctx, x, y, volume, color) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-12 * Math.PI / 180);
    ctx.globalAlpha = .9; ctx.strokeStyle = color; ctx.lineWidth = .7;
    ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = .35; ctx.beginPath(); ctx.arc(0, 0, 10.6, 0, Math.PI * 2); ctx.stroke();
    text(ctx, 'VOLUME', 0, -1.2, {size: 3.1, family: 'caps', color, tracking: 1, align: 'center', alpha: .9});
    text(ctx, volume || 'ONE', 0, 3.6, {size: volume && volume.length > 4 ? 3.6 : 4.6, weight: 700, style: 'italic', family: 'latin', color, align: 'center', alpha: .9});
    ctx.restore();
  }

  /* The book's name, set large: Hebrew in the serif; a Latin name in italic, a short one broken after its first word. */
  function titleSet(str, size, min, width, max, latinSize = size * 1.45, latinMin = min * 1.3) {
    const s = String(str || ''), words = s.split(' ');
    if (!s || hasHebrew(s)) return {latin: false, ...fitLines(s, size, min, width, max, {weight: 700, family: 'serif'})};
    return {latin: true, ...fitLines(max > 1 && s.length <= 28 && words.length > 1 ? words[0] + '\n' + words.slice(1).join(' ') : s, latinSize, latinMin, width, max, {weight: 700, style: 'italic', family: 'latin'})};
  }
  const lineStep = t => t.size * (t.latin ? .84 : 1.18);
  const titleHeight = t => t.lines.length ? t.size * .74 + (t.lines.length - 1) * lineStep(t) : 0;
  function drawTitle(ctx, t, x, y, color, align) {
    t.lines.forEach((l, i) => text(ctx, l, x, y + i * lineStep(t), {size: t.size, weight: 700, style: t.latin ? 'italic' : 'normal', family: t.latin ? 'latin' : 'serif', color, align}));
  }
  /* Words set in lines (centred or from the reading edge); returns where the last line sits. */
  function drawLines(ctx, set, x, y, step, opts) {
    set.lines.forEach((l, i) => text(ctx, l, x, y + i * step, {size: set.size, ...opts}));
    return y + Math.max(0, set.lines.length - 1) * step;
  }
  const linesHeight = (set, step) => set.lines.length ? set.size * .74 + (set.lines.length - 1) * step : 0;
  const creditOpts = s => hasHebrew(s) ? {size: 3.6} : {size: 2.6, family: 'caps', tracking: .9};
  const backWords = bk => bk.back || ((bk.volumeHe ? 'כרך ' + bk.volumeHe + '.' : 'עוד כרך.') + '\nעוד הרבה דפים למלא.');

  /* A sticker cut out with a white edge, as a real one is. */
  function dieCut(ctx, s, cx, cy, size, angle) {
    if (!s || !s.img) return;
    const ratio = s.sw / s.sh, w = ratio >= 1 ? size : size * ratio, h = ratio >= 1 ? size / ratio : size, pad = 2.4, edge = 1.15;
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.ceil((w + 2 * pad) * U)); off.height = Math.max(1, Math.ceil((h + 2 * pad) * U));
    const o = off.getContext('2d');
    o.scale(off.width / (w + 2 * pad), off.height / (h + 2 * pad));
    for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; o.drawImage(s.img, s.sx, s.sy, s.sw, s.sh, pad + Math.cos(a) * edge, pad + Math.sin(a) * edge, w, h); }
    o.globalCompositeOperation = 'source-in'; o.fillStyle = '#fffdf5'; o.fillRect(0, 0, w + 2 * pad, h + 2 * pad);
    o.globalCompositeOperation = 'source-over'; o.drawImage(s.img, s.sx, s.sy, s.sw, s.sh, pad, pad, w, h);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(angle * Math.PI / 180);
    shadowed(ctx, () => ctx.drawImage(off, -w / 2 - pad, -h / 2 - pad, w + 2 * pad, h + 2 * pad), 2.4, 1.1, .32);
    ctx.restore();
  }
  /* A picture set into the board of an album, held by four black photo corners. */
  function mounted(ctx, pic, x, y, w, h) {
    const mat = 2.2;
    shadowed(ctx, () => { ctx.fillStyle = '#f3ebd8'; ctx.fillRect(x - mat, y - mat, w + 2 * mat, h + 2 * mat); }, 3.2, 1.4, .42);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    picture(ctx, pic, x, y, w, h);
    const g = ctx.createLinearGradient(0, y, 0, y + 2.6); g.addColorStop(0, 'rgba(0,0,0,.24)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, 2.6);
    ctx.restore();
    [[x, y, 0], [x + w, y, 90], [x + w, y + h, 180], [x, y + h, 270]].forEach(([cx, cy, a]) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a * Math.PI / 180);
      ctx.beginPath(); ctx.moveTo(-1.5, -1.5); ctx.lineTo(10.5, -1.5); ctx.lineTo(-1.5, 10.5); ctx.closePath();
      shadowed(ctx, () => { ctx.fillStyle = '#1e222c'; ctx.fill(); }, 1, .4, .35);
      ctx.strokeStyle = 'rgba(255,255,255,.24)'; ctx.lineWidth = .3; ctx.beginPath(); ctx.moveTo(10.5, -1.5); ctx.lineTo(-1.5, 10.5); ctx.stroke();
      ctx.restore();
    });
  }
  /* A label with its corners cut in, as on an old notebook. */
  function labelPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arc(x + w, y, r, Math.PI, Math.PI / 2, true);
    ctx.lineTo(x + w, y + h - r); ctx.arc(x + w, y + h, r, -Math.PI / 2, -Math.PI, true);
    ctx.lineTo(x + r, y + h); ctx.arc(x, y + h, r, 0, -Math.PI / 2, true);
    ctx.lineTo(x, y + r); ctx.arc(x, y, r, Math.PI / 2, 0, true);
    ctx.closePath();
  }
  /* A stamp's edge: a rectangle bitten all round by small half circles. */
  function stampPath(ctx, x, y, w, h, r) {
    const along = (x1, y1, x2, y2) => {
      const len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, Math.round(len / (r * 2.7))), ux = (x2 - x1) / len, uy = (y2 - y1) / len, a = Math.atan2(uy, ux);
      for (let i = 0; i < n; i++) {
        const c = (i + .5) * len / n, cx = x1 + ux * c, cy = y1 + uy * c;
        ctx.lineTo(cx - ux * r, cy - uy * r); ctx.arc(cx, cy, r, a + Math.PI, a, true);
      }
      ctx.lineTo(x2, y2);
    };
    ctx.beginPath(); ctx.moveTo(x, y);
    along(x, y, x + w, y); along(x + w, y, x + w, y + h); along(x + w, y + h, x, y + h); along(x, y + h, x, y);
    ctx.closePath();
  }
  /* The red and blue stripes round the edge of an airmail envelope. */
  function airmail(ctx) {
    const band = 5.6, s = 4.4, cols = ['#b4534d', null, '#3d5d88', null];
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(band, band, W - 2 * band, H - 2 * band); ctx.clip('evenodd');
    for (let i = -H, k = 0; i < W + H; i += s, k++) {
      const c = cols[k % 4];
      if (!c) continue;
      ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + s, 0); ctx.lineTo(i + s - H, H); ctx.lineTo(i - H, H); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  function stamp(ctx, p, cx, cy, angle) {
    const w = 21, h = 25.5;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(angle * Math.PI / 180);
    stampPath(ctx, -w / 2, -h / 2, w, h, .72);
    shadowed(ctx, () => { ctx.fillStyle = '#fffdf6'; ctx.fill(); }, 1.4, .6, .3);
    const ix = -w / 2 + 2.1, iy = -h / 2 + 2.1, iw = w - 4.2, ih = h - 8;
    ctx.save(); ctx.beginPath(); ctx.rect(ix, iy, iw, ih); ctx.clip();
    if (p.sticker && p.sticker.img) {
      ctx.fillStyle = '#ead9bd'; ctx.fillRect(ix, iy, iw, ih);
      const s = p.sticker, k = Math.min((iw - 2) / s.sw, (ih - 2) / s.sh);
      ctx.drawImage(s.img, s.sx, s.sy, s.sw, s.sh, -s.sw * k / 2, iy + ih / 2 - s.sh * k / 2, s.sw * k, s.sh * k);
    } else picture(ctx, p.picture, ix, iy, iw, ih, .5, .25);
    ctx.restore();
    ctx.strokeStyle = '#0000002a'; ctx.lineWidth = .2; ctx.strokeRect(ix, iy, iw, ih);
    text(ctx, 'DAYTRIPPING', 0, h / 2 - 2.6, {size: 1.8, family: 'caps', color: C.roseDeep, tracking: .3, align: 'center'});
    ctx.restore();
  }
  function postmark(ctx, x, y, bk) {
    const ink = '#2b3442';
    ctx.save(); ctx.translate(x, y); ctx.rotate(-9 * Math.PI / 180);
    ctx.globalAlpha = .6; ctx.strokeStyle = ink; ctx.lineWidth = .5;
    ctx.beginPath(); ctx.arc(0, 0, 10.5, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = .3; ctx.beginPath(); ctx.arc(0, 0, 8.2, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = .45;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      for (let t = 0; t <= 30; t += .5) { const px = 12 + t, py = k * 3.1 + Math.sin(t / 2.1) * 1.05; if (t) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    text(ctx, 'DAYTRIPPING', 0, -3.3, {size: 1.8, family: 'caps', color: ink, tracking: .3, align: 'center', alpha: .7});
    const when = clipTo(bk.when || ('VOL. ' + (bk.volume || 'ONE')), 15, hasHebrew(bk.when || '') ? 2.5 : 2.1, {});
    text(ctx, when, 0, 1.2, {size: hasHebrew(when) ? 2.5 : 2.1, family: hasHebrew(when) ? 'sans' : 'caps', weight: 700, color: ink, align: 'center', alpha: .72});
    text(ctx, '✦', 0, 5.6, {size: 2, family: 'caps', color: ink, align: 'center', alpha: .6});
    ctx.restore();
  }
  /* The family's names on the stub of a ticket. */
  function ticket(ctx, words, y) {
    const he = hasHebrew(words), set = fitLines(words, he ? 3.6 : 2.6, he ? 3 : 2.2, CW - 34, 2, he ? {} : {family: 'caps'});
    font(scratch, set.size, he ? {} : {family: 'caps'});
    const tw = Math.max(...set.lines.map(l => scratch.measureText(l).width)), w = Math.min(CW, tw + 22), h = 7 + set.lines.length * set.size * 1.35;
    const x = W - M - w + 3;
    ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(1.6 * Math.PI / 180);
    shadowed(ctx, () => { ctx.fillStyle = '#f3e7cd'; ctx.fillRect(-w / 2, -h / 2, w, h); }, 2, .9, .3);
    ctx.fillStyle = '#00000030';
    for (let k = -h / 2 + 1.2; k < h / 2; k += 1.8) { ctx.beginPath(); ctx.arc(-w / 2 + 8, k, .32, 0, Math.PI * 2); ctx.fill(); }
    text(ctx, 'NO.', -w / 2 + 4, 1, {size: 1.8, family: 'caps', color: C.roseDeep, align: 'center'});
    set.lines.forEach((l, i) => text(ctx, l, w / 2 - 4.5, -h / 2 + 4 + set.size * .8 + i * set.size * 1.35, {size: set.size, color: C.ink, align: 'right', ...(he ? {} : {family: 'caps', tracking: .6})}));
    ctx.restore();
  }
  /* A strip of paper torn along its top, from y down to the foot of the sheet. */
  function tornBand(ctx, y, color, grain) {
    const r = rng(3);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(0, y);
    for (let x = 0; x <= W + 2.2; x += 2.2) ctx.lineTo(x, y + (r() - .5) * 1.7);
    ctx.lineTo(W, H); ctx.closePath();
    shadowed(ctx, () => { ctx.fillStyle = color; ctx.fill(); }, 2.6, -.5, .35);
    ctx.clip(); grainIn(ctx, grain, 0, y - 2, W, H - y + 2, .45);
    ctx.restore();
  }

  /* ── the fronts ── */
  function frontArt(ctx, d, p, B) {
    const bk = d.book, t = titleSet(bk.title, 16, 9, CW, 3, 25, 12), head = fitLines(bk.sub || '', 11.5, 7, CW, 3, {weight: 700, family: 'serif'});
    ctx.fillStyle = '#232c3b'; ctx.fillRect(0, 0, W, H);
    picture(ctx, p.picture, 0, 0, W, H, undefined, p.picture && p.picture.fy != null ? p.picture.fy : .45);
    let g = ctx.createLinearGradient(0, 0, 0, 78); g.addColorStop(0, 'rgba(16,22,36,.72)'); g.addColorStop(1, 'rgba(16,22,36,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 78);
    g = ctx.createLinearGradient(0, B - 92, 0, B); g.addColorStop(0, 'rgba(16,22,36,0)'); g.addColorStop(1, 'rgba(16,22,36,.86)');
    ctx.fillStyle = g; ctx.fillRect(0, B - 92, W, 92);
    if (B < H) { ctx.fillStyle = 'rgba(16,22,36,.86)'; ctx.fillRect(0, B, W, H - B); }
    if (bk.eyebrow) text(ctx, bk.eyebrow, W - M, 20, {size: 2.9, family: 'caps', color: '#f1e6cf', tracking: 1.3, align: 'right'});
    t.lines.forEach((l, i) => t.latin
      ? text(ctx, l, W - M, 40 + i * t.size * .8, {size: t.size, weight: 700, style: 'italic', family: 'latin', color: C.ivory, align: 'right'})
      : text(ctx, l, W - M, 36 + i * t.size * 1.18, {size: t.size, weight: 700, family: 'serif', color: C.ivory}));
    volumeStamp(ctx, M + 13, 33, bk.volume, C.ivory);
    const step = head.size * 1.09, top = B - 37.5 - (head.lines.length - 1) * step;
    drawLines(ctx, head, W - M, top, step, {weight: 700, family: 'serif', color: C.ivory, align: 'right'});
    if (bk.credit) text(ctx, bk.credit, W - M, B - 18, {...creditOpts(bk.credit), size: hasHebrew(bk.credit) ? 3.9 : 2.8, color: '#f1e6cf', align: 'right'});
    road(ctx, M, W - M - 20, B - 12.5, 'rgba(241,230,207,.55)');
    camper(ctx, W - M - 8, B - 14.2, 11);
  }
  function frontFrame(ctx, d, p, B) {
    const bk = d.book, look = clothOf(d.cloth);
    cloth(ctx, look);
    const t = titleSet(bk.title, 12, 7.5, W - 36, 2, 17, 10);
    const sub = fitLines(bk.sub || '', 5.2, 4.2, W - 44, 2, {weight: 700, family: 'serif'}), subStep = sub.size * 1.3;
    const eyeH = bk.eyebrow ? 11 : 0, textH = 12 + titleHeight(t) + 8 + (sub.lines.length ? 6 + linesHeight(sub, subStep) : 0);
    const ww = W - 40, top = 17, foot = B - (bk.credit ? 25 : 15);
    const room = foot - top - eyeH - textH, wh = Math.max(40, Math.min(room, ww * 1.24));
    let y = top + Math.max(0, room - wh) * .42;
    if (bk.eyebrow) { text(ctx, bk.eyebrow, W / 2, y + 3, {size: 2.7, family: 'caps', color: look.soft, tracking: 1.4, align: 'center'}); y += eyeH; }
    mounted(ctx, p.picture, (W - ww) / 2, y, ww, wh);
    y += wh + 12 + t.size * .74;
    drawTitle(ctx, t, W / 2, y, look.ink, 'center');
    y += (t.lines.length - 1) * lineStep(t) + 7.5;
    ornament(ctx, W / 2, y, look.soft);
    if (sub.lines.length) drawLines(ctx, sub, W / 2, y + 6 + sub.size * .74, subStep, {weight: 700, family: 'serif', color: look.soft, align: 'center'});
    if (bk.credit) text(ctx, bk.credit, W / 2, B - 15, {...creditOpts(bk.credit), color: look.soft, align: 'center'});
    text(ctx, 'VOLUME ' + (bk.volume || 'ONE'), W / 2, B - 8.5, {size: 2.3, family: 'caps', color: look.soft, tracking: 1.4, align: 'center', alpha: .75});
  }
  function frontLabel(ctx, d, p, B) {
    const bk = d.book, look = clothOf(d.cloth);
    cloth(ctx, look);
    const lw = Math.min(W - 36, 106), inner = lw - 22;
    const t = titleSet(bk.title, 10.5, 6.5, inner, 3, 15, 9);
    const sub = fitLines(bk.sub || '', 4.4, 3.6, inner, 2, {weight: 700, family: 'serif'}), subStep = sub.size * 1.32;
    const eyeH = bk.eyebrow ? 8 : 0, subH = sub.lines.length ? 6 + linesHeight(sub, subStep) : 0, credH = bk.credit ? 8.5 : 0;
    const lh = 12 + eyeH + titleHeight(t) + 6 + subH + credH + 9;
    const top = 16, foot = B - 18;
    const art = p.sticker && p.sticker.img ? Math.max(0, Math.min(60 + Math.max(0, B - 210) * .2, (foot - top - lh - 10) * .7)) : 0;
    const block = (art > 16 ? art + 10 : 0) + lh;
    let y = top + Math.max(0, (foot - top - block) * .45);
    if (art > 16) { dieCut(ctx, p.sticker, W / 2, y + art / 2, art, -4); y += art + 10; }
    const lx = (W - lw) / 2;
    shadowed(ctx, () => { labelPath(ctx, lx, y, lw, lh, 4.2); ctx.fillStyle = '#f7f0de'; ctx.fill(); }, 2.6, 1.1, .38);
    ctx.save(); labelPath(ctx, lx, y, lw, lh, 4.2); ctx.clip(); grainIn(ctx, p.grain, lx, y, lw, lh, .4); ctx.restore();
    ctx.save(); ctx.strokeStyle = C.rose; ctx.lineWidth = .45; labelPath(ctx, lx + 2, y + 2, lw - 4, lh - 4, 3.3); ctx.stroke();
    ctx.lineWidth = .22; labelPath(ctx, lx + 3.1, y + 3.1, lw - 6.2, lh - 6.2, 2.7); ctx.stroke(); ctx.restore();
    let ty = y + 12;
    if (bk.eyebrow) { text(ctx, bk.eyebrow, W / 2, ty + 1.2, {size: 2.4, family: 'caps', color: C.roseDeep, tracking: 1.2, align: 'center'}); ty += eyeH; }
    ty += t.size * .74;
    drawTitle(ctx, t, W / 2, ty, C.blueDeep, 'center');
    ty += (t.lines.length - 1) * lineStep(t) + 6;
    road(ctx, W / 2 - 14, W / 2 + 14, ty, C.line);
    if (sub.lines.length) ty = drawLines(ctx, sub, W / 2, ty + 6 + sub.size * .74, subStep, {weight: 700, family: 'serif', color: C.inkSoft, align: 'center'});
    if (bk.credit) text(ctx, bk.credit, W / 2, ty + 8, {...creditOpts(bk.credit), size: hasHebrew(bk.credit) ? 3.3 : 2.3, color: C.muted, align: 'center'});
    text(ctx, 'VOLUME ' + (bk.volume || 'ONE'), W / 2, B - 9, {size: 2.4, family: 'caps', color: look.soft, tracking: 1.5, align: 'center', alpha: .8});
  }
  /* The name card of the map cover (its height also tells the map where the places may show). */
  function mapCard(d) {
    const bk = d.book, cw = CW + 2, inner = cw - 18;
    const t = titleSet(bk.title, 11, 6.5, inner, 2, 16, 9.5);
    const sub = fitLines(bk.sub || '', 4.6, 3.8, inner, 2, {weight: 700, family: 'serif'}), subStep = sub.size * 1.3;
    const eyeH = bk.eyebrow ? 7.5 : 0;
    return {cw, t, sub, subStep, eyeH, ch: 10.5 + eyeH + titleHeight(t) + (sub.lines.length ? 5 + linesHeight(sub, subStep) : 0) + 8};
  }
  function frontMap(ctx, d, p, B) {
    const bk = d.book, {cw, t, sub, subStep, eyeH, ch} = mapCard(d);
    if (p.map) ctx.drawImage(p.map, 0, 0, W, H);
    else { ctx.fillStyle = '#232c3b'; ctx.fillRect(0, 0, W, H); picture(ctx, p.picture, 0, 0, W, H); }
    const x0 = (W - cw) / 2, y0 = 15, xr = x0 + cw - 9;
    ctx.save(); ctx.translate(W / 2, y0 + ch / 2); ctx.rotate(-1.3 * Math.PI / 180); ctx.translate(-W / 2, -(y0 + ch / 2));
    shadowed(ctx, () => { ctx.fillStyle = '#fbf6e8'; ctx.fillRect(x0, y0, cw, ch); }, 3, 1.3, .38);
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, cw, ch); ctx.clip(); grainIn(ctx, p.grain, x0, y0, cw, ch, .45); ctx.restore();
    let y = y0 + 10.5;
    if (bk.eyebrow) { text(ctx, bk.eyebrow, xr, y + .6, {size: 2.5, family: 'caps', color: C.roseDeep, tracking: 1.2, align: 'right'}); y += eyeH; }
    y += t.size * .74;
    drawTitle(ctx, t, xr, y, C.blueDeep, 'right');
    y += (t.lines.length - 1) * lineStep(t);
    if (sub.lines.length) drawLines(ctx, sub, xr, y + 5 + sub.size * .74, subStep, {weight: 700, family: 'serif', color: C.inkSoft, align: 'right'});
    ctx.restore();
    tape(ctx, x0 + 15, y0 + .6, 22, 6.5, -7, C.sand); tape(ctx, x0 + cw - 15, y0 + .6, 22, 6.5, 6, C.blueSoft);
    if (bk.credit) ticket(ctx, bk.credit, B - 23);
    if (p.map) text(ctx, '© OpenStreetMap', M - 7, B - 4, {size: 2.1, family: 'caps', color: '#26292f', alpha: .72, align: 'left'});
  }
  function frontPostcard(ctx, d, p, B) {
    const bk = d.book;
    paper(ctx, p.grain, '#f6efdf');
    airmail(ctx);
    const pw = W - 32, ph = Math.round(pw * .7);
    const t = titleSet(bk.title, 12, 7.5, CW - 6, 2, 17, 10);
    const sub = fitLines(bk.sub || '', 5, 4, CW - 10, 2, {weight: 700, family: 'serif'}), subStep = sub.size * 1.3;
    const textH = 17 + titleHeight(t) + (sub.lines.length ? 7 + linesHeight(sub, subStep) : 0);
    const top = 21, foot = B - (bk.credit ? 30 : 20);
    const y0 = top + Math.max(0, foot - top - ph - textH) * .38;
    ctx.save(); ctx.translate(W / 2, y0 + ph / 2); ctx.rotate(-2.2 * Math.PI / 180);
    shadowed(ctx, () => { ctx.fillStyle = '#fffdf7'; ctx.fillRect(-pw / 2, -ph / 2, pw, ph); }, 3, 1.4, .32);
    ctx.save(); ctx.beginPath(); ctx.rect(-pw / 2 + 3.2, -ph / 2 + 3.2, pw - 6.4, ph - 6.4); ctx.clip();
    picture(ctx, p.picture, -pw / 2 + 3.2, -ph / 2 + 3.2, pw - 6.4, ph - 6.4, .5, .6);
    ctx.restore(); ctx.restore();
    stamp(ctx, p, W - 27, y0 + 4, 5);
    postmark(ctx, W - 49, y0 + 13, bk);
    let y = y0 + ph + 17 + t.size * .74;
    drawTitle(ctx, t, W / 2, y, C.blueDeep, 'center');
    y += (t.lines.length - 1) * lineStep(t);
    if (sub.lines.length) drawLines(ctx, sub, W / 2, y + 7 + sub.size * .74, subStep, {weight: 700, family: 'serif', color: C.inkSoft, align: 'center'});
    if (bk.credit) text(ctx, bk.credit, W / 2, B - 19, {...creditOpts(bk.credit), color: C.muted, align: 'center'});
    // the little airmail label
    ctx.save(); ctx.translate(M + 15, B - 12.5); ctx.rotate(-3 * Math.PI / 180);
    ctx.fillStyle = '#3d5d88'; ctx.fillRect(-12.5, -3.6, 25, 7.2);
    ctx.strokeStyle = '#f6efdf'; ctx.lineWidth = .3; ctx.strokeRect(-11.7, -2.8, 23.4, 5.6);
    text(ctx, 'PAR AVION', 0, 1.1, {size: 2.4, family: 'caps', weight: 700, color: '#f6efdf', tracking: .6, align: 'center'});
    ctx.restore();
  }

  /* ── the backs ── */
  function backRoad(ctx, d, p, B) {
    const bk = d.book, words = fitLines(backWords(bk), 5, 4, CW - 8, 4, {});
    ctx.fillStyle = '#2d3a4e'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff0d';
    for (let y = 0; y < H; y += 1.1) ctx.fillRect(0, y, W, .25);
    if (p.picture && p.picture.img) { ctx.save(); ctx.globalAlpha = .2; picture(ctx, p.picture, 0, 0, W, H, .5, .4); ctx.restore(); }
    const k = (B - 210) * .45;
    sticker(ctx, p.sprite, 5, W / 2, 78 + k, 70, -5);
    text(ctx, 'לא סוף הדרך.', W / 2, 128 + k, {size: 13, weight: 700, family: 'serif', color: C.ivory, align: 'center'});
    drawLines(ctx, words, W / 2, 142 + k, 7, {color: '#f1e6cf', align: 'center'});
    road(ctx, M, W - M, B - 20, 'rgba(241,230,207,.55)');
    camper(ctx, M + 9, B - 22, 12);
    text(ctx, 'DAYTRIPPING · UNTIL NEXT TIME', W - M, B - 13, {size: 2.5, family: 'caps', color: '#f1e6cf', tracking: 1.2, align: 'right'});
  }
  function backStats(ctx, d, p, B) {
    const bk = d.book, s = d.back;
    paper(ctx, p.grain);
    ctx.save(); ctx.strokeStyle = C.line; ctx.lineWidth = .35; ctx.setLineDash([2.2, 1.4]); roundRect(ctx, 6.5, 6.5, W - 13, B - 13 + (H - B), 3); ctx.stroke(); ctx.restore();
    text(ctx, 'THE TRIP IN NUMBERS', W - M, 20, {size: 2.7, family: 'caps', color: C.roseDeep, tracking: 1.1, align: 'right'});
    text(ctx, 'המסע במספרים.', W - M, 33.5, {size: 11, weight: 700, family: 'serif', color: C.blueDeep});
    const items = (s.stats || []).slice(0, 6), cols = items.length > 4 ? 3 : 2, rows = Math.ceil(items.length / cols), cw = CW / cols, rh = 25;
    const tall = Math.max(0, (B - 210) * .2);   // a tall page (a phone's) spreads its parts a little
    let y = 44 + tall;
    ctx.save(); ctx.strokeStyle = C.lineSoft; ctx.lineWidth = .3; ctx.setLineDash([1, 1.2]);
    for (let r = 1; r < rows; r++) { ctx.beginPath(); ctx.moveTo(M, y + r * rh); ctx.lineTo(W - M, y + r * rh); ctx.stroke(); }
    for (let c = 1; c < cols; c++) { ctx.beginPath(); ctx.moveTo(W - M - c * cw, y + 3); ctx.lineTo(W - M - c * cw, y + rows * rh - 3); ctx.stroke(); }
    ctx.restore();
    items.forEach(([v, label], i) => {
      const cx = W - M - cw * (i % cols + .5), cy = y + Math.floor(i / cols) * rh;
      text(ctx, String(v), cx, cy + 13.5, {size: String(v).length > 4 ? 10 : 12.5, weight: 700, style: 'italic', family: 'latin', color: C.roseDeep, align: 'center'});
      text(ctx, label, cx, cy + 20, {size: 3.4, color: C.muted, align: 'center'});
    });
    y += rows * rh + 9 + tall;
    const words = fitLines(backWords(bk), 5, 4, CW - 4, 3, {weight: 700, family: 'serif'}), wordsTop = B - 26 - (words.lines.length - 1) * 6.4;
    const chapters = s.chapters || [];
    if (chapters.length && wordsTop - y > 24) {
      text(ctx, 'הפרקים', W - M, y + 4, {size: 5, weight: 700, family: 'serif', color: C.blueDeep});
      y += 12;
      const fit = Math.max(1, Math.floor((wordsTop - 9 - y) / 7.2) + 1), shown = chapters.length > fit ? fit - 1 : chapters.length;
      chapters.slice(0, shown).forEach((ch, i) => {
        const yy = y + i * 7.2;
        text(ctx, pad2(i + 1), W - M, yy, {size: 3.6, weight: 700, style: 'italic', family: 'latin', color: C.rose, align: 'right'});
        text(ctx, clipTo(ch.title, CW - (ch.date ? 42 : 12), 3.9, {}), W - M - 9, yy, {size: 3.9, color: C.ink, align: 'right'});
        if (ch.date) text(ctx, ch.date, M, yy, {size: 3.2, color: C.muted, align: 'left'});
      });
      if (shown < chapters.length) text(ctx, `ועוד ${chapters.length - shown} פרקים`, W - M - 9, y + shown * 7.2, {size: 3.4, color: C.muted, align: 'right'});
    }
    drawLines(ctx, words, W - M, wordsTop, 6.4, {weight: 700, family: 'serif', color: C.blueDeep, align: 'right'});
    road(ctx, M + 22, W - M, B - 14, C.line);
    camper(ctx, M + 9, B - 15.8, 11);
  }
  function backMosaic(ctx, d, p, B) {
    const bk = d.book, look = clothOf(d.cloth), all = (p.photos || []).filter(Boolean);
    if (!all.length) { backRoad(ctx, d, p, B); return; }
    cloth(ctx, look);
    const n = [12, 9, 6, 4, 2, 1].find(k => k <= all.length), cols = n >= 12 ? 4 : n >= 6 ? 3 : n >= 2 ? 2 : 1, rows = Math.ceil(n / cols);
    const words = fitLines(backWords(bk), 4.4, 3.6, CW - 6, 3, {}), wordsH = linesHeight(words, 5.8);
    const top = 15, bottom = B - 36 - wordsH, gap = 3.4;
    const cell = Math.min((CW + 6 - gap * (cols - 1)) / cols, (bottom - top - gap * (rows - 1)) / rows, 70);
    const gw = cols * cell + (cols - 1) * gap, gh = rows * cell + (rows - 1) * gap, x0 = (W + gw) / 2, y0 = top + Math.max(0, (bottom - top - gh) * .5);
    const r = rng(5);
    all.slice(0, n).forEach((img, i) => {
      const cx = x0 - (i % cols) * (cell + gap) - cell / 2, cy = y0 + Math.floor(i / cols) * (cell + gap) + cell / 2, a = (r() - .5) * 3.2;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a * Math.PI / 180);
      shadowed(ctx, () => { ctx.fillStyle = '#fffdf6'; ctx.fillRect(-cell / 2, -cell / 2, cell, cell); }, 2.2, 1, .38);
      const m = Math.max(1.1, cell * .05);
      ctx.beginPath(); ctx.rect(-cell / 2 + m, -cell / 2 + m, cell - 2 * m, cell - 2 * m); ctx.clip();
      coverFit(ctx, img, -cell / 2 + m, -cell / 2 + m, cell - 2 * m, cell - 2 * m);
      ctx.restore();
    });
    const ty = Math.min(B - 26 - wordsH, y0 + gh + 15);
    text(ctx, 'לא סוף הדרך.', W / 2, ty, {size: 9, weight: 700, family: 'serif', color: look.ink, align: 'center'});
    drawLines(ctx, words, W / 2, ty + 8.5, 5.8, {color: look.soft, align: 'center'});
    road(ctx, M, W - M - 20, B - 10, look.soft);
    camper(ctx, W - M - 8, B - 11.7, 10);
  }
  function backQuote(ctx, d, p, B) {
    const bk = d.book, look = clothOf(d.cloth), q = d.back.quote && d.back.quote.text ? d.back.quote : {text: 'לא צריך שיקרה משהו גדול כדי שיהיה מה לזכור.', who: ''};
    cloth(ctx, look);
    text(ctx, '”', W - M + 3, 58, {size: 54, weight: 700, family: 'latin', color: look.soft, alpha: .32, align: 'right'});
    const body = fitLines(q.text, 9.5, 5.2, CW - 4, 9, {weight: 700, family: 'serif'}), step = body.size * 1.34;
    const words = fitLines(backWords(bk), 4.2, 3.5, CW - 44, 3, {}), wordsH = linesHeight(words, 5.6);
    const art = p.sticker && p.sticker.img ? 30 : 0;
    const top = 50, foot = B - 26 - Math.max(wordsH, art ? art - 6 : 0);
    const blockH = linesHeight(body, step) + (q.who ? 12 : 0);
    let y = top + Math.max(0, (foot - top - blockH) * .42) + body.size * .74;
    y = drawLines(ctx, body, W - M, y, step, {weight: 700, family: 'serif', color: look.ink, align: 'right'});
    if (q.who) text(ctx, '— ' + q.who, W - M, y + 11.5, {size: 4, color: look.soft, align: 'right'});
    if (art) dieCut(ctx, p.sticker, M + 17, B - 30 - art / 2 + 6, art, -8);
    drawLines(ctx, words, W - M, B - 21 - (words.lines.length - 1) * 5.6, 5.6, {color: look.soft, align: 'right'});
    road(ctx, M, W - M - 20, B - 11, look.soft);
    camper(ctx, W - M - 8, B - 12.7, 10);
  }
  function backArt(ctx, d, p, B) {
    const bk = d.book, words = fitLines(backWords(bk), 4.5, 3.7, CW - 4, 3, {});
    ctx.fillStyle = '#232c3b'; ctx.fillRect(0, 0, W, H);
    picture(ctx, p.picture, 0, 0, W, H, .5, .9);
    const y0 = B - (44 + linesHeight(words, 6));
    tornBand(ctx, y0, '#f6efdf', p.grain);
    text(ctx, 'UNTIL NEXT TIME', W - M, y0 + 11, {size: 2.6, family: 'caps', color: C.roseDeep, tracking: 1.1, align: 'right'});
    text(ctx, 'עד הפעם הבאה.', W - M, y0 + 22.5, {size: 9, weight: 700, family: 'serif', color: C.blueDeep});
    drawLines(ctx, words, W - M, y0 + 31.5, 6, {color: C.inkSoft, align: 'right'});
    road(ctx, M + 22, W - M, B - 8.5, C.line);
    camper(ctx, M + 9, B - 10.3, 10);
  }
  const FRONT_DRAW = {art: frontArt, frame: frontFrame, label: frontLabel, map: frontMap, postcard: frontPostcard};
  const BACK_DRAW = {road: backRoad, stats: backStats, mosaic: backMosaic, quote: backQuote, art: backArt};
  function drawCover(ctx, side, d, p, B) {
    if (side === 'back') (BACK_DRAW[d.back.tpl] || backRoad)(ctx, d, p, B);
    else (FRONT_DRAW[d.tpl] || frontArt)(ctx, d, p, B);
  }

  /* The pictures a cover needs, loaded once and kept while the app runs (a cover is redrawn often while it is designed). */
  const coverCache = new Map();
  function cachedPicture(url, side) {
    const key = url + '|' + (side || 0);
    if (!coverCache.has(key)) {
      coverCache.set(key, side ? smallPhoto(url, side) : safeImage(url));
      if (coverCache.size > 48) coverCache.delete(coverCache.keys().next().value);
    }
    return coverCache.get(key);
  }
  async function stickerPicture(s, sheetUrl) {
    if (!s) return null;
    if (s.sprite >= 0) {
      const img = await cachedPicture(sheetUrl);
      if (!img) return null;
      const cw = img.width / 3, chh = img.height / 2;
      return {img, sx: (s.sprite % 3) * cw, sy: Math.floor(s.sprite / 3) * chh, sw: cw, sh: chh};
    }
    const img = s.src ? await cachedPicture(s.src) : null;
    return img ? {img, sx: 0, sy: 0, sw: img.width, sh: img.height} : null;
  }
  /* Everything one side needs. `edge` is the long side of the sheet in pixels, so photos load no larger than needed;
     `sheet` is the size in CSS pixels a map is drawn at, with the sheet's height (sh) and foot (B) in mm. */
  async function coverPictures(d, side, edge, sheet) {
    const a = d.assets || {}, back = side === 'back', tpl = back ? d.back.tpl : d.tpl;
    const want = back ? {picture: tpl === 'art' || tpl === 'road' || tpl === 'mosaic', sticker: tpl === 'quote', photos: tpl === 'mosaic', sprite: tpl === 'road' || tpl === 'mosaic'}
      : {picture: tpl !== 'label', sticker: tpl === 'label' || tpl === 'postcard', map: tpl === 'map', grain: true};
    const pic = d.picture;
    const [picture, sticker, sprite, grain, photos, map] = await Promise.all([
      want.picture && pic && pic.url ? cachedPicture(pic.url, pic.photo ? Math.min(2400, Math.round(edge * 1.1)) : 0) : null,
      want.sticker ? stickerPicture(d.sticker, a.stickers) : null,
      want.sprite || want.sticker ? cachedPicture(a.stickers) : null,
      a.grain ? cachedPicture(a.grain) : null,
      want.photos ? Promise.all((d.back.photos || []).slice(0, 12).map(u => cachedPicture(u, Math.min(900, Math.round(edge * .4))))) : null,
      want.map && d.map ? Promise.resolve().then(() => d.map({width: sheet.width, height: sheet.height, top: (19 + mapCard(d).ch) / sheet.sh, bottom: (sheet.B - (d.book.credit ? 27 : 8)) / sheet.sh})).catch(() => null) : null
    ]);
    return {picture: picture ? {img: picture, fx: pic.fx, fy: pic.fy} : null, sticker, sprite, grain, photos: photos || [], map};
  }
  let fontsWait = null;
  const fontsReady = () => fontsWait || (fontsWait = document.fonts && document.fonts.load
    ? Promise.all([document.fonts.load('400 16px "DT Sans"', 'אבג'), document.fonts.load('700 16px "DT Sans"', 'אבג'), document.fonts.load('700 16px "DT Serif"', 'אבג')]).catch(() => {})
    : Promise.resolve());

  /* A cover for the screen: `width` and `height` in CSS pixels; `safe` pixels at the foot are left for the page's buttons. */
  async function renderCover(side, d, {width, height, dpr = 1, safe = 0} = {}) {
    await fontsReady();
    const sw = 148, sh = sw * height / width, u = width * dpr / sw;
    const p = await coverPictures(d, side, Math.max(width, height) * dpr, {width, height, sh, B: sh - safe * sw / width});
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * dpr)); canvas.height = Math.max(1, Math.round(height * dpr));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    withSheet(sw, sh, u, () => { ctx.scale(U, U); drawCover(ctx, side, d, p, H - safe * sw / width); });
    return canvas;
  }

  /* ───────────── The printed sizes ─────────────
     The design is laid out on a sheet 148 mm wide, the A5 page. An A4 book is the same design drawn larger (the two
     sizes share one shape), so the preview and both sizes all show the same book. */
  const FORMATS = {a5: {w: 148, h: 210, name: 'A5', sheet: [297, 210]}, a4: {w: 210, h: 297, name: 'A4', sheet: [420, 297]}};   // sheet: the paper a booklet prints on (A4, A3)
  const BLEED = 3, SLUG = 10, MARK = 5, PT = 72 / 25.4;   // true mm: what a print shop trims away, the margin that carries the crop marks, a mark's length
  function geometry(print) {
    const p = print || {}, format = FORMATS[p.format] ? p.format : 'a5', f = FORMATS[format], booklet = p.mode === 'booklet';
    return {format, name: f.name, w: f.w, h: f.h, sheet: f.sheet, sheetH: 148 * f.h / f.w, booklet, bleed: !booklet && !!p.bleed, white: p.paper === 'white'};
  }
  /* For as long as a book is laid out and drawn: its sheet and its paper, put back as they were when it is done. */
  async function onSheet(g, fn) {
    const keep = {W, H, CW, U, PX_W, PX_H, WHITE};
    W = 148; H = g.sheetH; CW = W - 2 * M; WHITE = g.white;
    try { return await fn(); } finally { ({W, H, CW, U, PX_W, PX_H, WHITE} = keep); }
  }

  /* ───────────── Rendering ───────────── */
  /* One page, `pxW` pixels wide. White paper leaves out the tint and the grain, which is what costs ink at home. */
  function renderPage(page, total, assets, pxW) {
    const u = pxW / W, canvas = document.createElement('canvas');
    canvas.width = pxW; canvas.height = Math.round(H * u);
    const ctx = canvas.getContext('2d');
    withSheet(W, H, u, () => {
      ctx.scale(U, U);
      ctx.imageSmoothingQuality = 'high';
      const grain = WHITE ? null : assets.grain;
      if (page.bg === 'paper') paper(ctx, grain, WHITE ? '#ffffff' : C.paper);
      else if (page.bg === 'cookbook') paper(ctx, grain, WHITE ? '#ffffff' : C.cookbook);
      page.draws.forEach(fn => { ctx.save(); fn(ctx); ctx.restore(); });
      if ((page.bg === 'paper' || page.bg === 'cookbook') && !page.opts.bare) { frame(ctx); footer(ctx, page, total, page.section); }
    });
    return canvas;
  }
  /* Bleed: the drawn page with its outer edge mirrored outwards, so a print shop's trim never leaves a white line. */
  function withBleed(src, b) {
    const w = src.width, h = src.height, out = document.createElement('canvas');
    out.width = w + 2 * b; out.height = h + 2 * b;
    const ctx = out.getContext('2d');
    ctx.drawImage(src, b, b);
    const put = (tx, ty, fx, fy, sx, sy, sw, sh) => { ctx.setTransform(fx, 0, 0, fy, tx, ty); ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh); };
    put(b, b, -1, 1, 0, 0, b, h); put(2 * b + w, b, -1, 1, w - b, 0, b, h);             // the two sides
    put(b, b, 1, -1, 0, 0, w, b); put(b, 2 * b + h, 1, -1, 0, h - b, w, b);             // the top and the foot
    put(b, b, -1, -1, 0, 0, b, b); put(2 * b + w, b, -1, -1, w - b, 0, b, b);           // the corners
    put(b, 2 * b + h, -1, -1, 0, h - b, b, b); put(2 * b + w, 2 * b + h, -1, -1, w - b, h - b, b, b);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return out;
  }
  const toJPEG = canvas => new Promise((resolve, reject) => canvas.toBlob(b => b ? b.arrayBuffer().then(buf => resolve(new Uint8Array(buf))) : reject(new Error('jpeg')), 'image/jpeg', .9));

  /* A booklet: the pages two by two on sheets twice as wide, in the order that reads as the book once the sheets are
     printed on both sides, folded in the middle and stapled. A Hebrew book opens to the right, so the front cover is
     the left half of the outer sheet. n is a multiple of 4; each side is [left, right], pages counted from 1. */
  function impose(n) {
    const sides = [];
    for (let k = 0; k < n / 4; k++) sides.push([2 * k + 1, n - 2 * k], [n - 2 * k - 1, 2 * k + 2]);
    return sides;
  }

  /* ───────────── A minimal PDF writer ─────────────
     `images` are the drawn pages (JPEG bytes and their size in pixels). Each sheet of the file has a size in points and
     the pictures placed on it; for a print shop also the trim and bleed boxes, with crop marks outside them. */
  function pdf(images, sheets, title) {
    const enc = new TextEncoder(), chunks = [], offsets = [];
    let size = 0;
    const push = part => { const b = typeof part === 'string' ? enc.encode(part) : part; chunks.push(b); size += b.length; };
    const begin = n => { offsets[n] = size; push(`${n} 0 obj\n`); };
    const num = v => String(Math.round(v * 100) / 100);
    const box = (x, y, w, h) => `[${num(x)} ${num(y)} ${num(x + w)} ${num(y + h)}]`;
    const utf16 = s => { let h = 'FEFF'; for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0'); return `<${h}>`; };
    push('%PDF-1.4\n'); push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    const firstImage = 4, firstSheet = firstImage + images.length;
    begin(1); push(`<< /Type /Catalog /Pages 2 0 R /Lang (he-IL) /ViewerPreferences << /Direction /R2L >> >>\nendobj\n`);
    begin(2); push(`<< /Type /Pages /Count ${sheets.length} /Kids [${sheets.map((_, i) => `${firstSheet + i * 2} 0 R`).join(' ')}] >>\nendobj\n`);
    begin(3); push(`<< /Title ${utf16(title)} /Creator (Daytripping) /Producer (Daytripping booklet) >>\nendobj\n`);
    images.forEach((im, i) => {
      begin(firstImage + i);
      push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n`);
      push(im.jpeg); push('\nendstream\nendobj\n');
    });
    sheets.forEach((s, i) => {
      const page = firstSheet + i * 2, content = page + 1;
      let stream = s.place.map(p => `q ${num(p.w)} 0 0 ${num(p.h)} ${num(p.x)} ${num(p.y)} cm /Im${p.img} Do Q`).join('\n'), boxes = '';
      if (s.trim) {
        const t = s.trim, b = s.bleed, len = MARK * PT, lines = [];
        boxes = ` /BleedBox ${box(t.x - b, t.y - b, t.w + 2 * b, t.h + 2 * b)} /TrimBox ${box(t.x, t.y, t.w, t.h)}`;
        for (const [x, dx] of [[t.x, -1], [t.x + t.w, 1]]) for (const [y, dy] of [[t.y, -1], [t.y + t.h, 1]]) {
          lines.push(`${num(x + dx * b)} ${num(y)} m ${num(x + dx * (b + len))} ${num(y)} l`, `${num(x)} ${num(y + dy * b)} m ${num(x)} ${num(y + dy * (b + len))} l`);
        }
        stream += `\nq 0 0 0 RG 0.3 w\n${lines.join('\n')}\nS Q`;
      }
      begin(page); push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(s.w)} ${num(s.h)}]${boxes} /Resources << /XObject << ${s.place.map(p => `/Im${p.img} ${firstImage + p.img} 0 R`).join(' ')} >> /ProcSet [/PDF /ImageC] >> /Contents ${content} 0 R >>\nendobj\n`);
      begin(content); push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);
    });
    const total = firstSheet + sheets.length * 2, xref = size;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let n = 1; n < total; n++) push(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, {type: 'application/pdf'});
  }

  /* ───────────── Laying out a book ─────────────
     Loads what the book needs, each picture no larger than it will be drawn on a page `pxW` pixels wide, and lays the
     book out page by page: cover, contents, our places, the chapters (map, album pages, moments), the food, room for
     more, back. Runs on the book's sheet (onSheet). */
  async function compose(content, pxW, stop, report) {
    report(0, 1, 'טוענים את האיורים');
    await fontsReady();
    const [journey, kitchen, stickers, grain] = await Promise.all([safeImage(content.assets.journey), safeImage(content.assets.kitchen), safeImage(content.assets.stickers), safeImage(content.assets.grain)]);
    const perMm = pxW / W, pxH = Math.round(H * perMm);
    const boardImages = new Map(), boardItems = content.chapters.flatMap(c => c.pages.flat());
    // each photo comes in at the size it is printed, so a book of hundreds of photos never holds them all at full size
    for (const it of boardItems) {
      stop();
      if (it.kind === 'sticker' && it.src && !boardImages.has(it.src)) boardImages.set(it.src, await safeImage(it.src));
      else if (it.kind === 'photo' && !boardImages.has(it.url)) boardImages.set(it.url, await smallPhoto(it.url, Math.max(160, Math.min(2000, Math.round((it.w || .5) * BOARD_W * perMm * 1.15)))));
    }
    for (const d of content.dishes) { stop(); if (d.img && !boardImages.has(d.img)) boardImages.set(d.img, await smallPhoto(d.img, Math.max(200, Math.round(90 * perMm)))); }
    stop();
    report(0, 1, 'מכינים את הכריכות');
    const cover = content.cover || {tpl: 'art', book: content.book, back: {tpl: 'road'}, picture: {url: content.assets.journey}, assets: content.assets};
    // a map on the cover is framed for the A5 page in every size and preview, so it shows the same places everywhere
    const sheet = {width: 583, height: Math.round(583 * H / W), sh: H, B: H};
    const [front, back] = await Promise.all([coverPictures(cover, 'front', pxH, sheet), coverPictures(cover, 'back', pxH, sheet)]);
    const assets = {journey, kitchen, stickers, grain, cover, front, back};
    stop();

    report(0, 1, 'מצלמים את המפות');
    let mapCanvas = null;
    if (content.map) { try { mapCanvas = await content.map(); } catch { mapCanvas = null; } }
    const openerMaps = [];
    for (const ch of content.chapters) {
      stop();
      let canvas = null;
      if (ch.opener && ch.opener.map) { try { canvas = await ch.opener.map(); } catch { canvas = null; } }
      openerMaps.push(canvas);
    }
    stop();

    const L = Layout(assets), starts = {};
    const mark = key => { starts[key] = L.pages.length + 1; };
    buildCover(L);
    buildContents(L, content, starts);
    if (content.places.length) { mark('places'); buildPlaces(L, content, mapCanvas); }
    content.chapters.forEach((ch, i) => { mark('ch' + i); if (ch.opener) buildOpener(L, ch, openerMaps[i]); buildChapter(L, ch, boardImages, assets); });
    if (content.dishes.length) { mark('food'); buildFoodCover(L, content); content.dishes.forEach((d, i) => buildDish(L, d, i, boardImages)); }
    for (let n = 0; (L.pages.length + 1) % 4; n++) buildNotesPage(L, assets, n);
    buildBack(L);
    return {pages: L.pages, assets};
  }
  const stopper = signal => () => { if (signal && signal.aborted) throw Object.assign(new Error('aborted'), {aborted: true}); };

  /* ───────────── The whole export ─────────────
     content.print = {format: 'a5'|'a4', mode: 'pages'|'booklet', bleed, paper: 'warm'|'white'}:
     pages, one book page to a page of the file (with bleed and crop marks for a print shop), or a booklet to print
     at home on sheets twice as wide (A4 for an A5 book). */
  async function exportBooklet(content, {onProgress, signal} = {}) {
    const g = geometry(content.print), stop = stopper(signal), report = (step, total, label) => onProgress && onProgress({step, total, label});
    return onSheet(g, async () => {
      const pxW = Math.round(g.w / 25.4 * DPI), bpx = g.bleed ? Math.round(BLEED / 25.4 * DPI) : 0;
      const {pages, assets} = await compose(content, pxW, stop, report);
      const total = pages.length, images = [];
      for (let i = 0; i < total; i++) {
        stop();
        report(i, total, `עמוד ${i + 1} מתוך ${total}`);
        await new Promise(r => setTimeout(r, 0));      // let the progress bar paint
        let canvas = renderPage(pages[i], total, assets, pxW);
        if (bpx) { const bled = withBleed(canvas, bpx); canvas.width = canvas.height = 1; canvas = bled; }
        images.push({jpeg: await toJPEG(canvas), w: canvas.width, h: canvas.height});
        canvas.width = canvas.height = 1;
      }
      report(total, total, 'מרכיבים את קובץ ה־PDF');
      await new Promise(r => setTimeout(r, 0));
      const pw = g.w * PT, ph = g.h * PT;
      let sheets;
      if (g.booklet) {
        // the true paper size, the pages meeting at its middle: where the sheet is folded
        const sw = g.sheet[0] * PT, sh = g.sheet[1] * PT, y = (sh - ph) / 2;
        sheets = impose(total).map(([left, right]) => ({w: sw, h: sh, place: [{img: left - 1, x: sw / 2 - pw, y, w: pw, h: ph}, {img: right - 1, x: sw / 2, y, w: pw, h: ph}]}));
      }
      else if (bpx) {
        const b = bpx / DPI * 25.4 * PT, s = SLUG * PT;   // the bleed as drawn (whole pixels), in points
        sheets = images.map((_, i) => ({w: pw + 2 * s, h: ph + 2 * s, place: [{img: i, x: s - b, y: s - b, w: pw + 2 * b, h: ph + 2 * b}], trim: {x: s, y: s, w: pw, h: ph}, bleed: b}));
      } else sheets = images.map((_, i) => ({w: pw, h: ph, place: [{img: i, x: 0, y: 0, w: pw, h: ph}]}));
      return pdf(images, sheets, content.title);
    });
  }

  /* ───────────── The preview ─────────────
     The book as it will print, small: one JPEG per page, in reading order, `width` pixels wide. */
  async function previewBook(content, {onProgress, signal, width = 360} = {}) {
    const g = geometry(content.print), stop = stopper(signal), report = (step, total, label) => onProgress && onProgress({step, total, label});
    return onSheet(g, async () => {
      const {pages, assets} = await compose(content, width, stop, report);
      const total = pages.length, out = [];
      for (let i = 0; i < total; i++) {
        stop();
        report(i, total, `עמוד ${i + 1} מתוך ${total}`);
        await new Promise(r => setTimeout(r, 0));
        const canvas = renderPage(pages[i], total, assets, width);
        out.push(await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .86)));
        canvas.width = canvas.height = 1;
      }
      return {pages: out, format: g.format, name: g.name, size: {w: g.w, h: g.h}, booklet: g.booklet, sheets: g.booklet ? total / 4 : total};
    });
  }

  window.DaytrippingBooklet = Object.freeze({
    export: exportBooklet, preview: previewBook, impose, cover: renderCover,
    FORMATS: Object.entries(FORMATS).map(([id, f]) => ({id, name: f.name, w: f.w, h: f.h})),
    CLOTHS: Object.entries(CLOTHS).map(([id, c]) => ({id, name: c.name, base: c.base, ink: c.ink, light: !!c.light})),
    FRONTS: Object.entries(FRONTS).map(([id, name]) => ({id, name})),
    BACKS: Object.entries(BACKS).map(([id, name]) => ({id, name}))
  });
}());
