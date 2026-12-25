import assert from 'node:assert';

// A tiny localStorage for the browser module
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: k => { mem.delete(k); }
};

await import('../src/public/food-log.js');
await import('../src/public/recipe-tags.js');
const F = globalThis.FoodLog;
const T = globalThis.RecipeTags;

console.log('--- Food log tests ---');

// Nutrients: sodium / sugar unknown stays null, never 0
{
  assert.deepStrictEqual(F.pickNutrients({ calories: '250', protein_grams: 12.34 }),
    { calories: 250, protein_grams: 12.3, sodium_mg: null, sugar_grams: null });
  assert.deepStrictEqual(F.scaleNutrients({ calories: 200, protein_grams: 9, sodium_mg: 310, sugar_grams: 1.5 }, 2),
    { calories: 400, protein_grams: 18, sodium_mg: 620, sugar_grams: 3 });
  assert.deepStrictEqual(F.scaleNutrients({ calories: 80, protein_grams: 2 }, 0.5),
    { calories: 40, protein_grams: 1, sodium_mg: null, sugar_grams: null });

  const sum = F.sumNutrients([
    { calories: 400, protein_grams: 18, sodium_mg: 620, sugar_grams: 3 },
    { calories: 30, protein_grams: 1.5, sodium_mg: null, sugar_grams: 1 }
  ]);
  assert.strictEqual(sum.calories, 430);
  assert.strictEqual(sum.protein_grams, 19.5);
  assert.strictEqual(sum.sodium_mg, 620);
  assert.deepStrictEqual(sum.missing, ['sodium_mg'], 'a partial sodium total is flagged');
  assert.strictEqual(F.sumNutrients([{ calories: 100 }]).sodium_mg, null, 'nothing known → unknown');
  assert.strictEqual(F.sumNutrients([]).sodium_mg, 0, 'an empty day is 0, not unknown');
}

// Amounts
{
  assert.strictEqual(F.formatAmount(0.5), '½');
  assert.strictEqual(F.formatAmount(1.5), '1½');
  assert.strictEqual(F.formatAmount(2), '2');
  assert.strictEqual(F.formatAmount(0.25), '¼');
  assert.strictEqual(F.stepAmount(1, 1), 1.5);
  assert.strictEqual(F.stepAmount(1, -1), 0.75);
  assert.strictEqual(F.stepAmount(0.25, -1), 0.25, 'never below a quarter');
  assert.strictEqual(F.stepAmount(4, 1), 5);
  assert.strictEqual(F.amountLabel('לחמנייה', 2), 'לחמנייה × 2');
  assert.strictEqual(F.amountLabel('', 0.5), 'מנה × ½');
}

// Formatting
{
  assert.strictEqual(F.formatNutrient('sodium_mg', 1850), '1,850 מ״ג נתרן');
  assert.strictEqual(F.formatNutrient('sodium_mg', null), 'נתרן ?');
  assert.strictEqual(F.nutrientLine({ calories: 450, protein_grams: 20, sodium_mg: null, sugar_grams: 8 }, { skipUnknown: true }),
    '450 קל׳ · 20 ג׳ חלבון · 8 ג׳ סוכר מוסף');
}

// My foods
{
  F.seedFoods();
  assert.strictEqual(F.getFoods().length, 14, 'every batch is there');

  // A device that had only the first batch gets the second one, and nothing of hers changes
  const ls = globalThis.localStorage;
  F.deleteFood(F.findFoodByName('תה בלי סוכר').id);
  F.getFoods().filter(f => f.sodium_mg !== 150.5 && f.name !== 'לחמניית קוטג׳').forEach(f => F.deleteFood(f.id));
  F.saveFood({ name: 'דובונים', unit: 'שקית', calories: 111 });
  ls.setItem('my_recipes_my_foods_seeded', '1');
  F.seedFoods();
  assert.strictEqual(F.getFoods().length, 13);
  // A device that had two batches gets only the third
  F.deleteFood(F.findFoodByName("צ'יטוס כאפה קטשופ").id);
  F.deleteFood(F.findFoodByName('עוגיות אוראו').id);
  ls.setItem('my_recipes_my_foods_seeded', '2');
  F.seedFoods();
  assert.strictEqual(F.findFoodByName("צ'יטוס כאפה קטשופ").calories, 290);
  assert.strictEqual(F.findFoodByName('עוגיות אוראו'), null);
  assert.strictEqual(ls.getItem('my_recipes_my_foods_seeded'), '3');
  assert.strictEqual(F.findFoodByName('תה בלי סוכר'), null, 'deleted stays deleted');
  assert.strictEqual(F.findFoodByName('דובונים').calories, 111, 'her own values win');
  assert.strictEqual(F.findFoodByName("עוגיות ג'אפה קייק").sugar_grams, null, 'added sugar was not given: unknown');
  assert.strictEqual(F.findFoodByName('מונסטר ללא סוכר').sugar_grams, 0);
  F.saveFood({ name: 'תה בלי סוכר', unit: 'כוס', calories: 0, protein_grams: 0, sodium_mg: 0, sugar_grams: 0 });

  const stick = F.findFoodByName(' אצבע  מוצרלה עמק ');
  const roll = F.findFoodByName("לחמניית קוטג'");
  assert.ok(roll, 'the kind of geresh does not matter');
  assert.strictEqual(F.foodMealItem(stick, 2).sodium_mg, 301, '150.5 × 2: rounded only after multiplying');

  // Her dinner: tea + mozzarella stick + cottage roll
  const dinner = [F.findFoodByName('תה בלי סוכר'), stick, roll].map(f => F.foodMealItem(f, 1));
  const sum = F.sumNutrients(dinner);
  assert.strictEqual(sum.calories, 212);
  assert.strictEqual(sum.protein_grams, 11.7);
  assert.strictEqual(sum.sugar_grams, 0);
  assert.strictEqual(F.itemsSummary(dinner), 'תה בלי סוכר (כוס) + אצבע מוצרלה עמק (יחידה) + לחמניית קוטג׳ (לחמנייה)');

  // Down to a quarter and back: no drift
  let it = F.foodMealItem(roll, 1);
  for (const a of [0.25, 3, 1]) it = F.scaleFoodItem(it, a);
  assert.deepStrictEqual(it, F.foodMealItem(roll, 1));

  // Editing changes new entries only; an item without a snapshot derives one
  const saved = F.foodMealItem(roll, 2);
  assert.strictEqual(F.saveFood({ ...roll, calories: 160 }).food.id, roll.id);
  assert.strictEqual(F.scaleFoodItem(saved, 1).calories, 153);
  assert.strictEqual(F.refreshFoodItems([saved])[0].calories, 320);
  assert.strictEqual(F.scaleFoodItem({ ...saved, per: undefined }, 1).calories, 153);

  // Names are unique, unknown stays unknown
  assert.strictEqual(F.saveFood({ name: 'תה בלי סוכר', calories: 9 }).error, 'exists');
  assert.strictEqual(F.saveFood({ ...roll, name: 'תה בלי סוכר' }).error, 'exists');
  assert.strictEqual(F.saveFood({ name: '  ' }).error, 'name');
  const pop = F.saveFood({ name: 'דניאלה', unit: 'גביע', calories: '120', protein_grams: 3, sodium_mg: '' }).food;
  assert.strictEqual(F.foodMealItem(pop, 2).sodium_mg, null);

  // Used foods come first; deleted foods stay deleted, and saved items survive
  F.touchFood(pop.id);
  assert.strictEqual(F.getFoods()[0].id, pop.id);
  F.deleteFood(roll.id);
  F.seedFoods();
  assert.strictEqual(F.getFood(roll.id), null);
  assert.strictEqual(F.findFoodByName('לחמניית קוטג׳'), null);
  assert.deepStrictEqual(F.refreshFoodItems([saved]), [saved]);

  // A full storage is reported, not hidden
  const setItem = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = () => { throw new Error('quota'); };
  assert.strictEqual(F.saveFood({ name: 'חדש' }).error, 'storage');
  globalThis.localStorage.setItem = setItem;

  for (const [q, n] of [['3 עוגיות', 3], ['2', 2], ['½ כוס', 0.5], ['1½ כוסות', 1.5], ['1/2 כוס', 0.5], ['1.5 כוסות', 1.5],
    ['150 גרם', 1], ['40 ג׳', 1], ['200 מ״ל', 1], ['30g', 1], ['כוס', 1], ['', 1], ['שקית אחת (כ-40 ג׳)', 1], ['2 גביעים', 2], ['2 לחמניות', 2], ['2-3 עוגיות', 1]]) {
    assert.strictEqual(F.quantityCount(q), n, `quantity "${q}"`);
  }
}
// Targets
{
  F.saveTargets({ sodium_mg: '2300', sugar_grams: '', calories: 0 });
  assert.deepStrictEqual(F.getTargets(), { calories: null, protein_grams: null, sodium_mg: 2300, sugar_grams: null });
  assert.strictEqual(F.isOverTarget('sodium_mg', 2400), true);
  assert.strictEqual(F.isOverTarget('sodium_mg', 2000), false);
  F.saveTargets({ protein_grams: 90 });
  assert.strictEqual(F.isOverTarget('protein_grams', 120), false, 'protein is a goal, not a limit');
}

// Sheets URL
{
  const url = 'https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec';
  assert.strictEqual(F.normalizeSheetsUrl(` ${url}/ `), url);
  assert.strictEqual(F.normalizeSheetsUrl('https://docs.google.com/spreadsheets/d/abc/edit'), '', 'the sheet link is not the web app');
  assert.strictEqual(F.normalizeSheetsUrl('https://evil.example/macros/s/AKfycbx1234567890abcdefghijklmnop/exec'), '');
}

// Records for the sheet
{
  const entry = {
    title: 'לחמניות קוטג׳ + ציזיקי', meal: 'בוקר', at: 1765530000000,
    items: [
      { name: 'לחמניות קוטג׳', quantity: 'לחמנייה × 2', calories: 360, protein_grams: 20, sodium_mg: 540, sugar_grams: 2 },
      { name: 'ציזיקי', quantity: 'כף × 1', calories: 25, protein_grams: 1.2, sodium_mg: null, sugar_grams: 0.8 }
    ]
  };
  const rec = F.buildRecord('2026-12-12', 'שבת_בוקר', 'שבת', entry);
  assert.strictEqual(rec.key, '2026-12-12|שבת_בוקר');
  assert.strictEqual(rec.op, 'upsert');
  assert.deepStrictEqual(rec.items, [{
    name: 'לחמניות קוטג׳ (לחמנייה × 2) + ציזיקי (כף)',
    quantity: '', calories: 385, protein_grams: 21.2, sodium_mg: 540, sugar_grams: 2.8
  }], 'one row per meal: every item in one cell, nutrient totals (unknown sodium counts as missing, not 0)');

  const old = F.buildRecord('2026-12-01', 'שני_צהריים', 'שני', { title: 'שקשוקה', calories: 400, protein: 19, meal: 'צהריים', at: 1 });
  assert.deepStrictEqual(old.items, [{ name: 'שקשוקה', quantity: '', calories: 400, protein_grams: 19, sodium_mg: null, sugar_grams: null }],
    'entries saved before items existed still send their totals');

  assert.strictEqual(F.compactQuantity('שקית אחת (כ-40 ג׳)'), 'שקית אחת, כ-40 ג׳');
  assert.strictEqual(F.compactQuantity('פרוסה × 1'), 'פרוסה');
  assert.strictEqual(F.compactQuantity('מנה × 1'), '');
  assert.strictEqual(F.compactQuantity(''), '');
  assert.strictEqual(F.itemsSummary([{ name: 'תה ללא סוכר', quantity: 'כוס אחת' }, { name: 'פריכונים עם דבש', quantity: '' }]),
    'תה ללא סוכר (כוס אחת) + פריכונים עם דבש');

  assert.deepStrictEqual(F.buildRecord('2026-12-12', 'שבת_בוקר', 'שבת', null), { key: '2026-12-12|שבת_בוקר', op: 'delete', date: '2026-12-12' });
}

// Outbox: records wait until the sheet confirms; a failed send keeps them; resends replace by key
{
  const url = 'https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec';
  F.setSheetsUrl(url);
  const sent = [];
  let fail = true;
  globalThis.fetch = async (u, opts) => {
    assert.strictEqual(u, url);
    assert.strictEqual(opts.method, 'POST');
    assert.match(opts.headers['Content-Type'], /^text\/plain/, 'a simple request: Apps Script cannot answer a CORS preflight');
    const body = JSON.parse(opts.body);
    if (fail) return { ok: true, status: 200, text: async () => '<html>Sign in</html>' };
    if (body.type === 'ping') return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, sheet: 'יומן תזונה' }) };
    sent.push(...body.records);
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, saved: body.records.length }) };
  };

  F.queue(F.buildRecord('2026-12-12', 'שבת_בוקר', 'שבת', { title: 'א', meal: 'בוקר', calories: 1, protein: 1 }));
  F.queue(F.buildRecord('2026-12-12', 'שבת_בוקר', 'שבת', { title: 'ב', meal: 'בוקר', calories: 2, protein: 1 }));
  assert.strictEqual(F.syncStatus().pending, 1, 'the same meal twice is one record (latest wins)');

  let res = await F.flush();
  assert.deepStrictEqual(res, { sent: 0, pending: 1 });
  assert.match(F.syncStatus().lastError, /Web app/, 'a login page instead of JSON explains the deployment setting');

  fail = false;
  res = await F.flush();
  assert.deepStrictEqual(res, { sent: 1, pending: 0 });
  assert.strictEqual(sent[0].title, 'ב');
  assert.strictEqual(sent[0].queuedAt, undefined, 'internal fields are not sent');
  assert.strictEqual(F.syncStatus().lastError, '');

  const ping = await F.ping(url);
  assert.strictEqual(ping.ok, true);
  await assert.rejects(F.ping('https://example.com'), /script\.google\.com/);
}

// Recipe import: schema.org sodium / sugar
{
  assert.strictEqual(T.sodiumMg('450 mg'), 450);
  assert.strictEqual(T.sodiumMg('0.6 g'), 600);
  assert.strictEqual(T.sodiumMg(''), null);
  const html = `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe', name: 'מרק', recipeIngredient: ['1 בצל'],
    nutrition: { calories: '120 kcal', proteinContent: '4 g', sodiumContent: '380 mg', sugarContent: '5 g' }
  })}</script>`;
  const r = T.extractJsonLdRecipe(html);
  assert.strictEqual(r.sodium_mg, 380);
  // sugarContent is total sugar; the app tracks added sugar only, so it's left for the AI
  assert.strictEqual(r.sugar_grams, null);
  assert.match(T.IMPORT_PROMPT, /sodium_mg/);
  assert.match(T.IMPORT_PROMPT, /sugar_grams \(Number - סוכר מוסף בלבד/);
}

console.log('All food log tests passed');
