/**
 * VISTA — Diàlegs de configuració i benvinguda.
 * Llegeix/escriu sobre el SettingsModel; els controladors decideixen què fer amb els canvis.
 *
 * Detecció de proveïdor: quan s'introdueix una clau API es valida contra els
 * serveis per saber si és de Google Gemini o d'OpenRouter, i s'ajusten el
 * desplegable de proveïdor, el text d'ajuda i el catàleg de models.
 */
import { DEFAULT_MODEL, isFreeModel, chooseModel, loadReport } from '../models/FreeModels.js';

export class SettingsView {
  /** Temps de validesa de la caché de models (5 min). */
  static MODEL_CACHE_MS = 5 * 60 * 1000;

  static KEY_HINTS = {
    gemini: 'Clau gratuïta de Google: https://aistudio.google.com/apikey',
    openrouter: 'Clau gratuïta d\'OpenRouter: https://openrouter.ai/keys',
  };

  constructor(settings, voiceService) {
    this.settings = settings;
    this.voice = voiceService;
    this._modelCache = { provider: null, models: null, ts: 0 };
    this._providerDetector = null; // injectat des de main.js (AIService.detectProvider)

    this.$dialog = document.getElementById('settings-dialog');
    this.$welcome = document.getElementById('welcome-dialog');
    this.$provider = document.getElementById('set-provider');
    this.$apiKey = document.getElementById('set-api-key');
    this.$model = document.getElementById('set-model');
    this.$btnRefreshModels = document.getElementById('btn-refresh-models');
    this.$modelHint = document.getElementById('model-hint');
    this.$report = document.getElementById('model-report');
    this.$reportTitle = document.getElementById('model-report-title');
    this.$reportList = document.getElementById('model-report-list');
    this.$avatarUrl = document.getElementById('set-avatar-url');
    this.$voice = document.getElementById('set-voice');
    this.$rate = document.getElementById('set-rate');
    this.$pitch = document.getElementById('set-pitch');
    this.$keyHint = document.getElementById('api-key-hint');
    this.$welcomeKey = document.getElementById('welcome-api-key');
    this.$welcomeHint = document.getElementById('welcome-hint');
    this.$btnStart = document.getElementById('btn-start');
    this.$welcomeModelBox = document.getElementById('welcome-model-box');
    this.$welcomeModel = document.getElementById('welcome-model');
    this.$welcomeModelHint = document.getElementById('welcome-model-hint');
    this.$topModel = document.getElementById('model-selector');
    this._welcomeRun = 0;
    this._welcomeReady = null; // {key, provider} quan la detecció ha acabat
    this._topRun = 0;

    this._bind();
    this.refreshFromModel();
  }

  _bind() {
    document.getElementById('btn-settings').addEventListener('click', () => this.open());
    document.getElementById('btn-close-settings').addEventListener('click', () => this.$dialog.close());
    document.getElementById('btn-save-settings').addEventListener('click', () => this._save());
    document.getElementById('btn-reset-settings').addEventListener('click', () => {
      this.settings.reset();
      this.refreshFromModel();
    });

    // En sortir del camp de la clau, detectem el proveïdor automàticament
    this.$apiKey.addEventListener('change', () => this._detectFromKeyField());

    this.$provider.addEventListener('change', () => {
      this._updateKeyHint(this.$provider.value);
      this._loadModels(); // el catàleg de models depèn del proveïdor
    });

    this.$btnRefreshModels.addEventListener('click', () => this._refreshModels());

    // Diàleg de benvinguda: detectem el proveïdor validant la clau
    this.$btnStart.addEventListener('click', () => this._startFromWelcome());
    this.$welcomeKey.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this._startFromWelcome(); }
    });
    this.$welcomeKey.addEventListener('input', () => this._onWelcomeKeyInput());

    // Desplegable de models de la barra superior
    this.$topModel.addEventListener('change', () => this.settings.set('model', this.$topModel.value));
    this.settings.on('changed', ({ key }) => {
      if (!['apiKey', 'provider', 'model', '*'].includes(key)) return;
      const value = this.settings.get('model');
      if (key === 'model' && [...this.$topModel.options].some((o) => o.value === value)) {
        this.$topModel.value = value;
        return;
      }
      queueMicrotask(() => this.syncTopModels()); // espera que acabi update()
    });
  }

  /** Injectat des de main.js: (apiKey) => Promise<'gemini'|'openrouter'> */
  setProviderDetector(fn) { this._providerDetector = fn; }

  /* ================== Detecció de proveïdor ================== */

  async _detectFromKeyField() {
    const key = this.$apiKey.value.trim();
    if (!key) { this._updateKeyHint(this.$provider.value); return; }
    if (!this._providerDetector) return;

    this.$keyHint.textContent = '🔎 Detectant proveïdor de la clau…';
    try {
      const provider = await this._providerDetector(key);
      this.$provider.value = provider;
      this._updateKeyHint(provider);
      this._loadModels(); // models del proveïdor detectat
      this.$modelHint.textContent = `✅ Clau de ${provider === 'gemini' ? 'Google Gemini' : 'OpenRouter'} detectada`;
    } catch (err) {
      this.$keyHint.textContent = `⚠️ ${err.message}`;
    }
  }

  _setStartButton(disabled, text = 'Començar a conversar 🚀') {
    this.$btnStart.disabled = disabled;
    this.$btnStart.textContent = text;
  }

  /** La clau ha canviat: bloquegem el botó fins que acabi la nova detecció. */
  _onWelcomeKeyInput() {
    clearTimeout(this._welcomeTimer);
    const key = this.$welcomeKey.value.trim();
    const run = ++this._welcomeRun;
    this._welcomeReady = null;
    this.$welcomeModelBox.hidden = true;
    this.$welcomeHint.textContent = '';
    this._setStartButton(Boolean(key));
    if (key) this._welcomeTimer = setTimeout(() => this._detectWelcome(key, run), 700);
  }

  /** Detecta proveïdor i models gratuïts abans de deixar començar. */
  async _detectWelcome(key, run) {
    const stale = () => run !== this._welcomeRun;
    if (stale()) return;
    this._setStartButton(true, '🔎 Detectant models…');
    this.$welcomeHint.textContent = '🔎 Detectant si la clau és de Google o d\'OpenRouter…';
    try {
      const provider = await this._providerDetector(key);
      if (stale()) return;
      const name = provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';
      this.$welcomeHint.textContent = `✅ Clau de ${name} detectada`;
      this.$welcomeModelBox.hidden = false;
      this.$welcomeModel.disabled = true;
      this.$welcomeModel.replaceChildren(new Option('Comprovant models…', ''));
      this.$welcomeModelHint.textContent = '🔎 Comprovant models…';

      let warning = '';
      // Mateixa lògica que a Configuració: només es prova si no hi ha un informe recent
      if (provider === 'gemini' && !loadReport(key).length) {
        this._autoTried = key;
        try {
          await this._freeDetector(key, (done, total) => {
            if (!stale()) this.$welcomeModelHint.textContent = `🔎 Comprovant models… ${done}/${total}`;
          }, { requireProof: true });
        } catch (err) {
          warning = `⚠️ ${err.message}`;
        }
        if (stale()) return;
      }
      const models = await this._modelLister({ provider, apiKey: key });
      if (stale()) return;

      this._addOptions(this.$welcomeModel, models);
      if (models.some((m) => m.id === DEFAULT_MODEL[provider])) this.$welcomeModel.value = DEFAULT_MODEL[provider];
      if (!models.length) this.$welcomeModel.add(new Option('Cap model gratuït confirmat', ''));
      this.$welcomeModel.disabled = !models.length;
      this.$welcomeModelHint.textContent = warning || `${models.length} models gratuïts de ${name}`;
      this._welcomeReady = { key, provider };
      this._setStartButton(false);
    } catch (err) {
      if (stale()) return;
      this.$welcomeModelBox.hidden = true;
      this.$welcomeHint.textContent = `⚠️ ${err.message}`;
      this._setStartButton(false, '🔄 Tornar a provar');
    }
  }

  _startFromWelcome() {
    if (this.$btnStart.disabled) return;
    const key = this.$welcomeKey.value.trim();

    if (key) {
      if (this._welcomeReady?.key !== key) {
        clearTimeout(this._welcomeTimer);
        this._detectWelcome(key, ++this._welcomeRun);
        return;
      }
      const { provider } = this._welcomeReady;
      this.settings.update({
        apiKey: key,
        provider,
        model: this.$welcomeModel.value || DEFAULT_MODEL[provider],
      });
    }
    // Sense clau: es pot provar la app igualment (només teclat, sense IA)
    this.$welcome.close();
    this.$welcome.dispatchEvent(new CustomEvent('start', { bubbles: true }));
  }

  /** Mateix format de llista a tots els desplegables de models. */
  _addOptions($select, models) {
    $select.replaceChildren(...models.map((m) => new Option(m.name !== m.id ? `${m.name} — ${m.id}` : m.id, m.id)));
  }

  /** Desplegable superior: reflecteix la configuració desada. */
  async syncTopModels() {
    if (!this._modelLister) return;
    const run = ++this._topRun;
    const provider = this.settings.get('provider');
    const apiKey = this.settings.get('apiKey');
    let models = [];
    if (apiKey) {
      try { models = await this._modelLister({ provider, apiKey }); } catch (err) { console.warn('[SettingsView] Models:', err); }
    }
    if (run !== this._topRun) return;

    this._addOptions(this.$topModel, models);
    const used = apiKey ? chooseModel(provider, this.settings.get('model'), apiKey) : '';
    if (used && !models.some((m) => m.id === used)) this.$topModel.prepend(new Option(`${used} (sense confirmar)`, used));
    if (!this.$topModel.options.length) this.$topModel.add(new Option('🧠 Sense clau API', ''));
    this.$topModel.value = used;
  }

  _updateKeyHint(provider) {
    this.$keyHint.textContent = SettingsView.KEY_HINTS[provider] ?? '';
  }

  /* ================== Desplegable de models ================== */

  /** Botó 🔄: amb Gemini comprova model per model quins són gratuïts. */
  async _refreshModels() {
    const provider = this.$provider.value;
    const key = this.$apiKey.value.trim();
    if (provider !== 'gemini' || !key || !this._freeDetector) return this._loadModels(true);

    const ok = window.confirm(
      'Es provarà cada model de Gemini amb una petició mínima (gasta quota).\n\n'
      + 'Fes-ho NOMÉS si el projecte NO té la facturació activada. Continuar?'
    );
    if (ok) await this._detectFree(key);
  }

  /** Sense cap comprovació recent d'aquesta clau, la fem sola (un cop per sessió). */
  _autoDetect(provider) {
    const key = this.$apiKey.value.trim();
    if (provider !== 'gemini' || !key || !this._freeDetector) return;
    if (this._autoTried === key || loadReport(key).length) return;
    this._autoTried = key;
    this._detectFree(key, { requireProof: true });
  }

  async _detectFree(key, opts) {
    if (this._detecting) return;
    this._detecting = true;
    const isGemini = () => this.$provider.value === 'gemini';
    this.$btnRefreshModels.disabled = true;
    this._setModelHint('🔎 Comprovant models…');
    try {
      const { checked, unknown } = await this._freeDetector(key, (done, total) => {
        if (isGemini()) this._setModelHint(`🔎 Comprovant models… ${done}/${total}`);
      }, opts);
      if (!isGemini()) return;
      // Si l'usuari ha triat un model mentre comprovàvem, el respectem
      const chosen = this.$model.value;
      await this._loadModels(true);
      if ([...this.$model.options].some((o) => o.value === chosen)) this.$model.value = chosen;
      this._setModelHint(`✅ ${checked} models comprovats${unknown ? ` (${unknown} sense resposta clara)` : ''}`);
    } catch (err) {
      if (isGemini()) this._setModelHint(`⚠️ ${err.message}`);
    } finally {
      this._detecting = false;
      this.$btnRefreshModels.disabled = false;
      this.syncTopModels();
    }
  }

  /** Llista dels models comprovats i el resultat de cadascun. */
  _renderReport() {
    const report = this.$provider.value === 'gemini' ? loadReport(this.$apiKey.value.trim()) : [];
    this.$report.hidden = !report.length;
    this.$reportList.replaceChildren();
    const count = (value) => report.filter((r) => r.free === value).length;
    this.$reportTitle.textContent =
      `📋 Models comprovats: ${count(true)} gratuïts, ${count(false)} no gratuïts, ${count(null)} sense confirmar`;

    for (const r of report) {
      const label = r.free === true ? '✅ Gratuït' : r.free === false ? '❌ No gratuït' : '❔ Sense confirmar';
      const li = document.createElement('li');
      const add = (tag, text) => {
        const el = document.createElement(tag);
        el.textContent = text; // textContent: les dades de l'API no s'interpreten com a HTML
        li.appendChild(el);
      };
      add('strong', `${label} · ${r.name}`);
      add('code', r.id);
      add('span', r.reason);
      if (r.description) add('small', r.description);
      this.$reportList.appendChild(li);
    }
  }

  /** Injectat des de main.js: (apiKey, onProgress) => Promise<{checked, unknown}> */
  setFreeDetector(fn) { this._freeDetector = fn; }

  async _loadModels(force = false) {
    this._renderReport();
    const provider = this.$provider.value;
    const cached = this._modelCache.provider === provider
      && this._modelCache.models
      && !force
      && Date.now() - this._modelCache.ts < SettingsView.MODEL_CACHE_MS;

    const saved = this.settings.get('model');
    const models = cached ? this._modelCache.models : null;

    if (models) {
      this._fillModelSelect(models, saved);
      this._autoDetect(provider);
      return;
    }

    this._setModelHint(`🔄 Carregant models de ${provider === 'gemini' ? 'Google Gemini' : 'OpenRouter'}…`);
    try {
      // Passem el proveïdor i la clau tal com estan al diàleg (potser encara no desats)
      const list = await this._modelLister({ provider, apiKey: this.$apiKey.value.trim() });
      // Si mentrestant s'ha canviat de proveïdor, descartem aquesta resposta
      if (this.$provider.value !== provider) return;
      this._modelCache = { provider, models: list, ts: Date.now() };
      this._fillModelSelect(list, saved);
      this._setModelHint(`${list.length} models gratuïts de ${provider === 'gemini' ? 'Google Gemini' : 'OpenRouter'}`);
      this._autoDetect(provider);
    } catch (err) {
      console.warn('[SettingsView] Llistat de models:', err);
      if (this.$provider.value !== provider) return;
      this._setModelHint(`⚠️ ${err.message}`);
      // Fallback sense connexió: només models gratuïts coneguts
      const ids = provider === 'gemini' ? [] : [DEFAULT_MODEL.openrouter];
      this._fillModelSelect(ids.map((id) => ({ id, name: id })), saved);
    }
  }

  /** Injectat des de main.js: ({provider, apiKey}) => Promise<{id,name}[]> */
  setModelLister(fn) { this._modelLister = fn; }

  _fillModelSelect(models, saved) {
    this._addOptions(this.$model, models);
    // Selecciona el desat (si és gratuït i existeix), si no el per defecte
    const provider = this.$provider.value;
    const has = (id) => models.some((m) => m.id === id);
    const choice = [saved, DEFAULT_MODEL[provider]].find((id) => isFreeModel(provider, id, this.$apiKey.value.trim()) && has(id));
    if (models.length) this.$model.value = choice ?? models[0].id;
    else this.$model.add(new Option('Cap model comprovat encara (prem 🔄)', ''));
  }

  _setModelHint(text) {
    if (this.$modelHint) this.$modelHint.textContent = text;
  }

  /* ================== Diàlegs ================== */

  open() {
    this.refreshFromModel();
    this._fillVoices();
    this._updateKeyHint(this.$provider.value);
    this._loadModels();

    // Si hi ha clau desada, verifiquem en silenci que el proveïdor hi coincideixi
    // (corregeix configuracions antigues on es va errar el proveïdor)
    const key = this.$apiKey.value.trim();
    if (key && this._providerDetector) {
      this._providerDetector(key)
        .then((provider) => {
          if (this.$provider.value !== provider) {
            this.$provider.value = provider;
            this._updateKeyHint(provider);
            this._loadModels();
          }
        })
        .catch(() => { /* silenciós: no molestem l'usuari */ });
    }

    this.$dialog.showModal();
  }

  openWelcome() {
    if (!this.$welcome.open) this.$welcome.showModal();
  }

  refreshFromModel() {
    const s = this.settings;
    this.$provider.value = s.get('provider');
    this.$apiKey.value = s.get('apiKey');
    this.$avatarUrl.value = s.get('avatarUrl');
    this.$rate.value = s.get('rate');
    this.$pitch.value = s.get('pitch');
    this._updateKeyHint(s.get('provider'));
    // El model es recarrega quan s'obre el diàleg (open → _loadModels)
    this._modelCache.provider = null; // força recàrrega amb el proveïdor nou
  }

  async _fillVoices() {
    const voices = await this.voice.loadVoices();
    this.$voice.innerHTML = '<option value="">🌐 Automàtica segons idioma</option>';
    for (const v of voices) {
      const opt = document.createElement('option');
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      this.$voice.appendChild(opt);
    }
    const saved = this.settings.get('voiceURI');
    if (saved) this.$voice.value = saved;
  }

  _save() {
    const model = this.$model.value;

    this.settings.update({
      provider: this.$provider.value,
      apiKey: this.$apiKey.value.trim(),
      model: model || this.settings.get('model'),
      avatarUrl: this.$avatarUrl.value.trim(),
      voiceURI: this.$voice.value,
      rate: parseFloat(this.$rate.value),
      pitch: parseFloat(this.$pitch.value),
    });
    this.$dialog.close();
    this.$dialog.dispatchEvent(new CustomEvent('saved', { bubbles: true }));
  }
}
