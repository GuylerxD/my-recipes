# Decisions after the critique (these override recipe-cards-design.md)

1. Meal card buttons: hero keeps "להתחיל לבשל" + "אכלתי" as the button row; date / replace / remove become a compact icon row (44px each) in the card's top-left corner. Filled rows: actions go in their own bottom row.
2. Full light AND dark values for every token (nav, secondary, tip, tag-active, slot-empty, olive-on, danger surfaces, 5 category tints + inks). `#2e9e6a` becomes the primary green. No brown/beige/taupe left anywhere.
3. Totals: dedicated grid cells in `#plannerDayTotals` (value, optional "/ target", label with unit), keeping `+`, `?`, `.over` and tooltips. The X/5 count moves beside the day heading. `.totals-chip` stays for the freeform card.
4. Header keeps `#aiLimitIndicator` and `#btnInstallApp` (as a 44px icon button). Update every theme-color and the manifest, colours and description included.
5. Mochi sits INSIDE `#plannerChefBar`, so she hides with it in week mode. In dark, a padded round pale wrapper; ears never clipped.
6. planner-head: smaller fluid title, short label ("26 בדצמבר · 2 ארוחות להיום" / "26 בדצמבר · עוד אין ארוחות"), button never shrinks or wraps.
7. Pantry table: no min-width, last column hidden on phones, names wrap.
8. Recipe cards: tab needs no `overflow: hidden` on the card; category name comes from the existing category helpers; drawing on the left in list mode, on top in large mode. Ingredients: strip inline li styles, one `--card-line` border under each item instead of a repeating gradient. Hide zero minutes everywhere.
9. Font family on body, form controls inherit. cook styles live in index.html; do not bump cook-mode.js unless it changes.
10. Category tiles: slim flat cards, 2 columns, small tinted marker, names wrap, no protruding tabs.
11. Drawings: viewBox 400x300, full-bleed tint, art inside the central 180x180, softened enough to look right on the dark theme too. The four Unsplash onerror fallbacks use recipeTileImage.
12. The card motif is quiet: compact cards get the tab + red rule only. The full treatment (מהמטבח שלי, red rule, ruled ingredients) is for the recipe view. Remove speech-bubble tails. The general tip goes below the meals. Restyle smartSearchBtn, activeFilterChips, smartSearchNote, categorizeBanner, recentCookedSection. Update showLoadingStates to the new order.
