/**
 * AI router: Claude first (claude-client.js), Gemini as backup (gemini-client.js).
 * Classic <script>, loaded after both clients. Exposes globals used across index.html:
 * aiJson, hasAiKey, hasClaudeKey, isAiKeyProblem.
 */
(function (root) {
  const geminiKey = () => {
    try { return root.localStorage.getItem('gemini_api_key') || ''; } catch { return ''; }
  };

  function hasClaudeKey() {
    return !!(root.ClaudeClient && root.ClaudeClient.getKey());
  }

  function hasAiKey() {
    return hasClaudeKey() || !!geminiKey();
  }

  /** True when the error means a key is missing or rejected (show the AI settings button). */
  function isAiKeyProblem(err) {
    if (!err) return false;
    if (err.needsKey) return true;
    if (['AUTH', 'PERMISSION', 'NO_KEY', 'NO_CREDIT', 'BUDGET'].includes(err.reason)) return true;
    return !err.reason && (err.status === 400 || err.status === 403);
  }

  /**
   * One JSON answer from the AI. Claude when its key is saved; if Claude fails, Gemini when its key is saved ("fast" tier only — a smart
   * recompute that falls back to a weaker model would defeat its purpose).
   * @param {{ tier?: 'fast'|'smart', claudeModel?: string, system: string,
   *   contents: Array<{role: 'user'|'model', parts: Array<{text: string}>}>,
   *   schema: object, maxTokens?: number, cache?: boolean,
   *   gemini?: { temperature?: number, rounds?: number, timeoutMs?: number, deadlineMs?: number, onRetry?: Function } }} opts
   *   `schema` is written in Gemini's style (type: 'OBJECT', 'STRING', ...); it is converted for Claude.
   * @returns {Promise<{ data: any, provider: 'claude'|'gemini', model: string }>}
   */
  async function aiJson({ tier = 'fast', claudeModel = '', system, contents, schema, maxTokens = 8000, cache = false, gemini = {} }) {
    let claudeError = null;
    if (hasClaudeKey()) {
      try {
        const r = await root.ClaudeClient.generateJson({ tier, model: claudeModel, system, contents, schema, maxTokens, cache });
        return { data: r.data, provider: 'claude', model: r.model };
      } catch (err) {
        claudeError = err;
        if (typeof console !== 'undefined') console.warn('[AI] Claude failed:', err.reason, err.detail || err.message);
      }
    }
    const key = geminiKey();
    if (!key || tier === 'smart' || !root.GeminiClient) {
      if (claudeError) throw claudeError;
      throw Object.assign(new Error('צריך לחבר מפתח AI (Claude או Gemini).'), { needsKey: true });
    }
    try {
      const text = await root.GeminiClient.generate(key, {
        systemInstruction: system,
        contents,
        responseSchema: schema,
        temperature: gemini.temperature ?? 0.4,
        rounds: gemini.rounds ?? 2,
        timeoutMs: gemini.timeoutMs ?? 40000,
        deadlineMs: gemini.deadlineMs ?? 70000,
        onRetry: gemini.onRetry
      });
      return { data: root.GeminiClient.parseJson(text), provider: 'gemini', model: 'gemini' };
    } catch (geminiError) {
      if (!claudeError) throw geminiError;
      // Both failed: Claude's error is the one to act on (it's the main provider).
      claudeError.message = `${claudeError.message} (גם הגיבוי, Gemini, לא הצליח: ${geminiError.message})`;
      throw claudeError;
    }
  }

  Object.assign(root, { aiJson, hasAiKey, hasClaudeKey, isAiKeyProblem });
})(typeof window !== 'undefined' ? window : globalThis);
