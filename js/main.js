/**
 * Punt d'entrada — Injecció de dependències i cablejat MVC.
 *
 *   MODELS      SettingsModel, ConversationModel, AvatarModel  → estat
 *   VIEWS       SceneView (3D), ChatView (DOM), SettingsView   → presentació
 *   SERVICES    AIService, VoiceService                        → infraestructura
 *   CONTROLLER  ConversationController                         → orquestració
 */
import { SettingsModel } from './models/SettingsModel.js';
import { ConversationModel } from './models/ConversationModel.js';
import { AvatarModel } from './models/AvatarModel.js';
import { AIService } from './services/AIService.js';
import { VoiceService } from './services/VoiceService.js';
import { SceneView } from './views/SceneView.js';
import { ChatView } from './views/ChatView.js';
import { SettingsView } from './views/SettingsView.js';
import { ConversationController } from './controllers/ConversationController.js';
import { VERSIO, AUTORA } from './versio.js';

const settings = new SettingsModel();
const conversation = new ConversationModel();
const avatarModel = new AvatarModel();

const aiService = new AIService(settings);
const voiceService = new VoiceService(settings);

const sceneContainer = document.getElementById('scene-container');
const sceneView = new SceneView(avatarModel, conversation, settings, sceneContainer);
const chatView = new ChatView(conversation);
const settingsView = new SettingsView(settings, voiceService);

new ConversationController({
  conversation,
  settings,
  avatarModel,
  aiService,
  voiceService,
  chatView,
});

/* ================== Selectors d'avatar i veu ================== */
voiceService.on('chunk-start', ({ text, rate }) => sceneView.lipStart(text, rate));
voiceService.on('boundary', (e) => sceneView.lipSync(e.charIndex));

const avatarSelect = document.getElementById('avatar-selector');
const voiceSelect = document.getElementById('voice-selector');

const showAvatar = () => {
  const found = Object.entries(SettingsModel.AVATARS).find(([, url]) => url === settings.get('avatarUrl'));
  avatarSelect.value = found?.[0] ?? 'custom';
};
avatarSelect.addEventListener('change', () => {
  const url = SettingsModel.AVATARS[avatarSelect.value];
  if (!url) return settingsView.$btnOpen?.click() ?? document.getElementById('btn-settings').click();
  settings.set('voiceURI', ''); // veu automàtica segons el nou avatar
  settings.set('avatarUrl', url);
  fillVoices();
});
settings.on('changed:avatarUrl', showAvatar);
showAvatar();

async function fillVoices() {
  const voices = await voiceService.loadVoices();
  const base = (conversation.lang === 'auto' ? 'ca' : conversation.lang).split('-')[0];
  const group = (label, list) => {
    const g = document.createElement('optgroup');
    g.label = label;
    list.forEach((v) => g.append(new Option(`${v.localService ? '⚡ ' : ''}${v.name} (${v.lang})`, v.voiceURI)));
    return g;
  };
  voiceSelect.replaceChildren(
    new Option('🔊 Veu automàtica', ''),
    group('Idioma actual', voices.filter((v) => v.lang.startsWith(base))),
    group('Altres idiomes', voices.filter((v) => !v.lang.startsWith(base))),
  );
  voiceSelect.value = settings.get('voiceURI');
}
voiceSelect.addEventListener('change', () => settings.set('voiceURI', voiceSelect.value));
voiceSelect.addEventListener('pointerdown', (e) => { if (voiceSelect.options.length < 2) e.preventDefault(); fillVoices(); }, { once: true });
window.speechSynthesis?.addEventListener('voiceschanged', fillVoices);
settings.on('changed:voiceURI', (uri) => { voiceSelect.value = uri; });
conversation.on('state-changed', ({ state }) => { if (state === 'speaking') fillVoices(); });
fillVoices();

/* ================== Arrencada ================== */
document.getElementById('app-version').textContent = `${VERSIO} · ${AUTORA}`;

// El xat comença sota la barra superior, tingui una fila o més
const topBar = document.getElementById('top-bar');
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--top-h', `${topBar.offsetHeight}px`);
}).observe(topBar);
const statusText = document.getElementById('status-text');

// Error de suport de veu
if (!VoiceService.supported) {
  statusText.textContent = 'Veu no suportada (fes servir Chrome/Edge)';
}

// Primer ús: demanar la clau API gratuïta
if (!settings.hasApiKey) {
  settingsView.openWelcome();
} else {
  statusText.textContent = 'Llest — clica 🎙️ per parlar';
}

// Retroalimentació de càrrega de l'avatar
sceneContainer.addEventListener('avatar-loading', () => { statusText.textContent = 'Carregant avatar 3D…'; });
sceneContainer.addEventListener('avatar-ready', () => {
  statusText.textContent = 'Llest — clica 🎙️ per parlar';
  avatarModel.setEmotion('happy');
  setTimeout(() => avatarModel.setEmotion('neutral'), 2500);
});
sceneContainer.addEventListener('avatar-error', () => {
  statusText.textContent = 'No s\'ha pogut carregar l\'avatar';
  conversation.addMessage('system', 'No s\'ha pogut carregar el model 3D. Revisa l\'URL de l\'avatar a la configuració ⚙️.');
});

// Saluda inicial quan l'avatar està a punt (només si ja hi ha clau API)
sceneContainer.addEventListener('avatar-ready', async () => {
  if (!settings.hasApiKey) return;
  const greeting = '[lang:ca][emo:happy]\nHola! M\'alegro de conèixer-te. Pots parlar-me en qualsevol idioma: clica el micròfon i fem conversa!';
  const parsed = aiService.parseResponse(greeting);
  conversation.addMessage('assistant', parsed.text, parsed.lang);
}, { once: true });

// Desar veu triada quan el diàleg es guarda
document.getElementById('settings-dialog').addEventListener('saved', () => {
  statusText.textContent = 'Configuració desada ✓';
  setTimeout(() => (statusText.textContent = 'Llest — clica 🎙️ per parlar'), 2000);
});

// Compte: aturar la síntesi si l'usuari surt
window.addEventListener('beforeunload', () => voiceService.cancelSpeech());

// El desplegable de models demana el catàleg al servei d'IA
settingsView.setModelLister((opts) => aiService.listModels(opts));
// El botó 🔄 comprova quins models de Gemini són gratuïts
settingsView.setFreeDetector((key, onProgress, opts) => aiService.detectFreeGeminiModels(key, onProgress, opts));
// La detecció de proveïdor (clau Google vs OpenRouter) també passa pel servei
settingsView.setProviderDetector((key) => aiService.detectProvider(key));

// Omple el desplegable de models de la barra superior
settingsView.syncTopModels();

// Hook de depuració a la consola (window.__app.avatarModel.setEmotion('happy'), etc.)
window.__app = { settings, conversation, avatarModel, sceneView, voiceService, aiService, settingsView };
document.body.__app = window.__app; // accessible també des de mons aïllats (tests)
