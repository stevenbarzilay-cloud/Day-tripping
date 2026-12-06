/* Daytripping / Book edition 10 (app 3.0)
   A travel journal whose product is the album. One book per trip, kept on a shelf. A book has chapters (a day, a
   place: the family decides), places saved on a map, moments in words, the food we ate, the photos, and the album
   pages that lay themselves out; the PDF booklet is the printed book. Everything stays on the device; the map and
   place search use free OpenStreetMap services (geo.js / map.js).
   Structure: shelf & state → page renderers → turning (buttons, bookmarks, keys, swipe) → dialogs, places, photos,
   food, printing → events. */
(() => {
  'use strict';
  const root = document.getElementById('daytripping');
  if (!root) return;
  const $ = id => root.querySelector('#' + id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  const PAGE_COUNT = 18, LAST = PAGE_COUNT - 1;
  const SHELF_KEY = 'daytripping-shelf-v1', LEGACY_KEY = 'daytripping-book-v5', FIRST_BOOK = 'b-first';
  const BOOK_VERSION = '3.0';
  const assets = {journey:'assets/journey.webp', kitchen:'assets/kitchen.webp'};
  /* Every page of the app by name, so links never depend on a number. */
  const P = {cover:0, contents:1, journey:2, places:3, write:4, moments:5, food:6, dish:7, addPhotos:8, photos:9,
    album:10, stickers:11, auto:12, design:13, pack:14, shop:15, print:16, back:17};
  /* The bookmark tabs and the pages each one holds (the back cover belongs with the front). */
  const sections = [
    {name:'הספר', start:P.cover, pages:[P.cover, P.contents, P.back]}, {name:'המסע', start:P.journey, pages:[P.journey, P.places]},
    {name:'רגעים', start:P.write, pages:[P.write, P.moments]}, {name:'אוכל', start:P.food, pages:[P.food, P.dish]},
    {name:'תמונות', start:P.addPhotos, pages:[P.addPhotos, P.photos]}, {name:'האלבום', start:P.album, pages:[P.album, P.stickers, P.auto]},
    {name:'הדפסה', start:P.design, pages:[P.design, P.print]}, {name:'רשימות', start:P.pack, pages:[P.pack, P.shop]}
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
  /* ───────────── The shelf: one book per trip ─────────────
     The first book keeps the storage key it always had, so a family upgrading from 2.x finds everything in place.
     Another book has its own key; switching books reloads the app on that book. */
  let storageAvailable = true;
  const readJSON = key => {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); }
    catch (error) { if (!error || error.name !== 'SyntaxError') storageAvailable = false; return null; }
  };
  const writeJSON = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  let shelf = readJSON(SHELF_KEY);
  if (!shelf || !Array.isArray(shelf.books) || !shelf.books.some(b => b && typeof b.id === 'string' && typeof b.key === 'string')) {
    shelf = {v:1, current:FIRST_BOOK, books:[{id:FIRST_BOOK, key:LEGACY_KEY, title:'', created:Date.now(), updated:Date.now()}]};
  }
  shelf.books = shelf.books.filter(b => b && typeof b.id === 'string' && typeof b.key === 'string');
  const bookEntry = shelf.books.find(b => b.id === shelf.current) || shelf.books[0];
  shelf.current = bookEntry.id;
  const BOOK_ID = bookEntry.id, STORAGE_KEY = bookEntry.key;

  /* ───────────── A book's state (version 6) ───────────── */
  const legacyRecipes = [
    {titlePlain:'פסטה שמנת, שום ופטריות', when:'שישי בערב', time:'25 דקות',
      ingredients:[['פסטה',250,'גרם'],['פטריות',250,'גרם'],['שמנת לבישול',200,'מ״ל'],['שום',2,'שיניים'],['חמאה',20,'גרם'],['גבינה קשה צמחונית',40,'גרם']],
      method:['מרתיחים מים עם מלח ומבשלים את הפסטה. שומרים חצי כוס ממי הבישול.','פורסים את הפטריות וצורבים בחמאה במחבת רחבה. מוסיפים שום קצוץ ומערבבים כחצי דקה.','מוסיפים שמנת ומבשלים בעדינות 3–4 דקות. מצרפים פסטה וגבינה, ומדללים במעט ממי הבישול לפי הצורך.'],
      tip:'המצרכים ל־2 סועדים.'},
    {titlePlain:'לחם שום וסלט אבוקדו', when:'לצד ארוחת ערב', time:'15 דקות',
      ingredients:[['לחם',4,'פרוסות'],['שום',1,'שן'],['חמאה',20,'גרם'],['אבוקדו',1,'יחידה'],['עגבניות',2,'יחידות'],['מלפפון',1,'יחידה']],
      method:['מערבבים חמאה רכה עם שום כתוש. מורחים על הלחם וקולים במחבת משני הצדדים.','חותכים אבוקדו, עגבניות ומלפפון לקוביות. מערבבים ומתבלים במלח, שמן זית ומעט לימון אם הבאתם.'],
      tip:'מתאים למחבת — אין צורך בתנור.'},
    {titlePlain:'פנקייקים של בוקר', when:'שבת בבוקר', time:'20 דקות',
      ingredients:[['קמח',1,'כוס'],['חלב',0.75,'כוס'],['ביצים',1,'יחידה'],['אבקת אפייה',1,'כפית'],['חמאה',20,'גרם']],
      method:['מערבבים בקערה קמח ואבקת אפייה. מוסיפים ביצה וחלב, וטורפים רק עד שהבלילה אחידה.','מחממים מחבת על אש בינונית ומשמנים במעט חמאה. יוצקים עיגולים קטנים.','כשהשוליים מתייצבים ומופיעות בועות, הופכים לעוד דקה בערך. מגישים עם מה שאוהבים.'],
      tip:'הכמויות כאן מכינות כ־8 פנקייקים קטנים.'},
    {titlePlain:'שוקו של יום גשום', when:'שבת אחר הצהריים', time:'10 דקות',
      ingredients:[['חלב',400,'מ״ל'],['קקאו',2,'כפיות'],['שוקולד',40,'גרם']],
      method:['מערבבים בסיר קטן את הקקאו עם מעט חלב, כדי לפתוח את הגושים.','מוסיפים את שאר החלב ואת השוקולד ומחממים בעדינות תוך ערבוב.','מוזגים לספלים. מניחים לכוס של רות להתקרר לפני שמגישים.'],
      tip:'אפשר להוסיף קינמון אם יש במזוודה.'}
  ];
  /* The four recipes of the first book become dishes it remembers, with their recipes kept in full. */
  const legacyDishes = () => legacyRecipes.map((r, i) => ({
    id:'dish-first-' + i, name:r.titlePlain, chapter:['שישי', 'שישי', 'שבת', 'שבת'][i], where:'בבקתה', note:r.when + ' · ' + r.time,
    img:i === 0 ? {kind:'art', ref:'kitchen'} : null,
    recipe:{source:'מהספר שלנו', url:'', lang:'he', ingredients:r.ingredients.map(([name, qty, unit]) => `${name} · ${qty} ${unit}`), steps:r.method.slice(), note:r.tip}
  }));
  const LEGACY_CHAPTERS = [{id:'שישי', title:'שישי', sub:'בדרך צפונה.', date:''}, {id:'שבת', title:'שבת', sub:'חום בבקתה.', date:''}, {id:'ראשון', title:'ראשון', sub:'עוד קצת יחד.', date:''}];
  const LEGACY_BOOK = {eyebrow:'A WEEKEND IN THE NORTH', title:'Day tripping.', sub:'גשם בדרך.\nחום בבקתה.', who:'סטיב, רוני ורות', when:'דצמבר 2026'};
  const sampleLists = () => ({
    pack:[...makeItems(['תחתונים','גרביים','חולצות','גופיות','סווטשירטים','בגדים לנונה','הפתעות וחטיפים','בירות','מגבונים','כלי אוכל וישבנון','פיג׳מות','מוצצים','שמיכי'], true),
          ...makeItems(['דברי רחצה','עוד מוצצים','אביזרי שיער','בובות וספרים','אייפד','סטרימר','מטענים','מגבות','טמפונים'])],
    morning:makeItems(['מעילים ומטריות','מים לנו ולרות','תיק הכלבה לאיציק']),
    pharmacy:makeItems(['נובימול','בדיקת הריון']),
    grocery:makeItems(['חלב','סקוויזים','פסטה','פטריות','שמנת','שום','חמאה','גבינה קשה צמחונית','לחם','אבוקדו','עגבניות','מלפפון','קמח','ביצים','אבקת אפייה','קקאו','שוקולד'])
  });
  const NOTE_TYPES = ['רגע קטן', 'ציטוט', 'סיפור', 'משהו מצחיק', 'לזכור'];
  const MAP_STYLES = ['vintage', 'pencil', 'watercolor', 'kraft', 'night'], MARKERS = ['pins', 'stamps', 'flags', 'hearts', 'dots'];
  /* The covers: a design for each side, the cloth of the cloth-bound designs, and the picture on the front.
     More illustrations can join the list: a file in the assets folder and a line here (fy: where its heart is, top to bottom). */
  const FRONT_TPLS = ['art', 'frame', 'label', 'map', 'postcard'], BACK_TPLS = ['road', 'stats', 'mosaic', 'quote', 'art'];
  const CLOTH_IDS = ['navy', 'rose', 'olive', 'ochre', 'linen'];
  const COVER_ARTS = [{id:'journey', src:'assets/journey.webp', name:'גשם בגליל', fy:.45}, {id:'kitchen', src:'assets/kitchen.webp', name:'במטבח', fy:.5}];
  const DEFAULT_STICKER = 'dt-v1-5';
  const SELECT_LIMITS = [8, 12, 20, 30];          // the automatic choice: at most this many photos on a chapter's pages
  function cleanCover(c) {
    c = c && typeof c === 'object' ? c : {};
    const pic = typeof c.pic === 'string' && /^(art:[\w-]{1,40}|photo:.{1,80}|own:.{1,80}|auto)$/.test(c.pic) ? c.pic
      : 'art:' + (COVER_ARTS.some(a => a.id === c.art) ? c.art : 'journey');
    return {tpl:FRONT_TPLS.includes(c.tpl) ? c.tpl : 'art', pic, cloth:CLOTH_IDS.includes(c.cloth) ? c.cloth : 'navy',
      sticker:typeof c.sticker === 'string' && stickerById[c.sticker] ? c.sticker : DEFAULT_STICKER};
  }
  const cleanBack = k => {
    k = k && typeof k === 'object' ? k : {};
    return {tpl:BACK_TPLS.includes(k.tpl) ? k.tpl : 'road', text:String(k.text ?? '').slice(0, 300), quote:typeof k.quote === 'string' ? k.quote.slice(0, 80) : ''};
  };
  const blankBook = info => ({
    version:6,
    book:{eyebrow:String(info.eyebrow || 'OUR TRAVEL JOURNAL'), title:String(info.title || 'הטיול שלנו'), sub:String(info.sub || ''), who:String(info.who || ''), when:String(info.when || ''),
      cover:cleanCover({}), back:cleanBack({}), mapStyle:'vintage', marker:'pins', mapLine:true},
    chapters:Array.isArray(info.chapters) && info.chapters.length ? info.chapters : [{id:uid(), title:'היום הראשון', sub:'', date:''}],
    places:[], notes:[], dishes:[],
    lists:{pack:[], morning:[], grocery:[], pharmacy:[]},
    board:{}, albumDay:'', albumAt:{}, dishAt:'',
    draft:{text:'', day:'', type:NOTE_TYPES[0], who:''},
    auto:{chapters:'date', select:'all', limit:12, captions:'chapter', moments:true, openers:true, per:DEFAULT_PER, plan:'mix'},
    print:{format:'a5', mode:'pages', bleed:false, paper:'warm', parts:{places:true, moments:true, food:true}},
    quiet:false, cursor:0
  });
  /* A fresh first book: the weekend in the north the app was made for. */
  function sampleBook() {
    const s = blankBook({...LEGACY_BOOK, chapters:structuredClone(LEGACY_CHAPTERS)});
    s.places = [
      {id:uid(), name:'יוצאים מגבעתיים', note:'מים, מעילים וכל הדברים של הבוקר', lat:32.0714, lon:34.8100, chapter:'שישי'},
      {id:uid(), name:'חומוס ברמת ישי', note:'עוצרים לארוחת צהריים', lat:32.7040, lon:35.1690, chapter:'שישי'},
      {id:uid(), name:'הצימר בקלע אלון', note:'פורקים, מכינים קפה ומתחילים לנוח', lat:33.1319, lon:35.6864, chapter:'שישי'}
    ];
    s.lists = sampleLists();
    s.dishes = legacyDishes();
    s.board = boardFromOldStickers({'שישי':[5], 'שבת':[1,0], 'ראשון':[2]});
    s.albumDay = 'שישי';
    return s;
  }
  /* 2.x kept a route of stops, four fixed recipes and three fixed days. The days become chapters (same ids, so the
     album, the photos and the moments stay where they were), the stops become saved places, the recipes dishes. */
  const OLD_PAGE = [0, 1, 14, 15, 3, 3, 6, 7, 7, 7, 7, 6, 4, 5, 8, 9, 10, 10, 11, 17];
  function fromV5(saved) {
    const s = blankBook({...LEGACY_BOOK, chapters:structuredClone(LEGACY_CHAPTERS)});
    const extra = Object.keys(saved.board && typeof saved.board === 'object' ? saved.board : {}).filter(d => !LEGACY_CHAPTERS.some(c => c.id === d));
    extra.forEach(d => s.chapters.push({id:d, title:d, sub:'', date:''}));
    s.places = (Array.isArray(saved.stops) ? saved.stops : []).filter(x => x && x.name).map(x => {
      const out = {id:x.id || uid(), name:String(x.name), note:String(x.note || ''), chapter:'שישי'};
      if (Number.isFinite(x.lat) && Number.isFinite(x.lon)) { out.lat = x.lat; out.lon = x.lon; }
      return out;
    });
    s.notes = saved.notes;
    s.lists = {...sampleLists(), ...saved.lists};
    s.dishes = legacyDishes();
    s.board = saved.board || boardFromOldStickers(saved.stickers);
    s.albumDay = saved.albumDay; s.albumAt = saved.albumAt;
    s.draft = {...s.draft, ...(saved.draft || {})};
    s.quiet = !!saved.quiet;
    s.cursor = OLD_PAGE[Number(saved.cursor) || 0] || 0;
    return s;
  }
  const str = (v, max = 400) => String(v ?? '').slice(0, max);
  /* Whatever was stored is checked field by field, so a damaged or half-written save cannot break the book. */
  function cleanV6(s) {
    const out = blankBook({});
    const b = s.book && typeof s.book === 'object' ? s.book : {};
    out.book = {eyebrow:str(b.eyebrow, 80), title:str(b.title, 80) || 'הטיול שלנו', sub:str(b.sub, 200), who:str(b.who, 120), when:str(b.when, 80),
      cover:cleanCover(b.cover), back:cleanBack(b.back),
      mapStyle:MAP_STYLES.includes(b.mapStyle) ? b.mapStyle : 'vintage', marker:MARKERS.includes(b.marker) ? b.marker : 'pins', mapLine:b.mapLine !== false};
    const seen = new Set();
    out.chapters = (Array.isArray(s.chapters) ? s.chapters : []).filter(c => c && typeof c.id === 'string' && c.id && !seen.has(c.id) && seen.add(c.id))
      .map(c => {
        const ch = {id:c.id, title:str(c.title, 60) || 'פרק', sub:str(c.sub, 120), date:/^\d{4}-\d{2}-\d{2}$/.test(c.date || '') ? c.date : ''}, v = c.view;
        // the framing the family chose for the chapter's map
        if (v && [v.cx, v.cy, v.zoom, v.w].every(Number.isFinite)) ch.view = {cx:v.cx, cy:clamp(v.cy, 0, 1), zoom:clamp(v.zoom, 3, 18), w:clamp(v.w, 40, 4000)};
        return ch;
      });
    if (!out.chapters.length) out.chapters = [{id:uid(), title:'היום הראשון', sub:'', date:''}];
    const ok = id => out.chapters.some(c => c.id === id) ? id : out.chapters[0].id;
    out.places = (Array.isArray(s.places) ? s.places : []).filter(x => x && typeof x.id === 'string').map(x => {
      const p = {id:x.id, name:str(x.name, 150) || 'מקום', note:str(x.note, 300), chapter:ok(x.chapter)};
      if (Number.isFinite(x.lat) && Number.isFinite(x.lon)) { p.lat = x.lat; p.lon = x.lon; }
      if (typeof x.sticker === 'string' && stickerById[x.sticker]) p.sticker = x.sticker;
      return p;
    });
    out.notes = (Array.isArray(s.notes) ? s.notes : []).filter(n => n && typeof n.id === 'string' && typeof n.text === 'string')
      .map(n => ({id:n.id, day:ok(n.day), type:str(n.type, 40) || NOTE_TYPES[0], text:str(n.text, 8000), who:str(n.who, 60)}));
    out.dishes = (Array.isArray(s.dishes) ? s.dishes : []).filter(d => d && typeof d.id === 'string').map(d => ({
      id:d.id, name:str(d.name, 120) || 'מנה', chapter:ok(d.chapter), where:str(d.where, 150), note:str(d.note, 1000),
      img:d.img && typeof d.img === 'object' && ['photo', 'gen', 'art', 'book'].includes(d.img.kind) ? {kind:d.img.kind, ref:str(d.img.ref, 200), ...(d.img.prompt ? {prompt:str(d.img.prompt, 300)} : {}), ...(d.img.from ? {from:str(d.img.from, 200)} : {}), ...(d.img.model ? {model:str(d.img.model, 80)} : {})} : null,
      recipe:d.recipe && typeof d.recipe === 'object' ? {source:str(d.recipe.source, 120), url:str(d.recipe.url, 500), lang:str(d.recipe.lang, 8),
        ingredients:(Array.isArray(d.recipe.ingredients) ? d.recipe.ingredients : []).map(x => str(x, 200)).slice(0, 60),
        steps:(Array.isArray(d.recipe.steps) ? d.recipe.steps : []).map(x => str(x, 1200)).slice(0, 40), note:str(d.recipe.note, 600), title:str(d.recipe.title, 150)} : null
    }));
    const lists = s.lists && typeof s.lists === 'object' ? s.lists : {};
    out.lists = Object.fromEntries(['pack', 'morning', 'grocery', 'pharmacy'].map(k => [k, (Array.isArray(lists[k]) ? lists[k] : []).filter(x => x && typeof x.text === 'string').map(x => ({id:x.id || uid(), text:str(x.text, 200), done:!!x.done}))]));
    out.board = cleanBoard(s.board);
    for (const day of Object.keys(out.board)) if (!out.chapters.some(c => c.id === day)) delete out.board[day];
    out.albumDay = ok(s.albumDay);
    out.albumAt = Object.fromEntries(Object.entries(s.albumAt && typeof s.albumAt === 'object' ? s.albumAt : {}).filter(([d, i]) => Number.isInteger(i) && i >= 0 && out.chapters.some(c => c.id === d)));
    out.dishAt = out.dishes.some(d => d.id === s.dishAt) ? s.dishAt : (out.dishes[0]?.id || '');
    const draft = s.draft && typeof s.draft === 'object' ? s.draft : {};
    out.draft = {text:str(draft.text, 8000), day:ok(draft.day), type:str(draft.type, 40) || NOTE_TYPES[0], who:str(draft.who, 60)};
    const auto = s.auto && typeof s.auto === 'object' ? s.auto : {}, print = s.print && typeof s.print === 'object' ? s.print : {};
    out.auto = {chapters:auto.chapters === 'manual' ? 'manual' : 'date', select:auto.select === 'best' ? 'best' : 'all', limit:SELECT_LIMITS.includes(auto.limit) ? auto.limit : 12, captions:['chapter', 'date', 'none'].includes(auto.captions) ? auto.captions : 'chapter',
      moments:auto.moments !== false, openers:auto.openers !== false, per:clamp(Math.round(Number(auto.per)) || DEFAULT_PER, 1, 6), plan:PAGE_PLANS.includes(auto.plan) ? auto.plan : 'mix'};
    const parts = print.parts && typeof print.parts === 'object' ? print.parts : {};
    out.print = {format:print.format === 'a4' ? 'a4' : 'a5', mode:print.mode === 'booklet' ? 'booklet' : 'pages', bleed:print.bleed === true, paper:print.paper === 'white' ? 'white' : 'warm',
      parts:{places:parts.places !== false, moments:parts.moments !== false, food:parts.food !== false}};
    out.quiet = !!s.quiet;
    out.cursor = Math.max(0, Math.min(LAST, Math.round(Number(s.cursor)) || 0));
    return out;
  }
  let state;
  {
    const saved = readJSON(STORAGE_KEY);
    try {
      if (saved && saved.version === 6) state = cleanV6(saved);
      else if (saved && saved.version === 5 && saved.lists && Array.isArray(saved.notes)) {
        state = cleanV6(fromV5(saved));
        // The upgrade is written at once, and the 2.x book is kept as it was (once) so nothing can be lost by it.
        try {
          if (!localStorage.getItem(STORAGE_KEY + '-2x')) localStorage.setItem(STORAGE_KEY + '-2x', JSON.stringify(saved));
          writeJSON(STORAGE_KEY, state); writeJSON(SHELF_KEY, shelf);
        } catch { /* the book still opens; it is saved on the next change */ }
      }
      else state = cleanV6(BOOK_ID === FIRST_BOOK ? sampleBook() : blankBook({title:bookEntry.title}));
    } catch { state = cleanV6(sampleBook()); }
  }
  const chapterById = id => state.chapters.find(c => c.id === id) || null;
  const chapterTitle = id => chapterById(id)?.title || '';
  const validChapter = id => chapterById(id) ? id : state.chapters[0].id;

  /* Same query as the CSS: two pages only when there is room for a real spread. */
  const spreadQuery = matchMedia('(min-width:900px) and (min-height:560px) and (min-aspect-ratio:5/4)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clampPage = n => Math.max(0, Math.min(LAST, Number(n) || 0));
  let single = !spreadQuery.matches;
  let cursor = clampPage(state.cursor);
  let busy = false, pending = null, layoutDirty = false, exporting = null, lastPdfUrl = '';
  let packGroup = 'pack', shoppingGroup = 'grocery', photos = [];
  const media = new Map();      // pictures that are not album photos (a dish's photo or drawing): id -> {url, w, h}
  let currentSpread = null, announceTimer, dbPromise = null, dialogReturn = null, suppressClickUntil = 0;

  const saveText = () => storageAvailable ? 'הספר נשמר במכשיר הזה' : 'השמירה חסומה כאן · השינויים זמניים עד סגירת הדף';
  /* Saves the book, and keeps its card on the shelf (title, dates, cover) up to date. */
  function save() {
    const was = storageAvailable;
    try {
      writeJSON(STORAGE_KEY, state);
      Object.assign(bookEntry, {title:state.book.title, who:state.book.who, when:state.book.when, cover:state.book.cover, updated:Date.now()});
      writeJSON(SHELF_KEY, shelf);
      storageAvailable = true;
    } catch { storageAvailable = false; }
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
  const eyebrow = s => `<span class="dt-eyebrow">${s}</span>`;
  const lines = text => esc(text).split('\n').filter(Boolean).join('<br>');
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
  const selectChapter = (value, attrs = '') => `<select ${attrs}>${state.chapters.map(c => `<option value="${esc(c.id)}" ${c.id === value ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select>`;
  const swipeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M14 7l5 5-5 5"/></svg>';

  function listRows(key) {
    return state.lists[key].map(item => `<label class="dt-check-row ${item.done ? 'completed' : ''}"><input type="checkbox" data-list="${key}" data-item="${item.id}" ${item.done ? 'checked' : ''}><span class="dt-check-text">${esc(item.text)}</span><span class="dt-complete-label">${item.done ? (key === 'grocery' || key === 'pharmacy' ? 'נקנה' : 'מוכן') : 'להשלים'}</span></label>`).join('');
  }
  function listPage(n, key) {
    const buying = n === P.shop, groups = buying ? [['grocery','סופר'],['pharmacy','סופר־פארם']] : [['pack','אריזה'],['morning','בבוקר']];
    const arr = state.lists[key], done = arr.filter(x => x.done).length;
    return wrap(n, eyebrow(buying ? 'THE SHOPPING PAGES' : 'BEFORE WE GO') +
      `<h2>${buying ? 'עוד כמה דברים<br>בדרך.' : 'אורזים את<br>הדברים הקטנים.'}</h2>
       <div class="dt-small">סימון משלים פריט; ביטול הסימון מחזיר אותו לרשימה. רשימה אפשר גם להדביק בעמוד אלבום.</div>
       <div class="dt-controls dt-list-tabs">${groups.map(([k, t]) => `<button type="button" data-action="listgroup:${k}" aria-pressed="${key === k}">${t}</button>`).join('')}</div>
       <div class="dt-progress-row"><span>${groups.find(x => x[0] === key)[1]}</span><span>${done} מתוך ${arr.length}</span></div>
       <div class="dt-progress" role="progressbar" aria-label="השלמת הרשימה" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${arr.length}"><span style="width:${done / (arr.length || 1) * 100}%"></span></div>
       <div class="dt-page-content">${listRows(key)}</div>
       <form class="dt-inline-form" data-form="item" data-list="${key}"><input type="text" name="text" aria-label="פריט חדש" placeholder="להוסיף עוד משהו…" required maxlength="200"><button class="dt-button secondary" type="submit">הוספה</button></form>`,
      '', buying ? 'SHOPPING' : 'PACKING');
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
          if (r.width > 40 && r.height > 40) url = DaytrippingMap.renderStill(key, mapData(key), r.width, r.height, key.startsWith('chapter:') ? chapterById(key.slice(8))?.view : null);
        }
      }
    }
    return `<div class="dt-map ${cls}" data-map="${key}">${url ? `<img class="dt-map-still" src="${url}" alt="">` : ''}</div>`;
  }
  const icons = {
    up:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14l6-6 6 6"/></svg>',
    down:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10l6 6 6-6"/></svg>',
    edit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19l1-4L16 5l3 3L9 18z"/></svg>',
    locate:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/></svg>'
  };
  const dateText = iso => { try { return new Date(iso + 'T12:00:00').toLocaleDateString('he-IL', {weekday:'long', day:'numeric', month:'long'}); } catch { return iso; } };
  const plural = (n, one, many) => n === 1 ? one : `${n} ${many}`;

  /* ── the journey: its chapters ── */
  function chapterCounts(id) {
    return {photos:photos.filter(p => p.day === id).length, places:state.places.filter(p => p.chapter === id).length,
      notes:state.notes.filter(x => x.day === id).length, dishes:state.dishes.filter(d => d.chapter === id).length};
  }
  const countText = c => [c.photos && plural(c.photos, 'תמונה אחת', 'תמונות'), c.places && plural(c.places, 'מקום אחד', 'מקומות'),
    c.notes && plural(c.notes, 'רגע אחד', 'רגעים'), c.dishes && plural(c.dishes, 'מנה אחת', 'מנות')].filter(Boolean).join(' · ') || 'עוד ריק';
  function journeyPage(n) {
    const last = state.chapters.length - 1;
    return wrap(n, eyebrow('THE JOURNEY, CHAPTER BY CHAPTER') +
      `<h2>כל פרק<br>הוא חלק מהסיפור.</h2><p class="dt-lede">פרק הוא יום, מקום או חוויה. כל פרק נפתח באלבום במפה שלו, ואחריה התמונות, הרגעים והאוכל.</p>
       <div class="dt-page-content"><ol class="dt-chapters">${state.chapters.map((c, i) => `<li class="dt-chapter-row" data-chapter="${esc(c.id)}">
           <span class="dt-route-n">${String(i + 1).padStart(2, '0')}</span>
           <span class="dt-chapter-text"><strong>${esc(c.title)}</strong>${c.sub ? `<span class="dt-chapter-sub">${esc(c.sub)}</span>` : ''}<span class="dt-small">${esc([c.date ? dateText(c.date) : '', countText(chapterCounts(c.id))].filter(Boolean).join(' · '))}</span></span>
           <span class="dt-chapter-tools">
             <button type="button" data-action="chapteredit:${esc(c.id)}" aria-label="עריכת הפרק ${esc(c.title)}">${icons.edit}<span>עריכה</span></button>
             <button type="button" data-action="chaptermove:${esc(c.id)}:-1" aria-label="להקדים את הפרק ${esc(c.title)}" ${i ? '' : 'disabled'}>${icons.up}</button>
             <button type="button" data-action="chaptermove:${esc(c.id)}:1" aria-label="לדחות את הפרק ${esc(c.title)}" ${i < last ? '' : 'disabled'}>${icons.down}</button>
             <button type="button" data-action="chapteralbum:${esc(c.id)}">לאלבום</button>
           </span></li>`).join('')}</ol>
         <div class="dt-controls">${button('פרק חדש', 'chapternew', 'accent')}${button('המקומות במפה', 'goto:' + P.places, 'secondary')}</div>
         <p class="dt-small">${sortsByDate() ? 'תמונה עם תאריך צילום נכנסת לבד לפרק של אותו יום, ויום בטיול שאין לו עדיין פרק פותח פרק חדש.' : state.auto.chapters === 'date' ? 'לפרקים אין תאריכים, אז תמונות נכנסות לפרק שבוחרים. פרק שמקבל תאריך יקבל לבד את התמונות של אותו יום.' : 'תמונות נכנסות לפרק שבוחרים כשמוסיפים אותן.'} משנים את זה בעמוד ״האלבום מסתדר לבד״.</p></div>`, '', 'THE JOURNEY');
  }

  /* ── places: where we were, on a map (no navigation) ── */
  function placeRow(p, i, sel) {
    const placed = Geo.placed(p);
    return `<li class="dt-stop ${sel === p.id ? 'selected' : ''} ${placed ? '' : 'unplaced'}" data-stop="${p.id}">
      <button type="button" class="dt-stop-main" data-action="place:${p.id}"><span class="dt-route-n">${String(i + 1).padStart(2, '0')}</span>${p.sticker && stickerById[p.sticker] ? `<span class="dt-stop-sticker" aria-hidden="true">${stickerEl(stickerById[p.sticker], false)}</span>` : ''}<span class="dt-stop-text"><strong>${esc(p.name)}</strong><span class="dt-small">${[chapterTitle(p.chapter), placed ? '' : 'עוד לא סומן במפה', p.note].filter(Boolean).map(esc).join(' · ')}</span></span></button>
      <span class="dt-stop-tools" ${sel === p.id ? '' : 'hidden'}>
        <button type="button" data-action="placeedit:${p.id}" aria-label="עריכת המקום ${esc(p.name)}">${icons.edit}עריכה</button>
        <button type="button" data-action="placeput:${p.id}">${placed ? 'הזזה במפה' : 'סימון במפה'}</button>
      </span>
    </li>`;
  }
  function searchBlock() {
    const r = search;
    return `<form class="dt-inline-form dt-search" data-form="search" role="search"><input type="search" name="text" value="${esc(r.q)}" placeholder="חיפוש מקום: עיר, מסעדה או כתובת" aria-label="חיפוש מקום לשמירה" maxlength="150" required data-search-input><button class="dt-button secondary" type="submit" ${r.status === 'busy' ? 'disabled' : ''}>חיפוש</button></form>
      ${r.status === 'busy' ? '<p class="dt-small" role="status">מחפשים…</p>' : ''}
      ${r.status === 'error' ? '<p class="dt-small dt-warn">לא הצלחנו להתחבר לשירות החיפוש. אפשר לסמן את המקום ישירות במפה.</p>' : ''}
      ${r.status === 'done' && !r.results.length ? '<p class="dt-small">לא נמצאו תוצאות. נסו שם אחר, או סמנו את המקום במפה.</p>' : ''}
      ${r.results.map((x, i) => `<div class="dt-result ${selectedId === 'r' + i ? 'selected' : ''}" data-result="r${i}"><div class="dt-result-text"><strong>${esc(x.name)}</strong><div class="dt-small">${esc(x.detail.slice(0, 100))}</div></div><div class="dt-result-tools"><button type="button" data-action="resultshow:${i}">במפה</button><button type="button" data-action="resultadd:${i}">שמירה</button></div></div>`).join('')}`;
  }
  function placesPage(n) {
    const list = shownPlaces(), cur = validChapter(state.albumDay);
    const chips = state.chapters.length > 1 ? `<div class="dt-chips dt-place-chips" role="group" aria-label="אילו מקומות להראות"><button type="button" data-action="placesall" aria-pressed="${placesAll}">כל הספר</button>${state.chapters.map(c => `<button type="button" data-action="placeschapter:${esc(c.id)}" aria-pressed="${!placesAll && c.id === cur}">${esc(c.title)}</button>`).join('')}</div>` : '';
    return wrap(n, `<div class="dt-route-head">${eyebrow('WHERE WE WERE')}<h2>המקומות<br>שלנו.</h2></div>
       ${chips}${mapSlot('places', 'dt-map-route')}
       <div class="dt-page-content"><div class="dt-here" data-here>${hereHTML()}</div>
         ${list.length ? `<p class="dt-small dt-hint">נגעו במקום כדי לערוך אותו, לתת לו מדבקה או להזיז אותו במפה.${state.auto.openers ? ' המקומות של כל פרק מצוירים גם במפה שפותחת אותו באלבום.' : ''}</p><ol class="dt-stops">${list.map((p, i) => placeRow(p, i, selectedId)).join('')}</ol>`
           : placesAll ? '<p class="dt-small">עוד לא שמרנו מקומות. חפשו מקום, סמנו אותו במפה, או שמרו את המקום שבו אתם עכשיו.</p>'
           : `<p class="dt-small">בפרק ״${esc(chapterTitle(cur))}״ עוד אין מקומות. חפשו מקום, סמנו אותו במפה, או שמרו את המקום שבו אתם עכשיו.</p>`}
         <div class="dt-addstop"><h3>להוסיף מקום</h3><label class="dt-field"><span>מקומות חדשים נכנסים לפרק</span>${selectChapter(validChapter(state.albumDay), 'data-upload-day aria-label="הפרק של המקומות החדשים"')}</label>${searchBlock()}
           <div class="dt-controls">${button('סימון במפה', 'addplace', 'secondary')}</div>
           <p class="dt-small">המפה והחיפוש של OpenStreetMap. משהו לא עובד? <button type="button" class="dt-link" data-action="syscheck">בדיקת מערכת</button></p></div></div>`, 'dt-route-page', 'OUR PLACES');
  }

  /* ── moments: words, quotes and stories ── */
  const quoteText = note => note.type === 'ציטוט' ? `״${note.text}״` : note.text;
  const noteCard = note => `<article class="dt-note ${note.type === 'ציטוט' ? 'dt-quote' : ''}"><span class="dt-small">${esc(note.type)}${note.who ? ' · ' + esc(note.who) : ''}</span><p>${esc(quoteText(note))}</p><button type="button" class="dt-link" data-action="deletenote:${note.id}">מחיקת הפתק</button></article>`;
  function notesPage(n) {
    return wrap(n, eyebrow('THE LITTLE THINGS') +
      `<h2>רק רגע.<br>כדאי לזכור אותו.</h2><p class="dt-lede">משפט שמישהו אמר, סיפור מהדרך, או סתם תחושה של חופשה.</p>
       <div class="dt-page-content"><form data-form="note" id="dt-note-form">
         <label class="dt-field"><span>באיזה פרק?</span>${selectChapter(validChapter(state.draft.day), 'name="day"')}</label>
         <label class="dt-field"><span>איזה מין רגע?</span><select name="type">${NOTE_TYPES.map(t => `<option ${state.draft.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
         <label class="dt-field"><span>מי אמר? (לציטוט)</span><input type="text" name="who" value="${esc(state.draft.who)}" maxlength="60" placeholder="למשל: רות, בת שלוש"></label>
         <label class="dt-field"><span>הסיפור שלנו</span><textarea name="text" maxlength="8000" required placeholder="רגע קטן מהיום…">${esc(state.draft.text)}</textarea></label>
         <div class="dt-controls"><button class="dt-button accent" type="submit">שמירה ביומן ובאלבום</button></div></form>
         <p class="dt-small">כל רגע נכנס גם לעמוד של הפרק באלבום. טיוטה נשמרת גם כשעוברים דף.</p><p class="dt-hand-note">לא צריך שיקרה משהו גדול<br>כדי שיהיה מה לזכור.</p></div>`, '', 'FIELD NOTES');
  }
  function notesListPage(n) {
    const groups = state.chapters.map(c => [c, state.notes.filter(x => x.day === c.id)]).filter(([, list]) => list.length);
    return wrap(n, eyebrow('COLLECTED MOMENTS') +
      `<h2>מהדרך,<br>במילים שלנו.</h2><p class="dt-small">${state.notes.length === 1 ? 'רגע אחד ביומן' : state.notes.length + ' רגעים ביומן'}</p>
       <div class="dt-page-content">${groups.length ? groups.map(([c, list]) => `<h3 class="dt-group-head">${esc(c.title)}</h3>${list.slice().reverse().map(noteCard).join('')}`).join('')
         : `<div class="dt-empty"><span class="dt-empty-mark">“</span>עוד לא כתבנו כאן.<br>העמוד מחכה למילים שלכם.</div>`}</div>
       <div class="dt-controls">${button('כתיבת רגע', 'goto:' + P.write, 'secondary')}${button('לראות באלבום', 'goto:' + P.album, 'secondary')}</div>`, '', 'OUR WORDS');
  }

  /* ── the food we ate ── */
  const dishById = id => state.dishes.find(d => d.id === id) || null;
  const currentDish = () => dishById(state.dishAt) || state.dishes[0] || null;
  function dishPicture(d) {
    if (!d || !d.img) return null;
    if (d.img.kind === 'art') return {url:assets[d.img.ref] || assets.kitchen, alt:'איור של ' + d.name};
    if (d.img.kind === 'book') { const p = photos.find(x => x.id === d.img.ref); return p ? {url:p.url, alt:'תמונה של ' + d.name, w:p.w, h:p.h} : null; }
    const m = media.get(d.img.ref);
    return m ? {url:m.url, alt:(d.img.kind === 'gen' ? 'איור של ' : 'תמונה של ') + d.name, w:m.w, h:m.h} : null;
  }
  const dishImg = (d, cls = '') => { const pic = dishPicture(d); return pic ? `<img class="${cls}" src="${pic.url}" alt="${esc(pic.alt)}">` : ''; };
  function foodPage(n) {
    return wrap(n, eyebrow('WHAT WE ATE ON THE WAY') +
      `<h2>מה אכלנו<br>בדרך.</h2><p class="dt-lede">כל מנה שאהבנו, עם תמונה או ציור, ומתכון כדי להכין אותה שוב בבית.</p>
       <div class="dt-page-content">${state.dishes.length ? `<div class="dt-dish-grid">${state.dishes.map(d => `<button type="button" class="dt-dish-card" data-action="dish:${d.id}"><span class="dt-dish-pic">${dishImg(d) || '<span class="dt-dish-empty">אין תמונה</span>'}</span><strong>${esc(d.name)}</strong><span class="dt-small">${esc([chapterTitle(d.chapter), d.where].filter(Boolean).join(' · '))}</span></button>`).join('')}</div>`
         : `<div class="dt-empty"><span class="dt-empty-mark">~</span>עוד לא רשמנו מנה.<br>מה הכי טעים היה בדרך?</div>`}
         <form class="dt-inline-form dt-dish-new" data-form="dish"><input type="text" name="text" required maxlength="120" placeholder="מה אכלנו? למשל: שקשוקה או פאד תאי" aria-label="שם המנה החדשה"><button class="dt-button accent" type="submit">מנה חדשה</button></form></div>`, '', 'THE FOOD');
  }
  function recipeHTML(r) {
    return `<div class="dt-recipe" lang="${r.lang === 'en' ? 'en' : 'he'}" dir="${r.lang === 'en' ? 'ltr' : 'rtl'}">${r.ingredients.length ? `<ul class="dt-ingredients">${r.ingredients.map(x => /:$/.test(x) ? `<li class="dt-ing-label">${esc(x)}</li>` : `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${r.steps.length ? `<ol class="dt-method">${r.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
      ${r.note ? `<p class="dt-small">${esc(r.note)}</p>` : ''}
      </div>${r.source ? `<p class="dt-small dt-source">מקור: ${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.source)}</a>` : esc(r.source)}${r.lang && r.lang !== 'he' ? ' · באנגלית' : ''}</p>` : ''}`;
  }
  function dishPage(n) {
    const d = currentDish();
    if (!d) return wrap(n, eyebrow('A DISH TO REMEMBER') + `<h2>עוד לא<br>רשמנו מנה.</h2><p class="dt-lede">בעמוד הקודם מוסיפים מנה: מה אכלנו ואיפה.</p><div class="dt-controls">${button('להוספת מנה', 'goto:' + P.food, 'accent')}</div>`, '', 'A DISH');
    const i = state.dishes.indexOf(d), r = d.recipe, has = r && (r.ingredients.length || r.steps.length);
    return wrap(n, `<div class="dt-dish-head">${eyebrow('A DISH TO REMEMBER · ' + String(i + 1).padStart(2, '0'))}<h2>${esc(d.name)}</h2>
         <p class="dt-small">${esc([chapterTitle(d.chapter), d.where, d.note].filter(Boolean).join(' · '))} <button type="button" class="dt-link" data-action="dishedit:${d.id}">עריכה</button></p></div>
       <div class="dt-page-content">
         <div class="dt-dish-photo" data-dish-photo>${dishImg(d) || '<p class="dt-small">אין עדיין תמונה למנה.</p>'}</div>
         <div class="dt-controls dt-dish-pics">${button(d.img ? 'החלפת התמונה' : 'תמונה של המנה', 'dishphoto:' + d.id, 'secondary')}${Food ? button('איור של המנה', 'dishart:' + d.id, 'secondary') : ''}</div>
         <h3>המתכון</h3><div data-recipe>${has ? recipeHTML(r) : `<p class="dt-small">עוד אין מתכון. ${Food ? 'אפשר למצוא אחד ברשת, או לכתוב אותו בעצמכם.' : 'אפשר לכתוב אותו כאן, כמו שהכנו או כמו שסיפרו לנו.'}</p>`}</div>
         <div class="dt-controls">${Food ? button(has ? 'מתכון אחר מהרשת' : 'למצוא מתכון ברשת', 'dishfind:' + d.id, has ? 'secondary' : 'accent') : ''}${button(has ? 'עריכת המתכון' : 'לכתוב מתכון', 'dishrecipe:' + d.id, Food || has ? 'secondary' : 'accent')}</div>
       </div>
       <div class="dt-controls dt-dish-nav">${state.dishes.length > 1 ? button('המנה הקודמת', 'dishstep:-1', 'secondary') + button('המנה הבאה', 'dishstep:1', 'secondary') : ''}${button('כל המנות', 'goto:' + P.food, 'secondary')}</div>`, 'dt-dish-page', 'A DISH');
  }

  /* ── photos ── */
  function uploadPage(n) {
    const day = validChapter(state.albumDay);
    return wrap(n, eyebrow('BRING YOUR OWN MEMORIES') +
      `<h2>התמונות שלכם.<br>הספר שלכם.</h2><p class="dt-lede">הוסיפו תמונות מהטלפון, והן ייכנסו לפרק המתאים באלבום ויסתדרו בעמודים.</p>
       <div class="dt-page-content"><label class="dt-field"><span>${sortsByDate() ? 'לאיזה פרק, כשאין לתמונה תאריך צילום?' : 'לאיזה פרק?'}</span>${selectChapter(day, 'id="dt-upload-day" data-upload-day')}</label>
         ${photoButtons(day, 'page')}
         <p class="dt-small dt-photo-status" role="status" data-photo-status></p>
         ${sortsByDate() || state.auto.select === 'best' ? `<p class="dt-small">${sortsByDate() ? 'כל תמונה נכנסת לפרק של היום שבו צולמה. ' : ''}${state.auto.select === 'best' ? `מתוך הרבה תמונות יחד נכנסות לעמודים הטובות ביותר, עד ${state.auto.limit} בכל פרק, והשאר מחכות במגש. ` : ''}<button type="button" class="dt-link" data-action="goto:${P.auto}">לשנות</button></p>` : ''}
         <p class="dt-small">${nativePhotos() ? 'התמונות נשמרות באפליקציה בטלפון הזה, מוקטנות ובלי פרטי המיקום שהמצלמה מוסיפה. התמונות המקוריות נשארות בגלריה.' : 'התמונות נשמרות בדפדפן הזה, מוקטנות ובלי פרטי המיקום שהמצלמה מוסיפה. התמונות המקוריות נשארות בגלריה.'}</p>
         <div class="dt-controls">${button('לכל התמונות', 'goto:' + P.photos, 'secondary')}</div><div class="dt-line"></div>
         <span class="dt-eyebrow">EVERY FRAME, A LITTLE STORY</span><p class="dt-hand-note">גם התמונה הלא מושלמת<br>יכולה להיות האהובה ביותר.</p></div>`, '', 'PHOTO INBOX');
  }
  function galleryPage(n) {
    const groups = state.chapters.map(c => [c, byTaken(photos.filter(p => p.day === c.id))]).filter(([, list]) => list.length);
    // a photo waits in the tray once its chapter has seen it and it is on none of the pages
    const waiting = new Map(groups.map(([c]) => { const on = onPageRefs(c.id), seen = new Set(dayBoard(c.id).seen); return [c.id, p => seen.has('p:' + p.id) && !on.has(p.id)]; }));
    return wrap(n, eyebrow('THE CONTACT SHEET') +
      `<h2>מה שראינו<br>בדרך.</h2><p class="dt-small">${photos.length === 1 ? 'תמונה אחת בספר' : photos.length + ' תמונות בספר'}</p>
       <div class="dt-page-content">${groups.map(([c, list]) => `<h3 class="dt-group-head">${esc(c.title)}</h3><div class="dt-photo-grid">${list.map(p => `<figure><button type="button" data-action="zoom:${p.id}" aria-label="הגדלת תמונה מ${esc(c.title)}"><img src="${p.url}" alt="תמונה שלכם מ${esc(c.title)}"></button><figcaption><span>${p.persisted === false ? 'זמנית' : 'נשמרה'}${waiting.get(c.id)(p) ? ' · במגש' : ''}</span><button type="button" data-action="deletephoto:${p.id}">הסרת התמונה</button></figcaption></figure>`).join('')}</div>`).join('')}
         ${photos.length ? '' : `<div class="dt-empty"><span class="dt-empty-mark">02</span>כאן יופיעו התמונות שתבחרו.<br>האיורים בספר הם חלק מהעיצוב; הזיכרונות יהיו שלכם.</div>`}</div>
       <div class="dt-controls">${button('הוספת תמונות', 'goto:' + P.addPhotos, 'secondary')}${button('לאלבום', 'goto:' + P.album)}</div>`, '', 'PHOTOGRAPHS');
  }
  /* ───────────── The album: a board you arrange ───────────── */
  const listNames = {pack:'אריזה', morning:'בבוקר', grocery:'סופר', pharmacy:'סופר־פארם'};
  const textStyles = {note:'פתק על הדף', tag:'תווית', plain:'כתב ישר על הנייר'};
  /* ── the pages of a day ── */
  const Layout = window.DaytrippingLayout;
  const STYLE_NAMES = {collage:'קולאז׳', grid:'פסיפס', hero:'תמונה מובילה', free:'חופשי', mix:'מתחלף'};
  const STYLE_HINTS = {collage:'פולארואידים מוטים קצת, חלקם עם סלוטייפ', grid:'שורות מסודרות, כל תמונה בצורה שלה', hero:'תמונה אחת גדולה, והשאר קטנות לידה', free:'אתם מסדרים ביד, והעמוד לא זז מעצמו'};
  const dayBoard = day => state.board[day] || (state.board[day] = {pages:[newPage(styleFor(state.auto.plan, 0))], seen:[], per:state.auto.per, plan:state.auto.plan});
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
    'apage', 'pagedesign', 'pagestyle', 'pagevariant', 'pagedelete', 'pageorg', 'orgpick', 'orgmove', 'orgdel', 'orgsure', 'orgauto', 'photomove', 'photomain',
    'trayadd', 'trayall', 'reviewpick', 'reviewall']);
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
  const aimedAt = day => !!albumTarget && albumTarget.day === day && Date.now() < albumTarget.until;
  /* In the order they were taken (the camera's clock); photos without a date keep the order they came in, after them. */
  const byTaken = list => list.map((p, i) => [p, i]).sort(([a, i], [b, j]) => (a.taken || '~') < (b.taken || '~') ? -1 : (a.taken || '~') > (b.taken || '~') ? 1 : i - j).map(([p]) => p);

  /* ── the automatic choice: the best photos of a batch, the rest wait in the tray ── */
  const FEW = 3;                                 // up to three photos at once always go in: the family chose them one by one
  const bitCount = n => { let c = 0; for (; n; n &= n - 1) c++; return c; };
  const hamming = (a, b) => { let d = 0; for (let i = 0; i < 16; i += 4) d += bitCount(parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16)); return d; };
  const takenAt = p => p.taken ? Date.parse(p.taken) : NaN;
  /* Two shots of one moment: a burst (within ten seconds, the same picture give or take a hand's shake), or almost the
     same picture within two minutes; with no time to go by, only almost exactly the same picture. Unrelated pictures
     differ in about half of the 64 bits. */
  function sameMoment(a, b) {
    if (!/^[0-9a-f]{16}$/.test(a.dh || '') || !/^[0-9a-f]{16}$/.test(b.dh || '')) return false;
    const d = hamming(a.dh, b.dh), ta = takenAt(a), tb = takenAt(b);
    if (!Number.isFinite(ta) || !Number.isFinite(tb)) return d <= 5;
    const apart = Math.abs(ta - tb);
    return apart <= 10000 ? d <= 16 : apart <= 120000 && d <= 10;
  }
  const looks = p => Number.isFinite(p.q) ? p.q : .5;
  const best = list => list.reduce((a, b) => looks(b) > looks(a) ? b : a);
  /* From a batch in the order it was taken: one photo of each run of near-identical shots (the best of them); then,
     while there are more than `room`, the best of each stretch of the day, so the pages tell the whole day and not
     only its best hour. Returns the chosen photos, still in the order they were taken. */
  function pickBest(list, room) {
    const runs = [];
    for (const p of list) {
      const run = runs.slice(-3).find(r => r.some(x => sameMoment(x, p)));
      if (run) run.push(p); else runs.push([p]);
    }
    let pool = runs.map(best);
    if (pool.length > room) {
      let k = 0;
      pool = Array.from({length:Math.max(0, room)}, (_, i) => Math.floor(pool.length * (i + 1) / room) - Math.floor(pool.length * i / room))
        .map(size => best(pool.slice(k, k += size)));
    }
    return pool;
  }
  /* What the automatic choice left out of each chapter in the last batch (photo ids), for the review after it. */
  const boardPicks = new Map();
  /* Lays photos (in order) on a chapter's pages: they fill what is left of `first`, and the rest spreads evenly over new
     pages right after it, `per` each. Returns the pages they went to, in order. */
  function placePhotos(day, list, first) {
    const b = dayBoard(day);
    if (!list.length) return [];
    const room = Math.min(list.length, Math.max(0, b.per - pagePhotos(first).length)), slots = Array(room).fill(first);
    let at = b.pages.indexOf(first) + 1;
    for (const size of list.length > room ? evenSizes(list.length - room, b.per) : []) {
      const pg = newPage(styleFor(b.plan, at));
      b.pages.splice(at++, 0, pg);
      for (let i = 0; i < size; i++) slots.push(pg);
    }
    list.forEach((p, i) => putPhoto(day, slots[i], p.id));
    return [...new Set(slots)];
  }
  /* Photos and journal notes of a day find their way onto its pages on their own, once; taking one off a page keeps
     it from coming back (it waits in the tray). New photos fill the page they are aimed at (or the last one), then open
     pages right after it, `per` photos each; with the automatic choice on, a batch brings only its best photos.
     A page that arranges itself does so again whenever its photos change. */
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
      const added = byTaken(photos.filter(p => p.day === day && !p.arriving && !b.seen.includes('p:' + p.id)));
      const aimed = aimedAt(day);
      const first = (aimed && b.pages.find(x => x.id === albumTarget.page)) || b.pages[b.pages.length - 1];
      let chosen = added;
      if (!aimed && state.auto.select === 'best' && added.length > FEW) {
        const onPages = b.pages.reduce((n, pg) => n + pagePhotos(pg).length, 0);
        chosen = pickBest(added, Math.max(0, state.auto.limit - onPages));
        boardPicks.set(day, [...(boardPicks.get(day) || []), ...added.filter(p => !chosen.includes(p)).map(p => p.id)]);
      }
      added.forEach(p => { b.seen.push('p:' + p.id); changed = true; });
      // a batch fills what is left of its page, and the rest spreads evenly over new pages right after it
      const went = placePhotos(day, chosen, first);
      went.forEach(pg => { if (autoPage(pg)) redo.add(pg); });
      if (aimed && went.length) { showPage(day, b.pages.indexOf(went[0])); albumTarget = null; }
      b.pages.forEach(x => { if (x.dirty) redo.add(x); });
      redo.forEach(x => { if (b.pages.includes(x)) { arrange(x); changed = true; } });
    }
    const notesTo = curPage(day);
    let noted = false;
    state.notes.filter(n => n.day === day && !b.seen.includes('n:' + n.id)).forEach((n, k) => {
      b.seen.push('n:' + n.id); changed = true;
      if (state.auto.moments) { addItem(day, {kind:'note', ref:n.id, r:k % 2 ? 2 : -2}, notesTo); noted = true; }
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
    if (it.kind === 'photo') return 'תמונה · ' + chapterTitle(day);
    if (it.kind === 'note') return 'פתק מהיומן';
    if (it.kind === 'text') return 'טקסט: ' + String(it.text || '').slice(0, 24);
    return 'רשימה: ' + (listNames[it.ref] || '');
  }
  function itemInner(day, it) {
    if (it.kind === 'sticker') { const s = stickerById[it.ref]; return s ? stickerEl(s) : ''; }
    if (it.kind === 'photo') { const p = photos.find(x => x.id === it.ref); return p ? `<div class="dt-pol"><img src="${p.url}" alt="" draggable="false"><span>${esc(captionOf(day))}</span></div>` : ''; }
    if (it.kind === 'note') { const n = state.notes.find(x => x.id === it.ref); return n ? `<div class="dt-txt dt-txt-note"><small>${esc(n.type)}${n.who ? ' · ' + esc(n.who) : ''}</small><p>${esc(quoteText(n))}</p></div>` : ''; }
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
      : 'גוררים כדי להזיז, וגם לעמוד אחר או למגש. נגיעה בפריט פותחת גודל וסיבוב.';
    const i = pageIndex(day), count = b.pages.length, tray = trayMarkup(day);
    return `<div class="dt-pager" role="group" aria-label="העמודים של הפרק ${esc(chapterTitle(day))}">
        <button type="button" class="dt-pager-turn" data-action="apage:prev" aria-label="${i || !openerOn() ? 'העמוד הקודם' : 'המפה שפותחת את הפרק'}"${i || openerOn() ? '' : ' disabled'}>${PAGER_ARROW.prev}</button>
        <span class="dt-pager-now">עמוד <b>${i + 1}</b> מתוך ${count}<small data-pager-look>${pagerLook(pg)}</small></span>
        <button type="button" class="dt-pager-turn" data-action="apage:next" aria-label="העמוד הבא"${i < count - 1 ? '' : ' disabled'}>${PAGER_ARROW.next}</button>
        <button type="button" class="dt-pager-add" data-action="apage:new" aria-label="עמוד חדש אחרי העמוד הזה">+ עמוד</button>
      </div>
      <div class="dt-page-tools" role="group" aria-label="העמוד">${button('עיצוב', 'pagedesign', 'secondary')}${third}${button('כל העמודים', 'pageorg', 'secondary')}</div>
      ${tray || `<p class="dt-small dt-hint">${hint}</p>`}`;
  }

  /* ── the tray: the chapter's photos that are on none of its pages ──
     What the automatic choice left out, and what was taken off a page. A tap puts a photo on the page on screen;
     it can also be dragged onto the page. */
  const onPageRefs = day => new Set(dayItems(day).filter(i => i.kind === 'photo').map(i => i.ref));
  const trayPhotos = day => { const on = onPageRefs(day); return byTaken(photos.filter(p => p.day === day && !p.arriving && !on.has(p.id))); };
  function trayMarkup(day) {
    const list = trayPhotos(day);
    if (!list.length) return '';
    const n = pageIndex(day) + 1;
    return `<div class="dt-tray" role="group" aria-label="המגש: ${photoCount(list.length)} של הפרק שלא נמצאות בעמודים">
        <div class="dt-tray-head"><b>המגש</b><span>${photoCount(list.length)}</span><button type="button" class="dt-link" data-action="trayall">הכול לעמודים</button></div>
        <div class="dt-tray-strip">${list.map(p => `<button type="button" class="dt-tray-photo" data-action="trayadd:${p.id}" data-tray="${p.id}" aria-label="תמונה מהמגש: הוספה לעמוד ${n}"><img src="${p.url}" alt="" draggable="false"></button>`).join('')}</div>
      </div>`;
  }
  /* A photo from the tray onto the page on screen: where it was dropped on a page arranged by hand, and in the place of
     the photo it was dropped on (or last) on a page that arranges itself. */
  function trayToPage(day, ref, at = null) {
    const pg = curPage(day);
    if (!photos.some(p => p.id === ref && p.day === day) || onPageRefs(day).has(ref)) return null;
    const it = putPhoto(day, pg, ref);
    if (at && autoPage(pg)) {
      const pics = pagePhotos(pg).filter(x => x !== it);
      const near = pics.reduce((m, x) => { const d = Math.hypot(x.x - at.x, x.y - at.y); return d < m.d ? {d, x} : m; }, {d:.25, x:null}).x;
      if (near) { pg.items = pg.items.filter(x => x !== it); pg.items.splice(pg.items.indexOf(near), 0, it); }
    } else if (at) {
      const half = it.w / 2;
      it.x = clamp(at.x, half, 1 - half); it.y = clamp(at.y, .1, .9);
    }
    if (autoPage(pg)) arrange(pg);
    return it;
  }
  /* Photos from the tray at the end of the chapter: on its last page while there is room, then on new pages. */
  function trayToEnd(day, list) {
    const b = dayBoard(day), went = placePhotos(day, byTaken(list), b.pages[b.pages.length - 1]);
    went.forEach(pg => { if (autoPage(pg)) arrange(pg); });
    return went;
  }
  /* A photo off its page and into the tray. The photos left on the page close the gap; a page left with nothing on it
     goes away (the chapter keeps at least one page). */
  function takeOffPage(day, id) {
    const b = dayBoard(day), pg = pageOfItem(day, id);
    if (!pg) return false;
    const shown = curPage(day), at = pageIndex(day);
    pg.items = pg.items.filter(x => x.id !== id);
    if (!pg.items.length && b.pages.length > 1) {
      b.pages = b.pages.filter(x => x !== pg);
      showPage(day, b.pages.includes(shown) ? b.pages.indexOf(shown) : at);
    } else if (autoPage(pg)) arrange(pg);
    if (boardSel === id) boardSel = null;
    return true;
  }
  /* The organizer's "move here": the picked photos, from pages and from the tray, go to one page (or to a new page at
     the end of the chapter), or back to the tray. Returns what to tell the family. */
  function gather(day, sel, to) {
    const items = sel.filter(id => !id.startsWith('tray:') && pageOfItem(day, id));
    const on = onPageRefs(day), refs = sel.filter(id => id.startsWith('tray:')).map(id => id.slice(5)).filter(ref => !on.has(ref) && photos.some(p => p.id === ref && p.day === day));
    if (to === 'tray') {
      items.forEach(id => takeOffPage(day, id));
      return items.length ? (items.length === 1 ? 'התמונה עברה למגש' : `${items.length} תמונות עברו למגש`) : '';
    }
    if (!items.length && !refs.length) return '';
    const b = dayBoard(day);
    let target = b.pages.find(pg => pg.id === to);
    if (!target) { target = newPage(styleFor(b.plan, b.pages.length)); b.pages.push(target); }
    const done = items.length ? movePhotos(day, items, target.id) : null;
    refs.forEach(ref => putPhoto(day, target, ref));
    if (refs.length && autoPage(target)) arrange(target);
    showPage(day, b.pages.indexOf(target));
    const n = (done?.moved || 0) + refs.length;
    return `${n === 1 ? 'התמונה עברה' : n + ' תמונות עברו'} לעמוד ${b.pages.indexOf(target) + 1}${done?.emptied ? ' · עמוד שהתרוקן הוסר' : ''}`;
  }
  /* A short glow where a dragged photo went, so the eye can follow it. */
  function pulse(where) {
    const el = currentSpread?.querySelector({prev:'[data-action="apage:prev"]', next:'[data-action="apage:next"]', new:'[data-action="apage:next"]', tray:'.dt-tray'}[where] || 'none');
    if (!el) return;
    el.classList.remove('dt-pulse'); void el.offsetWidth; el.classList.add('dt-pulse');
    setTimeout(() => el.classList.remove('dt-pulse'), 1300);
  }
  /* A photo dragged off the page on screen: to the page before or after it, to a new page right after it, or to the
     tray. The page on screen stays (unless it is left empty), and the pager shows where the photo went. */
  function sendPhoto(day, id, where) {
    const b = dayBoard(day), pg = curPage(day), i = b.pages.indexOf(pg), it = pg.items.find(x => x.id === id);
    if (!it || it.kind !== 'photo') return '';
    if (where === 'tray') { takeOffPage(day, id); return 'התמונה עברה למגש'; }
    let target = where === 'prev' ? b.pages[i - 1] : where === 'next' ? b.pages[i + 1] : null;
    if (where === 'new') { target = newPage(styleFor(b.plan, i + 1)); b.pages.splice(i + 1, 0, target); }
    if (!target) return '';
    movePhotos(day, [id], target.id);
    if (b.pages.includes(pg)) showPage(day, b.pages.indexOf(pg));
    if (boardSel === id) boardSel = null;
    return `התמונה עברה לעמוד ${b.pages.indexOf(target) + 1}${where === 'new' ? ', עמוד חדש' : ''}`;
  }
  /* While a photo is dragged, the page's tools give their place to where it can go. */
  function dropBarMarkup(day) {
    const b = dayBoard(day), i = pageIndex(day);
    const zone = (where, label) => `<div class="dt-drop" data-drop="${where}">${label}</div>`;
    return `<div class="dt-drop-bar" data-drop-bar aria-hidden="true">${i > 0 ? zone('prev', '→ לעמוד ' + i) : ''}${i < b.pages.length - 1 ? zone('next', 'לעמוד ' + (i + 2) + ' ←') : ''}${zone('new', '+ לעמוד חדש')}${zone('tray', 'למגש')}</div>`;
  }

  /* ── after a batch: going over the automatic choice ──
     Chapter by chapter, which photos went onto the pages and which wait in the tray. A tap moves a photo between
     the two (onto the chapter's last pages, or off its page), and the pages arrange themselves again. */
  let reviewing = [];
  function reviewMarkup() {
    const ids = new Set(reviewing);
    let on = 0, total = 0;
    const sections = state.chapters.map(c => {
      const list = byTaken(photos.filter(p => ids.has(p.id) && p.day === c.id));
      if (!list.length) return '';
      const here = onPageRefs(c.id), n = list.filter(p => here.has(p.id)).length;
      on += n; total += list.length;
      return `<section class="dt-org-page" aria-label="${esc(c.title)}"><header><b>${esc(c.title)}</b><span>${n} מתוך ${list.length} בעמודים</span></header>
        <div class="dt-org-grid">${list.map(p => {
          const yes = here.has(p.id);
          return `<button type="button" class="dt-org-photo dt-review-photo" data-action="reviewpick:${p.id}" aria-pressed="${yes}" aria-label="${yes ? 'בעמודים. נגיעה מעבירה למגש' : 'במגש. נגיעה מכניסה לעמודים'}"><img src="${p.url}" alt="" draggable="false"></button>`;
        }).join('')}</div></section>`;
    }).join('');
    return `<h2>הבחירה של האלבום</h2>
      <p class="dt-small">מכל רצף של תמונות כמעט זהות נכנסה אחת, ומהשאר החדות והמוארות, מכל שעות היום, עד ${state.auto.limit} בכל פרק. מה שלא נכנס מחכה במגש של הפרק, מתחת לעמוד באלבום. נגיעה בתמונה מכניסה או מוציאה אותה.</p>
      <p class="dt-org-count" role="status" tabindex="-1" data-repaint-focus>${on} מתוך ${total} בעמודים</p>
      <div class="dt-org-pages dt-picker-scroll" data-org-scroll>${sections}</div>
      <div class="dt-controls">${button('הכול לעמודים', 'reviewall', 'secondary')}${button('סיום', 'close', 'accent')}</div>`;
  }
  function reviewDialog(ids) {
    reviewing = ids.slice();
    openDialog(`<div data-review>${reviewMarkup()}</div>`);
  }
  function boardTools(day) {
    const pg = curPage(day), it = boardSel && findItem(day, boardSel);
    if (!it) return pageTools(day);
    const b = (label, act, cls = '') => `<button type="button" class="${cls}" data-action="${act}">${label}</button>`;
    const own = it.kind === 'sticker' ? b('היפוך', 'itemflip') : it.kind === 'text' || it.kind === 'list' ? b(it.kind === 'text' ? 'עריכה' : 'בחירת פריטים', 'itemedit')
      : it.kind === 'photo' ? b('לעמוד אחר', 'photomove') + (pg.style === 'hero' && pagePhotos(pg)[0] !== it ? b('לתמונה הראשית', 'photomain') : '') : '';
    return `<div class="dt-tools" role="toolbar" aria-label="עריכת הפריט הנבחר"><strong class="dt-tools-name">${esc(itemLabel(day, it))}</strong>
      <div class="dt-tools-grid">${b('קטן יותר', 'itemsize:-')}${b('גדול יותר', 'itemsize:+')}${b('סיבוב ↶', 'itemrot:-')}${b('סיבוב ↷', 'itemrot:+')}${b('לפנים', 'itemfront')}${b('לאחור', 'itemback')}${own}${it.kind === 'photo' ? b('למגש', 'itemremove') : b('הסרה מהעמוד', 'itemremove', 'danger')}</div></div>`;
  }
  function albumPage(n, day = state.albumDay) {
    syncBoard(day);
    if (albumOpener && openerOn()) return openerPage(n, day);
    const b = dayBoard(day), i = pageIndex(day), pg = b.pages[i], count = b.pages.length;
    const items = pg.items.slice().sort((p, q) => p.z - q.z);
    const empty = i ? 'עמוד ריק.<br>העבירו אליו תמונות מ״כל העמודים״,<br>או הוסיפו משהו חדש.' : 'העמוד ריק.<br>הוסיפו מדבקה, טקסט, רשימה או תמונה.';
    const ch = chapterById(day), at = state.chapters.indexOf(ch);
    return wrap(n, eyebrow('CHAPTER ' + String(at + 1).padStart(2, '0') + ' · THE FAMILY SCRAPBOOK') +
      `<h2>${esc(ch.sub || ch.title)}</h2>
       <div class="dt-controls dt-board-bar">${selectChapter(day, 'data-album-day aria-label="פרק באלבום"')}${button('הוספה לעמוד', 'boardadd', 'accent')}</div>
       <div class="dt-page-content dt-board-content"><div class="dt-board-layout">
         <div class="dt-board" data-board="${esc(day)}" data-bpage="${pg.id}" role="group" aria-label="עמוד ${i + 1} מתוך ${count} בפרק ${esc(ch.title)} באלבום. אפשר לגרור כל פריט כדי לסדר את העמוד.">${items.map(it => itemHTML(day, it)).join('')}${items.length ? '' : `<p class="dt-board-empty">${empty}</p>`}</div>
         <div class="dt-board-tools" data-board-tools>${boardTools(day)}</div></div></div>
       <div class="dt-controls dt-board-more">${button('כל המדבקות', 'goto:' + P.stickers, 'secondary')}${button('הוספת תמונות', 'goto:' + P.addPhotos, 'secondary')}</div>`, '', 'MEMORIES / ' + ch.title);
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
    return `<h2>עיצוב העמוד</h2><p class="dt-small">עמוד ${i + 1} מתוך ${b.pages.length} בפרק ״${esc(chapterTitle(day))}״${n ? ' · ' + photoCount(n) : ''}. בוחרים, והעמוד מסתדר מעצמו.</p>
      <div class="dt-style-grid" role="radiogroup" aria-label="העיצוב של העמוד">${PAGE_STYLES.map(card).join('')}</div>
      ${b.pages.length > 1 ? `<label class="dt-preference"><input type="checkbox" data-style-all ${designAll ? 'checked' : ''}>אותו עיצוב לכל ${b.pages.length} העמודים של הפרק</label>` : ''}
      <div class="dt-controls">${button('סיום', 'close', 'accent')}</div>`;
  }
  const designDialog = day => openDialog(`<div data-design>${designMarkup(day)}</div>`);
  /* The day's pages side by side: pick photos, then "move here" on the page they should go to. */
  let orgSel = new Set(), orgSure = false;
  function organizerMarkup(day) {
    const b = dayBoard(day), now = pageIndex(day), tray = trayPhotos(day);
    orgSel = new Set([...orgSel].filter(id => id.startsWith('tray:') ? tray.some(p => 'tray:' + p.id === id) : pageOfItem(day, id)));
    const total = b.pages.reduce((sum, pg) => sum + pagePhotos(pg).length, 0), picked = orgSel.size;
    const fromPages = [...orgSel].some(id => !id.startsWith('tray:'));
    const traySection = tray.length || fromPages ? `<section class="dt-org-page dt-org-tray" aria-label="המגש">
        <header><b>המגש</b><span>${tray.length ? photoCount(tray.length) + ' שלא בעמודים' : 'ריק'}</span>${fromPages ? '<button type="button" class="dt-org-here" data-action="orgmove:tray">העברה לכאן</button>' : ''}</header>
        <div class="dt-org-grid">${tray.map((p, k) => {
          const on = orgSel.has('tray:' + p.id);
          return `<button type="button" class="dt-org-photo" data-action="orgpick:tray:${p.id}" aria-pressed="${on}" aria-label="תמונה ${k + 1} במגש${on ? ', נבחרה' : ''}"><img src="${p.url}" alt="" draggable="false"></button>`;
        }).join('')}</div></section>` : '';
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
    return `<h2>כל העמודים של ״${esc(chapterTitle(day))}״</h2>
      <p class="dt-small">${photoCount(total)} ב־${b.pages.length === 1 ? 'עמוד אחד' : b.pages.length + ' עמודים'}${tray.length ? ', ועוד ' + photoCount(tray.length) + ' במגש' : ''}. נגעו בתמונות כדי לבחור אותן, ואז ב״העברה לכאן״ בעמוד שאליו הן עוברות, או במגש.</p>
      <p class="dt-org-count" role="status" tabindex="-1" data-repaint-focus>${picked ? (picked === 1 ? 'נבחרה תמונה אחת' : `נבחרו ${picked} תמונות`) : ''}</p>
      <div class="dt-org-pages dt-picker-scroll" data-org-scroll>${b.pages.map(page).join('')}
        <section class="dt-org-page dt-org-new" aria-label="עמוד חדש"><header><b>עמוד חדש</b><span>בסוף הפרק</span>${picked ? '<button type="button" class="dt-org-here" data-action="orgmove:new">העברה לכאן</button>' : ''}</header></section>${traySection}</div>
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
      `<h2>מזכרות<br>מנייר וצבע.</h2><label class="dt-field"><span>מוסיפים לעמוד בפרק</span>${selectChapter(validChapter(state.albumDay), 'data-album-day aria-label="הפרק שאליו מוסיפים מדבקות"')}</label>
       <p class="dt-small">אפשר להוסיף אותה מדבקה כמה פעמים, ואז לגרור אותן באלבום. ״הסרת אחת״ לא מוחקת מדבקה מהערכה.</p>
       <div class="dt-page-content" data-picker>${stickerPicker()}</div>
       <div class="dt-controls">${button('לסדר את העמוד', 'goto:' + P.album, 'secondary')}</div>`, '', 'PRINTED SOUVENIRS');
  }

  /* ── dialogs: what to put on the page ── */
  function addMenu() {
    openDialog(`<h2>מה מוסיפים לעמוד?</h2><p class="dt-small">עמוד ${pageIndex(state.albumDay) + 1} בפרק ״${esc(chapterTitle(state.albumDay))}״</p>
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
    openDialog(`<h2>מהיומן ומהתמונות</h2><p class="dt-small">רגעים ותמונות שלא נמצאים באף עמוד של הפרק ״${esc(chapterTitle(day))}״. מה שתוסיפו ייכנס לעמוד ${pageIndex(day) + 1}.</p>
      <div class="dt-picker-scroll">${notes.map(x => `<div class="dt-add-row"><span><b>${esc(chapterTitle(x.day))} · ${esc(x.type)}</b>${esc(x.text.slice(0, 90))}</span><button type="button" data-action="addnote:${x.id}">הוספה</button></div>`).join('')}
      ${pics.map(p => `<div class="dt-add-row"><span><img src="${p.url}" alt="" class="dt-add-thumb"><b>תמונה · ${esc(chapterTitle(p.day))}</b></span><button type="button" data-action="addphoto:${p.id}">הוספה</button></div>`).join('')}
      ${notes.length || pics.length ? '' : '<p class="dt-empty-line">אין כרגע רגעים או תמונות להוסיף. כתבו רגע או הוסיפו תמונה, והם יופיעו כאן ובעמוד.</p>'}</div>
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
  /* Where a dragged photo would go: one of the drop zones under the finger, if any. */
  const dropAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-drop]') || null;
  function setDropBar(day, on) {
    const tools = currentSpread?.querySelector('[data-board-tools]');
    if (!tools) return;
    tools.querySelector('[data-drop-bar]')?.remove();
    if (on) tools.insertAdjacentHTML('beforeend', dropBarMarkup(day));
  }
  /* A tray photo dragged onto the page: a small copy follows the finger, and lifting it over the page puts it there. */
  let trayDrag = null;
  function trayDown(e, el) {
    if (busy || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    trayDrag = {id:e.pointerId, el, ref:el.dataset.tray, x0:e.clientX, y0:e.clientY, ghost:null, over:null};
  }
  function trayMove(e) {
    const g = trayDrag;
    if (!g || e.pointerId !== g.id) return false;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.ghost) {
      // a sideways touch scrolls the tray; a lift towards the page (or any mouse drag) carries the photo
      if (Math.hypot(dx, dy) < 8 || (e.pointerType === 'touch' && Math.abs(dy) < Math.abs(dx))) return true;
      try { g.el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      g.ghost = document.createElement('img');
      g.ghost.className = 'dt-tray-ghost';
      g.ghost.src = g.el.querySelector('img')?.src || '';
      g.ghost.alt = '';
      document.body.appendChild(g.ghost);
    }
    e.preventDefault();
    g.ghost.style.transform = `translate(${e.clientX - 32}px,${e.clientY - 32}px) rotate(-3deg)`;
    const board = document.elementFromPoint(e.clientX, e.clientY)?.closest('.dt-board');
    if (board !== g.over) { g.over?.classList.remove('dt-board-drop'); board?.classList.add('dt-board-drop'); g.over = board; }
    return true;
  }
  function trayUp(e) {
    const g = trayDrag;
    if (!g || e.pointerId !== g.id) return false;
    trayDrag = null;
    if (!g.ghost) return true;                    // a tap: the click adds it to the page
    g.ghost.remove(); g.over?.classList.remove('dt-board-drop');
    suppressClickUntil = performance.now() + 450;
    const board = e.type === 'pointerup' && g.over;
    if (board) {
      const r = board.getBoundingClientRect(), day = board.dataset.board;
      const it = trayToPage(day, g.ref, {x:(e.clientX - r.left) / r.width, y:(e.clientY - r.top) / r.height});
      if (it) { boardSel = null; save(); refresh(); announce(`התמונה נוספה לעמוד ${pageIndex(day) + 1}`); }
    }
    return true;
  }
  function setupBoard() {
    const pts = new Map();
    const down = e => {
      if (busy) return;
      const tray = e.target.closest('.dt-tray-photo');
      if (tray) { trayDown(e, tray); return; }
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
        if (boardGesture.bar) { setDropBar(day, false); boardGesture.bar = false; boardGesture.drop = null; el.classList.remove('dt-leaving'); }
        Object.assign(boardGesture, {mode:'pinch', w0:it.w, r0:it.r, a0:Math.atan2(q.y - p.y, q.x - p.x), d0:Math.max(12, Math.hypot(q.x - p.x, q.y - p.y))});
      }
    };
    const move = e => {
      if (trayMove(e)) return;
      const g = boardGesture;
      if (!g || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, {x:e.clientX, y:e.clientY});
      if (g.mode === 'move') {
        const dx = e.clientX - g.px, dy = e.clientY - g.py;
        if (!g.moved && Math.hypot(dx, dy) < 3) return;
        g.moved = true;
        g.it.x = clamp(g.x0 + dx / g.rect.width, 0, 1); g.it.y = clamp(g.y0 + dy / g.rect.height, 0, 1);
        // a photo can also leave the page: to the page before or after, a new page, or the tray
        if (g.it.kind === 'photo') {
          if (!g.bar) { setDropBar(g.day, true); g.bar = true; }
          const zone = dropAt(e.clientX, e.clientY), was = g.drop;
          g.drop = zone?.dataset.drop || null;
          if (g.drop !== was) {
            currentSpread?.querySelectorAll('[data-drop-bar] [data-drop]').forEach(z => z.classList.toggle('on', z === zone));
            g.el.classList.toggle('dt-leaving', !!g.drop);
          }
        }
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
      if (trayUp(e)) return;
      if (!pts.delete(e.pointerId)) return;
      const g = boardGesture;
      if (pts.size === 0) {
        boardGesture = null;
        if (g?.drop && e.type === 'pointerup') {      // dropped on a zone: the photo goes there, and the page stays as it was
          g.it.x = g.x0; g.it.y = g.y0;
          const said = sendPhoto(g.day, g.it.id, g.drop);
          save(); refresh();
          if (said) { announce(said); pulse(g.drop); }
          return;
        }
        if (g?.bar) { setDropBar(g.day, false); g.el.classList.remove('dt-leaving'); }
        if (g && g.moved) { touchPhoto(g.day, g.it); save(); }
      }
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
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (it.kind === 'photo') { takeOffPage(day, it.id); save(); refresh(); announce('התמונה עברה למגש'); }
      else { removeItem(day, it.id); announce('הפריט הוסר מהעמוד'); }
      return true;
    }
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
      boardSel = it.id; save(); repaintPickers(); refresh(); announce('המדבקה נוספה לעמוד בפרק ״' + chapterTitle(day) + '״. אפשר לגרור אותה באלבום.');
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
      if (args[0] === 'prev' && !i && openerOn()) { openOpener(); return; }
      if (args[0] === 'prev') showPage(day, i - 1);
      else if (args[0] === 'next') showPage(day, i + 1);
      else if (args[0] === 'new') { b.pages.splice(i + 1, 0, newPage(styleFor(b.plan, i + 1))); showPage(day, i + 1); }
      boardSel = null; save(); refresh();
      const now = pageIndex(day);
      announce(args[0] === 'new' ? `נוסף עמוד ${now + 1} בפרק ״${chapterTitle(day)}״` : `עמוד ${now + 1} מתוך ${b.pages.length}`);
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
      const said = gather(day, [...orgSel], args.join(':'));
      orgSel = new Set(); boardSel = null;
      if (said) { save(); refresh(); announce(said); }
      repaintDialog('[data-organizer]', organizerMarkup(day));
    }
    // the tray, and going over the automatic choice
    else if (action === 'trayadd') {
      const it = trayToPage(day, args.join(':'));
      if (it) {
        boardSel = null; save(); refresh(); announce(`התמונה נוספה לעמוד ${pageIndex(day) + 1}`);
        currentSpread?.querySelector('.dt-tray-photo, [data-action="pagedesign"]')?.focus({preventScroll:true});
      }
    }
    else if (action === 'trayall') {
      const list = trayPhotos(day);
      if (list.length) {
        const went = trayToEnd(day, list), b = dayBoard(day);
        if (went.length) showPage(day, b.pages.indexOf(went[0]));      // the album turns to where they went
        boardSel = null; save(); refresh();
        announce(`${list.length === 1 ? 'התמונה נכנסה' : list.length + ' תמונות נכנסו'} לעמוד ${pageIndex(day) + 1}${went.length > 1 ? ' ואחריו' : ''}`);
      }
    }
    else if (action === 'reviewpick') {
      const ref = args.join(':'), p = photos.find(x => x.id === ref);
      if (p && chapterById(p.day)) {
        const it = dayItems(p.day).find(i => i.kind === 'photo' && i.ref === ref);
        if (it) takeOffPage(p.day, it.id); else trayToEnd(p.day, [p]);
        save(); refresh();
        repaintDialog('[data-review]', reviewMarkup());
        announce(it ? 'התמונה עברה למגש' : 'התמונה נכנסה לעמודים');
      }
    }
    else if (action === 'reviewall') {
      const ids = new Set(reviewing);
      state.chapters.forEach(c => { const on = onPageRefs(c.id), list = photos.filter(p => ids.has(p.id) && p.day === c.id && !on.has(p.id)); if (list.length) trayToEnd(c.id, list); });
      save(); refresh();
      repaintDialog('[data-review]', reviewMarkup());
      announce('כל התמונות נכנסו לעמודים');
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
    else if (action === 'itemremove') {
      const it = boardSel && findItem(day, boardSel);
      if (it?.kind === 'photo') { takeOffPage(day, it.id); save(); refresh(); announce('התמונה עברה למגש'); }
      else if (it) { removeItem(day, it.id); announce('הפריט הוסר מהעמוד'); }
    }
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
  /* ───────────── The book itself: cover, contents, the shelf, design, printing, back cover ───────────── */
  const Food = window.DaytrippingFood || null;
  const VOLUMES = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'];
  const VOLUMES_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי', 'שמיני', 'תשיעי', 'עשירי'];
  const volumeIndex = () => Math.max(0, shelf.books.indexOf(bookEntry));
  const bookCredit = () => [state.book.who, state.book.when].filter(Boolean).join(' · ');
  /* The covers are pictures drawn by the print engine (see the covers section): the page holds the picture, the words
     for screen readers, and the page's own buttons below the design. */
  const brushIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5l5 5L10 19l-5.5.5.5-5.5z"/><path d="M12.5 6.5l5 5"/></svg>';
  const coverEdit = side => `<button type="button" class="dt-cover-edit" data-action="coverdesign:${side}"${side === 'back' ? ' aria-label="עיצוב הכריכה האחורית"' : ''}>${brushIcon}<span>עיצוב הכריכה</span></button>`;
  function coverPage(n) {
    const b = state.book;
    return `<article class="dt-page dt-cover-sheet" data-page="${n}" data-side="front" ${coverAttrs('front')} aria-label="כריכת הספר">${coverShot('front')}
      <div class="dt-sr-only"><h1><bdi>${esc(b.title)}</bdi></h1>${b.eyebrow ? `<p>${esc(b.eyebrow)}</p>` : ''}${b.sub ? `<p>${lines(b.sub)}</p>` : ''}${bookCredit() ? `<p>${esc(bookCredit())}</p>` : ''}</div>
      <div class="dt-cover-tools"><p class="dt-swipe-hint">${swipeIcon}<span>החליקו כדי לדפדף</span></p>${coverEdit('front')}</div>${folio(n, 'VOLUME ' + (VOLUMES[volumeIndex()] || volumeIndex() + 1))}</article>`;
  }
  function backPage(n) {
    const t = state.book.back.text, vol = VOLUMES_HE[volumeIndex()];
    return `<article class="dt-page dt-cover-sheet" data-page="${n}" data-side="back" ${coverAttrs('back')} aria-label="הכריכה האחורית">${coverShot('back')}
      <div class="dt-sr-only"><h2>לא סוף הדרך.</h2><p>${t ? lines(t) : (vol ? 'כרך ' + vol + '.' : 'עוד כרך.') + ' עוד הרבה דפים למלא.'}</p></div>
      <div class="dt-cover-tools"><button type="button" class="dt-cover-edit" data-action="goto:0"><span>בחזרה להתחלה</span></button>${coverEdit('back')}</div>${folio(n, 'UNTIL NEXT TIME')}</article>`;
  }
  function contentsPage(n) {
    const b = state.book, chapters = state.chapters.length;
    const toc = [['המסע: פרקים ומקומות', P.journey], ['רגעים במילים', P.write], ['מה אכלנו', P.food], ['התמונות', P.addPhotos], ['האלבום', P.album], ['עיצוב והדפסה', P.design], ['רשימות לדרך', P.pack]];
    return wrap(n, eyebrow(esc(b.eyebrow || 'OUR TRAVEL JOURNAL')) +
      `<h2><bdi>${esc(b.title)}</bdi></h2><p class="dt-lede">${b.sub ? lines(b.sub) : 'יומן מסע שהופך לאלבום מודפס.'}</p>
       <div class="dt-page-content"><div class="dt-trip-summary"><div><strong>${chapters}</strong><span>${chapters === 1 ? 'פרק' : 'פרקים'}</span></div><div><strong>${photos.length}</strong><span>תמונות</span></div><div><strong>${state.places.length}</strong><span>מקומות</span></div></div>
         <div class="dt-contents-list">${toc.map(([t, p]) => `<button type="button" data-action="goto:${p}"><span>${t}</span><span>${String(p + 1).padStart(2, '0')}</span></button>`).join('')}</div>
         <div class="dt-settings"><h3>הספר הזה</h3>
           <div class="dt-controls">${button('פרטי הספר', 'bookinfo', 'secondary')}${button('המדף: כל הספרים', 'shelf', 'secondary')}</div>
           <label class="dt-preference"><input type="checkbox" data-quiet ${state.quiet ? 'checked' : ''}>דפדוף שקט, בלי תנועת דפים</label>
           ${reduced.matches ? '<p class="dt-small">המכשיר מבקש להפחית תנועה, ולכן הדפים מתחלפים בלי אנימציה.</p>' : ''}
           <p class="dt-small" data-save-state>${saveText()}</p>
           <div class="dt-controls">${button('בדיקת מערכת', 'syscheck', 'secondary')}</div>
           <p class="dt-small">משהו לא עובד? הבדיקה מראה מה תקין בטלפון הזה (מפה, מיקום, מצלמה, אחסון) ומכינה דוח קצר לשליחה.</p>
           ${Food ? `<h3>מפתחות (לא חובה)</h3>
           <div class="dt-controls">${button(Food.key.has() ? 'מפתח Claude ✓' : 'מפתח Claude', 'aikey:claude', 'secondary')}${button(Food.artKey.has() ? 'מפתח OpenAI ✓' : 'מפתח OpenAI', 'aikey:openai', 'secondary')}</div>
           <p class="dt-small">מתכונים מוויקיספר עובדים בלי מפתח. עם מפתח Claude משלכם: מתכון בעברית לכל מנה. עם מפתח OpenAI משלכם: איור של המנה בסגנון האיורים של הספר. המפתחות נשמרים רק בטלפון הזה.</p>` : ''}
           <p class="dt-small">האיורים מקוריים לעיצוב הספר.</p></div></div>`, '', 'CONTENTS');
  }

  /* ── the album's automation: how pages make themselves ── */
  function automationPage(n) {
    const a = state.auto;
    return wrap(n, eyebrow('THE ALBUM LAYS ITSELF OUT') +
      `<h2>האלבום<br>מסתדר לבד.</h2><p class="dt-lede">מוסיפים תמונות ורגעים, והעמודים נבנים מעצמם. כאן בוחרים איך; בכל עמוד אפשר גם לשנות ביד.</p>
       <div class="dt-page-content">
         <fieldset class="dt-field"><legend>לאיזה פרק נכנסת תמונה?</legend><div class="dt-seg dt-seg-words">${[['date', 'לפי יום הצילום'], ['manual', 'לפרק שבוחרים']].map(([k, t]) => `<label><input type="radio" name="achap" value="${k}" data-auto-chapters ${a.chapters === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>
         <p class="dt-small">${a.chapters === 'date' ? 'כל תמונה נכנסת לפרק של היום שבו צולמה, ויום בטיול שאין לו עדיין פרק פותח פרק חדש. תמונה בלי תאריך צילום נכנסת לפרק שבוחרים.' + (sortsByDate() ? '' : ' לפרקים בספר הזה אין תאריכים, אז בינתיים התמונות נכנסות לפרק שבוחרים; פרק שמקבל תאריך יקבל לבד את התמונות של אותו יום.') : 'התמונות נכנסות לפרק שבוחרים כשמוסיפים אותן.'}</p>
         <fieldset class="dt-field"><legend>אילו תמונות נכנסות לעמודים?</legend><div class="dt-seg dt-seg-words">${[['all', 'כולן'], ['best', 'הטובות ביותר']].map(([k, t]) => `<label><input type="radio" name="aselect" value="${k}" data-auto-select ${a.select === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>
         ${a.select === 'best' ? `<fieldset class="dt-field"><legend>עד כמה תמונות בכל פרק?</legend><div class="dt-seg">${SELECT_LIMITS.map(k => `<label><input type="radio" name="alimit" value="${k}" data-auto-limit ${a.limit === k ? 'checked' : ''}><span>${k}</span></label>`).join('')}</div></fieldset>` : ''}
         <p class="dt-small">${a.select === 'best' ? 'כשמוסיפים הרבה תמונות יחד, מכל רצף של תמונות כמעט זהות נכנסת אחת, ומהשאר החדות והמוארות, מכל שעות היום. השאר מחכות במגש של הפרק, ואחרי ההוספה אפשר לעבור על הבחירה. עד שלוש תמונות יחד נכנסות תמיד.' : 'כל תמונה שמוסיפים נכנסת לעמודים.'} תמונה שמורידים מעמוד מחכה במגש, מתחת לעמוד באלבום.</p>
         <fieldset class="dt-field"><legend>כמה תמונות בעמוד?</legend><div class="dt-seg">${[1, 2, 3, 4, 5, 6].map(k => `<label><input type="radio" name="aper" value="${k}" data-auto-per ${a.per === k ? 'checked' : ''}><span>${k}</span></label>`).join('')}</div></fieldset>
         <fieldset class="dt-field"><legend>איך העמודים ייראו?</legend><div class="dt-seg dt-seg-words">${PAGE_PLANS.map(k => `<label><input type="radio" name="aplan" value="${k}" data-auto-plan ${a.plan === k ? 'checked' : ''}><span>${STYLE_NAMES[k]}</span></label>`).join('')}</div></fieldset>
         <p class="dt-small">״מתחלף״ מחליף עיצוב מעמוד לעמוד: תמונה מובילה, קולאז׳ ופסיפס. ההגדרה חלה על תמונות חדשות בכל הפרקים.</p>
         <label class="dt-preference"><input type="checkbox" data-auto="captions" ${a.captions !== 'none' ? 'checked' : ''}>שם הפרק בשוליים של כל תמונה</label>
         <label class="dt-preference"><input type="checkbox" data-auto="moments" ${a.moments ? 'checked' : ''}>רגע שכותבים נכנס לבד לעמוד של הפרק שלו</label>
         <label class="dt-preference"><input type="checkbox" data-auto="openers" ${a.openers ? 'checked' : ''}>כל פרק נפתח במפה של המקומות שלו</label>
         <div class="dt-controls">${button('לסדר את כל האלבום מחדש', 'autoall', 'secondary')}${button('לאלבום', 'goto:' + P.album, 'accent')}</div>
         <p class="dt-small">״לסדר מחדש״ מחלק את התמונות של כל פרק לעמודים לפי ההגדרות כאן. סידור שעשיתם ביד מתחלף; מדבקות, טקסטים ורגעים נשארים בעמודים שלהם.</p></div>`, '', 'THE AUTOMATIC ALBUM');
  }

  /* ── designing and printing the book ── */
  const PARTS = [['places', 'מפת המקומות', 'כל המקומות ששמרנו, על מפה אחת'], ['moments', 'הרגעים', 'הציטוטים, הסיפורים והרגעים, לפי פרקים'], ['food', 'מה אכלנו', 'עמוד לכל מנה, עם התמונה והמתכון']];
  function designPage(n) {
    const parts = state.print.parts;
    return wrap(n, eyebrow('DESIGNING THE PRINTED BOOK') +
      `<h2>הספר<br>המודפס.</h2><p class="dt-lede">הכריכה, השמות והחלקים שנכנסים לספר. מה שבוחרים כאן נכנס לקובץ ההדפסה.</p>
       <div class="dt-page-content">
         <div class="dt-cover-pair" role="group" aria-label="הכריכות של הספר המודפס">
           <button type="button" class="dt-cover-thumb" data-action="coverdesign:front" aria-label="הכריכה: ${esc(coverName('front'))}. לשינוי העיצוב"><canvas data-cover-thumb="front" aria-hidden="true"></canvas><span>הכריכה</span></button>
           <button type="button" class="dt-cover-thumb" data-action="coverdesign:back" aria-label="הכריכה האחורית: ${esc(coverName('back'))}. לשינוי העיצוב"><canvas data-cover-thumb="back" aria-hidden="true"></canvas><span>מאחור</span></button></div>
         <div class="dt-controls">${button('עיצוב הכריכות', 'coverdesign:front', 'secondary')}${button('פרטי הספר', 'bookinfo', 'secondary')}</div>
         <h3>המפות</h3>
         <p class="dt-small">סגנון ${esc(styleName())}, המקומות מסומנים ב${esc(markerName())}${state.book.mapLine ? ' וקו מקווקו ביניהם' : ''}.${state.auto.openers ? ' כל פרק נפתח במפה של המקומות שלו.' : ''}</p>
         <div class="dt-controls">${button('עיצוב המפה', 'mapdesign', 'secondary')}</div>
         <h3>מה נכנס לספר?</h3>
         <p class="dt-small">תמיד: הכריכה, תוכן העניינים, ועמודי האלבום של כל פרק${state.auto.openers ? ' (כל אחד אחרי המפה שפותחת אותו)' : ''}.</p>
         ${PARTS.map(([k, t, hint]) => `<label class="dt-preference"><input type="checkbox" data-part="${k}" ${parts[k] ? 'checked' : ''}><span><b>${t}</b> <span class="dt-small">${hint}</span></span></label>`).join('')}
         <div class="dt-controls">${button('להדפסה', 'goto:' + P.print, 'accent')}</div></div>`, '', 'DESIGN');
  }
  function bookletCounts() {
    const parts = state.print.parts, pages = state.chapters.reduce((sum, c) => sum + dayBoard(c.id).pages.filter(pg => pg.items.length).length, 0);
    return [[state.chapters.length, 'פרקים'], [pages, 'עמודי אלבום'], [photos.length, 'תמונות'],
      ...(parts.moments ? [[state.notes.length, 'רגעים']] : []), ...(parts.food ? [[state.dishes.length, 'מנות']] : []), ...(parts.places ? [[state.places.filter(Geo.placed).length, 'מקומות במפה']] : [])];
  }
  /* How the book goes on paper: its size, the way it prints and the tone of its pages, said in plain words. */
  const PRINT_SIZES = [['a5', 'A5', '14.8×21'], ['a4', 'A4', '21×29.7']];
  const PRINT_WAYS = [['booklet', 'חוברת בבית'], ['pages', 'עמוד אחרי עמוד']];
  const PAPERS = [['warm', 'נייר חמים'], ['white', 'לבן, חוסך דיו']];
  const sheetName = () => state.print.format === 'a4' ? 'A3' : 'A4';
  function printHow() {
    const p = state.print, size = p.format === 'a4' ? 'A4' : 'A5';
    if (p.mode === 'booklet') return `חוברת ${size} מדפי ${sheetName()}: מדפיסים משני הצדדים (היפוך בצד הקצר), מקפלים את כל הדפים יחד באמצע ומהדקים בקפל.${p.format === 'a4' ? ' דפי A3 מדפיסים בדרך כלל בבית דפוס.' : ''}`;
    return p.bleed ? `כל עמוד בדף ${size} משלו, ומסביב 3 מ״מ שוליים לחיתוך וסימני חיתוך, כמו שבית דפוס מבקש.` : `כל עמוד בדף ${size} משלו: לבית דפוס, לשירות אלבומים או לקריאה במסך.`;
  }
  const segment = (name, attr, list, value) => `<div class="dt-seg dt-seg-words">${list.map(([k, t]) => `<label><input type="radio" name="${name}" value="${k}" ${attr} ${value === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>`;
  function printPage(n) {
    const p = state.print;
    return wrap(n, eyebrow('READY TO PRINT') +
      `<h2>להדפיס<br>את הספר.</h2><p class="dt-lede">קובץ PDF מעוצב, מוכן להדפסה בבית, בבית דפוס או בשירות אלבומים.</p>
       <div class="dt-page-content"><ul class="dt-print-summary">${bookletCounts().map(([k, t]) => `<li><b>${k}</b><span>${t}</span></li>`).join('')}</ul>
         <fieldset class="dt-field"><legend>הגודל של הספר</legend>${segment('psize', 'data-print-format', PRINT_SIZES.map(([k, a, cm]) => [k, `${a} <small dir="ltr">${cm} ס״מ</small>`]), p.format)}</fieldset>
         <fieldset class="dt-field"><legend>איך מדפיסים?</legend>${segment('pway', 'data-print-mode', PRINT_WAYS, p.mode)}</fieldset>
         ${p.mode === 'pages' ? `<label class="dt-preference"><input type="checkbox" data-print-bleed ${p.bleed ? 'checked' : ''}><span>שוליים לחיתוך וסימני חיתוך <span class="dt-small">לבית דפוס</span></span></label>` : ''}
         <p class="dt-small" data-print-how>${printHow()}</p>
         <fieldset class="dt-field"><legend>הרקע של העמודים</legend>${segment('ppaper', 'data-print-paper', PAPERS, p.paper)}</fieldset>
         <div class="dt-controls">${button('איך הספר ייראה', 'preview', 'secondary')}${button('הכנת קובץ להדפסה', 'export', 'accent')}</div>
         <p class="dt-small">הקובץ נוצר במכשיר ולא נשלח לשום מקום.${nativeApp() ? ' הוא נשמר בתיקיית ההורדות של הטלפון.' : ''}</p>
         <div class="dt-controls">${button('לשנות מה נכנס לספר', 'goto:' + P.design, 'secondary')}</div>
         <p class="dt-hand-note">מה שצילמנו בדרך<br>יחזור אלינו על נייר.</p></div>`, '', 'PRINT');
  }

  function pageHTML(n) {
    switch (n) {
      case P.cover: return coverPage(n);
      case P.contents: return contentsPage(n);
      case P.journey: return journeyPage(n);
      case P.places: return placesPage(n);
      case P.write: return notesPage(n);
      case P.moments: return notesListPage(n);
      case P.food: return foodPage(n);
      case P.dish: return dishPage(n);
      case P.addPhotos: return uploadPage(n);
      case P.photos: return galleryPage(n);
      case P.album: return albumPage(n, validChapter(state.albumDay));
      case P.stickers: return stickersPage(n);
      case P.auto: return automationPage(n);
      case P.design: return designPage(n);
      case P.pack: return listPage(n, packGroup);
      case P.shop: return listPage(n, shoppingGroup);
      case P.print: return printPage(n);
      default: return backPage(n);
    }
  }

  /* ───────────── Dialogs of the book: its details, the shelf, a new book ───────────── */
  function bookInfoDialog() {
    const b = state.book;
    openDialog(`<h2>פרטי הספר</h2><p class="dt-small">מה שכתוב על הכריכה, בתוכן העניינים ובקובץ ההדפסה.</p>
      <form data-form="bookinfo">
        <label class="dt-field"><span>שם הספר</span><input type="text" name="title" value="${esc(b.title)}" required maxlength="80"></label>
        <label class="dt-field"><span>שורה קטנה מעל השם (באנגלית יפה במיוחד)</span><input type="text" name="eyebrow" value="${esc(b.eyebrow)}" maxlength="80" placeholder="A WEEKEND IN THE NORTH"></label>
        <label class="dt-field"><span>משפט על הכריכה</span><textarea name="sub" rows="2" maxlength="200" placeholder="גשם בדרך.&#10;חום בבקתה.">${esc(b.sub)}</textarea></label>
        <label class="dt-field"><span>מי בטיול?</span><input type="text" name="who" value="${esc(b.who)}" maxlength="120"></label>
        <label class="dt-field"><span>מתי?</span><input type="text" name="when" value="${esc(b.when)}" maxlength="80" placeholder="דצמבר 2026"></label>
        <label class="dt-field"><span>מילים לכריכה האחורית</span><textarea name="back" rows="2" maxlength="300" placeholder="כרך ראשון.&#10;עוד הרבה דפים למלא.">${esc(b.back.text)}</textarea></label>
        <div class="dt-controls">${button('ביטול', 'close', 'secondary')}<button class="dt-button accent" type="submit">שמירה</button></div></form>`);
  }
  const shortDate = t => { try { return new Date(t).toLocaleDateString('he-IL', {day:'numeric', month:'short', year:'numeric'}); } catch { return ''; } };
  function shelfDialog() {
    openDialog(`<h2>המדף שלנו</h2><p class="dt-small">ספר לכל טיול. כל ספר שומר את הפרקים, המקומות, הרגעים והתמונות שלו.</p>
      <ul class="dt-shelf">${shelf.books.map((b, i) => `<li class="dt-shelf-book${b.id === BOOK_ID ? ' current' : ''}"><span class="dt-shelf-spine" data-tone="${i % 4}" aria-hidden="true"></span>
        <span class="dt-shelf-text"><strong><bdi>${esc(b.title || 'ספר בלי שם')}</bdi></strong><span class="dt-small">${esc([b.when, b.id === BOOK_ID ? 'הספר הפתוח' : b.updated ? 'עודכן ' + shortDate(b.updated) : ''].filter(Boolean).join(' · '))}</span></span>
        ${b.id === BOOK_ID ? '' : `<span class="dt-shelf-tools">${button('פתיחה', 'bookopen:' + b.id, 'secondary')}<button type="button" class="dt-link" data-action="bookdelete:${b.id}">מחיקה</button></span>`}</li>`).join('')}</ul>
      <div class="dt-controls">${button('ספר חדש לטיול חדש', 'booknew', 'accent')}${button('סגירה', 'close', 'secondary')}</div>`);
  }
  function newBookDialog() {
    openDialog(`<h2>ספר חדש</h2><p class="dt-small">כמה פרטים, וזה מתחיל. הכול אפשר לשנות אחר כך.</p>
      <form data-form="newbook">
        <label class="dt-field"><span>איך קוראים לטיול?</span><input type="text" name="title" required maxlength="80" placeholder="למשל: שבוע בגליל"></label>
        <label class="dt-field"><span>מי בטיול?</span><input type="text" name="who" maxlength="120" placeholder="למשל: אבא, אמא ונועה"></label>
        <div class="dt-field-pair"><label class="dt-field"><span>מתאריך</span><input type="date" name="from"></label><label class="dt-field"><span>עד תאריך</span><input type="date" name="to"></label></div>
        <p class="dt-small">עם תאריכים, הספר נפתח עם פרק לכל יום. גם בלי תאריכים, כל תמונה תיכנס לבד לפרק של היום שבו צולמה, ופרק חדש ייפתח לכל יום. אפשר גם לתת לפרקים שמות משלכם ולהוסיף פרקים בדרך.</p>
        <div class="dt-controls">${button('ביטול', 'close', 'secondary')}<button class="dt-button accent" type="submit">יוצרים את הספר</button></div></form>`);
  }
  const ORDINALS = ['הראשון', 'השני', 'השלישי', 'הרביעי', 'החמישי', 'השישי', 'השביעי', 'השמיני', 'התשיעי', 'העשירי'];
  const dayTitle = i => i < ORDINALS.length ? 'היום ' + ORDINALS[i] : 'יום ' + (i + 1);
  const isoDay = d => d.toISOString().slice(0, 10);
  /* One chapter for each day of the trip (up to two months). */
  function chaptersForDates(from, to) {
    const a = new Date(from + 'T12:00:00Z'), b = new Date((to || from) + 'T12:00:00Z');
    if (isNaN(a) || isNaN(b) || b < a) return null;
    const out = [];
    for (let d = new Date(a), i = 0; d <= b && i < 62; d.setUTCDate(d.getUTCDate() + 1), i++) out.push({id:uid(), title:dayTitle(i), sub:'', date:isoDay(d)});
    return out;
  }
  function createBook(values) {
    const title = str(values.get('title'), 80).trim();
    if (!title) return;
    const from = String(values.get('from') || ''), to = String(values.get('to') || ''), who = str(values.get('who'), 120).trim();
    const chapters = /^\d{4}-\d{2}-\d{2}$/.test(from) ? chaptersForDates(from, /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : from) : null;
    let when = '';
    try { if (chapters) when = new Date(from + 'T12:00:00').toLocaleDateString('he-IL', {month:'long', year:'numeric'}); } catch { /* no date line */ }
    const id = 'b-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), key = 'daytripping-book-' + id;
    const s = blankBook({title, who, when, chapters});
    s.albumDay = s.draft.day = s.chapters[0].id;
    // a new trip: photos find the day they were taken (with dates, or once they date the first chapter), and the
    // album takes the best of a big batch; both can be turned off on the automation page
    s.auto.chapters = 'date';
    s.auto.select = 'best';
    captureDraft(); rememberPosition();
    try {
      writeJSON(key, s);
      shelf.books.push({id, key, title, who, when, created:Date.now(), updated:Date.now()});
      shelf.current = id;
      writeJSON(SHELF_KEY, shelf);
    } catch {
      try { localStorage.removeItem(key); } catch { /* nothing was written */ }
      shelf.books = shelf.books.filter(x => x.id !== id); shelf.current = BOOK_ID;
      announce('אין מקום לשמור ספר חדש במכשיר הזה'); return;
    }
    location.reload();
  }
  function openBook(id) {
    if (!shelf.books.some(b => b.id === id) || id === BOOK_ID) return;
    captureDraft(); rememberPosition();
    shelf.current = id;
    try { writeJSON(SHELF_KEY, shelf); } catch { shelf.current = BOOK_ID; announce('לא הצלחנו לפתוח את הספר'); return; }
    location.reload();
  }
  /* Deletes another book: its saved state and every picture it kept on the device. */
  async function deleteBook(id) {
    const entry = shelf.books.find(b => b.id === id);
    if (!entry || id === BOOK_ID) return;
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('photos', 'readwrite'), req = tx.objectStore('photos').openCursor();
        req.onsuccess = () => { const c = req.result; if (!c) return; if ((c.value.book || FIRST_BOOK) === id) c.delete(); c.continue(); };
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
      });
    } catch { /* no pictures kept here */ }
    try { localStorage.removeItem(entry.key); localStorage.removeItem(entry.key + '-2x'); } catch { /* already gone */ }
    shelf.books = shelf.books.filter(b => b.id !== id);
    save();
    shelfDialog();
    announce(`״${entry.title || 'הספר'}״ נמחק מהמדף`);
  }

  /* ───────────── Chapters: add, rename, reorder, remove (what was in a removed chapter moves, never disappears) ───────────── */
  function chapterDialog(id) {
    const c = id ? chapterById(id) : null;
    openDialog(`<h2>${c ? 'עריכת הפרק' : 'פרק חדש'}</h2>
      <form data-form="chapter" data-chapter="${c ? esc(c.id) : ''}">
        <label class="dt-field"><span>שם הפרק</span><input type="text" name="title" value="${esc(c?.title || '')}" required maxlength="60" placeholder="למשל: היום השני, או: בדרך לים"></label>
        <label class="dt-field"><span>שורה קטנה (כותרת העמוד באלבום)</span><input type="text" name="sub" value="${esc(c?.sub || '')}" maxlength="120" placeholder="למשל: חום בבקתה."></label>
        <label class="dt-field"><span>תאריך (לא חובה)</span><input type="date" name="date" value="${esc(c?.date || '')}"></label>
        <div class="dt-controls">${button('ביטול', 'close', 'secondary')}<button class="dt-button accent" type="submit">${c ? 'שמירה' : 'הוספת הפרק'}</button></div>
        ${c && state.chapters.length > 1 ? `<div class="dt-controls">${button('מחיקת הפרק', 'chapterdelete:' + esc(c.id), 'secondary')}</div>` : ''}</form>`);
  }
  function saveChapter(f, values) {
    const title = str(values.get('title'), 60).trim();
    if (!title) return;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(values.get('date'))) ? String(values.get('date')) : '';
    const sub = str(values.get('sub'), 120).trim(), id = f.dataset.chapter;
    const c = id && chapterById(id);
    if (c) Object.assign(c, {title, sub, date});
    else {
      const fresh = {id:uid(), title, sub, date};
      // a dated chapter takes its place in the calendar; any other goes last
      const at = date ? state.chapters.findIndex(x => x.date && x.date > date) : -1;
      if (at < 0) state.chapters.push(fresh); else state.chapters.splice(at, 0, fresh);
      state.albumDay = fresh.id;
    }
    save(); closeDialog(); refresh();
    announce(c ? 'הפרק עודכן' : `נוסף הפרק ״${title}״`);
  }
  function moveChapter(id, delta) {
    const i = state.chapters.findIndex(c => c.id === id), j = i + delta;
    if (i < 0 || j < 0 || j >= state.chapters.length) return;
    [state.chapters[i], state.chapters[j]] = [state.chapters[j], state.chapters[i]];
    save(); refresh();
    currentSpread.querySelector(`[data-action="chaptermove:${CSS.escape(id)}:${delta}"]:not(:disabled)`)?.focus({preventScroll:true});
  }
  function deleteChapterDialog(id) {
    const i = state.chapters.findIndex(c => c.id === id);
    if (i < 0 || state.chapters.length < 2) return;
    const to = state.chapters[i ? i - 1 : 1], c = chapterCounts(id);
    openDialog(`<h2>למחוק את הפרק ״${esc(state.chapters[i].title)}״?</h2>
      <p>${countText(c) === 'עוד ריק' ? 'הפרק ריק, ואין מה להעביר.' : `מה שבפרק (${esc(countText(c))}) יעבור לפרק ״${esc(to.title)}״, כולל עמודי האלבום שלו. שום דבר לא נמחק.`}</p>
      <div class="dt-controls">${button('ביטול', 'close', 'secondary')}${button('מחיקת הפרק', 'chapterdrop:' + esc(id), 'accent')}</div>`);
  }
  function dropChapter(id) {
    const i = state.chapters.findIndex(c => c.id === id);
    if (i < 0 || state.chapters.length < 2) return;
    const to = state.chapters[i ? i - 1 : 1].id;
    state.places.forEach(p => { if (p.chapter === id) p.chapter = to; });
    state.notes.forEach(x => { if (x.day === id) x.day = to; });
    state.dishes.forEach(d => { if (d.chapter === id) d.chapter = to; });
    for (const p of photos.filter(x => x.day === id)) {
      p.day = to;
      if (p.persisted !== false) photoWrite('put', photoRecord(p)).catch(() => {});
    }
    // the album pages follow, after the pages the other chapter already has; what they showed is already on them
    const from = state.board[id];
    if (from) {
      const into = dayBoard(to);
      into.pages.push(...from.pages.filter(pg => pg.items.length));
      into.seen = [...new Set([...into.seen, ...from.seen])];
      delete state.board[id];
    }
    delete state.albumAt[id];
    state.chapters.splice(i, 1);
    if (state.albumDay === id) state.albumDay = to;
    if (state.draft.day === id) state.draft.day = to;
    save(); closeDialog(); refresh();
    announce('הפרק נמחק, ומה שהיה בו עבר לפרק ״' + chapterTitle(to) + '״');
  }

  /* ───────────── The food we ate: dishes, their pictures and recipes ───────────── */
  function newDish(name) {
    const d = {id:uid(), name:name.slice(0, 120), chapter:validChapter(state.albumDay), where:'', note:'', img:null, recipe:null};
    state.dishes.push(d);
    state.dishAt = d.id;
    save();
    return d;
  }
  function dishDialog(id) {
    const d = dishById(id);
    if (!d) return;
    openDialog(`<h2>עריכת המנה</h2>
      <form data-form="dishinfo" data-dish="${d.id}">
        <label class="dt-field"><span>מה אכלנו?</span><input type="text" name="name" value="${esc(d.name)}" required maxlength="120"></label>
        <label class="dt-field"><span>באיזה פרק?</span>${selectChapter(d.chapter, 'name="chapter"')}</label>
        <label class="dt-field"><span>איפה?</span><input type="text" name="where" value="${esc(d.where)}" maxlength="150" placeholder="למשל: בשוק, או בבקתה"></label>
        <label class="dt-field"><span>מה זכור לנו?</span><textarea name="note" rows="3" maxlength="1000" placeholder="מי הכי אהב, מה היה מיוחד…">${esc(d.note)}</textarea></label>
        <div class="dt-controls">${button('ביטול', 'close', 'secondary')}<button class="dt-button accent" type="submit">שמירה</button></div>
        <div class="dt-controls">${button('מחיקת המנה', 'dishdelete:' + d.id, 'secondary')}</div></form>`);
  }
  /* A dish's picture: a new photo (gallery or camera), one of the book's photos, or none. */
  function dishPhotoDialog(id) {
    const d = dishById(id);
    if (!d) return;
    const app = nativePhotos();
    const ways = app
      ? `<div class="dt-photo-ways"><button type="button" class="dt-upload" data-action="dishpick:${d.id}"><span class="dt-upload-symbol">+</span><strong>מהגלריה</strong><span class="dt-small">תמונה אחת של המנה</span></button>
          ${String(app.cameraAvailable ? app.cameraAvailable() : 'true') !== 'false' ? `<button type="button" class="dt-upload dt-camera-app" data-action="dishshot:${d.id}"><span class="dt-upload-symbol" aria-hidden="true">◉</span><strong>צילום עכשיו</strong><span class="dt-small">המנה עוד על השולחן?</span></button>` : ''}</div>`
      : `<div class="dt-photo-ways"><label class="dt-upload"><span class="dt-upload-symbol">+</span><strong>מהגלריה</strong><span class="dt-small">תמונה אחת של המנה</span><input type="file" accept="image/*" data-dish-input="${d.id}"></label>
          <label class="dt-upload dt-camera"><span class="dt-upload-symbol" aria-hidden="true">◉</span><strong>צילום עכשיו</strong><span class="dt-small">המנה עוד על השולחן?</span><input type="file" accept="image/*" capture="environment" data-dish-input="${d.id}"></label></div>`;
    const mine = photos.filter(p => p.day === d.chapter), others = photos.filter(p => p.day !== d.chapter);
    const pick = p => `<button type="button" class="dt-org-photo" data-action="dishbook:${d.id}:${esc(p.id)}" aria-pressed="${d.img?.kind === 'book' && d.img.ref === p.id}" aria-label="תמונה מ${esc(chapterTitle(p.day))}"><img src="${p.url}" alt="" draggable="false"></button>`;
    const orig = d.img?.kind === 'gen' && d.img.from && media.get(d.img.from);
    openDialog(`<div data-photo-dialog><h2>תמונה של ${esc(d.name)}</h2>
      ${ways}<p class="dt-small dt-photo-status" role="status" data-photo-status></p>
      ${orig ? `<h3>התמונה שממנה נעשה האיור</h3><div class="dt-org-grid dt-dish-book"><button type="button" class="dt-org-photo" data-action="dishorig:${d.id}" aria-label="חזרה לתמונה המקורית"><img src="${orig.url}" alt="" draggable="false"></button></div>` : ''}
      ${photos.length ? `<h3>או מהתמונות שבספר</h3><div class="dt-picker-scroll"><div class="dt-org-grid dt-dish-book">${[...mine, ...others].slice(0, 60).map(pick).join('')}</div></div>` : ''}
      <div class="dt-controls">${d.img ? button('בלי תמונה', 'dishnoimg:' + d.id, 'secondary') : ''}${button('סגירה', 'close', 'secondary')}</div></div>`);
  }
  /* Keeps a dish's own picture (not an album photo) on the device, and lets go of the one it replaces. */
  async function setDishPicture(d, img, blob, size) {
    const old = d.img;
    if (blob) {
      const id = 'm-' + uid();
      const rec = {id, book:BOOK_ID, kind:'dish', day:'', file:blob, name:'dish.jpg', w:size.w, h:size.h, added:Date.now()};
      try { await photoWrite('put', rec); } catch { /* kept for this visit only */ }
      media.set(id, {url:URL.createObjectURL(blob), w:size.w, h:size.h});
      img = {...img, ref:id};
    }
    d.img = img;
    // a picture of the dish's own goes once nothing uses it (a painting keeps the photo it was made from)
    const used = ref => ref === img?.ref || ref === img?.from || state.dishes.some(x => x !== d && (x.img?.ref === ref || x.img?.from === ref));
    const drop = ref => {
      photoWrite('delete', ref).catch(() => {});
      const m = media.get(ref);
      if (m) { URL.revokeObjectURL(m.url); media.delete(ref); }
    };
    if (old && (old.kind === 'photo' || old.kind === 'gen') && !used(old.ref)) drop(old.ref);
    if (old && old.from && !used(old.from)) drop(old.from);
    save();
  }
  async function importDishPhoto(file, id) {
    const d = dishById(id);
    if (!d || !file) return;
    photoStatus('מכינים את התמונה…');
    try {
      const {blob, w, h} = await normalizePhoto(file);
      await setDishPicture(d, {kind:'photo'}, blob, {w, h});
      closeDialog(); refresh(); announce('התמונה של המנה נשמרה');
    } catch { photoStatus(isHeic(file) ? 'תמונת HEIC לא נפתחת בדפדפן הזה (באפליקציה היא כן נפתחת)' : 'הקובץ לא נפתח כתמונה'); }
  }
  function recipeDialog(id) {
    const d = dishById(id);
    if (!d) return;
    const r = d.recipe || {ingredients:[], steps:[], note:'', source:'', url:''};
    openDialog(`<h2>המתכון של ${esc(d.name)}</h2>
      <form data-form="recipe" data-dish="${d.id}">
        <label class="dt-field"><span>מצרכים, אחד בכל שורה</span><textarea name="ingredients" rows="6" maxlength="6000" placeholder="2 ביצים&#10;כוס קמח">${esc(r.ingredients.join('\n'))}</textarea></label>
        <label class="dt-field"><span>אופן ההכנה, שלב בכל שורה</span><textarea name="steps" rows="6" maxlength="12000" placeholder="מערבבים…&#10;אופים…">${esc(r.steps.join('\n'))}</textarea></label>
        <label class="dt-field"><span>טיפ קטן</span><input type="text" name="note" value="${esc(r.note)}" maxlength="600"></label>
        <label class="dt-field"><span>מאיפה המתכון?</span><input type="text" name="source" value="${esc(r.source)}" maxlength="120" placeholder="למשל: מהשף בשוק, או: של סבתא"></label>
        <div class="dt-controls">${button('ביטול', 'close', 'secondary')}<button class="dt-button accent" type="submit">שמירה</button></div>
        ${d.recipe ? `<div class="dt-controls">${button('מחיקת המתכון', 'recipedelete:' + d.id, 'secondary')}</div>` : ''}</form>`);
  }
  const splitLines = (v, max, each) => String(v || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, max).map(x => x.slice(0, each));

  /* ───────────── The covers ─────────────
     The print engine draws both covers. The app shows the same drawings, made at the shape of its own page, so the
     cover on the screen is the cover that gets printed. A design is chosen for each side; the front carries a picture
     (an illustration, one of the book's photos, a picture of the family's own, or, automatically, the photo the album
     shows largest), and the cloth-bound designs a cloth and a sticker. */
  const Booklet = window.DaytrippingBooklet && window.DaytrippingBooklet.cover ? window.DaytrippingBooklet : null;
  const coverShots = {front:null, back:null};          // the drawing on the app's cover pages: {key, url}
  const coverPainting = {front:null, back:null};
  let coverSide = 'front', backTextTimer = 0, coverResizeTimer = 0;

  const ownCovers = () => [...media].filter(([, m]) => m.kind === 'cover').sort((a, b) => (a[1].added || 0) - (b[1].added || 0));
  /* The photo the album shows largest; a tall one suits a tall cover a little better. The first photo when none is placed yet. */
  function heroPhoto() {
    const byId = new Map(photos.map(p => [p.id, p]));
    let best = null, size = 0;
    for (const bd of Object.values(state.board)) for (const pg of bd.pages) for (const it of pg.items) {
      const p = it.kind === 'photo' && byId.get(it.ref);
      if (!p) continue;
      const s = it.w * (p.h > p.w ? 1.15 : 1);
      if (s > size) { size = s; best = p; }
    }
    return best || photos[0] || null;
  }
  function coverPicture() {
    const pic = state.book.cover.pic;
    let p = null;
    if (pic.startsWith('photo:')) p = photos.find(x => x.id === pic.slice(6));
    else if (pic.startsWith('own:')) { const m = media.get(pic.slice(4)); if (m) return {url:m.url, photo:true}; }
    else if (pic === 'auto') p = heroPhoto();
    if (p) return {url:p.url, photo:true};
    const art = COVER_ARTS.find(a => 'art:' + a.id === pic) || COVER_ARTS[0];
    return {url:art.src, fy:art.fy};
  }
  /* Up to twelve photos for the back, taken in turn from every chapter. */
  function mosaicPhotos() {
    const lists = state.chapters.map(c => photos.filter(p => p.day === c.id)), out = [];
    for (let round = 0; out.length < 12 && lists.some(l => l.length > round); round++) lists.forEach(l => { if (l[round] && out.length < 12) out.push(l[round].url); });
    return out;
  }
  const quoteFor = id => state.notes.find(x => x.id === id) || state.notes.find(x => x.type === 'ציטוט' && x.text.length <= 180) || state.notes.find(x => x.text.length <= 180) || null;
  function coverQuote() {
    const n = quoteFor(state.book.back.quote);
    return n ? {text:quoteText(n), who:[n.who, chapterTitle(n.day)].filter(Boolean).join(', ')} : null;
  }
  /* The trip in numbers, for the back: only what there is, the days first when the chapters have dates. */
  function tripStats() {
    const placed = orderedPlaces().filter(Geo.placed), dates = state.chapters.map(c => c.date).filter(Boolean).sort();
    let km = 0;
    for (let i = 1; i < placed.length; i++) km += Geo.haversine([placed[i - 1].lat, placed[i - 1].lon], [placed[i].lat, placed[i].lon]) / 1000;
    const days = dates.length ? Math.round((Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 864e5) + 1 : 0;
    const one = (n, a, b) => [n, n === 1 ? a : b];
    return [one(days, 'יום', 'ימים'), one(placed.length, 'מקום', 'מקומות'), [Math.round(km), 'ק״מ בקו אווירי'], one(photos.length, 'תמונה', 'תמונות'),
      one(state.notes.length, 'רגע', 'רגעים'), one(state.dishes.length, 'מנה', 'מנות'), one(state.chapters.length, 'פרק', 'פרקים')]
      .filter(([n]) => n > 0).slice(0, 6).map(([n, l]) => [n >= 1000 ? n.toLocaleString('he-IL') : n, l]);
  }
  const shortDay = iso => { try { return new Date(iso + 'T12:00:00').toLocaleDateString('he-IL', {day:'numeric', month:'long'}); } catch { return iso; } };
  const coverSticker = id => { const s = stickerById[id] || stickerById[DEFAULT_STICKER]; return s.src ? {src:s.src, sprite:-1} : {sprite:s.index}; };
  /* The map on a cover: every place, in the book's look, framed inside the part of the cover the name leaves open. */
  function coverMap({width, height, top = 0, bottom = 1}) {
    if (!MapKit) return null;
    const b = state.book, list = orderedPlaces();
    return Promise.all(list.filter(p => p.sticker).map(p => loadStickerArt(p.sticker))).then(() => {
      const data = {places:list.map((p, i) => ({id:p.id, n:i + 1, name:p.name, lat:p.lat, lon:p.lon, sticker:p.sticker || ''})), style:b.mapStyle, marker:b.marker, line:b.mapLine, sticker:stickerArtOf, results:[]};
      const view = MapKit.fitView(data, width, Math.max(80, height * (bottom - top)), 26);
      view.cy += (height / 2 - height * (top + bottom) / 2) / (256 * Math.pow(2, view.zoom));
      return MapKit.snapshot({data, width, height, dpr:2, waitMs:6000, view, names:true, furniture:false});
    });
  }
  /* Everything the covers need, as plain data (the print engine knows nothing about the app). */
  function coverData() {
    const b = state.book, c = b.cover, vol = volumeIndex();
    return {
      book:{eyebrow:b.eyebrow, title:b.title, sub:b.sub, credit:bookCredit(), when:b.when, volume:VOLUMES[vol] || String(vol + 1), volumeHe:VOLUMES_HE[vol] || '', back:b.back.text},
      tpl:c.tpl, cloth:c.cloth, picture:coverPicture(), sticker:coverSticker(c.sticker),
      back:{tpl:b.back.tpl, quote:coverQuote(), stats:tripStats(), chapters:state.chapters.map(ch => ({title:ch.title, date:ch.date ? shortDay(ch.date) : ''})), photos:mosaicPhotos()},
      map:coverMap, assets:{stickers:'assets/stickers.webp', grain:'assets/paper-grain.png'}
    };
  }
  const mapSig = () => [state.places.map(p => [p.lat, p.lon, p.sticker || '']), state.book.mapStyle, state.book.marker, state.book.mapLine];
  const coverSig = (d, side) => JSON.stringify(side === 'back' ? [d.book, d.back, d.cloth, d.sticker, d.picture] : [d.book, d.tpl, d.cloth, d.sticker, d.picture, d.tpl === 'map' ? mapSig() : 0]);
  const clothBase = id => (Booklet?.CLOTHS.find(k => k.id === id) || {base:'#2d3a4e'}).base;
  /* The colour under the drawing (before it is ready), and whether the page's own buttons sit on a dark or a light design. */
  function coverLook(side) {
    const c = state.book.cover, t = side === 'back' ? state.book.back.tpl : c.tpl, clothy = side === 'back' ? (t === 'quote' || (t === 'mosaic' && photos.length)) : (t === 'frame' || t === 'label');
    if (clothy) return {base:clothBase(c.cloth), dark:c.cloth !== 'linen'};
    if (side === 'back') return t === 'stats' ? {base:'#f5efe2', dark:false} : t === 'art' ? {base:'#f6efdf', dark:false} : {base:'#2d3a4e', dark:true};
    return t === 'map' ? {base:'#e7dfc9', dark:state.book.mapStyle === 'night'} : t === 'postcard' ? {base:'#f6efdf', dark:false} : {base:'#232c3b', dark:true};
  }
  /* Until the drawing is ready the page shows its colour, and the illustration itself when the design is the full picture. */
  const coverAttrs = side => {
    const l = coverLook(side), full = side === 'front' ? state.book.cover.tpl === 'art' : state.book.back.tpl === 'art';
    const art = full && state.book.cover.pic.startsWith('art:') ? coverPicture().url : '';
    return `data-tone="${l.dark ? 'dark' : 'light'}" style="--dt-cover-base:${l.base}${art ? `;--dt-cover-pic:url('${art}')` : ''}"`;
  };
  /* A cover that shows the family's photos waits for them, so it never flashes the illustration first. */
  const coverWaits = side => !photosReady && (side === 'back' || !state.book.cover.pic.startsWith('art:'));
  const coverShot = side => `<img class="dt-cover-shot" data-cover-shot="${side}" alt=""${coverShots[side] ? ` src="${coverShots[side].url}"` : ''}>`;
  const coverName = side => {
    const list = side === 'back' ? Booklet?.BACKS : Booklet?.FRONTS, id = side === 'back' ? state.book.back.tpl : state.book.cover.tpl;
    return (list || []).find(x => x.id === id)?.name || '';
  };

  /* The cover pages and the small covers on the design page, drawn once they are on screen (and again when they change). */
  function mountCovers() {
    if (!Booklet || !currentSpread) return;
    currentSpread.querySelectorAll('[data-cover-shot]').forEach(paintCover);
    const thumbs = [...currentSpread.querySelectorAll('[data-cover-thumb]')].filter(cv => !coverWaits(cv.dataset.coverThumb));
    if (thumbs.length) { const data = coverData(); thumbs.forEach(cv => paintThumb(cv, cv.dataset.coverThumb, data)); }
  }
  async function paintCover(img) {
    const side = img.dataset.coverShot, page = img.closest('.dt-page'), tools = page?.querySelector('.dt-cover-tools');
    const r = page?.getBoundingClientRect();
    if (!r || r.width < 60 || r.height < 60) return;
    if (coverWaits(side)) return;
    const width = Math.round(r.width), height = Math.round(r.height), safe = tools ? Math.max(0, Math.round(r.bottom - tools.getBoundingClientRect().top + 4)) : 0;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1), data = coverData(), key = JSON.stringify([side, width, height, safe, dpr, coverSig(data, side)]);
    if (coverShots[side]?.key === key) { if (img.getAttribute('src') !== coverShots[side].url) img.src = coverShots[side].url; return; }
    if (coverPainting[side] === key) return;
    coverPainting[side] = key;
    try {
      const canvas = await Booklet.cover(side, data, {width, height, dpr, safe});
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .9));
      canvas.width = canvas.height = 1;
      if (!blob || coverPainting[side] !== key) return;
      const old = coverShots[side], url = URL.createObjectURL(blob), probe = new Image();
      probe.src = url;
      try { await probe.decode(); } catch { /* shown as it loads */ }
      if (coverPainting[side] !== key) { URL.revokeObjectURL(url); return; }
      coverShots[side] = {key, url};
      if (old) setTimeout(() => URL.revokeObjectURL(old.url), 10000);   // a page being turned may still show it
      root.querySelectorAll(`[data-cover-shot="${side}"]`).forEach(el => { el.src = coverShots[side].url; });
    } catch { /* the page keeps its plain colour */ } finally { if (coverPainting[side] === key) coverPainting[side] = null; }
  }
  /* Small covers (the design page, the cards in the dialog): each drawing is kept, so a page drawn again shows it at once. */
  const coverThumbs = new Map();
  function paintThumb(cv, side, data) {
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), key = JSON.stringify([side, w, h, dpr, coverSig(data, side)]);
    if (cv.dataset.key === key) return;
    cv.dataset.key = key;
    if (!coverThumbs.has(key)) {
      coverThumbs.set(key, Booklet.cover(side, data, {width:w, height:h, dpr}).catch(() => null));
      if (coverThumbs.size > 36) coverThumbs.delete(coverThumbs.keys().next().value);
    }
    coverThumbs.get(key).then(src => {
      if (!src || cv.dataset.key !== key) return;
      cv.width = src.width; cv.height = src.height;
      cv.getContext('2d').drawImage(src, 0, 0);
    });
  }

  /* ── designing the covers ── */
  const coverTile = (value, inner, label) => `<button type="button" class="dt-pic-tile" data-action="coverpic:${esc(value)}" aria-pressed="${state.book.cover.pic === value}" aria-label="${esc(label)}">${inner}</button>`;
  function picRow() {
    return `<div class="dt-pic-row" role="group" aria-label="התמונה על הכריכה">
      ${COVER_ARTS.map(a => coverTile('art:' + a.id, `<img src="${a.src}" alt="">`, 'איור: ' + a.name)).join('')}
      ${photos.length ? coverTile('auto', '<span class="dt-pic-auto">אוטו׳</span>', 'אוטומטית: התמונה שהאלבום מציג הכי גדול') : ''}
      ${ownCovers().map(([id, m]) => coverTile('own:' + id, `<img src="${m.url}" alt="">`, 'תמונה משלכם')).join('')}
      ${photos.slice(0, 48).map(p => coverTile('photo:' + p.id, `<img src="${p.url}" alt="" loading="lazy">`, 'תמונה מ' + chapterTitle(p.day))).join('')}
      <label class="dt-pic-tile dt-pic-add"><input type="file" accept="image/*" data-cover-input><span aria-hidden="true">+</span><span class="dt-sr-only">תמונה או איור משלכם</span></label></div>
      <p class="dt-small">״אוטו׳״ בוחרת לבד את התמונה שהאלבום מציג הכי גדול. ב־+ מוסיפים תמונה או איור משלכם; הם לא נכנסים לאלבום.</p>
      <p class="dt-small dt-photo-status" role="status" data-photo-status></p>`;
  }
  const clothRow = () => `<h3 class="dt-dialog-sub">צבע הבד</h3><div class="dt-swatches" role="radiogroup" aria-label="צבע הבד">${Booklet.CLOTHS.map(k => `<button type="button" class="dt-swatch" role="radio" aria-checked="${state.book.cover.cloth === k.id}" data-action="covercloth:${k.id}"><span style="background:${k.base}" aria-hidden="true"></span>${k.name}</button>`).join('')}</div>`;
  const coverStickerRow = title => `<h3 class="dt-dialog-sub">${title}</h3><div class="dt-cover-stickers" role="radiogroup" aria-label="${title}">${stickerCatalog.map(s => `<button type="button" role="radio" aria-checked="${state.book.cover.sticker === s.id}" data-action="coversticker:${s.id}" aria-label="${esc(s.label)}">${stickerEl(s, false)}</button>`).join('')}</div>`;
  function frontOptions() {
    const t = state.book.cover.tpl;
    return (t === 'map' ? `<p class="dt-small">כל המקומות של הספר, בעיצוב המפה שבחרתם. השם יושב על כרטיס בראש הכריכה.</p><div class="dt-controls">${button('עיצוב המפה', 'mapdesign', 'secondary')}</div>`
      : t === 'label' ? '' : `<h3 class="dt-dialog-sub">התמונה על הכריכה</h3>${picRow()}`)
      + (t === 'frame' || t === 'label' ? clothRow() : '')
      + (t === 'label' ? coverStickerRow('המדבקה מעל התווית') : t === 'postcard' ? coverStickerRow('מה מופיע על הבול') : '')
      + `<p class="dt-small">השם, השורה הקטנה מעליו, המשפט ומי בטיול נלקחים מפרטי הספר.</p><div class="dt-controls">${button('פרטי הספר', 'bookinfo', 'secondary')}</div>`;
  }
  function backOptions() {
    const k = state.book.back, t = k.tpl;
    let extra = '';
    if (t === 'quote') {
      const auto = quoteFor('');
      extra = `<label class="dt-field"><span>הציטוט</span><select data-backquote><option value="">אוטומטית${auto ? ': ' + esc(clipText(auto.text, 40)) : ''}</option>${state.notes.map(n => `<option value="${esc(n.id)}" ${k.quote === n.id ? 'selected' : ''}>${esc(n.type)}: ${esc(clipText(n.text, 48))}</option>`).join('')}</select></label>`
        + (state.notes.length ? '' : '<p class="dt-small">עוד אין רגעים בספר. עד שיהיו, מופיע כאן משפט קטן משלנו.</p>') + clothRow() + coverStickerRow('המדבקה');
    } else if (t === 'mosaic') {
      const n = [12, 9, 6, 4, 2, 1].find(x => x <= photos.length);
      extra = (n ? `<p class="dt-small">${n === 1 ? 'תמונה אחת' : n + ' תמונות'} מהספר, בתורות מכל הפרקים${n < 12 ? ' (עם עוד תמונות ייכנסו עד 12)' : ''}.</p>` : '<p class="dt-small">כשיהיו תמונות בספר, הן ייכנסו לכאן לבד. עד אז מופיעה כאן ״לא סוף הדרך״.</p>') + clothRow();
    }
    else if (t === 'stats') extra = '<p class="dt-small">המספרים מתעדכנים לבד: ימים, מקומות, קילומטרים, תמונות, רגעים ומנות.</p>';
    else if (t === 'art') extra = '<p class="dt-small">אותה תמונה כמו בכריכה, עם רצועת נייר למילים.</p>';
    return extra + `<label class="dt-field"><span>מילים לכריכה האחורית</span><textarea data-backtext rows="2" maxlength="300" placeholder="כרך ראשון.&#10;עוד הרבה דפים למלא.">${esc(k.text)}</textarea></label>`;
  }
  const clipText = (s, n) => (s = String(s).replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n - 1) + '…' : s;
  function coverDesignMarkup() {
    if (!Booklet) return `<h2>הכריכות</h2><p>מנוע ההדפסה לא נטען במכשיר הזה, ולכן אי אפשר לעצב כאן את הכריכות.</p><div class="dt-controls">${button('סגירה', 'close', 'secondary')}</div>`;
    const back = coverSide === 'back', list = back ? Booklet.BACKS : Booklet.FRONTS, current = back ? state.book.back.tpl : state.book.cover.tpl;
    return `<h2>הכריכות</h2><p class="dt-small">מה שבוחרים כאן מופיע על הכריכות באפליקציה ובספר המודפס.</p>
      <div class="dt-cover-sides" role="group" aria-label="איזה צד של הספר"><button type="button" data-action="coverside:front" aria-pressed="${!back}">הכריכה</button><button type="button" data-action="coverside:back" aria-pressed="${back}">הכריכה האחורית</button></div>
      <div class="dt-look-grid dt-cover-grid" role="radiogroup" aria-label="${back ? 'עיצוב הכריכה האחורית' : 'עיצוב הכריכה'}">${list.map(x => `<button type="button" class="dt-look-card" role="radio" aria-checked="${current === x.id}" data-action="${back ? 'backtpl' : 'covertpl'}:${x.id}">
        <canvas class="dt-cover-card" data-cover-card="${back ? 'back' : 'front'}:${x.id}" aria-hidden="true"></canvas><strong>${x.name}</strong></button>`).join('')}</div>
      ${back ? backOptions() : frontOptions()}
      <div class="dt-controls">${button('סיום', 'close', 'accent')}</div>`;
  }
  function coverDesignDialog(side) {
    if (side) coverSide = side === 'back' ? 'back' : 'front';
    openDialog(`<div data-coverdesign>${coverDesignMarkup()}</div>`);
    paintCoverCards();
  }
  function paintCoverCards() {
    const host = $('dt-overlay').querySelector('[data-coverdesign]');
    if (!host || !Booklet) return;
    const data = coverData();
    host.querySelectorAll('[data-cover-card]').forEach(cv => {
      const [side, tpl] = cv.dataset.coverCard.split(':');
      paintThumb(cv, side, side === 'back' ? {...data, back:{...data.back, tpl}} : {...data, tpl});
    });
  }
  function repaintCoverDesign() {
    const host = $('dt-overlay').querySelector('[data-coverdesign]');
    if (!host) return;
    const focused = document.activeElement?.dataset?.action, dialog = host.closest('.dt-dialog'), top = dialog ? dialog.scrollTop : 0;
    const rows = [...host.querySelectorAll('.dt-pic-row,.dt-cover-stickers')].map(r => r.scrollLeft);
    host.innerHTML = coverDesignMarkup();
    if (dialog) dialog.scrollTop = top;
    host.querySelectorAll('.dt-pic-row,.dt-cover-stickers').forEach((r, i) => { r.scrollLeft = rows[i] || 0; });
    if (focused) host.querySelector(`[data-action="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
    paintCoverCards();
  }
  const validPic = v => v === 'auto' || (v.startsWith('art:') && COVER_ARTS.some(a => 'art:' + a.id === v)) || (v.startsWith('photo:') && photos.some(p => 'photo:' + p.id === v)) || (v.startsWith('own:') && media.has(v.slice(4)));
  function setCover(kind, value) {
    const b = state.book, c = b.cover;
    let said = '';
    if (kind === 'covertpl' && FRONT_TPLS.includes(value)) { c.tpl = value; said = 'הכריכה: ' + coverName('front'); }
    else if (kind === 'backtpl' && BACK_TPLS.includes(value)) { b.back.tpl = value; said = 'הכריכה האחורית: ' + coverName('back'); }
    else if (kind === 'coverpic' && validPic(value)) { c.pic = value; said = value === 'auto' ? 'הכריכה תציג לבד את התמונה הבולטת באלבום' : 'התמונה על הכריכה הוחלפה'; }
    else if (kind === 'covercloth' && CLOTH_IDS.includes(value)) { c.cloth = value; said = 'בד ' + (Booklet?.CLOTHS.find(k => k.id === value)?.name || ''); }
    else if (kind === 'coversticker' && stickerById[value]) { c.sticker = value; said = 'המדבקה: ' + stickerById[value].label; }
    else return;
    save(); repaintCoverDesign(); refresh(); announce(said);
  }
  /* A picture of the family's own for the cover (an illustration, say): kept with the book, never placed in the album.
     The last few are kept to choose from; older ones not on the cover are let go. */
  async function importCoverImage(file) {
    if (!file) return;
    photoStatus('מכינים את התמונה…');
    try {
      const {blob, w, h} = await normalizePhoto(file), id = 'c-' + uid(), added = Date.now();
      try { await photoWrite('put', {id, book:BOOK_ID, kind:'cover', day:'', file:blob, name:'cover.jpg', w, h, added}); } catch { /* kept for this visit only */ }
      media.set(id, {url:URL.createObjectURL(blob), w, h, kind:'cover', added});
      state.book.cover.pic = 'own:' + id;
      ownCovers().slice(0, -4).forEach(([old, m]) => {
        if ('own:' + old === state.book.cover.pic) return;
        photoWrite('delete', old).catch(() => {}); URL.revokeObjectURL(m.url); media.delete(old);
      });
      save(); repaintCoverDesign(); refresh(); announce('התמונה שלכם על הכריכה');
    } catch { photoStatus(isHeic(file) ? 'תמונת HEIC לא נפתחת בדפדפן הזה (באפליקציה היא כן נפתחת)' : 'הקובץ לא נפתח כתמונה'); }
  }
  function setBackText(value) {
    state.book.back.text = str(value, 300);
    clearTimeout(backTextTimer);
    backTextTimer = setTimeout(() => { save(); paintCoverCards(); refresh(); }, 450);
  }

  /* ───────────── The food we ate, from the web: a recipe from the cookbooks of Wikibooks; with your own Claude key
     a recipe in Hebrew, and with your own OpenAI key a painting of the dish in the book's style (food.js does the
     talking; this is what you see) ───────────── */
  let foodJob = null;        // the search, recipe or drawing running now: its AbortController
  let foodHits = [];         // search results shown in the recipe dialog
  let foodFound = null;      // the recipe opened from a result (or written by Claude): {versions, at}
  let foodDrawing = null;    // a finished painting waiting to be kept: {blob, w, h, url, dish, from, model}
  let aiNext = '';           // what to do once a key is saved
  const FOOD_WORDS = {
    offline: 'אין חיבור לרשת כרגע. אפשר לנסות שוב כשיש קליטה.',
    busy: 'השירות עמוס כרגע. נסו שוב בעוד דקה.',
    service: 'משהו השתבש בדרך. נסו שוב בעוד רגע.',
    nokey: 'בשביל זה צריך מפתח.',
    badkey: who => `${who} לא מכירים את המפתח הזה. כדאי להעתיק אותו שוב או ליצור חדש.`,
    denied: 'למפתח הזה אין הרשאה לדגם הדרוש.',
    verify: 'OpenAI מבקשים לאמת את החשבון לפני יצירת תמונות. עושים את זה באתר platform.openai.com, בהגדרות הארגון, ואז מנסים שוב.',
    credit: who => `נגמר הקרדיט בחשבון ${who}. אפשר להוסיף באתר שלהם, בעמוד החיוב.`,
    refused: 'Claude לא הכין את זה הפעם. אפשר לנסות שוב.',
    blocked: 'האיור נעצר בבדיקת התוכן של OpenAI. אפשר לנסות לאייר לפי השם, או מתמונה אחרת.',
    long: 'התשובה יצאה ארוכה מדי ונקטעה. נסו שוב.',
    nomodel: 'המפתח הזה לא יכול להשתמש באף אחד מדגמי האיור של OpenAI.',
    drawing: 'האיור לא הגיע שלם. אפשר לנסות שוב.',
    sdk: 'החיבור ל־Claude לא נטען. בודקים את הרשת ומנסים שוב.'
  };
  const foodSays = (e, who = 'Anthropic') => { const w = FOOD_WORDS[e && e.code] || FOOD_WORDS.service; return typeof w === 'function' ? w(who) : w; };
  const foodBox = () => document.querySelector('#dt-overlay [data-food]');
  const inFood = (kind, id) => { const el = foodBox(); return !!el && el.dataset.food === kind && el.dataset.dish === id; };
  const foodStatus = (text, busy = false) => { const s = document.querySelector('#dt-overlay [data-food-status]'); if (s) { s.textContent = text; s.classList.toggle('dt-busy', busy); } };
  const foodPart = name => document.querySelector(`#dt-overlay [data-food-${name}]`);
  function stopFood() { if (foodJob) { foodJob.abort(); foodJob = null; } dropDrawing(); }
  function dropDrawing() { if (foodDrawing) { URL.revokeObjectURL(foodDrawing.url); foodDrawing = null; } }
  function foodTask() { if (foodJob) foodJob.abort(); foodJob = new AbortController(); return foodJob; }
  const aboutDish = d => ({name:d.name, where:d.where, note:d.note, chapter:chapterTitle(d.chapter), ingredients:d.recipe ? d.recipe.ingredients.filter(t => !/:$/.test(t)) : []});
  const hasRecipe = d => !!(d.recipe && (d.recipe.ingredients.length || d.recipe.steps.length));

  /* A recipe from the web: the two cookbooks are searched together, and what each finds is shown as it arrives. */
  function recipeFinder(id, then = '') {
    const d = dishById(id);
    if (!d || !Food) return;
    stopFood(); foodHits = []; foodFound = null;
    openDialog(`<div data-food="find" data-dish="${d.id}"><h2>מתכון ל״${esc(d.name)}״</h2>
      <p class="dt-small dt-food-status dt-busy" role="status" data-food-status>מחפשים בספרי המתכונים של ויקיספר…</p>
      <div data-food-body></div>
      <div class="dt-food-ai" data-food-ai>${aiOffer(d)}</div>
      <p class="dt-small">לחיפוש בוויקיספר נשלח רק שם המנה. מתכון שנמצא באנגלית מסומן כך.</p>
      <div class="dt-controls">${button('סגירה', 'close', 'secondary')}</div></div>`);
    if (then === 'write') aiWrite(d.id);
    else searchRecipes(d);
  }
  const aiOffer = d => Food.key.has()
    ? `<div class="dt-controls">${button('Claude יכתוב מתכון בעברית', 'aiwrite:' + d.id, 'secondary')}</div>`
    : `<p class="dt-small">לא מצאתם? עם מפתח Claude משלכם אפשר לקבל מתכון בעברית לכל מנה. <button type="button" class="dt-link" data-action="aikey:claude:aiwrite/${d.id}">על המפתח</button></p>`;
  async function searchRecipes(d) {
    const job = foodTask(), he = [], en = [];
    let failed = null, left = 2;
    const paint = () => {
      if (job.signal.aborted || !inFood('find', d.id)) return;
      foodHits = [...he, ...en];
      paintHits(d);
      if (left) foodStatus(foodHits.length ? 'ממשיכים לחפש גם באנגלית…' : 'מחפשים בספרי המתכונים של ויקיספר…', true);
      else if (foodHits.length) foodStatus(foodHits.length === 1 ? 'מצאנו מתכון אחד. נוגעים בו כדי לראות אותו:' : `מצאנו ${foodHits.length} מתכונים. נוגעים במתכון כדי לראות אותו:`);
      else foodStatus(failed ? foodSays(failed) : `לא מצאנו מתכון ל״${d.name}״ בספרי המתכונים. אפשר לנסות שם אחר למנה (בעריכה), או לכתוב את המתכון בעצמכם.`);
    };
    const run = (search, into) => search(d.name, job.signal).then(list => into.push(...list), e => { if (e.code !== 'aborted') failed = failed || e; })
      .finally(() => { left--; paint(); });
    await Promise.all([run(Food.searchHebrew, he), run(Food.searchEnglish, en)]);
    if (foodJob === job) foodJob = null;
  }
  function paintHits(d) {
    const body = foodPart('body');
    if (!body) return;
    body.innerHTML = foodHits.length ? `<div class="dt-food-hits">${foodHits.map((h, i) => `<button type="button" class="dt-food-hit" data-action="foodopen:${i}"><strong${h.site === 'en' ? ' dir="ltr"' : ''}>${esc(h.label)}</strong><span class="dt-small">${h.site === 'he' ? 'ויקיספר · בעברית' : 'Wikibooks · באנגלית'}</span></button>`).join('')}</div>` : '';
  }
  async function openHit(i) {
    const el = foodBox(), hit = foodHits[i], d = el && dishById(el.dataset.dish);
    if (!hit || !d) return;
    const job = foodTask();
    foodStatus('פותחים את המתכון…', true);
    try {
      const versions = await Food.openRecipe(hit, job.signal);
      if (job.signal.aborted || !inFood('find', d.id)) return;
      if (!versions.length) {
        foodHits.splice(i, 1); paintHits(d);
        foodStatus(`בעמוד ״${hit.label}״ אין מתכון מסודר${foodHits.length ? '. אפשר לבחור אחר' : ''}.`);
        return;
      }
      foodFound = {versions, at:0};
      paintFound(d);
    } catch (e) { if (e.code !== 'aborted') foodStatus(foodSays(e)); }
    finally { if (foodJob === job) foodJob = null; }
  }
  function paintFound(d) {
    const body = foodPart('body'), f = foodFound;
    if (!body || !f) return;
    const r = f.versions[f.at], many = f.versions.length > 1;
    foodStatus(many ? `בעמוד הזה ${f.versions.length} גרסאות של המנה. בוחרים אחת:` : r.source.includes('Claude') ? 'המתכון מוכן. אפשר לשמור אותו במנה:' : 'זה המתכון. אפשר לשמור אותו במנה:');
    body.innerHTML = `${many ? `<div class="dt-food-tabs" role="group" aria-label="גרסאות של המתכון">${f.versions.map((v, k) => `<button type="button" data-action="foodver:${k}" aria-pressed="${k === f.at}">${esc(v.title.split(' · ').pop())}</button>`).join('')}</div>` : ''}
      <div class="dt-food-preview" tabindex="0" aria-label="המתכון"><h3${r.lang === 'en' ? ' dir="ltr" lang="en"' : ''}>${esc(r.title)}</h3>${recipeHTML(r)}</div>
      <div class="dt-controls">${button(hasRecipe(d) ? 'להחליף במתכון הזה' : 'לשמור את המתכון', 'foodkeep', 'accent')}${r.lang !== 'he' && Food.key.has() ? button('בעברית, עם Claude', 'aitranslate:' + d.id, 'secondary') : ''}${foodHits.length ? button('חזרה לתוצאות', 'foodback', 'secondary') : ''}</div>
      ${hasRecipe(d) && !d.recipe.url && !d.recipe.source.includes('Claude') ? '<p class="dt-small">המתכון שכתבתם במנה יוחלף.</p>' : ''}`;
    const ai = foodPart('ai');
    if (ai) ai.hidden = true;
  }
  function backToHits() {
    const el = foodBox(), d = el && dishById(el.dataset.dish);
    if (!d) return;
    foodFound = null; paintHits(d);
    const ai = foodPart('ai');
    if (ai) ai.hidden = false;
    foodStatus(foodHits.length === 1 ? 'מצאנו מתכון אחד. נוגעים בו כדי לראות אותו:' : `מצאנו ${foodHits.length} מתכונים. נוגעים במתכון כדי לראות אותו:`);
  }
  function keepRecipe() {
    const el = foodBox(), d = el && dishById(el.dataset.dish), r = foodFound && foodFound.versions[foodFound.at];
    if (!d || !r) return;
    d.recipe = {title:r.title, source:r.source, url:r.url, lang:r.lang, ingredients:r.ingredients.slice(), steps:r.steps.slice(), note:r.note};
    save(); closeDialog(); refresh(); announce('המתכון נשמר במנה');
  }

  /* Claude writes the recipe in Hebrew, or puts the one found in English into Hebrew. */
  async function aiWrite(id, from = null) {
    const d = dishById(id);
    if (!d) return;
    if (!Food.key.has()) { aiKeyDialog('claude', 'aiwrite/' + id); return; }
    if (!inFood('find', id)) { recipeFinder(id, 'write'); return; }
    const job = foodTask(), body = foodPart('body'), ai = foodPart('ai');
    if (ai) ai.hidden = true;
    if (body) body.innerHTML = `<div class="dt-controls">${button('ביטול', 'foodstop', 'secondary')}</div>`;
    foodStatus(from ? 'Claude מעביר את המתכון לעברית…' : 'Claude כותב מתכון בעברית…', true);
    try {
      const r = await Food.aiRecipe(aboutDish(d), {from, signal:job.signal});
      if (job.signal.aborted || !inFood('find', id)) return;
      foodFound = {versions:[r], at:0};
      paintFound(d);
    } catch (e) {
      if (e.code === 'aborted') return;
      foodStatus(foodSays(e));
      if (body) body.innerHTML = `<div class="dt-controls">${button('לנסות שוב', from ? 'aitranslate:' + id : 'aiwrite:' + id, 'secondary')}${e.code === 'badkey' || e.code === 'denied' ? button('החלפת המפתח', 'aikey:claude:aiwrite/' + id, 'secondary') : ''}${foodHits.length ? button('חזרה לתוצאות', 'foodback', 'secondary') : ''}</div>`;
    } finally { if (foodJob === job) foodJob = null; }
  }

  /* A painting of the dish in the style of the book's artwork, by an OpenAI image model: from the dish's photo, or from
     its name and what we wrote. The photo it was made from is kept, so the dish can go back to it. */
  function artSource(d) {
    const img = d.img;
    if (!img) return null;
    if (img.kind === 'book') { const p = photos.find(x => x.id === img.ref); return p ? {url:p.url, ref:p.id, own:false} : null; }
    const ref = img.kind === 'photo' ? img.ref : img.kind === 'gen' ? img.from : '';
    const m = ref && media.get(ref);
    return m ? {url:m.url, ref, own:true} : null;
  }
  function artDialog(id) {
    const d = dishById(id);
    if (!d || !Food) return;
    if (!Food.artKey.has()) { aiKeyDialog('openai', 'art/' + id); return; }
    stopFood();
    const src = artSource(d);
    openDialog(`<div data-food="art" data-dish="${d.id}"><h2>איור של ״${esc(d.name)}״</h2>
      <div class="dt-draw${src ? ' dt-has-img' : ''}" data-food-stage><img alt="${src ? 'התמונה של המנה' : ''}" data-food-img ${src ? `src="${src.url}"` : 'hidden'}><span class="dt-draw-mark" aria-hidden="true">✎</span></div>
      ${src ? `<div class="dt-choice" role="radiogroup" aria-label="מאיפה מאיירים"><label><input type="radio" name="artfrom" value="photo" checked>מהתמונה של המנה</label><label><input type="radio" name="artfrom" value="name">לפי השם ומה שכתבנו</label></div>`
        : '<p class="dt-small" data-food-wait>האיור ייעשה לפי שם המנה ומה שכתבנו עליה. עם תמונה של המנה הוא יוצא קרוב יותר למה שאכלנו.</p>'}
      <p class="dt-small dt-food-status" role="status" data-food-status></p>
      <div class="dt-controls" data-food-actions>${button('ליצור איור', 'artgo:' + d.id, 'accent')}${button('סגירה', 'close', 'secondary')}</div>
      <p class="dt-small" data-food-wait>האיור נעשה בסגנון האיורים של הספר ולוקח בערך דקה. הוא נכנס לספר רק אם בוחרים לשמור אותו.</p></div>`);
  }
  async function artGo(id) {
    const d = dishById(id), box = foodBox();
    if (!d || !box || !inFood('art', id)) return;
    const choice = box.querySelector('input[name=artfrom]:checked'), src = !choice || choice.value === 'photo' ? artSource(d) : null;
    const job = foodTask(), stage = foodPart('stage'), img = foodPart('img'), radios = [...box.querySelectorAll('input[name=artfrom]')];
    const actions = html => { const a = foodPart('actions'); if (a) a.innerHTML = html; };
    dropDrawing();
    radios.forEach(r => { r.disabled = true; });
    if (img) { if (src) { img.src = src.url; img.hidden = false; } else img.hidden = true; }
    if (stage) { stage.classList.remove('dt-drawn'); stage.classList.toggle('dt-has-img', !!src); stage.classList.add('dt-working'); }
    actions(button('ביטול', 'foodstop', 'secondary'));
    const t0 = Date.now(), says = () => { const n = Math.round((Date.now() - t0) / 1000); return `מאיירים${src ? ' מהתמונה' : ''}…${n > 1 ? ` ${n} שניות` : ''}`; };
    foodStatus(says(), true);
    const tick = setInterval(() => { if (foodJob === job && inFood('art', id)) foodStatus(says(), true); }, 1000);
    try {
      const photo = src ? await fetch(src.url).then(r => r.blob()) : null;
      const art = await Food.illustrate(aboutDish(d), {photo, signal:job.signal});
      if (job.signal.aborted || !inFood('art', id)) return;
      foodDrawing = {...art, url:URL.createObjectURL(art.blob), dish:d.id, from:src && src.own ? src.ref : ''};
      const el = foodPart('img');
      if (el) { el.src = foodDrawing.url; el.hidden = false; el.alt = 'איור של ' + d.name; }
      if (stage) { stage.classList.remove('dt-working'); stage.classList.add('dt-drawn', 'dt-has-img'); }
      box.querySelectorAll('[data-food-wait]').forEach(x => { x.hidden = true; });
      foodStatus(src && src.own ? 'האיור מוכן. התמונה המקורית נשארת שמורה, ואפשר לחזור אליה.' : 'האיור מוכן.');
      actions(button(d.img ? 'להחליף את התמונה באיור' : 'לשמור כתמונה של המנה', 'artkeep', 'accent') + button('איור אחר', 'artgo:' + d.id, 'secondary') + button('סגירה', 'close', 'secondary'));
    } catch (e) {
      if (e.code === 'aborted') return;
      if (stage) stage.classList.remove('dt-working');
      foodStatus(foodSays(e, 'OpenAI'));
      actions(button('לנסות שוב', 'artgo:' + d.id, 'secondary') + (['badkey', 'denied', 'nomodel'].includes(e.code) ? button('החלפת המפתח', 'aikey:openai:art/' + d.id, 'secondary') : '') + button('סגירה', 'close', 'secondary'));
    } finally {
      clearInterval(tick);
      radios.forEach(r => { r.disabled = false; });
      if (foodJob === job) foodJob = null;
    }
  }
  async function keepArt() {
    const f = foodDrawing, d = f && dishById(f.dish);
    if (!d) return;
    foodDrawing = null;
    await setDishPicture(d, {kind:'gen', prompt:d.name.slice(0, 300), model:f.model, ...(f.from ? {from:f.from} : {})}, f.blob, {w:f.w, h:f.h});
    URL.revokeObjectURL(f.url);
    closeDialog(); refresh(); announce('האיור נשמר כתמונה של המנה');
  }

  /* Your own keys: what each is for, what it costs, where it stays. */
  const KEYS = {
    claude:{who:'Anthropic', title:'מפתח Claude', label:'מפתח API של Anthropic', hint:'sk-ant-…', bad:'זה לא נראה כמו מפתח של Anthropic: מפתח מתחיל ב־sk-ant-.',
      what:'עם מפתח Claude משלכם, Claude כותב מתכון בעברית לכל מנה, ומעביר לעברית מתכון שנמצא באנגלית.',
      how:'יוצרים מפתח באתר console.anthropic.com, בעמוד API Keys. השימוש בתשלום, לפי המחירון של Anthropic: מתכון עולה בערך 5 סנט.',
      sent:'יחד עם שם המנה ומה שכתבתם עליה'},
    openai:{who:'OpenAI', title:'מפתח OpenAI', label:'מפתח API של OpenAI', hint:'sk-…', bad:'זה לא נראה כמו מפתח של OpenAI: מפתח מתחיל ב־sk- (ומפתח של Anthropic לא מתאים כאן).',
      what:'עם מפתח OpenAI משלכם, האפליקציה מאיירת מנה בסגנון האיורים של הספר: מהתמונה שצילמתם, או לפי השם ומה שכתבתם.',
      how:'יוצרים מפתח באתר platform.openai.com, בעמוד API keys. השימוש בתשלום, לפי המחירון של OpenAI: איור עולה בערך רבע דולר. ייתכן ש־OpenAI יבקשו לאמת את החשבון לפני יצירת תמונות.',
      sent:'יחד עם שם המנה, מה שכתבתם עליה, אחד מאיורי הספר כדוגמה לסגנון, ותמונת המנה אם בוחרים לאייר ממנה'}
  };
  const keyOf = who => who === 'openai' ? Food.artKey : Food.key;
  function aiKeyDialog(who = 'claude', next = '') {
    if (!Food) return;
    if (!KEYS[who]) { next = who; who = 'claude'; }
    stopFood();
    aiNext = next;
    const k = KEYS[who], store = keyOf(who), has = store.has();
    openDialog(`<div data-food="key" data-dish=""><h2>${k.title}</h2>
      <p>${k.what}</p>
      <form data-form="aikey" data-provider="${who}">
        <label class="dt-field"><span>${has ? `שמור בטלפון: <bdi dir="ltr">${esc(store.hint())}</bdi>. אפשר להדביק כאן מפתח אחר` : k.label}</span><input type="password" name="key" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${k.hint}" ${has ? '' : 'required'}></label>
        <p class="dt-small dt-food-status" role="status" data-food-status></p>
        <div class="dt-controls">${button('ביטול', 'close', 'secondary')}<button class="dt-button accent" type="submit">${has ? 'החלפת המפתח' : 'שמירת המפתח'}</button></div>
        ${has ? `<div class="dt-controls">${button('הסרת המפתח מהטלפון', 'aikeyclear:' + who, 'secondary')}</div>` : ''}
      </form>
      <p class="dt-small">${k.how}</p>
      <p class="dt-small">המפתח נשמר רק בטלפון הזה ונשלח רק ל־${k.who}, ${k.sent}. הוא לא נכנס לספר, ל־PDF או לדוח הבדיקה.</p></div>`);
  }
  async function saveAiKey(form) {
    const who = form.dataset.provider === 'openai' ? 'openai' : 'claude', k = form.elements.key.value.trim(), store = keyOf(who);
    if (!store.looksRight(k)) { foodStatus(KEYS[who].bad); return; }
    const submit = form.querySelector('[type=submit]');
    if (submit) submit.disabled = true;
    foodStatus(`בודקים את המפתח מול ${KEYS[who].who}…`, true);
    let extra = {};
    try {
      if (who === 'openai') { const model = await Food.checkArtKey(k); if (model) extra = {model}; }
      else await Food.checkKey(k);
    } catch (e) {
      // without a connection it cannot be checked now: it is kept, and checked again when it is used
      if (!['offline', 'busy', 'sdk'].includes(e.code)) { foodStatus(foodSays(e, KEYS[who].who)); if (submit) submit.disabled = false; return; }
    }
    store.set(k, extra);
    const next = aiNext;
    aiNext = '';
    closeDialog(); refresh(); announce(`${KEYS[who].title} נשמר בטלפון הזה`);
    const [what, id] = next.split('/');
    if (what === 'art' && dishById(id)) artDialog(id);
    else if (what === 'aiwrite' && dishById(id)) recipeFinder(id, 'write');
  }
  function clearAiKey(who) {
    keyOf(who === 'openai' ? 'openai' : 'claude').clear();
    closeDialog(); refresh(); announce('המפתח הוסר מהטלפון');
  }
  /* "Cancel" in a food dialog: stops what runs and goes back to where it started. */
  function cancelFood() {
    if (foodJob) { foodJob.abort(); foodJob = null; }
    const el = foodBox();
    if (!el) return;
    if (el.dataset.food === 'art') {
      const stage = foodPart('stage');
      if (stage) stage.classList.remove('dt-working');
      el.querySelectorAll('input[name=artfrom]').forEach(r => { r.disabled = false; });
      foodStatus('האיור בוטל.');
      const a = foodPart('actions');
      if (a) a.innerHTML = button('לנסות שוב', 'artgo:' + el.dataset.dish, 'secondary') + button('סגירה', 'close', 'secondary');
      return;
    }
    const ai = foodPart('ai');
    if (ai) ai.hidden = false;
    if (foodHits.length) backToHits();
    else { const body = foodPart('body'); if (body) body.innerHTML = ''; foodStatus('בוטל.'); }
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
  const sectionOf = n => Math.max(0, sections.findIndex(s => s.pages.includes(n)));

  const bookmarkNav = $('dt-chapters');
  bookmarkNav.innerHTML = sections.map((s, i) => `<button type="button" class="dt-bookmark" data-tone="${i}" data-action="goto:${s.start}"><span>${s.name}</span></button>`).join('');
  const bookmarks = [...bookmarkNav.children];

  function updateChrome() {
    const ch = sectionOf(cursor);
    bookmarks.forEach((b, i) => { if (i === ch) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    // On a very short screen (phone held sideways) the tabs scroll; keep the current one in view.
    if (bookmarkNav.scrollHeight > bookmarkNav.clientHeight + 1) {
      const b = bookmarks[ch];
      bookmarkNav.scrollTop = Math.max(0, b.offsetTop - (bookmarkNav.clientHeight - b.offsetHeight) / 2);
    }
    refreshSaveState();
  }
  function pageStatus() {
    const b = spreadBase(cursor), ch = sections[sectionOf(cursor)].name;
    $('dt-pagestatus').textContent = ch + ' · ' + (single ? `עמוד ${b + 1} מתוך ${PAGE_COUNT}` : `עמודים ${b + 1}–${b + 2} מתוך ${PAGE_COUNT}`);
  }
  function commitSpread(el) { $('dt-stage').replaceChildren(el); currentSpread = el; updateChrome(); mountMaps(); mountCovers(); measureCards(); }
  const captureDraft = () => {
    const f = root.querySelector('#dt-note-form');
    if (f) { state.draft = {text:f.elements.text.value, day:f.elements.day.value, type:f.elements.type.value, who:f.elements.who.value}; save(); }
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
      if (e.target.closest('textarea,select,input:not([type=checkbox]),.dt-map,.dt-item,.dt-tray-strip')) return;   // a checkbox has no horizontal meaning; the map, the album items and the tray keep their own touches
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
    stopFood();
    closePreview();
    const overlay = $('dt-overlay');
    overlay.hidden = true; overlay.replaceChildren();
    const back = dialogReturn?.isConnected ? dialogReturn : bookmarkNav.querySelector('[aria-current=page]');
    back?.focus({preventScroll:true});
    dialogReturn = null;
  }

  /* ───────────── Places: where we were, saved on a map. No navigation: a place is a memory with a pin. ───────────── */
  const Geo = window.DaytrippingGeo, MapKit = window.DaytrippingMap;
  let selectedId = null, placing = null, here = null, hereState = '', hereJob = 0;
  let search = {q:'', status:'idle', results:[]}, searchCtl = null;
  let placesAll = true, albumOpener = false;     // the places page shows the whole book or the current chapter; the album shows a chapter's map or its pages
  const chapterIndex = id => state.chapters.findIndex(c => c.id === id);
  /* The places in the order of the journey: chapter by chapter, and in a chapter in the order they were saved. */
  const orderedPlaces = () => state.places.map((p, i) => ({p, i})).sort((a, b) => (chapterIndex(a.p.chapter) - chapterIndex(b.p.chapter)) || (a.i - b.i)).map(x => x.p);
  const mapKeys = () => currentSpread ? [...currentSpread.querySelectorAll('.dt-map[data-map]')].map(el => el.dataset.map) : [];
  const mapInstances = () => mapKeys().map(k => MapKit && MapKit.instance(k)).filter(m => m && m.el.isConnected);
  const invalidateMaps = () => mapInstances().forEach(m => m.invalidate());
  /* Re-render the places page after something asynchronous finished (never mid-turn). */
  function rerender() {
    if (busy) { layoutDirty = true; return; }
    if (currentSpread?.querySelector(`[data-page="${P.places}"]`)) refresh();
  }

  /* The places the places page shows: the whole book, or the chapter that is open. */
  const shownPlaces = () => { const cur = validChapter(state.albumDay); return orderedPlaces().filter(p => placesAll || p.chapter === cur); };
  const chapterPlaces = id => orderedPlaces().filter(p => p.chapter === id);

  /* Sticker pictures for the markers, loaded once; the maps draw a sticker as soon as its picture is ready. */
  const stickerArt = new Map();
  function loadStickerArt(id) {
    const s = stickerById[id];
    if (!s) return Promise.resolve(null);
    let a = stickerArt.get(id);
    if (!a) {
      const img = new Image();
      a = {img, ready:false};
      a.done = new Promise(resolve => {
        img.onload = () => {
          const cw = s.sprite ? img.naturalWidth / 3 : img.naturalWidth, chh = s.sprite ? img.naturalHeight / 2 : img.naturalHeight;
          Object.assign(a, {ready:true, sx:s.sprite ? (s.index % 3) * cw : 0, sy:s.sprite ? Math.floor(s.index / 3) * chh : 0, sw:cw, sh:chh});
          invalidateMaps(); resolve(a);
        };
        img.onerror = () => resolve(null);
      });
      img.src = s.src || 'assets/stickers.webp';
      stickerArt.set(id, a);
    }
    return a.done;
  }
  const stickerArtOf = id => { const a = stickerArt.get(id); if (a) return a.ready ? a : null; loadStickerArt(id); return null; };

  /* ── the data the maps draw: the places map shows the book (or one chapter); a chapter's map only its own ── */
  function mapData(key) {
    const main = key === 'places', b = state.book;
    const list = main ? shownPlaces() : chapterPlaces(key.slice(8));
    return {
      places:list.map((p, i) => ({id:p.id, n:i + 1, name:p.name, lat:p.lat, lon:p.lon, sticker:p.sticker || ''})),
      style:b.mapStyle, marker:b.marker, line:b.mapLine, sticker:stickerArtOf,
      results:main ? search.results.map((x, i) => ({id:'r' + i, lat:x.lat, lon:x.lon, name:x.name})) : [],
      selectedId:main ? selectedId : null,
      us:main && here ? {lat:here.lat, lon:here.lon, accuracy:here.accuracy} : null,
      placing:main && placing ? {label:placing.id ? `נגעו במפה כדי לסמן את ״${(state.places.find(x => x.id === placing.id) || {}).name || 'המקום'}״` : 'נגעו במפה במקום שרוצים לשמור'} : null
    };
  }
  const palette = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.5-2.2-.6-1.4.3-2.8 1.8-2.8H18a3 3 0 0 0 3-3c0-5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7" r="1.2"/></svg>';
  function mountMaps() {
    if (!MapKit || !currentSpread) return;
    currentSpread.querySelectorAll('.dt-map[data-map]').forEach(slot => {
      const key = slot.dataset.map, main = key === 'places', chapter = main ? null : chapterById(key.slice(8));
      if (!main && !chapter) return;
      MapKit.create(slot, main ? {
        key, label:'מפת המקומות שלנו', data:() => mapData(key),
        onPin:id => select(id, {fromMap:true}), onTap:placeAt, onCancelPlacing:cancelPlacing, onMove:movePlace,
        controls:[{label:'המקום שלנו עכשיו', svg:icons.locate, onClick:() => locateOnce(), pressed:() => !!here}, {label:'עיצוב המפה', svg:palette, onClick:() => mapDesignDialog()}]
      } : {
        key, label:`המפה שפותחת את הפרק ${chapter.title}. גוררים ומקרבים כדי לבחור מה ייכנס לעמוד.`, data:() => mapData(key), view:chapter.view,
        onPin:id => placeDialog(id),
        // the framing the family chose is kept with the chapter, and the printed book uses it
        onUserMove:(view, size) => { chapter.view = {cx:view.cx, cy:view.cy, zoom:view.zoom, w:size.w}; save(); paintOpenerNote(); },
        onFit:() => { delete chapter.view; save(); paintOpenerNote(); },
        controls:[{label:'עיצוב המפה', svg:palette, onClick:() => mapDesignDialog()}]
      });
    });
  }

  /* ── selection: one highlight shared by the list rows, the search results and the map ── */
  const lookup = id => state.places.find(x => x.id === id) || (/^r\d+$/.test(id) ? search.results[Number(id.slice(1))] : null);
  function select(id, {fromMap = false} = {}) {
    if (id === 'us') return;
    selectedId = selectedId === id && fromMap ? null : id;
    const rows = [...root.querySelectorAll('[data-stop],[data-result]')];
    rows.forEach(el => {
      const mine = el.dataset.stop || el.dataset.result;
      el.classList.toggle('selected', mine === selectedId);
      const tools = el.querySelector('.dt-stop-tools');
      if (tools) tools.hidden = mine !== selectedId;
    });
    const item = selectedId && lookup(selectedId);
    if (item && Geo.placed(item)) {
      if (!fromMap) mapInstances().forEach(m => m.reveal(item.lat, item.lon));
      else rows.find(el => (el.dataset.stop || el.dataset.result) === selectedId)?.scrollIntoView({block:'nearest', behavior:reduced.matches ? 'auto' : 'smooth'});
    }
    invalidateMaps();
  }

  /* ── saving places ── */
  function addPlace(info) {
    const p = {id:uid(), name:String(info.name || 'מקום').slice(0, 150), note:String(info.note || '').slice(0, 300), chapter:validChapter(info.chapter || state.albumDay)};
    if (Geo.placed(info)) { p.lat = info.lat; p.lon = info.lon; }
    state.places.push(p);
    save(); rerender();
    return p;
  }
  function removePlace(id) {
    const i = state.places.findIndex(x => x.id === id);
    if (i < 0) return null;
    const [p] = state.places.splice(i, 1);
    if (selectedId === id) selectedId = null;
    save(); rerender();
    return p;
  }
  function movePlace(id, lat, lon, final) {                  // a pin dragged on the map
    const p = state.places.find(x => x.id === id);
    if (!p) return;
    p.lat = lat; p.lon = lon;
    invalidateMaps();
    if (final) { save(); announce(`״${p.name}״ הוזז במפה`); }
  }
  function startPlacing(id) {
    placing = {id};
    closeDialog();
    const target = id && state.places.find(x => x.id === id);
    if (target && Geo.placed(target)) mapInstances().forEach(m => m.reveal(target.lat, target.lon));
    invalidateMaps();
    announce(id ? 'נגעו במפה במקום הנכון' : 'נגעו במפה במקום שרוצים לשמור');
  }
  function cancelPlacing() { placing = null; invalidateMaps(); }
  async function placeAt(lat, lon) {
    if (!placing) return;
    const {id} = placing;
    placing = null;
    if (id) {
      const p = state.places.find(x => x.id === id);
      if (!p) return;
      p.lat = lat; p.lon = lon; selectedId = id;
      save(); rerender(); announce(`״${p.name}״ סומן במפה`);
      return;
    }
    const p = addPlace({name:'מקום חדש', lat, lon});
    selectedId = p.id;
    rerender();
    announce('המקום נשמר. אפשר לתת לו שם.');
    nameFromMap(p);
  }
  /* A place saved from the map (or from "where we are now") gets the name the map knows for it, if it still has its first name. */
  async function nameFromMap(p) {
    const first = p.name;
    try {
      const name = await Geo.reverse(p.lat, p.lon);
      const now = state.places.find(x => x.id === p.id);
      if (name && now && now.name === first) { now.name = name.slice(0, 150); save(); rerender(); }
    } catch { /* the name stays editable */ }
  }
  function placeDialog(id) {
    const p = state.places.find(x => x.id === id);
    if (!p) return;
    openDialog(`<h2>עריכת מקום</h2>
      <form data-form="place" data-place="${p.id}">
        <label class="dt-field"><span>שם המקום</span><input type="text" name="name" value="${esc(p.name)}" required maxlength="150"></label>
        <label class="dt-field"><span>מה היה שם?</span><input type="text" name="note" value="${esc(p.note)}" maxlength="300" placeholder="למשל: הכי טעים בטיול"></label>
        <label class="dt-field"><span>באיזה פרק?</span>${selectChapter(p.chapter, 'name="chapter"')}</label>
        <fieldset class="dt-field"><legend>הסימון של המקום במפה</legend>
          <div class="dt-sticker-marks" role="radiogroup">
            <label><input type="radio" name="sticker" value="" ${p.sticker ? '' : 'checked'}><span class="dt-mark-plain">${esc(markerName())}<small>כמו כל המקומות</small></span></label>
            ${stickerCatalog.map(s => `<label title="${esc(s.label)}"><input type="radio" name="sticker" value="${s.id}" ${p.sticker === s.id ? 'checked' : ''} aria-label="מדבקה: ${esc(s.label)}"><span class="dt-mark-sticker">${stickerEl(s, false)}</span></label>`).join('')}
          </div></fieldset>
        <p class="dt-small">${Geo.placed(p) ? 'המקום מסומן במפה. אחרי שבוחרים בו אפשר גם לגרור אותו במפה.' : 'המקום עוד לא סומן במפה.'}</p>
        <div class="dt-controls"><button class="dt-button accent" type="submit">שמירה</button>${button(Geo.placed(p) ? 'הזזה במפה' : 'סימון במפה', 'placeput:' + p.id, 'secondary')}</div>
        <div class="dt-controls">${button('הסרת המקום', 'placeremove:' + p.id, 'secondary')}${button('ביטול', 'close', 'secondary')}</div></form>`);
  }

  /* ── place search (one request per tap) ── */
  async function runSearch(q) {
    if (searchCtl) searchCtl.abort();
    const ctl = searchCtl = new AbortController();
    search = {q, status:'busy', results:[]}; selectedId = null;
    rerender();
    try {
      const pts = orderedPlaces().filter(Geo.placed);
      const results = await Geo.search(q, {near:here || pts[pts.length - 1] || null, signal:ctl.signal});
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

  /* ── "where we are now": one reading of the phone's location, to save it as a place. Nothing follows us; the
     reading stays in memory only, and leaves the phone only as the point a search or a place name is asked about. ── */
  const nativeLocation = () => { try { const app = nativeApp(); return app && app.locationStatus ? JSON.parse(app.locationStatus()) : null; } catch { return null; } };
  const roundAccuracy = a => a < 100 ? Math.max(5, Math.round(a / 10) * 10) : Math.round(a / 50) * 50;
  function locateOnce() {
    if (hereState === 'busy') return;
    if (!navigator.geolocation) { hereState = 'unsupported'; paintHere(); return; }
    const phone = nativeLocation();
    if (phone && phone.enabled === false) { hereState = 'off'; paintHere(); return; }
    const job = ++hereJob;
    hereState = 'busy'; paintHere();
    navigator.geolocation.getCurrentPosition(pos => {
      if (job !== hereJob) return;
      const c = pos.coords;
      here = {lat:c.latitude, lon:c.longitude, accuracy:c.accuracy || 0, at:Date.now()};
      hereState = '';
      mapInstances().forEach(m => m.focus(here.lat, here.lon, Math.max(13, Math.min(16, m.view ? m.view.zoom : 14))));
      invalidateMaps(); paintHere();
      announce('מצאנו איפה אנחנו. אפשר לשמור את המקום.');
    }, err => {
      if (job !== hereJob) return;
      const phoneNow = nativeLocation();
      hereState = err.code === 1 ? 'denied' : phoneNow && phoneNow.enabled === false ? 'off' : err.code === 3 ? 'timeout' : 'unavailable';
      paintHere();
    }, {enableHighAccuracy:true, timeout:25000, maximumAge:60000});
  }
  function forgetHere() { hereJob++; here = null; hereState = ''; invalidateMaps(); paintHere(); }
  function saveHere() {
    if (!here) return;
    const p = addPlace({name:'כאן', note:'', lat:here.lat, lon:here.lon});
    selectedId = p.id;
    here = null; hereState = '';
    rerender();
    announce('המקום נשמר בפרק ״' + chapterTitle(p.chapter) + '״');
    nameFromMap(p);
  }
  function hereHTML() {
    const app = nativeApp();
    if (here) return `<div class="dt-live on"><p><b>מצאנו איפה אנחנו</b> <span class="dt-small">בדיוק של כ־${Geo.km(roundAccuracy(here.accuracy))}</span></p><div class="dt-controls">${button('לשמור כמקום בפרק', 'heresave', 'accent')}${button('הסתרה', 'herehide', 'secondary')}</div></div>`;
    if (hereState === 'busy') return `<div class="dt-live wait"><p role="status">מאתרים את המקום שלנו…${app ? ' בפעם הראשונה הטלפון ישאל אם לאשר.' : ''}</p></div>`;
    if (hereState === 'denied') return `<div class="dt-live err"><p><b>אין אישור למיקום.</b> ${app ? 'אפשר לאשר בהגדרות האפליקציה: הרשאות ← מיקום ← לאשר בזמן השימוש.' : 'אפשר לאשר מיקום בהגדרות האתר בדפדפן.'}</p><div class="dt-controls">${app && app.openAppSettings ? button('פתיחת ההגדרות', 'opensettings', 'secondary') : ''}${button('לנסות שוב', 'locate', 'secondary')}</div></div>`;
    if (hereState === 'off') return `<div class="dt-live err"><p><b>המיקום כבוי בטלפון.</b> צריך להדליק אותו כדי לדעת איפה אנחנו.</p><div class="dt-controls">${app && app.openLocationSettings ? button('הדלקת המיקום', 'openlocation', 'secondary') : ''}${button('לנסות שוב', 'locate', 'secondary')}</div></div>`;
    if (hereState === 'unsupported') return '<div class="dt-live err"><p>המכשיר הזה לא מאפשר לאתר מיקום.</p></div>';
    if (hereState === 'timeout' || hereState === 'unavailable') return `<div class="dt-live err"><p>לא הצלחנו לקבל מיקום כרגע. בשטח פתוח זה מהיר יותר.</p><div class="dt-controls">${button('לנסות שוב', 'locate', 'secondary')}</div></div>`;
    return `<div class="dt-live"><div class="dt-controls">${button('המקום שלנו עכשיו', 'locate', 'secondary')}</div><p class="dt-small">מוצאים פעם אחת איפה אנחנו, כדי לשמור את המקום בספר. המיקום לא נשמר אם לא שומרים, ואף אחד לא עוקב.</p></div>`;
  }
  /* Repaint the "where we are" block only when its words changed, and keep the keyboard focus where it was. */
  function paintHere() {
    const html = hereHTML();
    root.querySelectorAll('[data-here]').forEach(el => {
      if (el._html === html) return;
      const focused = el.contains(document.activeElement) ? document.activeElement.dataset.action : null;
      el.innerHTML = html; el._html = html;
      if (focused) el.querySelector(`[data-action="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
    });
  }

  /* ───────────── How the maps look: the style of the map, the markers, the line between the places ───────────── */
  const styleName = () => (MapKit?.STYLES.find(x => x.id === state.book.mapStyle) || {name:'וינטג׳'}).name;
  const markerName = () => (MapKit?.MARKERS.find(x => x.id === state.book.marker) || {name:'סיכות'}).name;
  const looksCache = new Map();
  function mapDesignMarkup() {
    const b = state.book;
    if (!MapKit) return '<h2>עיצוב המפה</h2><p>המפה לא נטענה במכשיר הזה.</p>';
    return `<h2>עיצוב המפה</h2><p class="dt-small">איך המפות ייראו כאן ובספר המודפס: מפת המקומות, והמפה שפותחת כל פרק.</p>
      <h3 class="dt-dialog-sub">סגנון המפה</h3>
      <div class="dt-look-grid" role="radiogroup" aria-label="סגנון המפה">${MapKit.STYLES.map(st => `<button type="button" class="dt-look-card" role="radio" aria-checked="${b.mapStyle === st.id}" data-action="mapstyle:${st.id}">
        <span class="dt-look-pic" data-look="${st.id}" style="background-color:${st.land}"></span><strong>${st.name}</strong></button>`).join('')}</div>
      <h3 class="dt-dialog-sub">איך מסמנים מקום</h3>
      <div class="dt-look-grid dt-marker-grid" role="radiogroup" aria-label="סימון המקומות">${MapKit.MARKERS.map(m => `<button type="button" class="dt-look-card" role="radio" aria-checked="${b.marker === m.id}" data-action="mapmarker:${m.id}">
        <canvas class="dt-marker-pic" data-marker="${m.id}" width="168" height="120" aria-hidden="true"></canvas><strong>${m.name}</strong></button>`).join('')}</div>
      <p class="dt-small">מקום אחד יכול לקבל מדבקה במקום סימון: בעריכת המקום, ב״הסימון של המקום במפה״.</p>
      <label class="dt-preference"><input type="checkbox" data-mapline ${b.mapLine ? 'checked' : ''}>קו מקווקו בין המקומות, לפי סדר המסע</label>
      <label class="dt-preference"><input type="checkbox" data-auto="openers" ${state.auto.openers ? 'checked' : ''}>מפה בפתיחת כל פרק, באלבום ובספר</label>
      <div class="dt-controls">${button('סיום', 'close', 'accent')}</div>`;
  }
  function mapDesignDialog() { openDialog(`<div data-mapdesign>${mapDesignMarkup()}</div>`); paintLooks(); }
  /* The previews: each map style drawn with the book's own places (or the north of the country, before there are any). */
  function paintLooks() {
    const host = $('dt-overlay').querySelector('[data-mapdesign]');
    if (!host || !MapKit) return;
    const b = state.book, data = {...mapData('places'), results:[], selectedId:null, us:null, placing:null};
    if (!data.places.some(Geo.placed)) data.focus = [[32.95, 35.2], [32.6, 35.6]];
    const sig = JSON.stringify([data.places.map(p => [p.lat, p.lon, p.sticker]), b.marker, b.mapLine]);
    host.querySelectorAll('[data-look]').forEach(el => {
      const id = el.dataset.look, key = id + '|' + sig, got = looksCache.get(key);
      if (got) { el.style.backgroundImage = `url(${got})`; return; }
      MapKit.snapshot({data:{...data, style:id}, width:168, height:112, dpr:2, waitMs:4000, names:false, furniture:false}).then(c => {
        let url = '';
        try { url = c.toDataURL('image/jpeg', .82); } catch { /* no picture */ }
        if (!url) return;
        looksCache.set(key, url);
        if (el.isConnected) el.style.backgroundImage = `url(${url})`;
      }).catch(() => {});
    });
    const look = MapKit.STYLES.find(x => x.id === b.mapStyle) || MapKit.STYLES[0];
    host.querySelectorAll('canvas[data-marker]').forEach(cv => {
      const ctx = cv.getContext('2d');
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.fillStyle = look.land; ctx.fillRect(0, 0, 84, 60);
      ctx.save(); ctx.strokeStyle = look.accent; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.setLineDash([1.5, 7]);
      ctx.beginPath(); ctx.moveTo(4, 56); ctx.quadraticCurveTo(26, 50, 42, 46); ctx.stroke(); ctx.restore();
      MapKit.marker(ctx, {kind:cv.dataset.marker, style:b.mapStyle, x:42, y:cv.dataset.marker === 'dots' || cv.dataset.marker === 'stamps' ? 34 : 50, n:1});
    });
  }
  function repaintMapDesign() {
    const host = $('dt-overlay').querySelector('[data-mapdesign]');
    if (!host) return;
    host.querySelectorAll('[data-action^="mapstyle:"]').forEach(el => el.setAttribute('aria-checked', String(el.dataset.action === 'mapstyle:' + state.book.mapStyle)));
    host.querySelectorAll('[data-action^="mapmarker:"]').forEach(el => el.setAttribute('aria-checked', String(el.dataset.action === 'mapmarker:' + state.book.marker)));
    paintLooks();
  }
  function setMapLook(kind, id) {
    const b = state.book;
    if (kind === 'style' && MAP_STYLES.includes(id)) b.mapStyle = id;
    else if (kind === 'marker' && MARKERS.includes(id)) b.marker = id;
    else return;
    save(); invalidateMaps(); repaintMapDesign();
    if (kind === 'style') looksCache.clear();
    announce(kind === 'style' ? `המפות בסגנון ${styleName()}` : `המקומות מסומנים ב${markerName()}`);
  }

  /* ───────────── The map that opens a chapter in the album ───────────── */
  const openerOn = () => !!state.auto.openers;
  function openOpener() {
    albumOpener = true; boardSel = null; refresh();
    announce('המפה שפותחת את הפרק');
    currentSpread.querySelector('[data-action="openerleave"]')?.focus({preventScroll:true});
  }
  const openerHint = c => c.view ? 'המסגור שבחרתם נשמר, וכך המפה תודפס בספר.' : 'גוררים ומקרבים את המפה כדי לבחור מה ייכנס לעמוד. כך היא תודפס בספר.';
  function paintOpenerNote() {
    root.querySelectorAll('[data-opener-note]').forEach(el => { const c = chapterById(el.dataset.openerNote); if (c) el.textContent = openerHint(c); });
    root.querySelectorAll('[data-opener-reset]').forEach(el => { el.hidden = !chapterById(el.dataset.openerReset)?.view; });
  }
  function openerPage(n, day) {
    const ch = chapterById(day), at = state.chapters.indexOf(ch), list = chapterPlaces(day), onMap = list.filter(Geo.placed);
    const count = dayBoard(day).pages.length;
    return wrap(n, eyebrow('CHAPTER ' + String(at + 1).padStart(2, '0') + ' · WHERE WE WERE') +
      `<h2>${esc(ch.sub || ch.title)}</h2>
       <div class="dt-controls dt-board-bar">${selectChapter(day, 'data-album-day aria-label="פרק באלבום"')}${button('עיצוב המפה', 'mapdesign', 'accent')}</div>
       <div class="dt-page-content dt-board-content"><div class="dt-board-layout">
         <div class="dt-opener">
           ${onMap.length ? mapSlot('chapter:' + day, 'dt-map-opener') : `<div class="dt-opener-empty"><p>עוד אין בפרק הזה מקומות במפה.</p><p class="dt-small">מקום שתשמרו בפרק ״${esc(ch.title)}״ יופיע כאן, על המפה שפותחת אותו.</p>${button('להוסיף מקום', 'openerplaces', 'secondary')}</div>`}
           <div class="dt-opener-title"><span>פרק ${at + 1}</span><strong>${esc(ch.title)}</strong>${ch.date ? `<em>${esc(dateText(ch.date))}</em>` : ''}</div>
         </div>
         <div class="dt-board-tools">
           <div class="dt-pager" role="group" aria-label="העמודים של הפרק ${esc(ch.title)}">
             <button type="button" class="dt-pager-turn" disabled aria-label="העמוד הקודם">${PAGER_ARROW.prev}</button>
             <span class="dt-pager-now">המפה שפותחת את הפרק<small>${count === 1 ? 'ועוד עמוד אחד באלבום' : `ועוד ${count} עמודים באלבום`}</small></span>
             <button type="button" class="dt-pager-turn" data-action="openerleave" aria-label="לעמוד הראשון של הפרק">${PAGER_ARROW.next}</button>
           </div>
           ${list.length ? `<ol class="dt-opener-list">${list.map(p => `<li><button type="button" data-action="placeedit:${p.id}"><span>${esc(p.name)}</span>${Geo.placed(p) ? '' : '<small>עוד לא במפה</small>'}</button></li>`).join('')}</ol>` : ''}
           <div class="dt-page-tools" role="group" aria-label="המפה">${button('המקומות של הפרק', 'openerplaces', 'secondary')}<button type="button" class="dt-button secondary" data-action="openerfit" data-opener-reset="${esc(day)}"${ch.view ? '' : ' hidden'}>חזרה למסגור האוטומטי</button></div>
           ${onMap.length ? `<p class="dt-small dt-hint" data-opener-note="${esc(day)}">${openerHint(ch)}</p>` : ''}
         </div></div></div>`, '', 'MEMORIES / ' + ch.title);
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
  /* What is kept on the device for a picture (the in-memory copy adds its address and whether it was kept). Every
     record says which book it belongs to (none: the first book) and what it is: an album photo, or a dish's picture. */
  const photoRecord = p => ({id:p.id, book:p.book || BOOK_ID, kind:p.kind || 'photo', day:p.day, file:p.file, name:p.name, w:p.w, h:p.h, added:p.added,
    ...(p.taken ? {taken:p.taken} : {}), ...(Number.isFinite(p.q) ? {q:p.q} : {}), ...(p.dh ? {dh:p.dh} : {})});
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
      for (const rec of data.filter(r => r.file && !(r.w > 0 && r.h > 0) && (r.book || FIRST_BOOK) === BOOK_ID)) {
        const size = await photoSize(rec.file);
        if (size) { rec.w = size.w; rec.h = size.h; photoWrite('put', rec).catch(() => {}); }
      }
      const mine = data.filter(r => r.file && (r.book || FIRST_BOOK) === BOOK_ID);
      photos = mine.filter(r => (r.kind || 'photo') === 'photo').map(p => ({...p, persisted:true, url:URL.createObjectURL(p.file)}));
      mine.filter(r => r.kind === 'dish' || r.kind === 'cover').forEach(r => media.set(r.id, {url:URL.createObjectURL(r.file), w:r.w, h:r.h, kind:r.kind, added:r.added}));
      photosReady = true;
      if (busy) layoutDirty = true; else refresh();
    } catch { photosReady = true; /* no IndexedDB here: photos stay session-only */ }
    pullNativePhotos();
  }
  /* Every photo is redrawn once when it arrives: upright (the camera's turn applied), at most 2400 px on its long side,
     as a JPEG without the camera's hidden details, so the location a phone writes into a photo never enters the book.
     That keeps the album quick and the booklet small. */
  const PHOTO_EDGE = 2400;
  const isHeic = f => /hei[cf]/i.test(f.type || '') || /\.(heic|heif)$/i.test(f.name || '');

  /* ── when a photo was taken ──
     A camera writes the moment into its JPEG (EXIF DateTimeOriginal). It is read from the first 256 KB of the file
     before the photo is redrawn without its hidden details: the day and the hour are kept, never the place.
     "2026:12:05 14:03:22" becomes "2026-12-05T14:03:22", the camera's own clock, as the family lived that day. */
  function cleanTaken(s) {
    const m = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(s || '').trim());
    if (!m) return '';
    const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
    if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return '';
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  }
  const localNow = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  function takenFromJpeg(v) {
    if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return '';
    for (let o = 2; o + 4 <= v.byteLength;) {
      const marker = v.getUint16(o);
      if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA || marker === 0xFFD9) return '';   // the picture itself begins: no note before it
      if (marker === 0xFF01 || (marker >= 0xFFD0 && marker <= 0xFFD7)) { o += 2; continue; }   // markers without a length
      const len = v.getUint16(o + 2);
      if (len < 2) return '';
      if (marker === 0xFFE1 && len >= 16 && v.getUint32(o + 4) === 0x45786966 && v.getUint16(o + 8) === 0) return takenFromTiff(v, o + 10, Math.min(v.byteLength, o + 2 + len));
      o += 2 + len;
    }
    return '';
  }
  function takenFromTiff(v, t, end) {
    if (t + 8 > end) return '';
    const le = v.getUint16(t) === 0x4949;
    if (!le && v.getUint16(t) !== 0x4D4D) return '';
    const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
    if (u16(t + 2) !== 42) return '';
    const dir = (offset, want) => {               // the wanted entries of one directory
      const out = {}, at = t + offset;
      if (at + 2 > end) return out;
      for (let i = 0, n = u16(at); i < n; i++) {
        const e = at + 2 + i * 12;
        if (e + 12 > end) break;
        if (want.includes(u16(e))) out[u16(e)] = {type:u16(e + 2), count:u32(e + 4), value:u32(e + 8)};
      }
      return out;
    };
    const text = x => {
      if (!x || x.type !== 2 || x.count < 19 || x.count > 64 || t + x.value + 19 > end) return '';
      let s = '';
      for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(t + x.value + i));
      return s;
    };
    const ifd0 = dir(u32(t + 4), [0x0132, 0x8769]);
    const exif = ifd0[0x8769] ? dir(ifd0[0x8769].value, [0x9003, 0x9004]) : {};
    return cleanTaken(text(exif[0x9003])) || cleanTaken(text(exif[0x9004])) || cleanTaken(text(ifd0[0x0132]));
  }
  async function exifTaken(file) {
    try { return takenFromJpeg(new DataView(await file.slice(0, 256 * 1024).arrayBuffer())); } catch { return ''; }
  }

  /* Two small notes for the automatic choice, made once when a photo arrives, from a copy at most 400 px wide:
     q   how good it looks, 0..1: sharp (fine edges), well lit (neither dark nor burnt out) and not flat;
     dh  its fingerprint, a 64-bit difference hash of 9 x 8 grey cells, so near-identical shots of a moment are found. */
  function photoNotes(source, w, h) {
    try {
      const s = Math.min(1, 400 / Math.max(w, h)), cw = Math.max(9, Math.round(w * s)), ch = Math.max(8, Math.round(h * s));
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      const x = c.getContext('2d', {willReadFrequently:true});
      x.imageSmoothingQuality = 'high';
      x.drawImage(source, 0, 0, cw, ch);
      const d = x.getImageData(0, 0, cw, ch).data, n = cw * ch, g = new Float32Array(n);
      c.width = c.height = 0;
      let sum = 0, sum2 = 0, clip = 0;
      for (let i = 0; i < n; i++) {
        const v = (d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114) / 255;
        g[i] = v; sum += v; sum2 += v * v;
        if (v < .02 || v > .98) clip++;
      }
      const mean = sum / n, sd = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
      let l1 = 0, l2 = 0, m = 0;
      for (let y = 1; y < ch - 1; y++) for (let i = y * cw + 1, e = y * cw + cw - 1; i < e; i++) {
        const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - cw] - g[i + cw];
        l1 += l; l2 += l * l; m++;
      }
      const edges = m ? Math.max(0, l2 / m - (l1 / m) ** 2) * 65025 : 0;
      const sharp = clamp(Math.log10(edges + 1) / 3, 0, 1);
      const light = (1 - Math.min(1, Math.abs(mean - .5) * 2) ** 2) * (1 - Math.min(1, clip / n * 2));
      const depth = clamp(sd / .22, 0, 1);
      const cells = [];
      for (let row = 0; row < 8; row++) for (let col = 0; col < 9; col++) {
        const x0 = Math.floor(col * cw / 9), x1 = Math.max(x0 + 1, Math.floor((col + 1) * cw / 9));
        const y0 = Math.floor(row * ch / 8), y1 = Math.max(y0 + 1, Math.floor((row + 1) * ch / 8));
        let t = 0;
        for (let y = y0; y < y1; y++) for (let i = y * cw + x0; i < y * cw + x1; i++) t += g[i];
        cells.push(t / ((x1 - x0) * (y1 - y0)));
      }
      let dh = '';
      for (let row = 0; row < 8; row++) {
        let byte = 0;
        for (let col = 0; col < 8; col++) byte = byte << 1 | (cells[row * 9 + col] > cells[row * 9 + col + 1] ? 1 : 0);
        dh += byte.toString(16).padStart(2, '0');
      }
      return {q:Math.round((.55 * sharp + .25 * light + .2 * depth) * 1000) / 1000, dh};
    } catch { return {}; }
  }
  /* The same notes for a photo the phone prepared (it arrives as a file, not as a drawing). */
  async function blobNotes(blob, w, h) {
    try {
      const s = w > 0 && h > 0 ? Math.min(1, 400 / Math.max(w, h)) : 0;
      const bmp = await createImageBitmap(blob, s ? {resizeWidth:Math.max(9, Math.round(w * s)), resizeHeight:Math.max(8, Math.round(h * s)), resizeQuality:'high'} : {});
      try { return photoNotes(bmp, bmp.width, bmp.height); } finally { bmp.close(); }
    } catch { return {}; }
  }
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
      const notes = photoNotes(canvas, w, h);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .86));
      canvas.width = canvas.height = 0;
      if (!blob) throw new Error('encode failed');
      return {blob, w, h, ...notes};
    } finally { URL.revokeObjectURL(url); }
  }
  /* Keeps one photo: on the device (IndexedDB) when possible, otherwise for this visit only. A photo of a batch still
     arriving waits off the pages until the whole batch is in (settlePhotos), so the automatic choice sees all of it. */
  let askedPersist = false;
  async function addPhoto({id, day, blob, name, w, h, taken, q, dh}) {
    const p = {id, book:BOOK_ID, kind:'photo', day, file:blob, name:name || 'photo.jpg', w, h, added:Date.now(), taken:taken || '', q, dh};
    let persisted = true;
    try { await photoWrite('put', photoRecord(p)); } catch { persisted = false; }
    if (persisted && !askedPersist && navigator.storage && navigator.storage.persist) { askedPersist = true; navigator.storage.persist().catch(() => {}); }
    const kept = {...p, url:URL.createObjectURL(blob), persisted, arriving:true};
    photos.push(kept);
    return kept;
  }
  function photoStatus(text) {
    document.querySelectorAll('[data-photo-status]').forEach(el => { el.textContent = text; });
  }
  const photoCountText = n => n === 1 ? 'תמונה אחת נוספה' : `${n} תמונות נוספו`;

  /* ── the chapter of a photo: the day it was taken ──
     When the book works by dates, a photo goes to the chapter of the day it was taken, and a day of the trip that has
     no chapter yet gets one, in its place in the calendar. A book with no dated chapter dates its only chapter by its
     first photos, as long as it is still the "first day" the book was born with. Photos without a date, photos from a
     month or more away from the trip, and books of themed chapters keep the chapter the family chose. */
  const daysApart = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
  const sortsByDate = () => state.auto.chapters === 'date' && (state.chapters.some(c => c.date) || (state.chapters.length === 1 && state.chapters[0].title === dayTitle(0)));
  /* `dates` are those of the whole batch: before the book has a dated chapter, the trip is where most of them are (an
     old photo picked by the way must not date the first chapter). */
  function datePlan(fallback, dates = []) {
    const days = dates.map(t => String(t || '').slice(0, 10)).filter(Boolean).sort(), middle = days[Math.floor(days.length / 2)] || '';
    const plan = {made:0, undated:0, dated:0, to(taken) {
      const date = String(taken || '').slice(0, 10);
      if (!sortsByDate()) return fallback;
      if (!date) { plan.undated++; return fallback; }
      const hit = state.chapters.find(c => c.date === date);
      if (hit) { plan.dated++; return hit.id; }
      const dated = state.chapters.filter(c => c.date);
      if (!dated.length) {
        if (middle && Math.abs(daysApart(middle, date)) > 31) return fallback;
        const only = state.chapters[0]; only.date = date; plan.dated++; return only.id;
      }
      const near = dated.some(c => Math.abs(daysApart(c.date, date)) <= 31);
      if (!near || state.chapters.length >= 62) return fallback;
      // days are counted from the trip's "first day" (else its earliest dated chapter); a day before it is named by its date
      const first = (dated.find(c => c.title === dayTitle(0)) || dated.reduce((m, c) => c.date < m.date ? c : m)).date, i = daysApart(first, date);
      const title = i > 0 && !state.chapters.some(c => c.title === dayTitle(i)) ? dayTitle(i) : dateText(date);
      const fresh = {id:uid(), title, sub:'', date}, at = state.chapters.findIndex(c => c.date && c.date > date);
      if (at < 0) state.chapters.push(fresh); else state.chapters.splice(at, 0, fresh);
      plan.made++; plan.dated++;
      return fresh.id;
    }};
    return plan;
  }
  /* A batch is in: each of its photos finds its pages now (the automatic choice included), so what happened can be
     told at once, and gone over when the choice left photos in the tray. */
  function settlePhotos(batch) {
    batch.forEach(p => { delete p.arriving; });
    boardPicks.clear();
    const days = state.chapters.map(c => c.id).filter(id => batch.some(p => p.day === id));
    days.forEach(day => syncBoard(day));
    return {days, left:days.flatMap(day => boardPicks.get(day) || [])};
  }
  function photosArrived({batch = [], days = [], left = [], plan = null, fallback = '', temporary = false, notes = []}) {
    const added = batch.length;
    let text = 'לא נוספו תמונות';
    if (added) {
      text = photoCountText(added);
      if (days.length === 1) text += ` לפרק ״${chapterTitle(days[0])}״`;
      else if (days.length > 1) text += ` ל־${days.length} פרקים, לפי יום הצילום`;
      if (plan?.made) text += plan.made === 1 ? ' · נפתח פרק חדש' : ` · נפתחו ${plan.made} פרקים חדשים`;
      if (plan?.undated && plan.dated) text += ` · ${plan.undated === 1 ? 'תמונה אחת בלי תאריך צילום נכנסה' : plan.undated + ' תמונות בלי תאריך צילום נכנסו'} לפרק ״${chapterTitle(fallback)}״`;
      if (left.length) text += ` · ${added - left.length} בעמודים, ${left.length} במגש`;
      if (temporary) text += ' · זמניות עד סגירת הדף';
    }
    text += notes.map(x => ' · ' + x).join('');
    if (plan?.made) save();
    if (busy) layoutDirty = true; else refresh();
    photoStatus(text);
    announce(text);
    if (added && !$('dt-overlay').hidden && $('dt-overlay').querySelector('[data-photo-dialog]')) closeDialog();
    if (left.length) reviewDialog(batch.map(p => p.id));
  }
  /* The browser's way: files from the photo picker or the camera. The dates come first (they are quick to read), so the
     batch is kept in the order it was taken and new chapters open in calendar order. */
  async function importPhotos(files, day, shot = false) {
    const list = files.filter(f => f && f.size);
    const dated = [];
    for (const file of list) dated.push({file, taken:(await exifTaken(file)) || (shot ? localNow() : '')});
    const plan = aimedAt(day) ? null : datePlan(day, dated.map(x => x.taken));
    dated.sort((a, b) => (a.taken || '~') < (b.taken || '~') ? -1 : (a.taken || '~') > (b.taken || '~') ? 1 : 0);
    const batch = [];
    let temporary = false, heic = 0, broken = 0, huge = 0;
    try {
      for (const [i, {file, taken}] of dated.entries()) {
        photoStatus(list.length > 1 ? `מכינים את התמונות… ${i + 1} מתוך ${list.length}` : 'מכינים את התמונה…');
        if (file.size > 60 * 1024 * 1024) { huge++; continue; }
        try {
          const {blob, w, h, q, dh} = await normalizePhoto(file);
          const p = await addPhoto({id:uid(), day:plan ? plan.to(taken) : day, blob, name:file.name, w, h, taken, q, dh});
          if (!p.persisted) temporary = true;
          batch.push(p);
        } catch { if (isHeic(file)) heic++; else broken++; }
      }
    } finally {
      const {days, left} = settlePhotos(batch);
      const notes = [];
      if (heic) notes.push(heic === 1 ? 'תמונת HEIC אחת לא נפתחת בדפדפן הזה (באפליקציה היא כן נפתחת)' : `${heic} תמונות HEIC לא נפתחות בדפדפן הזה (באפליקציה הן כן נפתחות)`);
      if (broken) notes.push(broken === 1 ? 'קובץ אחד לא נפתח כתמונה' : `${broken} קבצים לא נפתחו כתמונה`);
      if (huge) notes.push(huge === 1 ? 'קובץ אחד גדול מדי' : `${huge} קבצים גדולים מדי`);
      photosArrived({batch, days, left, plan, fallback:day, temporary, notes});
    }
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
    let temporary = false, failed = 0, dish = null, fallback = validChapter(state.albumDay);
    const batch = [], plans = new Map();
    try {
      do {
        nativeAgain = false;
        let pending = {items:[]};
        try { pending = JSON.parse(app.pendingPhotos()) || pending; } catch { /* nothing waiting */ }
        // in the order they were taken, so a batch opens its new chapters in calendar order
        const items = (Array.isArray(pending.items) ? pending.items : []).filter(item => item && /^[\w-]{1,64}$/.test(item.id) && !nativeSeen.has(item.id))
          .map(item => ({...item, taken:cleanTaken(item.taken)}))
          .sort((a, b) => (a.taken || '~') < (b.taken || '~') ? -1 : (a.taken || '~') > (b.taken || '~') ? 1 : 0);
        for (const item of items) {
          nativeSeen.add(item.id);
          const id = 'n-' + item.id;
          if (photos.some(p => p.id === id && p.persisted)) { app.ackPhoto(item.id); continue; }
          try {
            const res = await fetch('/__incoming/' + item.id + '.jpg', {cache:'no-store'});
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const blob = await res.blob();
            const forDish = /^dish:/.test(String(item.day)) && dishById(String(item.day).slice(5));
            if (forDish) {                               // a picture of a dish, not an album photo
              await setDishPicture(forDish, {kind:'photo'}, blob, {w:item.w, h:item.h});
              app.ackPhoto(item.id); dish = forDish;
              continue;
            }
            const chosen = chapterById(item.day) ? item.day : validChapter(state.albumDay);
            if (!plans.has(chosen)) plans.set(chosen, aimedAt(chosen) ? null : datePlan(chosen, items.map(x => x.taken)));
            const plan = plans.get(chosen), notes = await blobNotes(blob, item.w, item.h);
            const p = await addPhoto({id, day:plan ? plan.to(item.taken) : chosen, blob, name:item.name, w:item.w, h:item.h, taken:item.taken, ...notes});
            if (p.persisted) app.ackPhoto(item.id); else temporary = true;   // not stored here: the phone keeps it for the next visit
            batch.push(p); fallback = chosen;
          } catch { nativeSeen.delete(item.id); failed++; }
        }
      } while (nativeAgain);
    } finally {
      nativePulling = false;
      const {days, left} = settlePhotos(batch);
      const notes = [];
      failed += nativeFailed; nativeFailed = 0;
      if (failed) notes.push(failed === 1 ? 'תמונה אחת לא נפתחה' : `${failed} תמונות לא נפתחו`);
      if (dish) {
        if (!$('dt-overlay').hidden && $('dt-overlay').querySelector('[data-photo-dialog]')) closeDialog();
        if (busy) layoutDirty = true; else refresh();
        announce(`התמונה של ${dish.name} נשמרה`);
      }
      // one summary for the batch; when it came from more than one choice of chapter, their counts add up
      const plan = [...plans.values()].filter(Boolean).reduce((sum, x) => ({made:sum.made + x.made, undated:sum.undated + x.undated, dated:sum.dated + x.dated}), {made:0, undated:0, dated:0});
      if (batch.length || notes.length) photosArrived({batch, days, left, plan, fallback, temporary, notes});
    }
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
    openDialog(`<div data-photo-dialog><h2>תמונות לעמוד</h2><p class="dt-small">התמונות ייכנסו לעמוד ${pageIndex(day) + 1} בפרק ״${esc(chapterTitle(day))}״, ומה שלא נכנס יפתח עמודים חדשים אחריו. העמוד מסתדר מעצמו, ואפשר להזיז הכול אחר כך.</p>
      ${photoButtons(day, 'album')}<p class="dt-small dt-photo-status" role="status" data-photo-status></p>
      <div class="dt-controls">${button('סגירה', 'close', 'secondary')}</div></div>`);
  }

  /* ───────────── The printed book: a designed PDF, in A5 or A4, page by page or as a booklet ───────────── */
  const captionOf = day => state.auto.captions === 'none' ? '' : state.auto.captions === 'date' ? (chapterById(day)?.date ? dateText(chapterById(day).date) : chapterTitle(day)) : chapterTitle(day);
  /* The album pages as the family arranged them, one booklet page each (empty ones left out): plain data the booklet can draw. */
  function bookletBoard(day) {
    syncBoard(day);
    return dayBoard(day).pages.map(pg => pg.items.slice().sort((p, q) => p.z - q.z).map(it => {
      const base = {kind:it.kind, x:it.x, y:it.y, w:it.w, r:it.r, flip:!!it.flip};
      if (it.kind === 'sticker') { const s = stickerById[it.ref]; return s ? {...base, src:s.src || '', sprite:s.sprite ? s.index : -1, ratio:s.ratio} : null; }
      if (it.kind === 'photo') { const p = photos.find(x => x.id === it.ref); return p ? {...base, url:p.url, caption:captionOf(day), a:it.a || .8, frame:it.frame === 'thin' ? 'thin' : 'pol', tape:it.tape || 0} : null; }
      if (it.kind === 'note') { const n = state.notes.find(x => x.id === it.ref); return n ? {...base, title:n.type + (n.who ? ' · ' + n.who : ''), text:quoteText(n)} : null; }
      if (it.kind === 'text') return {...base, style:textStyles[it.style] ? it.style : 'note', text:String(it.text || '').slice(0, 600)};
      const rows = (state.lists[it.ref] || []).filter(x => (it.ids || []).includes(x.id)).map(x => ({text:x.text, done:!!x.done}));
      return {...base, title:listNames[it.ref] || 'רשימה', rows};
    }).filter(Boolean)).filter(items => items.length);
  }
  /* Everything the printed book needs, as plain data: the booklet module knows nothing about the app. */
  function bookletContent() {
    const b = state.book, parts = state.print.parts, vol = volumeIndex(), list = orderedPlaces();
    const onPages = new Set(Object.values(state.board).flatMap(bd => bd.pages.flatMap(pg => pg.items.filter(it => it.kind === 'note').map(it => it.ref))));
    // a map of some places, in the book's look (stickers loaded first), framed as the family chose or around the places
    const mapOf = (places, saved, width, height) => MapKit && places.some(Geo.placed) ? async () => {
      await Promise.all(places.filter(p => p.sticker).map(p => loadStickerArt(p.sticker)));
      const data = {places:places.map((p, i) => ({id:p.id, n:i + 1, name:p.name, lat:p.lat, lon:p.lon, sticker:p.sticker || ''})), style:b.mapStyle, marker:b.marker, line:b.mapLine, sticker:stickerArtOf, results:[]};
      return MapKit.snapshot({data, width, height, dpr:3, view:saved ? MapKit.viewFor(saved, width) : null});
    } : null;
    return {
      title:(b.title || 'Daytripping') + ' · Daytripping',
      book:{eyebrow:b.eyebrow, title:b.title, sub:b.sub, credit:bookCredit(), volume:VOLUMES[vol] || String(vol + 1), volumeHe:VOLUMES_HE[vol] || '', back:b.back.text},
      parts, print:{format:state.print.format, mode:state.print.mode, bleed:state.print.bleed, paper:state.print.paper},
      counts:{chapters:state.chapters.length, photos:photos.length, places:list.filter(Geo.placed).length},
      chapters:state.chapters.map((c, i) => ({n:i + 1, title:c.title, sub:c.sub, date:c.date ? dateText(c.date) : '', pages:bookletBoard(c.id),
        opener:state.auto.openers && chapterPlaces(c.id).some(Geo.placed) ? {places:chapterPlaces(c.id).map((p, k) => ({n:k + 1, name:p.name, placed:Geo.placed(p)})), map:mapOf(chapterPlaces(c.id), c.view, 520, 470)} : null,
        notes:parts.moments ? state.notes.filter(x => x.day === c.id && !onPages.has(x.id)).map(x => ({type:x.type, who:x.who, text:quoteText(x)})) : []})),
      places:parts.places ? list.map((p, i) => ({n:i + 1, name:p.name, note:p.note, chapter:chapterTitle(p.chapter), placed:Geo.placed(p)})) : [],
      map:parts.places ? mapOf(list, null, 520, 420) : null,
      dishes:parts.food ? state.dishes.map(d => {
        const r = d.recipe && (d.recipe.ingredients.length || d.recipe.steps.length) ? d.recipe : null;
        return {name:d.name, chapter:chapterTitle(d.chapter), where:d.where, note:d.note, img:dishPicture(d)?.url || '',
          recipe:r ? {ingredients:r.ingredients, steps:r.steps, note:r.note, source:r.source} : null};
      }) : [],
      assets:{journey:assets.journey, kitchen:assets.kitchen, stickers:'assets/stickers.webp', grain:'assets/paper-grain.png'},
      cover:coverData()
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
  /* The file's name says what it is: daytripping-a5-booklet.pdf, daytripping-a4-print.pdf (with bleed), daytripping-a5.pdf. */
  const pdfName = () => `daytripping-${state.print.format}${state.print.mode === 'booklet' ? '-booklet' : state.print.bleed ? '-print' : ''}.pdf`;
  /* What to do with the file, in the words of the way it was made. */
  function printSteps() {
    const p = state.print, size = p.format === 'a4' ? 'A4' : 'A5';
    if (p.mode === 'booklet') return `<ol class="dt-steps"><li>מדפיסים על דפי ${sheetName()} <b>משני הצדדים</b>, עם <b>היפוך בצד הקצר</b>, בגודל אמיתי (100%).</li><li>מסדרים את הדפים לפי הסדר, מקפלים את כולם יחד באמצע.</li><li>מהדקים שתי סיכות בקפל. יש חוברת ${size}.</li></ol>`;
    return p.bleed ? `<p class="dt-small">לבית הדפוס: עמודים בגודל ${size}, עם 3 מ״מ שוליים לחיתוך וסימני חיתוך.</p>` : `<p class="dt-small">כל עמוד בדף ${size} משלו.</p>`;
  }
  const progressInto = () => ({step, total, label}) => {
    const status = $('dt-export-status'), bar = $('dt-export-bar');
    if (status) status.textContent = label;
    if (bar) bar.style.width = Math.round(step / Math.max(1, total) * 100) + '%';
  };
  async function exportBooklet() {
    if (exporting || !window.DaytrippingBooklet) return;
    const ctl = exporting = new AbortController(), name = pdfName();
    closePreview();
    openDialog(`<h2>מכינים את הספר…</h2><p class="dt-small" id="dt-export-status" role="status">מתחילים</p><div class="dt-bar" aria-hidden="true"><span id="dt-export-bar"></span></div><div class="dt-controls">${button('ביטול', 'exportcancel', 'secondary')}</div>`);
    try {
      const blob = await DaytrippingBooklet.export(bookletContent(), {signal:ctl.signal, onProgress:progressInto()});
      const savedAs = await saveToApp(blob, name);
      if (savedAs) {
        exporting = null;
        openDialog(`<h2>הספר מוכן</h2><p>הקובץ <b dir="ltr">${esc(savedAs)}</b> (${(blob.size / 1048576).toFixed(1)} MB) נשמר בתיקיית ההורדות במכשיר.</p>${printSteps()}<div class="dt-controls">${button('פתיחה', 'openpdf', 'accent')}${button('סגירה', 'close', 'secondary')}</div>`);
        return;
      }
      if (lastPdfUrl) URL.revokeObjectURL(lastPdfUrl);
      lastPdfUrl = URL.createObjectURL(blob);
      exporting = null;
      const link = document.createElement('a');
      link.href = lastPdfUrl; link.download = name;
      document.body.appendChild(link); link.click(); link.remove();
      openDialog(`<h2>הספר מוכן</h2><p>הקובץ <b dir="ltr">${name}</b> (${(blob.size / 1048576).toFixed(1)} MB) נשמר במכשיר, בדרך כלל בתיקיית ההורדות. אם ההורדה לא התחילה, אפשר לשמור אותו מכאן.</p>${printSteps()}<div class="dt-controls"><a class="dt-button" href="${lastPdfUrl}" download="${name}">שמירת הקובץ</a><a class="dt-button secondary" href="${lastPdfUrl}" target="_blank" rel="noopener">פתיחה בחלון חדש</a>${button('סגירה', 'close', 'secondary')}</div>`);
    } catch (error) {
      exporting = null;
      if (error && error.aborted) { announce('הייצוא בוטל'); return; }
      openDialog(`<h2>לא הצלחנו להכין את הספר</h2><p>משהו השתבש בהכנת הקובץ. אפשר לנסות שוב; אם זה חוזר, כדאי להוריד את מספר התמונות או לנסות מחשב אחר.</p><div class="dt-controls">${button('לנסות שוב', 'export', 'accent')}${button('סגירה', 'close', 'secondary')}</div>`);
    } finally { if (exporting === ctl) exporting = null; }
  }

  /* ───────────── The book before it prints: every page as it will come out, spread by spread ───────────── */
  let preview = null;   // {urls, spreads, at, name, format, booklet, sheets}
  /* An open book in Hebrew: the cover alone, then pages in pairs (the even page on the right), then the back alone. */
  function spreadsOf(n) {
    const out = [[1]];
    for (let i = 2; i < n; i += 2) out.push(i + 1 < n ? [i, i + 1] : [i]);
    if (n > 1) out.push([n]);
    return out;
  }
  function closePreview() {
    if (!preview) return;
    preview.urls.forEach(u => URL.revokeObjectURL(u));
    preview = null;
  }
  function previewMarkup() {
    const pv = preview, sp = pv.spreads[pv.at], n = pv.urls.length, last = pv.spreads.length - 1;
    const where = sp.length > 1 ? `עמודים ${sp[0]}–${sp[1]} מתוך ${n}` : sp[0] === 1 ? 'הכריכה' : sp[0] === n ? 'הכריכה האחורית' : `עמוד ${sp[0]} מתוך ${n}`;
    // tapping a page turns it: the right one back, the left one onwards (the last page alone, back)
    const back = i => sp.length > 1 ? i === sp[0] : pv.at === last;
    const page = i => `<button type="button" class="dt-pv-page" data-action="pvgo:${back(i) ? -1 : 1}" aria-label="${back(i) ? 'לעמודים הקודמים' : 'לעמודים הבאים'}"><img src="${pv.urls[i - 1]}" alt="עמוד ${i}"></button>`;
    return `<div class="dt-preview" data-preview>
      <h2>כך ייראה הספר</h2>
      <p class="dt-small">${pv.name} · ${n} עמודים${pv.booklet ? ` · חוברת מ־${pv.sheets} דפי ${pv.format === 'a4' ? 'A3' : 'A4'}` : ''}${state.print.paper === 'white' ? ' · רקע לבן' : ''}</p>
      <div class="dt-pv-stage"><div class="dt-pv-spread${sp.length > 1 ? '' : ' dt-pv-single'}">${sp.map(page).join('')}</div></div>
      <div class="dt-pv-nav">
        <button type="button" class="dt-button secondary" data-action="pvgo:-1" aria-label="לעמודים הקודמים" ${pv.at ? '' : 'disabled'}>${chevron.prev}הקודם</button>
        <span role="status">${where}</span>
        <button type="button" class="dt-button secondary" data-action="pvgo:1" aria-label="לעמודים הבאים" ${pv.at < last ? '' : 'disabled'}>הבא${chevron.next}</button></div>
      <div class="dt-controls">${button('הכנת קובץ להדפסה', 'export', 'accent')}${button('סגירה', 'close', 'secondary')}</div></div>`;
  }
  /* Draw the spread again; the focus stays on the same kind of button (it is never left behind the dialog). */
  function showPreview() {
    const box = document.querySelector('[data-preview]');
    if (!box) { openDialog(previewMarkup()); return; }
    const had = box.contains(document.activeElement) ? document.activeElement : null;
    const same = had && had.dataset.action ? `${had.classList.contains('dt-pv-page') ? '.dt-pv-page' : '.dt-pv-nav button'}[data-action="${had.dataset.action}"]` : '';
    box.outerHTML = previewMarkup();
    if (had) ((same && document.querySelector(`[data-preview] ${same}:not([disabled])`)) || document.querySelector('[data-preview] .dt-pv-nav button:not([disabled])'))?.focus();
  }
  function turnPreview(by) {
    if (!preview) return;
    const at = Math.max(0, Math.min(preview.spreads.length - 1, preview.at + by));
    if (at === preview.at) return;
    preview.at = at;
    showPreview();
    announce(document.querySelector('[data-preview] [role=status]')?.textContent || '');
  }
  async function openPreview() {
    if (exporting || !window.DaytrippingBooklet || !DaytrippingBooklet.preview) return;
    const ctl = exporting = new AbortController();
    closePreview();
    openDialog(`<h2>מכינים את הספר לתצוגה…</h2><p class="dt-small" id="dt-export-status" role="status">מתחילים</p><div class="dt-bar" aria-hidden="true"><span id="dt-export-bar"></span></div><div class="dt-controls">${button('ביטול', 'exportcancel', 'secondary')}</div>`);
    try {
      // a page as wide as it shows (half a spread), in device pixels, and never so large that a long book weighs much
      const width = Math.round(Math.min(560, Math.max(240, Math.min(window.innerWidth * .44, window.innerHeight * .42) * (window.devicePixelRatio || 1))));
      const book = await DaytrippingBooklet.preview(bookletContent(), {signal:ctl.signal, width, onProgress:progressInto()});
      exporting = null;
      if (ctl.signal.aborted) return;
      preview = {urls:book.pages.map(b => URL.createObjectURL(b)), spreads:spreadsOf(book.pages.length), at:0, name:book.name, format:book.format, booklet:book.booklet, sheets:book.sheets};
      openDialog(previewMarkup());
    } catch (error) {
      exporting = null;
      if (error && error.aborted) { announce('התצוגה בוטלה'); return; }
      openDialog(`<h2>לא הצלחנו להכין את התצוגה</h2><p>משהו השתבש. אפשר לנסות שוב, או להכין את הקובץ עצמו.</p><div class="dt-controls">${button('לנסות שוב', 'preview', 'accent')}${button('סגירה', 'close', 'secondary')}</div>`);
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
    row('חיבור לאינטרנט', navigator.onLine ? 'ok' : 'bad', navigator.onLine ? 'מחובר' : 'אין חיבור כרגע. המפה והחיפוש צריכים אינטרנט; כל השאר עובד גם בלי.');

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
      } catch (error) { row('מפה', 'bad', `אריחי המפה לא נטענים (${error.message}). המקומות נשמרים גם בלי הרקע.`); }
    }
    try {
      const {value, ms} = await timed(() => Geo.search('חיפה', {signal:AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined}));
      row('חיפוש מקומות', value.length ? 'ok' : 'warn', value.length ? `החיפוש עונה (${ms} מ״ש)` : 'החיפוש ענה בלי תוצאות');
    } catch (error) { row('חיפוש מקומות', 'bad', `החיפוש לא עונה (${error.message || 'שגיאה'})`); }
    // recipes from the web, and the keys if saved (never a key itself; nothing is sent to Anthropic or OpenAI here)
    if (Food) {
      try {
        const {ms} = await timed(() => Food.reach(AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined));
        row('ספר המתכונים', 'ok', `ויקיספר עונה (${ms} מ״ש)`);
      } catch (error) { row('ספר המתכונים', 'warn', `ויקיספר לא עונה כרגע (${error.code || error.message || 'שגיאה'}). אפשר לכתוב מתכון ידנית.`); }
      row('מפתח Claude', 'info', Food.key.has() ? 'שמור בטלפון הזה (לא נכלל בדוח)' : 'לא הוגדר. לא חובה: הוא לכתיבת מתכון בעברית.');
      const art = Food.artKey.read();
      row('מפתח OpenAI', 'info', art ? `שמור בטלפון הזה (לא נכלל בדוח)${art.model ? ' · דגם האיור: ' + art.model : ''}` : 'לא הוגדר. לא חובה: הוא לאיור של מנה בסגנון הספר.');
    }
    // location: permission, the phone's switch, and one real fix (its accuracy only, never the place)
    let phone = null;
    try { phone = app && app.locationStatus ? JSON.parse(app.locationStatus()) : null; } catch { phone = null; }
    if (phone) row('הרשאת מיקום', phone.permission === 'granted' ? 'ok' : 'warn', phone.permission === 'granted' ? (phone.precise ? 'מאושרת, מיקום מדויק' : 'מאושרת, מיקום משוער בלבד') : phone.permission === 'denied' ? 'לא אושרה. אפשר לאשר בהגדרות האפליקציה.' : 'עוד לא נשאלנו');
    if (phone && phone.enabled === false) row('המיקום בטלפון', 'bad', 'כבוי. צריך להדליק אותו בהגדרות.');
    else if (here && Date.now() - here.at < 60000) row('המיקום שלנו', 'ok', `נמצא, בדיוק של כ־${Geo.km(roundAccuracy(here.accuracy))}`);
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
      row('תמונות', 'ok', `${count === 1 ? 'תמונה אחת שמורה' : count + ' תמונות שמורות'} במכשיר, בכל הספרים${space}`);
    } catch { row('תמונות', 'bad', 'האחסון המקומי לא זמין; תמונות יישמרו רק עד סגירת הדף'); }
    try { if (nativePhotos()) { const n = (JSON.parse(nativePhotos().pendingPhotos()).items || []).length; if (n) row('תמונות שממתינות', 'warn', `${n} תמונות מוכנות בטלפון ועוד לא נכנסו לספר`); } } catch { /* nothing waiting */ }
    row('שמירת הספר', storageAvailable ? 'ok' : 'bad', storageAvailable ? `נשמר במכשיר · ${shelf.books.length === 1 ? 'ספר אחד על המדף' : shelf.books.length + ' ספרים על המדף'}` : 'השמירה חסומה; השינויים זמניים');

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
  const confirmDialog = (title, text, label, action) => openDialog(`<h2>${title}</h2><p>${text}</p><div class="dt-controls">${button('ביטול', 'close', 'secondary')}${button(label, action, 'accent')}</div>`);
  /* The album's settings for how many photos a page takes and how pages look reach every chapter (new photos follow them). */
  function applyAutoToBoards() { state.chapters.forEach(c => { const b = dayBoard(c.id); b.per = state.auto.per; b.plan = state.auto.plan; }); }
  function rearrangeAll() {
    applyAutoToBoards();
    let pages = 0;
    state.chapters.forEach(c => { syncBoard(c.id); pages += redistribute(c.id); });
    boardSel = null; save(); closeDialog(); refresh();
    announce(`האלבום סודר מחדש: ${pages === 1 ? 'עמוד אחד' : pages + ' עמודים'} של תמונות`);
  }
  /* Shows a page whose content just changed: on the spread already open it is drawn again, otherwise the book turns to it. */
  const show = n => { if (spreadBase(n) === spreadBase(cursor)) refresh(); go(n); };
  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-action]');
    if (!t || !root.contains(t)) return;
    const [action, ...args] = t.dataset.action.split(':');
    const arg = args.join(':');
    if (action === 'goto') { go(Number(args[0])); return; }
    if (action === 'next') { turnBy(1); return; }
    if (action === 'prev') { turnBy(-1); return; }
    if (busy) return;
    if (action === 'listgroup') { if (['pack', 'morning'].includes(arg)) packGroup = arg; else shoppingGroup = arg; refresh(); }
    // the book and the shelf
    else if (action === 'bookinfo') bookInfoDialog();
    else if (action === 'shelf') shelfDialog();
    else if (action === 'booknew') newBookDialog();
    else if (action === 'bookopen') openBook(arg);
    else if (action === 'bookdelete') {
      const b = shelf.books.find(x => x.id === arg);
      if (b) confirmDialog('למחוק את הספר?', `״${esc(b.title || 'ספר בלי שם')}״ יימחק מהמכשיר, עם התמונות שנשמרו בו. אי אפשר לבטל את זה.`, 'מחיקת הספר', 'bookdrop:' + b.id);
    }
    else if (action === 'bookdrop') deleteBook(arg);
    // chapters
    else if (action === 'chapternew') chapterDialog(null);
    else if (action === 'chapteredit') chapterDialog(arg);
    else if (action === 'chaptermove') moveChapter(args.slice(0, -1).join(':'), Number(args[args.length - 1]));
    else if (action === 'chapteralbum') { if (chapterById(arg)) { state.albumDay = arg; boardSel = null; albumOpener = openerOn(); save(); show(P.album); } }
    else if (action === 'chapterdelete') deleteChapterDialog(arg);
    else if (action === 'chapterdrop') dropChapter(arg);
    // places
    else if (action === 'place') select(arg);
    else if (action === 'placeedit') placeDialog(arg);
    else if (action === 'placeput') startPlacing(arg);
    else if (action === 'addplace') startPlacing(null);
    else if (action === 'placeremove') {
      const p = state.places.find(x => x.id === arg);
      if (p) confirmDialog('להסיר את המקום?', `״${esc(p.name)}״ יוסר מהמפה ומהספר.`, 'הסרת המקום', 'placedrop:' + p.id);
    }
    else if (action === 'placedrop') { closeDialog(); const p = removePlace(arg); if (p) announce(`״${p.name}״ הוסר`); }
    else if (action === 'placesall') { placesAll = true; selectedId = null; refresh(); MapKit?.instance('places')?.fit(true); }
    else if (action === 'placeschapter') { if (chapterById(arg)) { placesAll = false; state.albumDay = arg; selectedId = null; save(); refresh(); MapKit?.instance('places')?.fit(true); } }
    // how the maps look, and the map that opens a chapter
    else if (action === 'mapdesign') mapDesignDialog();
    else if (action === 'coverdesign') coverDesignDialog(arg);
    else if (action === 'coverside') { coverSide = arg === 'back' ? 'back' : 'front'; repaintCoverDesign(); }
    else if (['covertpl', 'backtpl', 'coverpic', 'covercloth', 'coversticker'].includes(action)) setCover(action, arg);
    else if (action === 'mapstyle') setMapLook('style', arg);
    else if (action === 'mapmarker') setMapLook('marker', arg);
    else if (action === 'openerleave') {
      albumOpener = false; boardSel = null; refresh();
      announce(`עמוד 1 מתוך ${dayBoard(state.albumDay).pages.length}`);
      currentSpread.querySelector('.dt-pager [data-action="apage:prev"]')?.focus({preventScroll:true});
    }
    else if (action === 'openerplaces') { placesAll = false; state.albumDay = validChapter(state.albumDay); selectedId = null; save(); go(P.places); }
    else if (action === 'openerfit') { const c = chapterById(state.albumDay); if (c) { delete c.view; save(); MapKit?.instance('chapter:' + c.id)?.fit(true); paintOpenerNote(); } }
    else if (action === 'locate') locateOnce();
    else if (action === 'heresave') saveHere();
    else if (action === 'herehide') forgetHere();
    else if (action === 'opensettings') { try { nativeApp().openAppSettings(); } catch { announce('אפשר לאשר מיקום בהגדרות הטלפון: אפליקציות ← Daytripping ← הרשאות'); } }
    else if (action === 'openlocation') { try { nativeApp().openLocationSettings(); } catch { announce('אפשר להדליק מיקום בהגדרות הטלפון'); } }
    else if (action === 'resultshow') select('r' + arg);
    else if (action === 'resultadd') {
      const i = Number(arg), r = search.results[i];
      if (r) {
        search = {...search, results:search.results.filter((_, k) => k !== i)}; selectedId = null;
        const p = addPlace({name:r.name, note:'', lat:r.lat, lon:r.lon});
        selectedId = p.id; rerender();
        mapInstances().forEach(m => m.reveal(p.lat, p.lon));
        announce(`״${r.name}״ נשמר בפרק ״${chapterTitle(p.chapter)}״`);
      }
    }
    // moments
    else if (action === 'deletenote') confirmDialog('למחוק את הרגע?', 'הרגע יוסר מהיומן ומהאלבום.', 'מחיקת הרגע', 'confirmnote:' + arg);
    else if (action === 'confirmnote') { state.notes = state.notes.filter(n => n.id !== arg); save(); closeDialog(); refresh(); announce('הרגע נמחק'); }
    // food
    else if (action === 'dish') { if (dishById(arg)) { state.dishAt = arg; save(); show(P.dish); } }
    else if (action === 'dishstep') {
      const i = state.dishes.indexOf(currentDish()), n = state.dishes.length;
      if (n) { state.dishAt = state.dishes[(i + Number(arg) + n) % n].id; save(); refresh(); }
    }
    else if (action === 'dishedit') dishDialog(arg);
    else if (action === 'dishdelete') { const d = dishById(arg); if (d) confirmDialog('למחוק את המנה?', `״${esc(d.name)}״ תימחק מהספר, עם המתכון והתמונה שלה.`, 'מחיקת המנה', 'dishdrop:' + d.id); }
    else if (action === 'dishdrop') {
      const d = dishById(arg);
      if (d) {
        await setDishPicture(d, null);
        state.dishes = state.dishes.filter(x => x !== d);
        if (state.dishAt === d.id) state.dishAt = state.dishes[0]?.id || '';
        save(); closeDialog(); refresh(); announce('המנה נמחקה');
      }
    }
    else if (action === 'dishphoto') dishPhotoDialog(arg);
    else if (action === 'dishpick' || action === 'dishshot') { if (dishById(arg)) startNativePhotos(action === 'dishshot' ? 'shot' : 'pick', 'dish:' + arg); }
    else if (action === 'dishbook') {
      const d = dishById(args[0]), id = args.slice(1).join(':');
      if (d && photos.some(p => p.id === id)) { await setDishPicture(d, {kind:'book', ref:id}); closeDialog(); refresh(); announce('התמונה נבחרה למנה'); }
    }
    else if (action === 'dishorig') { const d = dishById(arg); if (d && d.img?.kind === 'gen' && d.img.from && media.has(d.img.from)) { await setDishPicture(d, {kind:'photo', ref:d.img.from}); closeDialog(); refresh(); announce('חזרנו לתמונה המקורית'); } }
    else if (action === 'dishnoimg') { const d = dishById(arg); if (d) { await setDishPicture(d, null); closeDialog(); refresh(); announce('התמונה הוסרה מהמנה'); } }
    else if (action === 'dishrecipe') recipeDialog(arg);
    else if (action === 'dishfind') recipeFinder(arg);
    else if (action === 'dishart') artDialog(arg);
    else if (action === 'artgo') artGo(arg);
    else if (action === 'foodopen') openHit(Number(arg));
    else if (action === 'foodver') { const el = foodBox(); if (foodFound && foodFound.versions[Number(arg)] && el) { foodFound.at = Number(arg); paintFound(dishById(el.dataset.dish)); } }
    else if (action === 'foodkeep') keepRecipe();
    else if (action === 'foodback') backToHits();
    else if (action === 'foodstop') cancelFood();
    else if (action === 'aiwrite') aiWrite(arg);
    else if (action === 'aitranslate') { const r = foodFound && foodFound.versions[foodFound.at]; if (r) aiWrite(arg, r); }
    else if (action === 'artkeep') await keepArt();
    else if (action === 'aikey') aiKeyDialog(args[0] || 'claude', args.slice(1).join(':'));
    else if (action === 'aikeyclear') clearAiKey(arg);
    else if (action === 'recipedelete') { const d = dishById(arg); if (d) { d.recipe = null; save(); closeDialog(); refresh(); announce('המתכון נמחק'); } }
    // photos
    else if (action === 'zoom') { const p = photos.find(x => x.id === arg); if (p) openDialog(`<img src="${p.url}" alt="תמונה שלכם מ${esc(chapterTitle(p.day))}"><div class="dt-controls">${button('סגירה', 'close', 'secondary')}</div>`); }
    else if (action === 'deletephoto') confirmDialog('להסיר את התמונה?', 'התמונה תוסר מהספר ומהאחסון המקומי של האפליקציה. הקובץ המקורי בגלריה שלכם לא ישתנה.', 'הסרת התמונה', 'confirmphoto:' + arg);
    else if (action === 'confirmphoto') {
      const p = photos.find(x => x.id === arg);
      if (p?.persisted !== false) {
        try { await photoWrite('delete', arg); }
        catch { closeDialog(); announce('לא הצלחנו להסיר את התמונה מהאחסון. היא נשארה בספר.'); return; }
      }
      if (p) URL.revokeObjectURL(p.url);
      photos = photos.filter(x => x.id !== arg);
      state.dishes.forEach(d => { if (d.img?.kind === 'book' && d.img.ref === arg) d.img = null; });
      save(); closeDialog(); refresh(); announce('התמונה הוסרה מהספר');
    }
    else if (action === 'close') closeDialog();
    else if (action === 'photopick' || action === 'photoshot') {
      const where = args[args.length - 1];
      const day = where === 'page' ? (root.querySelector('[data-upload-day]')?.value || state.albumDay) : state.albumDay;
      if (where === 'page') albumTarget = null;
      startNativePhotos(action === 'photoshot' ? 'shot' : 'pick', validChapter(day));
    }
    // the album as a whole
    else if (action === 'autoall') confirmDialog('לסדר מחדש את כל האלבום?', 'התמונות של כל פרק יחולקו לעמודים לפי ההגדרות, וסידור שעשיתם ביד יתחלף. מדבקות, טקסטים ורגעים נשארים בעמודים שלהם.', 'כן, לסדר מחדש', 'autoallsure');
    else if (action === 'autoallsure') rearrangeAll();
    // system and printing
    else if (action === 'syscheck') systemCheck();
    else if (action === 'checkcopy') copyReport();
    else if (action === 'checkshare') shareReport();
    else if (action === 'export') exportBooklet();
    else if (action === 'preview') openPreview();
    else if (action === 'pvgo') turnPreview(Number(arg) || 0);
    else if (action === 'openpdf') { try { nativeApp()?.open(); } catch { announce('אפשר לפתוח את הקובץ מתיקיית ההורדות'); } }
    else if (action === 'exportcancel') { if (exporting) exporting.abort(); closeDialog(); }
    else if (BOARD_ACTIONS.has(action)) boardAction(action, args);
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (busy) return;
    if (t.dataset.item) { const item = state.lists[t.dataset.list].find(x => x.id === t.dataset.item); if (item) { item.done = t.checked; save(); refresh(); } }
    else if (t.hasAttribute('data-upload-day')) { if (chapterById(t.value)) { state.albumDay = t.value; boardSel = null; save(); } }
    else if (t.hasAttribute('data-album-day')) { if (chapterById(t.value)) { state.albumDay = t.value; boardSel = null; save(); refresh(); repaintPickers(); } }
    else if (t.hasAttribute('data-list-pick')) { const rows = root.querySelector('[data-list-rows]'); if (rows) rows.innerHTML = pickRows(t.value, null); }
    else if (t.hasAttribute('data-org-per') || t.hasAttribute('data-org-plan')) {
      const b = dayBoard(state.albumDay);
      if (t.hasAttribute('data-org-per')) b.per = clamp(Number(t.value) || DEFAULT_PER, 1, 6); else if (PAGE_PLANS.includes(t.value)) b.plan = t.value;
      save();
      if (orgSure) repaintDialog('[data-organizer]', organizerMarkup(state.albumDay));
    }
    else if (t.hasAttribute('data-auto-per') || t.hasAttribute('data-auto-plan')) {
      if (t.hasAttribute('data-auto-per')) state.auto.per = clamp(Number(t.value) || DEFAULT_PER, 1, 6); else if (PAGE_PLANS.includes(t.value)) state.auto.plan = t.value;
      applyAutoToBoards(); save();
      announce(t.hasAttribute('data-auto-per') ? `תמונות חדשות: עד ${state.auto.per} בעמוד` : `עמודים חדשים: ${STYLE_NAMES[state.auto.plan]}`);
    }
    else if (t.hasAttribute('data-auto-chapters')) {
      state.auto.chapters = t.value === 'manual' ? 'manual' : 'date';
      save(); refresh();
      announce(state.auto.chapters === 'date' ? 'תמונות חדשות ייכנסו לפרק של היום שבו צולמו' : 'תמונות חדשות ייכנסו לפרק שבוחרים');
    }
    else if (t.hasAttribute('data-auto-select')) {
      state.auto.select = t.value === 'best' ? 'best' : 'all';
      save(); refresh();
      announce(state.auto.select === 'best' ? `מתוך הרבה תמונות יחד ייכנסו הטובות ביותר, עד ${state.auto.limit} בכל פרק` : 'כל תמונה חדשה תיכנס לעמודים');
    }
    else if (t.hasAttribute('data-auto-limit')) {
      if (SELECT_LIMITS.includes(Number(t.value))) state.auto.limit = Number(t.value);
      save(); announce(`עד ${state.auto.limit} תמונות בכל פרק`);
    }
    else if (t.dataset.auto === 'captions') { state.auto.captions = t.checked ? 'chapter' : 'none'; save(); }
    else if (t.dataset.auto === 'moments') { state.auto.moments = t.checked; save(); }
    else if (t.dataset.auto === 'openers') {
      state.auto.openers = t.checked;
      if (!t.checked) albumOpener = false;
      save(); refresh();
      announce(t.checked ? 'לכל פרק תהיה מפה בפתיחה, באלבום ובספר' : 'הפרקים ייפתחו בלי מפה');
    }
    else if (t.hasAttribute('data-mapline')) { state.book.mapLine = t.checked; save(); invalidateMaps(); paintLooks(); }
    else if (t.dataset.part) { state.print.parts[t.dataset.part] = t.checked; save(); }
    else if (t.hasAttribute('data-print-format')) {
      state.print.format = t.value === 'a4' ? 'a4' : 'a5';
      save(); refresh(); announce(state.print.format === 'a4' ? 'ספר A4, אותו עיצוב בגדול' : 'ספר A5');
    }
    else if (t.hasAttribute('data-print-mode')) {
      state.print.mode = t.value === 'booklet' ? 'booklet' : 'pages';
      save(); refresh(); announce(printHow());
    }
    else if (t.hasAttribute('data-print-bleed')) { state.print.bleed = t.checked; save(); refresh(); announce(printHow()); }
    else if (t.hasAttribute('data-print-paper')) {
      state.print.paper = t.value === 'white' ? 'white' : 'warm';
      save(); announce(state.print.paper === 'white' ? 'העמודים יודפסו על רקע לבן, בלי גוון הנייר' : 'העמודים יודפסו עם גוון הנייר');
    }
    else if (t.hasAttribute('data-style-all')) designAll = t.checked;
    else if (t.hasAttribute('data-quiet')) { state.quiet = t.checked; save(); announce(state.quiet || reduced.matches ? 'הדפים יתחלפו בלי תנועה' : 'הדפדוף התלת־ממדי פעיל'); }
    else if (t.hasAttribute('data-photo-input')) {
      const files = [...t.files];
      const fromAlbum = !!t.closest('[data-photo-dialog]'), day = fromAlbum ? t.dataset.day : (root.querySelector('[data-upload-day]')?.value || t.dataset.day);
      if (!fromAlbum) albumTarget = null;
      t.value = '';   // choosing the same picture again still counts
      if (files.length) importPhotos(files, validChapter(day), t.hasAttribute('capture'));   // a photo just taken is dated now if the camera did not
    }
    else if (t.hasAttribute('data-dish-input')) { const file = t.files[0], id = t.dataset.dishInput; t.value = ''; if (file) importDishPhoto(file, id); }
    else if (t.hasAttribute('data-cover-input')) { const file = t.files[0]; t.value = ''; if (file) importCoverImage(file); }
    else if (t.hasAttribute('data-backquote')) { state.book.back.quote = t.value; save(); paintCoverCards(); refresh(); announce('הציטוט לכריכה האחורית נבחר'); }
    else if (t.closest('#dt-note-form')) captureDraft();
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.closest('#dt-note-form')) captureDraft();
    else if (t.hasAttribute('data-search-input')) search.q = t.value;
    else if (t.hasAttribute('data-backtext')) setBackText(t.value);
  });
  root.addEventListener('submit', e => {
    if (!e.target.dataset.form) return;
    e.preventDefault();
    if (busy) return;
    const f = e.target, values = new FormData(f), form = f.dataset.form;
    if (form === 'boardtext' || form === 'boardlist') { submitBoardForm(f, values); return; }
    if (form === 'aikey') { saveAiKey(f); return; }
    if (form === 'place') {
      const p = state.places.find(x => x.id === f.dataset.place), name = str(values.get('name'), 150).trim();
      if (p && name) {
        Object.assign(p, {name, note:str(values.get('note'), 300).trim(), chapter:validChapter(String(values.get('chapter')))});
        const sticker = String(values.get('sticker') || '');
        if (stickerById[sticker]) p.sticker = sticker; else delete p.sticker;
        save(); closeDialog(); refresh(); announce('המקום עודכן');
      }
      return;
    }
    if (form === 'bookinfo') {
      const title = str(values.get('title'), 80).trim();
      if (!title) return;
      Object.assign(state.book, {title, eyebrow:str(values.get('eyebrow'), 80).trim(), sub:str(values.get('sub'), 200).trim(), who:str(values.get('who'), 120).trim(), when:str(values.get('when'), 80).trim()});
      state.book.back.text = str(values.get('back'), 300).trim();
      save(); closeDialog(); refresh(); announce('פרטי הספר נשמרו');
      return;
    }
    if (form === 'newbook') { createBook(values); return; }
    if (form === 'chapter') { saveChapter(f, values); return; }
    if (form === 'dishinfo') {
      const d = dishById(f.dataset.dish), name = str(values.get('name'), 120).trim();
      if (d && name) { Object.assign(d, {name, chapter:validChapter(String(values.get('chapter'))), where:str(values.get('where'), 150).trim(), note:str(values.get('note'), 1000).trim()}); save(); closeDialog(); refresh(); announce('המנה עודכנה'); }
      return;
    }
    if (form === 'recipe') {
      const d = dishById(f.dataset.dish);
      if (!d) return;
      const ingredients = splitLines(values.get('ingredients'), 60, 200), steps = splitLines(values.get('steps'), 40, 1200);
      d.recipe = ingredients.length || steps.length ? {title:d.recipe?.title || '', source:str(values.get('source'), 120).trim(), url:d.recipe?.url || '', lang:'he', ingredients, steps, note:str(values.get('note'), 600).trim()} : null;
      save(); closeDialog(); refresh(); announce(d.recipe ? 'המתכון נשמר' : 'המתכון ריק, ולכן לא נשמר');
      return;
    }
    const text = String(values.get('text') || '').trim();
    if (!text) return;
    if (form === 'search') { runSearch(text); return; }
    if (form === 'item') { state.lists[f.dataset.list].push({id:uid(), text:text.slice(0, 200), done:false}); save(); refresh(); announce('הפריט נוסף לרשימה'); }
    else if (form === 'dish') { const d = newDish(text); announce(`״${d.name}״ נוספה`); show(P.dish); }
    else if (form === 'note') {
      const day = validChapter(String(values.get('day'))), type = NOTE_TYPES.includes(values.get('type')) ? String(values.get('type')) : NOTE_TYPES[0], who = str(values.get('who'), 60).trim();
      state.notes.push({id:uid(), day, type, text:text.slice(0, 8000), who});
      state.draft = {text:'', day, type, who:''};
      save(); refresh(); announce(state.auto.moments ? 'הרגע נשמר ביומן ובעמוד של הפרק' : 'הרגע נשמר ביומן');
    }
  });
  document.addEventListener('keydown', e => {
    if (!$('dt-overlay').hidden) {
      if (e.key === 'Escape') closeDialog();
      // looking through the book before it prints: the arrows turn its pages, the left one onwards as in a Hebrew book
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && preview && $('dt-overlay').querySelector('[data-preview]')) { e.preventDefault(); turnPreview(e.key === 'ArrowLeft' ? 1 : -1); }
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
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pullNativePhotos(); });
  // a cover is drawn for the page's own shape: draw it again when the page changes size
  window.addEventListener('resize', () => { clearTimeout(coverResizeTimer); coverResizeTimer = setTimeout(mountCovers, 300); });

  setupGestures();
  setupBoard();
  commitSpread(makeSpread(cursor));
  pageStatus();
  loadPhotos();
})();
