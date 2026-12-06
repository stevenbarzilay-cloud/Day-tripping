/* Daytripping — the printed book. No dependencies.

   Turns a book's content (its cover, chapters and their album pages, moments, places and the food we ate) into a
   designed A5 booklet and a real PDF file. Every page is drawn on a canvas, so the look is the same on every device
   and does not depend on a print dialog. The PDF holds one picture per page (text is not selectable): that is the
   price of keeping the exact design and Hebrew lettering anywhere.

     DaytrippingBooklet.export(content, {onProgress, signal}) -> Promise<Blob>   (application/pdf)

   Everything is laid out in millimetres on an A5 page (148 × 210). */
(function () {
  'use strict';

  const W = 148, H = 210, M = 14, CW = W - 2 * M;
  const DPI = 200, PX_W = Math.round(W / 25.4 * DPI), PX_H = Math.round(H / 25.4 * DPI);
  const U = PX_W / W;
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

  function buildCover(L, content) {
    L.start('COVER', null, {bg: 'cover'});
    const a = L.assets, bk = content.book;
    const latin = !hasHebrew(bk.title), words = String(bk.title).split(' ');
    const title = latin
      ? fitLines(bk.title.length <= 28 && words.length > 1 ? words[0] + '\n' + words.slice(1).join(' ') : bk.title, 25, 12, CW, 3, {weight: 700, style: 'italic', family: 'latin'})
      : fitLines(bk.title, 16, 9, CW, 3, {weight: 700, family: 'serif'});
    const head = fitLines(bk.sub || '', 11.5, 7, CW, 3, {weight: 700, family: 'serif'});
    L.draw(ctx => {
      ctx.fillStyle = '#232c3b'; ctx.fillRect(0, 0, W, H);
      if (a.journey) coverFit(ctx, a.journey, 0, 0, W, H, .5, .45);
      let g = ctx.createLinearGradient(0, 0, 0, 78); g.addColorStop(0, 'rgba(16,22,36,.72)'); g.addColorStop(1, 'rgba(16,22,36,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 78);
      g = ctx.createLinearGradient(0, H - 92, 0, H); g.addColorStop(0, 'rgba(16,22,36,0)'); g.addColorStop(1, 'rgba(16,22,36,.86)');
      ctx.fillStyle = g; ctx.fillRect(0, H - 92, W, 92);
      if (bk.eyebrow) text(ctx, bk.eyebrow, W - M, 20, {size: 2.9, family: 'caps', color: '#f1e6cf', tracking: 1.3, align: 'right'});
      title.lines.forEach((l, i) => latin
        ? text(ctx, l, W - M, 40 + i * title.size * .8, {size: title.size, weight: 700, style: 'italic', family: 'latin', color: C.ivory, align: 'right'})
        : text(ctx, l, W - M, 36 + i * title.size * 1.18, {size: title.size, weight: 700, family: 'serif', color: C.ivory}));
      // a rubber-stamp circle
      ctx.save(); ctx.translate(M + 13, 33); ctx.rotate(-12 * Math.PI / 180);
      ctx.strokeStyle = 'rgba(251,246,232,.9)'; ctx.fillStyle = 'rgba(251,246,232,.9)'; ctx.lineWidth = .7;
      ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = .35; ctx.beginPath(); ctx.arc(0, 0, 10.6, 0, Math.PI * 2); ctx.stroke();
      text(ctx, 'VOLUME', 0, -1.2, {size: 3.1, family: 'caps', color: C.ivory, tracking: 1, align: 'center'});
      text(ctx, bk.volume || 'ONE', 0, 3.6, {size: bk.volume && bk.volume.length > 4 ? 3.6 : 4.6, weight: 700, style: 'italic', family: 'latin', color: C.ivory, align: 'center'});
      ctx.restore();
      const step = head.size * 1.09, top = H - 37.5 - (head.lines.length - 1) * step;
      head.lines.forEach((l, i) => text(ctx, l, W - M, top + i * step, {size: head.size, weight: 700, family: 'serif', color: C.ivory}));
      if (bk.credit) text(ctx, bk.credit, W - M, H - 18, {size: 3.9, color: '#f1e6cf'});
      ctx.save(); ctx.strokeStyle = 'rgba(241,230,207,.55)'; ctx.lineWidth = .35; ctx.setLineDash([1.2, 1.4]);
      ctx.beginPath(); ctx.moveTo(M, H - 12.5); ctx.lineTo(W - M - 20, H - 12.5); ctx.stroke(); ctx.restore();
      camper(ctx, W - M - 8, H - 14.2, 11);
    });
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
      const cols = r.ingredients.length > 8 ? 2 : 1, colW = (CW - (cols - 1) * 6) / cols;
      for (let i = 0; i < r.ingredients.length; i += cols) {
        L.room(6.4);
        const y = L.page.y;
        for (let c = 0; c < cols && i + c < r.ingredients.length; c++) {
          const x = W - M - c * (colW + 6);
          let t = r.ingredients[i + c];
          L.draw(ctx => {
            font(ctx, 4); ctx.direction = hasHebrew(t) ? 'rtl' : 'ltr';
            while (t.length > 3 && ctx.measureText(t).width > colW - 6) t = t.slice(0, -2) + '…';
            text(ctx, '•', x - 1, y, {size: 4, color: C.roseDeep, align: 'right'});
            text(ctx, t, x - 5, y, {size: 4});
          });
        }
        L.page.y += 6.4;
      }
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
      if (a.grain) { ctx.save(); ctx.beginPath(); ctx.rect(X0, Y0, BOARD_W, BOARD_H); ctx.clip(); ctx.globalAlpha = .35; for (let y = Y0; y < Y0 + BOARD_H; y += 12) for (let x = X0; x < X0 + BOARD_W; x += 12) ctx.drawImage(a.grain, x, y, 12, 12); ctx.restore(); }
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

  function buildBack(L, a, content) {
    const bk = content.book, words = (bk.back || ((bk.volumeHe ? 'כרך ' + bk.volumeHe + '.' : 'עוד כרך.') + '\nעוד הרבה דפים למלא.')).split('\n').filter(Boolean).slice(0, 3);
    L.start('THE END', null, {bg: 'back'});
    L.draw(ctx => {
      ctx.fillStyle = '#2d3a4e'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffffff0d';
      for (let y = 0; y < H; y += 1.1) ctx.fillRect(0, y, W, .25);
      if (a.journey) { ctx.save(); ctx.globalAlpha = .2; coverFit(ctx, a.journey, 0, 0, W, H, .5, .4); ctx.restore(); }
      sticker(ctx, a.stickers, 5, W / 2, 78, 70, -5);
      text(ctx, 'לא סוף הדרך.', W / 2, 128, {size: 13, weight: 700, family: 'serif', color: C.ivory, align: 'center'});
      words.forEach((l, i) => text(ctx, l.length > 44 ? l.slice(0, 42) + '…' : l, W / 2, 142 + i * 7, {size: 5, color: '#f1e6cf', align: 'center'}));
      ctx.save(); ctx.strokeStyle = 'rgba(241,230,207,.55)'; ctx.lineWidth = .35; ctx.setLineDash([1.2, 1.4]);
      ctx.beginPath(); ctx.moveTo(M, H - 20); ctx.lineTo(W - M, H - 20); ctx.stroke(); ctx.restore();
      camper(ctx, M + 9, H - 22, 12);
      text(ctx, 'DAYTRIPPING · UNTIL NEXT TIME', W - M, H - 13, {size: 2.5, family: 'caps', color: '#f1e6cf', tracking: 1.2, align: 'right'});
    });
  }

  /* ───────────── Rendering ───────────── */
  function renderPage(page, total, assets) {
    const canvas = document.createElement('canvas');
    canvas.width = PX_W; canvas.height = PX_H;
    const ctx = canvas.getContext('2d');
    ctx.scale(U, U);
    ctx.imageSmoothingQuality = 'high';
    if (page.bg === 'paper') paper(ctx, assets.grain);
    else if (page.bg === 'cookbook') paper(ctx, assets.grain, C.cookbook);
    page.draws.forEach(fn => { ctx.save(); fn(ctx); ctx.restore(); });
    if ((page.bg === 'paper' || page.bg === 'cookbook') && !page.opts.bare) { frame(ctx); footer(ctx, page, total, page.section); }
    return canvas;
  }
  const toJPEG = canvas => new Promise((resolve, reject) => canvas.toBlob(b => b ? b.arrayBuffer().then(buf => resolve(new Uint8Array(buf))) : reject(new Error('jpeg')), 'image/jpeg', .9));

  /* ───────────── A minimal PDF writer: one JPEG per A5 page ───────────── */
  function pdf(jpegs, title) {
    const enc = new TextEncoder(), chunks = [], offsets = [];
    let size = 0;
    const push = part => { const b = typeof part === 'string' ? enc.encode(part) : part; chunks.push(b); size += b.length; };
    const begin = n => { offsets[n] = size; push(`${n} 0 obj\n`); };
    const PT_W = 419.53, PT_H = 595.28;
    const utf16 = s => { let h = 'FEFF'; for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0'); return `<${h}>`; };
    push('%PDF-1.4\n'); push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    const count = jpegs.length, first = 4;
    begin(1); push(`<< /Type /Catalog /Pages 2 0 R /Lang (he-IL) /ViewerPreferences << /Direction /R2L >> >>\nendobj\n`);
    begin(2); push(`<< /Type /Pages /Count ${count} /Kids [${jpegs.map((_, i) => `${first + i * 3} 0 R`).join(' ')}] >>\nendobj\n`);
    begin(3); push(`<< /Title ${utf16(title)} /Creator (Daytripping) /Producer (Daytripping booklet) >>\nendobj\n`);
    jpegs.forEach((j, i) => {
      const page = first + i * 3, content = page + 1, image = page + 2;
      begin(page); push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PT_W} ${PT_H}] /Resources << /XObject << /Im0 ${image} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${content} 0 R >>\nendobj\n`);
      const stream = `q ${PT_W} 0 0 ${PT_H} 0 0 cm /Im0 Do Q`;
      begin(content); push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);
      begin(image); push(`<< /Type /XObject /Subtype /Image /Width ${PX_W} /Height ${PX_H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`);
      push(j); push('\nendstream\nendobj\n');
    });
    const total = first + count * 3, xref = size;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let n = 1; n < total; n++) push(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, {type: 'application/pdf'});
  }

  /* ───────────── The whole export ───────────── */
  async function exportBooklet(content, {onProgress, signal} = {}) {
    const stop = () => { if (signal && signal.aborted) throw Object.assign(new Error('aborted'), {aborted: true}); };
    const report = (step, total, label) => onProgress && onProgress({step, total, label});
    report(0, 1, 'טוענים את האיורים');
    if (document.fonts && document.fonts.load) {
      try { await Promise.all([document.fonts.load('400 16px "DT Sans"', 'אבג'), document.fonts.load('700 16px "DT Sans"', 'אבג'), document.fonts.load('700 16px "DT Serif"', 'אבג')]); } catch { /* the fallback fonts still read fine */ }
    }
    const [journey, kitchen, stickers, grain] = await Promise.all([safeImage(content.assets.journey), safeImage(content.assets.kitchen), safeImage(content.assets.stickers), safeImage(content.assets.grain)]);
    const boardImages = new Map(), boardItems = content.chapters.flatMap(c => c.pages.flat());
    // the largest photo on a booklet page is ~100 mm (800 px at 200 dpi); many photos get smaller copies to spare memory
    const photoSide = boardItems.filter(it => it.kind === 'photo').length > 12 ? 800 : 1100;
    for (const it of boardItems) {
      stop();
      if (it.kind === 'sticker' && it.src && !boardImages.has(it.src)) boardImages.set(it.src, await safeImage(it.src));
      else if (it.kind === 'photo' && !boardImages.has(it.url)) boardImages.set(it.url, await smallPhoto(it.url, photoSide));
    }
    for (const d of content.dishes) { stop(); if (d.img && !boardImages.has(d.img)) boardImages.set(d.img, await smallPhoto(d.img, 1000)); }
    const assets = {journey, kitchen, stickers, grain};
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

    // layout: cover, contents, our places, the chapters (album pages and moments), the food, room for more, back
    const L = Layout(assets), starts = {};
    const mark = key => { starts[key] = L.pages.length + 1; };
    buildCover(L, content);
    buildContents(L, content, starts);
    if (content.places.length) { mark('places'); buildPlaces(L, content, mapCanvas); }
    content.chapters.forEach((ch, i) => { mark('ch' + i); if (ch.opener) buildOpener(L, ch, openerMaps[i]); buildChapter(L, ch, boardImages, assets); });
    if (content.dishes.length) { mark('food'); buildFoodCover(L, content); content.dishes.forEach((d, i) => buildDish(L, d, i, boardImages)); }
    for (let n = 0; (L.pages.length + 1) % 4; n++) buildNotesPage(L, assets, n);
    buildBack(L, assets, content);

    const total = L.pages.length, jpegs = [];
    for (let i = 0; i < total; i++) {
      stop();
      report(i, total, `עמוד ${i + 1} מתוך ${total}`);
      await new Promise(r => setTimeout(r, 0));      // let the progress bar paint
      const canvas = renderPage(L.pages[i], total, assets);
      jpegs.push(await toJPEG(canvas));
      canvas.width = canvas.height = 1;
    }
    report(total, total, 'מרכיבים את קובץ ה־PDF');
    await new Promise(r => setTimeout(r, 0));
    return pdf(jpegs, content.title);
  }

  window.DaytrippingBooklet = Object.freeze({export: exportBooklet, pageSize: {width: W, height: H}});
}());
