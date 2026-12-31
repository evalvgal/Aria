/**
 * SERVICE — Veu: reconeixement de parla (STT) i síntesi (TTS) amb Web Speech API.
 *
 * Esdeveniments STT: 'interim' (text parcial), 'final' (frase completa),
 *                    'error', 'ended'
 * Esdeveniments TTS: 'boundary' (paraula), 'speak-start', 'speak-end'
 */
export class VoiceService {
  constructor(settings) {
    this.settings = settings;
    this._recognition = null;
    this._listening = false;
    this._speaking = false;
    this._manualStop = false;
    this._listeners = {};
  }

  /* ================= Esdeveniments ================= */
  on(event, fn) {
    (this._listeners[event] ??= []).push(fn);
    return () => { this._listeners[event] = this._listeners[event]?.filter((f) => f !== fn); };
  }
  _emit(event, data) { this._listeners[event]?.forEach((fn) => fn(data)); }

  /* ================= Reconeixement (STT) ================= */
  static get supported() {
    return 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
  }

  get listening() { return this._listening; }

  /**
   * Inicia l'escolta contínua. Reutilitza la instància existent si l'idioma coincideix
   * (evita el problema de doble reconeixement quan Chrome atura el servei).
   * @param {string} lang  BCP47 ('ca-ES', 'en-US'…) o 'auto'
   */
  startListening(lang = 'ca-ES') {
    if (!VoiceService.supported) {
      this._emit('error', 'El teu navegador no suporta reconeixement de veu. Fes servir Chrome o Edge.');
      return;
    }
    if (this._listening) return;
    this._manualStop = false;
    const effective = lang === 'auto' ? 'ca-ES' : lang;
    if (!this._recognition || this._recognition.lang !== effective) {
      this._createRecognition(effective);
    }
    try {
      this._recognition.start();
      this._listening = true;
    } catch (err) {
      // start() pot llançar si ja està actiu; ho ignorem
      console.warn('[VoiceService] start:', err.message);
    }
  }

  stopListening(discard = false) {
    this._manualStop = true;
    try { discard ? this._recognition?.abort() : this._recognition?.stop(); } catch { /* ignore */ }
    this._listening = false;
  }

  _createRecognition(lang) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = lang === 'auto' ? 'ca-ES' : lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const text = r[0].transcript.trim();
          if (text) {
            this._emit('final', { text, lang: rec.lang });
          }
        } else {
          interim += r[0].transcript;
        }
      }
      if (interim.trim()) this._emit('interim', interim.trim());
    };

    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return; // normals en mode continu
      this._emit('error', {
        'not-allowed': 'Permís de micròfon denegat. Permet-lo des del navegador.',
        'audio-capture': 'No he trobat cap micròfon.',
        network: 'Error de xarxa durant el reconeixement de veu.',
      }[e.error] ?? `Error de reconeixement: ${e.error}`);
    };

    // En mode continu Chrome atura sovint el servei: el rellancem.
    // Només si segueix sent la instància activa (evita doble reconeixement).
    rec.onend = () => {
      this._listening = false;
      if (this._recognition !== rec) return;
      if (!this._manualStop && !this._speaking) {
        setTimeout(() => {
          if (this._recognition === rec && !this._manualStop && !this._speaking) {
            try { rec.start(); this._listening = true; } catch { /* ja actiu */ }
          }
        }, 250);
      }
      this._emit('ended');
    };

    this._recognition = rec;
  }

  /** Canvia l'idioma del reconeixement al vol (rellança si cal). */
  switchRecognitionLang(lang) {
    const current = this._recognition?.lang;
    if (current === lang || (lang === 'auto' && !this._recognition)) return;
    const wasListening = this._listening;
    this.stopListening();
    this._recognition = null; // força la creació d'una instància nova
    if (wasListening) {
      setTimeout(() => this.startListening(lang), 300);
    }
  }

  /* ================= Síntesi (TTS) ================= */
  static get ttsSupported() { return 'speechSynthesis' in window; }

  get speaking() { return this._speaking; }

  /** Carrega (async) la llista de veus del sistema. */
  loadVoices() {
    if (!VoiceService.ttsSupported) return Promise.resolve([]);
    return new Promise((resolve) => {
      const voices = speechSynthesis.getVoices();
      if (voices.length) return resolve(voices);
      speechSynthesis.addEventListener('voiceschanged', () => resolve(speechSynthesis.getVoices()), { once: true });
      setTimeout(() => resolve(speechSynthesis.getVoices()), 1500); // fallback
    });
  }

  /**
   * Para la text en veu alta, triant automàticament la millor veu per l'idioma.
   * @param {string} text
   * @param {string} lang  BCP47
   */
  async speak(text, lang = 'ca-ES') {
    if (!VoiceService.ttsSupported || !text.trim()) {
      this._emit('speak-end');
      return;
    }
    this.cancelSpeech();
    const id = this._speechId;
    this._speaking = true;
    if (!speechSynthesis.getVoices().length) await this.loadVoices();
    if (id !== this._speechId) return;

    // Frases curtes: la veu només ha de preparar la primera per començar a sonar.
    const clean = text.replace(/[*_#`]|\p{Extended_Pictographic}/gu, '');
    const chunks = (clean.match(/[^.!?…\n]+[.!?…]*/g) ?? [clean]).map((c) => c.trim()).filter(Boolean);
    const cut = chunks[0]?.slice(0, 80).search(/[,;:]\s/);
    if (chunks[0]?.length > 80 && cut > 10) chunks.splice(0, 1, chunks[0].slice(0, cut + 1), chunks[0].slice(cut + 2));
    if (!chunks.length) { this._speaking = false; this._emit('speak-end'); return; }

    const voice = this._pickVoice(lang);
    const rate = Number(this.settings.get('rate')) || 1;
    // Es guarden les referències: Chrome pot perdre els esdeveniments si no.
    this._queue = chunks.map((chunk, i) => {
      const utter = new SpeechSynthesisUtterance(chunk);
      utter.lang = voice?.lang ?? lang;
      if (voice) utter.voice = voice;
      utter.rate = rate;
      utter.pitch = Number(this.settings.get('pitch')) || 1;
      utter.onstart = () => {
        if (id !== this._speechId) return;
        this._emit('chunk-start', { text: chunk, rate });
        if (i === 0) this._emit('speak-start');
      };
      utter.onboundary = (e) => { if (id === this._speechId) this._emit('boundary', e); };
      utter.onend = utter.onerror = () => {
        if (id !== this._speechId) return;
        this._emit('chunk-start', { text: '', rate });
        if (i === chunks.length - 1) { this._speaking = false; this._emit('speak-end'); }
      };
      return utter;
    });
    this._queue.forEach((u) => speechSynthesis.speak(u));
  }

  cancelSpeech() {
    this._speechId = (this._speechId ?? 0) + 1;
    if (!VoiceService.ttsSupported) return;
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    this._speaking = false;
  }

  /**
   * Tria la veu del sistema que millor encaixa amb l'idioma.
   * Prioritza: veu configurada per l'usuari > veu exacta d'idioma > veu mateixa base > per defecte.
   */
  _pickVoice(lang) {
    const voices = speechSynthesis.getVoices();
    if (!voices.length) return null;

    const savedURI = this.settings.get('voiceURI');
    const saved = voices.find((v) => v.voiceURI === savedURI);
    const base = lang.split('-')[0];

    if (saved?.lang.toLowerCase().startsWith(base)) return saved;

    // Automàtica: mateix idioma, gènere de l'avatar i, preferentment, veu local (més ràpida).
    const male = /\b(male|enric|jordi|pau|alvaro|álvaro|jorge|pablo|david|mark|guy|ryan|henri|conrad|diego|daniel)\b/i;
    const female = /\b(female|joana|alba|montse|montserrat|elvira|helena|laura|monica|mónica|zira|jenny|sonia|denise|katja|elsa)\b/i;
    const re = this.settings.get('avatarUrl')?.includes('home.glb') ? male : female;
    const score = (v) => (re.test(v.name) ? 4 : 0) + (v.localService ? 2 : 0)
      + (v.lang.toLowerCase() === lang.toLowerCase() ? 1 : 0);
    return voices.filter((v) => v.lang.toLowerCase().startsWith(base))
      .sort((a, b) => score(b) - score(a))[0] ?? null;
  }

  /** Llista veus disponibles (per al selector de configuració). */
  getVoicesForLang(lang) {
    const base = lang.split('-')[0];
    return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(base));
  }
}
