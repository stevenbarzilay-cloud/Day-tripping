/* Daytripping / Book edition 7
   The whole app is the book. Data stays in the browser. The map, route, place search and nearby
   suggestions use free OpenStreetMap services (geo.js / map.js) and degrade honestly when offline.
   Structure: state → page renderers → turning (buttons, bookmarks, keys, swipe) → dialogs/photos → events. */
(() => {
  'use strict';
  const root = document.getElementById('daytripping');
  if (!root) return;
  const $ = id => root.querySelector('#' + id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  const PAGE_COUNT = 20, LAST = PAGE_COUNT - 1;
  const STORAGE_KEY = 'daytripping-book-v5'; // unchanged so existing local data keeps working
  const BOOK_VERSION = '2.1';
  const assets = {journey:'assets/journey.webp', kitchen:'assets/kitchen.webp'};
  const days = ['שישי','שבת','ראשון'];
  const chapters = [
    {name:'הטיול', start:0}, {name:'רשימות', start:2}, {name:'מסלול', start:4}, {name:'מתכונים', start:6},
    {name:'יומן', start:12}, {name:'תמונות', start:14}, {name:'האלבום', start:16}
  ];
  const stickerNames = ['קפה בדרך','בין הטיפות','חום בבקתה','חומוס בצהריים','רגע בעדשה','עוד דרך קטנה'];
  const positions = ['0% 0%','50% 0%','100% 0%','0% 100%','50% 100%','100% 100%'];
  /* Sticker catalog. Volume 1 is one sprite sheet (6 stickers); volume 2 is 12 separate transparent pictures.
     Placed stickers refer to a sticker by id, never by position, so the catalog can grow without moving anyone's page. */
  const stickerGroups = [{id:'all', name:'הכול'}, {id:'family', name:'המשפחה'}, {id:'journey', name:'מהדרך'}];
  const pack2 = [
    ["dt-v2-steve-coffee", "01-steve-coffee", "family", "סטיב, קפה ולדרך", "סטיב עם ספל קפה ותיק קטן לדרך", 2.509],
    ["dt-v2-roni-map", "02-roni-map", "family", "רוני על המפה", "רוני עם משקפיים עגולים וזקן מלא קורא מפה", 2.526],
    ["dt-v2-ruth-puddle", "03-ruth-puddle", "family", "רות בשלולית", "רות במעיל גשם צהוב ומגפיים אדומים משחקת בשלולית", 1.321],
    ["dt-v2-family-umbrella", "04-family-umbrella", "family", "שלושתנו מתחת למטרייה", "סטיב, רוני ורות הולכים יחד מתחת למטרייה", 1.401],
    ["dt-v2-steve-ruth-pancakes", "05-steve-ruth-pancakes", "family", "מכינים פנקייק יחד", "סטיב ורות מערבבים בלילת פנקייק בקערה", 1.154],
    ["dt-v2-roni-ruth-story", "06-roni-ruth-story", "family", "סיפור עם רוני", "רוני ורות קוראים ספר יחד מתחת לשמיכה", 1.212],
    ["dt-v2-weekend-suitcase", "07-weekend-suitcase", "journey", "מזוודה לסוף שבוע", "מזוודת נסיעות בצבע חרדל עם רצועות ושמיכה מגולגלת", 0.704],
    ["dt-v2-cocoa-for-three", "08-cocoa-for-three", "journey", "שוקו לשלושה", "שני ספלי שוקו וספל קטן לפעוטה עם אדים ומרשמלו", 0.764],
    ["dt-v2-mushroom-pasta", "09-mushroom-pasta", "journey", "פסטה בבקתה", "סיר פסטה עם פטריות ושום וכף עץ", 0.992],
    ["dt-v2-rain-boots", "10-rain-boots", "journey", "גדולים וקטנים בגשם", "מגפי גשם בצבע חרדל ליד מגפיים אדומים קטנים", 1.118],
    ["dt-v2-mountain-matchbox", "11-mountain-matchbox", "journey", "מזכרת קטנה מהדרך", "קופסת גפרורים עם איור כביש מתפתל וברושים", 0.656],
    ["dt-v2-little-art-kit", "12-little-art-kit", "journey", "יוצרים בצימר", "מחברת ציור פתוחה, צבעים ומספריים ליצירה", 0.982]
  ];
  const stickerCatalog = [
    ...stickerNames.map((label, i) => ({id:'dt-v1-' + i, label, alt:label, group:'journey', sprite:positions[i], ratio:1, index:i})),
    ...pack2.map(([id, file, group, label, alt, ratio]) => ({id, label, alt, group, src:'assets/stickers2/' + file + '.webp', ratio}))
  ];
  const stickerById = Object.fromEntries(stickerCatalog.map(s => [s.id, s]));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const hashOf = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
  const uid = () => globalThis.crypto?.randomUUID?.() || 'dt-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const makeItems = (arr, done = false) => arr.map(text => ({id:uid(), text, done}));

  /* ───────────── State ───────────── */
  /* The album pages are boards: every item has a centre (x, y as fractions of the board), a width (fraction of the board
     width), a tilt, and a stacking order. Stickers are items; so are photos, journal notes, free text and list cards. */
  const BOARD_KINDS = ['sticker', 'photo', 'note', 'text', 'list'];
  const tiltFor = id => (Math.abs(hashOf(id)) % 15) - 7;
  function stickerWidth(ref) { const s = stickerById[ref]; return clamp(.30 / Math.sqrt(s ? s.ratio : 1), .16, .34); }
  function stickerRow(refs) {
    return refs.map((ref, k) => { const id = uid(); return {id, kind:'sticker', ref, x:refs.length === 1 ? .5 : .24 + .52 * k / (refs.length - 1), y:.82, w:stickerWidth(ref), r:tiltFor(id), z:k + 1}; });
  }
  /* A day of the album is a few pages. A page has a look: 'collage', 'grid' (a mosaic), 'hero' (one leading photo)
     lays its photos out by itself; 'free' leaves them where the family puts them. `touched` marks a page whose photos
     were moved by hand: it stops rearranging itself until the family asks for it again. `per` is how many photos a page
     takes before the next one opens, `plan` the look new pages get ('mix' takes turns). */
  const PAGE_STYLES = ['collage', 'grid', 'hero', 'free'], PAGE_PLANS = ['mix', 'collage', 'grid', 'hero'], MIX = ['hero', 'collage', 'grid'];
  const DEFAULT_PER = 4;
  const styleFor = (plan, index) => plan === 'mix' ? MIX[index % MIX.length] : (PAGE_STYLES.includes(plan) ? plan : 'collage');
  const newPage = (style, items = []) => ({id:uid(), items, style, touched:false, v:0});
  /* n photos over pages of at most `per`, as evenly as possible: 22 by 4 is 4,4,4,4,3,3, never a lonely last one. */
  const evenSizes = (n, per) => { const pages = Math.max(1, Math.ceil(n / per)), base = Math.floor(n / pages), extra = n % pages; return Array.from({length:pages}, (_, i) => base + (i < extra ? 1 : 0)); };
  const freshDay = items => ({pages:[newPage(styleFor('mix', 0), items)], seen:[], per:DEFAULT_PER, plan:'mix'});
  const boardFromOldStickers = old => Object.fromEntries(Object.entries(old || {}).map(([day, idx]) => [day, freshDay(stickerRow((Array.isArray(idx) ? idx : []).map(i => 'dt-v1-' + i).filter(r => stickerById[r])))]));
  const cleanItems = list => (Array.isArray(list) ? list : [])
    .filter(it => it && typeof it.id === 'string' && BOARD_KINDS.includes(it.kind) && [it.x, it.y, it.w].every(Number.isFinite) && (it.kind !== 'sticker' || stickerById[it.ref]))
    .map(it => {
      const out = {...it, x:clamp(it.x, 0, 1), y:clamp(it.y, 0, 1), w:clamp(it.w, .08, .95), r:Number(it.r) || 0, z:Number(it.z) || 1};
      if (it.kind === 'photo') {
        out.a = Number.isFinite(it.a) ? clamp(it.a, .4, 2.5) : .8;            // 2.0 framed every photo 4:5
        out.frame = it.frame === 'thin' ? 'thin' : 'pol';
        out.tape = [1, 2, 3].includes(it.tape) ? it.tape : 0;
      }
      return out;
    });
  /* Up to 2.0 a day had one page. One that holds more photos than a page takes (22 on Friday, piled on each other)
     is spread over pages of `per`, laid out as soon as the photos are loaded; a lighter one keeps its arrangement. */
  function splitOldPage(items, per, plan) {
    const pics = items.filter(it => it.kind === 'photo'), rest = items.filter(it => it.kind !== 'photo');
    if (pics.length <= per) return [{...newPage(styleFor(plan, 0), items), touched:pics.length > 0}];
    let k = 0;
    return evenSizes(pics.length, per).map((size, i) => ({...newPage(styleFor(plan, i), [...(i ? [] : rest), ...pics.slice(k, k += size)]), dirty:true}));
  }
  function cleanBoard(raw) {
    const out = {};
    for (const [day, b] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
      const per = clamp(Math.round(Number(b?.per)) || DEFAULT_PER, 1, 6), plan = PAGE_PLANS.includes(b?.plan) ? b.plan : 'mix';
      let pages = Array.isArray(b?.pages)
        ? b.pages.filter(pg => pg && typeof pg === 'object').map(pg => ({id:typeof pg.id === 'string' ? pg.id : uid(), items:cleanItems(pg.items),
            style:PAGE_STYLES.includes(pg.style) ? pg.style : 'collage', touched:!!pg.touched, v:Math.max(0, Math.round(Number(pg.v)) || 0), ...(pg.dirty ? {dirty:true} : {})}))
        : splitOldPage(cleanItems(b?.items), per, plan);
      if (!pages.length) pages = [newPage(styleFor(plan, 0))];
      out[day] = {pages, seen:Array.isArray(b?.seen) ? b.seen.filter(x => typeof x === 'string') : [], per, plan};
    }
    return out;
  }
  const fresh = {
    version:5,
    lists:{
      pack:[...makeItems(['תחתונים','גרביים','חולצות','גופיות','סווטשירטים','בגדים לנונה','הפתעות וחטיפים','בירות','מגבונים','כלי אוכל וישבנון','פיג׳מות','מוצצים','שמיכי'], true),
            ...makeItems(['דברי רחצה','עוד מוצצים','אביזרי שיער','בובות וספרים','אייפד','סטרימר','מטענים','מגבות','טמפונים'])],
      morning:makeItems(['מעילים ומטריות','מים לנו ולרות','תיק הכלבה לאיציק']),
      pharmacy:makeItems(['נובימול','בדיקת הריון']),
      grocery:makeItems(['חלב','סקוויזים','פסטה','פטריות','שמנת','שום','חמאה','גבינה קשה צמחונית','לחם','אבוקדו','עגבניות','מלפפון','קמח','ביצים','אבקת אפייה','קקאו','שוקולד'])
    },
    stops:[
      {id:uid(), name:'יוצאים מגבעתיים', note:'מים, מעילים וכל הדברים של הבוקר', lat:32.0714, lon:34.8100},
      {id:uid(), name:'אצל איציק', note:'משאירים את הכלבה בידיים טובות'},   // a private address: the family marks it on the map themselves
      {id:uid(), name:'חומוס ברמת ישי', note:'עוצרים לארוחת צהריים', lat:32.7040, lon:35.1690},
      {id:uid(), name:'הצימר בקלע אלון', note:'פורקים, מכינים קפה ומתחילים לנוח', lat:33.1319, lon:35.6864}
    ],
    stage:0, prefs:{pharmacy:true, grocery:true, fuel:true, breaks:true, food:false, outdoors:true, play:false, sights:false, toilets:false, live:false}, detour:10, radius:5,
    notes:[], draft:{text:'', day:'שישי', type:'רגע קטן'}, albumDay:'שישי', albumAt:{},
    board:boardFromOldStickers({'שישי':[5], 'שבת':[1,0], 'ראשון':[2]}), servings:{0:2,1:2,2:2,3:2}, ingredientChecks:{}, quiet:false,
    cursor:0 // the page the reader was last on; the book reopens there
  };
  let state = structuredClone(fresh), storageAvailable = true;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && saved.version === 5 && saved.lists && saved.stops?.length && Array.isArray(saved.notes)) {
      state = {...fresh, ...saved, lists:{...fresh.lists, ...saved.lists}, prefs:{...fresh.prefs, ...saved.prefs},
        draft:{...fresh.draft, ...saved.draft}, servings:{...fresh.servings, ...saved.servings}};
      // Older saves kept stickers as a list of sprite positions per day; they become movable items on the day's board.
      state.board = cleanBoard(saved.board || boardFromOldStickers(saved.stickers));
      // which page of each day the album was open at
      state.albumAt = Object.fromEntries(Object.entries(saved.albumAt && typeof saved.albumAt === 'object' ? saved.albumAt : {}).filter(([, i]) => Number.isInteger(i) && i >= 0));
      delete state.stickers;
      // Older saves had no ids or coordinates: give the well-known sample stops their places, leave the rest to be marked on the map.
      const known = Object.fromEntries(fresh.stops.filter(x => Number.isFinite(x.lat)).map(x => [x.name, x]));
      state.stops = state.stops.map(x => {
        const out = {id:x.id || uid(), name:String(x.name || 'תחנה'), note:String(x.note || '')};
        if (Number.isFinite(x.lat) && Number.isFinite(x.lon)) { out.lat = x.lat; out.lon = x.lon; }
        else if (known[x.name]) { out.lat = known[x.name].lat; out.lon = known[x.name].lon; }
        return out;
      });
      state.stage = Math.min(Math.max(0, Number(state.stage) || 0), state.stops.length - 1);
    }
  } catch { storageAvailable = false; }

  /* Same query as the CSS: two pages only when there is room for a real spread. */
  const spreadQuery = matchMedia('(min-width:900px) and (min-height:560px) and (min-aspect-ratio:5/4)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clampPage = n => Math.max(0, Math.min(LAST, Number(n) || 0));
  let single = !spreadQuery.matches;
  let cursor = clampPage(state.cursor);
  let busy = false, pending = null, layoutDirty = false, exporting = null, lastPdfUrl = '';
  let packGroup = 'pack', shoppingGroup = 'grocery', recipeMode = {}, photos = [];
  let currentSpread = null, announceTimer, dbPromise = null, dialogReturn = null, suppressClickUntil = 0;

  const recipes = [
    {title:'פסטה שמנת,<br>שום ופטריות.', titlePlain:'פסטה שמנת, שום ופטריות', when:'שישי בערב', time:'25 דקות',
      ingredients:[['פסטה',250,'גרם'],['פטריות',250,'גרם'],['שמנת לבישול',200,'מ״ל','שמנת'],['שום',2,'שיניים'],['חמאה',20,'גרם'],['גבינה קשה צמחונית',40,'גרם']],
      method:['מרתיחים מים עם מלח ומבשלים את הפסטה. שומרים חצי כוס ממי הבישול.','פורסים את הפטריות וצורבים בחמאה במחבת רחבה. מוסיפים שום קצוץ ומערבבים כחצי דקה.','מוסיפים שמנת ומבשלים בעדינות 3–4 דקות. מצרפים פסטה וגבינה, ומדללים במעט ממי הבישול לפי הצורך.'],
      tip:'המצרכים ל־2 סועדים. אפשר לשנות כמויות כאן למעלה.'},
    {title:'לחם שום.<br>סלט של חופשה.', titlePlain:'לחם שום וסלט אבוקדו', when:'לצד ארוחת ערב', time:'15 דקות',
      ingredients:[['לחם',4,'פרוסות'],['שום',1,'שן'],['חמאה',20,'גרם'],['אבוקדו',1,'יחידה'],['עגבניות',2,'יחידות'],['מלפפון',1,'יחידה']],
      method:['מערבבים חמאה רכה עם שום כתוש. מורחים על הלחם וקולים במחבת משני הצדדים.','חותכים אבוקדו, עגבניות ומלפפון לקוביות. מערבבים ומתבלים במלח, שמן זית ומעט לימון אם הבאתם.'],
      tip:'מתאים למחבת — אין צורך בתנור.'},
    {title:'בוקר איטי.<br>פנקייקים חמים.', titlePlain:'פנקייקים של בוקר', when:'שבת בבוקר', time:'20 דקות',
      ingredients:[['קמח',1,'כוס'],['חלב',0.75,'כוס'],['ביצים',1,'יחידה'],['אבקת אפייה',1,'כפית'],['חמאה',20,'גרם']],
      method:['מערבבים בקערה קמח ואבקת אפייה. מוסיפים ביצה וחלב, וטורפים רק עד שהבלילה אחידה.','מחממים מחבת על אש בינונית ומשמנים במעט חמאה. יוצקים עיגולים קטנים.','כשהשוליים מתייצבים ומופיעות בועות, הופכים לעוד דקה בערך. מגישים עם מה שאוהבים.'],
      tip:'הכמויות כאן מכינות כ־8 פנקייקים קטנים.'},
    {title:'גשם בחלון.<br>שוקו בספלים.', titlePlain:'שוקו של יום גשום', when:'שבת אחר הצהריים', time:'10 דקות',
      ingredients:[['חלב',400,'מ״ל'],['קקאו',2,'כפיות'],['שוקולד',40,'גרם']],
      method:['מערבבים בסיר קטן את הקקאו עם מעט חלב, כדי לפתוח את הגושים.','מוסיפים את שאר החלב ואת השוקולד ומחממים בעדינות תוך ערבוב.','מוזגים לספלים. מניחים לכוס של רות להתקרר לפני שמגישים.'],
      tip:'אפשר להוסיף קינמון אם יש במזוודה.'}
  ];

  const saveText = () => storageAvailable ? 'הרשימות והפתקים נשמרים במכשיר הזה' : 'השמירה חסומה כאן · השינויים זמניים עד סגירת הדף';
  function save() {
    const was = storageAvailable;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); storageAvailable = true; } catch { storageAvailable = false; }
    refreshSaveState();
    if (was && !storageAvailable) announce('השמירה חסומה בדפדפן הזה. השינויים יישארו רק עד סגירת הדף.');
  }
  function refreshSaveState() {
    root.classList.toggle('dt-no-storage', !storageAvailable);
    root.querySelectorAll('[data-save-state]').forEach(el => { el.textContent = saveText(); });
  }
  const rememberPosition = () => { state.cursor = cursor; save(); };
  const motionAllowed = () => !state.quiet && !reduced.matches && !!window.DaytrippingPaper;

  function announce(message) {
    const el = $('dt-announcement');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { el.classList.remove('show'); announceTimer = setTimeout(() => { el.textContent = ''; }, 300); }, 4800);
  }

  /* ───────────── Page renderers ───────────── */
  const button = (label, action, style = '') => `<button type="button" class="dt-button ${style}" data-action="${action}">${label}</button>`;
  const sticker = (index, extra = '') => `<span class="dt-sticker ${extra}" role="img" aria-label="${stickerNames[index]}" style="background-position:${positions[index]}"></span>`;
  const eyebrow = s => `<span class="dt-eyebrow">${s}</span>`;
  const chevron = {
    prev:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
    next:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>'
  };
  /* The turn controls live inside the page, on the outer foot corners. */
  function turnButton(kind, n) {
    const next = kind === 'next', disabled = next ? n >= LAST : n <= 0;
    return `<button type="button" class="dt-turn dt-turn-${kind}" data-action="${kind}" aria-label="${next ? 'לעמוד הבא' : 'לעמוד הקודם'}"${disabled ? ' disabled' : ''}>${next ? 'הבא' + chevron.next : chevron.prev + 'הקודם'}</button>`;
  }
  function folio(n, label) {
    const left = !single && n % 2 === 1;
    const prevBtn = single || !left ? turnButton('prev', n) : '';
    const nextBtn = single || left ? turnButton('next', n) : '';
    return `<div class="dt-page-folio ${left ? 'dt-folio-left' : ''}">${prevBtn}<span class="dt-folio-mid"><span class="dt-folio-label">DAYTRIPPING · ${label}</span><span class="dt-folio-num">${String(n + 1).padStart(2, '0')}<span class="dt-folio-of"> / ${PAGE_COUNT}</span></span><span class="dt-folio-warn">השמירה חסומה</span></span>${nextBtn}</div>`;
  }
  const wrap = (n, content, kind = '', label = 'THE LITTLE GETAWAY') =>
    `<article class="dt-page ${kind}" data-page="${n}" aria-label="עמוד ${n + 1}"><div class="dt-page-inner">${content}</div>${folio(n, label)}</article>`;
  const selectDays = (value, attrs = '') => `<select ${attrs}>${days.map(d => `<option ${d === value ? 'selected' : ''}>${d}</option>`).join('')}</select>`;
  const swipeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M14 7l5 5-5 5"/></svg>';

  function listRows(key) {
    return state.lists[key].map(item => `<label class="dt-check-row ${item.done ? 'completed' : ''}"><input type="checkbox" data-list="${key}" data-item="${item.id}" ${item.done ? 'checked' : ''}><span class="dt-check-text">${esc(item.text)}</span><span class="dt-complete-label">${item.done ? (key === 'grocery' || key === 'pharmacy' ? 'נקנה' : 'מוכן') : 'להשלים'}</span></label>`).join('');
  }
  function listPage(n, key) {
    const buying = n === 3, groups = buying ? [['grocery','סופר'],['pharmacy','סופר־פארם']] : [['pack','אריזה'],['morning','בבוקר']];
    const arr = state.lists[key], done = arr.filter(x => x.done).length;
    return wrap(n, eyebrow(buying ? 'THE SHOPPING PAGES' : 'BEFORE WE GO') +
      `<h2>${buying ? 'עוד כמה דברים<br>בדרך.' : 'אורזים את<br>הדברים הקטנים.'}</h2>
       <div class="dt-small">סימון משלים פריט; ביטול הסימון מחזיר אותו לרשימה.</div>
       <div class="dt-controls dt-list-tabs">${groups.map(([k, t]) => `<button type="button" data-action="listgroup:${k}" aria-pressed="${key === k}">${t}</button>`).join('')}</div>
       <div class="dt-progress-row"><span>${groups.find(x => x[0] === key)[1]}</span><span>${done} מתוך ${arr.length}</span></div>
       <div class="dt-progress" role="progressbar" aria-label="השלמת הרשימה" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${arr.length}"><span style="width:${done / (arr.length || 1) * 100}%"></span></div>
       <div class="dt-page-content">${listRows(key)}</div>
       <form class="dt-inline-form" data-form="item" data-list="${key}"><input type="text" name="text" aria-label="פריט חדש" placeholder="להוסיף עוד משהו…" required maxlength="200"><button class="dt-button secondary" type="submit">הוספה</button></form>`,
      '', buying ? 'SHOPPING' : 'PACKING');
  }
  function recipePage(n, index) {
    const r = recipes[index], amount = state.servings[index] || 2, mode = recipeMode[index] || 'ingredients';
    const ingr = r.ingredients.map(([name, qty, unit], j) => `<label class="dt-ingredient-row"><input type="checkbox" data-ingredient="${index}:${j}" ${state.ingredientChecks[index + ':' + j] ? 'checked' : ''}><span>${name}</span><b>${Number((qty * amount / 2).toFixed(2))} ${unit}</b></label>`).join('');
    const method = `<ol class="dt-method">${r.method.map(x => `<li>${x}</li>`).join('')}</ol><p class="dt-small">${r.tip}</p>`;
    return wrap(n,
      `<div class="dt-recipe-head">${eyebrow('THE CABIN COOKBOOK / ' + String(index + 1).padStart(2, '0'))}<h2>${r.title}</h2>
         <div class="dt-recipe-meta"><span>${r.when} · ${r.time}</span><div class="dt-serving"><span>${amount} מנות</span><button type="button" data-action="serving:${index}:-2" aria-label="פחות מנות" ${amount === 2 ? 'disabled' : ''}>−</button><button type="button" data-action="serving:${index}:2" aria-label="יותר מנות" ${amount === 8 ? 'disabled' : ''}>+</button></div></div></div>
       <div class="dt-recipe-tabs"><button type="button" data-action="recipeview:${index}:ingredients" aria-pressed="${mode === 'ingredients'}">מצרכים</button><button type="button" data-action="recipeview:${index}:method" aria-pressed="${mode === 'method'}">איך מכינים</button></div>
       <div class="dt-page-content">${mode === 'ingredients' ? ingr : method}</div>
       <div class="dt-recipe-foot">${button('מצרכים לקניות', 'recipebuy:' + index)}${button(index < 3 ? 'המתכון הבא' : 'לתוכן המתכונים', 'goto:' + (index < 3 ? n + 1 : 11), 'secondary')}</div>`,
      '', 'RECIPE ' + (index + 1));
  }
  /* A map is an empty frame in the markup; mountMaps() brings it to life once the page is on screen.
     While a page turns in, the frame holds the last picture of that map so the sheet is never blank. */
  function mapSlot(key, cls) {
    let url = '';
    if (window.DaytrippingMap) {
      url = DaytrippingMap.still(key);
      if (!url && currentSpread) {
        const probe = document.createElement('div');
        probe.className = 'dt-map ' + cls; probe.style.visibility = 'hidden';
        const host = currentSpread.querySelector('.dt-page-inner');
        if (host) {
          host.appendChild(probe);
          const r = probe.getBoundingClientRect();
          host.removeChild(probe);
          if (r.width > 40 && r.height > 40) url = DaytrippingMap.renderStill(key, mapData(key), r.width, r.height);
        }
      }
    }
    return `<div class="dt-map ${cls}" data-map="${key}">${url ? `<img class="dt-map-still" src="${url}" alt="">` : ''}</div>`;
  }
  const usIcon = '<svg class="dt-us-icon" viewBox="-17 -17 34 26" role="img" aria-label="אנחנו"><path d="M7 -7V-15" stroke="#33363f" stroke-width="1.2"/><path d="M7 -15L14.5 -12.8L7 -10.4Z" fill="#86484a"/><rect x="-15" y="-8" width="30" height="15" rx="5" fill="#3a4d66"/><path d="M-15 0V-3a5 5 0 0 1 5-5H10a5 5 0 0 1 5 5V0Z" fill="#fbf6e8"/><rect x="-15" y="1.4" width="30" height="1.6" fill="#86484a"/><rect x="-15" y="-8" width="30" height="15" rx="5" fill="none" stroke="#33363f" stroke-width="1.2"/><g fill="#8fa5b9" stroke="#33363f" stroke-width="1"><rect x="-12" y="-6.3" width="5.2" height="4.6" rx="1"/><rect x="-5.6" y="-6.3" width="5.2" height="4.6" rx="1"/><rect x="1" y="-6.3" width="5.2" height="4.6" rx="1"/><rect x="7.6" y="-6.3" width="5.2" height="4.6" rx="1"/></g><circle cx="-8.5" cy="7.2" r="3.6" fill="#33363f"/><circle cx="-8.5" cy="7.2" r="1.3" fill="#fbf6e8"/><circle cx="8.5" cy="7.2" r="3.6" fill="#33363f"/><circle cx="8.5" cy="7.2" r="1.3" fill="#fbf6e8"/></svg>';
  const icons = {
    up:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14l6-6 6 6"/></svg>',
    down:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10l6 6 6-6"/></svg>',
    edit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19l1-4L16 5l3 3L9 18z"/></svg>',
    locate:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/></svg>'
  };
  const catIcon = {pharmacy:'+', grocery:'◌', fuel:'◆', breaks:'☕', food:'✻', outdoors:'✿', play:'★', sights:'✦', toilets:'WC', search:'⌕'};
  const NEAR_CHOICES = [['pharmacy','בתי מרקחת'],['grocery','סופר ומכולת'],['fuel','דלק'],['breaks','קפה ומאפה'],['food','אוכל'],['outdoors','גני שעשועים ותצפיות'],['play','פעילות מקורה'],['sights','אטרקציות'],['toilets','שירותים']];

  function stopRow(s, i, selected) {
    const here = i === state.stage;
    const bits = [here ? 'אנחנו כאן' : i < state.stage ? 'כבר עברנו' : '', Geo.placed(s) ? '' : 'עוד לא סומנה במפה', s.note].filter(Boolean).map(esc).join(' · ');
    return `<li class="dt-stop ${here ? 'active' : ''} ${selected === s.id ? 'selected' : ''} ${Geo.placed(s) ? '' : 'unplaced'}" data-stop="${s.id}">
      <button type="button" class="dt-stop-main" data-action="stop:${s.id}"><span class="dt-route-n">${String(i + 1).padStart(2, '0')}</span><span class="dt-stop-text"><strong>${here ? usIcon : ''}${esc(s.name)}</strong><span class="dt-small">${bits}</span></span></button>
      <span class="dt-stop-tools" ${selected === s.id ? '' : 'hidden'}>
        <button type="button" data-action="stopedit:${s.id}" aria-label="עריכת התחנה: ${esc(s.name)}">${icons.edit}עריכה</button>
        <button type="button" data-action="stopup:${s.id}" aria-label="להקדים: ${esc(s.name)}" ${i === 0 ? 'disabled' : ''}>${icons.up}הקדמה</button>
        <button type="button" data-action="stopdown:${s.id}" aria-label="לדחות: ${esc(s.name)}" ${i === state.stops.length - 1 ? 'disabled' : ''}>${icons.down}דחייה</button>
      </span>
      <div class="dt-leg" data-leg="${s.id}">${legText(s.id)}</div>
    </li>`;
  }
  function searchBlock() {
    const r = search;
    return `<form class="dt-inline-form dt-search" data-form="search" role="search"><input type="search" name="text" value="${esc(r.q)}" placeholder="חיפוש יעד: עיר, מקום או כתובת" aria-label="חיפוש יעד להוספה למסלול" maxlength="150" required data-search-input><button class="dt-button secondary" type="submit" ${r.status === 'busy' ? 'disabled' : ''}>חיפוש</button></form>
      ${r.status === 'busy' ? '<p class="dt-small" role="status">מחפשים…</p>' : ''}
      ${r.status === 'error' ? '<p class="dt-small dt-warn">לא הצלחנו להתחבר לשירות החיפוש. אפשר לסמן את המקום ישירות במפה.</p>' : ''}
      ${r.status === 'done' && !r.results.length ? '<p class="dt-small">לא נמצאו תוצאות. נסו שם אחר, או סמנו את המקום במפה.</p>' : ''}
      ${r.results.map((x, i) => `<div class="dt-result ${selectedId === 'r' + i ? 'selected' : ''}" data-result="r${i}"><div class="dt-result-text"><strong>${esc(x.name)}</strong><div class="dt-small">${esc(x.detail.slice(0, 100))}</div></div><div class="dt-result-tools"><button type="button" data-action="resultshow:${i}">במפה</button><button type="button" data-action="resultadd:${i}">הוספה</button></div></div>`).join('')}`;
  }
  function routePage(n) {
    return wrap(n, `<div class="dt-route-head">${eyebrow('FROM HOME TO SOMEWHERE GOOD')}<h2>כל עצירה<br>היא חלק מהסיפור.</h2></div>
       ${mapSlot('route', 'dt-map-route')}
       <div class="dt-page-content"><p class="dt-route-summary" data-route-summary>${routeSummaryHTML()}</p><div class="dt-live-slot" data-live-status>${liveHTML()}</div><p class="dt-small dt-hint">נגעו בתחנה כדי לערוך אותה, להזיז או להסיר. בתחנה שנבחרה אפשר גם לגרור את הסימון במפה.</p><ol class="dt-stops">${state.stops.map((s, i) => stopRow(s, i, selectedId)).join('')}</ol>
         <div class="dt-addstop"><h3>להוסיף יעד</h3>${searchBlock()}
           <div class="dt-controls"><button type="button" class="dt-button secondary" data-action="addplace">סימון במפה</button></div>
           <p class="dt-small">שירותי המפה, המסלול והחיפוש הם של OpenStreetMap. משהו לא עובד? <button type="button" class="dt-link" data-action="syscheck">בדיקת מערכת</button></p></div></div>
       <div class="dt-controls">${button(state.stage === state.stops.length - 1 ? 'חזרה לתחילת המסלול' : 'הגענו לתחנה הבאה', 'advance')}${button('מה יש לידנו', 'goto:5', 'secondary')}</div>`, 'dt-route-page', 'THE ROUTE');
  }

  /* What the "we are here" card says: the stop we are at, what comes next, and what the lists still hold. */
  function adviceCard() {
    const cur = state.stops[state.stage], next = state.stops[state.stage + 1];
    const missing = k => state.lists[k].filter(x => !x.done);
    const lines = [];
    let title = state.stage === 0 ? 'לפני שהדרך מתחילה.' : state.stage === state.stops.length - 1 ? 'הגענו. אפשר להאט.' : 'ממשיכים בנחת.';
    lines.push(`<b>אנחנו:</b> ${usIcon} ${esc(cur.name)}`);
    if (next) {
      const leg = legFor(state.stage);
      lines.push(`<b>הבאה:</b> ${esc(next.name)}${leg ? ` · ${leg}` : ''}`);
    } else lines.push('המסלול הסתיים. פותחים מתכון, מוזגים משהו חם ושומרים רגע אחד מהיום.');
    if (state.prefs.pharmacy && missing('pharmacy').length) lines.push('עדיין חסר מבית המרקחת: ' + esc(missing('pharmacy').map(x => x.text).join(', ')) + '.');
    if (state.prefs.grocery && missing('grocery').length) lines.push(`ברשימת הסופר נשארו ${missing('grocery').length} פריטים.`);
    return `<div class="dt-alert-card"><strong>${title}</strong>${lines.map(l => `<p>${l}</p>`).join('')}</div>`;
  }
  const sourceText = src => src === 'nominatim' ? 'מתוך OpenStreetMap (בחיפוש החלופי)' : 'מתוך OpenStreetMap';
  function suggestBlock() {
    const sg = suggest, cats = wantedCats();
    const stale = sg.status === 'done' && sg.sig !== suggestSig();
    let body = '';
    if (sg.status === 'busy') body = `<p class="dt-small dt-busy" role="status" data-suggest-status>${esc(sg.step || 'מחפשים…')}</p>`;
    else if (sg.status === 'error') body = `<p class="dt-small dt-warn">${sg.error === 'nolocation' ? 'לא הצלחנו לדעת איפה אנחנו, ואין תחנה מסומנת להתחיל ממנה. אפשר לאשר מיקום או לסמן תחנה במפה.' : 'לא הצלחנו להתחבר לשירותי המקומות כרגע, גם לא לשרתים החלופיים. אפשר לנסות שוב בעוד רגע.'}</p>`;
    else if (sg.status === 'done') {
      const o = sg.origin;
      const from = sg.mode === 'now' && o ? `<p class="dt-small dt-near-from">לפי ${esc(o.label)}${o.accuracy ? ` (דיוק ${Geo.km(o.accuracy)})` : ''}${o.fallback ? ' · המיקום שלנו לא היה זמין' : ''} · ${sourceText(sg.source)}${sg.cached ? ` · <b>תוצאות שמורות מלפני ${Geo.minutes((Date.now() - sg.at) / 1000)}</b>, כי אין חיבור כרגע` : ''}</p>`
        : `<p class="dt-small dt-near-from">לאורך המסלול שעוד לפנינו · ${sourceText(sg.source)}</p>`;
      body = from + (stale ? '<p class="dt-small dt-warn">הבחירות השתנו מאז החיפוש. לחצו שוב על החיפוש כדי לרענן.</p>' : '') +
        (sg.items.length ? cats.map(c => {
          const list = sg.items.filter(x => x.cat === c);
          return list.length ? `<h3>${Geo.CATEGORIES[c].label}</h3>${list.map(suggestCard).join('')}` : '';
        }).join('') : `<p class="dt-small">לא נמצאו מקומות מתאימים${sg.mode === 'now' ? ' בטווח הזה. אפשר להגדיל את המרחק או לבחור עוד סוגים.' : ' בטווח הזה. אפשר להגדיל את הסטייה או לבחור עוד סוגים.'}</p>`) +
        '<p class="dt-small">המקומות ושעות הפתיחה באים ממפת OpenStreetMap הפתוחה ועלולים להיות לא מעודכנים. שווה להתקשר לפני שמגיעים.</p>';
    }
    return `<div class="dt-controls dt-near-actions"><button type="button" class="dt-button" data-action="nearnow" ${sg.status === 'busy' || !cats.length ? 'disabled' : ''}>מה יש לידנו עכשיו</button><button type="button" class="dt-button secondary" data-action="suggest" ${sg.status === 'busy' || !cats.length ? 'disabled' : ''}>לאורך המסלול</button></div>${body}`;
  }
  function suggestCard(x) {
    const now = suggest.mode === 'now', open = x.hours ? Geo.openNow(x.hours) : null, links = Geo.navLinks(x.lat, x.lon);
    const where = now ? `${Geo.km(x.off)} ${suggest.origin && suggest.origin.fallback ? 'מהתחנה' : 'מאיתנו'}` : `${x.along < 500 ? 'כבר כאן, בתחילת הקטע' : 'בעוד ' + Geo.km(x.along) + ' בדרך'} · ${Geo.km(x.off)} מהמסלול (כ־${Math.max(1, Math.ceil(2 * x.off / 11.1 / 60))} דק׳ סטייה)`;
    const badge = open === true ? '<span class="dt-open yes">פתוח עכשיו</span>' : open === false ? '<span class="dt-open no">סגור עכשיו</span>' : '';
    const more = [x.address, x.hours ? 'שעות: ' + x.hours : ''].filter(Boolean).map(esc).join(' · ');
    const phone = x.phone ? x.phone.replace(/[^\d+]/g, '') : '';
    return `<article class="dt-suggest ${selectedId === x.id ? 'selected' : ''} ${x.added ? 'added' : ''}" data-suggest="${esc(x.id)}">
      <span class="dt-suggest-icon" data-cat="${x.cat}" aria-hidden="true">${catIcon[x.cat] || '•'}</span>
      <div class="dt-suggest-text"><strong>${esc(x.name)}</strong>${badge}<div class="dt-small">${[x.kind && x.kind !== x.name ? x.kind : '', where].filter(Boolean).map(esc).join(' · ')}</div>${more ? `<div class="dt-small dt-suggest-more">${more}</div>` : ''}</div>
      <div class="dt-result-tools">
        <a class="dt-navlink" href="${links.waze}" target="_blank" rel="noopener" data-nav="${links.wazeApp}" aria-label="ניווט עם Waze אל ${esc(x.name)}">Waze</a><a class="dt-navlink" href="${links.google}" target="_blank" rel="noopener" data-nav="${links.googleApp}" aria-label="ניווט במפות Google אל ${esc(x.name)}">מפות</a>${phone ? `<a class="dt-navlink" href="tel:${esc(phone)}" aria-label="חיוג אל ${esc(x.name)}">חיוג</a>` : ''}
        <button type="button" data-action="suggestshow:${esc(x.id)}">במפה</button><button type="button" data-action="suggestadd:${esc(x.id)}" ${x.added ? 'disabled' : ''}>${x.added ? 'נוסף ✓' : 'לתחנה'}</button>
      </div>
    </article>`;
  }
  function alertsPage(n) {
    return wrap(n, `<div class="dt-route-head">${eyebrow('GOOD TIMING / LITTLE DETOURS')}<h2>כשזה מתאים<br>לדרך שלנו.</h2></div>
       ${mapSlot('suggest', 'dt-map-suggest')}
       <div class="dt-page-content">${adviceCard()}
         <div class="dt-live-slot" data-live-status>${liveHTML()}</div>
         <h3>מה מחפשים?</h3><div class="dt-chips-grid">${NEAR_CHOICES.map(([k, l]) => `<label class="dt-preference dt-chip"><input type="checkbox" data-pref="${k}" ${state.prefs[k] ? 'checked' : ''}>${l}</label>`).join('')}</div>
         <label class="dt-field"><span>כמה רחוק מאיתנו · <b>${state.radius} ק״מ</b></span><input type="range" min="1" max="25" step="1" value="${state.radius}" data-radius aria-label="מרחק החיפוש בקילומטרים"></label>
         <label class="dt-field"><span>סטייה מהמסלול · <b>${state.detour} דקות</b></span><input type="range" min="5" max="30" step="5" value="${state.detour}" data-detour aria-label="סטייה רצויה מהמסלול בדקות"></label>
         <div data-suggest-block>${suggestBlock()}</div>
         ${button('לרשימת הקניות', 'goto:3', 'secondary')}</div>`, 'dt-route-page', 'ON THE WAY');
  }
  function notesPage(n) {
    return wrap(n, eyebrow('THE LITTLE THINGS') +
      `<h2>רק רגע.<br>כדאי לזכור אותו.</h2><p class="dt-lede">משפט של רות, משהו שראינו, או סתם תחושה של חופשה.</p>
       <div class="dt-page-content"><form data-form="note" id="dt-note-form">
         <label class="dt-field"><span>מתי זה היה?</span>${selectDays(state.draft.day, 'name="day"')}</label>
         <label class="dt-field"><span>איזה מין רגע?</span><select name="type">${['רגע קטן','משפט של רות','משהו מצחיק','לזכור'].map(t => `<option ${state.draft.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
         <label class="dt-field"><span>הסיפור שלנו</span><textarea name="text" maxlength="8000" required placeholder="רגע קטן מהיום…">${esc(state.draft.text)}</textarea></label>
         <div class="dt-controls"><button class="dt-button accent" type="submit">שמירה ביומן ובאלבום</button></div></form>
         <p class="dt-small">גם טיוטה נשמרת כשעוברים לפרק אחר.</p><p class="dt-hand-note">לא צריך שיקרה משהו גדול<br>כדי שיהיה מה לזכור.</p></div>`, '', 'FIELD NOTES');
  }
  function notesListPage(n) {
    return wrap(n, eyebrow('COLLECTED MOMENTS') +
      `<h2>מהדרך,<br>במילים שלנו.</h2><p class="dt-small">${state.notes.length === 1 ? 'רגע אחד ביומן' : state.notes.length + ' רגעים ביומן'}</p>
       <div class="dt-page-content">${state.notes.length ? state.notes.slice().reverse().map(note => `<article class="dt-note"><span class="dt-small">${esc(note.day)} · ${esc(note.type)}</span><p>${esc(note.text)}</p><button type="button" class="dt-link" data-action="deletenote:${note.id}">מחיקת הפתק</button></article>`).join('') : `<div class="dt-empty"><span class="dt-empty-mark">“</span>עוד לא כתבנו כאן.<br>העמוד מחכה למילים שלכם.</div>`}</div>
       <div class="dt-controls">${button('כתיבת רגע', 'goto:12', 'secondary')}${button('לראות באלבום', 'goto:17', 'secondary')}</div>`, '', 'OUR WORDS');
  }
  function uploadPage(n) {
    return wrap(n, eyebrow('BRING YOUR OWN MEMORIES') +
      `<h2>התמונות שלכם.<br>הספר שלכם.</h2><p class="dt-lede">הוסיפו תמונות מהטלפון, והן ייכנסו לפרק המתאים באלבום.</p>
       <div class="dt-page-content"><label class="dt-field"><span>מאיזה יום התמונות?</span>${selectDays(state.albumDay, 'id="dt-upload-day" data-upload-day')}</label>
         ${photoButtons(state.albumDay, 'page')}
         <p class="dt-small dt-photo-status" role="status" data-photo-status></p>
         <p class="dt-small">${nativePhotos() ? 'התמונות נשמרות באפליקציה בטלפון הזה, מוקטנות ובלי פרטי המיקום שהמצלמה מוסיפה. התמונות המקוריות נשארות בגלריה.' : 'התמונות נשמרות בדפדפן הזה, מוקטנות ובלי פרטי המיקום שהמצלמה מוסיפה. התמונות המקוריות נשארות בגלריה.'}</p>
         <div class="dt-controls">${button('לכל התמונות', 'goto:15', 'secondary')}</div><div class="dt-line"></div>
         <span class="dt-eyebrow">EVERY FRAME, A LITTLE STORY</span><p class="dt-hand-note">גם התמונה הלא מושלמת<br>יכולה להיות האהובה ביותר.</p></div>`, '', 'PHOTO INBOX');
  }
  function galleryPage(n) {
    return wrap(n, eyebrow('THE CONTACT SHEET') +
      `<h2>מה שראינו<br>בדרך.</h2><p class="dt-small">${photos.length === 1 ? 'תמונה אחת שנבחרה מהמכשיר' : photos.length + ' תמונות שנבחרו מהמכשיר'}</p>
       <div class="dt-page-content"><div class="dt-photo-grid">${photos.map(p => `<figure><button type="button" data-action="zoom:${p.id}" aria-label="הגדלת תמונה מיום ${esc(p.day)}"><img src="${p.url}" alt="תמונה שלכם מיום ${esc(p.day)}"></button><figcaption><span>${esc(p.day)}${p.persisted === false ? ' · זמנית' : ' · נשמרה'}</span><button type="button" data-action="deletephoto:${p.id}">הסרת התמונה</button></figcaption></figure>`).join('')}</div>
         ${photos.length ? '' : `<div class="dt-empty"><span class="dt-empty-mark">02</span>כאן יופיעו התמונות שתבחרו.<br>האיורים בספר הם חלק מהעיצוב; הזיכרונות יהיו שלכם.</div>`}</div>
       <div class="dt-controls">${button('הוספת תמונות', 'goto:14', 'secondary')}${button('לאלבום', 'goto:17')}</div>`, '', 'PHOTOGRAPHS');
  }
  /* ───────────── The album: a board you arrange ───────────── */
  const listNames = {pack:'אריזה', morning:'בבוקר', grocery:'סופר', pharmacy:'סופר־פארם'};
  const textStyles = {note:'פתק על הדף', tag:'תווית', plain:'כתב ישר על הנייר'};
  /* ── the pages of a day ── */
  const Layout = window.DaytrippingLayout;
  const STYLE_NAMES = {collage:'קולאז׳', grid:'פסיפס', hero:'תמונה מובילה', free:'חופשי', mix:'מתחלף'};
  const STYLE_HINTS = {collage:'פולארואידים מוטים קצת, חלקם עם סלוטייפ', grid:'שורות מסודרות, כל תמונה בצורה שלה', hero:'תמונה אחת גדולה, והשאר קטנות לידה', free:'אתם מסדרים ביד, והעמוד לא זז מעצמו'};
  const dayBoard = day => state.board[day] || (state.board[day] = freshDay([]));
  const pageIndex = day => clamp(Number(state.albumAt[day]) || 0, 0, dayBoard(day).pages.length - 1);
  const curPage = day => dayBoard(day).pages[pageIndex(day)];
  const showPage = (day, i) => { state.albumAt[day] = clamp(i, 0, dayBoard(day).pages.length - 1); };
  const dayItems = day => dayBoard(day).pages.flatMap(pg => pg.items);
  const pageOfItem = (day, id) => dayBoard(day).pages.find(pg => pg.items.some(i => i.id === id));
  const findItem = (day, id) => curPage(day).items.find(i => i.id === id);
  const topZ = pg => pg.items.reduce((m, i) => Math.max(m, i.z || 0), 0);
  const pagePhotos = pg => pg.items.filter(i => i.kind === 'photo');
  const autoPage = pg => !!Layout && pg.style !== 'free' && !pg.touched;
  const photoAspect = ref => { const p = photos.find(x => x.id === ref); return p && p.w > 0 && p.h > 0 ? p.w / p.h : .75; };
  const looseWidth = pg => clamp(.92 / Math.ceil(Math.sqrt(pagePhotos(pg).length + 1)), .28, .46);
  const BOARD_SLOTS = [.2, .4, .58, .76, .9].flatMap(y => [.2, .5, .8].map(x => [x, y]));
  /* A new item lands where the board is emptiest, so adding several things does not pile them on one spot. */
  function freeSpot(items, w) {
    let best = BOARD_SLOTS[0], bestScore = -Infinity;
    for (const [sx, sy] of BOARD_SLOTS) {
      const score = items.reduce((m, it) => Math.min(m, Math.hypot(sx - it.x, sy - it.y) - (it.w + w) / 3), 9);
      if (score > bestScore) { bestScore = score; best = [sx, sy]; }
    }
    return best;
  }
  const BOARD_ACTIONS = new Set(['boardadd', 'addmenu', 'stickerfilter', 'stickeradd', 'stickerremove', 'addnote', 'addphoto', 'itemedit', 'itemremove', 'itemsize', 'itemrot', 'itemflip', 'itemfront', 'itemback', 'pick',
    'apage', 'pagedesign', 'pagestyle', 'pagevariant', 'pagedelete', 'pageorg', 'orgpick', 'orgmove', 'orgdel', 'orgsure', 'orgauto', 'photomove', 'photomain']);
  let boardSel = null, photosReady = false, stickerFilter = 'all', boardGesture = null;
  const widthFor = (kind, ref) => kind === 'sticker' ? stickerWidth(ref) : ({photo:.46, note:.54, text:.5, list:.54}[kind] || .3);
  /* Puts an item where the page is emptiest (stickers, text, lists, notes, and photos on a page arranged by hand). */
  function addItem(day, props, pg = curPage(day)) {
    const id = uid(), w = props.kind === 'photo' ? looseWidth(pg) : widthFor(props.kind, props.ref), [ax, ay] = freeSpot(pg.items, w);
    const half = Math.min(.5, w / 2 + .02);
    const it = {id, x:clamp(ax + ((hashOf(id) % 7) - 3) / 100, half, 1 - half), y:clamp(ay + ((hashOf(id + 'y') % 7) - 3) / 100, .14, .86), w, r:tiltFor(id), z:topZ(pg) + 1, ...props};
    if (it.kind === 'photo') Object.assign(it, {a:clamp(photoAspect(it.ref), .75, 4 / 3), frame:'pol', tape:0, r:clamp(it.r, -4, 4)});
    pg.items.push(it);
    return it;
  }
  /* A photo joins a page: on a page that arranges itself it waits for arrange(); on one arranged by hand it takes a free spot. */
  function putPhoto(day, pg, ref) {
    if (!autoPage(pg)) return addItem(day, {kind:'photo', ref}, pg);
    const it = {id:uid(), kind:'photo', ref, x:.5, y:.5, w:.4, r:0, z:topZ(pg) + 1, a:.75, frame:'pol', tape:0};
    pg.items.push(it);
    return it;
  }
  /* Where a text, note or list card sits (board widths; y down the 4:5 board), so the photos can leave the words readable.
     Its height is what the screen showed last time, or a fair guess from the length of the text. */
  const cardHeights = new Map();
  const isCard = it => it.kind === 'text' || it.kind === 'note' || it.kind === 'list';
  function cardBox(it) {
    let h = cardHeights.get(it.id);
    if (!h) {
      if (it.kind === 'list') h = .3 + .126 * Math.max(1, (it.ids || []).length);
      else {
        const text = it.kind === 'note' ? (state.notes.find(n => n.id === it.ref)?.text || '') : String(it.text || '');
        const plain = it.kind === 'text' && it.style === 'plain', perLine = plain ? 15 : 19;
        const lines = text.split('\n').reduce((sum, par) => sum + Math.max(1, Math.ceil(par.length / perLine)), 0);
        h = (plain ? .04 : .12) + (it.kind === 'note' ? .09 : 0) + (plain ? .1375 : .119) * Math.min(lines, 30);
      }
    }
    const cy = it.y * 1.25, half = it.w * h / 2;
    return {x0:it.x - it.w / 2, x1:it.x + it.w / 2, y0:cy - half, y1:cy + half};
  }
  function measureCards() {
    currentSpread?.querySelectorAll('.dt-item-text,.dt-item-note,.dt-item-list').forEach(el => { if (el.offsetWidth) cardHeights.set(el.dataset.bitem, el.offsetHeight / el.offsetWidth); });
  }
  const layoutOf = (pg, style, variant) => Layout.layout(pagePhotos(pg).map(it => ({id:it.id, aspect:photoAspect(it.ref)})), style, {variant, seed:hashOf(pg.id), avoid:pg.items.filter(isCard).map(cardBox)});
  /* Lays the page's photos out in its look, in their order on the page. Stickers, notes, text and lists stay where
     they are, above the photos. `force` also undoes a hand arrangement (the family asked for it). */
  function arrange(pg, force = false) {
    delete pg.dirty;
    if (!Layout || pg.style === 'free' || (pg.touched && !force)) return;
    pg.touched = false;
    const pics = pagePhotos(pg);
    const spots = new Map(layoutOf(pg, pg.style, pg.v || 0).map(s => [s.id, s]));
    pics.forEach((it, i) => {
      const s = spots.get(it.id);
      if (!s) return;
      Object.assign(it, {x:s.x, y:s.y, w:s.w, r:s.r, a:s.a, frame:s.frame, tape:s.tape, z:i + 1});
      delete it.flip;
    });
    pg.items.filter(it => it.kind !== 'photo').sort((p, q) => p.z - q.z).forEach((it, k) => { it.z = pics.length + 1 + k; });
  }
  /* Words came, went or changed on a page that arranges itself: its photos make room for them again. */
  const reflow = pg => { if (pg && autoPage(pg) && pagePhotos(pg).length) arrange(pg); };
  /* Photos added from an album page go to that page first (and the album shows where they landed). */
  let albumTarget = null;
  /* Photos and journal notes of a day find their way onto its pages on their own, once; taking one off a page keeps
     it from coming back. New photos fill the page they are aimed at (or the last one), then open pages right after it,
     `per` photos each. A page that arranges itself does so again whenever its photos change. */
  function syncBoard(day) {
    const b = dayBoard(day), redo = new Set();
    let changed = false;
    const current = curPage(day), at = pageIndex(day);
    for (const pg of b.pages) {
      const keep = pg.items.filter(it => it.kind === 'photo' ? (!photosReady || photos.some(p => p.id === it.ref)) : it.kind === 'note' ? state.notes.some(n => n.id === it.ref) : true);
      if (keep.length === pg.items.length) continue;
      if (keep.filter(it => it.kind === 'photo').length < pagePhotos(pg).length) redo.add(pg);
      pg.gone = !keep.length;                       // emptied by deleting what was on it
      pg.items = keep; changed = true;
    }
    if (b.pages.some(pg => pg.gone)) {
      b.pages = b.pages.filter(pg => !pg.gone);
      if (!b.pages.length) b.pages.push(newPage(styleFor(b.plan, 0)));
      showPage(day, b.pages.includes(current) ? b.pages.indexOf(current) : at);
    }
    b.pages.forEach(pg => { delete pg.gone; });
    if (photosReady) {
      const added = photos.filter(p => p.day === day && !b.seen.includes('p:' + p.id));
      const aimed = !!albumTarget && albumTarget.day === day && Date.now() < albumTarget.until;
      const first = (aimed && b.pages.find(x => x.id === albumTarget.page)) || b.pages[b.pages.length - 1];
      // a batch fills what is left of its page, and the rest spreads evenly over new pages right after it
      const room = Math.min(added.length, Math.max(0, b.per - pagePhotos(first).length)), slots = Array(room).fill(first);
      let at = b.pages.indexOf(first) + 1;
      for (const size of added.length > room ? evenSizes(added.length - room, b.per) : []) {
        const pg = newPage(styleFor(b.plan, at));
        b.pages.splice(at++, 0, pg);
        for (let i = 0; i < size; i++) slots.push(pg);
      }
      added.forEach((p, i) => {
        b.seen.push('p:' + p.id);
        putPhoto(day, slots[i], p.id);
        if (autoPage(slots[i])) redo.add(slots[i]);
        changed = true;
      });
      if (aimed && slots.length) { showPage(day, b.pages.indexOf(slots[0])); albumTarget = null; }
      b.pages.forEach(x => { if (x.dirty) redo.add(x); });
      redo.forEach(x => { if (b.pages.includes(x)) { arrange(x); changed = true; } });
    }
    const notesTo = curPage(day);
    let noted = false;
    state.notes.filter(n => n.day === day && !b.seen.includes('n:' + n.id)).forEach((n, k) => {
      b.seen.push('n:' + n.id);
      addItem(day, {kind:'note', ref:n.id, r:k % 2 ? 2 : -2}, notesTo); changed = noted = true;
    });
    if (noted && photosReady) reflow(notesTo);
    if (changed) save();
  }
  /* Moves photos (item ids) to another page of the same day, or to a new page at the end ('new'). A page left empty goes away. */
  function movePhotos(day, ids, to) {
    const b = dayBoard(day), list = ids.filter(id => pageOfItem(day, id));
    if (!list.length) return null;
    let target = b.pages.find(pg => pg.id === to);
    if (!target) { target = newPage(styleFor(b.plan, b.pages.length)); b.pages.push(target); }
    const changedPages = new Set([target]);
    let moved = 0;
    for (const id of list) {
      const from = pageOfItem(day, id);
      if (from === target) continue;
      const it = from.items.find(x => x.id === id);
      from.items = from.items.filter(x => x !== it);
      changedPages.add(from);
      if (!autoPage(target)) {
        const w = looseWidth(target), [ax, ay] = freeSpot(target.items, w);
        Object.assign(it, {x:ax, y:ay, w, r:clamp(tiltFor(it.id), -4, 4)});
      }
      it.z = topZ(target) + 1;
      target.items.push(it);
      moved++;
    }
    const emptied = b.pages.filter(pg => pg !== target && changedPages.has(pg) && !pg.items.length);
    b.pages = b.pages.filter(pg => !emptied.includes(pg));
    changedPages.forEach(pg => { if (b.pages.includes(pg) && autoPage(pg)) arrange(pg); });
    showPage(day, b.pages.indexOf(target));
    return {moved, page:b.pages.indexOf(target), emptied:emptied.length};
  }
  /* All the day's photos, in their order, over pages of `per` in the day's look. Stickers and text stay on their pages. */
  function redistribute(day) {
    const b = dayBoard(day), pics = b.pages.flatMap(pagePhotos);
    b.pages.forEach(pg => { pg.items = pg.items.filter(it => it.kind !== 'photo'); });
    const sizes = pics.length ? evenSizes(pics.length, b.per) : [];
    let k = 0;
    sizes.forEach((size, i) => {
      const pg = b.pages[i] || (b.pages[i] = newPage(styleFor(b.plan, i)));
      Object.assign(pg, {style:styleFor(b.plan, i), v:0, touched:false});
      pg.items.push(...pics.slice(k, k += size));
      arrange(pg, true);
    });
    b.pages = b.pages.filter((pg, i) => i < Math.max(1, sizes.length) || pg.items.length);
    showPage(day, 0);
    return sizes.length;
  }

  const stickerEl = (s, full) => s.sprite
    ? `<span class="dt-sprite" ${full ? `role="img" aria-label="${esc(s.alt)}"` : 'aria-hidden="true"'} style="background-position:${s.sprite}"></span>`
    : `<img src="${s.src}" alt="${full ? esc(s.alt) : ''}" draggable="false">`;
  function itemLabel(day, it) {
    if (it.kind === 'sticker') return 'מדבקה: ' + (stickerById[it.ref]?.label || '');
    if (it.kind === 'photo') return 'תמונה מיום ' + day;
    if (it.kind === 'note') return 'פתק מהיומן';
    if (it.kind === 'text') return 'טקסט: ' + String(it.text || '').slice(0, 24);
    return 'רשימה: ' + (listNames[it.ref] || '');
  }
  function itemInner(day, it) {
    if (it.kind === 'sticker') { const s = stickerById[it.ref]; return s ? stickerEl(s) : ''; }
    if (it.kind === 'photo') { const p = photos.find(x => x.id === it.ref); return p ? `<div class="dt-pol"><img src="${p.url}" alt="" draggable="false"><span>${esc(day)}</span></div>` : ''; }
    if (it.kind === 'note') { const n = state.notes.find(x => x.id === it.ref); return n ? `<div class="dt-txt dt-txt-note"><small>${esc(n.type)}</small><p>${esc(n.text)}</p></div>` : ''; }
    if (it.kind === 'text') return `<div class="dt-txt dt-txt-${textStyles[it.style] ? it.style : 'note'}"><p>${esc(String(it.text || '').slice(0, 600))}</p></div>`;
    const arr = state.lists[it.ref] || [], rows = arr.filter(x => (it.ids || []).includes(x.id));
    return `<div class="dt-listcard"><b>${esc(listNames[it.ref] || 'רשימה')}</b><ul>${rows.map(x => `<li class="${x.done ? 'done' : ''}">${esc(x.text)}</li>`).join('') || '<li>אין פריטים</li>'}</ul></div>`;
  }
  const itemStyle = it => `left:${(it.x * 100).toFixed(2)}%;top:${(it.y * 100).toFixed(2)}%;width:${(it.w * 100).toFixed(2)}%;z-index:${it.z};--r:${it.r}deg;--f:${it.flip ? -1 : 1}${it.kind === 'photo' ? ';--a:' + (it.a || .8) : ''}`;
  function itemHTML(day, it) {
    const inner = itemInner(day, it);
    if (!inner) return '';
    const sel = it.id === boardSel, look = it.kind === 'photo' ? ` dt-frame-${it.frame === 'thin' ? 'thin' : 'pol'}${it.tape ? ' dt-tape' + it.tape : ''}` : '';
    return `<div class="dt-item dt-item-${it.kind}${look}${sel ? ' selected' : ''}" data-bitem="${it.id}" tabindex="0" role="button" aria-pressed="${sel}" aria-label="${esc(itemLabel(day, it))}" style="${itemStyle(it)}">${inner}${sel ? '<span class="dt-item-handle" data-handle aria-hidden="true"></span>' : ''}</div>`;
  }
  const photoCount = n => n === 1 ? 'תמונה אחת' : n + ' תמונות';
  const pagerLook = pg => STYLE_NAMES[pg.style] + (pg.touched && pg.style !== 'free' ? ' · סודר ביד' : '');
  const PAGER_ARROW = {prev:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>', next:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>'};
  /* Under the board when nothing is picked: the page's look, another arrangement of it, and all the day's pages. */
  function pageTools(day) {
    const b = dayBoard(day), pg = curPage(day), n = pagePhotos(pg).length;
    const third = pg.style !== 'free' && n ? button(pg.touched ? 'לסדר מחדש' : 'סידור אחר', 'pagevariant', 'secondary')
      : !pg.items.length && b.pages.length > 1 ? button('מחיקת העמוד', 'pagedelete', 'secondary') : '';
    const hint = pg.touched && pg.style !== 'free' ? 'הזזתם כאן תמונות ביד, אז העמוד לא מסתדר מעצמו. ״לסדר מחדש״ מחזיר את העיצוב.'
      : 'גוררים כדי להזיז. נגיעה בפריט פותחת גודל, סיבוב והעברה לעמוד אחר.';
    const i = pageIndex(day), count = b.pages.length;
    return `<div class="dt-pager" role="group" aria-label="העמודים של יום ${esc(day)}">
        <button type="button" class="dt-pager-turn" data-action="apage:prev" aria-label="העמוד הקודם"${i ? '' : ' disabled'}>${PAGER_ARROW.prev}</button>
        <span class="dt-pager-now">עמוד <b>${i + 1}</b> מתוך ${count}<small data-pager-look>${pagerLook(pg)}</small></span>
        <button type="button" class="dt-pager-turn" data-action="apage:next" aria-label="העמוד הבא"${i < count - 1 ? '' : ' disabled'}>${PAGER_ARROW.next}</button>
        <button type="button" class="dt-pager-add" data-action="apage:new" aria-label="עמוד חדש אחרי העמוד הזה">+ עמוד</button>
      </div>
      <div class="dt-page-tools" role="group" aria-label="העמוד">${button('עיצוב', 'pagedesign', 'secondary')}${third}${button('כל העמודים', 'pageorg', 'secondary')}</div>
      <p class="dt-small dt-hint">${hint}</p>`;
  }
  function boardTools(day) {
    const pg = curPage(day), it = boardSel && findItem(day, boardSel);
    if (!it) return pageTools(day);
    const b = (label, act, cls = '') => `<button type="button" class="${cls}" data-action="${act}">${label}</button>`;
    const own = it.kind === 'sticker' ? b('היפוך', 'itemflip') : it.kind === 'text' || it.kind === 'list' ? b(it.kind === 'text' ? 'עריכה' : 'בחירת פריטים', 'itemedit')
      : it.kind === 'photo' ? b('לעמוד אחר', 'photomove') + (pg.style === 'hero' && pagePhotos(pg)[0] !== it ? b('לתמונה הראשית', 'photomain') : '') : '';
    return `<div class="dt-tools" role="toolbar" aria-label="עריכת הפריט הנבחר"><strong class="dt-tools-name">${esc(itemLabel(day, it))}</strong>
      <div class="dt-tools-grid">${b('קטן יותר', 'itemsize:-')}${b('גדול יותר', 'itemsize:+')}${b('סיבוב ↶', 'itemrot:-')}${b('סיבוב ↷', 'itemrot:+')}${b('לפנים', 'itemfront')}${b('לאחור', 'itemback')}${own}${b('הסרה מהעמוד', 'itemremove', 'danger')}</div></div>`;
  }
  function albumPage(n, day = state.albumDay) {
    syncBoard(day);
    const b = dayBoard(day), i = pageIndex(day), pg = b.pages[i], count = b.pages.length;
    const items = pg.items.slice().sort((p, q) => p.z - q.z);
    const empty = i ? 'עמוד ריק.<br>העבירו אליו תמונות מ״כל העמודים״,<br>או הוסיפו משהו חדש.' : 'העמוד ריק.<br>הוסיפו מדבקה, טקסט, רשימה או תמונה.';
    return wrap(n, eyebrow('THE FAMILY SCRAPBOOK') +
      `<h2>${day === 'שישי' ? 'בדרך צפונה.' : day === 'שבת' ? 'חום בבקתה.' : 'עוד קצת יחד.'}</h2>
       <div class="dt-controls dt-board-bar">${selectDays(day, 'data-album-day aria-label="יום באלבום"')}${button('הוספה לעמוד', 'boardadd', 'accent')}</div>
       <div class="dt-page-content dt-board-content"><div class="dt-board-layout">
         <div class="dt-board" data-board="${esc(day)}" data-bpage="${pg.id}" role="group" aria-label="עמוד ${i + 1} מתוך ${count} באלבום של יום ${esc(day)}. אפשר לגרור כל פריט כדי לסדר את העמוד.">${items.map(it => itemHTML(day, it)).join('')}${items.length ? '' : `<p class="dt-board-empty">${empty}</p>`}</div>
         <div class="dt-board-tools" data-board-tools>${boardTools(day)}</div></div></div>
       <div class="dt-controls dt-board-more">${button('כל המדבקות', 'goto:18', 'secondary')}${button('הוספת תמונה', 'goto:14', 'secondary')}</div>`, '', 'MEMORIES / ' + day);
  }
  /* A small picture of a page in a look, with the page's own photos: the family sees the result before choosing it. */
  function miniPage(pg, style) {
    const pics = pagePhotos(pg), byId = new Map(pics.map(it => [it.id, it]));
    const spots = style === 'free' || !Layout ? pics : layoutOf(pg, style, style === pg.style ? pg.v || 0 : 0);
    return `<span class="dt-mini" aria-hidden="true">${spots.map(s => {
      const p = photos.find(x => x.id === byId.get(s.id)?.ref);
      return `<i class="${s.frame === 'thin' ? 'thin' : 'pol'}" style="left:${(s.x * 100).toFixed(1)}%;top:${(s.y * 100).toFixed(1)}%;width:${(s.w * 100).toFixed(1)}%;--r:${s.r || 0}deg;--a:${s.a || .8}">${p ? `<img src="${p.url}" alt="" draggable="false">` : '<b></b>'}</i>`;
    }).join('') || '<em>עוד אין תמונות</em>'}</span>`;
  }
  let designAll = false;
  function designMarkup(day) {
    const b = dayBoard(day), i = pageIndex(day), pg = b.pages[i], n = pagePhotos(pg).length;
    const card = style => `<button type="button" class="dt-style-card" role="radio" aria-checked="${pg.style === style}" data-action="pagestyle:${style}">
      ${miniPage(pg, style)}<strong>${STYLE_NAMES[style]}</strong><span>${STYLE_HINTS[style]}</span></button>`;
    return `<h2>עיצוב העמוד</h2><p class="dt-small">עמוד ${i + 1} מתוך ${b.pages.length} של יום ${esc(day)}${n ? ' · ' + photoCount(n) : ''}. בוחרים, והעמוד מסתדר מעצמו.</p>
      <div class="dt-style-grid" role="radiogroup" aria-label="העיצוב של העמוד">${PAGE_STYLES.map(card).join('')}</div>
      ${b.pages.length > 1 ? `<label class="dt-preference"><input type="checkbox" data-style-all ${designAll ? 'checked' : ''}>אותו עיצוב לכל ${b.pages.length} העמודים של יום ${esc(day)}</label>` : ''}
      <div class="dt-controls">${button('סיום', 'close', 'accent')}</div>`;
  }
  const designDialog = day => openDialog(`<div data-design>${designMarkup(day)}</div>`);
  /* The day's pages side by side: pick photos, then "move here" on the page they should go to. */
  let orgSel = new Set(), orgSure = false;
  function organizerMarkup(day) {
    const b = dayBoard(day), now = pageIndex(day);
    orgSel = new Set([...orgSel].filter(id => pageOfItem(day, id)));
    const total = b.pages.reduce((sum, pg) => sum + pagePhotos(pg).length, 0), picked = orgSel.size;
    const page = (pg, i) => {
      const pics = pagePhotos(pg), here = picked && [...orgSel].some(id => !pg.items.some(it => it.id === id));
      return `<section class="dt-org-page${i === now ? ' current' : ''}" aria-label="עמוד ${i + 1}">
        <header><b>עמוד ${i + 1}</b><span>${pics.length ? photoCount(pics.length) : 'בלי תמונות'} · ${STYLE_NAMES[pg.style]}</span>
          ${here ? `<button type="button" class="dt-org-here" data-action="orgmove:${pg.id}">העברה לכאן</button>` : ''}
          ${!pg.items.length && b.pages.length > 1 ? `<button type="button" class="dt-org-del" data-action="orgdel:${pg.id}">מחיקת העמוד</button>` : ''}</header>
        <div class="dt-org-grid">${pics.map((it, k) => {
          const p = photos.find(x => x.id === it.ref), on = orgSel.has(it.id);
          return `<button type="button" class="dt-org-photo" data-action="orgpick:${it.id}" aria-pressed="${on}" aria-label="תמונה ${k + 1} בעמוד ${i + 1}${on ? ', נבחרה' : ''}">${p ? `<img src="${p.url}" alt="" draggable="false">` : ''}</button>`;
        }).join('')}</div></section>`;
    };
    const pages = evenSizes(total || 1, b.per).length;
    return `<h2>כל העמודים של יום ${esc(day)}</h2>
      <p class="dt-small">${photoCount(total)} ב־${b.pages.length === 1 ? 'עמוד אחד' : b.pages.length + ' עמודים'}. נגעו בתמונות כדי לבחור אותן, ואז ב״העברה לכאן״ בעמוד שאליו הן עוברות.</p>
      <p class="dt-org-count" role="status" tabindex="-1" data-repaint-focus>${picked ? (picked === 1 ? 'נבחרה תמונה אחת' : `נבחרו ${picked} תמונות`) : ''}</p>
      <div class="dt-org-pages dt-picker-scroll" data-org-scroll>${b.pages.map(page).join('')}
        <section class="dt-org-page dt-org-new" aria-label="עמוד חדש"><header><b>עמוד חדש</b><span>בסוף היום</span>${picked ? '<button type="button" class="dt-org-here" data-action="orgmove:new">העברה לכאן</button>' : ''}</header></section></div>
      <details class="dt-org-auto" data-org-auto${orgSure ? ' open' : ''}><summary>חלוקה אוטומטית מחדש</summary>
        <fieldset class="dt-field"><legend>כמה תמונות בכל עמוד?</legend><div class="dt-seg">${[1, 2, 3, 4, 5, 6].map(k => `<label><input type="radio" name="per" value="${k}" data-org-per ${b.per === k ? 'checked' : ''}><span>${k}</span></label>`).join('')}</div></fieldset>
        <fieldset class="dt-field"><legend>איך העמודים ייראו?</legend><div class="dt-seg dt-seg-words">${PAGE_PLANS.map(k => `<label><input type="radio" name="plan" value="${k}" data-org-plan ${b.plan === k ? 'checked' : ''}><span>${STYLE_NAMES[k]}</span></label>`).join('')}</div></fieldset>
        <p class="dt-small">״מתחלף״ מחליף עיצוב מעמוד לעמוד: תמונה מובילה, קולאז׳ ופסיפס. גם תמונות חדשות ימשיכו כך.</p>
        ${orgSure ? `<p class="dt-org-sure">${total === 1 ? 'התמונה תעבור לעמוד הראשון' : `כל ${total} התמונות יחולקו מחדש, לפי הסדר, ב־${pages === 1 ? 'עמוד אחד' : pages + ' עמודים'}`}. סידור שעשיתם ביד יוחלף; מדבקות וטקסטים נשארים בעמודים שלהם.</p>
          <div class="dt-controls">${button('ביטול', 'orgsure:no', 'secondary')}${button('כן, לחלק מחדש', 'orgauto', 'accent')}</div>`
          : `<div class="dt-controls">${button('לחלק ולסדר מחדש', 'orgsure:yes', 'secondary')}</div>`}
      </details>
      <div class="dt-controls">${button('סיום', 'close', 'accent')}</div>`;
  }
  const organizer = day => openDialog(`<div data-organizer>${organizerMarkup(day)}</div>`);
  /* Repaints an open dialog in place: its scroll position and the focused button stay where they were. */
  function repaintDialog(selector, markup) {
    const host = $('dt-overlay').querySelector(selector);
    if (!host) return;
    const scroller = host.querySelector('[data-org-scroll]'), top = scroller ? scroller.scrollTop : 0;
    const focus = document.activeElement, key = focus && host.contains(focus) ? focus.dataset.action : null;
    host.innerHTML = markup;
    const again = host.querySelector('[data-org-scroll]');
    if (again) again.scrollTop = top;
    const back = key && host.querySelector(`[data-action="${CSS.escape(key)}"]`);
    if (back) back.focus({preventScroll:true});
    else if (key) host.querySelector('[data-repaint-focus]')?.focus({preventScroll:true});
  }

  /* The sticker picker is used on its own page and inside the "add to page" dialog. */
  function stickerPicker() {
    const day = state.albumDay, pg = curPage(day), count = id => pg.items.filter(i => i.kind === 'sticker' && i.ref === id).length;
    return `<div class="dt-chips" role="group" aria-label="סינון מדבקות">${stickerGroups.map(g => `<button type="button" data-action="stickerfilter:${g.id}" aria-pressed="${stickerFilter === g.id}">${g.name}</button>`).join('')}</div>
      <div class="dt-sticker-grid">${stickerCatalog.filter(s => stickerFilter === 'all' || s.group === stickerFilter).map(s => {
        const c = count(s.id);
        return `<div class="dt-sticker-choice${c ? ' selected' : ''}"><div class="dt-sticker-thumb">${stickerEl(s, true)}</div><strong>${esc(s.label)}</strong><span class="dt-small">על העמוד: <b data-sticker-count="${s.id}">${c}</b></span>
          <div class="dt-pair"><button type="button" data-action="stickeradd:${s.id}">הוספה לעמוד</button><button type="button" data-action="stickerremove:${s.id}" data-sticker-remove="${s.id}"${c ? '' : ' disabled'}>הסרת אחת</button></div></div>`;
      }).join('')}</div>`;
  }
  const repaintPickers = () => root.querySelectorAll('[data-picker]').forEach(el => { el.innerHTML = stickerPicker(); });
  function stickersPage(n) {
    return wrap(n, eyebrow('A LITTLE PRINTED SOUVENIR') +
      `<h2>מזכרות<br>מנייר וצבע.</h2><label class="dt-field"><span>מוסיפים לעמוד של יום</span>${selectDays(state.albumDay, 'data-album-day aria-label="יום היעד למדבקות"')}</label>
       <p class="dt-small">אפשר להוסיף אותה מדבקה כמה פעמים, ואז לגרור אותן באלבום. ״הסרת אחת״ לא מוחקת מדבקה מהערכה.</p>
       <div class="dt-page-content" data-picker>${stickerPicker()}</div>
       <div class="dt-controls">${button('לסדר את העמוד', 'goto:17', 'secondary')}</div>`, '', 'PRINTED SOUVENIRS');
  }

  /* ── dialogs: what to put on the page ── */
  function addMenu() {
    openDialog(`<h2>מה מוסיפים לעמוד?</h2><p class="dt-small">העמוד של יום ${esc(state.albumDay)}</p>
      <div class="dt-add-menu">
        <button type="button" data-action="addmenu:sticker"><strong>מדבקה</strong><span>${stickerCatalog.length} מדבקות, כולל המשפחה</span></button>
        <button type="button" data-action="addmenu:text"><strong>טקסט</strong><span>פתק, תווית או כתב ישר על הנייר</span></button>
        <button type="button" data-action="addmenu:list"><strong>רשימה</strong><span>אחת מהרשימות ששמרתם, לפי בחירה</span></button>
        <button type="button" data-action="addmenu:photo"><strong>תמונה חדשה</strong><span>${nativePhotos() ? 'מהגלריה של הטלפון או צילום עכשיו' : 'מהגלריה או צילום עכשיו'}</span></button>
        <button type="button" data-action="addmenu:journal"><strong>מהיומן ומהתמונות</strong><span>פתק או תמונה שלא נמצאים על העמוד</span></button>
      </div><div class="dt-controls">${button('סגירה', 'close', 'secondary')}</div>`);
  }
  const stickerDialog = () => openDialog(`<h2>מדבקות</h2><div class="dt-picker-scroll" data-picker>${stickerPicker()}</div><div class="dt-controls">${button('סיום', 'close', 'accent')}</div>`);
  function textDialog(it) {
    openDialog(`<h2>${it ? 'עריכת הטקסט' : 'טקסט חדש בעמוד'}</h2>
      <form data-form="boardtext" data-bitem="${it ? it.id : ''}">
        <label class="dt-field"><span>מה כותבים?</span><textarea name="text" required maxlength="600" rows="4" placeholder="משפט, כותרת, מה שהיה…">${esc(it?.text || '')}</textarea></label>
        <fieldset class="dt-field dt-radios"><legend>איך זה ייראה?</legend>${Object.entries(textStyles).map(([k, t]) => `<label><input type="radio" name="style" value="${k}" ${(it?.style || 'note') === k ? 'checked' : ''}> ${t}</label>`).join('')}</fieldset>
        <div class="dt-controls">${button('ביטול', 'close', 'secondary')}<button class="dt-button accent" type="submit">${it ? 'שמירה' : 'הוספה לעמוד'}</button></div></form>`);
  }
  const pickRows = (key, ids) => state.lists[key].map(x => `<label class="dt-check-row"><input type="checkbox" name="pick" value="${x.id}" data-done="${x.done ? 1 : 0}" ${!ids || ids.includes(x.id) ? 'checked' : ''}><span class="dt-check-text">${esc(x.text)}</span></label>`).join('') || '<p class="dt-small">הרשימה ריקה.</p>';
  function listDialog(it) {
    const key = it?.ref || 'pack';
    openDialog(`<h2>${it ? 'מה מוצג מהרשימה' : 'רשימה בעמוד'}</h2>
      <form data-form="boardlist" data-bitem="${it ? it.id : ''}">
        <label class="dt-field"><span>איזו רשימה?</span><select name="list" data-list-pick>${Object.entries(listNames).map(([k, t]) => `<option value="${k}" ${k === key ? 'selected' : ''}>${t} · ${state.lists[k].length} פריטים</option>`).join('')}</select></label>
        <div class="dt-pick-quick" role="group" aria-label="בחירה מהירה">${button('הכול', 'pick:all', 'secondary')}${button('רק מה שנשאר', 'pick:open', 'secondary')}${button('רק מה שסומן', 'pick:done', 'secondary')}</div>
        <div class="dt-picker-scroll" data-list-rows>${pickRows(key, it?.ids)}</div>
        <div class="dt-controls">${button('ביטול', 'close', 'secondary')}<button class="dt-button accent" type="submit">${it ? 'שמירה' : 'הוספה לעמוד'}</button></div></form>`);
  }
  function journalDialog() {
    const day = state.albumDay, all = dayItems(day);
    const notes = state.notes.filter(x => !all.some(i => i.kind === 'note' && i.ref === x.id));
    const pics = photos.filter(p => p.day === day && !all.some(i => i.kind === 'photo' && i.ref === p.id));
    openDialog(`<h2>מהיומן ומהתמונות</h2><p class="dt-small">פתקים ותמונות שלא נמצאים באף עמוד של יום ${esc(day)}. מה שתוסיפו ייכנס לעמוד ${pageIndex(day) + 1}.</p>
      <div class="dt-picker-scroll">${notes.map(x => `<div class="dt-add-row"><span><b>${esc(x.day)} · ${esc(x.type)}</b>${esc(x.text.slice(0, 90))}</span><button type="button" data-action="addnote:${x.id}">הוספה</button></div>`).join('')}
      ${pics.map(p => `<div class="dt-add-row"><span><img src="${p.url}" alt="" class="dt-add-thumb"><b>תמונה מיום ${esc(p.day)}</b></span><button type="button" data-action="addphoto:${p.id}">הוספה</button></div>`).join('')}
      ${notes.length || pics.length ? '' : '<p class="dt-empty-line">אין כרגע פתקים או תמונות להוסיף. כתבו רגע ביומן או הוסיפו תמונה, והם יופיעו כאן ובעמוד.</p>'}</div>
      <div class="dt-controls">${button('סיום', 'close', 'accent')}</div>`);
  }

  /* ── arranging: pointer, touch and keyboard ── */
  const boardEl = day => currentSpread?.querySelector(`.dt-board[data-board="${CSS.escape(day)}"]`);
  const itemEl = (day, id) => boardEl(day)?.querySelector(`[data-bitem="${CSS.escape(id)}"]`);
  function paintItem(day, it) {
    const el = itemEl(day, it.id);
    if (!el) return;
    el.style.left = (it.x * 100).toFixed(2) + '%'; el.style.top = (it.y * 100).toFixed(2) + '%'; el.style.width = (it.w * 100).toFixed(2) + '%';
    el.style.zIndex = it.z; el.style.setProperty('--r', it.r + 'deg'); el.style.setProperty('--f', it.flip ? -1 : 1);
  }
  function selectItem(day, id) {
    boardSel = id;
    boardEl(day)?.querySelectorAll('.dt-item').forEach(el => {
      const on = el.dataset.bitem === id;
      el.classList.toggle('selected', on); el.setAttribute('aria-pressed', String(on));
      el.querySelector('.dt-item-handle')?.remove();
      if (on) el.insertAdjacentHTML('beforeend', '<span class="dt-item-handle" data-handle aria-hidden="true"></span>');
    });
    const tools = currentSpread?.querySelector('[data-board-tools]');
    if (tools) tools.innerHTML = boardTools(day);
  }
  /* Moving, turning or resizing a photo by hand makes its page the family's own: it stops arranging itself. */
  function touchPhoto(day, it) {
    const pg = curPage(day);
    if (it.kind !== 'photo' || pg.style === 'free' || pg.touched) return;
    pg.touched = true;
    const look = currentSpread?.querySelector('[data-pager-look]');
    if (look) look.textContent = pagerLook(pg);
    if (!boardSel) { const tools = currentSpread?.querySelector('[data-board-tools]'); if (tools) tools.innerHTML = boardTools(day); }
  }
  function changeItem(day, it, act, args) {
    const pg = curPage(day);
    if (act === 'itemsize') it.w = clamp(it.w * (args[0] === '+' ? 1.15 : 1 / 1.15), .08, .95);
    else if (act === 'itemrot') it.r = Math.round((it.r + (args[0] === '+' ? 10 : -10)) * 10) / 10;
    else if (act === 'itemflip') it.flip = !it.flip;
    else if (act === 'itemfront') it.z = topZ(pg) + 1;
    else if (act === 'itemback') it.z = pg.items.reduce((m, i) => Math.min(m, i.z || 0), 1) - 1;
    if (act === 'itemsize' || act === 'itemrot') touchPhoto(day, it);
    save(); paintItem(day, it);
  }
  function removeItem(day, id) {
    const pg = pageOfItem(day, id);
    if (!pg) return;
    const it = pg.items.find(i => i.id === id);
    pg.items = pg.items.filter(i => i.id !== id);
    if (it?.kind === 'photo' && autoPage(pg)) arrange(pg);         // the others close the gap
    else if (it && isCard(it)) reflow(pg);
    if (boardSel === id) boardSel = null;
    save(); refresh();
  }
  function setupBoard() {
    const pts = new Map();
    const down = e => {
      if (busy) return;
      const el = e.target.closest('.dt-item'), board = e.target.closest('.dt-board');
      if (!board) return;
      const day = board.dataset.board;
      if (!el) { if (boardSel) selectItem(day, null); return; }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const it = findItem(day, el.dataset.bitem);
      if (!it) return;
      e.preventDefault();
      el.focus({preventScroll:true});
      if (boardSel !== it.id) selectItem(day, it.id);
      try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      pts.set(e.pointerId, {x:e.clientX, y:e.clientY});
      const rect = board.getBoundingClientRect();
      if (pts.size === 1) {
        const cx = rect.left + it.x * rect.width, cy = rect.top + it.y * rect.height;
        boardGesture = {day, it, el, rect, moved:false, mode:e.target.closest('[data-handle]') ? 'handle' : 'move', px:e.clientX, py:e.clientY, x0:it.x, y0:it.y, w0:it.w, r0:it.r,
          cx, cy, a0:Math.atan2(e.clientY - cy, e.clientX - cx), d0:Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy))};
      } else if (boardGesture && boardGesture.el === el && pts.size === 2) {
        const [p, q] = [...pts.values()];
        Object.assign(boardGesture, {mode:'pinch', w0:it.w, r0:it.r, a0:Math.atan2(q.y - p.y, q.x - p.x), d0:Math.max(12, Math.hypot(q.x - p.x, q.y - p.y))});
      }
    };
    const move = e => {
      const g = boardGesture;
      if (!g || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, {x:e.clientX, y:e.clientY});
      if (g.mode === 'move') {
        const dx = e.clientX - g.px, dy = e.clientY - g.py;
        if (!g.moved && Math.hypot(dx, dy) < 3) return;
        g.moved = true;
        g.it.x = clamp(g.x0 + dx / g.rect.width, 0, 1); g.it.y = clamp(g.y0 + dy / g.rect.height, 0, 1);
      } else if (g.mode === 'handle') {
        g.moved = true;
        g.it.w = clamp(g.w0 * Math.hypot(e.clientX - g.cx, e.clientY - g.cy) / g.d0, .08, .95);
        g.it.r = Math.round((g.r0 + (Math.atan2(e.clientY - g.cy, e.clientX - g.cx) - g.a0) * 180 / Math.PI) * 10) / 10;
      } else if (g.mode === 'pinch' && pts.size >= 2) {
        const [p, q] = [...pts.values()];
        g.moved = true;
        g.it.w = clamp(g.w0 * Math.hypot(q.x - p.x, q.y - p.y) / g.d0, .08, .95);
        g.it.r = Math.round((g.r0 + (Math.atan2(q.y - p.y, q.x - p.x) - g.a0) * 180 / Math.PI) * 10) / 10;
      }
      paintItem(g.day, g.it);
    };
    const up = e => {
      if (!pts.delete(e.pointerId)) return;
      const g = boardGesture;
      if (pts.size === 0) { boardGesture = null; if (g && g.moved) { touchPhoto(g.day, g.it); save(); } }
      else if (g) {                                   // one finger lifted from a pinch: carry on dragging with the other
        const [id, p] = [...pts.entries()][0];
        Object.assign(g, {mode:'move', px:p.x, py:p.y, x0:g.it.x, y0:g.it.y}); void id;
      }
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('dblclick', e => { const el = e.target.closest('.dt-item-text'); if (el && !busy) { const it = findItem(state.albumDay, el.dataset.bitem); if (it) textDialog(it); } });
  }
  /* A focused item can be moved with the arrow keys, resized with + and −, turned with [ and ], removed with Delete. */
  function itemKey(e, el) {
    const day = state.albumDay, it = findItem(day, el.dataset.bitem);
    if (!it) return false;
    const step = e.shiftKey ? .05 : .015;
    if (e.key === 'ArrowLeft') it.x = clamp(it.x - step, 0, 1);
    else if (e.key === 'ArrowRight') it.x = clamp(it.x + step, 0, 1);
    else if (e.key === 'ArrowUp') it.y = clamp(it.y - step, 0, 1);
    else if (e.key === 'ArrowDown') it.y = clamp(it.y + step, 0, 1);
    else if (e.key === '+' || e.key === '=') it.w = clamp(it.w * 1.08, .08, .95);
    else if (e.key === '-' || e.key === '_') it.w = clamp(it.w / 1.08, .08, .95);
    else if (e.key === '[') it.r -= 5;
    else if (e.key === ']') it.r += 5;
    else if (e.key === 'Delete' || e.key === 'Backspace') { removeItem(day, it.id); announce('הפריט הוסר מהעמוד'); return true; }
    else if (e.key === 'Enter' || e.key === ' ') { selectItem(day, boardSel === it.id ? null : it.id); itemEl(day, it.id)?.focus({preventScroll:true}); return true; }
    else return false;
    if (boardSel !== it.id) selectItem(day, it.id);
    touchPhoto(day, it);
    save(); paintItem(day, it);
    return true;
  }
  function boardAction(action, args) {
    const day = state.albumDay;
    if (action === 'boardadd') addMenu();
    else if (action === 'addmenu') { ({sticker:stickerDialog, text:() => textDialog(null), list:() => listDialog(null), photo:photoDialog, journal:journalDialog})[args[0]]?.(); }
    else if (action === 'stickerfilter') { stickerFilter = args[0]; repaintPickers(); }
    else if (action === 'stickeradd') {
      const it = addItem(day, {kind:'sticker', ref:args.join(':')});
      boardSel = it.id; save(); repaintPickers(); refresh(); announce('המדבקה נוספה לעמוד של יום ' + day + '. אפשר לגרור אותה באלבום.');
    }
    else if (action === 'stickerremove') {
      const ref = args.join(':'), mine = curPage(day).items.filter(i => i.kind === 'sticker' && i.ref === ref).sort((p, q) => q.z - p.z)[0];
      if (mine) { removeItem(day, mine.id); repaintPickers(); announce('מדבקה אחת הוסרה מהעמוד. היא נשארת בערכה.'); }
    }
    else if (action === 'addnote' || action === 'addphoto') {
      const id = args.join(':'), kind = action === 'addnote' ? 'note' : 'photo';
      if (!dayItems(day).some(i => i.kind === kind && i.ref === id)) {
        const pg = curPage(day), it = kind === 'photo' ? putPhoto(day, pg, id) : addItem(day, {kind, ref:id}, pg);
        reflow(pg);
        boardSel = it.id; save(); refresh(); journalDialog(); announce('נוסף לעמוד ' + (pageIndex(day) + 1));
      }
    }
    else if (action === 'apage') {
      const b = dayBoard(day), i = pageIndex(day);
      if (args[0] === 'prev') showPage(day, i - 1);
      else if (args[0] === 'next') showPage(day, i + 1);
      else if (args[0] === 'new') { b.pages.splice(i + 1, 0, newPage(styleFor(b.plan, i + 1))); showPage(day, i + 1); }
      boardSel = null; save(); refresh();
      const now = pageIndex(day);
      announce(args[0] === 'new' ? `נוסף עמוד ${now + 1} ביום ${day}` : `עמוד ${now + 1} מתוך ${b.pages.length}`);
      if (!currentSpread.querySelector('.dt-pager :focus')) currentSpread.querySelector(`.dt-pager [data-action="apage:${args[0] === 'prev' ? 'prev' : 'next'}"]:not(:disabled)`)?.focus({preventScroll:true});
    }
    else if (action === 'pagedesign') { designAll = false; designDialog(day); }
    else if (action === 'pagestyle') {
      const b = dayBoard(day), style = PAGE_STYLES.includes(args[0]) ? args[0] : 'collage';
      designAll = !!$('dt-overlay').querySelector('[data-style-all]:checked');
      const pages = designAll ? b.pages : [curPage(day)];
      pages.forEach(pg => { if (pg.style !== style) pg.v = 0; pg.style = style; arrange(pg, true); });
      if (designAll && style !== 'free') b.plan = style;
      boardSel = null; save(); refresh();
      repaintDialog('[data-design]', designMarkup(day));
      announce(style === 'free' ? 'העמוד לא יסתדר מעצמו: אתם מסדרים אותו' : `${designAll ? 'כל העמודים עוצבו' : 'העמוד עוצב'} ב${STYLE_NAMES[style]}`);
    }
    else if (action === 'pagevariant') {
      const pg = curPage(day);
      if (pg.touched) arrange(pg, true);
      else { pg.v = ((pg.v || 0) + 1) % Math.max(1, Layout ? Layout.variants(pagePhotos(pg).map(it => ({aspect:photoAspect(it.ref)})), pg.style) : 1); arrange(pg, true); }
      boardSel = null; save(); refresh(); announce('העמוד סודר מחדש');
    }
    else if (action === 'pagedelete') {
      const b = dayBoard(day), i = pageIndex(day);
      if (b.pages.length > 1 && !b.pages[i].items.length) { b.pages.splice(i, 1); showPage(day, Math.min(i, b.pages.length - 1)); save(); refresh(); announce('העמוד הריק נמחק'); }
    }
    else if (action === 'pageorg') { orgSel = new Set(); orgSure = false; organizer(day); }
    else if (action === 'photomove') { if (boardSel && findItem(day, boardSel)?.kind === 'photo') { orgSel = new Set([boardSel]); orgSure = false; organizer(day); } }
    else if (action === 'photomain') {
      const pg = curPage(day), it = boardSel && findItem(day, boardSel);
      if (it?.kind === 'photo') { pg.items = [it, ...pg.items.filter(x => x !== it)]; arrange(pg, true); save(); refresh(); announce('זו עכשיו התמונה הראשית בעמוד'); }
    }
    else if (action === 'orgpick') { const id = args.join(':'); if (orgSel.has(id)) orgSel.delete(id); else orgSel.add(id); repaintDialog('[data-organizer]', organizerMarkup(day)); }
    else if (action === 'orgmove') {
      const done = movePhotos(day, [...orgSel], args.join(':'));
      orgSel = new Set(); boardSel = null;
      if (done) { save(); refresh(); announce(`${done.moved === 1 ? 'התמונה עברה' : done.moved + ' תמונות עברו'} לעמוד ${done.page + 1}${done.emptied ? ' · עמוד שהתרוקן הוסר' : ''}`); }
      repaintDialog('[data-organizer]', organizerMarkup(day));
    }
    else if (action === 'orgdel') {
      const b = dayBoard(day), pg = b.pages.find(x => x.id === args.join(':'));
      if (pg && !pg.items.length && b.pages.length > 1) { const cur = curPage(day); b.pages = b.pages.filter(x => x !== pg); showPage(day, Math.max(0, b.pages.indexOf(cur))); save(); refresh(); announce('העמוד הריק נמחק'); }
      repaintDialog('[data-organizer]', organizerMarkup(day));
    }
    else if (action === 'orgsure') { orgSure = args[0] === 'yes'; repaintDialog('[data-organizer]', organizerMarkup(day)); if (orgSure) $('dt-overlay').querySelector('[data-action="orgauto"]')?.focus(); }
    else if (action === 'orgauto') {
      const pages = redistribute(day);
      orgSure = false; orgSel = new Set(); boardSel = null; save(); refresh();
      repaintDialog('[data-organizer]', organizerMarkup(day));
      announce(`התמונות חולקו ל־${pages === 1 ? 'עמוד אחד' : pages + ' עמודים'} וסודרו`);
    }
    else if (action === 'itemedit') { const it = boardSel && findItem(day, boardSel); if (it) (it.kind === 'text' ? textDialog : listDialog)(it); }
    else if (action === 'itemremove') { if (boardSel) { removeItem(day, boardSel); announce('הפריט הוסר מהעמוד'); } }
    else if (action.startsWith('item')) { const it = boardSel && findItem(day, boardSel); if (it) changeItem(day, it, action, args); }
    else if (action === 'pick') {
      const form = root.querySelector('[data-form="boardlist"]');
      form?.querySelectorAll('input[name=pick]').forEach(c => { c.checked = args[0] === 'all' || (args[0] === 'done') === (c.dataset.done === '1'); });
    }
  }
  function submitBoardForm(f, values) {
    const day = state.albumDay, id = f.dataset.bitem, it = id ? findItem(day, id) : null;
    if (f.dataset.form === 'boardtext') {
      const text = String(values.get('text') || '').trim();
      if (!text) return;
      if (it) { it.text = text; it.style = values.get('style'); boardSel = it.id; cardHeights.delete(it.id); }
      else boardSel = addItem(day, {kind:'text', text, style:String(values.get('style') || 'note')}).id;
      reflow(curPage(day));
      announce(it ? 'הטקסט עודכן' : 'הטקסט נוסף לעמוד');
    } else {
      const ids = values.getAll('pick'), key = String(values.get('list'));
      if (!ids.length) { announce('לא נבחרו פריטים'); return; }
      if (it) { it.ref = key; it.ids = ids; boardSel = it.id; cardHeights.delete(it.id); }
      else boardSel = addItem(day, {kind:'list', ref:key, ids}).id;
      reflow(curPage(day));
      announce(it ? 'הרשימה עודכנה' : 'הרשימה נוספה לעמוד');
    }
    save(); closeDialog(); refresh();
  }
  function contentsPage(n) {
    return wrap(n, eyebrow('A FEW DAYS / A WHOLE LITTLE WORLD') +
      `<h2>לא צריך לנסוע רחוק<br>כדי להיות במקום אחר.</h2><p class="dt-lede">יוצאים מהבית, עוצרים אצל איציק ובחומוס, וממשיכים אל סוף שבוע בגולן.</p>
       <div class="dt-page-content"><div class="dt-trip-summary"><div><strong>3</strong><span>ימים של חופשה</span></div><div><strong>${state.stops.length}</strong><span>תחנות בדרך</span></div><div><strong>1</strong><span>ספר שנשאר</span></div></div>
         <div class="dt-contents-list">${chapters.slice(1).map(c => `<button type="button" data-action="goto:${c.start}"><span>${c.name}</span><span>${String(c.start + 1).padStart(2, '0')}</span></button>`).join('')}</div>
         <div class="dt-settings"><h3>על הספר</h3>
           <label class="dt-preference"><input type="checkbox" data-quiet ${state.quiet ? 'checked' : ''}>דפדוף שקט, בלי תנועת דפים</label>
           ${reduced.matches ? '<p class="dt-small">המכשיר מבקש להפחית תנועה, ולכן הדפים מתחלפים בלי אנימציה.</p>' : ''}
           <div class="dt-controls">${button('ייצוא ספרון ל־PDF', 'export', 'accent')}</div>
           <p class="dt-small">ספרון A5 מעוצב: מסלול ומפה, רשימות, מתכונים, היומן והתמונות שלכם. הקובץ נוצר במכשיר ולא נשלח לשום מקום.</p>
           <p class="dt-small" data-save-state>${saveText()}</p>
           <div class="dt-controls">${button('בדיקת מערכת', 'syscheck', 'secondary')}</div>
           <p class="dt-small">משהו לא עובד? הבדיקה מראה מה תקין בטלפון הזה (מפה, מיקום, מצלמה, אחסון) ומכינה דוח קצר לשליחה.</p>
           <p class="dt-small">האיורים מקוריים לעיצוב הספר. הם אינם צילומים של מקום האירוח.</p></div></div>`, '', 'CONTENTS');
  }
  function pageHTML(n) {
    if (n === 0) return `<article class="dt-page dt-photo-cover" data-page="0" aria-label="כריכת הספר"><img src="${assets.journey}" alt="איור נוף גשום, בקתה ודרך בין הגבעות"><div class="dt-cover-lettering"><div>${eyebrow('A WEEKEND IN THE NORTH')}<div class="dt-cover-title">Day<br>tripping.</div></div><div class="dt-cover-bottom"><h2>גשם בדרך.<br>חום בבקתה.</h2><p class="dt-small">סטיב, רוני ורות · דצמבר 2026</p><p class="dt-swipe-hint">${swipeIcon}החליקו על הדף כדי לדפדף</p></div></div>${folio(0, 'VOLUME ONE')}</article>`;
    if (n === 1) return contentsPage(n);
    if (n === 2) return listPage(n, packGroup);
    if (n === 3) return listPage(n, shoppingGroup);
    if (n === 4) return routePage(n);
    if (n === 5) return alertsPage(n);
    if (n === 6) return wrap(n, `<span class="dt-ribbon" aria-hidden="true"></span><div class="dt-cook-title">${eyebrow('RECIPES FOR A LITTLE GETAWAY')}<h2>מטבח קטן.<br>תיאבון גדול.</h2><p class="dt-small">ארבעה מתכונים לחופשה איטית.<br>צמחוני, בלי בצל, עם מה שיש בבקתה.</p></div><img class="dt-kitchen-hero" src="${assets.kitchen}" alt="איור דפוס מקורי של פסטה, פטריות, שום וקפה על שולחן"><div class="dt-cover-actions"><span class="dt-small">קצת לבשל.<br>הרבה להיות יחד.</span>${button('למתכון הראשון', 'goto:7', 'accent')}</div>`, 'dt-cookbook-cover', 'THE CABIN COOKBOOK');
    if (n >= 7 && n <= 10) return recipePage(n, n - 7);
    if (n === 11) return wrap(n, eyebrow('GOOD FOOD / NO RUSH') +
      `<h2>ארבע סיבות<br>להישאר בפנים.</h2><p class="dt-lede">המתכונים נבנו לכיריים, סיר ומחבת. הכמויות מתעדכנות לפי מספר המנות שתבחרו.</p>
       <div class="dt-page-content"><div class="dt-contents-list">${recipes.map((r, i) => `<button type="button" data-action="goto:${i + 7}"><span>${r.titlePlain}</span><span>${r.time}</span></button>`).join('')}</div><div class="dt-line"></div>
         <p class="dt-hand-note">קול הגשם מבחוץ,<br>ריח של חמאה ושום בפנים.</p>${sticker(0)}${sticker(1)}</div>
       <div class="dt-controls">${button('לרשימת הקניות', 'goto:3', 'secondary')}</div>`, '', 'THE COOKBOOK INDEX');
    if (n === 12) return notesPage(n);
    if (n === 13) return notesListPage(n);
    if (n === 14) return uploadPage(n);
    if (n === 15) return galleryPage(n);
    if (n === 16) return `<article class="dt-page dt-photo-cover" data-page="16" aria-label="עמוד 17"><img src="${assets.journey}" alt="איור נוף לעטיפת האלבום" style="object-position:70% 55%"><div class="dt-cover-lettering"><div>${eyebrow('OUR FIRST LITTLE VOLUME')}<h2 style="font-size:46px">הימים<br>שניקח<br>איתנו.</h2></div><div><p class="dt-small">תמונות, מילים ומזכרות מהדרך.</p><div class="dt-controls">${button('פותחים את האלבום', 'goto:17', 'accent')}</div></div></div>${folio(n, 'THE FAMILY SCRAPBOOK')}</article>`;
    if (n === 17) return albumPage(n, state.albumDay);
    if (n === 18) return stickersPage(n);
    return wrap(n, eyebrow('MORE LITTLE GETAWAYS TO COME') + `<h2 style="font-size:48px;margin-top:30px">לא סוף<br>הדרך.</h2><div style="flex:1;display:flex;align-items:center;justify-content:center"><span class="dt-sticker" role="img" aria-label="דגלון מסע מאויר" style="background-position:100% 100%;width:235px;height:235px"></span></div><p class="dt-lede">כרך ראשון.<br>עוד הרבה דפים למלא.</p><div class="dt-controls">${button('בחזרה להתחלה', 'goto:0', 'secondary')}</div>`, '', 'UNTIL NEXT TIME');
  }

  /* ───────────── The book: spreads, bookmarks, committing a page ───────────── */
  const spreadBase = n => single ? n : n - (n % 2);
  const step = () => single ? 1 : 2;
  function makeSpread(n) {
    const b = spreadBase(n), div = document.createElement('div');
    div.className = 'dt-spread';
    div.innerHTML = pageHTML(b) + (single ? '' : pageHTML(b + 1));
    return div;
  }
  const chapterOf = n => chapters.reduce((a, c, i) => n >= c.start ? i : a, 0);

  const bookmarkNav = $('dt-chapters');
  bookmarkNav.innerHTML = chapters.map((c, i) => `<button type="button" class="dt-bookmark" data-tone="${i}" data-action="goto:${c.start}" aria-label="פרק ${c.name}"><span>${c.name}</span></button>`).join('');
  const bookmarks = [...bookmarkNav.children];

  function updateChrome() {
    const ch = chapterOf(cursor);
    bookmarks.forEach((b, i) => { if (i === ch) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    // On a very short screen (phone held sideways) the tabs scroll; keep the current one in view.
    if (bookmarkNav.scrollHeight > bookmarkNav.clientHeight + 1) {
      const b = bookmarks[ch];
      bookmarkNav.scrollTop = Math.max(0, b.offsetTop - (bookmarkNav.clientHeight - b.offsetHeight) / 2);
    }
    refreshSaveState();
  }
  function pageStatus() {
    const b = spreadBase(cursor), ch = chapters[chapterOf(cursor)].name;
    $('dt-pagestatus').textContent = ch + ' · ' + (single ? `עמוד ${b + 1} מתוך ${PAGE_COUNT}` : `עמודים ${b + 1}–${b + 2} מתוך ${PAGE_COUNT}`);
  }
  function commitSpread(el) { $('dt-stage').replaceChildren(el); currentSpread = el; updateChrome(); mountMaps(); measureCards(); }
  const captureDraft = () => {
    const f = root.querySelector('#dt-note-form');
    if (f) { state.draft = {text:f.elements.text.value, day:f.elements.day.value, type:f.elements.type.value}; save(); }
  };
  /* Re-render in place (no page turn), keeping focus and scroll positions. */
  function refresh() {
    const focus = document.activeElement;
    let selector = null;
    if (focus && currentSpread.contains(focus)) {
      const attr = [...focus.attributes].find(a => a.name.startsWith('data-'));
      if (attr) selector = `[${attr.name}="${CSS.escape(attr.value)}"]`;
    }
    const scrolls = [...currentSpread.querySelectorAll('.dt-page-content')].map(x => x.scrollTop);
    commitSpread(makeSpread(cursor));
    currentSpread.querySelectorAll('.dt-page-content').forEach((x, i) => { x.scrollTop = scrolls[i] || 0; });
    if (selector) currentSpread.querySelector(selector)?.focus({preventScroll:true});
  }
  function settleTurn(refocus) {
    rememberPosition();
    pageStatus();
    if (refocus) currentSpread.querySelector(`[data-action="${refocus}"]:not(:disabled)`)?.focus({preventScroll:true});
  }
  function flushPending() {
    if (pending !== null) { const next = pending; pending = null; if (next !== cursor) go(next); }
  }

  /* One purposeful turn per navigation: buttons, bookmarks, links and keys all come through here. */
  async function go(n, animate = true) {
    n = clampPage(n);
    if (busy) { pending = n; return; }
    captureDraft();
    if (spreadBase(n) === spreadBase(cursor)) {
      cursor = n; rememberPosition(); updateChrome();
      currentSpread.querySelector('[data-page="' + n + '"]')?.animate(
        [{boxShadow:'inset 0 0 0 3px #8fa5b9'}, {boxShadow:'inset 0 0 0 3px transparent'}], {duration:reduced.matches ? 0 : 800});
      return;
    }
    const previous = cursor, to = makeSpread(n), from = currentSpread;
    const active = document.activeElement;
    const refocus = active && from.contains(active) && ['prev', 'next'].includes(active.dataset.action) ? active.dataset.action : null;
    busy = true; cursor = n; updateChrome();
    let committed = false;
    const finish = () => { if (committed) return; committed = true; busy = false; commitSpread(layoutDirty ? makeSpread(cursor) : to); layoutDirty = false; };
    try {
      if (animate && motionAllowed()) {
        await window.DaytrippingPaper.turn({stage:$('dt-stage'), from, to, direction:n > previous ? 1 : -1, spread:!single, duration:single ? 1050 : 1180, onFinish:finish});
      } else finish();
    } catch { finish(); }
    finally { finish(); settleTurn(refocus); flushPending(); }
  }
  const turnBy = dir => go(spreadBase(cursor) + dir * step());

  /* ───────────── Swipe: the sheet follows the finger ───────────── */
  function setupGestures() {
    const stage = $('dt-stage');
    let g = null;
    const travel = () => stage.getBoundingClientRect().width * (single ? .95 : .85);

    function beginDrag(e, dx) {
      const dir = dx > 0 ? 1 : -1;                     // finger to the right = next page, as in a Hebrew book
      const target = spreadBase(cursor) + dir * step();
      if (target < 0 || target > LAST) { g = null; return; }   // nothing beyond the covers
      // The sheet starts at the dead-zone edge, not under the current finger, so a very fast flick still counts in full.
      g.dir = dir; g.target = target; g.xb = g.x0 + dir * 10;
      g.vx = (e.clientX - g.x0) / Math.max(1, performance.now() - g.t0);
      try { stage.setPointerCapture(g.id); } catch { /* the pointer may already be gone */ }
      if (!motionAllowed()) { g.mode = 'instant'; return; }
      captureDraft();
      const to = makeSpread(target), from = currentSpread;
      try {
        g.sheet = window.DaytrippingPaper.drag({
          stage, from, to, direction:dir, spread:!single, duration:single ? 1000 : 1100,
          onFinish() { busy = false; commitSpread(layoutDirty ? makeSpread(cursor) : to); layoutDirty = false; }
        });
      } catch { g = null; return; }
      busy = true;
      g.mode = 'drag';
    }

    async function endDrag(done, cancelled) {
      suppressClickUntil = performance.now() + 450;      // a swipe must never also be a tap
      const dx = (done.last.x - done.xb) * done.dir;
      if (done.mode === 'instant') {
        const fling = done.vx * done.dir > .45;
        if (!cancelled && (dx > 60 || (fling && dx > 24))) go(done.target, false);
        return;
      }
      const progress = done.sheet.progress();
      const fling = done.vx * done.dir > .45 && progress > .04;
      const turned = !cancelled && (progress > .3 || fling);
      if (turned) { cursor = done.target; updateChrome(); }
      try { await done.sheet.release(turned); } catch { /* the commit callback already ran or the sheet is gone */ }
      if (turned) settleTurn(null);
      else { busy = false; if (layoutDirty) { layoutDirty = false; commitSpread(makeSpread(cursor)); } }
      flushPending();
    }

    stage.addEventListener('pointerdown', e => {
      if (busy || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (e.target.closest('textarea,select,input:not([type=checkbox]),.dt-map,.dt-item')) return;   // a checkbox has no horizontal meaning; the map and the album items keep their own touches
      if (e.pointerType !== 'touch') {                   // mouse and pen: only from the paper edge, never from a control
        const r = stage.getBoundingClientRect(), x = e.clientX - r.left;
        if ((x > 56 && x < r.width - 56) || e.target.closest('button,a,label,img,.dt-photo-grid')) return;
      }
      g = {id:e.pointerId, x0:e.clientX, y0:e.clientY, t0:performance.now(), mode:'pending', last:{x:e.clientX, t:performance.now()}, vx:0};
    });
    stage.addEventListener('pointermove', e => {
      if (!g || e.pointerId !== g.id) return;
      const now = performance.now();
      if (g.mode === 'pending') {
        const dx = e.clientX - g.x0, ax = Math.abs(dx), ay = Math.abs(e.clientY - g.y0);
        if (ay > 14 && ay > ax) { g = null; return; }    // vertical scroll wins
        if (ax < 12 || ax < ay * 1.2) return;            // not clearly horizontal yet
        beginDrag(e, dx);
        if (!g) return;
        g.last = {x:e.clientX, t:now};
      }
      const dt = now - g.last.t;
      if (dt > 0) g.vx = g.vx * .6 + ((e.clientX - g.last.x) / dt) * .4;
      g.last = {x:e.clientX, t:now};
      if (g.mode === 'drag') g.sheet.set(Math.max(0, (e.clientX - g.xb) * g.dir) / travel());
    });
    const end = e => {
      if (!g || e.pointerId !== g.id) return;
      const done = g; g = null;
      if (done.mode === 'drag' || done.mode === 'instant') endDrag(done, e.type === 'pointercancel');
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    // The browser may start a vertical scroll after we saw the first pixels; drop the gesture cleanly.
    stage.addEventListener('lostpointercapture', e => { if (g && g.mode === 'pending' && e.pointerId === g.id) g = null; });
    root.addEventListener('click', e => { if (performance.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
  }

  /* ───────────── Dialogs ───────────── */
  function openDialog(markup) {
    captureDraft();
    dialogReturn = document.activeElement;
    const overlay = $('dt-overlay');
    overlay.innerHTML = `<section class="dt-dialog" role="dialog" aria-modal="true">${markup}</section>`;
    overlay.hidden = false;
    (overlay.querySelector('input[name],textarea,select') || overlay.querySelector('button'))?.focus();
  }
  function closeDialog() {
    if (exporting) exporting.abort();
    const overlay = $('dt-overlay');
    overlay.hidden = true; overlay.replaceChildren();
    const back = dialogReturn?.isConnected ? dialogReturn : bookmarkNav.querySelector('[aria-current=page]');
    back?.focus({preventScroll:true});
    dialogReturn = null;
  }

  /* ───────────── Route, map and places along the way ───────────── */
  const Geo = window.DaytrippingGeo, MapKit = window.DaytrippingMap;
  const ROUTE_CACHE = 'daytripping-route-v1';
  let routeState = {sig:'', status:'none', data:null}, routeTimer = 0, routeCtl = null;
  let selectedId = null, placing = null, live = null, liveWatch = null;
  let search = {q:'', status:'idle', results:[]}, searchCtl = null;
  let suggest = {status:'idle', items:[], sig:'', mode:'now'}, suggestCtl = null;
  let following = true, liveError = '', liveEta = null, etaJob = {at:0, lat:0, lon:0, id:'', ctl:null}, fixWaiters = [], livePauseTimer = 0;

  const placedStops = () => state.stops.filter(Geo.placed);
  const routeSig = () => placedStops().map(s => s.lat.toFixed(5) + ',' + s.lon.toFixed(5)).join('|');
  const wantedCats = () => Object.keys(Geo.CATEGORIES).filter(k => state.prefs[k]);
  const suggestSig = () => wantedCats().join(',') + '#' + (suggest.mode === 'now' ? 'r' + state.radius : 'd' + state.detour);
  const nextPlacedStop = () => state.stops.slice(state.stage + 1).find(Geo.placed) || null;
  const currentPlacedStop = () => {
    const here = state.stops[state.stage];
    return Geo.placed(here) ? here : (state.stops.slice(0, state.stage).reverse().find(Geo.placed) || placedStops()[0] || null);
  };
  const stopStateOf = i => i < state.stage ? 'past' : i === state.stage ? 'here' : 'next';
  const onRoutePages = () => cursor === 4 || cursor === 5 || (!single && (spreadBase(cursor) === 4));
  /* Re-render the visible pages after something asynchronous finished (never mid-turn). */
  function rerender() {
    if (busy) { layoutDirty = true; return; }
    if (onRoutePages()) refresh();
  }
  const mapInstances = () => ['route', 'suggest'].map(k => MapKit && MapKit.instance(k)).filter(m => m && m.el.isConnected);
  const invalidateMaps = () => mapInstances().forEach(m => m.invalidate());

  /* ── the data the maps draw ── */
  function mapData(key) {
    const route = routeState.data, pts = placedStops();
    const shown = route || (pts.length > 1 ? Geo.straightRoute(pts) : null);
    let passedIdx = null;
    const here = state.stops[state.stage];
    if (shown && Geo.placed(here)) { const j = pts.indexOf(here); if (j > 0 && shown.waypoints) passedIdx = shown.waypoints[j]; }
    return {
      stops: state.stops.map((x, i) => ({id:x.id, n:i + 1, name:x.name, lat:x.lat, lon:x.lon, state:stopStateOf(i)})),
      path: shown ? shown.path : null,
      approx: !!(shown && shown.approx) || routeState.status === 'loading',
      passedIdx,
      suggestions: [...suggest.items.map(x => ({id:x.id, lat:x.lat, lon:x.lon, cat:x.cat, name:x.name, added:x.added})),
        ...search.results.map((x, i) => ({id:'r' + i, lat:x.lat, lon:x.lon, cat:'search', name:x.name}))],
      selectedId,
      us: live ? {lat:live.lat, lon:live.lon, accuracy:live.accuracy, live:true} : null,
      placing: key === 'route' && placing ? {label: placing.id ? `נגעו במפה כדי למקם את ״${(state.stops.find(x => x.id === placing.id) || {}).name || 'התחנה'}״` : 'נגעו במפה כדי להוסיף תחנה חדשה'} : null
    };
  }
  function mountMaps() {
    if (!MapKit) return;
    currentSpread.querySelectorAll('.dt-map[data-map]').forEach(slot => {
      const key = slot.dataset.map;
      MapKit.create(slot, {
        key, label: key === 'route' ? 'מפת המסלול' : 'מפת ההצעות בדרך', data: () => mapData(key),
        onPin: (id, kind) => select(id, {fromMap:true}),
        onTap: placeAt, onCancelPlacing: cancelPlacing, onMove: moveStop,
        onUserMove: () => { if (following && live) { following = false; paintLive(); invalidateMaps(); } },
        controls: [{label:'המיקום שלנו', svg:icons.locate, onClick:locateControl, pressed:() => !!live && following}]
      });
    });
    // the location starts by itself on the route pages once the family has allowed it, and rests elsewhere
    const onMaps = !!currentSpread.querySelector('.dt-map[data-map]');
    clearTimeout(livePauseTimer);
    if (onMaps && state.prefs.live && liveWatch == null && !document.hidden) startLive({quiet:true});
    else if (!onMaps && liveWatch != null) livePauseTimer = setTimeout(() => { if (!fixWaiters.length && !onRoutePages()) pauseLive(); }, 90000);
  }

  /* ── selection: one highlight shared by the list rows, the suggestion cards and the map ── */
  function lookup(id) {
    return state.stops.find(x => x.id === id) || suggest.items.find(x => x.id === id) || (/^r\d+$/.test(id) ? search.results[Number(id.slice(1))] : null);
  }
  function select(id, {fromMap = false} = {}) {
    selectedId = selectedId === id && fromMap ? null : id;
    root.querySelectorAll('[data-stop],[data-suggest],[data-result]').forEach(el => {
      const mine = el.dataset.stop || el.dataset.suggest || el.dataset.result;
      el.classList.toggle('selected', mine === selectedId);
      const tools = el.querySelector('.dt-stop-tools');
      if (tools) tools.hidden = mine !== selectedId;
    });
    const item = selectedId && lookup(selectedId);
    if (item && Geo.placed(item)) {
      if (!fromMap) mapInstances().forEach(m => m.reveal(item.lat, item.lon));
      else {
        const row = [...root.querySelectorAll('[data-stop],[data-suggest],[data-result]')].find(el => (el.dataset.stop || el.dataset.suggest || el.dataset.result) === selectedId);
        row?.scrollIntoView({block:'nearest', behavior:reduced.matches ? 'auto' : 'smooth'});
      }
    }
    invalidateMaps();
  }

  /* ── driving route: ask the service, remember the answer, fall back to a straight line ── */
  function readRouteCache(sig) {
    try { const c = JSON.parse(localStorage.getItem(ROUTE_CACHE) || 'null'); return c && c.sig === sig ? c.data : null; } catch { return null; }
  }
  function writeRouteCache(sig, data) {
    try {
      const path = Geo.thin(data.path, 500);
      localStorage.setItem(ROUTE_CACHE, JSON.stringify({sig, data:{...data, path, waypoints:Geo.locateWaypoints(path, placedStops())}}));
    } catch { /* the cache is a courtesy */ }
  }
  function legFor(i) {
    const pts = placedStops(), a = state.stops[i], b = state.stops[i + 1];
    const j = pts.indexOf(a);
    if (j < 0 || pts[j + 1] !== b || !routeState.data || !routeState.data.legs[j]) return '';
    const leg = routeState.data.legs[j];
    return (routeState.data.approx ? 'בקו ישר, בערך ' : '') + Geo.km(leg.distance) + ' · ' + Geo.minutes(leg.duration);
  }
  function legText(id) {
    const i = state.stops.findIndex(x => x.id === id);
    const text = i < 0 ? '' : legFor(i);
    return text ? '↓ ' + text : '';
  }
  function routeSummaryHTML() {
    const r = routeState.data, pts = placedStops(), unplaced = state.stops.length - pts.length;
    let text;
    if (pts.length < 2) text = 'סמנו לפחות שתי תחנות במפה כדי לחשב מסלול.';
    else if (routeState.status === 'loading' && !r) text = 'מחשבים מסלול נסיעה…';
    else if (r && !r.approx) text = `<b>${Geo.km(r.distance)}</b> · כ־<b>${Geo.minutes(r.duration)}</b> נסיעה בין התחנות המסומנות`;
    else if (r) text = `בקו ישר, הערכה בלבד: כ־<b>${Geo.km(r.distance)}</b> · <b>${Geo.minutes(r.duration)}</b>. שירות המסלולים לא זמין כרגע.`;
    else text = 'מחשבים מסלול נסיעה…';
    if (unplaced) text += unplaced === 1 ? ' · תחנה אחת עוד לא סומנה במפה' : ` · ${unplaced} תחנות עוד לא סומנו במפה`;
    return text;
  }
  function paintRoute() {
    root.querySelectorAll('[data-route-summary]').forEach(el => { el.innerHTML = routeSummaryHTML(); });
    root.querySelectorAll('[data-leg]').forEach(el => { el.textContent = legText(el.dataset.leg); });
    mapInstances().forEach(m => m.refit());
  }
  function scheduleRoute(delay = 450) {
    const pts = placedStops(), sig = routeSig();
    clearTimeout(routeTimer);
    if (routeCtl) { routeCtl.abort(); routeCtl = null; }
    if (pts.length < 2) { routeState = {sig, status:'none', data:null}; paintRoute(); return; }
    if (sig === routeState.sig && routeState.data && !routeState.data.approx) return;
    const cached = readRouteCache(sig);
    if (cached) { routeState = {sig, status:'ok', data:cached}; paintRoute(); return; }
    routeState = {sig, status:'loading', data:null};
    paintRoute();
    routeTimer = setTimeout(async () => {
      const ctl = routeCtl = new AbortController();
      let data, status = 'ok';
      try { data = await Geo.route(pts, {signal:ctl.signal}); }
      catch { if (ctl.signal.aborted) return; data = Geo.straightRoute(pts); status = 'approx'; }
      if (routeCtl === ctl) routeCtl = null;
      if (routeSig() !== sig) return;
      routeState = {sig, status, data};
      if (status === 'ok') writeRouteCache(sig, data);
      paintRoute();
    }, delay);
  }

  /* ── editing the stops ── */
  const indexOfStop = id => state.stops.findIndex(x => x.id === id);
  function stageStopId() { return state.stops[state.stage] && state.stops[state.stage].id; }
  function keepStage(id) { const i = indexOfStop(id); state.stage = i < 0 ? Math.min(state.stage, state.stops.length - 1) : i; }

  function addStop(info) {
    const stop = {id:uid(), name:info.name, note:info.note || ''};
    if (Geo.placed(info)) { stop.lat = info.lat; stop.lon = info.lon; }
    const pts = placedStops(), keep = stageStopId();
    if (Geo.placed(stop) && pts.length) {
      const k = Geo.cheapestInsert(pts, stop);
      if (k >= pts.length) state.stops.push(stop); else state.stops.splice(state.stops.indexOf(pts[k - 1]) + 1, 0, stop);
    } else state.stops.push(stop);
    keepStage(keep);
    save(); scheduleRoute(); rerender();
    return stop;
  }
  function removeStop(id) {
    if (state.stops.length < 2) { announce('צריכה להישאר לפחות תחנה אחת במסלול'); return false; }
    const keep = stageStopId(), i = indexOfStop(id);
    if (i < 0) return false;
    state.stops.splice(i, 1);
    if (id === keep) state.stage = Math.min(i, state.stops.length - 1); else keepStage(keep);
    if (selectedId === id) selectedId = null;
    save(); scheduleRoute(); rerender();
    return true;
  }
  function moveStopBy(id, delta) {
    const i = indexOfStop(id), j = i + delta;
    if (i < 0 || j < 0 || j >= state.stops.length) return;
    const keep = stageStopId();
    [state.stops[i], state.stops[j]] = [state.stops[j], state.stops[i]];
    keepStage(keep);
    save(); scheduleRoute(); rerender();
    currentSpread.querySelector(`[data-stop="${CSS.escape(id)}"] [data-action="${delta < 0 ? 'stopup' : 'stopdown'}:${CSS.escape(id)}"]`)?.focus({preventScroll:true});
  }
  function moveStop(id, lat, lon, final) {                   // a pin dragged on the map
    const s = state.stops.find(x => x.id === id);
    if (!s) return;
    s.lat = lat; s.lon = lon;
    invalidateMaps();
    if (final) { save(); scheduleRoute(); announce(`״${s.name}״ הוזזה במפה`); }
  }
  function startPlacing(id) {
    placing = {id};
    closeDialog();
    const target = id && state.stops.find(x => x.id === id);
    if (target && Geo.placed(target)) mapInstances().forEach(m => m.reveal(target.lat, target.lon));
    invalidateMaps();
    announce(id ? 'נגעו במקום במפה כדי למקם את התחנה' : 'נגעו במקום במפה כדי להוסיף תחנה');
  }
  function cancelPlacing() { placing = null; invalidateMaps(); }
  async function placeAt(lat, lon) {
    if (!placing) return;
    const {id} = placing;
    placing = null;
    if (id) {
      const s = state.stops.find(x => x.id === id);
      if (!s) return;
      s.lat = lat; s.lon = lon;
      selectedId = id;
      save(); scheduleRoute(); rerender(); announce(`״${s.name}״ סומנה במפה`);
    } else {
      const stop = addStop({name:'תחנה חדשה', note:'סומנה במפה', lat, lon});
      selectedId = stop.id;
      announce('תחנה חדשה נוספה למסלול');
      try {
        const name = await Geo.reverse(lat, lon);
        const now = state.stops.find(x => x.id === stop.id);
        if (name && now && now.name === 'תחנה חדשה') { now.name = name; save(); rerender(); }
      } catch { /* the name stays editable */ }
    }
  }
  function editStopDialog(id) {
    const s = state.stops.find(x => x.id === id);
    if (!s) return;
    openDialog(`<h2>עריכת תחנה ${indexOfStop(id) + 1}</h2>
      <form data-form="editstop" data-stop="${s.id}">
        <label class="dt-field"><span>שם התחנה</span><input type="text" name="name" value="${esc(s.name)}" required maxlength="150"></label>
        <label class="dt-field"><span>הערה קטנה</span><input type="text" name="note" value="${esc(s.note)}" maxlength="200"></label>
        <p class="dt-small">${Geo.placed(s) ? 'התחנה מסומנת במפה. אפשר גם לגרור אותה במפה אחרי שבוחרים בה.' : 'התחנה עוד לא סומנה במפה, ולכן היא לא נכללת בחישוב המסלול.'}</p>
        <div class="dt-controls"><button class="dt-button" type="submit">שמירה</button>${button(Geo.placed(s) ? 'הזזה במפה' : 'סימון במפה', 'stopplace:' + s.id, 'secondary')}</div>
        <div class="dt-controls">${state.stops.length > 1 ? button('הסרת התחנה', 'stopremove:' + s.id, 'secondary') : ''}${button('ביטול', 'close', 'secondary')}</div>${state.stops.length > 1 ? '' : '<p class="dt-small">זו התחנה היחידה במסלול, ולכן אי אפשר להסיר אותה.</p>'}
      </form>`);
  }

  /* ── place search (one request per tap) ── */
  async function runSearch(q) {
    if (searchCtl) searchCtl.abort();
    const ctl = searchCtl = new AbortController();
    search = {q, status:'busy', results:[]}; selectedId = null;
    rerender();
    try {
      const near = placedStops()[Math.min(state.stage, placedStops().length - 1)] || null;
      const results = await Geo.search(q, {near, signal:ctl.signal});
      if (searchCtl !== ctl) return;
      search = {q, status:'done', results};
    } catch {
      if (searchCtl !== ctl) return;
      search = {q, status:'error', results:[]};
    }
    searchCtl = null;
    rerender();
    if (search.results.length) mapInstances().forEach(m => m.fitTo(search.results));
    currentSpread.querySelector('.dt-result')?.scrollIntoView({block:'nearest'});
  }

  /* ── places: near us now, or along what is left of the route ── */
  function paintSuggest() {
    root.querySelectorAll('[data-suggest-block]').forEach(el => { el.innerHTML = suggestBlock(); });
  }
  const NEAR_CACHE = 'daytripping-near-v1';
  function stepText(st) {
    if (st.source === 'overpass') return st.endpoint === Geo.OVERPASS[0] ? 'שואלים את שרת המקומות של OpenStreetMap…' : 'השרת הראשי לא ענה, מנסים שרת נוסף…';
    if (st.source === 'nominatim') return `השרתים עמוסים, אז מחפשים בדרך איטית יותר… (${st.step})`;
    return 'מחפשים…';
  }
  function showStep(ctl, text) {
    if (suggestCtl !== ctl) return;
    suggest.step = text;
    root.querySelectorAll('[data-suggest-status]').forEach(el => { el.textContent = text; });
  }
  function writeNearCache(sg) {
    try {
      localStorage.setItem(NEAR_CACHE, JSON.stringify({at:sg.at, origin:{lat:+sg.origin.lat.toFixed(3), lon:+sg.origin.lon.toFixed(3)}, cats:wantedCats(), radius:state.radius, items:sg.items, source:sg.source}));
    } catch { /* a courtesy for offline moments */ }
  }
  function readNearCache(origin, cats) {
    try {
      const c = JSON.parse(localStorage.getItem(NEAR_CACHE) || 'null');
      if (!c || Date.now() - c.at > 86400000 || !cats.every(k => c.cats.includes(k))) return null;
      if (Geo.haversine([c.origin.lat, c.origin.lon], [origin.lat, origin.lon]) > 3000) return null;
      const items = c.items.filter(x => cats.includes(x.cat)).map(x => ({...x, off:Geo.haversine([origin.lat, origin.lon], [x.lat, x.lon]), added:false})).sort((a, b) => a.off - b.off);
      return {items, at:c.at, source:c.source};
    } catch { return null; }
  }
  /* The part of the route still ahead: from where we are (or the current stop) to the end. */
  function pathAhead() {
    const pts = placedStops(), r = routeState.data;
    const full = r && !r.approx ? r.path : pts.map(x => [x.lat, x.lon]);
    if (full.length < 2) return full;
    let from = 0;
    if (live) from = Geo.nearestOnPath(full, [live.lat, live.lon]).index;
    else if (r && r.waypoints) { const j = pts.indexOf(state.stops[state.stage]); if (j > 0) from = r.waypoints[j] || 0; }
    const rest = full.slice(from);
    return rest.length > 1 ? rest : full;
  }
  function finishSuggest(ctl) {
    suggestCtl = null;
    rerender();
    const pts = suggest.items.slice(0, 14);
    if (pts.length) mapInstances().forEach(m => m.fitTo(suggest.mode === 'now' && suggest.origin ? [suggest.origin, ...pts] : pts));
    currentSpread.querySelector('.dt-near-from, .dt-warn')?.scrollIntoView({block:'nearest', behavior:reduced.matches ? 'auto' : 'smooth'});
    const n = suggest.items.length;
    announce(suggest.status === 'done' ? (n ? `נמצאו ${n} מקומות ${suggest.mode === 'now' ? 'בסביבה' : 'לאורך המסלול'}` : 'לא נמצאו מקומות בטווח הזה') : 'החיפוש לא הצליח כרגע');
  }
  async function runNearNow() {
    const cats = wantedCats();
    if (!cats.length) { announce('בחרו לפחות סוג אחד של מקום'); return; }
    if (suggestCtl) suggestCtl.abort();
    const ctl = suggestCtl = new AbortController();
    suggest = {status:'busy', items:[], sig:'', mode:'now', step:'מאתרים את המיקום שלנו…'};
    suggest.sig = suggestSig(); selectedId = null;
    rerender();
    let origin = null;
    try {
      const fix = await waitForFix(20000);
      origin = {lat:fix.lat, lon:fix.lon, label:'המיקום שלנו', accuracy:fix.accuracy};
    } catch (reason) {
      const here = currentPlacedStop();
      if (here) origin = {lat:here.lat, lon:here.lon, label:`התחנה ״${here.name}״`, fallback:String(reason || 'none')};
    }
    if (suggestCtl !== ctl) return;
    if (!origin) { suggest = {...suggest, status:'error', error:'nolocation'}; finishSuggest(ctl); return; }
    suggest.origin = origin;
    showStep(ctl, 'מחפשים מקומות בסביבה…');
    try {
      const r = await Geo.nearby({point:origin, categories:cats, radius:state.radius * 1000, signal:ctl.signal, perCategory:8, onStep:st => showStep(ctl, stepText(st))});
      if (suggestCtl !== ctl) return;
      suggest = {status:'done', items:r.items.map(x => ({...x, added:false})), sig:suggest.sig, mode:'now', origin, source:r.source, at:Date.now()};
      writeNearCache(suggest);
    } catch {
      if (suggestCtl !== ctl) return;
      const cached = readNearCache(origin, cats);
      suggest = cached ? {status:'done', items:cached.items, sig:suggest.sig, mode:'now', origin, source:cached.source, at:cached.at, cached:true}
        : {status:'error', items:[], sig:suggest.sig, mode:'now', origin, error:'service'};
    }
    finishSuggest(ctl);
  }
  async function runSuggest() {
    const cats = wantedCats(), pts = placedStops();
    if (!cats.length) { announce('בחרו לפחות סוג אחד של מקום'); return; }
    if (!pts.length) { announce('סמנו קודם תחנה אחת לפחות במפה'); return; }
    if (suggestCtl) suggestCtl.abort();
    const ctl = suggestCtl = new AbortController();
    suggest = {status:'busy', items:[], sig:'', mode:'route', step:'מחפשים לאורך המסלול…'};
    suggest.sig = suggestSig(); selectedId = null;
    rerender();
    try {
      const path = pathAhead();
      const radius = Math.max(1000, Math.min(9000, state.detour * 300));
      const r = await Geo.nearby({path:path.length > 1 ? path : null, point:currentPlacedStop() || pts[0], categories:cats, radius, signal:ctl.signal, perCategory:6, onStep:st => showStep(ctl, stepText(st))});
      if (suggestCtl !== ctl) return;
      suggest = {status:'done', items:r.items.map(x => ({...x, added:false})), sig:suggest.sig, mode:'route', source:r.source, at:Date.now()};
    } catch {
      if (suggestCtl !== ctl) return;
      suggest = {status:'error', items:[], sig:suggest.sig, mode:'route', error:'service'};
    }
    finishSuggest(ctl);
  }

  /* ── "us", live: the phone's location on both maps and in the plans. Kept in memory only (never saved);
     it leaves the phone only as the starting point of a search or a route the family asks for. ── */
  const nativeLocation = () => { try { const app = nativeApp(); return app && app.locationStatus ? JSON.parse(app.locationStatus()) : null; } catch { return null; } };
  function settleWaiters(fix, reason) {
    const list = fixWaiters; fixWaiters = [];
    list.forEach(w => { clearTimeout(w.timer); if (fix) w.resolve(fix); else w.reject(reason); });
  }
  function waitForFix(ms) {
    if (live && Date.now() - live.at < 120000) return Promise.resolve(live);
    if (!navigator.geolocation) return Promise.reject('unsupported');
    return new Promise((resolve, reject) => {
      const w = {resolve, reject};
      w.timer = setTimeout(() => { fixWaiters = fixWaiters.filter(x => x !== w); reject(liveError || 'timeout'); }, ms);
      fixWaiters.push(w);
      startLive({quiet:true});
    });
  }
  function pauseLive() {
    if (liveWatch != null) navigator.geolocation.clearWatch(liveWatch);
    liveWatch = null;
  }
  function startLive({quiet = false} = {}) {
    if (liveWatch != null) return;
    if (!navigator.geolocation) { liveError = 'unsupported'; paintLive(); settleWaiters(null, 'unsupported'); return; }
    const phone = nativeLocation();
    if (phone && phone.enabled === false) { liveError = 'off'; paintLive(); settleWaiters(null, 'off'); return; }
    liveError = '';
    let first = !live;
    if (!quiet) announce('מאתרים את המיקום שלנו…');
    liveWatch = navigator.geolocation.watchPosition(pos => {
      const c = pos.coords;
      live = {lat:c.latitude, lon:c.longitude, accuracy:c.accuracy || 0, at:Date.now()};
      liveError = '';
      if (!state.prefs.live) { state.prefs.live = true; save(); }
      if (first) {
        first = false; following = true;
        mapInstances().forEach(m => m.focus(live.lat, live.lon, Math.max(13, Math.min(15, m.view ? m.view.zoom : 13))));
        if (!quiet) announce('המיקום שלנו מסומן במפה');
      } else if (following) mapInstances().forEach(m => m.reveal(live.lat, live.lon));
      updateEta();
      invalidateMaps(); paintLive();
      settleWaiters(live);
    }, err => {
      if (err.code === 1) {
        pauseLive(); liveError = 'denied';
        if (state.prefs.live) { state.prefs.live = false; save(); }
        settleWaiters(null, 'denied');
      } else {
        const phoneNow = nativeLocation();
        liveError = phoneNow && phoneNow.enabled === false ? 'off' : (err.code === 3 ? 'timeout' : 'unavailable');
        if (liveError === 'off') { pauseLive(); settleWaiters(null, 'off'); }
      }
      paintLive();
    }, {enableHighAccuracy:true, maximumAge:15000, timeout:30000});
    paintLive();
  }
  function stopLive(message) {
    pauseLive();
    live = null; liveEta = null; liveError = ''; following = true;
    if (state.prefs.live) { state.prefs.live = false; save(); }
    settleWaiters(null, 'stopped');
    invalidateMaps(); paintLive();
    if (message) announce(message);
  }
  /* The location button on the maps: start; when the map has wandered off, come back to us; otherwise stop. */
  function locateControl() {
    if (live && liveWatch != null) {
      if (!following) { following = true; mapInstances().forEach(m => m.focus(live.lat, live.lon)); invalidateMaps(); paintLive(); return; }
      stopLive('הפסקנו להציג את המיקום'); return;
    }
    liveError = ''; following = true;
    startLive();
  }
  /* Driving time from where we are to the next stop: asked again after a kilometre or three minutes. */
  function updateEta() {
    const next = nextPlacedStop();
    if (!live || !next) { liveEta = null; return; }
    const moved = etaJob.lat ? Geo.haversine([etaJob.lat, etaJob.lon], [live.lat, live.lon]) : Infinity;
    if (etaJob.ctl || (etaJob.id === next.id && moved < 1000 && Date.now() - etaJob.at < 180000)) return;
    const ctl = new AbortController();
    etaJob = {at:Date.now(), lat:live.lat, lon:live.lon, id:next.id, ctl};
    Geo.route([{lat:live.lat, lon:live.lon}, next], {signal:ctl.signal})
      .then(r => { liveEta = {id:next.id, distance:r.distance, duration:r.duration}; })
      .catch(() => { if (liveEta && liveEta.id !== next.id) liveEta = null; })
      .finally(() => { if (etaJob.ctl === ctl) etaJob.ctl = null; paintLive(); });
  }
  const roundAccuracy = a => a < 100 ? Math.max(5, Math.round(a / 10) * 10) : Math.round(a / 50) * 50;
  function liveHTML() {
    const app = nativeApp();
    if (live) {
      const next = nextPlacedStop(), lines = [`<b>${usIcon} המיקום שלנו מוצג במפה</b> <span class="dt-small">דיוק כ־${Geo.km(roundAccuracy(live.accuracy))}${following ? '' : ' · המפה לא עוקבת כרגע'}</span>`];
      let extra = '';
      if (next) {
        const air = Geo.haversine([live.lat, live.lon], [next.lat, next.lon]);
        if (air < Math.max(350, Math.min(1000, live.accuracy))) { lines.push(`<span class="dt-arrive">נראה שהגענו ל״${esc(next.name)}״.</span>`); extra = button('כן, הגענו', 'arrived:' + next.id, 'accent'); }
        else {
          const eta = liveEta && liveEta.id === next.id ? liveEta : null;
          lines.push(`עד ״${esc(next.name)}״: ${eta ? `<b>${Geo.km(eta.distance)}</b> · כ־<b>${Geo.minutes(eta.duration)}</b> נסיעה` : `${Geo.km(air)} בקו ישר`}`);
        }
      }
      return `<div class="dt-live on">${lines.map(l => `<p>${l}</p>`).join('')}<div class="dt-controls">${extra}${following ? '' : button('חזרה למיקום שלנו', 'follow', 'secondary')}${button('הסתרת המיקום', 'locateoff', 'secondary')}</div></div>`;
    }
    if (liveWatch != null) return `<div class="dt-live wait"><p role="status">${liveError === 'timeout' || liveError === 'unavailable' ? 'מחפשים קליטת מיקום… בשטח פתוח זה מהיר יותר.' : 'מאתרים את המיקום שלנו…' + (app ? ' בפעם הראשונה הטלפון ישאל אם לאשר.' : '')}</p></div>`;
    if (liveError === 'denied') return `<div class="dt-live err"><p><b>אין אישור למיקום.</b> ${app ? 'אפשר לאשר בהגדרות האפליקציה: הרשאות ← מיקום ← לאשר בזמן השימוש.' : 'אפשר לאשר מיקום בהגדרות האתר בדפדפן.'}</p><div class="dt-controls">${app && app.openAppSettings ? button('פתיחת ההגדרות', 'opensettings', 'secondary') : ''}${button('לנסות שוב', 'locate', 'secondary')}</div></div>`;
    if (liveError === 'off') return `<div class="dt-live err"><p><b>המיקום כבוי בטלפון.</b> צריך להדליק אותו כדי שהמפה תדע איפה אנחנו.</p><div class="dt-controls">${app && app.openLocationSettings ? button('הדלקת המיקום', 'openlocation', 'secondary') : ''}${button('לנסות שוב', 'locate', 'secondary')}</div></div>`;
    if (liveError === 'unsupported') return '<div class="dt-live err"><p>המכשיר הזה לא מאפשר לאתר מיקום.</p></div>';
    return `<div class="dt-live"><div class="dt-controls">${button('להציג את המיקום שלנו', 'locate', 'secondary')}</div><p class="dt-small">כשמאשרים, המפה עוקבת אחרינו, מראה כמה נשאר לתחנה הבאה ומוצאת מקומות לידנו. המיקום לא נשמר.</p></div>`;
  }
  /* Repaint the live blocks only when their words changed, and keep the keyboard focus where it was. */
  function paintLive() {
    const html = liveHTML();
    root.querySelectorAll('[data-live-status]').forEach(el => {
      if (el._html === html) return;
      const focused = el.contains(document.activeElement) ? document.activeElement.dataset.action : null;
      el.innerHTML = html; el._html = html;
      if (focused) el.querySelector(`[data-action="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
    });
  }

  /* ───────────── Photos (IndexedDB, with an honest session-only fallback) ───────────── */
  async function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('daytripping-book-photos', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('photos', {keyPath:'id'});
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  async function photoWrite(action, value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos')[action](value);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
  }
  async function photoSize(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img.naturalWidth && img.naturalHeight ? {w:img.naturalWidth, h:img.naturalHeight} : null;
    } catch { return null; } finally { URL.revokeObjectURL(url); }
  }
  async function loadPhotos() {
    try {
      const db = await openDB();
      const data = await new Promise((resolve, reject) => {
        const req = db.transaction('photos', 'readonly').objectStore('photos').getAll();
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
      });
      // photos kept before 2.1 have no size on record; the album lays pages out by shape, so measure them once
      for (const rec of data.filter(r => r.file && !(r.w > 0 && r.h > 0))) {
        const size = await photoSize(rec.file);
        if (size) { rec.w = size.w; rec.h = size.h; photoWrite('put', rec).catch(() => {}); }
      }
      photos = data.map(p => ({...p, persisted:true, url:URL.createObjectURL(p.file)}));
      photosReady = true;
      if (busy) layoutDirty = true; else if (cursor >= 14 && cursor <= 17) refresh();
    } catch { photosReady = true; /* no IndexedDB here: photos stay session-only */ }
    pullNativePhotos();
  }
  /* Every photo is redrawn once when it arrives: upright (the camera's turn applied), at most 2400 px on its long side,
     as a JPEG without the camera's hidden details, so the location a phone writes into a photo never enters the book.
     That keeps the album quick and the booklet small. */
  const PHOTO_EDGE = 2400;
  const isHeic = f => /hei[cf]/i.test(f.type || '') || /\.(heic|heif)$/i.test(f.name || '');
  async function normalizePhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const w0 = img.naturalWidth, h0 = img.naturalHeight;
      if (!w0 || !h0) throw new Error('empty image');
      const scale = Math.min(1, PHOTO_EDGE / Math.max(w0, h0));
      const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fbf6e8'; ctx.fillRect(0, 0, w, h);     // a transparent picture lands on paper, not on black
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .86));
      canvas.width = canvas.height = 0;
      if (!blob) throw new Error('encode failed');
      return {blob, w, h};
    } finally { URL.revokeObjectURL(url); }
  }
  /* Keeps one photo: on the device (IndexedDB) when possible, otherwise for this visit only. */
  let askedPersist = false;
  async function addPhoto({id, day, blob, name, w, h}) {
    const p = {id, day, file:blob, name:name || 'photo.jpg', w, h, added:Date.now()};
    let persisted = true;
    try { await photoWrite('put', p); } catch { persisted = false; }
    if (persisted && !askedPersist && navigator.storage && navigator.storage.persist) { askedPersist = true; navigator.storage.persist().catch(() => {}); }
    photos.push({...p, url:URL.createObjectURL(blob), persisted});
    return persisted;
  }
  function photoStatus(text) {
    document.querySelectorAll('[data-photo-status]').forEach(el => { el.textContent = text; });
  }
  const photoCountText = n => n === 1 ? 'תמונה אחת נוספה' : `${n} תמונות נוספו`;
  function photosArrived(day, added, temporary, notes) {
    if (busy) layoutDirty = true; else refresh();
    const where = added ? ` לאלבום של יום ${day}` : '';
    const text = (added ? photoCountText(added) + where + (temporary ? ' · זמניות עד סגירת הדף' : '') : 'לא נוספו תמונות') + notes.map(x => ' · ' + x).join('');
    photoStatus(text);
    announce(text);
    if (added && !$('dt-overlay').hidden && $('dt-overlay').querySelector('[data-photo-dialog]')) closeDialog();
  }
  /* The browser's way: files from the photo picker or the camera, one at a time. */
  async function importPhotos(files, day) {
    let added = 0, temporary = false, heic = 0, broken = 0, huge = 0;
    const list = files.filter(f => f && f.size);
    for (const [i, file] of list.entries()) {
      photoStatus(list.length > 1 ? `מכינים את התמונות… ${i + 1} מתוך ${list.length}` : 'מכינים את התמונה…');
      if (file.size > 60 * 1024 * 1024) { huge++; continue; }
      try {
        const {blob, w, h} = await normalizePhoto(file);
        if (!(await addPhoto({id:uid(), day, blob, name:file.name, w, h}))) temporary = true;
        added++;
      } catch { if (isHeic(file)) heic++; else broken++; }
    }
    const notes = [];
    if (heic) notes.push(heic === 1 ? 'תמונת HEIC אחת לא נפתחת בדפדפן הזה (באפליקציה היא כן נפתחת)' : `${heic} תמונות HEIC לא נפתחות בדפדפן הזה (באפליקציה הן כן נפתחות)`);
    if (broken) notes.push(broken === 1 ? 'קובץ אחד לא נפתח כתמונה' : `${broken} קבצים לא נפתחו כתמונה`);
    if (huge) notes.push(huge === 1 ? 'קובץ אחד גדול מדי' : `${huge} קבצים גדולים מדי`);
    photosArrived(day, added, temporary, notes);
  }

  /* The Android app's way: the phone's own photo picker and camera. The phone makes each photo small and upright
     (HEIC included), keeps it in the app's private folder until the book has stored it, and only then lets it go,
     so a photo survives even when Android closes the app while the camera is open. */
  const nativePhotos = () => { const app = nativeApp(); return app && typeof app.pickPhotos === 'function' ? app : null; };
  const nativeSeen = new Set();
  let nativePulling = false, nativeAgain = false, nativeFailed = 0;
  async function pullNativePhotos() {
    const app = nativePhotos();
    if (!app || !photosReady) return;
    if (nativePulling) { nativeAgain = true; return; }
    nativePulling = true;
    let added = 0, temporary = false, failed = 0, lastDay = state.albumDay;
    try {
      do {
        nativeAgain = false;
        let pending = {items:[]};
        try { pending = JSON.parse(app.pendingPhotos()) || pending; } catch { /* nothing waiting */ }
        for (const item of pending.items || []) {
          if (!item || !/^[\w-]{1,64}$/.test(item.id) || nativeSeen.has(item.id)) continue;
          nativeSeen.add(item.id);
          const id = 'n-' + item.id;
          if (photos.some(p => p.id === id && p.persisted)) { app.ackPhoto(item.id); continue; }
          try {
            const res = await fetch('/__incoming/' + item.id + '.jpg', {cache:'no-store'});
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const blob = await res.blob();
            const day = days.includes(item.day) ? item.day : state.albumDay;
            const kept = await addPhoto({id, day, blob, name:item.name, w:item.w, h:item.h});
            if (kept) app.ackPhoto(item.id); else temporary = true;   // not stored here: the phone keeps it for the next visit
            added++; lastDay = day;
          } catch { nativeSeen.delete(item.id); failed++; }
        }
      } while (nativeAgain);
    } finally { nativePulling = false; }
    const notes = [];
    failed += nativeFailed; nativeFailed = 0;
    if (failed) notes.push(failed === 1 ? 'תמונה אחת לא נפתחה' : `${failed} תמונות לא נפתחו`);
    if (added || notes.length) photosArrived(lastDay, added, temporary, notes);
  }
  /* Called by the app: {type:'busy', done, total} while photos are prepared, then {type:'ready', failed},
     or {type:'cancelled'} / {type:'nocamera'} / {type:'nopicker'}. */
  window.dtNativePhotos = ev => {
    ev = ev || {};
    if (ev.type === 'busy') photoStatus(ev.total > 1 ? `מכינים את התמונות… ${Math.min(ev.done + 1, ev.total)} מתוך ${ev.total}` : 'מכינים את התמונה…');
    else if (ev.type === 'ready') { nativeFailed += ev.failed || 0; pullNativePhotos(); }
    else if (ev.type === 'cancelled') { photoStatus(''); albumTarget = null; }
    else if (ev.type === 'nocamera') { photoStatus('לא נמצאה בטלפון אפליקציית מצלמה'); announce('לא נמצאה בטלפון אפליקציית מצלמה'); }
    else if (ev.type === 'nopicker') { photoStatus('לא נמצא בטלפון בוחר תמונות'); announce('לא נמצא בטלפון בוחר תמונות'); }
  };
  function startNativePhotos(kind, day) {
    const app = nativePhotos();
    if (!app) return false;
    const answer = String(kind === 'shot' ? app.takePhoto(day) : app.pickPhotos(day));
    if (!answer.startsWith('ok')) {
      const text = answer === 'err:nocamera' ? 'לא נמצאה בטלפון אפליקציית מצלמה' : 'לא הצלחנו לפתוח את התמונות של הטלפון';
      photoStatus(text); announce(text);
      return true;
    }
    photoStatus(kind === 'shot' ? 'המצלמה נפתחה…' : 'בוחרים תמונות…');
    return true;
  }
  /* The two ways in, the same on the photos page and in the album's "add" menu. */
  function photoButtons(day, where) {
    const app = nativePhotos();
    if (app) {
      const camera = String(app.cameraAvailable ? app.cameraAvailable() : 'true') !== 'false';
      return `<div class="dt-photo-ways">
        <button type="button" class="dt-upload" data-action="photopick:${esc(day)}:${where}"><span class="dt-upload-symbol">+</span><strong>בחירה מהגלריה</strong><span class="dt-small">אפשר לבחור כמה תמונות יחד</span></button>
        ${camera ? `<button type="button" class="dt-upload dt-camera-app" data-action="photoshot:${esc(day)}:${where}"><span class="dt-upload-symbol" aria-hidden="true">◉</span><strong>צילום עכשיו</strong><span class="dt-small">המצלמה של הטלפון, והתמונה נכנסת ישר לספר</span></button>` : ''}
      </div>`;
    }
    return `<div class="dt-photo-ways">
      <label class="dt-upload"><span class="dt-upload-symbol">+</span><strong>בחירת תמונות</strong><span class="dt-small">מהגלריה או מהקבצים · כמה יחד</span><input type="file" accept="image/*" multiple data-photo-input data-day="${esc(day)}"></label>
      <label class="dt-upload dt-camera"><span class="dt-upload-symbol" aria-hidden="true">◉</span><strong>צילום עכשיו</strong><span class="dt-small">פותח את המצלמה, והתמונה נכנסת ישר לספר</span><input type="file" accept="image/*" capture="environment" data-photo-input data-day="${esc(day)}"></label>
    </div>`;
  }
  function photoDialog() {
    const day = state.albumDay;
    albumTarget = {day, page:curPage(day).id, until:Date.now() + 10 * 60000};
    openDialog(`<div data-photo-dialog><h2>תמונות לעמוד</h2><p class="dt-small">התמונות ייכנסו לעמוד ${pageIndex(day) + 1} של יום ${esc(day)}, ומה שלא נכנס יפתח עמודים חדשים אחריו. העמוד מסתדר מעצמו, ואפשר להזיז הכול אחר כך.</p>
      ${photoButtons(day, 'album')}<p class="dt-small dt-photo-status" role="status" data-photo-status></p>
      <div class="dt-controls">${button('סגירה', 'close', 'secondary')}</div></div>`);
  }

  /* ───────────── Booklet: export the book as a designed A5 PDF ───────────── */
  const coverText = {eyebrow:'A WEEKEND IN THE NORTH', headline:['גשם בדרך.', 'חום בבקתה.'], credit:'סטיב, רוני ורות · דצמבר 2026'};
  /* The album pages as the family arranged them, one booklet page each (empty ones left out): plain data the booklet can draw. */
  function bookletBoard(day) {
    syncBoard(day);
    const pages = dayBoard(day).pages.map(pg => pg.items.slice().sort((p, q) => p.z - q.z).map(it => {
      const base = {kind:it.kind, x:it.x, y:it.y, w:it.w, r:it.r, flip:!!it.flip};
      if (it.kind === 'sticker') { const s = stickerById[it.ref]; return s ? {...base, src:s.src || '', sprite:s.sprite ? s.index : -1, ratio:s.ratio} : null; }
      if (it.kind === 'photo') { const p = photos.find(x => x.id === it.ref); return p ? {...base, url:p.url, caption:day, a:it.a || .8, frame:it.frame === 'thin' ? 'thin' : 'pol', tape:it.tape || 0} : null; }
      if (it.kind === 'note') { const n = state.notes.find(x => x.id === it.ref); return n ? {...base, title:n.type, text:n.text} : null; }
      if (it.kind === 'text') return {...base, style:textStyles[it.style] ? it.style : 'note', text:String(it.text || '').slice(0, 600)};
      const rows = (state.lists[it.ref] || []).filter(x => (it.ids || []).includes(x.id)).map(x => ({text:x.text, done:!!x.done}));
      return {...base, title:listNames[it.ref] || 'רשימה', rows};
    }).filter(Boolean)).filter(items => items.length);
    return pages.length ? pages : [[]];
  }
  function bookletContent() {
    const r = routeState.data, amount = i => state.servings[i] || 2;
    const byDay = {};
    days.forEach(d => { byDay[d] = photos.filter(p => p.day === d).map(p => ({url:p.url})); });
    const map = MapKit ? () => MapKit.snapshot({data:{...mapData('booklet'), selectedId:null, us:null, suggestions:[]}, width:520, height:340, dpr:3}) : null;
    return {
      title:'Daytripping — הספר של הדרך', cover:coverText,
      contentsLede:'יוצאים מהבית, עוצרים אצל איציק ובחומוס, וממשיכים אל סוף שבוע בגולן.',
      days, map,
      chapters:[{key:'route', name:'מסלול', hint:'מפה, תחנות וכמה זמן בדרך'}, {key:'lists', name:'רשימות', hint:'מה אורזים'}, {key:'shopping', name:'קניות', hint:'סופר וסופר־פארם'}, {key:'recipes', name:'מתכונים', hint:'ארבעה מתכונים לחופשה איטית'}, {key:'album', name:'היומן והאלבום', hint:'רגעים, תמונות ומדבקות'}],
      stops:state.stops.map((s, i) => ({name:s.name, note:s.note, here:i === state.stage, past:i < state.stage, leg:legFor(i)})),
      routeSummary:r ? `${Geo.km(r.distance)} · כ־${Geo.minutes(r.duration)} נסיעה${r.approx ? ' (הערכה בקו ישר)' : ''}` : '',
      lists:state.lists,
      recipes:recipes.map((x, i) => ({titleLines:x.title.split('<br>'), when:x.when, time:x.time, servings:amount(i),
        ingredients:x.ingredients.map(([name, qty, unit]) => [name, Number((qty * amount(i) / 2).toFixed(2)) + ' ' + unit]), method:x.method, tip:x.tip})),
      notes:state.notes, boards:Object.fromEntries(days.map(d => [d, bookletBoard(d)])), photos:byDay,
      assets:{journey:assets.journey, kitchen:assets.kitchen, stickers:'assets/stickers.webp', grain:'assets/paper-grain.png'}
    };
  }
  /* Inside the Android app the file is handed to the phone (Downloads folder) piece by piece; the browser path below is unchanged. */
  const nativeApp = () => (window.DaytrippingApp && typeof window.DaytrippingApp.begin === 'function') ? window.DaytrippingApp : null;
  function readBase64(part) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(part);
    });
  }
  async function saveToApp(blob, name) {
    const app = nativeApp();
    if (!app) return null;
    try {
      if (!String(app.begin(name, blob.type || 'application/pdf')).startsWith('ok')) return null;
      const STEP = 3 * 131072;   // a multiple of 3 keeps every piece cleanly base64-encoded
      for (let at = 0; at < blob.size; at += STEP) {
        if (!String(app.chunk(await readBase64(blob.slice(at, at + STEP)))).startsWith('ok')) { app.cancel(); return null; }
      }
      const done = String(app.end());
      return done.startsWith('ok:') ? done.slice(3) : null;
    } catch (error) {
      try { app.cancel(); } catch (ignore) { /* nothing to clean up */ }
      return null;
    }
  }
  async function exportBooklet() {
    if (exporting || !window.DaytrippingBooklet) return;
    const ctl = exporting = new AbortController();
    openDialog(`<h2>מכינים את הספרון…</h2><p class="dt-small" id="dt-export-status" role="status">מתחילים</p><div class="dt-bar" aria-hidden="true"><span id="dt-export-bar"></span></div><div class="dt-controls">${button('ביטול', 'exportcancel', 'secondary')}</div>`);
    try {
      const blob = await DaytrippingBooklet.export(bookletContent(), {signal:ctl.signal, onProgress:({step, total, label}) => {
        const status = $('dt-export-status'), bar = $('dt-export-bar');
        if (status) status.textContent = label;
        if (bar) bar.style.width = Math.round(step / Math.max(1, total) * 100) + '%';
      }});
      const savedAs = await saveToApp(blob, 'daytripping-booklet.pdf');
      if (savedAs) {
        exporting = null;
        openDialog(`<h2>הספרון מוכן</h2><p>הקובץ <b dir="ltr">${esc(savedAs)}</b> (${(blob.size / 1048576).toFixed(1)} MB) נשמר בתיקיית ההורדות במכשיר.</p><div class="dt-controls">${button('פתיחה', 'openpdf', 'accent')}${button('סגירה', 'close', 'secondary')}</div>`);
        return;
      }
      if (lastPdfUrl) URL.revokeObjectURL(lastPdfUrl);
      lastPdfUrl = URL.createObjectURL(blob);
      exporting = null;
      const link = document.createElement('a');
      link.href = lastPdfUrl; link.download = 'daytripping-booklet.pdf';
      document.body.appendChild(link); link.click(); link.remove();
      openDialog(`<h2>הספרון מוכן</h2><p>הקובץ <b dir="ltr">daytripping-booklet.pdf</b> (${(blob.size / 1048576).toFixed(1)} MB) נשמר במכשיר, בדרך כלל בתיקיית ההורדות. אם ההורדה לא התחילה, אפשר לשמור אותו מכאן.</p><div class="dt-controls"><a class="dt-button" href="${lastPdfUrl}" download="daytripping-booklet.pdf">שמירת הקובץ</a><a class="dt-button secondary" href="${lastPdfUrl}" target="_blank" rel="noopener">פתיחה בחלון חדש</a>${button('סגירה', 'close', 'secondary')}</div>`);
    } catch (error) {
      exporting = null;
      if (error && error.aborted) { announce('הייצוא בוטל'); return; }
      openDialog(`<h2>לא הצלחנו להכין את הספרון</h2><p>משהו השתבש בהכנת הקובץ. אפשר לנסות שוב; אם זה חוזר, כדאי להוריד את מספר התמונות או לנסות מחשב אחר.</p><div class="dt-controls">${button('לנסות שוב', 'export', 'accent')}${button('סגירה', 'close', 'secondary')}</div>`);
    } finally { if (exporting === ctl) exporting = null; }
  }

  /* ───────────── System check: what works on this phone, in plain words, and a short report to send ───────────── */
  let checkReport = '';
  const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
  async function timed(fn) { const t0 = performance.now(); const value = await fn(); return {value, ms:Math.round(performance.now() - t0)}; }
  async function systemCheck() {
    const app = nativeApp();
    openDialog(`<div data-syscheck><h2>בדיקת מערכת</h2><p class="dt-small">בודקים מה עובד בטלפון הזה. זה לוקח עד חצי דקה. אם הטלפון ישאל על מיקום, אפשר לאשר.</p>
      <ul class="dt-check-list" data-check-list></ul><p class="dt-small" role="status" data-check-status>בודקים…</p>
      <div class="dt-controls">${button('העתקת הדוח', 'checkcopy', 'secondary')}${button('שיתוף הדוח', 'checkshare', 'secondary')}${button('סגירה', 'close', 'accent')}</div></div>`);
    const box = $('dt-overlay').querySelector('[data-syscheck]');
    const list = box.querySelector('[data-check-list]');
    const lines = [`Daytripping · בדיקת מערכת · ${new Date().toLocaleString('he-IL')}`];
    const mark = {ok:'✓', warn:'!', bad:'✗', info:'·'};
    const row = (label, status, detail) => {
      if (!box.isConnected) return;
      const li = document.createElement('li');
      li.className = 'dt-check ' + status;
      li.innerHTML = `<span class="dt-check-mark" aria-hidden="true">${mark[status]}</span><span><b>${esc(label)}</b> ${esc(detail)}</span>`;
      list.append(li);
      lines.push(`${mark[status]} ${label}: ${detail}`);
    };
    const chrome = (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1];
    let version = 'אתר בדפדפן';
    try { if (app && app.appVersion) version = 'אפליקציית Android ' + app.appVersion(); } catch { /* older app */ }
    row('גרסה', 'info', `${version} · ספר ${BOOK_VERSION}${chrome ? ' · מנוע Chrome ' + chrome.split('.')[0] : ''}`);
    row('חיבור לאינטרנט', navigator.onLine ? 'ok' : 'bad', navigator.onLine ? 'מחובר' : 'אין חיבור כרגע. המפה, המסלול וההצעות צריכים אינטרנט.');

    // map tiles: the source in use and one real tile
    if (MapKit && MapKit.source) {
      const src = MapKit.source();
      try {
        const {ms} = await timed(async () => {
          const res = await withTimeout(fetch(src.url.replace('{z}', '3').replace('{x}', '4').replace('{y}', '3'), {mode:'cors', credentials:'omit', referrerPolicy:'strict-origin-when-cross-origin'}), 12000);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          await res.blob();
        });
        row('מפה', 'ok', `האריחים נטענים (${src.id === 'osm' ? 'OpenStreetMap' : src.id === 'carto' ? 'CARTO, המקור החלופי' : src.id}, ${ms} מ״ש)`);
      } catch (error) { row('מפה', 'bad', `אריחי המפה לא נטענים (${error.message}). המסלול והתחנות עדיין עובדים בלי הרקע.`); }
    }
    try {
      const {ms} = await timed(() => Geo.route([{lat:32.0853, lon:34.7818}, {lat:32.0944, lon:34.7741}], {signal:AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined}));
      row('מסלולי נסיעה', 'ok', `שירות המסלולים עונה (${ms} מ״ש)`);
    } catch (error) { row('מסלולי נסיעה', 'bad', `שירות המסלולים לא עונה (${error.message || 'שגיאה'}). המסלול יוצג בקו ישר.`); }
    try {
      const {value, ms} = await timed(() => Geo.search('חיפה', {signal:AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined}));
      row('חיפוש מקומות', value.length ? 'ok' : 'warn', value.length ? `החיפוש עונה (${ms} מ״ש)` : 'החיפוש ענה בלי תוצאות');
    } catch (error) { row('חיפוש מקומות', 'bad', `החיפוש לא עונה (${error.message || 'שגיאה'})`); }
    // the places servers, one by one, with the smallest possible question
    const answers = [];
    for (const endpoint of Geo.OVERPASS) {
      try {
        const res = await withTimeout(fetch(endpoint, {method:'POST', credentials:'omit', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:'data=' + encodeURIComponent('[out:json][timeout:8];node(32.08,34.78,32.081,34.781);out 1;')}), 12000);
        const data = res.ok ? await res.json().catch(() => null) : null;
        answers.push(data && Array.isArray(data.elements) ? 'ok' : 'down');
      } catch { answers.push('down'); }
    }
    const alive = answers.filter(x => x === 'ok').length;
    row('הצעות בסביבה', alive ? 'ok' : 'warn', alive ? `${alive} מתוך ${answers.length} שרתי המקומות עונים` : 'שרתי המקומות לא עונים כרגע; ההצעות יגיעו בחיפוש החלופי, האיטי יותר');

    // location: permission, the phone's switch, and one real fix (its accuracy only, never the place)
    let phone = null;
    try { phone = app && app.locationStatus ? JSON.parse(app.locationStatus()) : null; } catch { phone = null; }
    if (phone) row('הרשאת מיקום', phone.permission === 'granted' ? 'ok' : 'warn', phone.permission === 'granted' ? (phone.precise ? 'מאושרת, מיקום מדויק' : 'מאושרת, מיקום משוער בלבד') : phone.permission === 'denied' ? 'לא אושרה. אפשר לאשר בהגדרות האפליקציה.' : 'עוד לא נשאלנו');
    if (phone && phone.enabled === false) row('המיקום בטלפון', 'bad', 'כבוי. צריך להדליק אותו בהגדרות.');
    else if (live && Date.now() - live.at < 60000) row('המיקום שלנו', 'ok', `נמצא, בדיוק של כ־${Geo.km(roundAccuracy(live.accuracy))} (מהמעקב שפועל עכשיו)`);
    else if (navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {enableHighAccuracy:true, timeout:20000, maximumAge:60000}));
        row('המיקום שלנו', 'ok', `נמצא, בדיוק של כ־${Geo.km(roundAccuracy(pos.coords.accuracy || 0))}`);
      } catch (error) {
        row('המיקום שלנו', 'bad', error.code === 1 ? 'אין הרשאה למיקום' : error.code === 3 ? 'לא התקבל מיקום בזמן (אולי בתוך מבנה)' : 'המיקום לא זמין כרגע');
      }
    } else row('המיקום שלנו', 'bad', 'המכשיר לא מאפשר לאתר מיקום');

    // camera and photos
    try {
      if (app && app.cameraAvailable) row('מצלמה', app.cameraAvailable() === 'false' ? 'bad' : 'ok', app.cameraAvailable() === 'false' ? 'לא נמצאה מצלמה בטלפון' : 'יש מצלמה; הצילום נפתח באפליקציית המצלמה של הטלפון');
      else if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').length;
        row('מצלמה', cams ? 'ok' : 'warn', cams ? 'יש מצלמה במכשיר' : 'לא נמצאה מצלמה (במחשב זה רגיל)');
      }
    } catch { row('מצלמה', 'warn', 'לא הצלחנו לבדוק'); }
    try {
      const db = await withTimeout(openDB(), 5000);
      const count = await new Promise((resolve, reject) => { const r = db.transaction('photos', 'readonly').objectStore('photos').count(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      let space = '';
      if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); space = ` · בשימוש ${(e.usage / 1048576).toFixed(1)} MB`; }
      row('תמונות', 'ok', `${count === 1 ? 'תמונה אחת שמורה' : count + ' תמונות שמורות'} במכשיר${space}`);
    } catch { row('תמונות', 'bad', 'האחסון המקומי לא זמין; תמונות יישמרו רק עד סגירת הדף'); }
    try { if (nativePhotos()) { const n = (JSON.parse(nativePhotos().pendingPhotos()).items || []).length; if (n) row('תמונות שממתינות', 'warn', `${n} תמונות מוכנות בטלפון ועוד לא נכנסו לספר`); } } catch { /* nothing waiting */ }
    row('שמירת הרשימות', storageAvailable ? 'ok' : 'bad', storageAvailable ? 'נשמרות במכשיר' : 'השמירה חסומה; השינויים זמניים');

    checkReport = lines.join('\n');
    const status = box.querySelector('[data-check-status]');
    if (status) status.textContent = 'הבדיקה הסתיימה. אם משהו מסומן ב־✗, אפשר לשלוח את הדוח.';
    announce('בדיקת המערכת הסתיימה');
  }
  async function copyReport() {
    if (!checkReport) { announce('הבדיקה עוד רצה'); return; }
    const app = nativeApp();
    try {
      if (app && app.copyText) app.copyText(checkReport); else await navigator.clipboard.writeText(checkReport);
      announce('הדוח הועתק');
    } catch { announce('לא הצלחנו להעתיק. אפשר לסמן את הטקסט ולהעתיק ידנית.'); }
  }
  async function shareReport() {
    if (!checkReport) { announce('הבדיקה עוד רצה'); return; }
    const app = nativeApp();
    try {
      if (app && app.shareText) { app.shareText('Daytripping · בדיקת מערכת', checkReport); return; }
      if (navigator.share) { await navigator.share({title:'Daytripping · בדיקת מערכת', text:checkReport}); return; }
      await copyReport();
    } catch (error) { if (!error || error.name !== 'AbortError') copyReport(); }
  }

  /* ───────────── Events ───────────── */
  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-action]');
    if (!t || !root.contains(t)) return;
    const [action, ...args] = t.dataset.action.split(':');
    if (action === 'goto') { go(Number(args[0])); return; }
    if (action === 'next') { turnBy(1); return; }
    if (action === 'prev') { turnBy(-1); return; }
    if (busy) return;
    if (action === 'listgroup') { if (['pack', 'morning'].includes(args[0])) packGroup = args[0]; else shoppingGroup = args[0]; refresh(); }
    else if (action === 'advance') {
      state.stage = (state.stage + 1) % state.stops.length; save(); liveEta = null; updateEta(); refresh();
      const here = state.stops[state.stage];
      announce(`אנחנו ב״${here.name}״`);
      if (Geo.placed(here) && !(live && following)) mapInstances().forEach(m => m.reveal(here.lat, here.lon));
    }
    else if (action === 'arrived') {
      const i = state.stops.findIndex(x => x.id === args.join(':'));
      if (i >= 0) { state.stage = i; save(); liveEta = null; updateEta(); refresh(); announce(`הגענו ל״${state.stops[i].name}״`); }
    }
    else if (action === 'stop') select(args.join(':'))
    else if (action === 'stopup') moveStopBy(args[0], -1)
    else if (action === 'stopdown') moveStopBy(args[0], 1)
    else if (action === 'stopedit') editStopDialog(args[0])
    else if (action === 'stopplace') startPlacing(args[0])
    else if (action === 'addplace') startPlacing(null)
    else if (action === 'locate') { pauseLive(); liveError = ''; following = true; startLive(); paintLive(); }
    else if (action === 'locateoff') stopLive('הפסקנו להציג את המיקום')
    else if (action === 'follow') { following = true; if (live) mapInstances().forEach(m => m.focus(live.lat, live.lon)); invalidateMaps(); paintLive(); }
    else if (action === 'opensettings') { try { nativeApp().openAppSettings(); } catch { announce('אפשר לאשר מיקום בהגדרות הטלפון: אפליקציות ← Daytripping ← הרשאות'); } }
    else if (action === 'openlocation') { try { nativeApp().openLocationSettings(); } catch { announce('אפשר להדליק מיקום בהגדרות הטלפון'); } }
    else if (action === 'nearnow') runNearNow()
    else if (action === 'stopremove') {
      const s = state.stops.find(x => x.id === args[0]);
      if (s) openDialog(`<h2>להסיר את התחנה?</h2><p>״${esc(s.name)}״ תוסר מהמסלול. אפשר להוסיף אותה שוב בכל רגע.</p><div class="dt-controls">${button('ביטול', 'close', 'secondary')}${button('הסרת התחנה', 'confirmstop:' + s.id, 'accent')}</div>`);
    }
    else if (action === 'confirmstop') { const s = state.stops.find(x => x.id === args[0]); closeDialog(); if (s && removeStop(s.id)) announce(`״${s.name}״ הוסרה מהמסלול`); }
    else if (action === 'resultshow') select('r' + args[0])
    else if (action === 'resultadd') {
      const i = Number(args[0]), r = search.results[i];
      if (r) {
        search = {...search, results:search.results.filter((_, k) => k !== i)}; selectedId = null;
        const stop = addStop({name:r.name, note:'נוספה מהחיפוש', lat:r.lat, lon:r.lon});
        mapInstances().forEach(m => m.reveal(stop.lat, stop.lon));
        announce(`״${r.name}״ נוספה למסלול`);
      }
    }
    else if (action === 'suggest') runSuggest()
    else if (action === 'suggestshow') select(args.join(':'))
    else if (action === 'suggestadd') {
      const x = suggest.items.find(v => v.id === args.join(':'));
      if (x && !x.added) {
        x.added = true;
        const stop = addStop({name:x.name, note:'הצעה בדרך' + (x.kind ? ' · ' + x.kind : ''), lat:x.lat, lon:x.lon});
        mapInstances().forEach(m => m.reveal(stop.lat, stop.lon));
        announce(`״${x.name}״ נוספה למסלול`);
      }
    }
    else if (action === 'recipeview') { recipeMode[args[0]] = args[1]; refresh(); }
    else if (action === 'serving') { state.servings[args[0]] = Math.max(2, Math.min(8, (state.servings[args[0]] || 2) + Number(args[1]))); save(); refresh(); }
    else if (action === 'recipebuy') {
      let added = 0;
      recipes[args[0]].ingredients.forEach(([name, , , canonical]) => {
        const text = canonical || name;
        if (!state.lists.grocery.some(x => x.text === text)) { state.lists.grocery.push({id:uid(), text, done:false}); added++; }
      });
      save();
      announce(added ? (added === 1 ? 'נוסף מצרך אחד לרשימת הסופר' : `נוספו ${added} מצרכים לרשימת הסופר`) : 'המצרכים כבר ברשימה · לא נוספו כפילויות');
    }
    else if (action === 'deletenote') { openDialog(`<h2>למחוק את הפתק?</h2><p>הפתק יוסר מהיומן ומהאלבום.</p><div class="dt-controls">${button('ביטול', 'close', 'secondary')}${button('מחיקת הפתק', 'confirmnote:' + args.join(':'), 'accent')}</div>`); }
    else if (action === 'confirmnote') { state.notes = state.notes.filter(n => n.id !== args.join(':')); save(); closeDialog(); refresh(); announce('הפתק נמחק'); }
    else if (action === 'zoom') { const p = photos.find(x => x.id === args.join(':')); if (p) openDialog(`<img src="${p.url}" alt="תמונה שלכם מיום ${esc(p.day)}"><div class="dt-controls">${button('סגירה', 'close', 'secondary')}</div>`); }
    else if (action === 'deletephoto') { openDialog(`<h2>להסיר את התמונה?</h2><p>התמונה תוסר מהספר ומהאחסון המקומי של האפליקציה. הקובץ המקורי בגלריה שלכם לא ישתנה.</p><div class="dt-controls">${button('ביטול', 'close', 'secondary')}${button('הסרת התמונה', 'confirmphoto:' + args.join(':'), 'accent')}</div>`); }
    else if (action === 'confirmphoto') {
      const id = args.join(':'), p = photos.find(x => x.id === id);
      if (p?.persisted !== false) {
        try { await photoWrite('delete', id); }
        catch { closeDialog(); announce('לא הצלחנו להסיר את התמונה מהאחסון. היא נשארה בספר.'); return; }
      }
      if (p) URL.revokeObjectURL(p.url);
      photos = photos.filter(x => x.id !== id); closeDialog(); refresh(); announce('התמונה הוסרה מהספר');
    }
    else if (action === 'close') closeDialog();
    else if (action === 'photopick' || action === 'photoshot') {
      const where = args[args.length - 1];
      const day = where === 'page' ? (root.querySelector('[data-upload-day]')?.value || state.albumDay) : state.albumDay;
      if (where === 'page') albumTarget = null;
      startNativePhotos(action === 'photoshot' ? 'shot' : 'pick', days.includes(day) ? day : state.albumDay);
    }
    else if (action === 'syscheck') systemCheck();
    else if (action === 'checkcopy') copyReport();
    else if (action === 'checkshare') shareReport();
    else if (action === 'export') exportBooklet();
    else if (action === 'openpdf') { try { nativeApp()?.open(); } catch (error) { announce('אפשר לפתוח את הקובץ מתיקיית ההורדות'); } }
    else if (action === 'exportcancel') { if (exporting) exporting.abort(); closeDialog(); }
    else if (BOARD_ACTIONS.has(action)) boardAction(action, args);
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (busy) return;
    if (t.dataset.item) { const item = state.lists[t.dataset.list].find(x => x.id === t.dataset.item); if (item) { item.done = t.checked; save(); refresh(); } }
    else if (t.dataset.ingredient) { state.ingredientChecks[t.dataset.ingredient] = t.checked; save(); }
    else if (t.dataset.pref) { state.prefs[t.dataset.pref] = t.checked; save(); paintSuggest(); }
    else if (t.hasAttribute('data-detour')) { state.detour = Number(t.value); save(); paintSuggest(); }
    else if (t.hasAttribute('data-radius')) { state.radius = Number(t.value); save(); paintSuggest(); }
    else if (t.hasAttribute('data-upload-day')) { state.albumDay = t.value; boardSel = null; save(); }
    else if (t.hasAttribute('data-album-day')) { state.albumDay = t.value; boardSel = null; save(); refresh(); repaintPickers(); }
    else if (t.hasAttribute('data-list-pick')) { const rows = root.querySelector('[data-list-rows]'); if (rows) rows.innerHTML = pickRows(t.value, null); }
    else if (t.hasAttribute('data-org-per') || t.hasAttribute('data-org-plan')) {
      const b = dayBoard(state.albumDay);
      if (t.hasAttribute('data-org-per')) b.per = clamp(Number(t.value) || DEFAULT_PER, 1, 6); else if (PAGE_PLANS.includes(t.value)) b.plan = t.value;
      save();
      if (orgSure) repaintDialog('[data-organizer]', organizerMarkup(state.albumDay));
    }
    else if (t.hasAttribute('data-style-all')) designAll = t.checked;
    else if (t.hasAttribute('data-quiet')) { state.quiet = t.checked; save(); announce(state.quiet || reduced.matches ? 'הדפים יתחלפו בלי תנועה' : 'הדפדוף התלת־ממדי פעיל'); }
    else if (t.hasAttribute('data-photo-input')) {
      const files = [...t.files];
      const fromAlbum = !!t.closest('[data-photo-dialog]'), day = fromAlbum ? t.dataset.day : (root.querySelector('[data-upload-day]')?.value || t.dataset.day);
      if (!fromAlbum) albumTarget = null;
      t.value = '';   // choosing the same picture again still counts
      if (files.length) importPhotos(files, days.includes(day) ? day : state.albumDay);
    }
    else if (t.closest('#dt-note-form')) captureDraft();
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.closest('#dt-note-form')) captureDraft();
    else if (t.hasAttribute('data-search-input')) search.q = t.value;
    else if (t.hasAttribute('data-radius') || t.hasAttribute('data-detour')) {
      const b = t.closest('label')?.querySelector('b');
      if (b) b.textContent = t.hasAttribute('data-radius') ? `${t.value} ק״מ` : `${t.value} דקות`;
    }
  });
  /* Navigation links: inside the Android app, open Waze or Google Maps directly when they are installed. */
  root.addEventListener('click', e => {
    const a = e.target.closest('a[data-nav]');
    const app = nativeApp();
    if (!a || !app || typeof app.openExternal !== 'function') return;
    e.preventDefault();
    const answer = String(app.openExternal(a.dataset.nav, a.href));
    if (!answer.startsWith('ok')) announce('לא נמצאה בטלפון אפליקציית ניווט');
  });
  root.addEventListener('submit', e => {
    if (!e.target.dataset.form) return;
    e.preventDefault();
    if (busy) return;
    const f = e.target, values = new FormData(f);
    if (f.dataset.form === 'editstop') {
      const s = state.stops.find(x => x.id === f.dataset.stop), name = String(values.get('name') || '').trim();
      if (s && name) { s.name = name; s.note = String(values.get('note') || '').trim(); save(); closeDialog(); refresh(); announce('התחנה עודכנה'); }
      return;
    }
    if (f.dataset.form === 'boardtext' || f.dataset.form === 'boardlist') { submitBoardForm(f, values); return; }
    const text = String(values.get('text') || '').trim();
    if (!text) return;
    if (f.dataset.form === 'search') { runSearch(text); return; }
    if (f.dataset.form === 'item') { state.lists[f.dataset.list].push({id:uid(), text, done:false}); save(); refresh(); announce('הפריט נוסף לרשימה'); }
    else if (f.dataset.form === 'note') {
      state.notes.push({id:uid(), day:values.get('day'), type:values.get('type'), text});
      state.draft = {text:'', day:values.get('day'), type:values.get('type')};
      save(); refresh(); announce('הרגע נשמר ביומן ובאלבום');
    }
  });
  document.addEventListener('keydown', e => {
    if (!$('dt-overlay').hidden) {
      if (e.key === 'Escape') closeDialog();
      if (e.key === 'Tab') {
        const a = [...$('dt-overlay').querySelectorAll('button,input,select,textarea,a')].filter(el => !el.disabled), first = a[0], last = a[a.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest('textarea,select,input:not([type=checkbox]),.dt-map')) return;
    const heldItem = e.target.closest('.dt-item');
    if (heldItem && itemKey(e, heldItem)) { e.preventDefault(); return; }
    // Hebrew reading runs right to left: the next page lies to the left.
    if (e.key === 'ArrowLeft') { e.preventDefault(); turnBy(1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); turnBy(-1); }
  });
  $('dt-overlay').addEventListener('click', e => { if (e.target === $('dt-overlay')) closeDialog(); });
  spreadQuery.addEventListener('change', e => { captureDraft(); single = !e.matches; if (busy) { layoutDirty = true; return; } commitSpread(makeSpread(cursor)); });
  reduced.addEventListener('change', () => { if (!busy) refresh(); });
  window.addEventListener('beforeunload', captureDraft);
  // The Android app asks this on the back button: true means "handled here" (an open dialog was closed), otherwise it leaves the app.
  window.dtBack = () => { if ($('dt-overlay').hidden) return false; closeDialog(); return true; };
  // A hidden page gets no location updates anyway (the browser pauses them), so nothing is stopped here: stopping
  // would also cancel the phone's first "allow location?" question, which itself hides the page for a moment.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (state.prefs.live && liveWatch == null && currentSpread && currentSpread.querySelector('.dt-map[data-map]')) startLive({quiet:true});
    pullNativePhotos();
  });

  setupGestures();
  setupBoard();
  commitSpread(makeSpread(cursor));
  pageStatus();
  loadPhotos();
  scheduleRoute(0);
})();
