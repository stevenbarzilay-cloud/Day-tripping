/* Daytripping / Book edition 6
   The whole app is the book. Browser-local data, no remote services.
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
      {name:'יוצאים מגבעתיים', note:'מים, מעילים וכל הדברים של הבוקר'},
      {name:'אצל איציק', note:'משאירים את הכלבה בידיים טובות'},
      {name:'חומוס ברמת ישי', note:'עוצרים לארוחת צהריים'},
      {name:'הצימר בקלע אלון', note:'פורקים, מכינים קפה ומתחילים לנוח'}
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
      state.stage = Math.min(Math.max(0, Number(state.stage) || 0), state.stops.length - 1);
    }
  } catch { storageAvailable = false; }

  /* Same query as the CSS: two pages only when there is room for a real spread. */
  const spreadQuery = matchMedia('(min-width:900px) and (min-height:560px) and (min-aspect-ratio:5/4)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clampPage = n => Math.max(0, Math.min(LAST, Number(n) || 0));
  let single = !spreadQuery.matches;
  let cursor = clampPage(state.cursor);
  let busy = false, pending = null, layoutDirty = false, printMode = false;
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
    const prevBtn = !printMode && (single || !left) ? turnButton('prev', n) : '';
    const nextBtn = !printMode && (single || left) ? turnButton('next', n) : '';
    return `<div class="dt-page-folio ${left ? 'dt-folio-left' : ''}">${prevBtn}<span class="dt-folio-mid"><span class="dt-folio-label">DAYTRIPPING · ${label}</span><span class="dt-folio-num">${String(n + 1).padStart(2, '0')}<span class="dt-folio-of"> / ${PAGE_COUNT}</span></span><span class="dt-folio-warn">השמירה חסומה</span></span>${nextBtn}</div>`;
  }
  const wrap = (n, content, kind = '', label = 'THE LITTLE GETAWAY') =>
    `<article class="dt-page ${kind}" data-page="${n}" aria-label="עמוד ${n + 1}"><div class="dt-page-inner">${content}</div>${folio(n, label)}</article>`;
  const selectDays = (value, attrs = '') => `<select ${attrs}>${days.map(d => `<option ${d === value ? 'selected' : ''}>${d}</option>`).join('')}</select>`;
  const swipeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M14 7l5 5-5 5"/></svg>';

  function listRows(key) {
    return state.lists[key].map(item => `<label class="dt-check-row ${item.done ? 'completed' : ''}"><input type="checkbox" data-list="${key}" data-item="${item.id}" ${item.done ? 'checked' : ''}><span class="dt-check-text">${esc(item.text)}</span><span class="dt-complete-label">${item.done ? (key === 'grocery' || key === 'pharmacy' ? 'נקנה' : 'מוכן') : 'להשלים'}</span></label>`).join('');
  }
  function listPage(n, key, printAll = false) {
    const buying = n === 3, groups = buying ? [['grocery','סופר'],['pharmacy','סופר־פארם']] : [['pack','אריזה'],['morning','בבוקר']];
    const arr = state.lists[key], done = arr.filter(x => x.done).length;
    return wrap(n, eyebrow(buying ? 'THE SHOPPING PAGES' : 'BEFORE WE GO') +
      `<h2>${buying ? 'עוד כמה דברים<br>בדרך.' : 'אורזים את<br>הדברים הקטנים.'}</h2>
       <div class="dt-small">סימון משלים פריט; ביטול הסימון מחזיר אותו לרשימה.</div>
       <div class="dt-controls dt-list-tabs">${groups.map(([k, t]) => `<button type="button" data-action="listgroup:${k}" aria-pressed="${key === k}">${t}</button>`).join('')}</div>
       <div class="dt-progress-row"><span>${groups.find(x => x[0] === key)[1]}</span><span>${done} מתוך ${arr.length}</span></div>
       <div class="dt-progress" role="progressbar" aria-label="השלמת הרשימה" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${arr.length}"><span style="width:${done / (arr.length || 1) * 100}%"></span></div>
       <div class="dt-page-content">${printAll ? groups.map(([k, t]) => `<h3>${t}</h3>${listRows(k)}`).join('') : listRows(key)}</div>
       <form class="dt-inline-form" data-form="item" data-list="${key}"><input type="text" name="text" aria-label="פריט חדש" placeholder="להוסיף עוד משהו…" required maxlength="200"><button class="dt-button secondary" type="submit">הוספה</button></form>`,
      '', buying ? 'SHOPPING' : 'PACKING');
  }
  function recipePage(n, index, printAll = false) {
    const r = recipes[index], amount = state.servings[index] || 2, mode = recipeMode[index] || 'ingredients';
    const ingr = r.ingredients.map(([name, qty, unit], j) => `<label class="dt-ingredient-row"><input type="checkbox" data-ingredient="${index}:${j}" ${state.ingredientChecks[index + ':' + j] ? 'checked' : ''}><span>${name}</span><b>${Number((qty * amount / 2).toFixed(2))} ${unit}</b></label>`).join('');
    const method = `<ol class="dt-method">${r.method.map(x => `<li>${x}</li>`).join('')}</ol><p class="dt-small">${r.tip}</p>`;
    return wrap(n,
      `<div class="dt-recipe-head">${eyebrow('THE CABIN COOKBOOK / ' + String(index + 1).padStart(2, '0'))}<h2>${r.title}</h2>
         <div class="dt-recipe-meta"><span>${r.when} · ${r.time}</span><div class="dt-serving"><span>${amount} מנות</span><button type="button" data-action="serving:${index}:-2" aria-label="פחות מנות" ${amount === 2 ? 'disabled' : ''}>−</button><button type="button" data-action="serving:${index}:2" aria-label="יותר מנות" ${amount === 8 ? 'disabled' : ''}>+</button></div></div></div>
       <div class="dt-recipe-tabs"><button type="button" data-action="recipeview:${index}:ingredients" aria-pressed="${mode === 'ingredients'}">מצרכים</button><button type="button" data-action="recipeview:${index}:method" aria-pressed="${mode === 'method'}">איך מכינים</button></div>
       <div class="dt-page-content">${printAll ? `<h3>מצרכים · ${amount} מנות</h3>${ingr}<h3>אופן ההכנה</h3>${method}` : mode === 'ingredients' ? ingr : method}</div>
       <div class="dt-recipe-foot">${button('מצרכים לקניות', 'recipebuy:' + index)}${button(index < 3 ? 'המתכון הבא' : 'לתוכן המתכונים', 'goto:' + (index < 3 ? n + 1 : 11), 'secondary')}</div>`,
      '', 'RECIPE ' + (index + 1));
  }
  function routePage(n) {
    return wrap(n, eyebrow('FROM HOME TO SOMEWHERE GOOD') +
      `<h2>כל עצירה<br>היא חלק מהסיפור.</h2><span class="dt-simulation-label">מסלול להדגמה · ללא מיקום חי</span>
       <div class="dt-page-content">${state.stops.map((stop, i) => `<div class="dt-route-stop ${state.stage === i ? 'active' : ''}"><span class="dt-route-n">${String(i + 1).padStart(2, '0')}</span><div><strong>${esc(stop.name)}</strong><div class="dt-small">${i < state.stage ? 'כבר עברנו · ' : i === state.stage ? 'כאן בהדגמה · ' : ''}${esc(stop.note)}</div></div></div>`).join('')}
         <form class="dt-inline-form" data-form="stop"><input name="text" type="text" placeholder="עוד עצירה בדרך…" aria-label="שם התחנה" required maxlength="150"><button class="dt-button secondary" type="submit">הוספה</button></form></div>
       <div class="dt-controls">${button(state.stage === state.stops.length - 1 ? 'חזרה לתחילת ההדגמה' : 'התקדמות במסלול', 'advance')}${button('הצעות בדרך', 'goto:5', 'secondary')}</div>`, '', 'THE ROUTE');
  }
  function alertsPage(n) {
    const missing = k => state.lists[k].filter(x => !x.done);
    let title = 'לפני שהדרך מתחילה.', message = 'בדקו את רשימת הבוקר. ההדגמה תציע עצירות לפי התחנה הפעילה והפריטים שעדיין חסרים.';
    if (state.stage === 1 && state.prefs.pharmacy && missing('pharmacy').length) { title = 'בית מרקחת על הדרך.'; message = 'בהדגמה זו יש הזדמנות לעצירה קצרה. עדיין חסר: ' + missing('pharmacy').map(x => x.text).join(', ') + '.'; }
    else if (state.stage === 2 && state.prefs.grocery && missing('grocery').length) { title = 'משלימים קניות לפני הבקתה.'; message = 'ברשימת הסופר נשארו ' + missing('grocery').length + ' פריטים. במוצר המחובר כאן יופיע עסק מאומת והזמן שהוא מוסיף לדרך.'; }
    else if (state.stage === 2 && state.prefs.play) { title = 'עוד רגע בשביל רות.'; message = 'פעילות מקורה קצרה יכולה להתאים לעצירה. זו דוגמת המלצה; לא נבדקו עסקים, שעות פתיחה או מרחק.'; }
    else if (state.stage === state.stops.length - 1) { title = 'הגענו. אפשר להאט.'; message = 'המסלול הסתיים. פותחים מתכון, מוזגים משהו חם ושומרים רגע אחד מהיום.'; }
    else if (state.stage > 0) { title = 'ממשיכים בנחת.'; message = 'אין תזכורת קניות פעילה בהתאם להעדפות ולרשימות כרגע.'; }
    return wrap(n, eyebrow('GOOD TIMING / LITTLE DETOURS') +
      `<h2>כשזה מתאים<br>לדרך שלנו.</h2><span class="dt-simulation-label">התרעות מדומות בלבד</span>
       <div class="dt-page-content"><div class="dt-alert-card"><strong>${title}</strong><p>${esc(message)}</p></div>${button('לרשימת הקניות', 'goto:3', 'secondary')}
         <h3>מה לחפש בדרך?</h3>${[['pharmacy','בתי מרקחת'],['grocery','סופרים'],['play','פעילות מקורה לרות'],['breaks','עצירת התרעננות']].map(([k, l]) => `<label class="dt-preference"><input type="checkbox" data-pref="${k}" ${state.prefs[k] ? 'checked' : ''}>${l}</label>`).join('')}
         <label class="dt-field"><span>סטייה רצויה · <b>${state.detour} דקות</b></span><input type="range" min="5" max="30" step="5" value="${state.detour}" data-detour aria-label="סטייה רצויה בדקות"></label>
         <p class="dt-small">ההעדפה נשמרת; חישוב מסלול וחיפוש עסקים יתווספו בחיבור לשירותי מפות.</p></div>`, '', 'ON THE WAY');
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
  function albumPage(n, day = state.albumDay, printAll = false) {
    const list = photos.filter(p => p.day === day), notes = state.notes.filter(x => x.day === day);
    return wrap(n, eyebrow('THE FAMILY SCRAPBOOK') +
      `<h2>${day === 'שישי' ? 'בדרך צפונה.' : day === 'שבת' ? 'חום בבקתה.' : 'עוד קצת יחד.'}</h2>
       <div class="dt-controls">${selectDays(day, 'data-album-day aria-label="יום באלבום"')}</div>
       <div class="dt-page-content">${list.length ? (printAll ? list : [list[0]]).map(p => `<figure class="dt-scrap-photo"><img src="${p.url}" alt="זיכרון שלכם מיום ${day}" data-action="zoom:${p.id}"><figcaption>${day} / רגע מהטיול שלנו</figcaption></figure>`).join('') : `<figure class="dt-scrap-photo"><div class="dt-photo-placeholder"><img src="${assets.journey}" alt=""><span>מקום לרגע שלכם</span></div><figcaption>התמונה הראשונה מהטיול תופיע כאן</figcaption></figure>`}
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
           <div class="dt-controls">${button('הדפסת ספר המסע', 'print', 'secondary')}</div>
           <p class="dt-small" data-save-state>${saveText()}</p>
           <p class="dt-small">האיורים מקוריים לעיצוב הספר. הם אינם צילומים של מקום האירוח.</p></div></div>`, '', 'CONTENTS');
  }
  function pageHTML(n) {
    if (n === 0) return `<article class="dt-page dt-photo-cover" data-page="0" aria-label="כריכת הספר"><img src="${assets.journey}" alt="איור נוף גשום, בקתה ודרך בין הגבעות"><div class="dt-cover-lettering"><div>${eyebrow('A WEEKEND IN THE NORTH')}<div class="dt-cover-title">Day<br>tripping.</div></div><div class="dt-cover-bottom"><h2>גשם בדרך.<br>חום בבקתה.</h2><p class="dt-small">סטיב, רוני ורות · דצמבר 2026</p><p class="dt-swipe-hint">${swipeIcon}החליקו על הדף כדי לדפדף</p></div></div>${folio(0, 'VOLUME ONE')}</article>`;
    if (n === 1) return contentsPage(n);
    if (n === 2) return listPage(n, packGroup, printMode);
    if (n === 3) return listPage(n, shoppingGroup, printMode);
    if (n === 4) return routePage(n);
    if (n === 5) return alertsPage(n);
    if (n === 6) return wrap(n, `<span class="dt-ribbon" aria-hidden="true"></span><div class="dt-cook-title">${eyebrow('RECIPES FOR A LITTLE GETAWAY')}<h2>מטבח קטן.<br>תיאבון גדול.</h2><p class="dt-small">ארבעה מתכונים לחופשה איטית.<br>צמחוני, בלי בצל, עם מה שיש בבקתה.</p></div><img class="dt-kitchen-hero" src="${assets.kitchen}" alt="איור דפוס מקורי של פסטה, פטריות, שום וקפה על שולחן"><div class="dt-cover-actions"><span class="dt-small">קצת לבשל.<br>הרבה להיות יחד.</span>${button('למתכון הראשון', 'goto:7', 'accent')}</div>`, 'dt-cookbook-cover', 'THE CABIN COOKBOOK');
    if (n >= 7 && n <= 10) return recipePage(n, n - 7, printMode);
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
    if (n === 17) return albumPage(n, state.albumDay, printMode);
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
  function commitSpread(el) { $('dt-stage').replaceChildren(el); currentSpread = el; updateChrome(); }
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
      if (e.target.closest('textarea,select,input:not([type=checkbox])')) return;   // a checkbox has no horizontal meaning, so swiping may start on it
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
    overlay.querySelector('button')?.focus();
  }
  function closeDialog() {
    const overlay = $('dt-overlay');
    overlay.hidden = true; overlay.replaceChildren();
    const back = dialogReturn?.isConnected ? dialogReturn : bookmarkNav.querySelector('[aria-current=page]');
    back?.focus({preventScroll:true});
    dialogReturn = null;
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

  /* ───────────── Print: a real browser print view with every page's full content ───────────── */
  function buildPrint() {
    captureDraft();
    const pages = [];
    printMode = true;
    try {
      for (let i = 0; i < PAGE_COUNT; i++) {
        if ([12, 14, 15, 18].includes(i)) continue;
        if (i === 17) { for (const day of days) pages.push(albumPage(i, day, true)); }
        else pages.push(pageHTML(i));
      }
    } finally { printMode = false; }
    $('dt-print-root').innerHTML = pages.join('');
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
    else if (action === 'advance') { state.stage = (state.stage + 1) % state.stops.length; save(); refresh(); announce('תחנת ההדגמה עודכנה'); }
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
    else if (action === 'print') { buildPrint(); try { window.print(); } catch { announce('ההדפסה אינה זמינה בחלון הזה'); } }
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
  root.addEventListener('input', e => { if (e.target.closest('#dt-note-form')) captureDraft(); });
  root.addEventListener('submit', e => {
    if (!e.target.dataset.form) return;
    e.preventDefault();
    if (busy) return;
    const f = e.target, values = new FormData(f), text = String(values.get('text') || '').trim();
    if (!text) return;
    if (f.dataset.form === 'item') { state.lists[f.dataset.list].push({id:uid(), text, done:false}); save(); refresh(); announce('הפריט נוסף לרשימה'); }
    else if (f.dataset.form === 'stop') { state.stops.push({name:text, note:'תחנה שהוספתם למסלול'}); save(); refresh(); announce('התחנה נוספה למסלול'); }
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
    if (e.target.closest('textarea,select,input:not([type=checkbox])')) return;
    // Hebrew reading runs right to left: the next page lies to the left.
    if (e.key === 'ArrowLeft') { e.preventDefault(); turnBy(1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); turnBy(-1); }
  });
  $('dt-overlay').addEventListener('click', e => { if (e.target === $('dt-overlay')) closeDialog(); });
  spreadQuery.addEventListener('change', e => { captureDraft(); single = !e.matches; if (busy) { layoutDirty = true; return; } commitSpread(makeSpread(cursor)); });
  reduced.addEventListener('change', () => { if (!busy) refresh(); });
  window.addEventListener('beforeprint', buildPrint);
  window.addEventListener('beforeunload', captureDraft);

  setupGestures();
  commitSpread(makeSpread(cursor));
  pageStatus();
  loadPhotos();
})();
