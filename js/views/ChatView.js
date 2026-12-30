/**
 * VISTA — Panell de xat: missatges, subtítols i indicador d'estat.
 * Només manipula el DOM; no conté lògica de conversa.
 */
export class ChatView {
  constructor(conversationModel) {
    this.conversation = conversationModel;
    this.$messages = document.getElementById('chat-messages');
    this.$subtitle = document.getElementById('subtitle');
    this.$statusDot = document.getElementById('status-dot');
    this.$statusText = document.getElementById('status-text');
    this.$input = document.getElementById('chat-input');
    this.$micBtn = document.getElementById('btn-mic');
    this.$form = document.getElementById('chat-form');
    this.$langSelect = document.getElementById('lang-selector');

    this._subscribe();
    this._bind();
  }

  _subscribe() {
    this.conversation.on('message-added', (msg) => this.addMessage(msg));
    this.conversation.on('state-changed', ({ state }) => this.setStatus(state));
    this.conversation.on('error', (msg) => {
      if (msg) this.addSystemMessage(`⚠️ ${msg}`);
    });
    this.conversation.on('history-cleared', () => (this.$messages.innerHTML = ''));
  }

  _bind() {
    this.$micBtn.addEventListener('click', () => this.$micBtn.dispatchEvent(new CustomEvent('mic-toggle', { bubbles: true })));
    this.$langSelect.addEventListener('change', () => {
      this.$langSelect.dispatchEvent(new CustomEvent('lang-select', { bubbles: true, detail: this.$langSelect.value }));
    });
  }

  addMessage({ role, text, lang }) {
    const el = document.createElement('div');
    el.className = `msg ${role}`;
    el.textContent = text;
    if (lang && role === 'assistant') {
      const tag = document.createElement('span');
      tag.className = 'lang-tag';
      tag.textContent = `🌐 ${lang}`;
      el.appendChild(tag);
    }
    this.$messages.appendChild(el);
    this.$messages.scrollTop = this.$messages.scrollHeight;
  }

  addSystemMessage(text) {
    const el = document.createElement('div');
    el.className = 'msg system';
    el.textContent = text;
    this.$messages.appendChild(el);
    this.$messages.scrollTop = this.$messages.scrollHeight;
  }

  /** Text parcial que l'usuari està dient (feedback en temps real). */
  showInterim(text) {
    let el = document.getElementById('interim-msg');
    if (!text) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'interim-msg';
      el.className = 'msg user';
      el.style.opacity = '0.55';
      this.$messages.appendChild(el);
    }
    el.textContent = text;
    this.$messages.scrollTop = this.$messages.scrollHeight;
  }

  showSubtitle(text) {
    if (!text) { this.$subtitle.classList.add('hidden'); return; }
    this.$subtitle.textContent = text;
    this.$subtitle.classList.remove('hidden');
  }

  setStatus(state) {
    const map = {
      idle: ['', 'Clica el micròfon per començar'],
      listening: ['listening', 'Escoltant…'],
      thinking: ['thinking', 'Pensant…'],
      speaking: ['speaking', 'Parlant…'],
      error: ['error', 'Error'],
    };
    const [cls, label] = map[state] ?? map.idle;
    this.$statusDot.className = `status-dot ${cls}`;
    this.$statusText.textContent = label;
  }

  setMicActive(active) {
    this.$micBtn.classList.toggle('active', active);
    this.$micBtn.textContent = active ? '🔴' : '🎙️';
  }

  clearInput() { this.$input.value = ''; }
}
