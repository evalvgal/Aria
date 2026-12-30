/**
 * EventEmitter mínim — base de comunicació entre M, V i C.
 * Cada model i vista en publica esdeveniments; els controladors s'hi subscriuen.
 */
export class EventEmitter {
  constructor() {
    this._listeners = new Map();
  }

  /** Subscriu una funció a un esdeveniment. Retorna funció per cancel·lar. */
  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  once(event, fn) {
    const off = this.on(event, (data) => { off(); fn(data); });
    return off;
  }

  off(event, fn) {
    this._listeners.get(event)?.delete(fn);
  }

  emit(event, data) {
    this._listeners.get(event)?.forEach((fn) => {
      try { fn(data); } catch (err) { console.error(`[EventEmitter] a "${event}"`, err); }
    });
  }
}
