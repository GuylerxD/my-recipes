/**
 * Claude API client for the browser (classic <script>). Exposes globalThis.ClaudeClient.
 *
 * Calls go straight from the browser to the Claude API with the key the user saved on this
 * device (localStorage), through the official SDK (loaded on first use from esm.sh, pinned).
 *
 * - Two tiers: "fast" (Claude Haiku 5.5, the default) and "smart" (chosen in settings).
 * - JSON answers through structured outputs (output_config.format) — the app's schemas are
 *   written in Gemini's style (type: 'OBJECT'), so they are converted to JSON Schema here.
 * - Spending: every answer's usage is priced and added to a monthly total on this device.
 *   Going over the monthly limit doesn't stop anything: the page shows a small icon (and one
 *   toast when it is first crossed). The hard limit is the spend limit set in the Claude Console.
 */
(function (root) {
  const SDK_URL = 'https://esm.sh/@anthropic-ai/sdk@1.14.0';
  const FAST_MODEL = 'claude-haiku-5-5';
  const SMART_MODELS = {
    'claude-opus-5-5': 'Claude Opus 5.5 (הכי חכם)',
    'claude-sonnet-5-5': 'Claude Sonnet 5.5 (חכם וזול יותר)'
  };
  const DEFAULT_SMART_MODEL = 'claude-opus-5-5';
  const DEFAULT_MONTHLY_LIMIT_USD = 2;

  // USD per million tokens. Cache writes cost 1.25x input; cache reads are priced per model.
  const PRICES = {
    'claude-haiku-5-5': { input: 0.10, output: 0.50, cacheRead: 0.01 },
    'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.10 },
    'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.20 },
    'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.20 },
    'claude-opus-5': { input: 5, output: 25, cacheRead: 0.50 },
    'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.50 }
  };

  const KEYS = {
    apiKey: 'claude_api_key',
    smartModel: 'claude_smart_model',
    monthlyLimit: 'claude_monthly_limit_usd',
    spend: 'claude_spend'
  };

  class ClaudeError extends Error {
    constructor(message, status, reason, detail = '') {
      super(message);
      this.status = status;
      this.reason = reason;
      this.detail = detail;
    }
  }

  // ---------- Settings & spending (this device only) ----------
  const store = {
    get(k) { try { return root.localStorage ? root.localStorage.getItem(k) : null; } catch { return null; } },
    set(k, v) { try { if (root.localStorage) root.localStorage.setItem(k, v); } catch {} },
    remove(k) { try { if (root.localStorage) root.localStorage.removeItem(k); } catch {} }
  };

  const getKey = () => store.get(KEYS.apiKey) || '';
  const setKey = key => (key ? store.set(KEYS.apiKey, key) : store.remove(KEYS.apiKey));
  const getSmartModel = () => (SMART_MODELS[store.get(KEYS.smartModel)] ? store.get(KEYS.smartModel) : DEFAULT_SMART_MODEL);
  const setSmartModel = m => { if (SMART_MODELS[m]) store.set(KEYS.smartModel, m); };
  function getMonthlyLimit() {
    const v = parseFloat(store.get(KEYS.monthlyLimit));
    return Number.isFinite(v) && v >= 0 ? v : DEFAULT_MONTHLY_LIMIT_USD;
  }
  const setMonthlyLimit = usd => { const v = parseFloat(usd); if (Number.isFinite(v) && v >= 0) store.set(KEYS.monthlyLimit, String(v)); };

  const monthId = () => new Date().toISOString().slice(0, 7);
  function getMonthSpend() {
    try {
      const s = JSON.parse(store.get(KEYS.spend) || 'null');
      if (s && s.month === monthId()) return { usd: Number(s.usd) || 0, calls: Number(s.calls) || 0 };
    } catch {}
    return { usd: 0, calls: 0 };
  }
  function addSpend(usd) {
    const wasOver = isOverMonthlyLimit();
    const s = getMonthSpend();
    store.set(KEYS.spend, JSON.stringify({ month: monthId(), usd: s.usd + usd, calls: s.calls + 1 }));
    notifySpend(!wasOver && isOverMonthlyLimit());
  }

  /** Over the monthly limit: only a reminder now, calls keep working (the hard limit is in the Console). */
  const isOverMonthlyLimit = () => getMonthSpend().usd >= getMonthlyLimit();

  /** Lets the page refresh its small "over the limit" icon; `crossed` is true on the call that went over. */
  function notifySpend(crossed) {
    try {
      if (root.dispatchEvent && typeof CustomEvent === 'function') {
        root.dispatchEvent(new CustomEvent('claude-spend', { detail: { crossed, over: isOverMonthlyLimit() } }));
      }
    } catch {}
  }

  /** Price of one answer from its usage (fallback turns are priced at the model that answered). */
  function priceOf(model, usage) {
    const p = PRICES[model] || PRICES['claude-opus-5-5'];
    const u = usage || {};
    const write = (u.cache_creation_input_tokens || 0) * p.input * 1.25;
    const read = (u.cache_read_input_tokens || 0) * p.cacheRead;
    return ((u.input_tokens || 0) * p.input + write + read + (u.output_tokens || 0) * p.output) / 1e6;
  }

  // ---------- SDK ----------
  let sdkPromise = null;
  let SdkClass = null;
  /** Tests (Node) inject the npm SDK; the browser loads the pinned ESM build on first use. */
  function setSdk(Anthropic) { SdkClass = Anthropic; sdkPromise = Promise.resolve(Anthropic); }
  function loadSdk() {
    if (!sdkPromise) {
      sdkPromise = import(SDK_URL)
        .then(m => (SdkClass = m.default || m.Anthropic))
        .catch(err => {
          sdkPromise = null; // allow a retry on the next call
          throw new ClaudeError('לא הצלחתי לטעון את Claude (אין חיבור לאינטרנט?).', 0, 'SDK_LOAD', String(err && err.message || err));
        });
    }
    return sdkPromise;
  }

  // ---------- Schemas: Gemini style → JSON Schema for structured outputs ----------
  function toJsonSchema(s) {
    if (!s || typeof s !== 'object') return s;
    const type = String(s.type || '').toLowerCase();
    const out = {};
    if (type) out.type = type;
    if (s.enum) out.enum = s.enum.slice();
    if (s.description) out.description = s.description;
    if (type === 'object') {
      out.properties = {};
      for (const [k, v] of Object.entries(s.properties || {})) out.properties[k] = toJsonSchema(v);
      out.required = (s.required || []).filter(k => k in out.properties);
      out.additionalProperties = false;
    } else if (type === 'array') {
      out.items = toJsonSchema(s.items || { type: 'STRING' });
    }
    return out;
  }

  /** Gemini-style contents ({role: 'user'|'model', parts: [{text}]}) → Messages API messages. */
  function toMessages(contents) {
    const messages = (contents || []).map(c => ({
      role: c.role === 'model' || c.role === 'assistant' ? 'assistant' : 'user',
      content: typeof c.content === 'string' ? c.content : (c.parts || []).map(p => p.text || '').join('\n') || '...'
    }));
    while (messages.length && messages[0].role !== 'user') messages.shift();
    return messages;
  }

  /** Turns SDK errors into short Hebrew messages, keeping the API's own text for troubleshooting. */
  function friendlyError(err, Anthropic) {
    if (err instanceof ClaudeError) return err;
    const status = Number(err && err.status) || 0;
    const detail = String(err && err.message || err || '').slice(0, 200);
    const A = Anthropic || {};
    if (A.AuthenticationError && err instanceof A.AuthenticationError) return new ClaudeError('מפתח Claude לא תקין. בדקי שהעתקת אותו במלואו.', status, 'AUTH', detail);
    if (A.PermissionDeniedError && err instanceof A.PermissionDeniedError) return new ClaudeError('למפתח Claude אין הרשאה למודל הזה.', status, 'PERMISSION', detail);
    if (A.RateLimitError && err instanceof A.RateLimitError) return new ClaudeError('Claude עמוס או שהגעת למגבלת הקצב. נסי שוב בעוד דקה.', status, 'RATE_LIMIT', detail);
    if (A.APIUserAbortError && err instanceof A.APIUserAbortError) return new ClaudeError('Claude לא ענה בזמן.', 504, 'TIMEOUT', detail);
    if (A.APIConnectionError && err instanceof A.APIConnectionError) return new ClaudeError('אין חיבור ל-Claude כרגע.', 0, 'NETWORK', detail);
    if (status === 400 && /credit|balance|billing/i.test(detail)) return new ClaudeError('נגמר הקרדיט בחשבון Claude. אפשר להוסיף קרדיט ב-Claude Console.', status, 'NO_CREDIT', detail);
    if (A.BadRequestError && err instanceof A.BadRequestError) return new ClaudeError(`Claude דחה את הבקשה [${detail}]`, status, 'BAD_REQUEST', detail);
    if (status >= 500) return new ClaudeError('השרת של Claude לא הצליח לענות. נסי שוב עוד מעט.', status, 'SERVER', detail);
    return new ClaudeError(`שגיאת Claude${status ? ` (${status})` : ''}: ${detail}`, status, 'UNKNOWN', detail);
  }

  /**
   * One JSON answer from Claude.
   * @param {{ tier?: 'fast'|'smart', model?: string, system: string, contents: any[], schema: object,
   *   maxTokens?: number, cache?: boolean, idleTimeoutMs?: number, deadlineMs?: number, apiKey?: string }} opts
   * @returns {Promise<{ data: any, model: string, costUsd: number }>}
   */
  async function generateJson({ tier = 'fast', model: modelOverride = '', system, contents, schema, maxTokens = 8000, cache = false,
    idleTimeoutMs = 30000, deadlineMs = 120000, apiKey = getKey() }) {
    if (!apiKey) throw new ClaudeError('אין מפתח Claude.', 0, 'NO_KEY');

    const Anthropic = await loadSdk();
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
    // A feature may name its own model (e.g. the recipe builder uses Sonnet whatever the setting).
    const model = (modelOverride && PRICES[modelOverride] ? modelOverride : '') || (tier === 'smart' ? getSmartModel() : FAST_MODEL);
    const params = {
      model,
      max_tokens: maxTokens,
      system,
      messages: toMessages(contents),
      output_config: {
        effort: tier === 'smart' ? 'medium' : 'low',
        format: { type: 'json_schema', schema: toJsonSchema(schema) }
      },
      ...(cache ? { cache_control: { type: 'ephemeral' } } : {})
    };

    // The smart models can decline a request on safety grounds; let the API retry it on a
    // suitable model inside the same call (server-side fallbacks).
    const smart = tier === 'smart';
    const stream = smart
      ? client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : client.messages.stream(params);

    // Fail only when Claude goes quiet, not when it is writing a long answer slowly.
    let timedOut = false;
    let idleTimer = null;
    const abort = () => { timedOut = true; try { stream.abort(); } catch {} };
    const resetIdle = () => { clearTimeout(idleTimer); idleTimer = setTimeout(abort, idleTimeoutMs); };
    const deadlineTimer = setTimeout(abort, deadlineMs);
    resetIdle();
    stream.on('streamEvent', resetIdle);

    let message;
    try {
      message = await stream.finalMessage();
    } catch (err) {
      if (timedOut) throw new ClaudeError(`Claude לא ענה בזמן (${Math.round(idleTimeoutMs / 1000)} שניות בלי תגובה).`, 504, 'TIMEOUT');
      throw friendlyError(err, Anthropic);
    } finally {
      clearTimeout(idleTimer);
      clearTimeout(deadlineTimer);
    }

    const costUsd = priceOf(message.model || model, message.usage);
    addSpend(costUsd);

    if (message.stop_reason === 'refusal') {
      throw new ClaudeError('Claude סירב לענות על הבקשה הזאת. נסי לנסח אחרת.', 200, 'REFUSAL');
    }
    if (message.stop_reason === 'max_tokens') {
      throw new ClaudeError('התשובה של Claude נחתכה באמצע (ארוכה מדי). נסי בקשה מצומצמת יותר.', 200, 'MAX_TOKENS');
    }
    const text = (message.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new ClaudeError('Claude החזיר תשובה בפורמט לא צפוי.', 200, 'BAD_JSON', text.slice(0, 200));
    }
    return { data, model: message.model || model, costUsd };
  }

  /** Checks a key with a tiny Haiku call. Resolves to { ok } or { ok: false, error, status }. */
  async function validateKey(apiKey) {
    try {
      await generateJson({
        apiKey,
        system: 'Answer with the requested JSON only.',
        contents: [{ role: 'user', parts: [{ text: 'Reply with ok=true.' }] }],
        schema: { type: 'OBJECT', properties: { ok: { type: 'BOOLEAN' } }, required: ['ok'] },
        maxTokens: 1000,
        idleTimeoutMs: 20000,
        deadlineMs: 30000
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message, status: err.status, reason: err.reason };
    }
  }

  root.ClaudeClient = {
    FAST_MODEL, SMART_MODELS, PRICES,
    getKey, setKey, getSmartModel, setSmartModel, getMonthlyLimit, setMonthlyLimit, getMonthSpend, isOverMonthlyLimit,
    generateJson, validateKey, setSdk, toJsonSchema, toMessages, priceOf, ClaudeError
  };
})(typeof window !== 'undefined' ? window : globalThis);
