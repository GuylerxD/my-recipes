# Redesign: calm recipe cards (sketch 4, rounder, "recipe cards of the old days")

One user, phone only (375 wide; must also work at 360 and 430). Hebrew RTL, she is addressed in the feminine.
Reference layout: `notes/sketch-4.html` (she picked it). All code is in `src/public/index.html` (CSS lines ~35-2357, HTML ~2358-3430, JS after).

## What she asked for, in her words (these win over everything else)
1. Sketch 4: white and calm, colour ONLY in the drawings and tiny category markers. The bold version was "too colourful".
2. "A bit rounder."
3. "A feeling like the recipe cards of the old days."
4. A "+ מתכון חדש" button on the main page, to add straight away.
5. Daily meals one BELOW another, never side by side.
6. Not childish, nothing Barbie: no pink surfaces, no stickers, no tilted cards, no thick outlines. No beige/brown/taupe surfaces either (the old look), and no blue-green dark ground (a rejected sketch).
7. Mochi, her real dog (female, black and white chihuahua), redrawn. Claude draws `icons/mochi.svg`; use it, never edit or replace it.

## Tokens
Light: --bg #F3F6F4; --surface #FFFFFF; --card-bg #EEF3F0; borders #DCE4DF; --text #1D2723; --text-muted #55635C; --primary #1F5F42 (hover #194F37, active #143F2C); --on-primary #FFFFFF; --primary-text #1F5F42; olive family = the same green family; nav white with a hairline top border, active item green on pale green.
Dark: neutral charcoal with only a hint of green: --bg #161917; --surface #1F2321; --card-bg #282D2A; border #363D39; text #ECF0ED; muted #A9B4AE; --primary #8CC5A5 with --on-primary #10241A; primary-text #9AD1B2.
New tokens: --card-rule (the title rule: soft brick red, light #D9A299, dark #7A4F48), --card-line (ruled lines: light #DCE8EF, dark #2B3438), five category tints + inks (lemon, muted tomato, dusty aubergine, sage, grey-blue) used only for illustration tiles and small markers.
Replace the whole "wool" palette, its comments and every hard-coded leftover (e.g. #2e9e6a, theme-color metas, manifest colours, line ~4527). Remove the knit band.
Radii: small 14, cards 22, large 28; buttons and fields 16-18 or full pill for small ones. Font: body `Rubik` 400/500/700; titles `Varela Round`. One handwriting face, `Gveret Levin`, ONLY for short decorative labels (min 20px): the "טיפ" label and the "מהמטבח שלי" line. Never for text she must read quickly.

## The recipe-card idea (one consistent object, quietly)
An index card from a recipe box:
- A small rounded divider TAB rises from the card's top edge at the start (right) side, holding the meal name (planner) or category (recipes), with a small tint marker.
- One thin --card-rule line under the title, full card width: the classic red header line.
- Faint --card-line ruled lines in the text area only (repeating-linear-gradient is allowed here; line spacing matches line-height so text sits on the lines). Never behind buttons.
- Applies to: filled meals, recipe list rows, category tiles (as dividers, tab only), and most of all the recipe view, which should look like one big recipe card: "מהמטבח שלי" line, title, red rule, facts row, then ingredients on ruled lines, one per line, then the steps.
- Empty meals are plain slim rows, no tab, no lines.
- Flat, no shadows (the global `box-shadow: none !important` stays); depth is just the tab and one hairline.

## Screens
**Header (all tabs):** compact single row, about 52px: "MY RECIPES" small wordmark, then settings and theme buttons (44px). No brand icon.

**Today (`tab-planner`), in this order:**
1. `planner-head`: greeting + date on the right, primary button "+ מתכון חדש" (`openAddRecipeModal()`) on the left, same row, never wrapping at 360px.
2. Chef bar with Mochi (`icons/mochi.svg`, ~64px, no frame in light; on a pale round ground in dark) beside the field. Short placeholder "מה אכלת?" (keep the full aria-label).
3. Week strip.
4. Heading row with the two links (איפוס השבוע, לכל השבוע).
5. Day totals: ONE row of four equal cells (קל', חלבון, נתרן, סוכר מוסף) instead of wrapping chips. Keep everything `dayTotalsHtml` can express: unknown "?" values and the daily targets, when she has set them. Check its other callers.
6. The five meals STRICTLY in day order. Today the "hero" meal is pulled out and rendered first: render it in its own chronological place instead, still as the larger card with its buttons. All existing actions stay (cook, ate, date, replace, remove, freeform badge/items, eaten state).
7. Then the existing blocks: shopping card, weekend preps, air fryer carousel, and LAST the daily fact.
Loading skeletons and the empty-day note must fit the new order; keep the empty note short so meals stay near the top.

**Recipes:** title + count + "+ מתכון חדש"; search; filter; categories as a tidy 2-column list of slim divider cards (small tile drawing or marker, name, count) instead of the photo collages; recipe cards as in the sketch, drawing tile on the left. All three view modes (large / list / text) keep working.

**Recipe view (`recipeDetailsModal`):** the card described above. Its footer now takes a third of the screen: make it one row: primary "שיבוץ בתפריט", plus icon buttons with aria-labels for shopping list, edit, delete (delete visually last and quiet; keep its current confirm behaviour). Hide "0 דק'". Cooking entry point stays prominent.

**Chef, pantry, settings, all modals, cook mode (`cook-mode.js` has its own CSS):** inherit the new tokens and radii; fix whatever clashes. The pantry table must fit 375px with no sideways scroll.

**Drawings:** `recipeTileImage` / `TILE_ICONS` / `TILE_COLORS`: replace the thin line icons with flat, filled, recognisable food drawings (limited palette, no outline), one per existing keyword group plus the default; tint by the food group. Keep the keyword matching and the data-URI approach. Real photos and her own photos still win. Salmon must read as a salmon fillet, frittata as a pan.

## Must not break
Ids, inline handlers, localStorage keys, IndexedDB, share target, food log, Healing Cabin sync, Sheets. No new dependencies. No changes to nutrition logic or prompts.
Bump `sw.js` cache to v40 and add `./icons/mochi.svg` to CORE_ASSETS. If cook-mode.js or cooking-tips.js changes, bump its `?v=` in both index.html and sw.js.
Contrast ≥ 4.5:1 in both themes, tap targets ≥ 44px, text ≥ 14px (counters 12), nothing hidden under the bottom nav, no horizontal overflow at 360.
