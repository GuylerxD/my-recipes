import assert from 'node:assert';
import '../src/public/recipe-finder.js';
import '../src/public/cook-mode.js';

const F = globalThis.RecipeFinder;
const C = globalThis.CookMode;

console.log('--- Recipe finder & cooking mode tests ---');

// Categories
{
  const cats = r => F.inferCategories(r);
  assert.deepStrictEqual(cats({ title: 'שקשוקה עם פטה' }), ['ארוחות בוקר']);
  assert.deepStrictEqual(cats({ title: 'מרק עדשים כתומות' }), ['מרקים']);
  assert.deepStrictEqual(cats({ title: 'עוגת שוקולד בחושה' }), ['קינוחים']);
  assert.deepStrictEqual(cats({ title: 'לחם מחמצת' }), ['לחמים ומאפים']);
  assert.deepStrictEqual(cats({ title: 'ברד אנרגיה', tags: ["מתאים לנינג'ה סלאשי"] }), ['שייקים ומשקאות']);
  assert.deepStrictEqual(cats({ title: 'גלידת חלבון', tags: '["מתאים לנינג\'ה קרימי"]' }), ['קינוחים']);
  assert.deepStrictEqual(cats({ title: 'רוטב טחינה ירוקה', is_base_prep: 1 }), ['רטבים וממרחים']);
  assert.deepStrictEqual(cats({ title: 'סלמון באייר פרייר' }), ['מנות עיקריות']);
  assert.deepStrictEqual(cats({ title: 'פשטידת שוקולד' }), ['קינוחים'], 'a sweet "pashtida" is a dessert');
  assert.deepStrictEqual(cats({ title: 'משהו', protein_grams: 30, calories: 450 }), ['מנות עיקריות'], 'a full meal falls back to mains');
  assert.deepStrictEqual(cats({ title: 'משהו', protein_grams: 3, calories: 90 }), []);
  assert.deepStrictEqual(cats({ title: 'טוסט', category: 'ארוחת בוקר' }), ['ארוחות בוקר'], 'old category field maps over');
  assert.deepStrictEqual(cats({ title: 'קערת דגנים' }), [], '"דגנים" is not a fish dish');
  assert(!cats({ title: 'קציצות עגבניות' }).includes('קינוחים'));
}

// Difficulty
{
  assert.strictEqual(F.normalizeDifficulty('ללא הכנה'), 'קל');
  assert.strictEqual(F.normalizeDifficulty('קל מאוד'), 'קל');
  assert.strictEqual(F.normalizeDifficulty('בינוני'), 'בינוני');
  assert.strictEqual(F.normalizeDifficulty('קשה'), 'מאתגר');
  assert.strictEqual(F.normalizeDifficulty(''), 'בינוני');
}

// Pantry
{
  const r = { title: 'פסטה', ingredients: JSON.stringify([{ name: 'פסטה' }, { name: 'רסק עגבניות' }, { name: 'מלח' }, { name: 'שמן זית' }, { name: 'פלפל אדום' }]) };
  const st = F.pantryStatus(r, ['פסטה פנה', 'רסק עגבניות']);
  assert.deepStrictEqual(st.missing, ['פלפל אדום'], 'salt and oil are basics, red pepper is not');
  assert.strictEqual(st.have.length, 2);
  assert(F.isPantryBasic('מלח לפי הטעם'));
}

// Filter
{
  const recipes = [
    { id: 1, title: 'שקשוקה', difficulty: 'קל מאוד', prep_time_minutes: 15, tags: '["ארוחות בוקר"]', ingredients: '[{"name":"ביצים"},{"name":"עגבניות"}]' },
    { id: 2, title: 'לזניה', difficulty: 'קשה', prep_time_minutes: 90, tags: '["מנות עיקריות"]', ingredients: '[{"name":"דפי לזניה"},{"name":"גבינה"}]', instructions: 'אופים בתנור' },
    { id: 3, title: 'טופו מוקפץ', description: 'מהיר', difficulty: 'בינוני', prep_time_minutes: 20, tags: '["מנות עיקריות"]', ingredients: '[{"name":"טופו"},{"name":"רוטב סויה"}]' }
  ];
  const run = patch => F.filterRecipes(recipes, { ...F.emptyState(), ...patch }, { stock: ['ביצים', 'עגבניות', 'טופו'] }).map(x => x.recipe.id);
  assert.deepStrictEqual(run({ category: 'מנות עיקריות' }), [2, 3]);
  assert.deepStrictEqual(run({ time: '30' }), [1, 3]);
  assert.deepStrictEqual(run({ difficulty: ['קל'] }), [1]);
  assert.deepStrictEqual(run({ difficulty: ['מאתגר'] }), [2]);
  assert.deepStrictEqual(run({ ingredients: ['עגבנייה'] }), [1], 'singular finds plural');
  assert.deepStrictEqual(run({ exclude: ['תנור'] }), [1, 3]);
  assert.deepStrictEqual(run({ pantry: 'all' }), [1]);
  assert.deepStrictEqual(run({ pantry: 'missing2' }), [1, 3, 2], 'fewest missing first');
  assert.deepStrictEqual(run({ query: 'מהיר' }), [3], 'search reads the description too');
  assert(!F.isActive(F.emptyState()));
}

// Smart search answer → state
{
  const s = F.smartResultToState({ category: 'מנות עיקריות', ingredients: ['טופו'], exclude: ['תנור'], max_minutes: 20, difficulty: ['פשוט'], tags: ['לא קיים'], from_pantry: true, summary: '' }, { tags: ['עתיר חלבון'] });
  assert.strictEqual(s.category, 'מנות עיקריות');
  assert.deepStrictEqual(s.ingredients, ['טופו']);
  assert.strictEqual(s.time, '30');
  assert.deepStrictEqual(s.difficulty, ['קל']);
  assert.deepStrictEqual(s.tags, []);
  assert.strictEqual(s.pantry, 'missing2');
  assert.strictEqual(F.smartResultToState({ category: 'משהו', summary: '' }).showAll, true);
}

// Steps
{
  const steps = C.parseSteps('1. מערבבים יבשים: בקערה מערבבים קמח וסוכר.\n2. מוסיפים ביצה ומערבבים.\nשלב 3: אופים 20 דקות.');
  assert.strictEqual(steps.length, 3);
  assert.deepStrictEqual(steps[0], { title: 'מערבבים יבשים', text: 'בקערה מערבבים קמח וסוכר.' });
  assert.strictEqual(steps[1].title, '');
  assert.strictEqual(steps[2].text, 'אופים 20 דקות.');
  assert.strictEqual(C.parseSteps('1. חותכים 2. מבשלים 3. מגישים').length, 3, 'inline numbering');
  assert.strictEqual(C.parseSteps('אופן ההכנה:\nמערבבים הכל.').length, 1, 'header line dropped');
  const round = C.parseSteps(C.stepsToInstructions([{ title: 'מנוחה', text: 'מחכים 5 דקות' }, { title: '', text: 'מגישים' }]));
  assert.deepStrictEqual(round, [{ title: 'מנוחה', text: 'מחכים 5 דקות' }, { title: '', text: 'מגישים' }]);
  assert.strictEqual(C.splitTitle('בטמפרטורה 180: אופים').title, '', 'digits in the head: not a title');
  assert(C.stepsNeedTidying('מערבבים הכל ואופים'.repeat(10)));
  assert(!C.stepsNeedTidying('1. ערבוב: מערבבים\n2. אפייה: אופים'));
}

// Timers
{
  const secs = t => C.findTimers(t).map(x => x.seconds);
  assert.deepStrictEqual(secs('אופים 20 דקות'), [1200]);
  assert.deepStrictEqual(secs('מבשלים 10-12 דקות'), [600], 'a range starts at its low end');
  assert.deepStrictEqual(secs('מתפיחים כשעה'), [3600]);
  assert.deepStrictEqual(secs('אופים שעה וחצי'), [5400]);
  assert.deepStrictEqual(secs('משרים חצי שעה'), [1800]);
  assert.deepStrictEqual(secs('מבשלים שתי דקות ואז עוד 30 שניות'), [120, 30]);
  assert.deepStrictEqual(secs('אופים שעה ו-20 דקות'), [4800], 'hour + minutes is one timer');
  assert.deepStrictEqual(secs('Bake for 5 minutes'), [300]);
  assert.deepStrictEqual(secs('מחממים תנור ל-180 מעלות'), [], 'degrees are not time');
  assert.deepStrictEqual(secs('מערבבים דקה'), [60]);
  assert.strictEqual(C.formatClock(300), '05:00');
  assert.strictEqual(C.formatClock(3725), '1:02:05');
}

// Amounts
{
  assert.strictEqual(C.formatAmount(0.5), '½');
  assert.strictEqual(C.formatAmount(1.5), '1½');
  assert.strictEqual(C.formatAmount(2), '2');
  assert.strictEqual(C.formatAmount(0.75), '¾');
  assert.strictEqual(C.formatAmount(300), '300');
  assert.strictEqual(C.scaleIngredient({ amount: '200', unit: 'גרם', name: 'קמח' }, 1.5), '300 גרם קמח');
  assert.strictEqual(C.scaleIngredient({ amount: '1/2', unit: 'כפית', name: 'מלח' }, 2), '1 כפית מלח');
  assert.strictEqual(C.scaleIngredient({ amount: '2-3', unit: '', name: 'ביצים' }, 2), '4-6 ביצים');
  assert.strictEqual(C.scaleIngredient('2 כוסות קמח', 0.5), '1 כוסות קמח');
  assert.strictEqual(C.scaleIngredient('קפסולה 11', 2), 'קפסולה 11', 'numbers inside a name stay');
}

// Ingredients of a step
{
  const ings = [{ amount: '200', unit: 'גרם', name: 'קמח לבן' }, { amount: '2', unit: 'כפות', name: 'סוכר' }, '1 ביצה גדולה', { name: 'חלב' }];
  const used = C.stepIngredients('בקערה גדולה מערבבים את הקמח והסוכר', ings).map(i => typeof i === 'string' ? i : i.name);
  assert.deepStrictEqual(used, ['קמח לבן', 'סוכר']);
  assert.deepStrictEqual(C.stepIngredients('מוסיפים את הביצים', ings), ['1 ביצה גדולה']);
  assert.deepStrictEqual(C.stepIngredients('מחממים כפית שמן', [{ name: "2 כפות קוטג'" }]), [], 'a unit word is not the ingredient');
}

console.log('All finder & cooking mode tests passed.');
