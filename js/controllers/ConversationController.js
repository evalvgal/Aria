import { AssistantState } from '../models/ConversationModel.js';

/**
 * CONTROLADOR — Orquestra el cicle conversacional:
 *   escolta → pensa (IA) → parla → torna a escoltar.
 * És l'únic lloc on es parlen entre ells el model de conversa, la IA i la veu.
 */
export class ConversationController {
  constructor({ conversation, settings, avatarModel, aiService, voiceService, chatView }) {
    this.conversation = conversation;
    this.settings = settings;
    this.avatar = avatarModel;
    this.ai = aiService;
    this.voice = voiceService;
    this.chat = chatView;

    this._busy = false;
    this._micWanted = false;

    /* --- Veu de l'usuari --- */
    this.voice.on('final', ({ text }) => this._onUserUtterance(text));
    this.voice.on('interim', (text) => this.chat.showInterim(text));
    this.voice.on('error', (msg) => {
      this.conversation.setError(msg);
      this.chat.addSystemMessage(`⚠️ ${msg}`);
    });
    this.voice.on('speak-end', () => this._afterSpeaking());

    /* --- Entrada de text (teclat) --- */
    this.chat.$form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.chat.$input.value.trim();
      if (text) {
        this.chat.clearInput();
        this._onUserUtterance(text);
      }
    });

    /* --- Micròfon on/off --- */
    document.addEventListener('mic-toggle', () => this.toggleMic());
    document.addEventListener('lang-select', (e) => {
      this.settings.set('micLang', e.detail);
      if (e.detail !== 'auto') {
        this.conversation.setLang(e.detail);
        this._applyMicLang();
      }
    });
  }

  /* ================== Micròfon ================== */
  toggleMic() {
    if (this._micWanted) {
      this._micWanted = false;
      this.voice.stopListening();
      this.avatar.setListening(false);
      this.chat.setMicActive(false);
      this.conversation.setState(AssistantState.IDLE);
    } else {
      this._micWanted = true;
      this.chat.setMicActive(true);
      this._startListening();
    }
  }

  _startListening() {
    if (this.voice.speaking) return; // no escoltar mentre ell mateix parla
    const lang = this.settings.get('micLang') === 'auto'
      ? (this.conversation.lang !== 'auto' ? this.conversation.lang : 'ca-ES')
      : this.settings.get('micLang');
    this.voice.startListening(lang);
    this.avatar.setListening(true);
    this.conversation.setState(AssistantState.LISTENING);
  }

  /** Congela l'escolta mentre l'assistent parla (evita escoltar-se a si mateix). */
  _pauseListeningForSpeech() {
    this.voice.stopListening(true);
    this.chat.setMicActive(this._micWanted);
  }

  _applyMicLang() {
    const lang = this.settings.get('micLang');
    if (lang !== 'auto') this.voice.switchRecognitionLang(lang);
  }

  /* ================== Cicle conversacional ================== */
  async _onUserUtterance(text) {
    if (this._busy || !text.trim()) return;
    this._busy = true;

    this.chat.showInterim('');
    this.conversation.addMessage('user', text);
    this.conversation.setState(AssistantState.THINKING);

    try {
      const history = this.conversation.historyForAI.slice(0, -1); // l'últim ja el passem a part
      const reply = await this.ai.chat(history, text);

      if (reply.lang) {
        this.conversation.setLang(reply.lang);
        // El micròfon segueix l'idioma de la conversa en mode automàtic
        if (this.settings.get('micLang') === 'auto') {
          this.voice.switchRecognitionLang(this.conversation.lang);
        }
      }
      this.avatar.setEmotion(reply.emotion);

      this.conversation.addMessage('assistant', reply.text, reply.lang);
      this._speak(reply.text);
    } catch (err) {
      console.error('[ConversationController]', err);
      const msg = err instanceof Error ? err.message : String(err);
      this.conversation.setError(null);
      this.chat.addSystemMessage(`⚠️ ${msg}`);
      this.avatar.setEmotion('sympathetic');
      this._busy = false;
      if (this._micWanted) this._startListening();
    }
  }

  _speak(text) {
    this.conversation.setState(AssistantState.SPEAKING);
    this.avatar.setSpeaking(true);
    this._pauseListeningForSpeech();
    this.chat.showSubtitle(text);
    this.voice.speak(text, this.conversation.lang);
  }

  _afterSpeaking() {
    this.avatar.setSpeaking(false);
    this.chat.showSubtitle('');
    this._busy = false;
    if (this._micWanted) {
      this._startListening(); // conversa contínua
    } else {
      this.conversation.setState(AssistantState.IDLE);
    }
  }
}
