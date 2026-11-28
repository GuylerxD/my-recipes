/**
 * Finding recipes: broad categories, difficulty levels, time ranges, ingredient and pantry
 * matching, and the filter that combines them. Pure functions, shared by the browser
 * (classic <script>) and the Node tests. Exposes globalThis.RecipeFinder.
 */
(function (root) {
  // ---------------------------------------------------------------------------
  // Categories: a few broad ones. A recipe may be in several.
  // ---------------------------------------------------------------------------
  const CATEGORIES = [
    'ארוחות בוקר',
    'מנות עיקריות',
    'מרקים',
    'תוספות',
    'לחמים ומאפים',
    'קינוחים',
    'נשנושים',
    'שייקים ומשקאות',
    'רטבים וממרחים'
  ];

  // Icon (Lucide symbol in index.html) for a category tile that has no photos yet.
  const CATEGORY_ICONS = {
    'ארוחות בוקר': 'egg-fried',
    'מנות עיקריות': 'utensils',
    'מרקים': 'soup',
    'תוספות': 'salad',
    'לחמים ומאפים': 'croissant',
    'קינוחים': 'ice-cream-bowl',
    'נשנושים': 'cookie',
    'שייקים ומשקאות': 'cup-soda',
    'רטבים וממרחים': 'cooking-pot'
  };

  // Older, narrower category names → the broad one that replaces them.
  const LEGACY_CATEGORIES = {
    'עוגות': 'קינוחים',
    'עוגיות': 'קינוחים',
    'קינוח': 'קינוחים',
    'ארוחת בוקר': 'ארוחות בוקר',
    'בוקר': 'ארוחות בוקר',
    'מנה עיקרית': 'מנות עיקריות',
    'עיקריות': 'מנות עיקריות',
    'מרק': 'מרקים',
    'תוספת': 'תוספות',
    'לחמים': 'לחמים ומאפים',
    'מאפים': 'לחמים ומאפים',
    'לחם': 'לחמים ומאפים',
    'נשנוש': 'נשנושים',
    'חטיפים': 'נשנושים',
    'משקאות': 'שייקים ומשקאות',
    'שייקים': 'שייקים ומשקאות',
    'רטבים': 'רטבים וממרחים',
    'ממרחים': 'רטבים וממרחים'
  };

  // Words that point to a category. "word*" matches any word that starts with it
  // ("עוג*" → עוגה, עוגת, עוגיות); a plain word must match whole (after ו/ה/ב/ל/מ/ש/כ).
  const CATEGORY_WORDS = {
    'ארוחות בוקר': ['בוקר', 'שקשוקה', 'חביתה', 'חביתת', 'מקושקשת', 'פנקייק*', 'וופל*', 'גרנולה', 'דייסה', 'דייסת', 'שיבולת', 'קוואקר', 'פרנץ', 'בראנץ', 'breakfast', 'pancake*', 'waffle*', 'granola', 'oatmeal', 'porridge', 'omelet*'],
    'מנות עיקריות': ['פסטה', 'ספגטי', 'לזניה', 'ריזוטו', 'קארי', 'תבשיל', 'מוקפץ', 'נודלס', 'טוקבוקי', 'פשטידה', 'פשטידת', 'קציצות', 'קציצת', 'בורגר', 'המבורגר', 'שניצל', 'פיצה', 'קיש', 'סלמון', 'פילה', 'טופו', 'מג\'דרה', 'מוסקה', 'ממולאים', 'ראמן', 'אורז מוקפץ', 'עיקרית', 'עיקריות', 'pasta', 'curry', 'lasagna', 'risotto', 'stew', 'noodles', 'pizza', 'quiche', 'burger', 'salmon', 'tofu'],
    'מרקים': ['מרק*', 'ציר', 'soup*', 'broth'],
    'תוספות': ['תוספת', 'תוספות', 'פירה', 'אורז', 'קוסקוס', 'פתיתים', 'קינואה', 'בורגול', 'צ\'יפס', 'תפוחי אדמה', 'ירקות צלויים', 'ירקות בתנור', 'סלט', 'side', 'rice', 'fries', 'mashed'],
    'לחמים ומאפים': ['לחם*', 'פיתה', 'פיתות', 'חלה', 'חלות', 'פוקאצ\'ה', 'פוקצ\'ה', 'בייגל*', 'מחמצת', 'באגט', 'בצק', 'מאפה', 'מאפים', 'בורקס', 'קרואסון*', 'ג\'בטה', 'טורטיה', 'לאפה', 'bread', 'focaccia', 'bagel*', 'dough', 'sourdough', 'buns', 'rolls'],
    'קינוחים': ['עוג*', 'קינוח*', 'גלידה', 'גלידת', 'מוס', 'בראוני*', 'מאפינס', 'מאפין', 'פודינג', 'טארט', 'פאי', 'שוקולד', 'סורבה', 'קרם', 'קרמבל', 'טירמיסו', 'מלבי', 'עוגיות', 'ופלים', 'dessert*', 'cake*', 'cookie*', 'brownie*', 'muffin*', 'pudding', 'ice cream', 'mousse', 'tiramisu'],
    'נשנושים': ['נשנוש*', 'חטיף*', 'סנאק*', 'כדורי אנרגיה', 'כדורי', 'קרקר*', 'פופקורן', 'מנצ\'יז', 'אגוזים קלויים', 'snack*', 'crackers', 'popcorn', 'energy balls', 'bites'],
    'שייקים ומשקאות': ['שייק', 'שייקים', 'סמוזי', 'משקה', 'משקאות', 'ברד', 'סלאשי', 'לימונדה', 'קפה', 'לאטה', 'תה', 'קקאו', 'smoothie*', 'shake', 'drink*', 'latte', 'lemonade', 'slush*'],
    'רטבים וממרחים': ['רוטב', 'רטבים', 'ממרח', 'ממרחים', 'פסטו', 'טחינה', 'מטבל', 'ריבה', 'קונפי', 'איולי', 'מיונז', 'ויניגרט', 'צ\'אטני', 'סלסה', 'דיפ', 'sauce', 'pesto', 'spread', 'dip', 'dressing', 'jam', 'confit', 'aioli']
  };

  const HEB_PREFIXES = 'והבלמשכ';

  function normalizeWordText(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[֑-ׇ]/g, '')
      .replace(/[׳`’]/g, '\'');
  }

  function tokenize(text) {
    return normalizeWordText(text).split(/[^a-zא-ת']+/).map(t => t.replace(/^'+|'+$/g, '')).filter(Boolean);
  }

  function wordVariants(token) {
    const out = [token];
    let t = token;
    for (let i = 0; i < 2 && t.length > 2 && HEB_PREFIXES.includes(t[0]); i++) {
      t = t.slice(1);
      out.push(t);
    }
    return out;
  }

  function textHasWord(tokens, joined, word) {
    if (word.includes(' ')) return joined.includes(word.replace(/\*$/, ''));
    if (word.endsWith('*')) {
      const stem = word.slice(0, -1);
      return tokens.some(tok => wordVariants(tok).some(v => v.startsWith(stem)));
    }
    return tokens.some(tok => wordVariants(tok).includes(word));
  }

  function categoriesInText(text) {
    const tokens = tokenize(text);
    const joined = ' ' + tokens.join(' ') + ' ';
    return CATEGORIES.filter(cat => (CATEGORY_WORDS[cat] || []).some(w => textHasWord(tokens, joined, w)));
  }

  function toList(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
      return value.split(',').map(s => s.trim()).filter(Boolean);
    }
    return [];
  }

  /**
   * Suggested broad categories for a recipe, from its own words. The name decides first;
   * the description only helps when the name says nothing. Meals that look like a full
   * dish (enough protein and calories) fall back to "מנות עיקריות".
   */
  function inferCategories(recipe) {
    if (!recipe) return [];
    const tags = toList(recipe.tags).map(String);
    const fromLegacy = [recipe.category, ...tags]
      .map(t => LEGACY_CATEGORIES[String(t || '').trim()] || (CATEGORIES.includes(String(t || '').trim()) ? String(t).trim() : ''))
      .filter(Boolean);
    const head = [recipe.title, recipe.category, recipe.appliance, tags.join(' ')].join(' ');
    let found = categoriesInText(head);
    if (found.length === 0) found = categoriesInText(recipe.description);

    // A "base prep" (sauce, spread or bread made ahead) is a sauce unless it's a bread.
    if (recipe.is_base_prep && !found.includes('לחמים ומאפים') && !found.includes('רטבים וממרחים')) found.push('רטבים וממרחים');
    // Ninja Creami → ice cream, Ninja Slushi → a drink
    if (tags.some(t => t.includes('קרימי'))) found.push('קינוחים');
    if (tags.some(t => t.includes('סלאשי'))) found.push('שייקים ומשקאות');

    // A dessert or a drink named after something else is still a dessert or a drink:
    // "פשטידת שוקולד" is not a main course.
    const sweet = found.includes('קינוחים') || found.includes('שייקים ומשקאות');
    if (sweet) found = found.filter(c => c !== 'מנות עיקריות' && c !== 'תוספות');

    if (found.length === 0) {
      const protein = Number(recipe.protein_grams) || 0;
      const calories = Number(recipe.calories) || 0;
      if (protein >= 18 && calories >= 300) found.push('מנות עיקריות');
    }
    return CATEGORIES.filter(c => found.includes(c) || fromLegacy.includes(c));
  }

  // ---------------------------------------------------------------------------
  // Difficulty: three levels
  // ---------------------------------------------------------------------------
  const DIFFICULTIES = ['קל', 'בינוני', 'מאתגר'];

  function normalizeDifficulty(value) {
    const s = String(value || '').trim().toLowerCase();
    if (!s) return 'בינוני';
    if (/קשה|מאתגר|מורכב|hard|difficult|challeng|advanced/.test(s)) return 'מאתגר';
    if (/בינוני|medium|moderate|intermediate/.test(s)) return 'בינוני';
    return 'קל'; // "קל", "קל מאוד", "ללא הכנה", easy
  }

  // ---------------------------------------------------------------------------
  // Time ranges (prep_time_minutes). Unknown time (0) matches none of them.
  // ---------------------------------------------------------------------------
  const TIME_RANGES = [
    { id: '15', label: 'עד 15 דק׳', max: 15 },
    { id: '30', label: 'עד 30 דק׳', max: 30 },
    { id: '60', label: 'עד שעה', max: 60 },
    { id: 'more', label: 'יותר משעה', min: 61 }
  ];

  function matchesTime(recipe, rangeId) {
    if (!rangeId) return true;
    const range = TIME_RANGES.find(r => r.id === rangeId);
    if (!range) return true;
    const m = Number(recipe && recipe.prep_time_minutes) || 0;
    if (m <= 0) return false;
    if (range.max) return m <= range.max;
    return m >= range.min;
  }

  // ---------------------------------------------------------------------------
  // Ingredients
  // ---------------------------------------------------------------------------
  // Spelling with or without a doubled letter ("עגבנייה" / "עגבניה") counts as the same word.
  function normalizeIngredientText(s) {
    return String(s || '').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/["'״׳.,;:()\-–/]/g, ' ')
      .replace(/יי/g, 'י').replace(/וו/g, 'ו').replace(/\s+/g, ' ').trim();
  }

  // Hebrew singular/plural differ at the end ("עגבניה" / "עגבניות"), so compare word stems.
  function ingredientStem(word) {
    return word.length > 3 ? word.replace(/(יות|ות|ים|ית|ה)$/, '') : word;
  }

  function ingredientName(ing) {
    return typeof ing === 'string' ? ing : (ing && ing.name) || '';
  }

  function recipeIngredients(recipe) {
    return toList(recipe && recipe.ingredients).filter(i => typeof i === 'string' || (i && typeof i === 'object'));
  }

  /** True when every word of `wanted` appears in one of the recipe's ingredients (or its title). */
  function recipeHasIngredient(recipe, wanted) {
    const stems = normalizeIngredientText(wanted).split(' ').filter(Boolean).map(ingredientStem);
    if (stems.length === 0) return false;
    const haystacks = recipeIngredients(recipe).map(i => normalizeIngredientText(ingredientName(i))).filter(Boolean);
    haystacks.push(normalizeIngredientText(recipe && recipe.title));
    return haystacks.some(h => stems.every(s => h.includes(s)));
  }

  // Always at home, so never "missing" (the chef assumes the same).
  const PANTRY_BASICS = ['מלח', 'פלפל', 'פלפל שחור', 'מלח ופלפל', 'שמן', 'שמן זית', 'שמן קנולה', 'שמן צמחי', 'תרסיס שמן', 'ספריי שמן', 'מים', 'מים רותחים', 'מים קרים', 'מים חמים', 'קרח', 'קוביות קרח'];
  // (\b doesn't see Hebrew letters as word characters, so spaces mark the word edges.)
  const FILLER_WORDS = /(^|\s)(לפי הטעם|קורט|קמצוץ|מעט|לטיגון|להגשה|לקישוט|לשימון|אופציונלי)(?=\s|$)/g;

  function isPantryBasic(name) {
    const n = normalizeIngredientText(name).replace(FILLER_WORDS, ' ').replace(/\s+/g, ' ').trim();
    return PANTRY_BASICS.includes(n);
  }

  /**
   * What the recipe needs that isn't in the pantry. `stock` is a list of item names.
   * @returns {{ have: string[], missing: string[], total: number }}
   */
  function pantryStatus(recipe, stock) {
    const names = recipeIngredients(recipe).map(ingredientName).map(s => String(s).trim()).filter(Boolean);
    const stockNorm = (stock || []).map(normalizeIngredientText).filter(s => s.length >= 2);
    const have = [];
    const missing = [];
    names.forEach(name => {
      if (isPantryBasic(name)) return;
      const n = normalizeIngredientText(name);
      const inStock = stockNorm.some(s => n.includes(s) || s.includes(n));
      (inStock ? have : missing).push(name);
    });
    return { have, missing, total: have.length + missing.length };
  }

  // ---------------------------------------------------------------------------
  // Search words (name + description), tolerant of niqqud and final letters
  // ---------------------------------------------------------------------------
  function normalizeSearchText(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[֑-ׇ]/g, '')
      .replace(/[ךםןףץ]/g, ch => ({ 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' })[ch])
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Words that must not appear anywhere in the recipe ("בלי תנור", "בלי ביצים"). */
  function recipeMentions(recipe, word) {
    const w = normalizeSearchText(word);
    if (!w) return false;
    const text = normalizeSearchText([
      recipe.title, recipe.description, recipe.instructions, recipe.appliance,
      recipeIngredients(recipe).map(ingredientName).join(' ')
    ].join(' '));
    return w.split(' ').map(x => x.length > 3 ? ingredientStem(x) : x).every(part => text.includes(part));
  }

  // ---------------------------------------------------------------------------
  // The finder: one state, one filter
  // ---------------------------------------------------------------------------
  function emptyState() {
    return {
      query: '',          // words in the name or description
      category: '',       // one broad category
      ingredients: [],    // must use all of these
      exclude: [],        // must not mention any of these
      pantry: '',         // '' | 'all' (everything at home) | 'missing2' (at most 2 missing)
      time: '',           // a TIME_RANGES id
      difficulty: [],     // any of DIFFICULTIES
      tags: [],           // must have all of these
      sort: 'default',
      showAll: false      // "all recipes" without any filter
    };
  }

  /** True when the state narrows the library or asks for the full list. */
  function isActive(state) {
    return !!(state.query || state.category || state.ingredients.length || state.exclude.length || state.pantry
      || state.time || state.difficulty.length || state.tags.length || state.showAll);
  }

  /** How many filters are set inside the filter sheet (for the badge on "סינון"). */
  function sheetCount(state) {
    return state.ingredients.length + (state.pantry ? 1 : 0) + (state.time ? 1 : 0)
      + state.difficulty.length + state.tags.length + state.exclude.length + (state.sort !== 'default' ? 1 : 0);
  }

  /**
   * @param {object[]} recipes
   * @param {object} state  see emptyState()
   * @param {{ stock?: string[], hasTag?: (recipe, tag) => boolean, inCategory?: (recipe, name) => boolean }} ctx
   * @returns {{ recipe: object, pantry: object|null, titleHit: boolean }[]}
   */
  function filterRecipes(recipes, state, ctx = {}) {
    const words = normalizeSearchText(state.query).split(' ').filter(Boolean);
    const hasTag = ctx.hasTag || ((r, t) => toList(r.tags).map(String).includes(t));
    const inCategory = ctx.inCategory || ((r, c) => toList(r.tags).map(s => String(s).trim()).includes(c));
    const wantPantry = !!state.pantry;
    const out = [];

    for (const r of recipes || []) {
      if (!r) continue;
      if (state.category && !inCategory(r, state.category)) continue;
      if (state.tags.some(t => !hasTag(r, t))) continue;
      if (state.difficulty.length && !state.difficulty.includes(normalizeDifficulty(r.difficulty))) continue;
      if (!matchesTime(r, state.time)) continue;
      if (state.ingredients.some(i => !recipeHasIngredient(r, i))) continue;
      if (state.exclude.some(x => recipeMentions(r, x))) continue;

      let titleHit = false;
      if (words.length) {
        const title = normalizeSearchText(r.title);
        const text = title + ' ' + normalizeSearchText(r.description);
        if (!words.every(w => text.includes(w))) continue;
        titleHit = words.every(w => title.includes(w));
      }

      let pantry = null;
      if (wantPantry) {
        pantry = pantryStatus(r, ctx.stock || []);
        if (pantry.total === 0) continue; // no ingredient list: can't tell
        if (state.pantry === 'all' && pantry.missing.length > 0) continue;
        if (state.pantry === 'missing2' && pantry.missing.length > 2) continue;
      }
      out.push({ recipe: r, pantry, titleHit });
    }

    const num = (r, key) => Number(r[key]) || 0;
    if (wantPantry) {
      out.sort((a, b) => a.pantry.missing.length - b.pantry.missing.length);
    } else if (words.length && state.sort === 'default') {
      out.sort((a, b) => (b.titleHit ? 1 : 0) - (a.titleHit ? 1 : 0));
    }
    if (state.sort === 'protein_desc') out.sort((a, b) => num(b.recipe, 'protein_grams') - num(a.recipe, 'protein_grams'));
    else if (state.sort === 'calories_asc') out.sort((a, b) => num(a.recipe, 'calories') - num(b.recipe, 'calories'));
    else if (state.sort === 'time_asc') out.sort((a, b) => (num(a.recipe, 'prep_time_minutes') || 9999) - (num(b.recipe, 'prep_time_minutes') || 9999));
    else if (state.sort === 'title_asc') out.sort((a, b) => String(a.recipe.title || '').localeCompare(String(b.recipe.title || ''), 'he'));
    return out;
  }

  // ---------------------------------------------------------------------------
  // Smart search: the chef's reading of a free-text request → a finder state
  // ---------------------------------------------------------------------------
  const SMART_SEARCH_SCHEMA = {
    type: 'OBJECT',
    properties: {
      name_words: { type: 'ARRAY', items: { type: 'STRING' } },
      category: { type: 'STRING' },
      ingredients: { type: 'ARRAY', items: { type: 'STRING' } },
      exclude: { type: 'ARRAY', items: { type: 'STRING' } },
      max_minutes: { type: 'INTEGER' },
      difficulty: { type: 'ARRAY', items: { type: 'STRING' } },
      tags: { type: 'ARRAY', items: { type: 'STRING' } },
      from_pantry: { type: 'BOOLEAN' },
      summary: { type: 'STRING' }
    },
    required: ['summary']
  };

  function smartSearchPrompt(categories, tags) {
    return `אתה עוזר חיפוש במאגר מתכונים אישי. המשתמשת כותבת בקשה חופשית, ואתה מתרגם אותה לסינונים בלבד (לא כותב מתכונים).
החזר JSON:
- name_words: מילים שחייבות להופיע בשם המנה (רק אם ביקשה מנה מסוימת, למשל "שקשוקה", "פסטה"). אחרת ריק.
- category: אחת מהרשימה או ריק: ${categories.join(', ')}.
- ingredients: מצרכים שהיא רוצה שיהיו במתכון (שם בסיסי ביחיד, למשל "טופו", "עגבנייה").
- exclude: מילים שאסור שיופיעו במתכון ("בלי תנור" → "תנור", "בלי ביצים" → "ביצה").
- max_minutes: זמן הכנה מרבי בדקות אם ציינה ("מהיר" = 20, "ממש מהיר" = 15). אחרת 0.
- difficulty: מתוך "קל", "בינוני", "מאתגר" — רק אם ציינה ("פשוט"/"קל" → "קל").
- tags: רק מתוך הרשימה ואם ביקשה במפורש: ${tags.join(', ')}.
- from_pantry: true אם ביקשה ממה שיש בבית / במזווה.
- summary: משפט קצר בעברית שמתאר מה הבנת, בפנייה לנקבה.
אל תוסיף סינונים שלא ביקשה.`;
  }

  /** Cleans the chef's answer into a finder state (unknown values are dropped). */
  function smartResultToState(ai, { categories = CATEGORIES, tags = [] } = {}) {
    const state = emptyState();
    const list = v => (Array.isArray(v) ? v : []).map(x => String(x || '').trim()).filter(Boolean);
    state.query = list(ai && ai.name_words).join(' ');
    const cat = String((ai && ai.category) || '').trim();
    if (categories.includes(cat)) state.category = cat;
    state.ingredients = [...new Set(list(ai && ai.ingredients))].slice(0, 6);
    state.exclude = [...new Set(list(ai && ai.exclude))].slice(0, 6);
    const minutes = Number(ai && ai.max_minutes) || 0;
    if (minutes > 0) state.time = minutes <= 15 ? '15' : minutes <= 30 ? '30' : minutes <= 60 ? '60' : '';
    state.difficulty = [...new Set(list(ai && ai.difficulty).map(normalizeDifficulty))];
    state.tags = list(ai && ai.tags).filter(t => tags.includes(t));
    if (ai && ai.from_pantry) state.pantry = 'missing2';
    if (!isActive(state)) state.showAll = true;
    return state;
  }

  root.RecipeFinder = {
    CATEGORIES, CATEGORY_ICONS, LEGACY_CATEGORIES, DIFFICULTIES, TIME_RANGES, PANTRY_BASICS,
    inferCategories, normalizeDifficulty, matchesTime,
    normalizeIngredientText, ingredientStem, recipeHasIngredient, isPantryBasic, pantryStatus,
    normalizeSearchText, recipeMentions,
    emptyState, isActive, sheetCount, filterRecipes,
    SMART_SEARCH_SCHEMA, smartSearchPrompt, smartResultToState
  };
})(typeof window !== 'undefined' ? window : globalThis);
