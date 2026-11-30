// ════════════════════════════════════════════════════════════════
//  ADVISOR TIPS — conseils ponctuels du conseiller (vendre, s'entraîner)
//
//  Contrairement aux objectifs (qui décrivent la prochaine étape), un conseil se
//  déclenche sur un SEUIL (« tu possèdes beaucoup de Pokémon sans valeur en
//  combat ») et ne se répète pas : chacun a un « palier » (bucket) mémorisé dans
//  state.discoveryProgress.advisorTips une fois le conseil entendu. Il ne
//  réapparaît que si la situation s'aggrave (palier supérieur) ou si elle a été
//  résolue puis réapparaît (pruneResolvedTips remet le compteur à zéro).
//
//  Module pur sauf markTipDone / pruneResolvedTips (qui écrivent discoveryProgress).
//  Priorité : sell_surplus > sell_duplicates > train_pokemon.
// ════════════════════════════════════════════════════════════════

import { computeSellCandidates } from './sellCandidates.js';

export const TIP_THRESHOLDS = Object.freeze({
  sellMinOwned: 25,       // en dessous, la collection est trop petite pour parler de surplus
  sellLowMin: 8,          // ★1-2 à vendre pour déclencher le conseil
  sellLowStep: 8,         // palier suivant tous les 8 de plus
  sellDupMin: 4,          // doublons ★3-4 à vendre
  sellDupStep: 4,
  trainMinPromising: 3,   // Pokémon prometteurs (★3+) de bas niveau au PC
  trainMaxLevel: 20,
  trainBaseSlots: 6,      // = getMaxTrainingSlots (trainingRoom.js) sans extension
});

const _assignedIds = state => {
  const ids = new Set(state.gang?.bossTeam || []);
  for (const agent of state.agents || []) (agent.team || []).forEach(id => ids.add(id));
  (state.trainingRoom?.pokemon || []).forEach(id => ids.add(id));
  return ids;
};

function _value(pokemons, env) {
  const price = env.calculatePrice ?? globalThis.calculatePrice;
  return pokemons.reduce((sum, pk) => sum + (Number(price?.(pk)) || 0), 0);
}

/** Évalue chaque règle ; renvoie [{ key, bucket, ...contenu }] (bucket 0 = pas de conseil). */
export function evaluateTips(state, env = {}) {
  const t = env.t ?? ((fr, en) => (state?.lang === 'en' ? en : fr));
  const owned = state?.pokemons?.length || 0;
  const tips = [];

  // ── Vendre les ★1-2 sans valeur en combat (mêmes filtres que le modal de vente) ──
  const low = owned >= TIP_THRESHOLDS.sellMinOwned
    ? computeSellCandidates(state, { potentials: [1, 2] }, env) : [];
  tips.push({
    key: 'sell_surplus',
    bucket: low.length >= TIP_THRESHOLDS.sellLowMin ? Math.floor(low.length / TIP_THRESHOLDS.sellLowStep) : 0,
    text: t('💰 Des Pokémon à vendre au marché', '💰 Pokémon worth selling at the market'),
    detail: t(`${low.length} sans intérêt en combat`, `${low.length} useless in combat`),
    tab: 'tabPC',
    action: { type: 'bulk_sell', potentials: [1, 2] },
    vars: { owned, count: low.length, value: _value(low, env).toLocaleString() },
  });

  // ── Vendre les doublons ★3-4 : un seul exemplaire par espèce sert vraiment ──
  const dup = owned >= TIP_THRESHOLDS.sellMinOwned
    ? computeSellCandidates(state, { potentials: [3, 4] }, env) : [];
  tips.push({
    key: 'sell_duplicates',
    bucket: dup.length >= TIP_THRESHOLDS.sellDupMin ? Math.floor(dup.length / TIP_THRESHOLDS.sellDupStep) : 0,
    text: t('💰 Des doublons à revendre', '💰 Duplicates worth reselling'),
    detail: t(`${dup.length} doublons ★3-4`, `${dup.length} ★3-4 duplicates`),
    tab: 'tabPC',
    action: { type: 'bulk_sell', potentials: [3, 4] },
    vars: { owned, count: dup.length, value: _value(dup, env).toLocaleString() },
  });

  // ── Salle d'entraînement : des Pokémon prometteurs dorment au PC ──
  const assigned = _assignedIds(state);
  const pensionIds = env.pensionIds ?? globalThis.getPensionSlotIds?.() ?? new Set();
  const promising = (state?.pokemons || []).filter(pk =>
    !assigned.has(pk.id) && !pensionIds.has(pk.id) && !pk.homesick
    && (pk.potential || 0) >= 3 && (pk.level || 1) <= TIP_THRESHOLDS.trainMaxLevel);
  const tr = state?.trainingRoom;
  const freeSlots = TIP_THRESHOLDS.trainBaseSlots + (tr?.extraSlots || 0) - (tr?.pokemon?.length || 0);
  tips.push({
    key: 'train_pokemon',
    bucket: promising.length >= TIP_THRESHOLDS.trainMinPromising && freeSlots >= 1 ? 1 : 0,
    text: t("🏋 La salle d'entraînement est libre", '🏋 The training room is free'),
    detail: t(`${promising.length} Pokémon prometteurs`, `${promising.length} promising Pokémon`),
    tab: 'tabPC',
    action: { type: 'training' },
    vars: { count: promising.length },
  });
  return tips;
}

const _done = state => state?.discoveryProgress?.advisorTips || {};

/** Premier conseil dont le palier dépasse celui déjà entendu, sous forme d'objectif. */
export function getActiveTip(state, env = {}) {
  if (!state) return null;
  const done = _done(state);
  const tip = evaluateTips(state, env).find(candidate => candidate.bucket > (done[candidate.key] || 0));
  if (!tip) return null;
  return {
    id: `tip_${tip.key}:${tip.bucket}`,
    text: tip.text,
    detail: tip.detail,
    tab: tip.tab,
    action: tip.action,
    vars: tip.vars,
    tip: { key: tip.key, bucket: tip.bucket },
  };
}

/** Mémorise qu'un conseil a été entendu à ce palier. */
export function markTipDone(state, tip) {
  if (!state || !tip?.key) return false;
  if (!state.discoveryProgress) state.discoveryProgress = {};
  const done = state.discoveryProgress.advisorTips ||= {};
  if ((done[tip.key] || 0) >= tip.bucket) return false;
  done[tip.key] = tip.bucket;
  return true;
}

/** Remet à zéro les conseils dont la situation est résolue : ils pourront se redéclencher. */
export function pruneResolvedTips(state, env = {}) {
  const done = _done(state);
  const keys = Object.keys(done);
  if (!keys.length) return false;
  const buckets = Object.fromEntries(evaluateTips(state, env).map(tip => [tip.key, tip.bucket]));
  let changed = false;
  for (const key of keys) {
    if (buckets[key] === 0) { delete done[key]; changed = true; }
  }
  return changed;
}
