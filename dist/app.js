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
  const assets = {journey:'assets/journey.webp', kitchen:'assets/kitchen.webp'};
  const days = ['שישי','שבת','ראשון'];
  const chapters = [
    {name:'הטיול', start:0}, {name:'רשימות', start:2}, {name:'מסלול', start:4}, {name:'מתכונים', start:6},
    {name:'יומן', start:12}, {name:'תמונות', start:14}, {name:'האלבום', start:16}
  ];
  const stickerNames = ['קפה בדרך','בין הטיפות','חום בבקתה','חומוס בצהריים','רגע בעדשה','עוד דרך קטנה'];
  const positions = ['0% 0%','50% 0%','100% 0%','0% 100%','50% 100%','100% 100%'];
  const uid = () => globalThis.crypto?.randomUUID?.() || 'dt-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const makeItems = (arr, done = false) => arr.map(text => ({id:uid(), text, done}));

  /* ───────────── State ───────────── */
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
    stage:0, prefs:{pharmacy:true, grocery:true, play:true, breaks:false}, detour:10,
    notes:[], draft:{text:'', day:'שישי', type:'רגע קטן'}, albumDay:'שישי',
    stickers:{'שישי':[5], 'שבת':[1,0], 'ראשון':[2]}, servings:{0:2,1:2,2:2,3:2}, ingredientChecks:{}, quiet:false,
    cursor:0 // the page the reader was last on; the book reopens there
  };
  let state = structuredClone(fresh), storageAvailable = true;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && saved.version === 5 && saved.lists && saved.stops?.length && Array.isArray(saved.notes)) {
      state = {...fresh, ...saved, lists:{...fresh.lists, ...saved.lists}, prefs:{...fresh.prefs, ...saved.prefs},
        draft:{...fresh.draft, ...saved.draft}, stickers:{...fresh.stickers, ...saved.stickers}, servings:{...fresh.servings, ...saved.servings}};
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
  const catIcon = {pharmacy:'+', grocery:'◌', play:'★', breaks:'☕', search:'⌕'};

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
       <div class="dt-page-content"><p class="dt-route-summary" data-route-summary>${routeSummaryHTML()}</p><p class="dt-small dt-hint">נגעו בתחנה כדי לערוך אותה, להזיז או להסיר. בתחנה שנבחרה אפשר גם לגרור את הסימון במפה.</p><ol class="dt-stops">${state.stops.map((s, i) => stopRow(s, i, selectedId)).join('')}</ol>
         <div class="dt-addstop"><h3>להוסיף יעד</h3>${searchBlock()}
           <div class="dt-controls"><button type="button" class="dt-button secondary" data-action="addplace">סימון במפה</button><button type="button" class="dt-button secondary" data-action="locate" aria-pressed="${!!live}">${live ? 'הפסקת מעקב מיקום' : 'המיקום שלנו עכשיו'}</button></div>
           <p class="dt-small">המיקום נשאר במכשיר, ורק כשמבקשים אותו. שירותי המפה והחיפוש הם של OpenStreetMap.</p></div></div>
       <div class="dt-controls">${button(state.stage === state.stops.length - 1 ? 'חזרה לתחילת המסלול' : 'הגענו לתחנה הבאה', 'advance')}${button('הצעות בדרך', 'goto:5', 'secondary')}</div>`, 'dt-route-page', 'THE ROUTE');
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
  function suggestBlock() {
    const sg = suggest, cats = Object.keys(Geo.CATEGORIES).filter(k => state.prefs[k]);
    const stale = sg.status === 'done' && sg.sig !== suggestSig();
    let body = '';
    if (sg.status === 'busy') body = '<p class="dt-small" role="status">מחפשים לאורך המסלול…</p>';
    else if (sg.status === 'error') body = '<p class="dt-small dt-warn">לא הצלחנו להתחבר לשירות המקומות כרגע. אפשר לנסות שוב בעוד רגע.</p>';
    else if (sg.status === 'done') {
      body = (stale ? '<p class="dt-small dt-warn">ההעדפות השתנו מאז החיפוש. לחצו על החיפוש כדי לרענן.</p>' : '') +
        (sg.items.length ? cats.map(c => {
          const list = sg.items.filter(x => x.cat === c);
          return list.length ? `<h3>${Geo.CATEGORIES[c].label}</h3>${list.map(suggestCard).join('')}` : '';
        }).join('') : '<p class="dt-small">לא נמצאו מקומות מתאימים בטווח הזה. אפשר להגדיל את הסטייה או לבחור עוד סוגים.</p>') +
        '<p class="dt-small">המקומות באים ממפת OpenStreetMap הפתוחה. לא נבדקו שעות פתיחה, זמינות או איכות, וזמן הסטייה הוא הערכה גסה.</p>';
    }
    return `<div class="dt-controls"><button type="button" class="dt-button" data-action="suggest" ${sg.status === 'busy' || !cats.length ? 'disabled' : ''}>חיפוש הצעות לאורך המסלול</button></div>${body}`;
  }
  function suggestCard(x) {
    const mins = Math.max(1, Math.ceil(2 * x.off / 11.1 / 60));
    return `<article class="dt-suggest ${selectedId === x.id ? 'selected' : ''} ${x.added ? 'added' : ''}" data-suggest="${esc(x.id)}">
      <span class="dt-suggest-icon" data-cat="${x.cat}" aria-hidden="true">${catIcon[x.cat] || '•'}</span>
      <div class="dt-suggest-text"><strong>${esc(x.name)}</strong><div class="dt-small">${esc(x.kind)} · ${Geo.km(x.off)} מהמסלול · בערך ${mins} דק׳ סטייה</div></div>
      <div class="dt-result-tools"><button type="button" data-action="suggestshow:${esc(x.id)}">במפה</button><button type="button" data-action="suggestadd:${esc(x.id)}" ${x.added ? 'disabled' : ''}>${x.added ? 'נוסף ✓' : 'הוספה'}</button></div>
    </article>`;
  }
  function alertsPage(n) {
    return wrap(n, `<div class="dt-route-head">${eyebrow('GOOD TIMING / LITTLE DETOURS')}<h2>כשזה מתאים<br>לדרך שלנו.</h2></div>
       ${mapSlot('suggest', 'dt-map-suggest')}
       <div class="dt-page-content">${adviceCard()}
         <h3>מה לחפש בדרך?</h3>${[['pharmacy','בתי מרקחת'],['grocery','סופרים'],['play','פעילות מקורה לרות'],['breaks','קפה ופינוק']].map(([k, l]) => `<label class="dt-preference"><input type="checkbox" data-pref="${k}" ${state.prefs[k] ? 'checked' : ''}>${l}</label>`).join('')}
         <label class="dt-field"><span>סטייה רצויה · <b>${state.detour} דקות</b></span><input type="range" min="5" max="30" step="5" value="${state.detour}" data-detour aria-label="סטייה רצויה בדקות"></label>
         ${suggestBlock()}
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
       <div class="dt-page-content"><label class="dt-field"><span>מאיזה יום התמונות?</span>${selectDays(state.albumDay, 'id="dt-upload-day"')}</label>
         <label class="dt-upload"><span class="dt-upload-symbol">+</span><strong>בחירת תמונות מהמכשיר</strong><span class="dt-small">JPG, PNG או WebP · עד 20MB לתמונה</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple id="dt-photo-input"></label>
         <p class="dt-small" id="dt-photo-status">התמונות נשמרות בדפדפן הזה, אם האחסון המקומי זמין. אין חיבור לחשבון Google Photos.</p>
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
  function albumPage(n, day = state.albumDay) {
    const list = photos.filter(p => p.day === day), notes = state.notes.filter(x => x.day === day);
    return wrap(n, eyebrow('THE FAMILY SCRAPBOOK') +
      `<h2>${day === 'שישי' ? 'בדרך צפונה.' : day === 'שבת' ? 'חום בבקתה.' : 'עוד קצת יחד.'}</h2>
       <div class="dt-controls">${selectDays(day, 'data-album-day aria-label="יום באלבום"')}</div>
       <div class="dt-page-content">${list.length ? [list[0]].map(p => `<figure class="dt-scrap-photo"><img src="${p.url}" alt="זיכרון שלכם מיום ${day}" data-action="zoom:${p.id}"><figcaption>${day} / רגע מהטיול שלנו</figcaption></figure>`).join('') : `<figure class="dt-scrap-photo"><div class="dt-photo-placeholder"><img src="${assets.journey}" alt=""><span>מקום לרגע שלכם</span></div><figcaption>התמונה הראשונה מהטיול תופיע כאן</figcaption></figure>`}
         <div class="dt-album-notes">${notes.length ? notes.map(note => `<p>${esc(note.text)}</p>`).join('') : 'הסיפור שלנו עוד נכתב.'}</div>
         <div class="dt-sticker-row">${(state.stickers[day] || []).map(i => sticker(i)).join('')}</div></div>
       <div class="dt-controls">${button('מדבקות לעמוד', 'goto:18', 'secondary')}${button('הוספת תמונה', 'goto:14', 'secondary')}</div>`, '', 'MEMORIES / ' + day);
  }
  function stickersPage(n) {
    const selected = state.stickers[state.albumDay] || [];
    return wrap(n, eyebrow('A LITTLE PRINTED SOUVENIR') +
      `<h2>מזכרות<br>מנייר וצבע.</h2><label class="dt-field"><span>מוסיפים לעמוד של יום</span>${selectDays(state.albumDay, 'data-album-day aria-label="יום היעד למדבקות"')}</label>
       <p class="dt-small">״הסרה מהעמוד״ לא מוחקת מדבקה מהערכה.</p>
       <div class="dt-page-content"><div class="dt-sticker-grid">${stickerNames.map((name, i) => `<div class="dt-sticker-choice ${selected.includes(i) ? 'selected' : ''}">${sticker(i)}<strong>${name}</strong><span class="dt-small">${selected.includes(i) ? 'נוסף לעמוד' : 'עוד לא נוסף'}</span><button type="button" data-action="sticker:${i}">${selected.includes(i) ? 'הסרה מהעמוד' : 'הוספה לעמוד'}</button></div>`).join('')}</div></div>
       <div class="dt-controls">${button('לראות את העמוד', 'goto:17', 'secondary')}</div>`, '', 'PRINTED SOUVENIRS');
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
  function commitSpread(el) { $('dt-stage').replaceChildren(el); currentSpread = el; updateChrome(); mountMaps(); }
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
      if (e.target.closest('textarea,select,input:not([type=checkbox]),.dt-map')) return;   // a checkbox has no horizontal meaning; the map keeps its own touches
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
  let suggest = {status:'idle', items:[], sig:''}, suggestCtl = null;

  const placedStops = () => state.stops.filter(Geo.placed);
  const routeSig = () => placedStops().map(s => s.lat.toFixed(5) + ',' + s.lon.toFixed(5)).join('|');
  const suggestSig = () => Object.keys(Geo.CATEGORIES).filter(k => state.prefs[k]).join(',') + '#' + state.detour;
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
        controls: key === 'route' ? [{label:'המיקום שלנו עכשיו', svg:icons.locate, onClick:toggleLive, pressed:() => !!live}] : []
      });
    });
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
    if (live && state.stops[state.stage + 1] && Geo.placed(state.stops[state.stage + 1])) {
      const d = Geo.haversine([live.lat, live.lon], [state.stops[state.stage + 1].lat, state.stops[state.stage + 1].lon]);
      text += ` · ${Geo.km(d)} בקו ישר מהמיקום שלנו עד התחנה הבאה`;
    }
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

  /* ── places near the route ── */
  async function runSuggest() {
    const cats = Object.keys(Geo.CATEGORIES).filter(k => state.prefs[k]), pts = placedStops();
    if (!cats.length) { announce('בחרו לפחות סוג אחד של מקום לחיפוש'); return; }
    if (!pts.length) { announce('סמנו קודם תחנה אחת לפחות במפה'); return; }
    if (suggestCtl) suggestCtl.abort();
    const ctl = suggestCtl = new AbortController(), sig = suggestSig();
    suggest = {status:'busy', items:[], sig}; selectedId = null;
    rerender();
    try {
      const path = routeState.data && !routeState.data.approx ? routeState.data.path : pts.map(x => [x.lat, x.lon]);
      const radius = Math.max(1000, Math.min(9000, state.detour * 300));
      const found = await Geo.nearby({path:path.length > 1 ? path : null, point:pts[Math.min(state.stage, pts.length - 1)], categories:cats, radius, signal:ctl.signal});
      if (suggestCtl !== ctl) return;
      const items = [];
      cats.forEach(c => items.push(...found.filter(x => x.cat === c).slice(0, 6)));
      suggest = {status:'done', items:items.map(x => ({...x, added:false})), sig};
    } catch {
      if (suggestCtl !== ctl) return;
      suggest = {status:'error', items:[], sig};
    }
    suggestCtl = null;
    rerender();
    currentSpread.querySelector('.dt-suggest, .dt-warn')?.scrollIntoView({block:'nearest'});
    announce(suggest.status === 'done' ? (suggest.items.length ? `נמצאו ${suggest.items.length} הצעות לאורך המסלול` : 'לא נמצאו הצעות בטווח הזה') : 'החיפוש לא הצליח כרגע');
  }

  /* ── "us", live: only when asked, never stored, never sent anywhere ── */
  function stopLive(message) {
    if (liveWatch != null) navigator.geolocation.clearWatch(liveWatch);
    liveWatch = null; live = null;
    invalidateMaps(); paintRoute();
    if (message) announce(message);
    root.querySelectorAll('[data-action="locate"]').forEach(b => { b.setAttribute('aria-pressed', 'false'); b.textContent = 'המיקום שלנו עכשיו'; });
  }
  function toggleLive() {
    if (liveWatch != null) { stopLive('מעקב המיקום הופסק'); return; }
    if (!navigator.geolocation) { announce('הדפדפן הזה לא מאפשר לאתר מיקום'); return; }
    announce('מבקשים אישור לגשת למיקום…');
    let first = true;
    liveWatch = navigator.geolocation.watchPosition(pos => {
      live = {lat:pos.coords.latitude, lon:pos.coords.longitude, accuracy:pos.coords.accuracy};
      invalidateMaps(); paintRoute();
      if (first) {
        first = false;
        mapInstances().forEach(m => m.reveal(live.lat, live.lon));
        announce('המיקום שלנו סומן במפה');
        root.querySelectorAll('[data-action="locate"]').forEach(b => { b.setAttribute('aria-pressed', 'true'); b.textContent = 'הפסקת מעקב מיקום'; });
      }
    }, err => {
      stopLive(err.code === 1 ? 'לא ניתן אישור למיקום. אפשר לסמן את התחנות ידנית במפה.' : 'לא הצלחנו לאתר את המיקום כרגע');
    }, {enableHighAccuracy:true, maximumAge:10000, timeout:25000});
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
  async function loadPhotos() {
    try {
      const db = await openDB();
      const data = await new Promise((resolve, reject) => {
        const req = db.transaction('photos', 'readonly').objectStore('photos').getAll();
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
      });
      photos = data.map(p => ({...p, persisted:true, url:URL.createObjectURL(p.file)}));
      if (busy) layoutDirty = true; else if (cursor >= 14 && cursor <= 17) refresh();
    } catch { /* no IndexedDB here: photos stay session-only */ }
  }
  const decodeImage = url => new Promise((resolve, reject) => { const i = new Image(); i.onload = resolve; i.onerror = reject; i.src = url; });
  async function importPhotos(files, day) {
    let count = 0, temporary = false, rejected = 0;
    for (const file of files) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) { rejected++; continue; }
      const url = URL.createObjectURL(file);
      try { await decodeImage(url); } catch { URL.revokeObjectURL(url); rejected++; continue; }
      const p = {id:uid(), day, file, name:file.name};
      let persisted = true;
      try { await photoWrite('put', p); } catch { temporary = true; persisted = false; }
      photos.push({...p, url, persisted}); count++;
    }
    if (busy) layoutDirty = true; else refresh();
    const added = count === 0 ? 'לא נוספו תמונות' : count === 1 ? 'תמונה אחת נוספה' : `${count} תמונות נוספו`;
    announce(added + (count ? (temporary ? ' · זמניות עד סגירת הדף' : ' ונשמרו במכשיר') : '') + (rejected ? ` · ${rejected} קבצים לא נתמכים או גדולים מדי` : ''));
  }

  /* ───────────── Booklet: export the book as a designed A5 PDF ───────────── */
  const coverText = {eyebrow:'A WEEKEND IN THE NORTH', headline:['גשם בדרך.', 'חום בבקתה.'], credit:'סטיב, רוני ורות · דצמבר 2026'};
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
      notes:state.notes, stickers:state.stickers, photos:byDay,
      assets:{journey:assets.journey, kitchen:assets.kitchen, stickers:'assets/stickers.webp', grain:'assets/paper-grain.png'}
    };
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
      state.stage = (state.stage + 1) % state.stops.length; save(); refresh();
      const here = state.stops[state.stage];
      announce(`אנחנו ב״${here.name}״`);
      if (Geo.placed(here)) mapInstances().forEach(m => m.reveal(here.lat, here.lon));
    }
    else if (action === 'stop') select(args.join(':'))
    else if (action === 'stopup') moveStopBy(args[0], -1)
    else if (action === 'stopdown') moveStopBy(args[0], 1)
    else if (action === 'stopedit') editStopDialog(args[0])
    else if (action === 'stopplace') startPlacing(args[0])
    else if (action === 'addplace') startPlacing(null)
    else if (action === 'locate') toggleLive()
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
    else if (action === 'export') exportBooklet();
    else if (action === 'exportcancel') { if (exporting) exporting.abort(); closeDialog(); }
    else if (action === 'sticker') {
      const i = Number(args[0]), sel = state.stickers[state.albumDay] || [], exists = sel.includes(i);
      state.stickers[state.albumDay] = exists ? sel.filter(x => x !== i) : [...sel, i];
      save(); refresh(); announce(exists ? 'המדבקה הוסרה מהעמוד בלבד' : 'המדבקה נוספה לעמוד של יום ' + state.albumDay);
    }
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (busy) return;
    if (t.dataset.item) { const item = state.lists[t.dataset.list].find(x => x.id === t.dataset.item); if (item) { item.done = t.checked; save(); refresh(); } }
    else if (t.dataset.ingredient) { state.ingredientChecks[t.dataset.ingredient] = t.checked; save(); }
    else if (t.dataset.pref) { state.prefs[t.dataset.pref] = t.checked; save(); refresh(); }
    else if (t.hasAttribute('data-detour')) { state.detour = Number(t.value); save(); refresh(); }
    else if (t.hasAttribute('data-album-day')) { state.albumDay = t.value; save(); refresh(); }
    else if (t.hasAttribute('data-quiet')) { state.quiet = t.checked; save(); announce(state.quiet || reduced.matches ? 'הדפים יתחלפו בלי תנועה' : 'הדפדוף התלת־ממדי פעיל'); }
    else if (t.id === 'dt-photo-input') { importPhotos([...t.files], root.querySelector('#dt-upload-day').value); }
    else if (t.closest('#dt-note-form')) captureDraft();
  });
  root.addEventListener('input', e => { if (e.target.closest('#dt-note-form')) captureDraft(); else if (e.target.hasAttribute('data-search-input')) search.q = e.target.value; });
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
    // Hebrew reading runs right to left: the next page lies to the left.
    if (e.key === 'ArrowLeft') { e.preventDefault(); turnBy(1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); turnBy(-1); }
  });
  $('dt-overlay').addEventListener('click', e => { if (e.target === $('dt-overlay')) closeDialog(); });
  spreadQuery.addEventListener('change', e => { captureDraft(); single = !e.matches; if (busy) { layoutDirty = true; return; } commitSpread(makeSpread(cursor)); });
  reduced.addEventListener('change', () => { if (!busy) refresh(); });
  window.addEventListener('beforeunload', captureDraft);

  setupGestures();
  commitSpread(makeSpread(cursor));
  pageStatus();
  loadPhotos();
  scheduleRoute(0);
})();
