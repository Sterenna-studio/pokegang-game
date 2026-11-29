// ════════════════════════════════════════════════════════════════
//  AGENT TEAM SLOTS — nombre de Pokémon qu'un Agent peut équiper
//
//  Les slots dépendent du NIVEAU de l'Agent (AGENT_SLOT_UNLOCK_LEVELS), plus du
//  grade : l'ancien palier (1 slot jusqu'au niv. 25, 2 jusqu'au niv. 50) laissait
//  une recrue à un seul Pokémon pendant des heures. Or une recrue qui perd ne
//  gagne presque pas d'XP : elle ne devenait jamais assez forte pour débloquer
//  le slot suivant. Le grade continue de porter le bonus de puissance
//  (TITLE_BONUSES), pas le nombre de slots.
//
//  Module pur (aucun accès à state) : partagé par agent.js, la migration de
//  sauvegarde et l'interface.
// ════════════════════════════════════════════════════════════════

import { AGENT_SLOT_UNLOCK_LEVELS } from '../../data/game-config-data.js';

export const MAX_AGENT_TEAM_SLOTS = AGENT_SLOT_UNLOCK_LEVELS.length;

/** Nombre de slots d'équipe d'un Agent de niveau `level` (1 minimum). */
export function teamSlotsForLevel(level) {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  const slots = AGENT_SLOT_UNLOCK_LEVELS.filter(unlockLevel => lvl >= unlockLevel).length;
  return Math.max(1, slots);
}

/** Niveau auquel le prochain slot se débloque, ou null si tous le sont déjà. */
export function nextSlotUnlockLevel(level) {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  return AGENT_SLOT_UNLOCK_LEVELS.find(unlockLevel => unlockLevel > lvl) ?? null;
}

/** { slots, max, nextLevel } — tout ce dont l'interface a besoin pour l'afficher. */
export function describeAgentSlots(agent) {
  const level = agent?.level;
  return {
    slots: teamSlotsForLevel(level),
    max: MAX_AGENT_TEAM_SLOTS,
    nextLevel: nextSlotUnlockLevel(level),
  };
}

/** Niveau de déblocage du slot d'index `slotIndex` (0 = premier). */
export function slotUnlockLevel(slotIndex) {
  return AGENT_SLOT_UNLOCK_LEVELS[slotIndex] ?? null;
}
