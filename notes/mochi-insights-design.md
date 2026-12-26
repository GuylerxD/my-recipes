# Mochi insights + photos of my dishes

What the user asked for (phone only, Hebrew, addressed in the feminine):
1. Mochi is tappable, and gives tips and insights about her food, e.g. what she ate today.
2. She can add a photo to a dish: when she cooks and plates something nicely, that photo is the dish's picture from then on.

Already there: `imageModal` ("שינוי תמונה") inside the recipe view, photos in IndexedDB (`setCustomPhoto`), included in the backup.
Missing: it is hidden, it isn't offered when the food is on the plate, and free-text meals can't have a photo.

## A. Mochi

### Entry
- `.mochi-wrap` becomes `<button type="button" class="mochi-wrap" aria-label="מוצ'י: טיפים ותובנות על האוכל שלך" onclick="openMochi()">`. At least 48x48, visible focus, small press animation
  (none under prefers-reduced-motion). A small green sparkle badge on her corner hints that she can be tapped. The image keeps alt="".
- It opens `#mochiModal`, a normal `.modal-overlay` / `.modal-content` using the app's existing open/close conventions. Always about TODAY, whatever day the planner shows.

### Content, top to bottom
1. Header: Mochi image (~72px), title "מוצ'י", one opening line, close button.
2. "היום עד עכשיו": totals of what is marked EATEN today (not planned), 4 cells via `dayTotalsHtml`. Hidden when nothing was eaten.
3. Up to 4 insight cards: icon + short title + one or two sentences. Instant, offline, no AI.
4. Optional suggestion: one saved recipe for the next empty meal, with "לשבץ ל<ארוחה>" (assign with undo toast, like `plannerChefAssign`).
5. Button "תובנה אישית ממוצ'י" (AI). Tapping it, and only that, sends today's food to the AI. Without a key: short text + the existing AI settings button.
   Result: 2-4 short points in the same card style, plus busy and error states. Cached in memory by a signature of today's log, so reopening does not pay twice.

### Core module: `src/public/mochi-insights.js` (classic script, pure functions, `globalThis.MochiInsights`, like food-log.js)
`build({ log, todayKey, now, meals, planned, targets, recipes })` -> `{ opening, eatenCount, insights: [{ id, icon, title, text }], suggestion: { recipeId, meal, why } | null }`
- `log`: the eaten log (`{date: {slotKey: entry}}`; entry has title, calories, protein, sodium, sugar, items, meal, at). Old entries may lack `items`, sodium or sugar.
- `planned`: today's slots `[{ meal, title, eaten, nutrients }]`; `meals` = MEALS order; `recipes` = library, already filtered by the caller to her diet if needed.
- No DOM, no storage, no Date.now() inside. Never throws on malformed data; skips bad entries.

Insights in priority order, max 4, each only when its data really exists:
1. `protein-target`: only if a protein target exists. Reached, or how much is left. If left and there is an un-eaten planned meal today: how much that one adds.
2. `protein-source`: at least 2 eaten meals with protein > 0: which one gave the most, with grams.
3. `over-target`: calories / sodium / sugar above HER OWN target: neutral, one sentence, no advice to compensate or skip food.
4. `habit`: last 14 days before today: a dish eaten on 3+ different days ("כבר 4 פעמים בשבועיים האחרונים").
5. `average`: average protein over the last 7 days before today, only days with 2+ logged meals, only with 3+ such days. Describes the past; never compares it with today's partial total.
6. `unknown`: some eaten items lack sodium/sugar: says the sum is partial and that it can be completed in הגדרות ← מעקב תזונה.
7. `next`: nothing eaten today: which planned meal is next, or that she can tell Mochi what she ate in the box.
8. `tip`: a cooking tip (from CookingTips, passed in by the page) fills up to at least 2 cards.

Suggestion: next empty meal by time (`nextEmptyMeal`), only if that slot is empty and no earlier than the current meal. Highest protein recipe with protein >= 15 not eaten or planned today and not a base prep;
if a calorie target exists and what's left is positive, prefer recipes that fit. None fits -> null.

### Tone rules (local and AI)
Warm, short, a little playful, feminine address. Mochi is a female dog. No shaming, no "good/bad" food, no praise for eating little, no advice to skip or compensate, no diagnosis or medical claims.
Without targets, never invent a norm ("צריך 100 גרם"). Unknown values are "לא ידוע", never 0.

### AI
`aiJson({ tier:'fast', system, contents, schema, maxTokens: 2000 })`. System: CHEF_PROFILE, tone rules, time now, today's eaten and planned meals with values, targets if set, last-7-day averages, up to 60 saved recipes.
Schema: `{ insights: [{ title, text }] }`. All output through escapeHtml. A late answer after the modal was closed or the log changed is not shown for the wrong data.

## B. Photo of a dish

One shared entry: `openDishPhoto(target)`, target = `{ kind:'recipe', id }` or `{ kind:'meal', title }`, on top of the existing `imageModal`.
- `imageModal` works off a `photoTarget` instead of `currentDetailRecipe`. From the recipe view nothing changes for the user.
- Two clear buttons: "צילום" (`capture="environment"`) and "מהגלריה" (no capture). Link field stays for recipes and is hidden for a free-text meal.
- After a photo is chosen: preview, "התמונה נשמרה", and it shows everywhere at once.

Where it is offered:
1. Recipe view: the existing button, text "תמונה שלי".
2. End of cook mode ("בתיאבון!"): button "לצלם את המנה". Cook mode gets an optional `onPhoto(recipe)`; without it no button. Closing cook mode uses history.back(), so the photo modal must open reliably afterwards.
3. Marking "אכלתי" on a dish without her own photo: the toast gets an action "להוסיף תמונה". Not when un-marking.
4. Planner card: tapping the picture (recipe) or the icon tile (free-text) opens the photo modal instead of the recipe. Real button, 44px+, own aria-label, a small camera badge only when there is no own photo.

Free-text meals: photo key `dish:<FoodLog.foodNameKey(title)>` in the same store. A meal with the same name later shows the photo automatically. Their tile shows the photo when there is one, else today's icon.
Recipe keys stay plain ids, so existing photos and backups keep working, and the backup includes the new ones with no format change.
The photo stays on the device. It is never sent to AI.

## Files
index.html, mochi-insights.js (new), cook-mode.js, sw.js (add the module, bump the cache), a test file for the module next to the existing tests, README (short).
