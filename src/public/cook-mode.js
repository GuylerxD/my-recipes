/**
 * Cooking mode: a recipe, one step at a time, with timers.
 *
 * Pure helpers (also used by the Node tests):
 *   parseSteps(instructions)   → [{ title, text }]   "כותרת: הסבר" lines get a title
 *   findTimers(text)           → [{ seconds, label, start, end }]
 *   scaleIngredient(ing, f)    → display text with the amount multiplied
 *   stepIngredients(text, ings)→ the ingredients a step mentions
 * UI (browser only):
 *   CookMode.open(recipe, { step, factor, startTimer, onCooked, onPhoto })
 * Exposes globalThis.CookMode.
 */
(function (root) {
  // ---------------------------------------------------------------------------
  // Steps
  // ---------------------------------------------------------------------------
  const STEP_MARKER = /^\s*(?:שלב\s*\d{1,2}\s*[:.)\-–]?|\d{1,2}\s*[.)\-–:](?!\d)|[•·*▪◦\-–—]+)\s*/;
  const HEADER_ONLY = /^(?:אופן|דרך|שלבי|הוראות)?\s*ה?הכנה\s*:?$|^(?:instructions|method|directions|steps)\s*:?$/i;

  function splitTitle(line) {
    const m = String(line).match(/^([^:：\n]{2,34})[:：]\s*([\s\S]+)$/);
    if (m) {
      const head = m[1].trim();
      if (head.split(/\s+/).length <= 5 && !/\d/.test(head)) return { title: head, text: m[2].trim() };
    }
    return { title: '', text: String(line).trim() };
  }

  function parseSteps(instructions) {
    let text = Array.isArray(instructions) ? instructions.join('\n') : String(instructions || '');
    text = text.replace(/\r/g, '').trim();
    if (!text) return [];
    let lines = text.split(/\n+/).map(s => s.trim()).filter(Boolean).filter(l => !HEADER_ONLY.test(l));
    if (lines.length === 1) {
      // "1. ... 2. ... 3. ..." in one paragraph
      const numbered = lines[0].split(/\s+(?=\d{1,2}[.)]\s)/);
      if (numbered.length > 1) lines = numbered;
      else {
        // One long paragraph: every sentence or two becomes a step
        const sentences = lines[0].split(/(?<=[.!?])\s+(?=\S)/).filter(Boolean);
        if (sentences.length > 2) {
          lines = [];
          for (let i = 0; i < sentences.length; i++) {
            const s = sentences[i];
            if (lines.length && s.length < 40) lines[lines.length - 1] += ' ' + s;
            else lines.push(s);
          }
        }
      }
    }
    return lines
      .map(l => l.replace(STEP_MARKER, '').trim())
      .filter(Boolean)
      .map(splitTitle);
  }

  /** Steps → instructions text that parseSteps reads back with the same titles. */
  function stepsToInstructions(steps) {
    return (steps || [])
      .map(s => ({ title: String(s.title || '').replace(/[:：]/g, ' ').trim(), text: String(s.text || '').trim() }))
      .filter(s => s.text)
      .map((s, i) => `${i + 1}. ${s.title ? s.title + ': ' : ''}${s.text}`)
      .join('\n');
  }

  /** True when the steps are worth tidying up with the chef (one blob, or no titles at all). */
  function stepsNeedTidying(instructions) {
    const steps = parseSteps(instructions);
    if (steps.length === 0) return false;
    if (steps.length === 1) return steps[0].text.length > 120;
    return !steps.some(s => s.title);
  }

  // ---------------------------------------------------------------------------
  // Timers in the text: "10 דקות", "10-12 דקות", "חצי שעה", "שעה וחצי", "5 minutes"
  // ---------------------------------------------------------------------------
  const UNIT = String.raw`(דקות|דקה|דק['׳]|דק|שעות|שעה|שניות|שנייה|שניה|minutes|minute|mins|min|hours|hour|hrs|hr|seconds|second|secs|sec)`;
  const NUM = String.raw`(\d+(?:[.,]\d+)?|½)`;
  const WORD_NUMBERS = {
    'אחת': 1, 'אחד': 1, 'שתי': 2, 'שתיים': 2, 'שניים': 2, 'שני': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4,
    'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8, 'תשע': 9, 'תשעה': 9,
    'עשר': 10, 'עשרה': 10, 'רבע': 0.25, 'עשרים': 20, 'שלושים': 30, 'ארבעים': 40, 'חמישים': 50, 'שישים': 60
  };
  const WORDS = Object.keys(WORD_NUMBERS).sort((a, b) => b.length - a.length).join('|');

  function unitSeconds(unit) {
    const u = String(unit).toLowerCase();
    if (u.startsWith('שע') || u.startsWith('h')) return 3600;
    if (u.startsWith('שני') || u.startsWith('s')) return 1;
    return 60;
  }
  const num = s => (s === '½' ? 0.5 : parseFloat(String(s).replace(',', '.')));

  // Order matters: longer phrases first, so "שעה וחצי" isn't read as "שעה".
  const TIMER_PATTERNS = [
    { re: /(שעתיים|שעה)\s+ו(חצי|רבע)/g, sec: m => (m[1] === 'שעתיים' ? 7200 : 3600) + (m[2] === 'חצי' ? 1800 : 900) },
    { re: /(חצי|רבע)\s+(שעה|דקה)/g, sec: m => (m[2] === 'שעה' ? 3600 : 60) * (m[1] === 'חצי' ? 0.5 : 0.25) },
    { re: /שעתיים/g, sec: () => 7200 },
    { re: new RegExp(String.raw`(?<![\d.,])${NUM}\s*(?:[-–־]|עד|או)\s*${NUM}\s*${UNIT}`, 'gi'), sec: m => num(m[1]) * unitSeconds(m[3]) },
    { re: new RegExp(String.raw`(?<![\d.,])${NUM}\s*[-־]?\s*${UNIT}(?![a-zא-ת])`, 'gi'), sec: m => num(m[1]) * unitSeconds(m[2]) },
    { re: new RegExp(String.raw`(?<![א-ת])(?:כ[-־]?)?(${WORDS})\s+${UNIT}`, 'g'), sec: m => WORD_NUMBERS[m[1]] * unitSeconds(m[2]) },
    { re: /(?<![א-ת\d])(?:כ[-־]?)?(שעה|דקה)(?:\s*(?:[-–־]|או)\s*(שתיים|שעתיים))?(?![א-ת])/g, sec: m => (m[1] === 'שעה' ? 3600 : 60) }
  ];

  function formatClock(totalSeconds) {
    const s = Math.max(0, Math.round(totalSeconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = n => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
  }

  function findTimers(text) {
    const src = String(text || '');
    const taken = new Array(src.length).fill(false);
    const found = [];
    for (const p of TIMER_PATTERNS) {
      p.re.lastIndex = 0;
      let m;
      while ((m = p.re.exec(src))) {
        const start = m.index;
        const end = start + m[0].length;
        if (taken.slice(start, end).some(Boolean)) continue;
        const seconds = Math.round(p.sec(m));
        if (!(seconds >= 5 && seconds <= 24 * 3600)) continue;
        for (let i = start; i < end; i++) taken[i] = true;
        found.push({ seconds, label: m[0].trim(), start, end });
      }
    }
    found.sort((a, b) => a.start - b.start);
    // "שעה ו-20 דקות": one timer, not two
    for (let i = 0; i < found.length - 1; i++) {
      const a = found[i], b = found[i + 1];
      const between = src.slice(a.end, b.start);
      if (a.seconds % 3600 === 0 && b.seconds < 3600 && /^\s*ו[-־]?\s*$/.test(between)) {
        found.splice(i, 2, { seconds: a.seconds + b.seconds, label: src.slice(a.start, b.end).trim(), start: a.start, end: b.end });
      }
    }
    return found;
  }

  // ---------------------------------------------------------------------------
  // Amounts: scaling "1 1/2", "½", "2-3", "200"
  // ---------------------------------------------------------------------------
  const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
  const AMOUNT_RE = /(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?(?:\s*[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛])/g;

  function parseAmount(token) {
    const t = String(token).trim();
    let m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
    m = t.match(/^(\d+)\/(\d+)$/);
    if (m) return Number(m[1]) / Number(m[2]);
    m = t.match(/^(\d+(?:[.,]\d+)?)\s*([½¼¾⅓⅔⅛])?$/);
    if (m) return parseFloat(m[1].replace(',', '.')) + (m[2] ? FRACTIONS[m[2]] : 0);
    if (FRACTIONS[t] !== undefined) return FRACTIONS[t];
    return NaN;
  }

  function formatAmount(n) {
    if (!isFinite(n)) return '';
    if (n >= 100) return String(Math.round(n / 5) * 5);
    if (n >= 10) return String(Math.round(n));
    const whole = Math.floor(n);
    const rest = n - whole;
    const options = [[0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];
    let best = options[0];
    for (const o of options) if (Math.abs(rest - o[0]) < Math.abs(rest - best[0])) best = o;
    if (Math.abs(rest - best[0]) > 0.06) return String(Math.round(n * 10) / 10);
    const w = best[0] === 1 ? whole + 1 : whole;
    if (!best[1]) return String(w);
    return w ? `${w}${best[1]}` : best[1];
  }

  function scaleAmountText(text, factor) {
    if (!factor || factor === 1) return String(text || '');
    return String(text || '').replace(AMOUNT_RE, tok => {
      const v = parseAmount(tok);
      return isFinite(v) ? formatAmount(v * factor) : tok;
    });
  }

  /** One ingredient as display text, amounts multiplied by factor. */
  function scaleIngredient(ing, factor = 1) {
    if (typeof ing === 'string') {
      // Only the leading amount: "2 כוסות קמח", not numbers inside the name ("קפסולה 11")
      return ing.replace(/^\s*(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?(?:\s*[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛])(\s*[-–]\s*(\d+(?:[.,]\d+)?))?/, (all) => scaleAmountText(all, factor));
    }
    if (!ing || typeof ing !== 'object') return '';
    const amount = scaleAmountText(ing.amount || '', factor);
    return [amount, ing.unit || '', ing.name || ''].map(s => String(s).trim()).filter(Boolean).join(' ');
  }

  // ---------------------------------------------------------------------------
  // Which ingredients a step uses (by the ingredient's main word)
  // ---------------------------------------------------------------------------
  const UNIT_WORDS = new Set(['גרם', 'גר', 'ג', 'קג', 'קילו', 'מל', 'מ"ל', 'ליטר', 'כוס', 'כוסות', 'כוסית', 'כף', 'כפות', 'כפית', 'כפיות',
    'יחידה', 'יחידות', 'חבילה', 'חבילת', 'קופסה', 'קופסת', 'שקית', 'פחית', 'קורט', 'קמצוץ', 'חופן', 'פרוסה', 'פרוסות', 'שן', 'שיני',
    'ענף', 'ענפי', 'צרור', 'כ', 'בערך', 'g', 'gr', 'grams', 'kg', 'ml', 'cup', 'cups', 'tbsp', 'tsp', 'tablespoon', 'tablespoons', 'teaspoon', 'teaspoons']);
  const SKIP_WORDS = new Set(['של', 'עם', 'או', 'גדול', 'גדולה', 'קטן', 'קטנה', 'טרי', 'טרייה', 'קצוץ', 'קצוצה', 'מגורר', 'מגוררת']);

  function norm(s) {
    return String(s || '').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/["'״׳.,;:()\-–/]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const stem = w => (w.length > 3 ? w.replace(/(יות|ות|ים|ית|ה)$/, '') : w);

  function ingredientKeyWord(ing) {
    const raw = typeof ing === 'string' ? ing : (ing && ing.name) || '';
    // Names often carry their amount too ("2 כפות קוטג'"), so units are skipped either way.
    const words = norm(raw.replace(AMOUNT_RE, ' ')).split(' ').filter(Boolean);
    const key = words.find(w => !UNIT_WORDS.has(w) && !SKIP_WORDS.has(w) && w.length >= 2);
    if (!key) return '';
    const s = stem(key);
    return s.length >= 3 ? s : key; // "כפות" → "כפ" would match "כפית"
  }

  function stepIngredients(stepText, ingredients) {
    const tokens = norm(stepText).split(' ').filter(Boolean);
    const variants = tokens.flatMap(t => {
      const out = [t];
      let x = t;
      for (let i = 0; i < 2 && x.length > 2 && 'והבלמשכ'.includes(x[0]); i++) { x = x.slice(1); out.push(x); }
      return out;
    });
    return (ingredients || []).filter(ing => {
      const key = ingredientKeyWord(ing);
      return key.length >= 2 && variants.some(v => v.startsWith(key));
    });
  }

  // ---------------------------------------------------------------------------
  // UI (browser only)
  // ---------------------------------------------------------------------------
  const isBrowser = typeof document !== 'undefined';

  function esc(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

  /** Step text as HTML, each time phrase a tappable timer chip. */
  function textWithTimerChips(text, timers, chipFor) {
    let html = '';
    let pos = 0;
    timers.forEach((t, i) => {
      html += esc(text.slice(pos, t.start));
      html += chipFor(t, i);
      pos = t.end;
    });
    return html + esc(text.slice(pos));
  }

  const session = {
    recipe: null,
    steps: [],
    ingredients: [],
    step: 0,          // 0 = "before we start", 1..n = steps, n+1 = done
    factor: 1,
    baseServings: null,
    onCooked: null,
    onPhoto: null,
    cookedReported: false,
    pushedHistory: false
  };
  const timers = new Map(); // key → { key, recipeTitle, stepTitle, label, total, remaining, endAt, running, done }
  let tickHandle = null;
  let wakeLock = null;
  let audioCtx = null;
  let alarmHandle = null;
  let el = null; // root element

  const FACTORS = [0.5, 1, 1.5, 2, 3, 4];

  function ensureAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch {}
  }

  function beep() {
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime;
    [0, 0.22, 0.44].forEach((d, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = i === 2 ? 1175 : 880;
      gain.gain.setValueAtTime(0.0001, t0 + d);
      gain.gain.exponentialRampToValueAtTime(0.35, t0 + d + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.18);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0 + d);
      osc.stop(t0 + d + 0.2);
    });
  }

  async function keepScreenOn() {
    try {
      if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch { wakeLock = null; }
  }
  function letScreenSleep() {
    try { if (wakeLock) wakeLock.release(); } catch {}
    wakeLock = null;
  }

  function timerKey(stepIndex, timerIndex) {
    return `${session.recipe ? session.recipe.id : 'r'}:${stepIndex}:${timerIndex}`;
  }

  function getTimer(stepIndex, timerIndex, t) {
    const key = timerKey(stepIndex, timerIndex);
    if (!timers.has(key)) {
      const st = session.steps[stepIndex - 1] || {};
      timers.set(key, {
        key,
        recipeTitle: session.recipe ? session.recipe.title : '',
        stepTitle: st.title || `שלב ${stepIndex}`,
        label: t.label,
        total: t.seconds,
        remaining: t.seconds,
        endAt: null,
        running: false,
        done: false
      });
    }
    return timers.get(key);
  }

  function timeLeft(tm) {
    return tm.running ? Math.max(0, (tm.endAt - Date.now()) / 1000) : tm.remaining;
  }

  function startTimer(tm) {
    ensureAudio();
    if (tm.done) { tm.done = false; tm.remaining = tm.total; }
    tm.endAt = Date.now() + tm.remaining * 1000;
    tm.running = true;
    ensureTicking();
    refreshTimers();
  }
  function pauseTimer(tm) {
    tm.remaining = timeLeft(tm);
    tm.running = false;
    tm.endAt = null;
    refreshTimers();
  }
  function resetTimer(tm) {
    tm.running = false;
    tm.done = false;
    tm.endAt = null;
    tm.remaining = tm.total;
    refreshTimers();
    stopAlarmIfQuiet();
  }
  function toggleTimer(key) {
    const tm = timers.get(key);
    if (!tm) return;
    if (tm.running) pauseTimer(tm); else startTimer(tm);
  }

  function ensureTicking() {
    if (tickHandle) return;
    tickHandle = setInterval(tick, 250);
  }

  function tick() {
    let anyRunning = false;
    timers.forEach(tm => {
      if (!tm.running) return;
      if (timeLeft(tm) <= 0) {
        tm.running = false;
        tm.remaining = 0;
        tm.done = true;
        tm.endAt = null;
        ringAlarm(tm);
      } else {
        anyRunning = true;
      }
    });
    refreshTimers();
    if (!anyRunning) { clearInterval(tickHandle); tickHandle = null; }
  }

  function ringAlarm(tm) {
    ensureBanner();
    const banner = document.getElementById('cookAlarm');
    banner.querySelector('.cook-alarm-text').textContent = `הטיימר של "${tm.stepTitle}" הסתיים`;
    banner.hidden = false;
    if (alarmHandle) return;
    let rings = 0;
    const ring = () => {
      beep();
      try { if (navigator.vibrate) navigator.vibrate([300, 120, 300]); } catch {}
      if (++rings >= 40) stopAlarm();
    };
    ring();
    alarmHandle = setInterval(ring, 1500);
  }

  function stopAlarm() {
    if (alarmHandle) { clearInterval(alarmHandle); alarmHandle = null; }
    try { if (navigator.vibrate) navigator.vibrate(0); } catch {}
    const banner = document.getElementById('cookAlarm');
    if (banner) banner.hidden = true;
    // A timer that rang and was acknowledged is cleared from the bar
    timers.forEach((tm, key) => { if (tm.done) timers.delete(key); });
    refreshTimers();
  }
  function stopAlarmIfQuiet() {
    if (![...timers.values()].some(t => t.done)) stopAlarm();
  }

  function ensureBanner() {
    if (document.getElementById('cookAlarm')) return;
    const banner = document.createElement('div');
    banner.id = 'cookAlarm';
    banner.className = 'cook-alarm';
    banner.setAttribute('role', 'alert');
    banner.hidden = true;
    banner.innerHTML = `${icon('timer')}<span class="cook-alarm-text"></span><button type="button" class="cook-alarm-stop">עצירה</button>`;
    banner.querySelector('button').addEventListener('click', stopAlarm);
    document.body.appendChild(banner);
  }

  /** Updates every timer display in place (the step, the bar above it, the floating pill). */
  function refreshTimers() {
    if (!isBrowser) return;
    document.querySelectorAll('[data-timer-display]').forEach(node => {
      const tm = timers.get(node.getAttribute('data-timer-display'));
      if (tm) node.textContent = formatClock(timeLeft(tm));
    });
    document.querySelectorAll('[data-timer-toggle]').forEach(btn => {
      const tm = timers.get(btn.getAttribute('data-timer-toggle'));
      if (!tm) return;
      const label = tm.running ? 'השהיה' : (tm.done ? 'שוב' : (tm.remaining < tm.total ? 'המשך' : 'התחלה'));
      btn.innerHTML = `${icon(tm.running ? 'pause' : 'play')}<span>${label}</span>`;
      btn.classList.toggle('running', tm.running);
    });
    document.querySelectorAll('[data-timer-box]').forEach(box => {
      const tm = timers.get(box.getAttribute('data-timer-box'));
      box.classList.toggle('running', !!(tm && tm.running));
      box.classList.toggle('done', !!(tm && tm.done));
    });
    renderTimerBar();
    renderPill();
  }

  /** Running timers of other steps, above the current step. */
  function renderTimerBar() {
    if (!el) return;
    const bar = el.querySelector('.cook-timers');
    const current = `${session.recipe ? session.recipe.id : 'r'}:${session.step}:`;
    const active = [...timers.values()].filter(t => (t.running || t.done || t.remaining < t.total) && !t.key.startsWith(current));
    bar.hidden = active.length === 0;
    bar.innerHTML = active.map(t => `
      <button type="button" class="cook-timer-chip ${t.running ? 'running' : ''} ${t.done ? 'done' : ''}" data-goto-timer="${esc(t.key)}">
        ${icon('timer')}<span class="cook-timer-chip-name">${esc(t.stepTitle)}</span><b>${formatClock(timeLeft(t))}</b>
      </button>`).join('');
  }

  /** With cooking mode closed: a small pill above the bottom bar while a timer runs. */
  function renderPill() {
    let pill = document.getElementById('cookTimerPill');
    const open = el && !el.hidden;
    const active = [...timers.values()].filter(t => t.running || t.done);
    if (open || active.length === 0) { if (pill) pill.hidden = true; return; }
    if (!pill) {
      pill = document.createElement('button');
      pill.type = 'button';
      pill.id = 'cookTimerPill';
      pill.className = 'cook-timer-pill';
      pill.addEventListener('click', () => { if (session.recipe) open(session.recipe, { step: session.step, factor: session.factor, onCooked: session.onCooked, onPhoto: session.onPhoto, keepStep: true }); });
      document.body.appendChild(pill);
    }
    const next = active.slice().sort((a, b) => timeLeft(a) - timeLeft(b))[0];
    pill.hidden = false;
    pill.innerHTML = `${icon('timer')}<span>${esc(next.stepTitle)}</span><b>${formatClock(timeLeft(next))}</b>${active.length > 1 ? `<small>+${active.length - 1}</small>` : ''}`;
  }

  // ---------- servings ----------
  function servingsLabel() {
    if (session.baseServings) {
      const n = Math.round(session.baseServings * session.factor * 2) / 2;
      const T = root.RecipeTags;
      if (T && Number.isInteger(n)) return T.servingCountLabel(n, session.servingUnit);
      return n === 1 ? 'מנה אחת' : `${formatAmount(n)} מנות`;
    }
    return `כמות ×${formatAmount(session.factor)}`;
  }
  function changeServings(dir) {
    if (session.baseServings) {
      const n = Math.max(1, Math.round(session.baseServings * session.factor) + dir);
      session.factor = n / session.baseServings;
    } else {
      const i = FACTORS.findIndex(f => Math.abs(f - session.factor) < 0.01);
      const next = FACTORS[Math.min(FACTORS.length - 1, Math.max(0, (i < 0 ? 1 : i) + dir))];
      session.factor = next;
    }
    render();
  }

  // ---------- rendering ----------
  function build() {
    el = document.createElement('div');
    el.id = 'cookMode';
    el.className = 'cook-mode';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'מצב בישול');
    el.hidden = true;
    el.innerHTML = `
      <div class="cook-top">
        <button type="button" class="cook-icon-btn" data-act="close" aria-label="יציאה ממצב בישול">${icon('x')}</button>
        <div class="cook-top-title"></div>
        <span class="cook-top-spacer"></span>
      </div>
      <div class="cook-progress" aria-hidden="true"><span></span></div>
      <div class="cook-timers" hidden></div>
      <div class="cook-stage" tabindex="-1"></div>
      <div class="cook-nav">
        <button type="button" class="cook-nav-btn" data-act="prev" aria-label="לשלב הקודם">${icon('chevron-right')}</button>
        <span class="cook-nav-label" aria-live="polite"></span>
        <button type="button" class="cook-nav-btn primary" data-act="next" aria-label="לשלב הבא">${icon('chevron-left')}</button>
      </div>`;
    document.body.appendChild(el);

    el.addEventListener('click', e => {
      const t = e.target.closest('[data-act],[data-timer-toggle],[data-timer-reset],[data-goto-timer],[data-start-inline]');
      if (!t) return;
      ensureAudio();
      if (t.dataset.act === 'close') close();
      else if (t.dataset.act === 'prev') go(session.step - 1);
      else if (t.dataset.act === 'next') go(session.step + 1);
      else if (t.dataset.act === 'servings-down') changeServings(-1);
      else if (t.dataset.act === 'servings-up') changeServings(1);
      else if (t.dataset.act === 'restart') go(0);
      else if (t.dataset.act === 'photo') {
        const recipe = session.recipe;
        const onPhoto = session.onPhoto;
        close({ skipHistory: true });
        if (typeof onPhoto === 'function' && recipe) {
          try { onPhoto(recipe); } catch {}
        }
      }
      else if (t.dataset.timerToggle) toggleTimer(t.dataset.timerToggle);
      else if (t.dataset.timerReset) { const tm = timers.get(t.dataset.timerReset); if (tm) resetTimer(tm); }
      else if (t.dataset.startInline) {
        const [s, i] = t.dataset.startInline.split(':').map(Number);
        const tt = findTimers(session.steps[s - 1].text)[i];
        if (tt) { const tm = getTimer(s, i, tt); if (!tm.running) startTimer(tm); }
      } else if (t.dataset.gotoTimer) {
        const step = Number(t.dataset.gotoTimer.split(':')[1]);
        if (step) go(step);
      }
    });

    // Swipe: in a right-to-left book the next page comes from the left, so a finger moving right goes forward.
    let sx = 0, sy = 0, tracking = false;
    const stage = el.querySelector('.cook-stage');
    stage.addEventListener('touchstart', e => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; tracking = true; }, { passive: true });
    stage.addEventListener('touchend', e => {
      if (!tracking) return;
      tracking = false;
      const p = e.changedTouches[0];
      const dx = p.clientX - sx, dy = p.clientY - sy;
      if (Math.abs(dx) > 60 && Math.abs(dy) < 60) go(session.step + (dx > 0 ? 1 : -1));
    }, { passive: true });

    document.addEventListener('keydown', e => {
      if (!el || el.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(session.step + 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(session.step - 1); }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { if (el && !el.hidden) keepScreenOn(); tick(); }
    });
    window.addEventListener('popstate', () => {
      if (el && !el.hidden) { session.pushedHistory = false; close(); }
    });
  }

  function ingredientListHtml(list) {
    return list.map((ing, i) => `
      <li><label><input type="checkbox" data-ing="${i}"><span>${esc(scaleIngredient(ing, session.factor))}</span></label></li>`).join('');
  }

  function renderIntro() {
    const r = session.recipe;
    const total = session.steps.reduce((sum, s) => sum + (findTimers(s.text)[0]?.seconds || 0), 0);
    const meta = [
      `${session.steps.length} שלבים`,
      Number(r.prep_time_minutes) ? `כ-${Number(r.prep_time_minutes)} דק׳` : (total ? `טיימרים: ${Math.round(total / 60)} דק׳` : '')
    ].filter(Boolean).join(' · ');
    return `
      <div class="cook-intro">
        <p class="cook-kicker">לפני שמתחילים</p>
        <h2 class="cook-title">${esc(r.title)}</h2>
        <p class="cook-meta">${esc(meta)}</p>
        <div class="cook-servings" role="group" aria-label="כמות">
          <button type="button" class="cook-icon-btn" data-act="servings-down" aria-label="פחות">${icon('minus')}</button>
          <span>${esc(servingsLabel())}</span>
          <button type="button" class="cook-icon-btn" data-act="servings-up" aria-label="יותר">${icon('plus')}</button>
        </div>
        ${session.ingredients.length ? `
          <p class="cook-section-label">מכינים את המצרכים</p>
          <ul class="cook-ingredients">${ingredientListHtml(session.ingredients)}</ul>` : ''}
      </div>`;
  }

  function renderStep() {
    const index = session.step;
    const s = session.steps[index - 1];
    const stepTimers = findTimers(s.text);
    const uses = stepIngredients(s.text, session.ingredients);
    const chip = (t, i) => `<button type="button" class="cook-inline-timer" data-start-inline="${index}:${i}">${icon('timer')}${esc(t.label)}</button>`;
    const timerBoxes = stepTimers.map((t, i) => {
      const tm = getTimer(index, i, t);
      return `
        <div class="cook-timer ${i > 0 ? 'secondary' : ''}" data-timer-box="${esc(tm.key)}">
          <div class="cook-timer-clock" data-timer-display="${esc(tm.key)}">${formatClock(timeLeft(tm))}</div>
          <div class="cook-timer-label">${esc(t.label)}</div>
          <div class="cook-timer-actions">
            <button type="button" class="cook-timer-btn" data-timer-toggle="${esc(tm.key)}"></button>
            <button type="button" class="cook-icon-btn" data-timer-reset="${esc(tm.key)}" aria-label="איפוס הטיימר">${icon('rotate-ccw')}</button>
          </div>
        </div>`;
    }).join('');
    return `
      <div class="cook-step">
        ${s.title ? `<h2 class="cook-title">${esc(s.title)}</h2>` : ''}
        <p class="cook-text ${s.title ? '' : 'big'}">${textWithTimerChips(s.text, stepTimers, chip)}</p>
        ${uses.length ? `<div class="cook-uses"><span class="cook-section-label">בשלב הזה</span>${uses.map(u => `<span class="cook-use">${esc(scaleIngredient(u, session.factor))}</span>`).join('')}</div>` : ''}
        ${timerBoxes}
      </div>`;
  }

  function renderDone() {
    const photoBtn = typeof session.onPhoto === 'function'
      ? `<button type="button" class="cook-photo-btn" data-act="photo">${icon('camera')}<span>לצלם את המנה</span></button>`
      : '';
    return `
      <div class="cook-done">
        <div class="cook-done-icon">${icon('party-popper')}</div>
        <h2 class="cook-title">בתיאבון!</h2>
        <p class="cook-meta">${esc(session.recipe.title)} מוכן.</p>
        <div class="cook-done-actions">
          ${photoBtn}
          <button type="button" class="cook-timer-btn" data-act="close">${icon('check')}<span>סיום</span></button>
          <button type="button" class="cook-link" data-act="restart">חזרה להתחלה</button>
        </div>
      </div>`;
  }

  function render() {
    if (!el) return;
    const n = session.steps.length;
    const stage = el.querySelector('.cook-stage');
    el.querySelector('.cook-top-title').textContent = session.recipe.title;
    stage.innerHTML = session.step === 0 ? renderIntro() : session.step > n ? renderDone() : renderStep();
    stage.scrollTop = 0;
    const pct = n ? Math.min(100, (Math.min(session.step, n) / n) * 100) : 0;
    el.querySelector('.cook-progress span').style.width = pct + '%';
    const label = session.step === 0 ? 'מצרכים' : session.step > n ? 'סיום' : `שלב ${session.step} מתוך ${n}`;
    el.querySelector('.cook-nav-label').textContent = label;
    el.querySelector('[data-act="prev"]').disabled = session.step === 0;
    const nextBtn = el.querySelector('[data-act="next"]');
    nextBtn.hidden = session.step > n;
    nextBtn.setAttribute('aria-label', session.step === 0 ? 'מתחילים' : session.step === n ? 'סיום' : 'לשלב הבא');
    nextBtn.innerHTML = session.step === 0
      ? `<span>מתחילים</span>${icon('chevron-left')}`
      : session.step === n ? `<span>סיום</span>${icon('check')}` : icon('chevron-left');
    nextBtn.classList.toggle('wide', session.step === 0 || session.step === n);
    refreshTimers();
  }

  function go(step) {
    const n = session.steps.length;
    const next = Math.max(0, Math.min(n + 1, step));
    if (next === session.step) return;
    session.step = next;
    if (next >= 1 && !session.cookedReported && typeof session.onCooked === 'function') {
      session.cookedReported = true;
      try { session.onCooked(session.recipe); } catch {}
    }
    render();
    const stage = el.querySelector('.cook-stage');
    try { stage.focus({ preventScroll: true }); } catch {}
  }

  function toList(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
      try { const p = JSON.parse(value); if (Array.isArray(p)) return p; } catch {}
    }
    return [];
  }

  /**
   * @param {object} recipe
   * @param {{ step?: number, factor?: number, startTimer?: { step: number, index: number }, onCooked?: Function, onPhoto?: Function, keepStep?: boolean }} opts
   */
  function open(recipe, opts = {}) {
    if (!isBrowser || !recipe) return;
    if (!el) build();
    const sameRecipe = session.recipe && String(session.recipe.id) === String(recipe.id);
    session.recipe = recipe;
    session.steps = parseSteps(recipe.instructions);
    session.ingredients = toList(recipe.ingredients).filter(i => i && (typeof i === 'string' || i.name));
    session.baseServings = Number(recipe.servings) > 0 ? Number(recipe.servings) : null;
    session.servingUnit = recipe.serving_unit || '';
    session.factor = opts.factor || (sameRecipe ? session.factor : 1) || 1;
    session.onCooked = opts.onCooked || null;
    session.onPhoto = opts.onPhoto || null;
    if (!sameRecipe) session.cookedReported = false;
    const wanted = opts.keepStep ? session.step : (opts.step ?? 0);
    session.step = Math.max(0, Math.min(session.steps.length + (session.steps.length ? 1 : 0), wanted));
    if (session.step >= 1 && !session.cookedReported && session.onCooked) { session.cookedReported = true; try { session.onCooked(recipe); } catch {} }

    el.hidden = false;
    document.documentElement.classList.add('cook-open');
    if (!session.pushedHistory) {
      try { history.pushState({ cookMode: true }, ''); session.pushedHistory = true; } catch {}
    }
    ensureAudio();
    keepScreenOn();
    render();
    if (opts.startTimer) {
      const st = session.steps[opts.startTimer.step - 1];
      const t = st && findTimers(st.text)[opts.startTimer.index];
      if (t) { const tm = getTimer(opts.startTimer.step, opts.startTimer.index, t); if (!tm.running) startTimer(tm); }
    }
    setTimeout(() => { try { el.querySelector('.cook-stage').focus({ preventScroll: true }); } catch {} }, 30);
  }

  function close(opts = {}) {
    if (!el || el.hidden) return;
    el.hidden = true;
    document.documentElement.classList.remove('cook-open');
    letScreenSleep();
    if (session.pushedHistory) {
      session.pushedHistory = false;
      try {
        if (history.state && history.state.cookMode) {
          if (opts.skipHistory) history.replaceState(null, '');
          else history.back();
        }
      } catch {}
    }
    refreshTimers();
  }

  root.CookMode = {
    parseSteps, splitTitle, stepsToInstructions, stepsNeedTidying,
    findTimers, formatClock,
    parseAmount, formatAmount, scaleAmountText, scaleIngredient,
    stepIngredients, ingredientKeyWord, textWithTimerChips,
    open, close,
    isOpen: () => !!(el && !el.hidden)
  };
})(typeof window !== 'undefined' ? window : globalThis);
