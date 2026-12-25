/**
 * Food log helpers: the four tracked nutrients, amounts for combined meals, daily targets,
 * and the Google Sheets sync (an Apps Script web app the user deploys from her own sheet).
 * Classic <script> (also imported by the Node tests). Exposes globalThis.FoodLog.
 *
 * Nutrient values on a recipe are per one serving ("מנה אחת", or the recipe's serving_unit,
 * e.g. "לחמנייה"). sodium_mg / sugar_grams may be null: unknown (older recipes), never guessed as 0.
 *
 * Sync: every "אכלתי" change becomes one record keyed by `${date}|${slot}`. Records wait in a
 * localStorage outbox until the sheet confirms them, and the sheet replaces rows by key, so
 * resending is always safe (no duplicates).
 */
(function (root) {
  const NUTRIENTS = [
    { key: 'calories', label: 'קלוריות', short: 'קל׳', unit: 'קל׳', decimals: 0, max: 5000 },
    { key: 'protein_grams', label: 'חלבון', short: 'חלבון', unit: 'ג׳', decimals: 1, max: 300 },
    { key: 'sodium_mg', label: 'נתרן', short: 'נתרן', unit: 'מ״ג', decimals: 0, max: 10000 },
    // Added sugar only (sugar, honey, syrups, sweetened products), not the natural sugar of fruit, vegetables or milk.
    { key: 'sugar_grams', label: 'סוכר מוסף', short: 'סוכר מוסף', unit: 'ג׳', decimals: 1, max: 300 }
  ];
  const NUTRIENT_KEYS = NUTRIENTS.map(n => n.key);
  // Calories and protein have always existed (0 = not filled); sodium and sugar are new, so null = unknown.
  const OPTIONAL_KEYS = ['sodium_mg', 'sugar_grams'];

  const TARGETS_KEY = 'my_recipes_daily_targets';
  const SHEETS_URL_KEY = 'my_recipes_sheets_url';
  const OUTBOX_KEY = 'my_recipes_sheets_outbox';
  const SYNC_META_KEY = 'my_recipes_sheets_meta';
  const BATCH_SIZE = 40;

  const round = (n, decimals) => {
    const f = 10 ** decimals;
    return Math.round(n * f) / f;
  };

  /** A finite number ≥ 0, or null when missing / empty / not a number. */
  function optNum(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function nutrientDef(key) {
    return NUTRIENTS.find(n => n.key === key);
  }

  /** Clean nutrient values from any object: calories/protein default to 0, sodium/sugar to null. */
  function pickNutrients(src) {
    const out = {};
    NUTRIENTS.forEach(({ key, decimals }) => {
      const n = optNum(src && src[key]);
      out[key] = n === null ? (OPTIONAL_KEYS.includes(key) ? null : 0) : round(n, decimals);
    });
    return out;
  }

  /** Per-serving values × amount (unknown stays unknown). */
  function scaleNutrients(perServing, amount) {
    const a = optNum(amount) ?? 1;
    const base = pickNutrients(perServing);
    const out = {};
    NUTRIENTS.forEach(({ key, decimals }) => {
      out[key] = base[key] === null ? null : round(base[key] * a, decimals);
    });
    return out;
  }

  /**
   * Sum of nutrient values. A nutrient is null only when no item knows it; `missing` lists the
   * optional nutrients that some (not all) items don't know, so the total is a lower bound.
   */
  function sumNutrients(items) {
    const list = (Array.isArray(items) ? items : []).filter(Boolean);
    const out = { missing: [] };
    NUTRIENTS.forEach(({ key, decimals }) => {
      const known = list.map(i => optNum(i[key])).filter(v => v !== null);
      if (OPTIONAL_KEYS.includes(key) && known.length === 0) {
        out[key] = list.length ? null : 0;
      } else {
        out[key] = round(known.reduce((s, v) => s + v, 0), decimals);
      }
      if (OPTIONAL_KEYS.includes(key) && known.length > 0 && known.length < list.length) out.missing.push(key);
    });
    return out;
  }

  /** "1,850" / "12.5", or "—" when unknown. */
  function formatValue(key, value) {
    const def = nutrientDef(key);
    const n = optNum(value);
    if (n === null) return '—';
    return round(n, def ? def.decimals : 0).toLocaleString('he-IL');
  }

  /** "320 מ״ג נתרן", "12 ג׳ חלבון", "450 קל׳". Unknown → "נתרן ?" */
  function formatNutrient(key, value) {
    const def = nutrientDef(key);
    if (!def) return '';
    if (optNum(value) === null) return `${def.label} ?`;
    if (key === 'calories') return `${formatValue(key, value)} קל׳`;
    return `${formatValue(key, value)} ${def.unit} ${def.label}`;
  }

  /** One line with all four, e.g. "450 קל׳ · 20 ג׳ חלבון · 600 מ״ג נתרן · 8 ג׳ סוכר". */
  function nutrientLine(values, { skipUnknown = false } = {}) {
    return NUTRIENT_KEYS
      .filter(k => !(skipUnknown && optNum(values && values[k]) === null))
      .map(k => formatNutrient(k, values && values[k]))
      .join(' · ');
  }

  // ---------------------------------------------------------------------------
  // Amounts (how many servings of a recipe went into a meal)
  // ---------------------------------------------------------------------------
  const AMOUNT_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20];
  const FRACTIONS = { 0.25: '¼', 0.5: '½', 0.75: '¾' };

  function stepAmount(current, direction) {
    const n = optNum(current) ?? 1;
    const eps = 1e-9;
    if (direction > 0) return AMOUNT_STEPS.find(s => s > n + eps) ?? Math.floor(n) + 1;
    const lower = AMOUNT_STEPS.filter(s => s < n - eps);
    return lower.length ? lower[lower.length - 1] : AMOUNT_STEPS[0];
  }

  /** 0.5 → "½", 1.5 → "1½", 2 → "2", 0.3 → "0.3" */
  function formatAmount(amount) {
    const n = optNum(amount) ?? 1;
    const whole = Math.floor(n + 1e-9);
    const frac = round(n - whole, 2);
    if (!frac) return String(whole);
    if (FRACTIONS[frac]) return whole ? `${whole}${FRACTIONS[frac]}` : FRACTIONS[frac];
    return String(round(n, 2));
  }

  /** "לחמנייה × 2", "מנה × ½" */
  function amountLabel(unit, amount) {
    return `${String(unit || 'מנה').trim() || 'מנה'} × ${formatAmount(amount)}`;
  }

  // ---------------------------------------------------------------------------
  // Storage helpers (localStorage may be missing or full: never throw)
  // ---------------------------------------------------------------------------
  const store = () => {
    try { return root.localStorage || null; } catch { return null; }
  };
  function readJson(key, fallback) {
    try {
      const raw = store() && store().getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  function writeJson(key, value) {
    try { store().setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }

  // ---------------------------------------------------------------------------
  // My foods: single foods she eats often (tea, a mozzarella stick), values per ONE unit.
  // In a meal, a food is an item { foodId, amount, unit, per, name, quantity, ...scaled values }.
  // `per` is a snapshot, so editing or deleting a food never changes a meal already saved.
  // ---------------------------------------------------------------------------
  const FOODS_KEY = 'my_recipes_my_foods';
  const FOODS_SEEDED_KEY = 'my_recipes_my_foods_seeded';
  // Foods she asked to have added, in batches: each device gets every batch once, so only ever append a batch.
  // No sugar_grams = she gave no value for added sugar (unknown, not 0).
  const SEED_BATCHES = [
    [
      { name: 'אצבע מוצרלה עמק', unit: 'יחידה', calories: 59, protein_grams: 5.2, sodium_mg: 150.5, sugar_grams: 0 },
      { name: 'לחמניית קוטג׳', unit: 'לחמנייה', calories: 153, protein_grams: 6.5, sodium_mg: 300, sugar_grams: 0 },
      { name: 'תה בלי סוכר', unit: 'כוס', calories: 0, protein_grams: 0, sodium_mg: 0, sugar_grams: 0 }
    ],
    [
      { name: 'לחם מחמצת שיפון מלא', unit: 'פרוסה', calories: 90, protein_grams: 3, sodium_mg: 160 },
      { name: 'לחם כוסמין מלא כפרי', unit: 'פרוסה', calories: 95, protein_grams: 3.8, sodium_mg: 170 },
      { name: 'פריכונים מקמח מלא', unit: 'יחידה', calories: 19, protein_grams: 0.5, sodium_mg: 20 },
      { name: 'דניאלה פירות יער', unit: 'גביע 100 ג׳', calories: 135, protein_grams: 6, sodium_mg: 40 },
      { name: 'נקניקיות טבעול', unit: 'יחידה', calories: 105, protein_grams: 7.5, sodium_mg: 270 },
      { name: 'עוגיות אוראו', unit: 'עוגייה', calories: 53, protein_grams: 0.5, sodium_mg: 40 },
      { name: 'עוגיות ג׳אפה קייק', unit: 'עוגייה', calories: 46, protein_grams: 0.6, sodium_mg: 25 },
      { name: 'דובונים', unit: 'שקית 40 ג׳', calories: 205, protein_grams: 2, sodium_mg: 280 },
      { name: 'רדבול ללא סוכר', unit: 'פחית 250 מ״ל', calories: 8, protein_grams: 0, sodium_mg: 100, sugar_grams: 0 },
      { name: 'מונסטר ללא סוכר', unit: 'פחית 500 מ״ל', calories: 12, protein_grams: 0, sodium_mg: 370, sugar_grams: 0 }
    ],
    [
      { name: 'צ׳יטוס כאפה קטשופ', unit: 'שקית 55 ג׳', calories: 290, protein_grams: 3, sodium_mg: 218, sugar_grams: 2.9 }
    ]
  ];

  /** Per-unit values, kept precise (3 decimals): rounding happens only after multiplying by the amount. */
  function pickPerUnit(src) {
    const out = {};
    NUTRIENT_KEYS.forEach(key => {
      const n = optNum(src && src[key]);
      out[key] = n === null ? (OPTIONAL_KEYS.includes(key) ? null : 0) : round(n, 3);
    });
    return out;
  }

  /** For comparing names: spaces, case and the kinds of geresh / quotes don't matter. */
  function foodNameKey(name) {
    return String(name || '').trim().replace(/\s+/g, ' ').replace(/[׳’‘`´]/g, "'").replace(/[״“”]/g, '"').toLowerCase();
  }

  function cleanFood(food) {
    const name = String((food && food.name) || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!name) return null;
    return {
      id: String(food.id || `food_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`),
      name,
      unit: String(food.unit || '').trim().slice(0, 30) || 'יחידה',
      ...pickPerUnit(food),
      usedAt: Number(food.usedAt) || 0
    };
  }

  /** Every saved food, most recently used first. */
  function getFoods() {
    const raw = readJson(FOODS_KEY, []);
    return (Array.isArray(raw) ? raw : []).filter(f => f && f.id).map(cleanFood).filter(Boolean)
      .sort((a, b) => b.usedAt - a.usedAt || a.name.localeCompare(b.name, 'he'));
  }

  const getFood = id => getFoods().find(f => f.id === String(id)) || null;

  function findFoodByName(name) {
    const key = foodNameKey(name);
    return key ? getFoods().find(f => foodNameKey(f.name) === key) || null : null;
  }

  /** Adds a food, or updates the one with the same id. → { food } or { error: 'name' | 'exists' | 'storage' }. */
  function saveFood(food) {
    const clean = cleanFood(food);
    if (!clean) return { error: 'name' };
    const same = findFoodByName(clean.name);
    if (same && same.id !== clean.id) return { error: 'exists', food: same };
    const rest = getFoods().filter(f => f.id !== clean.id);
    return writeJson(FOODS_KEY, [clean, ...rest]) ? { food: clean } : { error: 'storage' };
  }

  function deleteFood(id) {
    return writeJson(FOODS_KEY, getFoods().filter(f => f.id !== String(id)));
  }

  /** Marks a food as just used, so it moves to the front. */
  function touchFood(id) {
    writeJson(FOODS_KEY, getFoods().map(f => (f.id === String(id) ? { ...f, usedAt: Date.now() } : f)));
  }

  /**
   * Adds the batches this device hasn't had yet (the key holds how many it had). A food she deleted stays deleted,
   * and one she already saved under the same name keeps her values.
   */
  function seedFoods() {
    let done;
    try { done = Number(store().getItem(FOODS_SEEDED_KEY)) || 0; } catch { return; }
    for (; done < SEED_BATCHES.length; done++) {
      if (!SEED_BATCHES[done].every(f => saveFood(f).error !== 'storage')) return;
      try { store().setItem(FOODS_SEEDED_KEY, String(done + 1)); } catch { return; }
    }
  }

  function scalePerUnit(per, amount) {
    const out = {};
    NUTRIENTS.forEach(({ key, decimals }) => { out[key] = per[key] === null ? null : round(per[key] * amount, decimals); });
    return out;
  }

  function foodMealItem(food, amount = 1) {
    return scaleFoodItem({ foodId: String(food.id), name: food.name, unit: food.unit, per: pickPerUnit(food) }, amount);
  }

  /** The same meal item with another amount, computed from its own per-unit snapshot. */
  function scaleFoodItem(item, amount) {
    const a = optNum(amount) || 1;
    const unit = String(item.unit || '').trim() || 'יחידה';
    const old = optNum(item.amount) || 1;
    const per = pickPerUnit(item.per || Object.fromEntries(NUTRIENT_KEYS.map(k => {
      const n = optNum(item[k]);
      return [k, n === null ? null : n / old];
    })));
    return {
      foodId: String(item.foodId), amount: a, unit, per,
      name: String(item.name || '').slice(0, 80),
      quantity: amountLabel(unit, a),
      ...scalePerUnit(per, a)
    };
  }

  /** Foods in a meal with their current values (deleted foods keep their snapshot). For new log entries only. */
  function refreshFoodItems(items) {
    const foods = getFoods();
    return (items || []).map(it => {
      const food = it && it.foodId && foods.find(f => f.id === String(it.foodId));
      return food ? foodMealItem(food, it.amount) : it;
    });
  }

  /**
   * How many units a written quantity holds: "3 עוגיות" → 3, "½ כוס" → 0.5, "2 יחידות" → 2.
   * Weights, volumes and anything unclear are one unit ("150 גרם" is one portion of 150 g).
   */
  function quantityCount(quantity) {
    const q = String(quantity || '').trim();
    const FR = { '¼': 0.25, '½': 0.5, '¾': 0.75 };
    const m = q.match(/^(\d+(?:\.\d+)?)?\s*([¼½¾])?(?:\s*\/\s*(\d+))?\s*(.*)$/);
    if (!m || (!m[1] && !m[2])) return 1;
    let n = (Number(m[1]) || 0) + (FR[m[2]] || 0);
    if (m[3]) n = Number(m[3]) ? n / Number(m[3]) : 0;
    if (/^[-–%]/.test(m[4]) || /^(גרם|גר|ג['׳]?|ק["״]?ג|קילו|מ["״]?ל|מיליליטר|ליטר|ל['׳]|g|kg|ml|l)(?=$|[\s,.)(])/i.test(m[4])) return 1;
    return n > 0 && n <= 50 ? round(n, 3) : 1;
  }
  // ---------------------------------------------------------------------------
  // Daily targets (optional; set with the dietitian)
  // ---------------------------------------------------------------------------
  function getTargets() {
    const raw = readJson(TARGETS_KEY, {});
    const out = {};
    NUTRIENT_KEYS.forEach(k => {
      const n = optNum(raw[k]);
      out[k] = n && n > 0 ? n : null;
    });
    return out;
  }

  function saveTargets(targets) {
    const clean = {};
    NUTRIENT_KEYS.forEach(k => {
      const n = optNum(targets && targets[k]);
      if (n && n > 0) clean[k] = n;
    });
    return writeJson(TARGETS_KEY, clean);
  }

  /** Calories/protein/sugar/sodium: is `value` over a daily limit? Protein is a goal to reach, not a limit. */
  function isOverTarget(key, value, targets = getTargets()) {
    const t = targets[key];
    const n = optNum(value);
    if (!t || n === null || key === 'protein_grams') return false;
    return n > t;
  }

  // ---------------------------------------------------------------------------
  // Google Sheets sync
  // ---------------------------------------------------------------------------
  const SHEETS_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec\/?$/;

  function normalizeSheetsUrl(url) {
    const u = String(url || '').trim();
    return SHEETS_URL_RE.test(u) ? u.replace(/\/$/, '') : '';
  }

  function getSheetsUrl() {
    try { return normalizeSheetsUrl(store() && store().getItem(SHEETS_URL_KEY)); } catch { return ''; }
  }

  function setSheetsUrl(url) {
    const clean = normalizeSheetsUrl(url);
    try {
      if (clean) store().setItem(SHEETS_URL_KEY, clean);
      else store().removeItem(SHEETS_URL_KEY);
    } catch {}
    return clean;
  }

  const getOutbox = () => readJson(OUTBOX_KEY, {});
  const getMeta = () => readJson(SYNC_META_KEY, {});
  const setMeta = patch => writeJson(SYNC_META_KEY, { ...getMeta(), ...patch });

  /** "שקית אחת (כ-40 ג׳)" → "שקית אחת, כ-40 ג׳"; "פרוסה × 1" → "פרוסה"; a bare "מנה" says nothing. */
  function compactQuantity(quantity) {
    const q = String(quantity || '').trim()
      .replace(/\s*\(([^()]*)\)/g, ', $1')
      .replace(/\s*[×x]\s*1$/, '')
      .trim();
    return q === 'מנה' || q === 'מנה אחת' ? '' : q;
  }

  /** All items of a meal in one cell: "אצבע מוצרלה (יחידה אחת) + קרמבו (שקית אחת, כ-40 ג׳)". */
  function itemsSummary(items) {
    return items.map(i => {
      const name = String(i.name || '').trim();
      const q = compactQuantity(i.quantity);
      return q ? `${name} (${q})` : name;
    }).filter(Boolean).join(' + ').slice(0, 500);
  }

  /**
   * One meal as the sheet stores it: a single row, all items in one cell, nutrient totals.
   * (The sheet writes a row per item; sending one combined item keeps the meal on one row
   * without changing the Apps Script.) `entry` is an eaten-log entry
   * ({ title, meal, at, items: [{ name, quantity, ...nutrients }], ...nutrients }), or null to delete.
   */
  function buildRecord(date, slotKey, day, entry) {
    const key = `${date}|${slotKey}`;
    if (!entry) return { key, op: 'delete', date };
    // Entries saved before items existed keep only totals (named protein / sodium / sugar).
    const fallback = {
      name: entry.title,
      quantity: '',
      calories: entry.calories,
      protein_grams: entry.protein_grams ?? entry.protein,
      sodium_mg: entry.sodium_mg ?? entry.sodium,
      sugar_grams: entry.sugar_grams ?? entry.sugar
    };
    const list = Array.isArray(entry.items) && entry.items.length ? entry.items : [fallback];
    const { missing, ...totals } = sumNutrients(list.map(pickNutrients));
    const items = [{ name: itemsSummary(list) || String(entry.title || '').slice(0, 160), quantity: '', ...totals }];
    return {
      key,
      op: 'upsert',
      date,
      day: String(day || ''),
      meal: String(entry.meal || ''),
      title: String(entry.title || '').slice(0, 160),
      at: Number(entry.at) || Date.now(),
      items
    };
  }

  let flushTimer = null;
  let flushing = null;

  function queue(record) {
    if (!record || !record.key) return;
    const box = getOutbox();
    box[record.key] = { ...record, queuedAt: Date.now() + Math.random() };
    writeJson(OUTBOX_KEY, box);
    scheduleFlush();
  }

  function scheduleFlush(delay = 1500) {
    if (!getSheetsUrl()) return;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => { flush().catch(() => {}); }, delay);
  }

  async function postToSheet(url, payload) {
    const fetchFn = root.fetch;
    if (typeof fetchFn !== 'function') throw new Error('אין חיבור לרשת בדפדפן הזה');
    let res;
    try {
      // text/plain keeps this a "simple" request (no CORS preflight, which Apps Script can't answer).
      res = await fetchFn(url, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
    } catch {
      throw new Error('לא הצלחתי להגיע לגיליון. בדקי שיש אינטרנט ושהכתובת נכונה.');
    }
    const text = await res.text().catch(() => '');
    let data = null;
    try { data = JSON.parse(text); } catch {}
    if (!data) {
      throw new Error(res.ok
        ? 'הגיליון לא ענה כמו שצריך. בדקי שבפריסה בחרת Web app, ו-"Anyone" בשדה מי יכול לגשת.'
        : `הגיליון החזיר שגיאה (${res.status}).`);
    }
    if (!data.ok) throw new Error(String(data.error || 'הגיליון דחה את הבקשה'));
    return data;
  }

  /** Sends everything waiting in the outbox. Resolves to { sent, pending } (never rejects on network errors). */
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      const url = getSheetsUrl();
      let sent = 0;
      try {
        if (!url) return { sent, pending: Object.keys(getOutbox()).length };
        if (root.navigator && root.navigator.onLine === false) return { sent, pending: Object.keys(getOutbox()).length };
        for (let pass = 0; pass < 20; pass++) {
          const batch = Object.values(getOutbox()).sort((a, b) => a.queuedAt - b.queuedAt).slice(0, BATCH_SIZE);
          if (batch.length === 0) break;
          await postToSheet(url, {
            type: 'meals',
            version: 1,
            records: batch.map(({ queuedAt, ...r }) => r),
            targets: getTargets()
          });
          // Drop only what was sent; a record changed meanwhile has a new queuedAt and stays.
          const box = getOutbox();
          batch.forEach(r => { if (box[r.key] && box[r.key].queuedAt === r.queuedAt) delete box[r.key]; });
          writeJson(OUTBOX_KEY, box);
          sent += batch.length;
          setMeta({ lastSyncAt: Date.now(), lastError: '', totalSent: (getMeta().totalSent || 0) + batch.length });
        }
      } catch (err) {
        setMeta({ lastError: err.message || 'שגיאה בשליחה לגיליון', lastErrorAt: Date.now() });
      }
      return { sent, pending: Object.keys(getOutbox()).length };
    })();
    return flushing.finally(() => { flushing = null; });
  }

  /** Checks the URL answers like our script. Throws with a Hebrew message. */
  async function ping(url) {
    const clean = normalizeSheetsUrl(url);
    if (!clean) throw new Error('הכתובת צריכה להיראות כך: https://script.google.com/macros/s/.../exec');
    return postToSheet(clean, { type: 'ping', version: 1 });
  }

  function syncStatus() {
    const meta = getMeta();
    return {
      connected: !!getSheetsUrl(),
      pending: Object.keys(getOutbox()).length,
      lastSyncAt: meta.lastSyncAt || null,
      lastError: meta.lastError || '',
      lastErrorAt: meta.lastErrorAt || null,
      totalSent: meta.totalSent || 0
    };
  }

  root.FoodLog = {
    NUTRIENTS, NUTRIENT_KEYS, OPTIONAL_KEYS, AMOUNT_STEPS,
    optNum, pickNutrients, scaleNutrients, sumNutrients,
    formatValue, formatNutrient, nutrientLine,
    stepAmount, formatAmount, amountLabel,
    getFoods, getFood, findFoodByName, saveFood, deleteFood, touchFood, seedFoods,
    foodMealItem, scaleFoodItem, refreshFoodItems, quantityCount, foodNameKey,
    getTargets, saveTargets, isOverTarget,
    normalizeSheetsUrl, getSheetsUrl, setSheetsUrl,
    compactQuantity, itemsSummary, buildRecord, queue, flush, scheduleFlush, ping, syncStatus,
    _keys: { TARGETS_KEY, SHEETS_URL_KEY, OUTBOX_KEY, SYNC_META_KEY }
  };
})(typeof window !== 'undefined' ? window : globalThis);
