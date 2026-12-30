/**
 * Quins models són gratuïts.
 *
 * Gemini: no hi ha cap llista al codi. L'API no informa del preu, així que es
 * comprova cada model amb la clau (AIService.detectFreeGeminiModels) i es desa.
 *
 * OpenRouter: els models gratuïts s'identifiquen pel sufix ":free"
 * (més el router "openrouter/free").
 */
export const DEFAULT_MODEL = {
  gemini: 'gemini-helium',
  openrouter: 'openrouter/free',
};

const STORAGE_KEY = 'assistant3d.freeModels.v1';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Empremta curta de la clau, per no desar-la una segona vegada. */
function keyTag(apiKey = '') {
  let h = 0;
  for (const c of apiKey) h = (h * 31 + c.charCodeAt(0)) | 0;
  return String(h);
}

/** Resultat de l'última comprovació feta amb aquesta clau: {id: true|false}. */
export function loadDetected(apiKey) {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (d && d.key === keyTag(apiKey) && Date.now() - d.ts < MAX_AGE_MS) return d.status;
  } catch { /* sense dades desades */ }
  return {};
}

/** Informe detallat de l'última comprovació (buit si no n'hi ha). */
export function loadReport(apiKey) {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (d && d.key === keyTag(apiKey) && Date.now() - d.ts < MAX_AGE_MS) return d.report ?? [];
  } catch { /* sense dades desades */ }
  return [];
}

export function saveDetected(apiKey, status, report) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ key: keyTag(apiKey), ts: Date.now(), status, report }));
  } catch { /* sense persistència */ }
}

export function isFreeModel(provider, id, apiKey) {
  if (!id) return false;
  if (provider === 'gemini') return loadDetected(apiKey)[id] === true;
  return id === 'openrouter/free' || id.endsWith(':free');
}

/** Model a fer servir en conversar, a partir del que hi ha desat. */
export function chooseModel(provider, saved, apiKey) {
  if (provider !== 'gemini') return isFreeModel(provider, saved) ? saved : DEFAULT_MODEL.openrouter;
  const detected = loadDetected(apiKey);
  const free = Object.keys(detected).filter((id) => detected[id]);
  // Sense comprovació d'aquest model, respectem el desat (o el model inicial)
  const candidate = saved || DEFAULT_MODEL.gemini;
  if (detected[candidate] !== false) return candidate;
  return free.includes(DEFAULT_MODEL.gemini) ? DEFAULT_MODEL.gemini : free[0] ?? DEFAULT_MODEL.gemini;
}
