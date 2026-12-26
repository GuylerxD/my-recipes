# Decisions after Gemini's critique (these win over the design note)

All 9 "must fix" points are accepted.

1. The page flattens today's eaten entries with `eatenItemsOf(entry)` for `dayTotalsHtml`. The module reads both key styles
   (`protein` / `protein_grams`, `sodium` / `sodium_mg`, `sugar` / `sugar_grams`) and prefers `items` when present.
2. Cook mode: `onPhoto` is passed at both `CookMode.open` calls and kept by the timer pill reopen. The photo button leaves cook mode without an async
   `history.back()`: `close({ skipHistory: true })` replaces the state, then `onPhoto(recipe)` runs. The phone's back button must still work normally in every other case.
3. `#imageModal` z-index 2200, `#apiKeyModal` 2300. `openAiSettings` from Mochi closes Mochi first. Backdrop tap closes `#mochiModal` and `#imageModal`.
4. One helper `slotRecipeId(slot)` = `String(slot.recipeId ?? slot.id)`, resolved against `allRecipes`. Photo lookups for planner slots use it. `setRecipeImageUrl` also
   updates the image in matching `weeklyPlan` slots and saves the plan. `planned` has `recipeIds: string[]` (slot recipe and item recipes).
5. Never put a title inside an inline onclick string. Pass day / meal (note: the meal `ביניים אחה"צ` contains a double quote; existing escaping handles it) or read `dataset`.
   Always `event.stopPropagation()`.
6. `unknown` looks at the eaten items directly. The settings hint appears only when the caller says a saved recipe eaten today lacks values: input `fixableUnknown: boolean`.
7. Next empty meal does not wrap: first empty meal from the current one on, else null. Recipes with calories <= 0 never "fit" a calorie target. Remaining calories = target - eaten - planned un-eaten.
   Suitability: for `ביניים בוקר` / `ביניים אחה"צ` prefer category נשנושים / קינוחים, for `בוקר` ארוחות בוקר, for `צהריים` / `ארוחת ערב` מנות עיקריות. The page passes each recipe's
   `categories: string[]` using the app's real category names (check getCategories / recipe-tags.js). If no recipe suits the slot -> no suggestion. Among the top 3 by protein, rotate by `todayKey`
   (deterministic). Recipes with protein >= 15 for main meals and >= 8 for snacks.
8. AI cache key: todayKey, currentMealIndex, eaten items with values, planned slots, targets. Button disabled in flight. Show the answer only if the modal is open and the key still matches;
   an answer that arrives after closing but whose key still matches goes to the cache.
9. `imageModal` for a free-text meal: no broken preview (icon instead), "הסרת התמונה" only when there is one, neutral text "התמונה נשמרה". Accept an empty `file.type`. Clear the inputs after each choice.
   Refresh also the recent-cooked row, the week grid and, after a restore, the planner. Week grid shows free-text photos too. `cook-mode.js?v=` and the new module get new versions in both index.html and sw.js.
10. `average` uses days with 3+ logged meals and at least 500 kcal, at least 3 such days, text says "בימים שסימנת". `habit` compares `foodNameKey`, skips entries with 0 kcal, counts different days.
11. **Changed:** tapping a recipe's picture keeps opening the recipe. A separate small camera button sits on the picture's corner (visible circle ~30px, hit area at least 44x44, inside the tile bounds or
    overlapping its corner, without covering the title), only when the dish has no picture of her own. For free-text meals the whole tile is the photo button.
    "Her own picture" = a photo in IndexedDB. An imported site picture is not hers, so the button and the "אכלתי" toast action still show.
    Suggestion toast says "שובץ להיום ל<ארוחה>". In week view Mochi stays hidden with the chef bar.
12. AI prompt speaks as Mochi in first-person feminine. The eaten toast with a photo action replaces the previous one instead of stacking. Two different general tips are passed in.

Toast fatigue: offer the photo action for the same dish at most once a day (memory is enough); otherwise the plain toast.
