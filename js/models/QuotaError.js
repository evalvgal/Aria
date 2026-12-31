/**
 * Interpretació dels errors 429: model sense capa gratuïta, o gratuït amb la
 * quota esgotada (diària = RPD, o per minut).
 * kind: 'not-free' | 'rpd' | 'rpm' | 'upstream' | 'unknown'
 */
export function classifyGemini429(error) {
  const violations = (error?.details ?? []).flatMap((d) => d.violations ?? []);
  const limits = [
    ...[...(error?.message ?? '').matchAll(/limit:\s*(\d+)/g)].map((x) => Number(x[1])),
    ...violations.filter((v) => v.quotaValue !== undefined).map((v) => Number(v.quotaValue)),
  ];
  const ids = violations.map((v) => `${v.quotaId ?? ''} ${v.quotaMetric ?? ''}`).join(' ') + ` ${error?.message ?? ''}`;
  // free: només les xifres de quota permeten afirmar-ho
  const free = limits.length ? !limits.includes(0) : null;
  let kind = 'unknown';
  if (free === false) kind = 'not-free';
  else if (/PerDay|per_day/i.test(ids)) kind = 'rpd';
  else if (/PerMinute|per_minute/i.test(ids)) kind = 'rpm';
  return { kind, free };
}

export function classifyOpenRouter429(error, model = '') {
  const text = `${error?.message ?? ''} ${error?.metadata?.raw ?? ''} ${error?.metadata?.limit_source ?? ''}`;
  if (/free-models-per-day/i.test(text)) return { kind: 'rpd' };
  if (/free-models-per-min|free_tier_per_minute/i.test(text)) return { kind: 'rpm' };
  if (/upstream/i.test(text)) return { kind: 'upstream' };
  const freeId = model === 'openrouter/free' || model.endsWith(':free');
  return { kind: model && !freeId ? 'not-free' : 'unknown' };
}

export function quotaMessage(kind, model) {
  const m = model ? `«${model}»` : 'triat';
  return {
    'not-free': `Error 429: el model ${m} NO és gratuït (no té quota gratuïta). Tria'n un altre.`,
    rpd: `Error 429: el model ${m} és gratuït, però has exhaurit les peticions diàries (RPD). Torna-ho a provar demà o tria'n un altre.`,
    rpm: `Error 429: el model ${m} és gratuït, però has superat el límit per minut. Espera un minut i torna-ho a provar.`,
    upstream: `Error 429: el proveïdor del model ${m} està saturat. Espera una estona o tria'n un altre.`,
    unknown: `Error 429: s'ha arribat a un límit amb el model ${m}, però el proveïdor no n'indica el tipus. Espera una estona o tria'n un altre.`,
  }[kind];
}
