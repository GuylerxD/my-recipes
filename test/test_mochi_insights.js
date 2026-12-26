import assert from 'node:assert';

await import('../src/public/mochi-insights.js');
const M = globalThis.MochiInsights;

console.log('--- Mochi insights tests ---');

const MEALS = ['בוקר', 'ביניים בוקר', 'צהריים', 'ביניים אחה"צ', 'ארוחת ערב'];
const TODAY = '2026-12-26';
const NOON = new Date(2026, 11, 26, 12, 30);

const SAMPLE_RECIPES = [
  { id: 'b1', title: 'חביתת קוטג׳', calories: 340, protein_grams: 26, categories: ['ארוחות בוקר'], isBasePrep: false },
  { id: 's1', title: 'יוגורט חלבון', calories: 180, protein_grams: 18, categories: ['נשנושים'], isBasePrep: false },
  { id: 's2', title: 'כדורי תמרים וחלבון', calories: 210, protein_grams: 11, categories: ['קינוחים'], isBasePrep: false },
  { id: 's3', title: 'עוגיות שיבולת שועל', calories: 160, protein_grams: 9, categories: ['נשנושים'], isBasePrep: false },
  { id: 's4', title: 'פריכונים דקים', calories: 90, protein_grams: 4, categories: ['נשנושים'], isBasePrep: false },
  { id: 'm1', title: 'סלמון באייר פרייר', calories: 470, protein_grams: 36, categories: ['מנות עיקריות'], isBasePrep: false },
  { id: 'm2', title: 'טופו קריספי ובטטה', calories: 410, protein_grams: 27, categories: ['מנות עיקריות'], isBasePrep: false },
  { id: 'm3', title: 'סלט טונה קראנצ׳י', calories: 270, protein_grams: 28, categories: ['מנות עיקריות'], isBasePrep: false },
  { id: 'm4', title: 'קציצות עדשים', calories: 0, protein_grams: 32, categories: ['מנות עיקריות'], isBasePrep: false },
  { id: 'p1', title: 'טחינה ירוקה', calories: 150, protein_grams: 22, categories: ['מנות עיקריות', 'רטבים וממרחים'], isBasePrep: true }
];

// 1. Missing / malformed input never throws
{
  for (const bad of [undefined, null, {}, { log: 'nope', planned: 123, targets: [], recipes: [null, 5, {}], now: 'bad', tips: null, currentMealIndex: -9 }]) {
    const out = M.build(bad);
    assert.strictEqual(typeof out.opening, 'string');
    assert.strictEqual(typeof out.eatenCount, 'number');
    assert.ok(Array.isArray(out.insights));
    assert.ok(out.suggestion === null || typeof out.suggestion === 'object');
  }
}

// 2. Empty day: next insight + filled up to 2 cards with distinct tips
{
  const out = M.build({
    log: {},
    todayKey: TODAY,
    now: new Date(2026, 11, 26, 8, 30),
    meals: MEALS,
    currentMealIndex: 0,
    planned: [{ meal: 'צהריים', title: 'סלמון באייר פרייר', eaten: false, calories: 470, protein_grams: 36, sodium_mg: 400, sugar_grams: 0, recipeIds: ['m1'] }],
    targets: { protein_grams: 90 },
    recipes: SAMPLE_RECIPES,
    fixableUnknown: false,
    tips: ['טיפ ראשון', 'טיפ שני']
  });
  assert.strictEqual(out.eatenCount, 0);
  assert.strictEqual(out.insights.length, 2);
  assert.strictEqual(out.insights[0].id, 'next');
  assert.match(out.insights[0].text, /סלמון באייר פרייר/);
  assert.strictEqual(out.insights[1].id, 'tip');
  assert.strictEqual(out.insights[1].text, 'טיפ ראשון');
  assert.ok(!out.insights.some(i => i.id === 'protein-target'), 'no protein-target card before anything is eaten');
}

// 3. Both key styles & preferring items over top-level totals
{
  const out = M.build({
    log: {
      [TODAY]: {
        'שבת_בוקר': { title: 'שקשוקה', calories: 400, protein: 20, sodium: 600, sugar: 4, meal: 'בוקר', at: 1 },
        'שבת_צהריים': {
          title: 'ארוחה משולבת',
          calories: 999, protein: 1, sodium: 300, sugar: 2, // top-level should be ignored when items exist
          meal: 'צהריים',
          items: [
            { name: 'סלמון', calories: 300, protein_grams: 30, sodium_mg: 300, sugar_grams: 0 },
            { name: 'לחם', calories: 100, protein_grams: 4, sodium_mg: null, sugar_grams: 2 }
          ]
        }
      }
    },
    todayKey: TODAY,
    now: NOON,
    meals: MEALS,
    currentMealIndex: 2,
    planned: [],
    targets: { protein_grams: 80 },
    recipes: SAMPLE_RECIPES,
    fixableUnknown: false,
    tips: ['טיפ 1', 'טיפ 2']
  });
  assert.strictEqual(out.eatenCount, 2);
  const pt = out.insights.find(i => i.id === 'protein-target');
  assert.ok(pt);
  // 20 + 34 = 54g eaten, 26g left
  assert.match(pt.text, /54/);
  assert.match(pt.text, /26/);
  const ps = out.insights.find(i => i.id === 'protein-source');
  assert.ok(ps);
  assert.match(ps.text, /ארוחה משולבת/);
  assert.match(ps.text, /34/);
  const unk = out.insights.find(i => i.id === 'unknown');
  assert.ok(unk, 'partial sodium inside items is detected');
  assert.doesNotMatch(unk.text, /הגדרות/, 'no settings hint when fixableUnknown is false');
}

// 4. protein-target reached + un-eaten planned meal addition
{
  const leftOut = M.build({
    log: { [TODAY]: { 'שבת_בוקר': { title: 'טוסט', calories: 350, protein: 20, sodium: 500, sugar: 2, meal: 'בוקר' } } },
    todayKey: TODAY,
    now: NOON,
    meals: MEALS,
    currentMealIndex: 2,
    planned: [
      { meal: 'בוקר', title: 'טוסט', eaten: true, calories: 350, protein_grams: 20, sodium_mg: 500, sugar_grams: 2, recipeIds: [] },
      { meal: 'צהריים', title: 'סלמון באייר פרייר', eaten: false, calories: 470, protein_grams: 36, sodium_mg: 400, sugar_grams: 0, recipeIds: ['m1'] }
    ],
    targets: { protein_grams: 90 },
    recipes: [],
    tips: ['טיפ 1', 'טיפ 2']
  });
  const pt = leftOut.insights.find(i => i.id === 'protein-target');
  assert.match(pt.text, /70/);
  assert.match(pt.text, /סלמון באייר פרייר/);
  assert.match(pt.text, /36/);

  const reachedOut = M.build({
    log: { [TODAY]: { 'שבת_צהריים': { title: 'סלמון', calories: 600, protein: 95, sodium: 400, sugar: 0, meal: 'צהריים' } } },
    todayKey: TODAY,
    now: NOON,
    meals: MEALS,
    currentMealIndex: 2,
    planned: [],
    targets: { protein_grams: 90 },
    recipes: [],
    tips: ['טיפ 1', 'טיפ 2']
  });
  assert.strictEqual(reachedOut.insights[0].id, 'protein-target');
  assert.match(reachedOut.insights[0].title, /הושג/);
}

// 5. over-target: neutral, calories/sodium/sugar only, never protein
{
  const out = M.build({
    log: { [TODAY]: { 'שבת_צהריים': { title: 'פיצה', calories: 900, protein: 120, sodium: 2500, sugar: 10, meal: 'צהריים' } } },
    todayKey: TODAY,
    now: NOON,
    meals: MEALS,
    currentMealIndex: 2,
    planned: [],
    targets: { protein_grams: 80, sodium_mg: 2300, calories: 1800, sugar_grams: 25 },
    recipes: [],
    tips: ['טיפ 1', 'טיפ 2']
  });
  const over = out.insights.find(i => i.id === 'over-target');
  assert.ok(over);
  assert.match(over.text, /נתרן/);
  assert.doesNotMatch(over.text, /לוותר|לפצות|לדלג/, 'no compensation advice');
}

// 6. habit: 14 days before today, foodNameKey match, skips 0 kcal, counts distinct days
{
  const log = {
    [TODAY]: { 'שבת_בוקר': { title: 'לחמניית קוטג׳', calories: 153, protein: 6.5, meal: 'בוקר' } }, // today excluded
    '2026-12-25': {
      'שישי_בוקר': { title: 'תה בלי סוכר', calories: 0, protein: 0, meal: 'בוקר' },
      'שישי_ביניים': { title: "לחמניית קוטג'", calories: 153, protein: 6.5, meal: 'ביניים בוקר' },
      'שישי_ערב': { title: 'לחמניית קוטג׳', calories: 153, protein: 6.5, meal: 'ארוחת ערב' } // same day twice = 1 day
    },
    '2026-12-24': { 'חמישי_בוקר': { title: 'תה בלי סוכר', calories: 0, protein: 0, meal: 'בוקר' }, 'חמישי_ביניים': { title: 'לחמניית  קוטג׳', calories: 153, protein: 6.5, meal: 'ביניים בוקר' } },
    '2026-12-23': { 'רביעי_בוקר': { title: 'תה בלי סוכר', calories: 0, protein: 0, meal: 'בוקר' }, 'רביעי_ערב': { title: 'לחמניית קוטג׳', calories: 153, protein: 6.5, meal: 'ארוחת ערב' } },
    '2026-12-22': { 'שלישי_בוקר': { title: 'תה בלי סוכר', calories: 0, protein: 0, meal: 'בוקר' } },
    '2026-12-10': { 'חמישי_בוקר': { title: 'לחמניית קוטג׳', calories: 153, protein: 6.5, meal: 'בוקר' } } // > 14 days ago
  };
  const out = M.build({ log, todayKey: TODAY, now: NOON, meals: MEALS, currentMealIndex: 2, planned: [], targets: {}, recipes: [], tips: ['טיפ 1', 'טיפ 2'] });
  const habit = out.insights.find(i => i.id === 'habit');
  assert.ok(habit);
  assert.match(habit.text, /לחמניית קוטג/);
  assert.match(habit.text, /3 פעמים/, 'counts 3 distinct days inside 14-day window, ignores 0 kcal tea');
}

// 7. average: 7 days before today, 3+ meals & >= 500 kcal, >= 3 days, says "בימים שסימנת"
{
  const makeFullDay = prot => ({
    a: { title: 'בוקר', calories: 300, protein: prot / 3 },
    b: { title: 'צהריים', calories: 400, protein: prot / 3 },
    c: { title: 'ערב', calories: 300, protein: prot / 3 }
  });
  const log = {
    '2026-12-25': makeFullDay(90),
    '2026-12-24': makeFullDay(75),
    '2026-12-23': makeFullDay(105),
    // Partial day (< 3 meals): excluded
    '2026-12-22': { a: { title: 'בוקר', calories: 400, protein: 10 }, b: { title: 'צהריים', calories: 400, protein: 10 } },
    // Low-cal day (< 500 kcal): excluded
    '2026-12-21': { a: { title: 'תה', calories: 0, protein: 0 }, b: { title: 'פריכון', calories: 100, protein: 2 }, c: { title: 'דניאלה', calories: 135, protein: 6 } }
  };
  const out = M.build({ log, todayKey: TODAY, now: NOON, meals: MEALS, currentMealIndex: 2, planned: [], targets: {}, recipes: [], tips: ['טיפ 1', 'טיפ 2'] });
  const avg = out.insights.find(i => i.id === 'average');
  assert.ok(avg);
  assert.match(avg.text, /בימים שסימנת/);
  assert.match(avg.text, /90/);
}

// 8. unknown with all-null sodium/sugar + fixableUnknown true vs false
{
  const base = {
    log: { [TODAY]: { a: { title: 'מתכון ישן', calories: 350, protein: 20, sodium: null, sugar: null, meal: 'בוקר' } } },
    todayKey: TODAY,
    now: NOON,
    meals: MEALS,
    currentMealIndex: 2,
    planned: [],
    targets: {},
    recipes: [],
    tips: ['טיפ 1', 'טיפ 2']
  };
  const fixable = M.build({ ...base, fixableUnknown: true });
  const unk1 = fixable.insights.find(i => i.id === 'unknown');
  assert.ok(unk1, 'all-null sodium & sugar still triggers unknown insight');
  assert.match(unk1.text, /הגדרות ← מעקב תזונה/);

  const notFixable = M.build({ ...base, fixableUnknown: false });
  const unk2 = notFixable.insights.find(i => i.id === 'unknown');
  assert.ok(unk2);
  assert.doesNotMatch(unk2.text, /הגדרות ← מעקב תזונה/);
}

// 9. Max 4 insights cap
{
  const makeFullDay = prot => ({
    a: { title: 'טוסט', calories: 300, protein: prot / 3, sodium: 400, sugar: 1 },
    b: { title: 'סלמון', calories: 400, protein: prot / 3, sodium: 400, sugar: 1 },
    c: { title: 'יוגורט', calories: 300, protein: prot / 3, sodium: 400, sugar: 1 }
  });
  const log = {
    [TODAY]: {
      a: { title: 'טוסט', calories: 600, protein: 25, sodium: 2500, sugar: null, meal: 'בוקר' },
      b: { title: 'סלמון', calories: 500, protein: 35, sodium: 400, sugar: 0, meal: 'צהריים' }
    },
    '2026-12-25': makeFullDay(80),
    '2026-12-24': makeFullDay(80),
    '2026-12-23': makeFullDay(80)
  };
  const out = M.build({
    log, todayKey: TODAY, now: NOON, meals: MEALS, currentMealIndex: 2,
    planned: [], targets: { protein_grams: 90, sodium_mg: 2300 },
    recipes: SAMPLE_RECIPES, fixableUnknown: true, tips: ['טיפ 1', 'טיפ 2']
  });
  assert.strictEqual(out.insights.length, 4, 'capped at 4 insights');
  assert.deepStrictEqual(out.insights.map(i => i.id), ['protein-target', 'protein-source', 'over-target', 'habit']);
}

// 10. Suggestion: non-wrapping, slot suitability, protein floor, calorie fit (calories <= 0 never fits), excludes planned & basePrep, deterministic rotation
{
  // Afternoon snack: picks from snacks/desserts with protein >= 8 (s1, s2, s3), never s4 (4g) or m1 (main dish)
  const snack = M.build({
    log: {}, todayKey: TODAY, now: new Date(2026, 11, 26, 16, 0),
    meals: MEALS, currentMealIndex: 3,
    planned: [], targets: {}, recipes: SAMPLE_RECIPES, tips: ['טיפ 1', 'טיפ 2']
  });
  assert.ok(snack.suggestion);
  assert.strictEqual(snack.suggestion.meal, 'ביניים אחה"צ');
  assert.ok(['s1', 's2', 's3'].includes(snack.suggestion.recipeId), `snack suggestion was ${snack.suggestion.recipeId}`);

  // Rotation by todayKey across top 3 snacks is deterministic and rotates across dates
  const pickedIds = new Set();
  for (let d = 1; d <= 15; d++) {
    const dk = `2026-12-${String(d).padStart(2, '0')}`;
    const res = M.build({
      log: {}, todayKey: dk, now: NOON, meals: MEALS, currentMealIndex: 3,
      planned: [], targets: {}, recipes: SAMPLE_RECIPES, tips: ['טיפ 1', 'טיפ 2']
    });
    pickedIds.add(res.suggestion.recipeId);
  }
  assert.ok(pickedIds.size >= 2, 'rotates among top 3 by todayKey');

  // Non-wrapping: at dinner (idx 4) with dinner filled and breakfast empty -> null
  const noWrap = M.build({
    log: {}, todayKey: TODAY, now: new Date(2026, 11, 26, 20, 0),
    meals: MEALS, currentMealIndex: 4,
    planned: [{ meal: 'ארוחת ערב', title: 'טופו קריספי ובטטה', eaten: false, calories: 410, protein_grams: 27, recipeIds: ['m2'] }],
    targets: {}, recipes: SAMPLE_RECIPES, tips: ['טיפ 1', 'טיפ 2']
  });
  assert.strictEqual(noWrap.suggestion, null, 'never wraps back to breakfast');

  // Calorie fit: remaining = 1200 - 500 (eaten) - 400 (planned uneaten) = 300 kcal
  // m4 has calories=0 (must NOT fit!), m1=470, m2=410, m3=270 (fits!), p1 is basePrep (excluded)
  const calFit = M.build({
    log: { [TODAY]: { a: { title: 'בוקר', calories: 500, protein: 20, meal: 'בוקר' } } },
    todayKey: TODAY, now: NOON, meals: MEALS, currentMealIndex: 2,
    planned: [
      { meal: 'בוקר', title: 'בוקר', eaten: true, calories: 500, protein_grams: 20, recipeIds: [] },
      { meal: 'ארוחת ערב', title: 'ארוחת ערב', eaten: false, calories: 400, protein_grams: 25, recipeIds: [] }
    ],
    targets: { calories: 1200 },
    recipes: SAMPLE_RECIPES,
    tips: ['טיפ 1', 'טיפ 2']
  });
  assert.ok(calFit.suggestion);
  assert.strictEqual(calFit.suggestion.meal, 'צהריים');
  assert.strictEqual(calFit.suggestion.recipeId, 'm3', 'prefers recipe with 0 < calories <= remaining; skips calories=0 and basePrep');

  // Excludes recipes already in planned.recipeIds
  const excl = M.build({
    log: {}, todayKey: TODAY, now: new Date(2026, 11, 26, 8, 0),
    meals: MEALS, currentMealIndex: 0,
    planned: [{ meal: 'צהריים', title: 'שילוב', eaten: false, calories: 340, protein_grams: 26, recipeIds: ['b1'] }],
    targets: {}, recipes: SAMPLE_RECIPES, tips: ['טיפ 1', 'טיפ 2']
  });
  assert.strictEqual(excl.suggestion, null, 'only breakfast recipe is already planned via recipeIds -> null');

  // No em dashes in any generated text
  const allText = [snack.opening, ...snack.insights.flatMap(i => [i.title, i.text]), snack.suggestion.why].join(' ');
  assert.doesNotMatch(allText, /—/, 'no em dash in UI text');
}

console.log('All Mochi insights tests passed');
