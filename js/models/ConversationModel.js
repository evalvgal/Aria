import { EventEmitter } from '../utils/EventEmitter.js';

/** Estats del cicle conversacional */
export const AssistantState = Object.freeze({
  IDLE: 'idle',
  LISTENING: 'listening',
  THINKING: 'thinking',
  SPEAKING: 'speaking',
  ERROR: 'error',
});

const MAX_HISTORY = 30; // torns enviats al model d'IA (memòria de context)

/**
 * MODEL — Estat de la conversa: historial, idioma detectat i estat de l'assistent.
 * No sap res de Three.js, de la veu ni de cap proveïdor d'IA.
 *
 * Esdeveniments:
 *  'message-added'   {role, text, lang}
 *  'state-changed'   {state, previous}
 *  'lang-changed'    'ca-ES' | 'en-US' | …
 */
export class ConversationModel extends EventEmitter {
  constructor() {
    super();
    this._messages = [];      // {role: 'user'|'assistant', text, lang}
    this._state = AssistantState.IDLE;
    this._lang = 'auto';      // idioma actual de la conversa
    this._error = null;
  }

  /* ---------- Estat ---------- */
  get state() { return this._state; }

  setState(next) {
    if (this._state === next) return;
    const previous = this._state;
    this._state = next;
    this.emit('state-changed', { state: next, previous });
  }

  get error() { return this._error; }
  setError(msg) {
    this._error = msg;
    this.setState(msg ? AssistantState.ERROR : AssistantState.IDLE);
    this.emit('error', msg);
  }

  /* ---------- Idioma ---------- */
  get lang() { return this._lang; }

  /**
   * Actualitza l'idioma de la conversa.
   * Accepta codis curts ('ca') o BCP47 ('ca-ES'); normalitza.
   */
  setLang(code) {
    if (!code) return;
    const norm = ConversationModel.normalizeLang(code);
    if (norm !== this._lang) {
      this._lang = norm;
      this.emit('lang-changed', norm);
    }
  }

  static normalizeLang(code) {
    const c = String(code).trim().toLowerCase();
    const map = { pt: 'pt-PT', in: 'id-ID', iw: 'he-IL', nb: 'nb-NO' };
    const base = map[c.split('-')[0]] ?? c;
    return base.includes('-') ? base : { ca: 'ca-ES', es: 'es-ES', en: 'en-US', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-PT', nl: 'nl-NL' }[base] || `${base}-${base.toUpperCase()}`;
  }

  /* ---------- Missatges ---------- */
  get messages() { return [...this._messages]; }

  get historyForAI() {
    return this._messages.slice(-MAX_HISTORY).map(({ role, text }) => ({ role, text }));
  }

  addMessage(role, text, lang = null) {
    const msg = { role, text, lang, at: Date.now() };
    this._messages.push(msg);
    this.emit('message-added', msg);
    return msg;
  }

  /** Últim missatge de l'usuari (per detectar l'idioma si 'auto'). */
  get lastUserText() {
    for (let i = this._messages.length - 1; i >= 0; i--) {
      if (this._messages[i].role === 'user') return this._messages[i].text;
    }
    return '';
  }

  clear() {
    this._messages = [];
    this.emit('history-cleared');
  }
}
