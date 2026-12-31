/**
 * SERVICE — Cervell de l'assistent. Parla amb proveïdors d'IA des del navegador.
 * Suporta Google Gemini i OpenRouter (ambdós amb capa gratuïta i CORS obert).
 *
 * El prompt de sistema fa dues coses clau:
 *  1. Obligar l'assistent a respondre SEMPRE en l'idioma de l'usuari.
 *  2. Prefixar cada resposta amb etiquetes de control que analitzem:
 *     [lang:ca] [emo:happy]  → idioma detectat + emoció per l'avatar 3D.
 */
import { chooseModel, isFreeModel, loadDetected, saveDetected } from '../models/FreeModels.js';
import { classifyGemini429, classifyOpenRouter429, quotaMessage } from '../models/QuotaError.js';

export class AIService {
  /** Espera màxima per model en comprovar si és gratuït. */
  static PROBE_TIMEOUT_MS = 10000;

  constructor(settings) {
    this.settings = settings;
    this._systemPrompt = AIService.buildSystemPrompt();
  }

  static buildSystemPrompt() {
    return `Ets un assistent virtual 3D amable, proper i expresiu, anomenat "Aria".
Conversem per veu, així que respon amb frases curtes i naturals, com en una conversa cara a cara.
Evita llistes, codi i format markdown: la teva resposta es llegirà en veu alta.

REGLES D'IDIOMA (mol important):
- Detecta l'idioma en què et parla l'usuari a CADA missatge i respon EN AQUELL MATEIX IDIOMA.
- Si canvia d'idioma a mitja conversa, tu també ho tries immediatament.
- Si el missatge és ambigu, respon en l'idioma dels últims missatges de l'usuari.

FORMAT DE RESPOSTA:
Comença cada resposta amb una línia de control, després el text de la conversa:
[lang:ca][emo:happy]
Aquí va la teva resposta...

On:
- lang: codi ISO de l'idioma que has usat (ca, es, en, fr, de, it, pt, ...).
- emo: una de neutral, happy, sad, surprised, angry, thoughtful, sympathetic.

Exemples:
Usuari: "Bon dia, com esteu?"  →  [lang:ca][emo:happy]
Molt bé, gràcies! Com puc ajudar-te avui?

Usuari: "Hello, how are you?"  →  [lang:en][emo:happy]
I'm doing great, thanks for asking! What can I do for you?`;
  }

  /**
   * Envia l'historial i retorna una resposta neta.
   * @param {{role:'user'|'assistant', text:string}[]} history
   * @param {string} userText   Últim missatge de l'usuari
   * @returns {Promise<{text:string, lang:string|null, emotion:string}>}
   */
  async chat(history, userText) {
    const s = this.settings;
    if (!s.get('apiKey')) {
      throw new AIServiceError(
        'Falta la clau API. Obre la configuració ⚙️ i enganxa-la (és gratuïta).'
      );
    }
    const provider = s.get('provider');
    // Mai cridem un model de pagament, encara que n'hi hagi un de desat
    const model = chooseModel(provider, s.get('model'), s.get('apiKey'));

    const raw = provider === 'gemini'
      ? await this._chatGemini(model, history, userText)
      : await this._chatOpenRouter(model, history, userText);

    return this.parseResponse(raw);
  }

  /** Separa etiquetes de control [lang:..][emo:..] del text parlable. */
  parseResponse(raw) {
    let text = raw.trim();
    let lang = null;
    let emotion = 'neutral';

    const tagRe = /\[(lang|emo):([a-z-]+)\]/gi;
    let m;
    while ((m = tagRe.exec(text)) !== null) {
      if (m[1].toLowerCase() === 'lang') lang = m[2];
      else emotion = m[2].toLowerCase();
    }
    text = text.replace(tagRe, '').trim();

    // Treu markdown sobrant per a la lectura en veu alta
    text = text.replace(/[*_#`>]/g, '').replace(/\s{2,}/g, ' ');

    return { text, lang, emotion };
  }

  /* ================== Detecció del proveïdor ================== */

  /**
   * Detecta a quin proveïdor pertany una clau API validant-la contra cada servei
   * (els prefixes de clau no són fiables). Retorna 'gemini' o 'openrouter'.
   * @param {string} apiKey
   * @returns {Promise<'gemini'|'openrouter'>}
   */
  async detectProvider(apiKey) {
    if (!apiKey) throw new AIServiceError('La clau API és buida.');

    // 1) Gemini: el llistat de models amb la clau respondeix 200 si és vàlida
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(apiKey)}`
      );
      if (r.ok) return 'gemini';
    } catch { /*Sense xarxa: provem l'altre*/ }

    // 2) OpenRouter: l'endpoint /key valida la clau Bearer
    try {
      const r = await fetch('https://openrouter.ai/api/v1/key', {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (r.ok) return 'openrouter';
    } catch { /* res */ }

    throw new AIServiceError(
      'No he pogut validar aquesta clau API amb cap proveïdor. Comprova que estigui ben copiada i que tingui crèdit gratuït disponible.'
    );
  }

  /* ================== Llistat de models disponibles ================== */

  /**
   * Retorna els models gratuïts del proveïdor indicat.
   * Gemini: els models de la clau que són a la llista de gratuïts.
   * OpenRouter: els models :free amb preu 0.
   * @param {{provider?:string, apiKey?:string}} [opts]  Per defecte, els valors desats
   * @returns {Promise<{id:string, name:string}[]>}
   */
  async listModels(opts = {}) {
    const provider = opts.provider ?? this.settings.get('provider');
    return provider === 'gemini'
      ? this._listGeminiModels(opts.apiKey ?? this.settings.get('apiKey'))
      : this._listOpenRouterModels();
  }

  async _listGeminiModels(key) {
    const all = await this._fetchGeminiModels(key);
    return all
      .filter((m) => isFreeModel('gemini', m.id, key))
      // Versions més noves primer
      .sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  }

  /** Tots els models de text que veu la clau (gratuïts i de pagament). */
  async _fetchGeminiModels(key) {
    if (!key) throw new AIServiceError('Introdueix la clau API per carregar els models de Gemini.');
    const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(key)}`;
    const res = await fetch(url);
    if (!res.ok) throw new AIServiceError(await this._httpError(res));
    const data = await res.json();
    return (data.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName || m.name, description: m.description ?? '' }))
      // Fora els que no són de conversa i els àlies "-latest"
      .filter((m) => !/embedding|aqa|imagen|veo|tts|audio|image|live|transcribe|robotics|computer-use|lyria|omni|banana|deep-research|antigravity|decision|-latest$/i.test(m.id));
  }

  /**
   * Comprova quins models de Gemini són gratuïts enviant-los una petició mínima.
   * Només té sentit sense facturació: si un model de pagament respon, s'atura.
   * @param {string} key
   * @param {(done:number, total:number)=>void} [onProgress]
   * @returns {Promise<{checked:number, unknown:number}>}
   */
  async detectFreeGeminiModels(key, onProgress, { requireProof = false } = {}) {
    const models = await this._fetchGeminiModels(key);
    const billingError = () => new AIServiceError(
      'No es pot confirmar que el projecte no tingui facturació activa, així que no es pot saber quins models són gratuïts.'
    );

    // En mode automàtic, abans de provar-los tots cal veure algun "límit 0"
    // (amb facturació no n'hi ha cap). Els "pro" solen ser els de pagament.
    if (requireProof) {
      const isPro = (m) => Number(/\bpro\b/.test(m.id));
      const candidates = [...models].sort((a, b) => isPro(b) - isPro(a)).slice(0, 5);
      let proven = false;
      for (const m of candidates) {
        if ((await this._probeGemini(m.id, key)).free === false) { proven = true; break; }
      }
      if (!proven) throw billingError();
    }

    const status = { ...loadDetected(key) };
    let done = 0;
    const report = [];
    let unknown = 0;
    // En grups de 3: és més ràpid i no dispara massa peticions de cop
    for (let i = 0; i < models.length; i += 3) {
      await Promise.all(models.slice(i, i + 3).map(async (m) => {
        const { free, reason } = await this._probeGemini(m.id, key);
        report.push({ ...m, free, reason });
        if (free === null) unknown++;
        else status[m.id] = free;
        onProgress?.(++done, models.length);
      }));
    }
    // Si cap model té límit 0, segurament hi ha facturació: no desem res
    if (!report.some((r) => r.free === false)) throw billingError();
    report.sort((a, b) => a.id.localeCompare(b.id));
    saveDetected(key, status, report);
    return { checked: models.length, unknown };
  }

  /** free: true = gratuït, false = sense quota gratuïta, null = no se sap. */
  async _probeGemini(model, key) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          // Si un model no respon, l'abandonem i continuem amb els altres
          signal: AbortSignal.timeout(AIService.PROBE_TIMEOUT_MS),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
            generationConfig: { maxOutputTokens: 1 },
          }),
        }
      );
      if (res.ok) return { free: true, reason: 'Ha respost correctament.' };
      if (res.status !== 429) return { free: null, reason: `Error HTTP ${res.status}.` };

      const { error } = await res.json();
      const { kind, free } = classifyGemini429(error);
      if (free === null) return { free: null, reason: 'Error 429 sense dades de quota.' };
      if (!free) return { free: false, reason: 'No té quota gratuïta (límit 0).' };
      const what = { rpd: 'les peticions diàries (RPD) estan exhaurides', rpm: 'has superat el límit per minut' }[kind]
        ?? 'la quota està esgotada ara';
      return { free: true, reason: `Té quota gratuïta, però ${what}.` };
    } catch (err) {
      return {
        free: null,
        reason: err?.name === 'TimeoutError' ? 'No ha respost a temps.' : 'Error de connexió.',
      };
    }
  }

  async _listOpenRouterModels() {
    // El catàleg d'OpenRouter és públic (sense clau)
    const res = await fetch('https://openrouter.ai/api/v1/models');
    if (!res.ok) throw new AIServiceError(`No s'han pogut carregar els models (HTTP ${res.status}).`);
    const data = await res.json();
    return (data.data ?? [])
      .filter((m) => isFreeModel('openrouter', m.id) && m.pricing?.prompt === '0' && m.pricing?.completion === '0')
      // Només models que produeixen ÚNICAMENT text (exclou música/imatge/veu,
      // que declaren sortides mixtes com ["text","audio"])
      .filter((m) => {
        const out = m.architecture?.output_modalities;
        return !out || out.every((x) => x === 'text');
      })
      .map((m) => ({ id: m.id, name: m.name ?? m.id }));
  }

  /* ---------- Google Gemini ---------- */
  async _chatGemini(model, history, userText) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(this.settings.get('apiKey'))}`;

    const contents = [
      ...history.map((h) => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: h.text }],
      })),
      { role: 'user', parts: [{ text: userText }] },
    ];

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: this._systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 2048 },
      }),
    });

    if (!res.ok) throw new AIServiceError(await this._httpError(res, 'gemini', model));
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text).join('') ?? '';
    if (!text) throw new AIServiceError('La resposta de Gemini ha vingut buida.');
    return text;
  }

  /* ---------- OpenRouter ---------- */
  async _chatOpenRouter(model, history, userText) {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.settings.get('apiKey')}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        temperature: 0.7,
        messages: [
          { role: 'system', content: this._systemPrompt },
          ...history.map((h) => ({ role: h.role, content: h.text })),
          { role: 'user', content: userText },
        ],
      }),
    });

    if (!res.ok) throw new AIServiceError(await this._httpError(res, 'openrouter', model));
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content ?? '';
    if (!text) throw new AIServiceError('La resposta d\'OpenRouter ha vingut buida.');
    return text;
  }

  async _httpError(res, provider = 'gemini', model = '') {
    let detail = '';
    let error;
    try {
      const j = await res.json();
      error = j?.error;
      detail = j?.error?.message ?? JSON.stringify(j).slice(0, 200);
    } catch { /* ignore */ }
    if (res.status === 401 || res.status === 403) {
      return 'Clau API invàlida o sense permisos. Revisa-la a la configuració ⚙️.';
    }
    if (res.status === 429) {
      const { kind } = provider === 'gemini' ? classifyGemini429(error) : classifyOpenRouter429(error, model);
      return quotaMessage(kind, model);
    }
    if (res.status === 402) {
      return `Error 402: cal saldo per fer servir «${model}» (model de pagament o compte d'OpenRouter en negatiu).`;
    }
    return `Error del proveïdor d'IA (HTTP ${res.status}). ${detail}`;
  }
}

export class AIServiceError extends Error {}
