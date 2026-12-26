/**
 * Mochi insights: pure, offline-first food insights and meal suggestion for today.
 * Classic <script> (also imported by Node tests). Exposes globalThis.MochiInsights.
 *
 * No DOM, no storage, no Date.now(). Never throws on missing or malformed input.
 */
(function (root) {
  const DEFAULT_MEALS = ['בוקר', 'ביניים בוקר', 'צהריים', 'ביניים אחה"צ', 'ארוחת ערב'];
  const SNACK_MEALS = new Set(['ביניים בוקר', 'ביניים אחה"צ']);
  const MAIN_MEALS = new Set(['צהריים', 'ארוחת ערב']);
  const SLOT_CATEGORIES = {
    'בוקר': ['ארוחות בוקר'],
    'ביניים בוקר': ['נשנושים', 'קינוחים'],
    'צהריים': ['מנות עיקריות'],
    'ביניים אחה"צ': ['נשנושים', 'קינוחים'],
    'ארוחת ערב': ['מנות עיקריות']
  };

  const round = (n, decimals) => {
    const f = 10 ** decimals;
    return Math.round(n * f) / f;
  };

  function optNum(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function foodNameKey(name) {
    return String(name || '')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/[׳’‘`´]/g, "'")
      .replace(/[״“”]/g, '"')
      .toLowerCase();
  }

  function fmtInt(n) {
    return Math.round(Number(n) || 0).toLocaleString('he-IL');
  }

  function fmtNum(n) {
    const r = round(Number(n) || 0, 1);
    return r.toLocaleString('he-IL');
  }

  function joinHebrew(parts) {
    if (parts.length <= 1) return parts[0] || '';
    if (parts.length === 2) return `${parts[0]} ו${parts[1]}`;
    return `${parts.slice(0, -1).join(', ')} ו${parts[parts.length - 1]}`;
  }

  function parseDateKey(key) {
    const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return { y, m: mo, d };
  }

  function shiftDateKey(dateKey, deltaDays) {
    const p = parseDateKey(dateKey);
    if (!p) return '';
    const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + deltaDays));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function hashString(str) {
    let h = 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  /** Reads one item/entry supporting both eaten-log keys (protein/sodium/sugar) and FoodLog keys. */
  function readItem(src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return null;
    const cal = optNum(src.calories);
    const prot = optNum(src.protein_grams !== undefined ? src.protein_grams : src.protein);
    const sod = optNum(src.sodium_mg !== undefined ? src.sodium_mg : src.sodium);
    const sug = optNum(src.sugar_grams !== undefined ? src.sugar_grams : src.sugar);
    return {
      name: String(src.name || src.title || '').trim(),
      calories: cal === null ? 0 : round(cal, 0),
      protein_grams: prot === null ? 0 : round(prot, 1),
      sodium_mg: sod === null ? null : round(sod, 0),
      sugar_grams: sug === null ? null : round(sug, 1)
    };
  }

  /** Normalizes one eaten-log entry, preferring `items` when present. */
  function normalizeEntry(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const rawItems = Array.isArray(entry.items) ? entry.items.map(readItem).filter(Boolean) : [];
    const title = String(entry.title || '').trim() || (rawItems[0] && rawItems[0].name) || '';
    const hasNumeric = optNum(entry.calories) !== null
      || optNum(entry.protein_grams !== undefined ? entry.protein_grams : entry.protein) !== null;
    if (!title && rawItems.length === 0 && !hasNumeric) return null;

    const items = rawItems.length > 0 ? rawItems : [readItem({ ...entry, name: title })].filter(Boolean);
    if (items.length === 0) return null;
    const sum = sumItems(items);
    return {
      title,
      meal: String(entry.meal || '').trim(),
      at: Number(entry.at) || 0,
      items,
      calories: sum.calories,
      protein_grams: sum.protein_grams,
      sodium_mg: sum.sodium_mg,
      sugar_grams: sum.sugar_grams,
      hasUnknownSodium: sum.hasUnknownSodium,
      hasUnknownSugar: sum.hasUnknownSugar
    };
  }

  function sumItems(items) {
    const list = (Array.isArray(items) ? items : []).filter(Boolean);
    let calories = 0;
    let protein = 0;
    let sodiumSum = 0, sodiumKnown = 0;
    let sugarSum = 0, sugarKnown = 0;
    let hasUnknownSodium = false;
    let hasUnknownSugar = false;

    for (const it of list) {
      calories += optNum(it.calories) ?? 0;
      protein += optNum(it.protein_grams !== undefined ? it.protein_grams : it.protein) ?? 0;
      const sod = optNum(it.sodium_mg !== undefined ? it.sodium_mg : it.sodium);
      if (sod === null) hasUnknownSodium = true;
      else { sodiumSum += sod; sodiumKnown++; }
      const sug = optNum(it.sugar_grams !== undefined ? it.sugar_grams : it.sugar);
      if (sug === null) hasUnknownSugar = true;
      else { sugarSum += sug; sugarKnown++; }
    }

    return {
      calories: round(calories, 0),
      protein_grams: round(protein, 1),
      sodium_mg: list.length === 0 ? 0 : (sodiumKnown === 0 ? null : round(sodiumSum, 0)),
      sugar_grams: list.length === 0 ? 0 : (sugarKnown === 0 ? null : round(sugarSum, 1)),
      hasUnknownSodium,
      hasUnknownSugar
    };
  }

  function entriesForDay(log, dateKey) {
    if (!log || typeof log !== 'object' || Array.isArray(log) || !dateKey) return [];
    const dayObj = log[dateKey];
    if (!dayObj || typeof dayObj !== 'object' || Array.isArray(dayObj)) return [];
    return Object.values(dayObj).map(normalizeEntry).filter(Boolean);
  }

  function cleanTargets(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const out = { calories: null, protein_grams: null, sodium_mg: null, sugar_grams: null };
    for (const key of Object.keys(out)) {
      const n = optNum(src[key]);
      out[key] = n !== null && n > 0 ? n : null;
    }
    return out;
  }

  /**
   * 7-day average protein over the 7 calendar days before `todayKey`.
   * Only counts days with 3+ logged meals and at least 500 kcal; requires 3+ such days.
   */
  function recentAverage(log, todayKey) {
    if (!parseDateKey(todayKey) || !log || typeof log !== 'object') return null;
    const qualifying = [];
    for (let offset = 1; offset <= 7; offset++) {
      const dk = shiftDateKey(todayKey, -offset);
      const entries = entriesForDay(log, dk);
      if (entries.length < 3) continue;
      const dayTotal = sumItems(entries.flatMap(e => e.items));
      if (dayTotal.calories < 500) continue;
      qualifying.push({ dateKey: dk, calories: dayTotal.calories, protein_grams: dayTotal.protein_grams });
    }
    if (qualifying.length < 3) return null;
    const avgProtein = round(qualifying.reduce((s, d) => s + d.protein_grams, 0) / qualifying.length, 1);
    const avgCalories = round(qualifying.reduce((s, d) => s + d.calories, 0) / qualifying.length, 0);
    return { days: qualifying.length, avgProtein, avgCalories };
  }

  /** Dish eaten on 3+ different days in the 14 days before `todayKey` (skips 0 kcal). */
  function recentHabit(log, todayKey) {
    if (!parseDateKey(todayKey) || !log || typeof log !== 'object') return null;
    const byKey = new Map();
    for (let offset = 1; offset <= 14; offset++) {
      const dk = shiftDateKey(todayKey, -offset);
      const entries = entriesForDay(log, dk);
      const seenToday = new Set();
      for (const e of entries) {
        if (e.calories <= 0) continue;
        const key = foodNameKey(e.title);
        if (!key || seenToday.has(key)) continue;
        seenToday.add(key);
        const rec = byKey.get(key) || { key, title: e.title, days: 0, latestOffset: offset };
        rec.days += 1;
        if (offset < rec.latestOffset) {
          rec.latestOffset = offset;
          rec.title = e.title;
        }
        byKey.set(key, rec);
      }
    }
    let best = null;
    for (const rec of byKey.values()) {
      if (rec.days < 3) continue;
      if (!best || rec.days > best.days || (rec.days === best.days && rec.latestOffset < best.latestOffset)) {
        best = rec;
      }
    }
    return best;
  }

  function cleanPlanned(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(p => p && typeof p === 'object' && !Array.isArray(p))
      .map(p => ({
        meal: String(p.meal || '').trim(),
        title: String(p.title || '').trim(),
        eaten: Boolean(p.eaten),
        calories: optNum(p.calories) ?? 0,
        protein_grams: optNum(p.protein_grams !== undefined ? p.protein_grams : p.protein) ?? 0,
        sodium_mg: optNum(p.sodium_mg !== undefined ? p.sodium_mg : p.sodium),
        sugar_grams: optNum(p.sugar_grams !== undefined ? p.sugar_grams : p.sugar),
        recipeIds: Array.isArray(p.recipeIds) ? p.recipeIds.map(x => String(x)).filter(Boolean) : []
      }))
      .filter(p => p.meal);
  }

  function cleanRecipes(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(r => r && typeof r === 'object' && !Array.isArray(r) && r.id !== null && r.id !== undefined && String(r.title || '').trim())
      .map(r => ({
        id: String(r.id),
        title: String(r.title).trim(),
        calories: optNum(r.calories) ?? 0,
        protein_grams: optNum(r.protein_grams !== undefined ? r.protein_grams : r.protein) ?? 0,
        categories: Array.isArray(r.categories) ? r.categories.map(c => String(c || '').trim()).filter(Boolean) : [],
        isBasePrep: Boolean(r.isBasePrep !== undefined ? r.isBasePrep : r.is_base_prep)
      }));
  }

  function buildOpening({ eatenCount, now, targets, todayTotals }) {
    const hour = now instanceof Date && !Number.isNaN(now.getTime()) ? now.getHours() : 12;
    if (eatenCount === 0) {
      if (hour >= 5 && hour < 12) return 'בוקר טוב! עוד לא סימנת מה אכלת היום, בואי נראה מה בתכנון.';
      if (hour >= 12 && hour < 18) return 'היי! עוד לא סימנת ארוחות להיום. כשתאכלי, סמני לי ואעדכן.';
      return 'ערב נעים! עוד לא סימנת מה אכלת היום, אפשר לספר לי בתיבה.';
    }
    if (targets.protein_grams && todayTotals.protein_grams >= targets.protein_grams) {
      return 'איזה יופי, כבר הגעת ליעד החלבון היום! הנה תמונת המצב שלך.';
    }
    if (eatenCount === 1) {
      return 'התחלה יפה! סימנת היום ארוחה אחת, הנה מה שראיתי עד עכשיו.';
    }
    if (eatenCount === 2) {
      return 'היי! סימנת עד עכשיו שתי ארוחות היום, הנה כמה דברים ששמתי לב אליהם.';
    }
    return `היי! סימנת עד עכשיו ${eatenCount} ארוחות היום, הנה כמה דברים ששמתי לב אליהם.`;
  }

  function pickSuggestion({ meals, currentIdx, planned, todayEntries, todayTotals, targets, recipes, todayKey }) {
    if (!meals.length) return null;
    const occupied = new Set();
    for (const p of planned) {
      if (p.title || p.recipeIds.length > 0) occupied.add(p.meal);
    }
    for (const e of todayEntries) {
      if (e.meal) occupied.add(e.meal);
    }

    // First empty meal from currentIdx onward; never wraps to earlier meals.
    const targetMeal = meals.slice(currentIdx).find(m => !occupied.has(m)) || null;
    if (!targetMeal) return null;

    const preferredCats = SLOT_CATEGORIES[targetMeal];
    if (!preferredCats) return null;
    const minProtein = SNACK_MEALS.has(targetMeal) ? 8 : (MAIN_MEALS.has(targetMeal) || targetMeal === 'בוקר' ? 15 : 15);

    const excludedIds = new Set();
    const excludedTitles = new Set();
    for (const p of planned) {
      p.recipeIds.forEach(id => excludedIds.add(id));
      const tk = foodNameKey(p.title);
      if (tk) excludedTitles.add(tk);
    }
    for (const e of todayEntries) {
      const tk = foodNameKey(e.title);
      if (tk) excludedTitles.add(tk);
    }

    const candidates = recipes.filter(r => {
      if (r.isBasePrep) return false;
      if (excludedIds.has(r.id)) return false;
      const tk = foodNameKey(r.title);
      if (tk && excludedTitles.has(tk)) return false;
      if (r.protein_grams < minProtein) return false;
      return r.categories.some(c => preferredCats.includes(c));
    });

    if (candidates.length === 0) return null;

    let pool = candidates;
    if (targets.calories) {
      const plannedUneatenCal = planned
        .filter(p => !p.eaten && p.title)
        .reduce((s, p) => s + p.calories, 0);
      const remaining = targets.calories - todayTotals.calories - plannedUneatenCal;
      if (remaining > 0) {
        const fitting = candidates.filter(r => r.calories > 0 && r.calories <= remaining);
        if (fitting.length > 0) pool = fitting;
      }
    }

    const sorted = pool.slice().sort((a, b) => {
      if (b.protein_grams !== a.protein_grams) return b.protein_grams - a.protein_grams;
      const aCal = a.calories > 0 ? a.calories : Infinity;
      const bCal = b.calories > 0 ? b.calories : Infinity;
      if (aCal !== bCal) return aCal - bCal;
      return a.id.localeCompare(b.id);
    });

    const top = sorted.slice(0, 3);
    const chosen = top[hashString(`${todayKey || ''}|${targetMeal}`) % top.length];
    const whyParts = [`${fmtNum(chosen.protein_grams)} ג׳ חלבון`];
    if (chosen.calories > 0) whyParts.push(`${fmtInt(chosen.calories)} קל׳`);
    return {
      recipeId: chosen.id,
      meal: targetMeal,
      why: whyParts.join(' · ')
    };
  }

  function build(input) {
    const cfg = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    const todayKey = parseDateKey(cfg.todayKey) ? String(cfg.todayKey) : '';
    const meals = Array.isArray(cfg.meals) && cfg.meals.length
      ? cfg.meals.map(m => String(m || '').trim()).filter(Boolean)
      : DEFAULT_MEALS;
    const rawIdx = Number(cfg.currentMealIndex);
    const currentIdx = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < meals.length ? rawIdx : 0;
    const now = cfg.now instanceof Date && !Number.isNaN(cfg.now.getTime()) ? cfg.now : null;

    const todayEntries = entriesForDay(cfg.log, todayKey);
    const eatenCount = todayEntries.length;
    const todayItems = todayEntries.flatMap(e => e.items);
    const todayTotals = sumItems(todayItems);
    const planned = cleanPlanned(cfg.planned);
    const targets = cleanTargets(cfg.targets);
    const recipes = cleanRecipes(cfg.recipes);
    const fixableUnknown = Boolean(cfg.fixableUnknown);
    const tips = (Array.isArray(cfg.tips) ? cfg.tips : [])
      .map(t => String(t || '').trim())
      .filter(Boolean);

    const insights = [];
    const addInsight = (id, icon, title, text) => {
      if (insights.length < 4) insights.push({ id, icon, title, text });
    };

    // 1. protein-target
    if (targets.protein_grams && eatenCount > 0) {
      const left = round(targets.protein_grams - todayTotals.protein_grams, 1);
      if (left <= 0) {
        addInsight(
          'protein-target',
          'target',
          'יעד החלבון הושג',
          `הגעת ל-${fmtNum(todayTotals.protein_grams)} ג׳ חלבון מתוך יעד של ${fmtNum(targets.protein_grams)} ג׳.`
        );
      } else {
        const mealOrder = m => {
          const i = meals.indexOf(m);
          return i < 0 ? 999 : i;
        };
        const uneatenWithProt = planned
          .filter(p => !p.eaten && p.title && p.protein_grams > 0)
          .sort((a, b) => mealOrder(a.meal) - mealOrder(b.meal));
        const upcoming = uneatenWithProt.find(p => mealOrder(p.meal) >= currentIdx) || uneatenWithProt[0] || null;
        let text = `אכלת עד עכשיו ${fmtNum(todayTotals.protein_grams)} ג׳ חלבון, ונשארו עוד ${fmtNum(left)} ג׳ ליעד של ${fmtNum(targets.protein_grams)} ג׳.`;
        if (upcoming) {
          text += ` ${upcoming.title} ב${upcoming.meal} תוסיף עוד ${fmtNum(upcoming.protein_grams)} ג׳.`;
        }
        addInsight('protein-target', 'target', 'יעד החלבון היום', text);
      }
    }

    // 2. protein-source
    const proteinMeals = todayEntries.filter(e => e.protein_grams > 0);
    if (proteinMeals.length >= 2) {
      let top = proteinMeals[0];
      for (let i = 1; i < proteinMeals.length; i++) {
        if (proteinMeals[i].protein_grams > top.protein_grams) top = proteinMeals[i];
      }
      addInsight(
        'protein-source',
        'dumbbell',
        'עיקר החלבון היום',
        `${top.title} נתנה לך הכי הרבה חלבון עד עכשיו: ${fmtNum(top.protein_grams)} ג׳.`
      );
    }

    // 3. over-target (calories / sodium / sugar above her own target; neutral, never protein)
    if (eatenCount > 0) {
      const overParts = [];
      if (targets.calories && todayTotals.calories > targets.calories) {
        overParts.push({
          short: `קלוריות (${fmtInt(todayTotals.calories)} מתוך ${fmtInt(targets.calories)})`,
          single: `סך הקלוריות היום (${fmtInt(todayTotals.calories)}) עבר את היעד שקבעת (${fmtInt(targets.calories)}).`
        });
      }
      if (targets.sodium_mg && todayTotals.sodium_mg !== null && todayTotals.sodium_mg > targets.sodium_mg) {
        overParts.push({
          short: `נתרן (${fmtInt(todayTotals.sodium_mg)} מ״ג מתוך ${fmtInt(targets.sodium_mg)})`,
          single: `סך הנתרן היום (${fmtInt(todayTotals.sodium_mg)} מ״ג) עבר את היעד שקבעת (${fmtInt(targets.sodium_mg)} מ״ג).`
        });
      }
      if (targets.sugar_grams && todayTotals.sugar_grams !== null && todayTotals.sugar_grams > targets.sugar_grams) {
        overParts.push({
          short: `סוכר מוסף (${fmtNum(todayTotals.sugar_grams)} ג׳ מתוך ${fmtNum(targets.sugar_grams)})`,
          single: `סך הסוכר המוסף היום (${fmtNum(todayTotals.sugar_grams)} ג׳) עבר את היעד שקבעת (${fmtNum(targets.sugar_grams)} ג׳).`
        });
      }
      if (overParts.length === 1) {
        addInsight('over-target', 'gauge', 'מעל היעד היומי', overParts[0].single);
      } else if (overParts.length > 1) {
        addInsight(
          'over-target',
          'gauge',
          'מעל היעד היומי',
          `היום עברת את היעד שקבעת ב${joinHebrew(overParts.map(p => p.short))}.`
        );
      }
    }

    // 4. habit (last 14 days before today, 3+ different days, skipping 0 kcal)
    const habit = recentHabit(cfg.log, todayKey);
    if (habit) {
      addInsight(
        'habit',
        'star',
        'מנה שחוזרת אצלך',
        `אכלת "${habit.title}" כבר ${habit.days} פעמים בשבועיים האחרונים.`
      );
    }

    // 5. average (last 7 days before today, 3+ meals & >= 500 kcal, >= 3 days)
    const avg = recentAverage(cfg.log, todayKey);
    if (avg) {
      addInsight(
        'average',
        'trending-up',
        'ממוצע השבוע האחרון',
        `בשבוע האחרון, בימים שסימנת (${avg.days} ימים), אכלת בממוצע ${fmtNum(avg.avgProtein)} ג׳ חלבון ליום.`
      );
    }

    // 6. unknown (eaten items lack sodium / sugar)
    if (eatenCount > 0 && (todayTotals.hasUnknownSodium || todayTotals.hasUnknownSugar)) {
      const what = todayTotals.hasUnknownSodium && todayTotals.hasUnknownSugar
        ? 'הנתרן והסוכר המוסף'
        : (todayTotals.hasUnknownSodium ? 'הנתרן' : 'הסוכר המוסף');
      const hint = fixableUnknown ? ' אפשר להשלים בהגדרות ← מעקב תזונה.' : '';
      addInsight(
        'unknown',
        'info',
        'סיכום חלקי',
        `בחלק מהמנות שסימנת היום חסרים נתוני ${what}, אז הסכום חלקי.${hint}`
      );
    }

    // 7. next (only when nothing eaten today)
    if (eatenCount === 0) {
      const mealOrder = m => {
        const i = meals.indexOf(m);
        return i < 0 ? 999 : i;
      };
      const uneaten = planned
        .filter(p => !p.eaten && p.title)
        .sort((a, b) => mealOrder(a.meal) - mealOrder(b.meal));
      const nextSlot = uneaten.find(p => mealOrder(p.meal) >= currentIdx) || uneaten[0] || null;
      if (nextSlot) {
        addInsight(
          'next',
          'utensils',
          'הארוחה הבאה',
          `הארוחה הבאה שמתוכננת לך היא ${nextSlot.meal}: ${nextSlot.title}.`
        );
      } else {
        addInsight(
          'next',
          'utensils',
          'עוד לא נרשם היום',
          'אפשר לספר לי בתיבה למעלה מה אכלת, או לשבץ ארוחה בתפריט.'
        );
      }
    }

    // 8. tip (fills up to at least 2 cards, distinct texts)
    const usedTips = new Set();
    for (const tipText of tips) {
      if (insights.length >= 2) break;
      if (usedTips.has(tipText)) continue;
      usedTips.add(tipText);
      addInsight('tip', 'lightbulb', 'טיפ קטן', tipText);
    }

    const opening = buildOpening({ eatenCount, now, targets, todayTotals });
    const suggestion = pickSuggestion({
      meals, currentIdx, planned, todayEntries, todayTotals, targets, recipes, todayKey
    });

    return { opening, eatenCount, insights, suggestion };
  }

  root.MochiInsights = {
    build,
    recentAverage,
    recentHabit,
    foodNameKey,
    sumItems,
    shiftDateKey
  };
})(typeof window !== 'undefined' ? window : globalThis);
