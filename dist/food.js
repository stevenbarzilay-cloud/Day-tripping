/* Daytripping — the food we ate, from the web.

   A recipe for a dish, free and with no key: the cookbooks of Wikibooks. The Hebrew one (ספר מתכונים)
   is searched first; the English Cookbook is reached through the dish's name on the Hebrew Wikipedia.
   Only the dish's name is sent, and nothing is kept but the recipe you choose.

   With your own keys, each optional and kept only on this device:
   · Claude (Anthropic) writes a recipe in Hebrew, or puts a recipe found in English into Hebrew. Sent with
     the dish's name and what you wrote about it. The official Anthropic SDK is loaded the first time it is
     needed (vendor/claude-sdk.js, built by tools/build-claude-sdk.sh).
   · An OpenAI image model paints the dish in the style of the book's artwork, from the dish's photo or
     from its name and what you wrote. Sent with those and one of the book's paintings as the style to
     follow; the painting that comes back gets the same soft vintage colour pass as the book's artwork. */
(function () {
  'use strict';
  const HE_BOOKS = 'https://he.wikibooks.org', EN_BOOKS = 'https://en.wikibooks.org', HE_WIKI = 'https://he.wikipedia.org';
  const HE_SHELF = 'ספר מתכונים/', EN_SHELF = 'Cookbook:';
  const MODEL = 'claude-opus-5-5';
  const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

  /* Every failure carries a short code the app turns into words: offline, busy, service, nokey, badkey,
     denied, verify, credit, refused, blocked, long, nomodel, drawing, sdk, aborted. */
  class FoodError extends Error { constructor(code) { super(code); this.code = code; } }
  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(new FoodError('aborted')); }, {once: true});
  });

  /* ── Wikibooks and Wikipedia ── */
  async function wiki(host, params, signal) {
    const url = new URL(host + '/w/api.php');
    for (const [k, v] of Object.entries({...params, format: 'json', formatversion: '2', origin: '*'})) url.searchParams.set(k, v);
    for (let attempt = 0; ; attempt++) {
      if (signal && signal.aborted) throw new FoodError('aborted');
      let res = null;
      try { res = await fetch(url, {signal, credentials: 'omit'}); }
      catch (e) { if (signal && signal.aborted) throw new FoodError('aborted'); }
      // no answer, or a busy one (Wikimedia briefly turns away too many requests): one more try
      if (!res || res.status === 429 || res.status >= 500) {
        if (attempt < 1) { await sleep(2500, signal); continue; }
        throw new FoodError(res ? 'busy' : 'offline');
      }
      if (!res.ok) throw new FoodError('service');
      const data = await res.json().catch(() => null);
      if (!data || data.error) throw new FoodError('service');
      return data;
    }
  }

  /* Words of a dish's name, for searching and for telling how well a page's title fits it. */
  const STOP = new Set(['של', 'עם', 'על', 'את', 'או', 'גם', 'בלי', 'כמו', 'ליד', 'אצל', 'מתכון', 'the', 'of', 'and', 'with', 'a', 'an', 'in', 'recipe']);
  const norm = s => String(s || '').normalize('NFC').replace(/[֑-ׇ]/g, '').replace(/[׳`’]/g, "'").toLowerCase();
  const words = s => norm(s).split(/[^\p{L}\p{N}']+/u).filter(w => w.length > 1 && !STOP.has(w));
  const hebrew = s => /[א-ת]/.test(s);
  // Hebrew glues small words to the front of a word (ה, ב, ל, ו, מ, ש, כ): try the word without them too
  const stems = w => {
    const out = [w];
    if (hebrew(w) && w.length > 3 && /^[והבלמשכ]/.test(w)) out.push(w.slice(1));
    if (hebrew(w) && w.length > 4 && /^(וה|שה|וב|ול|מה|בה|כש|לה|שב|של|וש)/.test(w)) out.push(w.slice(2));
    return out;
  };
  function distance(a, b) {
    let prev = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row;
    }
    return prev[b.length];
  }
  // close enough to be the same word: Shakshouka / Shakshuka, חומוס / החומוס
  const near = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && distance(a, b) <= (Math.max(a.length, b.length) > 7 ? 2 : 1));
  function fit(query, title) {
    const q = words(query), t = words(title);
    const hits = q.filter(w => t.some(x => stems(w).some(s => stems(x).some(y => near(s, y))))).length;
    return {hits, extra: Math.max(0, t.length - hits)};
  }

  /* For the system check: does the Hebrew cookbook answer? One small request that sends nothing of ours. */
  async function reach(signal) {
    const d = await wiki(HE_BOOKS, {action: 'query', meta: 'siteinfo', siprop: 'general'}, signal);
    if (!d.query || !d.query.general) throw new FoodError('service');
  }

  /* Recipes in Hebrew, from ספר מתכונים on Wikibooks: [{site, title, label}], best first. */
  async function searchHebrew(name, signal) {
    const ws = words(name);
    if (!ws.length) return [];
    const ask = q => wiki(HE_BOOKS, {action: 'query', list: 'search', srsearch: q + ' prefix:' + HE_SHELF, srlimit: '8', srprop: ''}, signal)
      .then(d => (d.query && d.query.search) || []);
    let found = await ask(ws.join(' '));
    if (!found.length && ws.length > 1) found = await ask([...new Set(ws.flatMap(stems))].join(' OR '));
    return found.map((p, i) => ({site: 'he', title: p.title, label: p.title.slice(HE_SHELF.length).replace(/\//g, ' · '), order: i, score: fit(name, p.title.slice(HE_SHELF.length))}))
      .filter(p => p.score.hits && !/^(אודות|איך|על )/.test(p.label))
      .sort((a, b) => b.score.hits - a.score.hits || a.score.extra - b.score.extra || a.order - b.order)
      .slice(0, 4).map(({site, title, label}) => ({site, title, label}));
  }

  /* A dish's name in English, from its article on the Hebrew Wikipedia: ['Shakshouka']. */
  async function englishNames(name, signal) {
    if (!hebrew(name)) return [name.trim()].filter(Boolean);
    const ws = words(name);
    if (!ws.length) return [];
    // the article named most like the dish ("שקשוקה" rather than a market that mentions it)
    const ask = q => wiki(HE_WIKI, {action: 'query', generator: 'search', gsrsearch: q, gsrlimit: '3', gsrnamespace: '0', prop: 'langlinks', lllang: 'en', redirects: '1'}, signal)
      .then(d => ((d.query && d.query.pages) || []).map(p => ({p, f: fit(name, p.title)})).filter(x => x.f.hits)
        .sort((a, b) => b.f.hits - a.f.hits || a.f.extra - b.f.extra || a.p.index - b.p.index)
        .map(x => x.p.langlinks && x.p.langlinks[0] && x.p.langlinks[0].title).filter(t => t && !/cuisine|^list of/i.test(t)));
    let names = await ask(ws.join(' '));
    if (!names.length && ws.length > 1) names = await ask(ws[0]);
    return names.slice(0, 2);
  }

  /* Recipes in English, from the Wikibooks Cookbook: [{site, title, label, english}], best first. */
  async function searchEnglish(name, signal) {
    for (const en of await englishNames(name, signal)) {
      const d = await wiki(EN_BOOKS, {action: 'query', generator: 'search', gsrsearch: en, gsrnamespace: '102', gsrlimit: '8', prop: 'categories', clcategories: 'Category:Recipes', cllimit: 'max'}, signal);
      const pages = ((d.query && d.query.pages) || []).filter(p => p.title.startsWith(EN_SHELF) && !/cuisine|table of contents|^cookbook:recipes/i.test(p.title))
        .map(p => {
          const label = p.title.slice(EN_SHELF.length), f = fit(en, label), recipe = !!(p.categories && p.categories.length);
          return {site: 'en', title: p.title, label, english: en, order: p.index, recipe, rank: f.hits * 2 - f.extra * .3 + (recipe ? 1 : 0), hits: f.hits};
        })
        // a page in the Recipes category, or one named like the dish (some recipes miss the category)
        .filter(p => p.hits && (p.recipe || p.rank >= 1.5))
        .sort((a, b) => b.rank - a.rank || a.order - b.order);
      if (pages.length) return pages.slice(0, 3).map(({site, title, label, english}) => ({site, title, label, english}));
    }
    return [];
  }

  /* ── Reading a recipe page: ingredients, method, a tip; a page may hold more than one version ── */
  const KINDS = [
    ['skip', /^(מקורות|קישורים|ראו גם|לקריאה נוספת|הערות שוליים|external|references|see also|sources|further reading|gallery)/i],
    ['tips', /(טיפ|עצות|הערות|וריאצי|גרסאות|notes|tips|variation)/i],
    ['ing', /(מצרכים|חומרים|רכיבים|ingredient)/i],
    ['steps', /(הכנ|אופן|הוראות|שלבים|procedure|method|direction|instruction|preparation|steps)/i],
    ['serve', /(הגשה|serving|to serve)/i],
  ];
  const kindOf = t => (KINDS.find(([, re]) => re.test(t)) || ['other'])[0];
  const GENERIC = /^(ה?מצרכים|ה?חומרים|ה?רכיבים|ingredients)$/i;
  const clean = t => String(t || '').replace(/\[(\d+|citation needed|דרוש מקור)\]/gi, '').replace(/\s+/g, ' ').trim().replace(/^[•·*–-]\s*/, '');
  const bare = t => t.replace(/(?<!\.)\.$/, '');

  function readRecipe(doc, site) {
    const root = doc.querySelector('.mw-parser-output') || doc.body;
    root.querySelectorAll('.mw-editsection, sup, .reference, style, script, link, .noprint, .metadata, .mbox-small, .navbox, .thumb, figure, .gallery').forEach(x => x.remove());
    // the box at the top: how many it serves and how long it takes
    const meta = [];
    const kids = [...root.children], firstHead = kids.findIndex(el => /^H[2-6]$/.test(el.tagName) || el.classList.contains('mw-heading'));
    const box = kids.find((el, i) => el.tagName === 'TABLE' && (firstHead < 0 || i < firstHead));
    if (box) {
      for (const tr of box.querySelectorAll('tr')) {
        const cells = [...tr.children];
        if (cells.length < 2) continue;
        const label = clean(cells[0].textContent).replace(/:$/, ''), value = clean(cells[1].textContent);
        if (!value) continue;
        if (/^(הגשה|מנות|סועדים|servings?|yield)$/i.test(label)) meta.push('הגשה: ' + value);
        else if (/^(זמן הכנה|זמן|time)$/i.test(label)) meta.push('זמן: ' + value);
      }
      box.remove();
    }
    // a short line in bold, or one ending with a colon, alone in its paragraph, is a heading or a label
    const pseudo = el => {
      if (el.tagName !== 'P') return '';
      const t = clean(el.textContent);
      if (!t || t.length > 40) return '';
      const bold = el.querySelector('b, strong');
      return t.endsWith(':') || (bold && clean(bold.textContent) === t) ? t.replace(/:$/, '').trim() : '';
    };
    const sections = [{title: '', level: 1, kind: 'lead', nodes: []}];
    for (const el of [...root.children]) {
      const h = /^H[2-6]$/.test(el.tagName) ? el : el.classList.contains('mw-heading') ? el.querySelector('h2, h3, h4, h5, h6') : null;
      if (h) { const t = clean(h.textContent); sections.push({title: t, level: +h.tagName[1], kind: kindOf(t), nodes: []}); continue; }
      const p = pseudo(el);
      if (p && kindOf(p) !== 'other') { sections.push({title: p, level: 6, kind: kindOf(p), nodes: []}); continue; }
      sections[sections.length - 1].nodes.push(el);
    }
    const read = nodes => {
      const items = [], paras = [];
      const add = (t, into = items, prefix = '') => { t = clean(t); if (t.length > 1) into.push(prefix + t); };
      const list = (el, depth) => {
        for (const li of el.children) {
          if (li.tagName !== 'LI') continue;
          const own = li.cloneNode(true);
          own.querySelectorAll('ul, ol, dl').forEach(x => x.remove());
          add(own.textContent, items, depth ? '– ' : '');
          li.querySelectorAll(':scope > ul, :scope > ol').forEach(sub => list(sub, depth + 1));
        }
      };
      for (const el of nodes) {
        if (el.tagName === 'UL' || el.tagName === 'OL') list(el, 0);
        else if (el.tagName === 'DL') el.querySelectorAll('dt, dd').forEach(x => add(x.tagName === 'DT' ? clean(x.textContent).replace(/:?$/, ':') : x.textContent));
        else if (el.tagName === 'TABLE') el.querySelectorAll('tr').forEach(tr => { const cells = [...tr.querySelectorAll('td')].map(td => clean(td.textContent)).filter(Boolean); if (cells.length) add(cells.join(' · ')); });
        else if (el.tagName === 'P') { const label = pseudo(el); if (label) add(label + ':'); else add(el.textContent, paras); }
        else el.querySelectorAll('ul, ol').forEach(x => { if (!x.parentElement.closest('ul, ol')) list(x, 0); });
      }
      return {items, paras};
    };
    const variants = [], tips = [];
    let cur = null, group = '', parent = null;
    const fresh = () => { cur = {name: group, ingredients: [], steps: []}; variants.push(cur); return cur; };
    for (const s of sections.slice(1)) {
      let kind = s.kind, label = '';
      if (kind === 'other') {
        // a sub-heading under the ingredients or the method ("Optional", "לרוטב") belongs to them
        if (parent && s.level > parent.level) { kind = parent.kind; label = s.title; }
        else { if (s.level <= 2) { group = s.title; cur = null; } parent = null; continue; }
      } else parent = kind === 'skip' ? null : {kind, level: s.level};
      if (kind === 'skip') continue;
      const {items, paras} = read(s.nodes);
      if (kind === 'tips') { tips.push(...items, ...paras); continue; }
      if (kind === 'ing') {
        // ingredients after a method start the page's next version of the dish
        if (!cur || cur.steps.length) fresh();
        if (items.length && (label || (cur.ingredients.length && !GENERIC.test(s.title)))) cur.ingredients.push((label || s.title) + ':');
        cur.ingredients.push(...items.map(bare));
      } else {
        if (!cur) fresh();
        const lines = (items.length ? items : paras).map(t => t.replace(/^\d{1,2}[.)]\s+/, ''));
        if (label && lines.length) lines[0] = label + ': ' + lines[0];
        cur.steps.push(...lines);
      }
    }
    // a page with no headings at all: its first lists are the ingredients
    if (!variants.some(v => v.ingredients.length)) {
      const lead = read(sections[0].nodes);
      if (lead.items.length) (variants[0] || fresh()).ingredients = lead.items;
    }
    const note = [meta.join(' · '), tips[0] || ''].filter(Boolean).join('. ').slice(0, 600);
    return variants.filter(v => v.ingredients.length + v.steps.length >= 3 && (v.ingredients.length || v.steps.length > 1))
      .map(v => ({name: v.name, ingredients: v.ingredients.slice(0, 60).map(t => t.slice(0, 200)), steps: v.steps.slice(0, 40).map(t => t.slice(0, 1200)), note}));
  }

  /* One search result opened: [{title, ingredients, steps, note, source, url, lang}], one for each version on the page. */
  async function openRecipe(hit, signal) {
    const host = hit.site === 'he' ? HE_BOOKS : EN_BOOKS;
    const d = await wiki(host, {action: 'parse', page: hit.title, prop: 'text', redirects: '1', disableeditsection: '1', disabletoc: '1', disablelimitreport: '1'}, signal);
    const p = d.parse;
    if (!p || typeof p.text !== 'string') throw new FoodError('service');
    // DOMParser documents are inert: nothing in them runs or loads; only their text is read
    const doc = new DOMParser().parseFromString('<!doctype html><html><body>' + p.text + '</body></html>', 'text/html');
    const url = host + '/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':');
    const label = hit.site === 'he' ? p.title.replace(HE_SHELF, '').replace(/\//g, ' · ') : p.title.replace(EN_SHELF, '');
    return readRecipe(doc, hit.site).map(v => ({
      title: (v.name && v.name !== label ? label + ' · ' + v.name : label).slice(0, 150), ingredients: v.ingredients, steps: v.steps, note: v.note,
      source: hit.site === 'he' ? 'ויקיספר, ספר מתכונים (CC BY-SA)' : 'Wikibooks Cookbook (CC BY-SA)', url, lang: hit.site
    }));
  }

  /* ── Your own keys: Claude for recipes, OpenAI for paintings ── */
  function keyStore(store, looks) {
    const k = {
      read() { try { const v = JSON.parse(localStorage.getItem(store) || 'null'); return v && typeof v.key === 'string' ? v : null; } catch { return null; } },
      get() { const v = k.read(); return v ? v.key : ''; },
      set(key, extra = {}) { localStorage.setItem(store, JSON.stringify({key, saved: Date.now(), ...extra})); },
      clear() { localStorage.removeItem(store); },
      has() { return !!k.get(); },
      // enough to recognise it, never the whole key
      hint() { const v = k.get(); return v ? (v.match(/^sk-(ant|proj|svcacct|admin)-/) || ['sk-'])[0] + '…' + v.slice(-4) : ''; },
      looksRight: v => looks.test(String(v || '').trim())
    };
    return k;
  }
  const key = keyStore('daytripping-ai-v1', /^sk-ant-[A-Za-z0-9_-]{20,}$/);
  const artKey = keyStore('daytripping-openai-v1', /^sk-(?!ant-)[A-Za-z0-9_-]{20,}$/);

  let sdk = null;
  function loadSdk() {
    if (window.DaytrippingClaude) return Promise.resolve(window.DaytrippingClaude.Anthropic);
    return sdk || (sdk = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/claude-sdk.js';
      s.onload = () => window.DaytrippingClaude ? resolve(window.DaytrippingClaude.Anthropic) : reject(new FoodError('sdk'));
      s.onerror = () => { sdk = null; s.remove(); reject(new FoodError('sdk')); };
      document.head.appendChild(s);
    }));
  }
  async function claude(k = key.get()) {
    if (!k) throw new FoodError('nokey');
    const Anthropic = await loadSdk();
    return {c: new Anthropic({apiKey: k, dangerouslyAllowBrowser: true}), A: Anthropic};
  }
  function aiError(e, A) {
    if (e instanceof FoodError) return e;
    if (e instanceof A.APIUserAbortError) return new FoodError('aborted');
    if (e instanceof A.AuthenticationError) return new FoodError('badkey');
    if (e instanceof A.PermissionDeniedError) return new FoodError('denied');
    if (e instanceof A.PaymentRequiredError) return new FoodError('credit');
    if (e instanceof A.NotFoundError) return new FoodError('denied');   // the model is not open to this key
    if (e instanceof A.RateLimitError || (A.OverloadedError && e instanceof A.OverloadedError)) return new FoodError('busy');
    if (e instanceof A.APIConnectionError) return new FoodError('offline');
    return new FoodError('service');
  }
  // what the family told us about the dish, for Claude
  const about = d => [`המנה: ${d.name}`, d.where && `איפה אכלנו אותה: ${d.where}`, d.chapter && `בפרק של המסע: ${d.chapter}`, d.note && `מה זכור לנו ממנה: ${d.note}`].filter(Boolean).join('\n');

  /* Checks a key before it is kept: asks Anthropic about the model the book uses (no charge). */
  async function checkKey(k) {
    const {c, A} = await claude(String(k || '').trim());
    try { await c.models.retrieve(MODEL); }
    catch (e) { throw aiError(e, A); }
  }

  const RECIPE_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['title', 'servings', 'time', 'ingredients', 'steps', 'tip'],
    properties: {
      title: {type: 'string'}, servings: {type: 'string'}, time: {type: 'string'},
      ingredients: {type: 'array', items: {type: 'string'}}, steps: {type: 'array', items: {type: 'string'}}, tip: {type: 'string'}
    }
  };
  const RECIPE_SYSTEM = `You help a family keep an illustrated travel journal that becomes a printed book. For each dish they ate on the trip, the book holds a recipe so they can cook it again at home.

Write in natural, warm Hebrew, the way a good home cook in Israel writes a recipe: everyday measures (כוס, כף, כפית, גרם, מ"ל), oven temperatures in °C, and clear steps of one or two sentences. Aim for about 5–14 ingredients and 4–9 steps. "servings" and "time" are short phrases such as "4 סועדים" and "כ-40 דקות"; "tip" is one short sentence.

Use where they ate the dish and what they remember to choose the version they most likely had. If the name could mean more than one dish, choose the most likely one and mention it in the tip. Write the ingredient and step lines without numbers or bullet characters.`;

  /* A recipe in Hebrew by Claude: for the dish itself, or (from) the recipe found in English, put into Hebrew. */
  async function aiRecipe(dish, {from = null, signal} = {}) {
    const {c, A} = await claude();
    const task = from
      ? 'Put this recipe into Hebrew for the book. Keep its ingredients, quantities and order; use metric measures where natural.\n\n' + JSON.stringify({ingredients: from.ingredients, steps: from.steps, note: from.note})
      : 'Write the recipe for this dish.';
    let msg;
    try {
      msg = await c.beta.messages.create({
        model: MODEL, max_tokens: 16000,
        betas: [FALLBACK_BETA], fallbacks: 'default',
        output_config: {effort: 'low', format: {type: 'json_schema', schema: RECIPE_SCHEMA}},
        system: RECIPE_SYSTEM,
        messages: [{role: 'user', content: about(dish) + '\n\n' + task}]
      }, {signal});
    } catch (e) { throw aiError(e, A); }
    if (msg.stop_reason === 'refusal') throw new FoodError('refused');
    if (msg.stop_reason === 'max_tokens') throw new FoodError('long');
    let r = null;
    try { r = JSON.parse(msg.content.filter(b => b.type === 'text').map(b => b.text).join('')); } catch { /* checked below */ }
    const lines = (a, n, each) => (Array.isArray(a) ? a : []).map(x => clean(x).replace(/^\d{1,2}[.)]\s+/, '')).filter(Boolean).slice(0, n).map(x => x.slice(0, each));
    const recipe = r && {ingredients: lines(r.ingredients, 60, 200).map(bare), steps: lines(r.steps, 40, 1200)};
    if (!recipe || !recipe.ingredients.length || !recipe.steps.length) throw new FoodError('service');
    return {
      title: clean(r.title).slice(0, 150) || dish.name, ...recipe,
      note: [r.servings && 'הגשה: ' + clean(r.servings), r.time && 'זמן: ' + clean(r.time), clean(r.tip)].filter(Boolean).join(' · ').slice(0, 600),
      source: from ? (from.source + ', בתרגום של Claude').slice(0, 120) : 'נכתב בעזרת Claude', url: from ? from.url : '', lang: 'he'
    };
  }

  /* ── A painting of the dish, in the style of the book's artwork (OpenAI image models) ── */
  const OPENAI = 'https://api.openai.com/v1';
  // best first; the key's own list of models decides, and a model the key cannot use is skipped
  const ART_MODELS = ['gpt-image-2.6-sunburst', 'gpt-image-2.5-sunburst', 'gpt-image-2', 'gpt-image-1.5', 'gpt-image-1'];
  const STYLE_REF = 'assets/style/kitchen-ref.webp';   // the book's food painting, before its colour pass

  async function openai(path, {apiKey, method = 'GET', body = null}, signal) {
    let res;
    try { res = await fetch(OPENAI + path, {method, body, signal, credentials: 'omit', headers: {Authorization: 'Bearer ' + apiKey}}); }
    catch { throw new FoodError(signal && signal.aborted ? 'aborted' : 'offline'); }
    const data = await res.json().catch(() => null);
    if (res.ok && data) return data;
    const err = (data && data.error) || {}, said = String(err.message || '') + ' ' + String(err.code || '') + ' ' + String(err.type || '');
    if (res.status === 401) throw new FoodError('badkey');
    if (res.status === 403) throw new FoodError(/verif/i.test(said) ? 'verify' : 'denied');
    if (res.status === 429) throw new FoodError(/quota|billing|credit/i.test(said) ? 'credit' : 'busy');
    if (res.status === 404 || (res.status === 400 && /model/i.test(said) && /not.?found|does not exist|invalid|unsupported|not supported/i.test(said))) throw new FoodError('nomodel');
    if (res.status === 400 && /moderation|safety|content.?policy/i.test(said)) throw new FoodError('blocked');
    if (res.status === 402) throw new FoodError('credit');
    throw new FoodError(res.status >= 500 ? 'busy' : 'service');
  }

  /* Checks an OpenAI key before it is kept, and finds the painting model it may use (listing models costs nothing). */
  async function checkArtKey(k) {
    const apiKey = String(k || '').trim();
    try {
      const ids = ((await openai('/models', {apiKey})).data || []).map(m => m.id);
      const known = ART_MODELS.find(m => ids.includes(m));
      if (known) return known;
      // a newer model this book does not know by name yet
      return ids.filter(id => /^gpt-image-/.test(id) && !/mini|flare/.test(id)).sort().pop() || '';
    } catch (e) {
      if (e.code === 'denied') return '';   // a key that may not list models may still paint; found out when it does
      throw e;
    }
  }

  const blobOf = (b64, type) => { const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], {type}); };
  const loadImage = src => new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => reject(new FoodError('drawing')); im.src = src; });
  async function canvasOf(blob, maxSide) {
    const url = URL.createObjectURL(blob);
    try {
      const im = await loadImage(url);
      const k = Math.min(1, maxSide / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  const jpegOf = (c, q) => new Promise((resolve, reject) => c.toBlob(b => b ? resolve(b) : reject(new FoodError('drawing')), 'image/jpeg', q));

  /* The colour pass the book's artwork got (tools/soften_artwork.py): vermilion towards dusty rose, ochre towards
     sand, green and teal towards slate blue, a gentle desaturation, and blacks lifted as on a faded print. */
  function soften(px, sat = .74, fade = .08) {
    const sstep = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const paper = [.94 * 255, .91 * 255, .86 * 255];
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
      const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
      let h = 0, s = v > 1e-6 ? d / v : 0;
      if (d > 1e-6) h = (v === r ? ((((g - b) / d) % 6) + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
      const red = (h < .05 || h > .96 ? 1 : 0) * sstep(s, .5, .72);
      h = ((((h > .5 ? h - 1 : h) - .028 * red) % 1) + 1) % 1;
      s *= 1 - .22 * red;
      s *= 1 - .2 * sstep(h, .07, .10) * (1 - sstep(h, .16, .19));
      const green = sstep(h, .20, .27) * (1 - sstep(h, .50, .58));
      h = (h + .05 * green) % 1;
      s = Math.min(1, Math.max(0, s * (1 - .18 * green) * sat));
      const f6 = h * 6, k = Math.floor(f6) % 6, f = f6 - Math.floor(f6);
      const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
      const rgb = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][k];
      for (let j = 0; j < 3; j++) px[i + j] = Math.round((rgb[j] * (1 - fade)) * 255 + fade * paper[j]);
    }
  }

  const STYLE = 'a mid-century gouache and screen-print food painting with visible dry-brush texture and a slightly grainy, hand-printed finish; a soft, plain cream backdrop; a red tablecloth; warm, even light; simple vintage props';
  function artPrompt(d, english, fromPhoto) {
    const name = english && english.toLowerCase() !== String(d.name).toLowerCase() ? `${d.name} (${english})` : d.name;
    const known = [d.where && `We ate it at: ${d.where}.`, d.note && `What we remember about it: ${d.note}.`,
      d.ingredients && d.ingredients.length && `Its main ingredients: ${d.ingredients.slice(0, 10).join('; ')}.`].filter(Boolean).join(' ');
    const rules = 'Landscape. The dish is the hero, seen from a slight three-quarter angle on the table and filling about half of the frame. Keep the top third plain cream. No text, letters, labels, logos, hands or people.';
    return fromPhoto
      ? `The first image is a photo of a dish our family ate on a trip; the second image shows the illustration style of our printed travel album. Repaint the dish from the photo as a new illustration in exactly that style: ${STYLE}. Match the second image's palette, brushwork and level of detail. Keep the food true to the photo: what is on the plate, its colours and garnish, and the dish or pan it is served in. Replace the photo's background with the album's calm setting, with one or two simple props. The dish is ${name}. ${known} ${rules}`
      : `Paint a new illustration for our family's printed travel album, in exactly the style of the reference image: ${STYLE}. Match its palette, brushwork and level of detail, but not its dish or arrangement. The dish to paint is ${name}. ${known} Show it as it is really served, with two or three small props that suit it. ${rules}`;
  }

  /* An OpenAI image model paints the dish: from its photo (a Blob) if given, otherwise from its name and what
     we wrote. Returns {blob, w, h, model}: a JPEG with the book's colour pass. */
  async function illustrate(dish, {photo = null, signal} = {}) {
    const saved = artKey.read();
    if (!saved) throw new FoodError('nokey');
    const style = await fetch(STYLE_REF).then(r => r.ok ? r.blob() : null, () => null);
    if (!style) throw new FoodError('offline');
    // the dish's English name helps the model know it ("שקשוקה" → Shakshouka); never needed, so never waited on long
    let english = '';
    if (hebrew(dish.name)) {
      const quick = new AbortController(), t = setTimeout(() => quick.abort(), 6000);
      try { english = (await englishNames(dish.name, quick.signal))[0] || ''; } catch { /* the Hebrew name is enough */ }
      clearTimeout(t);
    }
    if (signal && signal.aborted) throw new FoodError('aborted');
    const picture = photo ? await jpegOf(await canvasOf(photo, 1280), .88) : null;
    const prompt = artPrompt(dish, english, !!picture);
    const models = saved.model ? [saved.model, ...ART_MODELS.filter(m => m !== saved.model)] : ART_MODELS;
    for (const model of models) {
      const form = new FormData();
      form.append('model', model);
      form.append('prompt', prompt);
      if (picture) form.append('image[]', picture, 'dish.jpg');
      form.append('image[]', style, 'style.webp');
      form.append('size', '1536x1024');
      form.append('quality', 'high');
      form.append('output_format', 'jpeg');
      form.append('output_compression', '92');
      form.append('n', '1');
      let data;
      try { data = await openai('/images/edits', {apiKey: saved.key, method: 'POST', body: form}, signal); }
      catch (e) { if (e.code === 'nomodel') continue; throw e; }
      const b64 = data && data.data && data.data[0] && data.data[0].b64_json;
      if (!b64) throw new FoodError('drawing');
      if (model !== saved.model) artKey.set(saved.key, {model});   // the model that answered, for next time
      const c = await canvasOf(blobOf(b64, 'image/jpeg'), 1600);
      const ctx = c.getContext('2d'), img = ctx.getImageData(0, 0, c.width, c.height);
      soften(img.data);
      ctx.putImageData(img, 0, 0);
      return {blob: await jpegOf(c, .9), w: c.width, h: c.height, model};
    }
    throw new FoodError('nomodel');
  }

  window.DaytrippingFood = {reach, searchHebrew, searchEnglish, openRecipe, readRecipe, key, artKey, checkKey, checkArtKey, aiRecipe, illustrate, soften, FoodError, model: MODEL};
})();
