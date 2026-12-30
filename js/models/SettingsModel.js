import { EventEmitter } from '../utils/EventEmitter.js';
import { DEFAULT_MODEL, chooseModel } from './FreeModels.js';

const STORAGE_KEY = 'assistant3d.settings.v1';

/**
 * MODEL — Configuració persistent de l'aplicació.
 * Guarda proveïdor d'IA, clau API, veu i avatar. Persisteix a localStorage.
 *
 * Esdeveniments: 'changed' (tota la configuració), 'changed:<prop>'
 */
export class SettingsModel extends EventEmitter {
  /**
   * Avatar de demostració públic en format VRM (sample oficial de three-vrm).
   * Canviable des de la configuració per qualsevol .vrm o .glb riggat.
   */
  static AVATARS = { home: 'assets/avatars/home.glb', dona: 'assets/avatars/dona.glb' };
  static DEFAULT_AVATAR_URL = 'assets/avatars/home.glb';

  static DEFAULTS = {
    provider: 'gemini',
    apiKey: '',
    // Model gratuït vigent (des. 2026). Editable a la configuració si canvia.
    model: DEFAULT_MODEL.gemini,
    avatarUrl: SettingsModel.DEFAULT_AVATAR_URL,
    voiceURI: '',
    rate: 1,
    pitch: 1,
    /** 'auto' = el micròfon segueix l'idioma detectat a cada torn */
    micLang: 'auto',
  };

  constructor() {
    super();
    this._data = { ...SettingsModel.DEFAULTS, ...this._load() };
    // L'antic avatar de mostra passa a l'avatar realista per defecte
    if (this._data.avatarUrl?.includes('VRM1_Constraint_Twist_Sample')) this._data.avatarUrl = SettingsModel.DEFAULT_AVATAR_URL;
    // Si hi ha desat un model de pagament o retirat, es reemplaça pel gratuït per defecte
    const model = chooseModel(this._data.provider, this._data.model, this._data.apiKey);
    if (model !== this._data.model) {
      this._data.model = model;
      this._persist();
    }
  }

  _load() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    } catch {
      return {};
    }
  }

  _persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this._data));
    } catch (err) {
      console.warn('[SettingsModel] No s\'ha pogut persistir', err);
    }
  }

  get(key) { return this._data[key]; }

  getAll() { return { ...this._data }; }

  set(key, value) {
    if (this._data[key] === value) return;
    this._data[key] = value;
    this._persist();
    this.emit(`changed:${key}`, value);
    this.emit('changed', { key, value });
  }

  update(patch) {
    Object.entries(patch).forEach(([k, v]) => this.set(k, v));
  }

  reset() {
    this._data = { ...SettingsModel.DEFAULTS };
    this._persist();
    this.emit('changed', { key: '*', value: this._data });
    this.emit('changed:*', this._data);
  }

  get hasApiKey() { return Boolean(this._data.apiKey?.trim()); }
}
