// ════════════════════════════════════════════════════════════════
//  ZONE SYSTEM MODULE
//  Extracted from app.js — pure logic, no DOM access
// ════════════════════════════════════════════════════════════════
//
//  Globals read from app.js via globalThis:
//    state, pick, randInt, uid, clamp, weightedPick
//    calculateStats, makePokemon, speciesName, notify, saveState
//    isBoostActive, grantAgentXP, levelUpPokemon
//    tryAutoIncubate, updateTopBar, openCombatPopup
//    addBattleLogEntry, pushFeedEvent, addLog
//    resolveBackgroundSpawnForZone, backgroundZoneTimers, openZones
//    checkForNewlyUnlockedZones, openZoneWindow, closeZoneWindow, renderZoneWindows
//    BOOST_DURATIONS
//    MAX_COMBAT_REWARD, SPECIAL_TRAINER_KEYS
//    SFX
//
//  Classic-script globals accessed by bare name:
//    ZONE_BY_ID, ZONES, ZONE_JOHTO_BY_ID, SPECIES_BY_EN, SPECIAL_EVENTS, CHEST_LOOT
//  ES module imports:
//    TRAINER_TYPES (from data/trainers-data.js)
//  ES module globals (exposed on globalThis by app.js):
//    GYM_ORDER, JOHTO_GYM_ORDER, HOENN_GYM_ORDER, SINNOH_GYM_ORDER
// ════════════════════════════════════════════════════════════════

import { TRAINER_TYPES } from '../../data/trainers-data.js';
import {
  POWER_W_ATK, POWER_W_DEF, POWER_W_SPD,
  POWER_SOFT_CAP, POWER_SOFT_RATE,
} from '../../data/power-config-data.js';
import { EVENT_EGG_GIFT_SHINY_RATE, ZONE_MASTERY_WINS as MASTERY_WINS } from '../../data/gameplay-config-data.js';
import { EventBus, EVENTS } from '../core/eventBus.js';
import {
  createSimulationContext,
  requestSimulationSave,
  resolveSimulationContext,
  withSimulationContext,
} from '../core/simulationContext.js';
import { runOfflineCatchupBatch } from './offlineBatch.js';

const _notify = (msg, type = '', category = null) => EventBus.emit(EVENTS.UI_NOTIFY, { msg, type, category });
const _dirty  = ()               => EventBus.emit(EVENTS.STATE_DIRTY);
const _topBar = ()               => EventBus.emit(EVENTS.UI_TOPBAR_UPDATE);
const _save   = ()               => globalThis.saveState?.();
const _t      = (fr, en)         => (globalThis.state?.lang === 'en' ? en : fr);

// État exclusif par zone : une seule activité à la fois
// zoneActivity[zoneId] = { mode: 'idle' | 'event', eventId?, expiresAt? }
const zoneActivity = {};
globalThis.zoneActivity = zoneActivity;

function getZoneActivityMode(zoneId) {
  const a = zoneActivity[zoneId];
  if (!a) return 'idle';
  if (a.mode === 'event' && a.expiresAt && Date.now() > a.expiresAt) {
    // Event expiré → retour idle
    delete zoneActivity[zoneId];
    return 'idle';
  }
  return a.mode || 'idle';
}

function setZoneActivity(zoneId, mode, opts = {}) {
  zoneActivity[zoneId] = { mode, ...opts };
}

function clearZoneActivity(zoneId) {
  delete zoneActivity[zoneId];
}

function isJohtoZone(zoneId) {
  return typeof ZONE_JOHTO_BY_ID !== 'undefined' && !!ZONE_JOHTO_BY_ID[zoneId];
}

// Ensemble des types de dresseurs Rocket (pour le tracking)
const ROCKET_TRAINER_KEYS = new Set(['rocketgrunt','rocketgruntf','scientist','archer','ariana','proton','giovanni']);

// ── Spawn weights par rareté ──────────────────────────────────
// Pokémon communs spawnt plus souvent que les rares dans le même pool.
// Les légendaires sont gérés séparément (formule ~1 % total).
const RARITY_SPAWN_WEIGHT = {
  common:    10,
  uncommon:   5,
  rare:       2,
  very_rare:  1,
};

// ── Événements actifs ─────────────────────────────────────────
// La majorité des événements est désactivée en pre-alpha pour réduire le bruit.
// Retirer un id d'ici pour le réactiver quand son système sera prêt.
const ACTIVE_EVENT_IDS = new Set([
  // Kanto — boost
  'shiny_swarm',
  'rare_migration',
  // Johto — boost + combat Rocket
  'raikou_sighting',
  'rocket_radio_takeover',
]);

function getEligibleSpecialEvents(zoneId) {
  const state = globalThis.state;
  const zoneIsJohto = isJohtoZone(zoneId);
  return SPECIAL_EVENTS.filter(ev =>
    ACTIVE_EVENT_IDS.has(ev.id) &&
    state.gang.reputation >= ev.minRep &&
    (!ev.zoneIds || ev.zoneIds.includes(zoneId)) &&
    (!ev.region || ev.region !== 'johto' || zoneIsJohto)
  );
}

// Purge les entrées expirées — appelé à chaque tick de spawn
function cleanExpiredZoneActivities() {
  const now = Date.now();
  for (const zoneId of Object.keys(zoneActivity)) {
    const a = zoneActivity[zoneId];
    if (a?.expiresAt && now > a.expiresAt) {
      delete zoneActivity[zoneId];
    }
  }
}


function initZone(zoneId) {
  const state = globalThis.state;
  if (!state.zones[zoneId]) {
    state.zones[zoneId] = {
      unlocked: false,
      combatsWon: 0,
      captures: 0,
      assignedAgents: [],
      pendingIncome: 0,
      pendingItems: {},
      slots: 1,
    };
  }
  const zs = state.zones[zoneId];
  // Migration
  if (zs.captures        === undefined) zs.captures        = 0;
  if (zs.pendingIncome   === undefined) zs.pendingIncome   = 0;
  if (zs.pendingItems    === undefined) zs.pendingItems    = {};
  if (zs.slots           === undefined) zs.slots           = 1;
  if (!Array.isArray(zs.assignedAgents)) zs.assignedAgents = [];
  // Persistent unlock flag: derive from historical activity if not set yet
  if (zs.unlocked === undefined) {
    zs.unlocked = (zs.combatsWon > 0 || zs.captures > 0 || zs.invested === true);
  }
  // Remove legacy invest fields (AFTER reading invested for migration above)
  delete zs.invested;
  delete zs.investPower;
  return zs;
}

function isZoneUnlocked(zoneId) {
  const state = globalThis.state;
  const zone = ZONE_BY_ID[zoneId];
  if (!zone) return false;
  // Persistent flag: once unlocked, zone stays accessible even if rep drops
  // (still requires unlockItem purchase if applicable)
  const zoneState = state.zones[zoneId];
  const wasPreviouslyAccessed = zoneState && (
    zoneState.unlocked === true ||
    zoneState.combatsWon > 0   ||
    zoneState.captures > 0
  );
  if (wasPreviouslyAccessed) {
    // Zone stays open (degraded if rep dropped), but still check unlock item
    if (zone.unlockItem && !state.purchases?.[zone.unlockItem]) return false;
    return true;
  }
  // Never visited: requires full conditions
  if (state.gang.reputation < zone.rep) return false;
  if (zone.unlockItem && !state.purchases?.[zone.unlockItem]) return false;
  // Cities (gyms) require sequential unlock: previous city must be defeated
  if (zone.type === 'city') {
    // Check all region gym orders — first match wins
    const allOrders = [
      globalThis.SINNOH_GYM_ORDER,
      globalThis.HOENN_GYM_ORDER,
      globalThis.JOHTO_GYM_ORDER,
      globalThis.GYM_ORDER,
    ];
    for (const order of allOrders) {
      if (!order) continue;
      const idx = order.indexOf(zoneId);
      if (idx < 0) continue;
      if (idx > 0) {
        const prevId = order[idx - 1];
        if (!state.zones[prevId]?.gymDefeated) return false;
      }
      break; // found in this order, stop
    }
  }
  return true;
}

// Is a zone in "degraded" mode? (rep below threshold → combat only, no pokemon spawns)
function isZoneDegraded(zoneId) {
  const state = globalThis.state;
  const zone = ZONE_BY_ID[zoneId];
  if (!zone || zone.rep === 0) return false;
  return state.gang.reputation < zone.rep;
}

const TIER_ROMAN = { 1: 'I', 2: 'II', 3: 'III' };

function masteryForWins(wins) {
  if (wins >= MASTERY_WINS[3]) return 3;
  if (wins >= MASTERY_WINS[2]) return 2;
  return 1;
}

function getZoneMastery(zoneId) {
  const state = globalThis.state;
  const z = state.zones[zoneId];
  if (!z) return 0;
  return masteryForWins(z.combatsWon);
}

// ── Palier de difficulté ──────────────────────────────────────
// La MAÎTRISE (getZoneMastery) dit quels paliers sont débloqués ; la DIFFICULTÉ
// (getZoneDifficulty) est celui qui est réellement joué. Débloquer un palier ne
// l'active jamais : sans choix explicite du joueur (selectedTier), la zone reste
// au palier I. Avant, la difficulté suivait la maîtrise : à la 10e victoire d'une
// zone les élites de 4 Pokémon niv. 36-56 apparaissaient d'un coup, sans que le
// joueur ait rien demandé.
function getZoneDifficulty(zoneId) {
  const mastery = getZoneMastery(zoneId);
  const sel = globalThis.state?.zones?.[zoneId]?.selectedTier;
  if (Number.isInteger(sel) && sel >= 1 && sel <= mastery) return sel;
  return 1;
}

// Choix du joueur. Refuse un palier verrouillé ou inconnu (retourne false).
function setZoneDifficulty(zoneId, tier) {
  const state = globalThis.state;
  if (!state?.zones?.[zoneId] || !Number.isInteger(tier)) return false;
  if (tier < 1 || tier > getZoneMastery(zoneId)) return false;
  state.zones[zoneId].selectedTier = tier;
  _dirty();
  _save();
  return true;
}

// Ce que le sélecteur de palier affiche pour chaque palier d'une zone : état (débloqué /
// actif), niveaux des dresseurs et des élites, prime d'argent. Calculé avec les MÊMES formules
// que la génération (trainerLevelRange, eliteTeamSpec) pour que l'aperçu ne puisse pas mentir.
function describeZoneTiers(zoneId) {
  const state = globalThis.state;
  const zone = ZONE_BY_ID[zoneId];
  if (!zone) return [];
  const mastery = getZoneMastery(zoneId);
  const selected = getZoneDifficulty(zoneId);
  const wins = state?.zones?.[zoneId]?.combatsWon || 0;
  const regulars = (zone.trainers || []).map(k => TRAINER_TYPES[k]).filter(Boolean);
  const eliteType = zone.eliteTrainer ? TRAINER_TYPES[zone.eliteTrainer] : null;
  return [1, 2, 3].map(tier => {
    const scaling = ZONE_DIFFICULTY_SCALING[tier];
    const ranges = regulars.map(tr => trainerLevelRange(tr.diff, zone, scaling));
    const elite = eliteType ? eliteTeamSpec(zone, eliteType, scaling) : null;
    return {
      tier,
      roman: TIER_ROMAN[tier],
      unlocked: tier <= mastery,
      selected: tier === selected,
      winsRequired: MASTERY_WINS[tier],
      wins,
      levelRange: ranges.length ? [Math.min(...ranges.map(r => r[0])), Math.max(...ranges.map(r => r[1]))] : null,
      eliteRange: elite ? [elite.levelMin, elite.levelMax] : null,
      eliteSize: elite ? elite.teamSize : 0,
      rewardMult: scaling.rewardMult,
    };
  });
}

// Annonce, une seule fois par palier, qu'un palier plus difficile vient d'être
// débloqué — sans le sélectionner. `tierSeen` = plus haut palier déjà annoncé ; absent (zone
// jamais annoncée, y compris toute ancienne sauvegarde) il se déduit de la victoire précédente,
// donc seule la victoire qui franchit réellement un seuil déclenche l'annonce — aucune
// migration de sauvegarde nécessaire. À appeler juste après chaque victoire de zone (combatsWon incrémenté).
function checkZoneTierUnlock(zoneId, context = {}) {
  const state = globalThis.state;
  const zs = state?.zones?.[zoneId];
  if (!zs) return false;
  const mastery = getZoneMastery(zoneId);
  if (mastery <= (zs.tierSeen ?? masteryForWins((zs.combatsWon || 0) - 1))) return false;
  zs.tierSeen = mastery;
  if (!context.silent) {
    const zone = ZONE_BY_ID[zoneId];
    const name = state.lang === 'en' ? (zone?.en || zone?.fr) : zone?.fr;
    const current = TIER_ROMAN[getZoneDifficulty(zoneId)];
    _notify(_t(
      `⚔ ${name} : palier ${TIER_ROMAN[mastery]} débloqué ! La zone reste au palier ${current} tant que tu ne changes rien (bouton ⚔ de la zone).`,
      `⚔ ${name}: tier ${TIER_ROMAN[mastery]} unlocked! The zone stays on tier ${current} until you change it (⚔ button on the zone).`,
    ), 'gold');
    // Le texte passe vite : le bouton ⚔ de la zone « pope » aussi, pour qu'on sache où cliquer.
    globalThis.playZoneTierUnlockEffect?.(zoneId);
  }
  return true;
}

function getZoneAgentSlots(zoneId) {
  const m = getZoneMastery(zoneId);
  if (m >= 3) return 2;
  if (m >= 2) return 1;
  return 0;
}

// ── Scaling de difficulté par niveau de mastery ───────────────
// Leviers principaux de difficulté : statMult et levelBonus.
// Mastery 1 = zone fraîche (facile), mastery 3 = zone maîtrisée (dresseurs sérieux).
// Cible calibrée sur des agents mid-game (~2 000–4 000 PC) :
//   common (diff 1)  ≈ 35-50 % du power agent  → win rate ~90 %
//   mid    (diff 2)  ≈ 65-80 % du power agent  → win rate ~75 %
//   elite  (diff 3+) ≈ 95-120 % du power agent → win rate ~50-60 %
//   raid   (multi)   ≈ 110-150 % du power agent → win rate ~35-50 %
//
// Les paliers sont des CHOIX (cf. getZoneDifficulty) : chaque cran doit se lire comme
// « le défi suivant que je peux préparer », pas comme un mur. Mesuré sur les dresseurs
// de Route 1 (tools/test-early-balance.mjs) : palier II ≈ ×1,3 la puissance du palier I,
// palier III ≈ ×1,7 (avant : ×1,7 puis ×3,4 — niveau ET stats se multipliaient).
// rewardMult : argent des combats gagnés à ce palier, pour que monter vaille la peine.
const ZONE_DIFFICULTY_SCALING = {
  //  palier: { levelBonus, statMult, raidChanceBonus, tripleRaidChance, potentialBoost, rewardMult }
  1: { levelBonus: 0, statMult: 1.00, raidChanceBonus: 0.00, tripleRaidChance: 0.00, potentialBoost: 0, rewardMult: 1.00 },
  2: { levelBonus: 3, statMult: 1.15, raidChanceBonus: 0.08, tripleRaidChance: 0.00, potentialBoost: 1, rewardMult: 1.25 },
  3: { levelBonus: 8, statMult: 1.35, raidChanceBonus: 0.18, tripleRaidChance: 0.15, potentialBoost: 2, rewardMult: 1.60 },
};

// Niveaux possibles d'un dresseur ordinaire de difficulté `diff` dans `zone` au palier `scaling`.
// Source unique : makeTrainerTeam les tire, l'aperçu du sélecteur de palier les affiche.
function trainerLevelRange(diff, zone, scaling) {
  const bonus = (zone?.zoneLevelBonus || 0) + scaling.levelBonus;
  return [Math.min(100, 8 + diff * 4 + bonus), Math.min(100, 15 + diff * 6 + bonus)];
}

// Une élite est « au plus un cran au-dessus » des dresseurs ordinaires de sa zone.
// Avant, sa difficulté ne dépendait que de son propre type (acetrainer : diff 3 + 2) : sur la
// Route 1 (dresseurs niv. 12-21) elle alignait 4 Pokémon niv. 30-50, soit ×5 la puissance d'un
// dresseur normal, quel que soit le palier. Plafonner par la zone ramène l'écart à ~×2,4 en
// laissant les zones avancées, où l'élite est déjà proche des dresseurs ordinaires, quasi inchangées.
function eliteTeamSpec(zone, trainer, scaling) {
  const eliteDiff = Math.min(trainer.diff + 2, zoneDiffCap(zone));
  return {
    eliteDiff,
    teamSize: globalThis.clamp(eliteDiff, 2, 4),
    levelMin: Math.min(100, 10 + eliteDiff * 4 + scaling.levelBonus),
    levelMax: Math.min(100, 20 + eliteDiff * 6 + scaling.levelBonus),
    potential: Math.min(5, 3 + scaling.potentialBoost),
  };
}

// Difficulté maximale d'un dresseur dans une zone : un cran au-dessus de ses dresseurs ordinaires.
function zoneDiffCap(zone) {
  return Math.max(1, ...(zone.trainers || []).map(k => TRAINER_TYPES[k]?.diff || 1)) + 1;
}

// Pokémon par dresseur dans un raid : 2 au plus, et pas plus que ce que ce dresseur aligne
// ordinairement dans cette zone (1 pour un dresseur de difficulté 1).
function raidTeamSize(trainerType, zone) {
  return Math.min(2, globalThis.clamp(Math.min(trainerType.diff, zoneDiffCap(zone)), 1, 3));
}

function scaleStats(stats, scaling) {
  if (scaling.statMult !== 1.0) {
    stats.atk = Math.round(stats.atk * scaling.statMult);
    stats.def = Math.round(stats.def * scaling.statMult);
    stats.spd = Math.round(stats.spd * scaling.statMult);
  }
  return stats;
}

function makeEliteTeam(zone, trainer, scaling) {
  const spec = eliteTeamSpec(zone, trainer, scaling);
  const team = [];
  for (let i = 0; i < spec.teamSize; i++) {
    const sp = globalThis.pick(zone.pool);
    const level = globalThis.randInt(spec.levelMin, spec.levelMax);
    const stats = scaleStats(globalThis.calculateStats({ species_en: sp, level, nature: 'hardy', potential: spec.potential }), scaling);
    team.push({ species_en: sp, level, stats });
  }
  return { team, eliteDiff: spec.eliteDiff };
}

// masteryLevel (1-3) = palier de difficulté joué (cf. getZoneDifficulty).
// diffCap borne la difficulté du dresseur (raids : cf. zoneDiffCap).
function makeTrainerTeam(zone, trainerKey, forcedSize, masteryLevel = 1, diffCap = Infinity) {
  const trainerType = TRAINER_TYPES[trainerKey];
  if (!trainerType) return [];
  const trainer = diffCap < trainerType.diff ? { ...trainerType, diff: diffCap } : trainerType;
  const clamp = globalThis.clamp;
  const teamSize = forcedSize ?? clamp(trainer.diff, 1, 3);
  const scaling = ZONE_DIFFICULTY_SCALING[masteryLevel] || ZONE_DIFFICULTY_SCALING[1];
  const team = [];
  for (let i = 0; i < teamSize; i++) {
    const sp = globalThis.pick(zone.pool);
    const [levelMin, levelMax] = trainerLevelRange(trainer.diff, zone, scaling);
    const level = globalThis.randInt(levelMin, levelMax);
    const potential = Math.min(5, 2 + scaling.potentialBoost);
    // Multiplier les stats offensives/défensives selon le scaling
    const stats = scaleStats(globalThis.calculateStats({ species_en: sp, level, nature: 'hardy', potential }), scaling);
    team.push({ species_en: sp, level, stats });
  }
  return team;
}

// Build a raid: 2-3 trainers combined into one encounter
//
// `roster` impose la composition exacte au lieu de la tirer au sort : une liste
// de { key, sprite?, fr?, en? } où `key` est une clé TRAINER_TYPES (stats) et
// les autres champs habillent le dresseur. Sert aux scènes scriptées qui ont
// déjà tiré et persisté leurs assaillants (embuscade de l'onboarding).
function makeRaidSpawn(zone, zoneId, masteryLevel = 1, { roster = null } = {}) {
  const trainerKeys = zone.trainers.length >= 2
    ? [globalThis.pick(zone.trainers), globalThis.pick(zone.trainers), zone.eliteTrainer || globalThis.pick(zone.trainers)]
    : [zone.eliteTrainer || 'acetrainer', zone.eliteTrainer || 'acetrainer', zone.eliteTrainer || 'acetrainer'];

  const scaling = ZONE_DIFFICULTY_SCALING[masteryLevel] || ZONE_DIFFICULTY_SCALING[1];
  // Mastery 3 : chance de raid à 3 dresseurs (triple raid)
  const forceTriple = masteryLevel >= 3 && Math.random() < scaling.tripleRaidChance;
  const forcedRoster = Array.isArray(roster) && roster.length ? roster : null;
  // Pick 2-3 distinct trainers
  const numTrainers = forcedRoster ? forcedRoster.length : (forceTriple ? 3 : globalThis.randInt(2, 3));
  const raidTrainers = [];
  const usedKeys = [];
  for (let i = 0; i < numTrainers; i++) {
    const forced = forcedRoster?.[i] ?? null;
    let key = forced ? forced.key : globalThis.pick(trainerKeys);
    if (!TRAINER_TYPES[key]) key = zone.eliteTrainer || 'acetrainer';
    const base = TRAINER_TYPES[key];
    raidTrainers.push({
      key,
      trainer: forced
        ? { ...base, sprite: forced.sprite || base.sprite || key, fr: forced.fr ?? base.fr, en: forced.en ?? base.en }
        : base,
      // Un raid mélange des dresseurs de la zone et son élite. Sans plafond, une zone faible
      // (Route 1 : dresseurs à 1 Pokémon niv. 12-21) recevait des raids de 6 Pokémon dont l'élite
      // à niv. 20-33, soit ×6,6 la puissance d'un dresseur normal (×2-3 dans les zones avancées).
      team: makeTrainerTeam(zone, key, raidTeamSize(base, zone), masteryLevel, zoneDiffCap(zone)),
    });
    usedKeys.push(key);
  }

  // Combined enemy team (all trainers' Pokémon)
  const combinedTeam = raidTrainers.flatMap(rt => rt.team);

  // Combined reward + rep (sum of all trainers, x1.5)
  const totalReward = raidTrainers.reduce((s, rt) => {
    return [s[0] + rt.trainer.reward[0], s[1] + rt.trainer.reward[1]];
  }, [0, 0]).map(v => Math.round(v * 1.5));
  const totalRep = Math.round(raidTrainers.reduce((s, rt) => s + rt.trainer.rep, 0) * 1.5);
  const maxDiff = Math.max(...raidTrainers.map(rt => rt.trainer.diff));

  return {
    type: 'raid',
    raidTrainers,
    trainerKey: raidTrainers[0].key,
    trainer: {
      ...raidTrainers[0].trainer,
      fr: `[RAID] (${numTrainers} dresseurs)`,
      en: `[RAID] (${numTrainers} trainers)`,
      sprite: raidTrainers[0].trainer?.sprite || raidTrainers[0].key,
      diff: maxDiff + 1,
      reward: totalReward,
      rep: totalRep,
    },
    team: combinedTeam,
    isRaid: true,
  };
}

// ── Encounter tracking helper ─────────────────────────────────
function _trackSpawnEncounter(spawn) {
  if (!spawn) return;
  const state = globalThis.state;
  if (!state.encounterStats) state.encounterStats = { bySpecies: {}, byTrainer: {} };
  if (!state.encounterStats.bySpecies) state.encounterStats.bySpecies = {};
  if (!state.encounterStats.byTrainer) state.encounterStats.byTrainer = {};
  if (spawn.type === 'pokemon' && spawn.species_en) {
    state.encounterStats.bySpecies[spawn.species_en] = (state.encounterStats.bySpecies[spawn.species_en] || 0) + 1;
  } else if (spawn.type === 'trainer' && spawn.trainerKey) {
    state.encounterStats.byTrainer[spawn.trainerKey] = (state.encounterStats.byTrainer[spawn.trainerKey] || 0) + 1;
  }
}

// Les dresseurs et raids portent le palier auquel ils ont été générés : la prime de
// difficulté (applyCombatResult) suit ce palier, pas celui sélectionné au moment du combat.
function spawnInZone(zoneId) {
  const spawn = _spawnInZoneAtCurrentTier(zoneId);
  if (spawn && (spawn.type === 'trainer' || spawn.type === 'raid')) {
    spawn.difficultyTier = getZoneDifficulty(zoneId);
  }
  return spawn;
}

function _spawnInZoneAtCurrentTier(zoneId) {
  cleanExpiredZoneActivities(); // purge les événements expirés avant de spawner
  const state = globalThis.state;
  const zone = ZONE_BY_ID[zoneId];
  if (!zone) return null;
  const zState = initZone(zoneId);
  const isDegraded = isZoneDegraded(zoneId);
  const isChestBoosted = globalThis.isBoostActive('chestBoost');
  const r = Math.random();

  // ── Bonus de niveau de zone (v2) ─────────────────────────────
  // Récompenses uniquement — jamais la difficulté.
  const lvlBonuses  = globalThis.getZoneLevelBonuses?.(zoneId) || {};
  const shinyBonus  = lvlBonuses.shinyBonus  || 0;   // additif sur rollShiny
  const rareBonus   = lvlBonuses.rareChance  || 0;   // additif sur rarePoolChance
  const moneyMult   = 1 + (lvlBonuses.moneyMult || 0); // multiplicateur revenus
  // spawnRate bonus appliqué via backgroundZoneTimers (interval recalculé à chaque tick)

  // ── Contexte spawn transmis à makePokemon ────────────────────
  const spawnCtx = { shinyBonus };

  // Niveau de difficulté : mastery ou tier sélectionné manuellement
  const mastery = getZoneDifficulty(zoneId);
  const diffScaling = ZONE_DIFFICULTY_SCALING[mastery] || ZONE_DIFFICULTY_SCALING[1];

  // DEGRADED MODE: rep dropped below zone threshold — combat only (no pokemon, no chests, no events)
  if (isDegraded) {
    if (zone.trainers.length > 0) {
      const trainerKey = globalThis.pick(zone.trainers);
      const trainer = TRAINER_TYPES[trainerKey];
      if (trainer) return { type: 'trainer', trainerKey, trainer, team: makeTrainerTeam(zone, trainerKey, undefined, mastery) };
    }
    return null;
  }

  // 1. Treasure chest (5% base, 25% during chest event)
  const chestChance = isChestBoosted ? 0.25 : 0.05;
  if (r < chestChance) {
    return { type: 'chest' };
  }

  // Si un event est actif → spawn limité (pokemon/trainer simple seulement, pas d'elite ni raid)
  const eventLocked = getZoneActivityMode(zoneId) === 'event';

  // 2. Special event — exclusif : ne peut spawner que si la zone est idle
  const canEvent = mastery >= 1;
  if (canEvent && r < chestChance + 0.08 && getZoneActivityMode(zoneId) === 'idle') {
    const eligible = getEligibleSpecialEvents(zoneId);
    if (eligible.length > 0) {
      const event = globalThis.pick(eligible);
      // Marquer la zone comme en événement AVANT de retourner
      setZoneActivity(zoneId, 'event', { eventId: event.id, expiresAt: Date.now() + 60000 });
      // Événement combat (trainerKey) : le PNJ est rendu comme fixture permanente
      // (renderEventTrainerInWindow, piloté par zoneActivity) et ne doit PAS
      // passer par le pipeline de spawn à TTL court (zoneSpawns/tickZoneSpawn) —
      // sinon il pourrait despawn avant que le joueur ne le remarque.
      if (event.trainerKey) return null;
      return { type: 'event', event };
    }
  }

  // 3. Elite trainer (maîtrise >= 2, i.e. 10+ victoires dans la zone). C'est la maîtrise
  // débloquée qui ouvre les élites ; le palier joué n'en règle que la force.
  if (!eventLocked && getZoneMastery(zoneId) >= 2 && zone.eliteTrainer && r < chestChance + 0.13) {
    const trainerKey = zone.eliteTrainer;
    const trainer = TRAINER_TYPES[trainerKey];
    if (trainer) {
      // Élite : équipe plus grande, meilleures récompenses, au plus un cran au-dessus des
      // dresseurs de la zone (eliteTeamSpec) ; le palier choisi s'applique en plus.
      const { team, eliteDiff } = makeEliteTeam(zone, trainer, diffScaling);
      const eliteTrainer = {
        ...trainer,
        fr: '⭐ ' + trainer.fr,
        en: '⭐ ' + trainer.en,
        diff: eliteDiff,
        reward: [trainer.reward[0] * 3, trainer.reward[1] * 3],
        rep: trainer.rep * 2,
      };
      return { type: 'trainer', trainerKey, trainer: eliteTrainer, team, elite: true };
    }
  }

  // 4. Raid — 2+ agents (ou boss+agent) dans la zone + bonus de chance selon mastery
  const zoneAgentCount = state.agents.filter(a => a.assignedZone === zoneId).length;
  const bossHere = state.gang.bossZone === zoneId;
  const canRaid = (zoneAgentCount >= 2 || (zoneAgentCount >= 1 && bossHere)) && zone.trainers.length > 0;
  // Mastery augmente la probabilité de raid : base 10%, +6% mastery 2, +15% mastery 3
  const raidThreshold = 0.30 + 0.10 + diffScaling.raidChanceBonus;
  if (!eventLocked && canRaid && r < raidThreshold) {
    return makeRaidSpawn(zone, zoneId, mastery);
  }

  // 5. Normal trainer (20% base — mastery augmente légèrement la pression via les raids, pas ici)
  if (r < 0.30 && zone.trainers.length > 0) {
    const trainerKey = globalThis.pick(zone.trainers);
    const trainer = TRAINER_TYPES[trainerKey];
    const team = makeTrainerTeam(zone, trainerKey, undefined, mastery);
    const _ts = { type: 'trainer', trainerKey, trainer, team };
    _trackSpawnEncounter(_ts);
    return _ts;
  }

  // 5. City zones — extra trainer chance (no fallback to combat-only, pokemon can also spawn)
  if (zone.type === 'city' && r < 0.55 && zone.trainers.length > 0) {
    const trainerKey = globalThis.pick(zone.trainers);
    const trainer = TRAINER_TYPES[trainerKey];
    if (trainer) {
      const _ts = { type: 'trainer', trainerKey, trainer, team: makeTrainerTeam(zone, trainerKey, undefined, mastery) };
      _trackSpawnEncounter(_ts);
      return _ts;
    }
  }

  // 6. Pokemon spawn — Rare Scope triples chance of rare+ species
  let speciesEN;
  // Bébés Pokémon (babyOnly:true) : jamais en spawn sauvage — œuf uniquement
  const _spawnPool = zone.pool.filter(en => !SPECIES_BY_EN[en]?.babyOnly);
  if (_spawnPool.length === 0) return null; // pool vide après filtrage
  const _spawnRarePool = zone.rarePool
    ? zone.rarePool.filter(e => !SPECIES_BY_EN[typeof e === 'string' ? e : e.en]?.babyOnly)
    : null;
  // Safari rarePool: 10% base + rareBonus (zone level), 30% avec rarescope
  const rarePoolBase  = globalThis.isBoostActive('rarescope') ? 0.30 : 0.10;
  const rarePoolChance = _spawnRarePool?.length ? Math.min(0.60, rarePoolBase + rareBonus) : 0;
  if (_spawnRarePool?.length && Math.random() < rarePoolChance) {
    speciesEN = globalThis.weightedPick(_spawnRarePool);
  } else if (globalThis.isBoostActive('rarescope') && Math.random() < 0.5) {
    const filteredRare = _spawnPool.filter(en => {
      const sp = SPECIES_BY_EN[en];
      return sp && (sp.rarity === 'rare' || sp.rarity === 'very_rare');
    });
    speciesEN = filteredRare.length > 0 ? globalThis.pick(filteredRare) : globalThis.pick(_spawnPool);
  } else {
    // Poids par rareté — rareBonus augmente le poids des espèces rare/very_rare
    const rareMult = 1 + rareBonus * 4; // +5% rareChance → poids rares ×1.2 environ
    const _legCount    = _spawnPool.filter(en => SPECIES_BY_EN[en]?.rarity === 'legendary').length;
    const _nonLegTotal = _spawnPool.reduce((s, en) => {
      const r = SPECIES_BY_EN[en]?.rarity;
      const baseW = RARITY_SPAWN_WEIGHT[r] ?? 5;
      const w = (r === 'rare' || r === 'very_rare') ? baseW * rareMult : baseW;
      return r === 'legendary' ? s : s + w;
    }, 0);
    const _legendaryW  = _legCount > 0 && _nonLegTotal > 0
      ? (_nonLegTotal / 99) / _legCount
      : 1;
    const poolWithWeights = _spawnPool.map(en => {
      const rarity = SPECIES_BY_EN[en]?.rarity;
      const baseW  = RARITY_SPAWN_WEIGHT[rarity] ?? 5;
      const w = rarity === 'legendary'
        ? _legendaryW
        : (rarity === 'rare' || rarity === 'very_rare') ? baseW * rareMult : baseW;
      return { en, w };
    });
    const totalW = poolWithWeights.reduce((s, x) => s + x.w, 0);
    let roll = Math.random() * totalW;
    speciesEN = poolWithWeights[poolWithWeights.length - 1].en;
    for (const x of poolWithWeights) {
      roll -= x.w;
      if (roll <= 0) { speciesEN = x.en; break; }
    }
  }
  const _pokemonSpawn = { type: 'pokemon', species_en: speciesEN, spawnCtx };
  _trackSpawnEncounter(_pokemonSpawn);
  return _pokemonSpawn;
}

// ── Chest loot resolution ─────────────────────────────────────
function rollChestLoot(zoneId, passive = false, context = {}) {
  context = resolveSimulationContext(context);
  const state = globalThis.state;
  const totalWeight = CHEST_LOOT.reduce((s, l) => s + l.weight, 0);
  let roll = Math.random() * totalWeight;
  let loot = CHEST_LOOT[0];
  for (const l of CHEST_LOOT) {
    roll -= l.weight;
    if (roll <= 0) { loot = l; break; }
  }
  const zone = ZONE_BY_ID[zoneId];
  const name = state.lang === 'en' ? (loot.en || loot.fr) : loot.fr;
  globalThis.addZoneXP?.(zoneId, 'chest', { silent: !!context.silent }); // XP de zone v2

  switch (loot.type) {
    case 'money': {
      const amount = globalThis.randInt(loot.qty[0], loot.qty[1]);
      if (passive) {
        const zs = initZone(zoneId);
        zs.pendingIncome = (zs.pendingIncome || 0) + amount;
      } else {
        state.gang.money += amount;
        EventBus.emit(EVENTS.MONEY_CHANGED, { delta: amount, newTotal: state.gang.money });
      }
      state.stats.totalMoneyEarned += amount;
      return { msg: `📦 ${amount}₽`, type: 'gold', delta: { money: amount } };
    }
    case 'rare_pokemon': {
      if (zone && zone.pool) {
        const rarePool = zone.pool.filter(en => {
          const sp = SPECIES_BY_EN[en];
          return sp && sp.rarity !== 'common';
        });
        const speciesEN = rarePool.length > 0 ? globalThis.pick(rarePool) : globalThis.pick(zone.pool);
        const ballVisual = state.activeBall || 'pokeball';
        const pokemon = globalThis.makePokemon(speciesEN, zoneId, ballVisual);
        if (pokemon) {
          pokemon.potential = Math.max(pokemon.potential, 3); // guaranteed 3+ stars
          pokemon.stats = globalThis.calculateStats(pokemon);
          state.pokemons.push(pokemon); _dirty();
          EventBus.emit(EVENTS.POKEMON_CAPTURED, { pokemon, zoneId, source: 'chest' });
          state.stats.totalCaught++;
          globalThis.registerPokedexCapture(state, pokemon);
          if (pokemon.shiny) state.stats.shinyCaught++;
          globalThis._unlockFabricBg?.(pokemon.dex, pokemon.shiny);
          const pName = globalThis.speciesName(pokemon.species_en);
          const stars = '★'.repeat(pokemon.potential);
          return { msg: `📦 ${pName} ${stars}${pokemon.shiny ? ' ✨' : ''}!`, type: 'gold', delta: { capture: pokemon } };
        }
      }
      // Fallback
      state.gang.money += 1000;
      EventBus.emit(EVENTS.MONEY_CHANGED, { delta: 1000, newTotal: state.gang.money });
      return { msg: `📦 1000₽`, type: 'gold', delta: { money: 1000 } };
    }
    case 'item': {
      state.inventory[loot.itemId] = (state.inventory[loot.itemId] || 0) + loot.qty;
      // Premier objet consommable jamais obtenu : le transfuge explique à
      // quoi ça sert avant que ça dorme dans l'inventaire sans être compris.
      if (!context.silent) setTimeout(() => globalThis.maybeShowItemsIntro?.(), 300);
      return { msg: `📦 ${loot.qty}x ${name}`, type: 'gold', delta: { items: { [loot.itemId]: loot.qty } } };
    }
    case 'event': {
      // Trigger a random event
      const eligible = getEligibleSpecialEvents(zoneId);
      if (eligible.length > 0 && zone) {
        const event = globalThis.pick(eligible);
        const delta = activateEvent(zoneId, event, context);
        return { msg: `📦 ${state.lang === 'en' ? (event.en || event.fr) : event.fr}`, type: 'gold', delta };
      }
      state.gang.money += 2000;
      EventBus.emit(EVENTS.MONEY_CHANGED, { delta: 2000, newTotal: state.gang.money });
      return { msg: `📦 2000₽`, type: 'gold', delta: { money: 2000 } };
    }
    default:
      state.gang.money += 500;
      EventBus.emit(EVENTS.MONEY_CHANGED, { delta: 500, newTotal: state.gang.money });
      return { msg: `📦 500₽`, type: 'success', delta: { money: 500 } };
  }
}

// ── Event activation/resolution ───────────────────────────────
function activateEvent(zoneId, event, context = {}) {
  context = resolveSimulationContext(context);
  const state = globalThis.state;
  const reward = event.reward;
  const label = state.lang === 'en' ? (event.en || event.fr) : event.fr;
  state.stats.eventsCompleted++;

  // Collect all reward messages before notifying once
  const parts = [];
  const delta = { money: 0, items: {}, capture: null };

  if (reward.shinyBoost) {
    state.activeBoosts.aura = Math.max(state.activeBoosts.aura || 0, Date.now() + reward.shinyBoost);
    parts.push('✨ Aura Shiny');
  }
  if (reward.chestBoost) {
    state.activeBoosts.chestBoost = Math.max(state.activeBoosts.chestBoost || 0, Date.now() + reward.chestBoost);
    parts.push(_t('📦 Coffres boostés', '📦 Boosted chests'));
  }
  if (reward.rareBoost) {
    state.activeBoosts.rarescope = Math.max(state.activeBoosts.rarescope || 0, Date.now() + reward.rareBoost);
    parts.push(_t('🔭 Rares boostés', '🔭 Boosted rare spawns'));
  }
  if (reward.money) {
    const amount = globalThis.randInt(reward.money[0], reward.money[1]);
    state.gang.money += amount;
    state.stats.totalMoneyEarned += amount;
    EventBus.emit(EVENTS.MONEY_CHANGED, { delta: amount, newTotal: state.gang.money });
    delta.money += amount;
    parts.push(`+${amount.toLocaleString()}₽`);
  }
  if (reward.rep) {
    state.gang.reputation += reward.rep;
    EventBus.emit(EVENTS.REP_CHANGED, { delta: reward.rep, newTotal: state.gang.reputation });
  }
  if (reward.xpBonus) {
    // Grant XP to all pokemon in zone agents
    for (const agent of state.agents) {
      if (agent.assignedZone === zoneId) {
        globalThis.grantAgentXP(agent, reward.xpBonus, context);
        for (const pkId of agent.team) {
          const p = globalThis.pokemonById?.(pkId) ?? state.pokemons.find(pk => pk.id === pkId);
          if (p) globalThis.levelUpPokemon(p, reward.xpBonus, { autoPick: !!context.silent, ...context });
        }
      }
    }
  }

  if (reward.pokemonGift) {
    const sp = SPECIES_BY_EN[reward.pokemonGift];
    if (sp) {
      const p = globalThis.makePokemon(reward.pokemonGift, zoneId, 'pokeball');
      if (p) {
        p.level = Math.max(p.level, 20);
        p.stats = globalThis.calculateStats(p);
        state.pokemons.push(p); _dirty();
        EventBus.emit(EVENTS.POKEMON_CAPTURED, { pokemon: p, zoneId, source: 'event' });
        delta.capture = p;
        parts.push(_t(
          `${globalThis.speciesName(reward.pokemonGift)} rejoint le gang !`,
          `${globalThis.speciesName(reward.pokemonGift)} joined the gang!`,
        ));
      }
    }
  }
  if (reward.eggGift) {
    const species_en = globalThis.pick(reward.eggGift);
    const sp = SPECIES_BY_EN[species_en];
    if (sp) {
      const potential = Math.random() < 0.2 ? 3 : 2;
      const shiny = Math.random() < EVENT_EGG_GIFT_SHINY_RATE;
      state.eggs.push({ id: globalThis.uid(), species_en, hatchAt: null, incubating: false, potential, shiny, gifted: true });
      globalThis.tryAutoIncubate(context);
      parts.push(_t('🥚 Un œuf mystérieux est apparu…', '🥚 A mysterious egg appeared…'));
    }
  }
  if (reward.itemGift) {
    const itemId = reward.itemGift;
    if (state.inventory[itemId] !== undefined) {
      state.inventory[itemId] = (state.inventory[itemId] || 0) + 1;
    } else {
      state.inventory[itemId] = 1;
    }
    // Notify quest modules via EventBus (fan-out) + legacy single-handler
    EventBus.emit(EVENTS.ITEM_RECEIVED, { itemId, qty: 1 });
    globalThis.onItemGiftReceived?.(itemId);
    delta.items[itemId] = (delta.items[itemId] || 0) + 1;
    const itemLabel = {
      meteore:           '☄️ Météore',
      silver_wing:       "🪶 Argent'Aile",
      rainbow_wing:      "🌈 Arcenci'Aile",
      cristal_bete:      '💎 Cristal Bête',
      rapport_sylphe:    '📂 Rapport Sylphe',
      plume_sacree:      '🪶 Plume Sacrée',
      fragment_temporel: '💎 Fragment Temporel',
      onde_distorsion:   '👁️ Onde Distorsion',
      cristal_lac:       '💙 Cristal du Lac',
    }[itemId] ?? itemId;
    parts.push(_t(`${itemLabel} récupéré !`, `${itemLabel} obtained!`));
  }

  // Single notification for the whole event
  const suffix = parts.length > 0 ? ` — ${parts.join(' · ')}` : '';
  if (!context.silent) _notify(`${event.icon} ${label}${suffix}`, 'gold');

  // Événements sans combat : résolus instantanément → zone repasse idle
  // Événements avec combat : setZoneActivity déjà fait dans spawnInZone au moment du spawn,
  // la zone reste 'event' jusqu'à la victoire ou l'expiration TTL
  if (!event.trainerKey) {
    clearZoneActivity(zoneId);
  }
  requestSimulationSave(_save, context);
  return delta;
}

// ── Zone Investment ───────────────────────────────────────────
function investInZone(zoneId) {
  const state = globalThis.state;
  const zone = ZONE_BY_ID[zoneId];
  if (!zone) return false;
  const zState = initZone(zoneId);
  if (zState.invested) return false;
  const cost = zone.investCost || 0;
  if (state.gang.money < cost) {
    _notify(_t('Pas assez d\'argent !', 'Not enough money!'));
    globalThis.SFX.play('error');
    return false;
  }
  // Need minimum team power in zone
  const minPower = zone.rep * 10;
  let zonePower = 0;
  for (const agent of state.agents) {
    if (agent.assignedZone === zoneId) {
      zonePower += globalThis.getAgentCombatPower(agent);
    }
  }
  if (zonePower < minPower && minPower > 0) {
    _notify(_t(
      `Puissance insuffisante ! (${zonePower}/${minPower}) Assignez des agents avec des Pokémon.`,
      `Not enough power! (${zonePower}/${minPower}) Assign agents with Pokémon.`,
    ));
    globalThis.SFX.play('error');
    return false;
  }
  state.gang.money -= cost;
  EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -cost, newTotal: state.gang.money });
  state.stats.totalMoneySpent += cost;
  zState.unlocked = true;  // persistent: zone stays accessible even if rep drops later
  zState.invested = true;
  zState.investPower = zonePower;
  _notify(_t(
    '🏴 Zone investie ! Événements & élites débloqués.',
    '🏴 Zone invested! Events & elites unlocked.',
  ), 'gold');
  _save();
  return true;
}

function tryCapture(zoneId, speciesEN, bonusPotential = 0, spawnCtx = {}) {
  const state = globalThis.state;
  const BALLS = globalThis.BALLS;
  // Capture toujours possible — activeBall n'est qu'un skin cosmétique.
  const visualBall = state.activeBall || 'pokeball'; // skin affiché dans l'historique
  const pokemon = globalThis.makePokemon(speciesEN, zoneId, visualBall, spawnCtx);
  if (!pokemon) return null;
  if (bonusPotential > 0) pokemon.potential = Math.min(5, pokemon.potential + bonusPotential);
  state.pokemons.push(pokemon); _dirty();
  // Émetteur UNIQUE pour toute capture passant par ici — chemin joueur comme
  // chemin agent. L'appelant décrit son contexte via spawnCtx plutôt que de
  // réémettre de son côté : agentCaptureVisibleSpawn le faisait, et chaque
  // capture d'agent partait donc en double (analytics faussé, mais aussi
  // progression de missions et compteur de déblocage d'onglets comptés deux
  // fois pour une seule prise).
  EventBus.emit(EVENTS.POKEMON_CAPTURED, {
    pokemon,
    zoneId,
    spawnCtx,
    agentId: spawnCtx?.capturedByAgentId ?? null,
    source: spawnCtx?.captureSource ?? (spawnCtx?.onboarding ? 'onboarding' : 'manual'),
  });
  state.stats.totalCaught++;
  // Zone captures counter
  if (zoneId && state.zones[zoneId]) state.zones[zoneId].captures = (state.zones[zoneId].captures || 0) + 1;
  // Pokedex
  globalThis.registerPokedexCapture(state, pokemon);
  if (pokemon.shiny) state.stats.shinyCaught++;
  // Fabric BG unlock
  globalThis._unlockFabricBg?.(pokemon.dex, pokemon.shiny);
  const name = globalThis.speciesName(pokemon.species_en);
  const stars = '★'.repeat(pokemon.potential) + '☆'.repeat(5 - pokemon.potential);
  const shinyTag = pokemon.shiny ? ' ✨SHINY✨' : '';
  if (pokemon.shiny) {
    _notify(`${name} ${stars}${shinyTag}`, 'gold', 'capture');
    setTimeout(() => globalThis.showShinyPopup?.(pokemon.species_en), 200);
  } else {
    _notify(`${name} ${stars}`, pokemon.potential >= 4 ? 'gold' : 'success', 'capture');
  }
  globalThis.addLog(globalThis.t('catch_success', { name }) + ` [${stars}]`);
  // Feed event — skip si un agent gère son propre feed event (évite les doublons)
  if (!globalThis._agentCaptureCtx) {
    const zoneDef = ZONE_BY_ID?.[zoneId];
    const zoneName = (zoneDef ? (state.lang === 'en' ? (zoneDef.en || zoneDef.fr) : zoneDef.fr) : null) || zoneId || '?';
    const ballDef = BALLS[visualBall];
    const ballName = (ballDef ? (state.lang === 'en' ? (ballDef.en || ballDef.fr) : ballDef.fr) : null) || visualBall;
    globalThis.pushFeedEvent({
      category: 'capture',
      title: `${name}${pokemon.shiny ? ' ✨' : ''} — ${stars}`,
      detail: `${zoneName} · ${ballName}`,
      win: true,
      species_en: pokemon.species_en,
      level: pokemon.level,
      potential: pokemon.potential,
      shiny: pokemon.shiny,
      byAgent: null,
      zone: zoneName,
      ball: ballName,
    });
  }
  // SFX
  globalThis.SFX.play('capture', pokemon.potential, pokemon.shiny);
  _save();
  return pokemon;
}

// Type-coverage multiplier: bonus/malus (0.7–1.4) based on how well the player's
// pokemon moves match up against the enemy team's types.
// Puissance d'un Pokémon dresseur avec la formule pondérée de référence.
// Miroir de _computePC dans zoneCombat.js — utilise les mêmes constantes.
function _trainerPokemonPC(pokemon) {
  if (!pokemon?.stats) return 0;
  const s = pokemon.stats;
  const raw = (s.atk ?? 0) * POWER_W_ATK
            + (s.def ?? 0) * POWER_W_DEF
            + (s.spd ?? 0) * POWER_W_SPD;
  return raw <= POWER_SOFT_CAP
    ? raw
    : POWER_SOFT_CAP + (raw - POWER_SOFT_CAP) * POWER_SOFT_RATE;
}

function _typeCoverageMult(playerPks, enemyPks) {
  const getEff = globalThis.getTypeEffectiveness;
  if (!getEff || typeof MOVES_DATA === 'undefined') return 1;
  const enemyTypes = enemyPks.flatMap(ep => SPECIES_BY_EN[ep.species_en]?.types || ['Normal']);
  if (enemyTypes.length === 0) return 1;
  let total = 0, count = 0;
  for (const pk of playerPks) {
    const sp = SPECIES_BY_EN[pk.species_en];
    const dmgMoves = (pk.moves || []).filter(m => (MOVES_DATA[m]?.basePower || 0) > 0);
    if (dmgMoves.length === 0) { total += 1; count++; continue; }
    let best = 0;
    for (const m of dmgMoves) {
      const mType = MOVES_DATA[m].type;
      const stab = (sp?.types || []).includes(mType) ? 1.5 : 1;
      const avgEff = enemyTypes.reduce((s, et) => s + getEff(mType, [et]), 0) / enemyTypes.length;
      const mult = avgEff * stab;
      if (mult > best) best = mult;
    }
    total += best;
    count++;
  }
  const raw = count > 0 ? total / count : 1;
  return Math.min(1.4, Math.max(0.7, raw));
}

// ── Qui peut perdre de la réputation sur une défaite ─────────────
// `initiatedBy` (posé par chaque point d'entrée de combat) décide, de façon
// explicite plutôt que par accident de chemin d'appel :
//   'player'    combat lancé par le joueur (dresseur, raid, arène, PNJ d'événement) → -5
//   'agent'     combat automatique d'un Agent (zone ouverte, fermée, rattrapage hors ligne) → 0
//   'boss-auto' combat automatique du Boss posté dans une zone → 0
//   autre / absent (système, simulation)                                              → 0
// Un Agent qui perd paie déjà par ses compteurs de défaites, son énergie, la prison
// et le temps perdu ; l'automatisation ne doit jamais éroder la progression globale
// (et donc faire repasser une zone sous son seuil de réputation).
const REP_LOSS_INITIATORS = new Set(['player']);

function canLoseReputation(initiatedBy) {
  return REP_LOSS_INITIATORS.has(initiatedBy);
}

// Rep par combat : +1 dresseur normal / +10 spécial (arène, Elite 4, persos d'histoire) /
// -5 en cas de défaite d'un combat lancé par le joueur, 0 pour les autres (cf. ci-dessus).
function getCombatRepGain(trainerKey, win, initiatedBy = 'player') {
  if (!win) return canLoseReputation(initiatedBy) ? -5 : 0;
  return globalThis.SPECIAL_TRAINER_KEYS.has(trainerKey) ? 10 : 1;
}

function resolveCombat(playerTeamIds, trainerData) {
  const state = globalThis.state;
  const playerPower = globalThis.getTeamPower(playerTeamIds);
  let enemyPower = 0;
  for (const t of trainerData.team) {
    enemyPower += _trainerPokemonPC(t);
  }
  const playerPks = playerTeamIds.map(id => globalThis.pokemonById?.(id) ?? state.pokemons.find(pk => pk.id === id)).filter(Boolean);
  const covMult = _typeCoverageMult(playerPks, trainerData.team);
  const pRoll = playerPower * covMult * (0.8 + Math.random() * 0.4);
  const eRoll = enemyPower * (0.8 + Math.random() * 0.4);
  const win = pRoll >= eRoll;
  const reward = win ? Math.min(globalThis.MAX_COMBAT_REWARD, globalThis.randInt(trainerData.trainer.reward[0], trainerData.trainer.reward[1])) : 0;
  const repGain = getCombatRepGain(trainerData.trainerKey || trainerData.trainer?.sprite, win);
  return { win, playerPower, enemyPower, reward, repGain };
}

function applyCombatResult(result, playerTeamIds, trainerData, context = {}) {
  context = resolveSimulationContext(context);
  const state = globalThis.state;
  state.stats.totalFights++;
  // Mark zone as permanently unlocked (persists even if rep drops later)
  if (trainerData.zoneId && state.zones[trainerData.zoneId]) {
    state.zones[trainerData.zoneId].unlocked = true;
  }
  if (result.win && result.reward >= 0) {
    state.stats.totalFightsWon++;
    // Progression des bounty contracts du marché noir : tier ≥ 'hard' compte
    if (result.tier && ['hard','elite','extreme','impossible'].includes(result.tier.id)) {
      state.bountyProgress = state.bountyProgress || {};
      for (const listing of (state.blackMarketBulletin?.listings || [])) {
        if (listing.type === 'trainer_bounty' && !listing.completed) {
          state.bountyProgress[listing.id] = (state.bountyProgress[listing.id] || 0) + 1;
        }
      }
    }
    if (result.reward > 0) {
      // Appliquer le multiplicateur de revenus du niveau de zone
      const _lvlBonuses = globalThis.getZoneLevelBonuses?.(trainerData.zoneId) || {};
      const _moneyMult  = 1 + (_lvlBonuses.moneyMult || 0);
      // Appliquer le multiplicateur de tier de difficulté
      const _tierMult = result.tier?.rewardMult ?? 1;
      // Prime du palier de difficulté choisi, figée à l'apparition du dresseur : changer de
      // palier après coup ne peut ni gonfler ni retirer la récompense.
      const _diffMult = ZONE_DIFFICULTY_SCALING[trainerData.difficultyTier]?.rewardMult ?? 1;
      const _finalReward = Math.round(result.reward * _moneyMult * _tierMult * _diffMult);
      const zs = initZone(trainerData.zoneId);
      zs.pendingIncome = (zs.pendingIncome || 0) + _finalReward;
      result = { ...result, reward: _finalReward }; // mise à jour pour le log
    }
    // Bonus rep proportionnel au tier (pour challenges difficiles)
    if (result.tier?.rewardMult && result.tier.rewardMult > 1 && result.repGain) {
      result = { ...result, repGain: Math.round(result.repGain * result.tier.rewardMult) };
    }
    state.stats.totalMoneyEarned += result.reward;
    // Rep sur toutes les victoires (spécial = +10, normal = +1)
    if (result.repGain > 0) {
      const prevRep = state.gang.reputation;
      state.gang.reputation += result.repGain;
      EventBus.emit(EVENTS.REP_CHANGED, { delta: result.repGain, newTotal: state.gang.reputation });
      checkForNewlyUnlockedZones(prevRep, { silent: !!context.silent });
    }
    if (ROCKET_TRAINER_KEYS.has(trainerData.trainerKey)) {
      state.stats.rocketDefeated = (state.stats.rocketDefeated || 0) + 1;
      if (isJohtoZone(trainerData.zoneId)) {
        state.stats.rocketDefeatedJohto = (state.stats.rocketDefeatedJohto || 0) + 1;
        // Auto-award Johto Rocket passes
        const johtoRockets = state.stats.rocketDefeatedJohto;
        if (johtoRockets >= 50 && !state.purchases.rocket_hq_keycard) {
          state.purchases.rocket_hq_keycard = true;
          if (!context.silent) {
            _notify('🔑 Badge QG Rocket obtenu ! Le QG Rocket d\'Acajou est accessible.', 'gold');
            setTimeout(() => globalThis.renderZonesTab?.(), 300);
          }
        }
        if (johtoRockets >= 100 && !state.purchases.rocket_uniform) {
          state.purchases.rocket_uniform = true;
          if (!context.silent) {
            _notify('👔 Uniforme Rocket obtenu ! La Tour Radio de Doublonville est accessible.', 'gold');
            setTimeout(() => globalThis.renderZonesTab?.(), 300);
          }
        }
      }
    }
    if (trainerData.trainerKey === 'blue') {
      state.stats.blueDefeated = (state.stats.blueDefeated || 0) + 1;
    }
    // Mark gym as defeated when its leader is beaten
    const combatZone = ZONE_BY_ID[trainerData.zoneId];
    if (combatZone?.gymLeader && trainerData.trainerKey === combatZone.gymLeader) {
      const zs = initZone(trainerData.zoneId);
      const wasDefeated = zs.gymDefeated;
      zs.gymDefeated = true;
      if (!wasDefeated) {
        if (!context.silent) _notify(`🏆 ${combatZone.fr} — Champion vaincu ! La voie est libre.`, 'gold');
        // Déclenche la vérification de nouvelles zones débloquées par la séquence
        if (!context.silent) setTimeout(() => checkForNewlyUnlockedZones(state.gang.reputation - 0.001), 600);
        // Vérifie si l'offre Johto doit être déclenchée (après la victoire au Plateau Indigo)
        if (trainerData.zoneId === 'indigo_plateau') {
          if (!context.silent) setTimeout(() => globalThis.checkJohtoUnlock?.(), 2500);
          // Darkrai Nightmare — pour les nouveaux joueurs (cinématique non vue)
          if (!context.silent) setTimeout(() => globalThis.triggerDarkraiOnLeagueVictory?.(), 4000);
        }
        // Ligue Johto — vérifier si Hoenn se débloque
        if (trainerData.zoneId === 'indigo_johto') {
          if (!context.silent) setTimeout(() => globalThis.checkHoennUnlock?.(), 3000);
        }
        // Ligue Hoenn — vérifier si Sinnoh se débloque + quêtes légendaires
        if (trainerData.zoneId === 'ever_grande_hoenn') {
          if (!context.silent) {
            setTimeout(() => globalThis.checkSinnohUnlock?.(), 3000);
            setTimeout(() => globalThis.checkDeoxysMissionUnlock?.(), 5000);
          }
        }
        // Ligue Johto — déclencher les quêtes Groudon/Kyogre si Hoenn déjà débloqué
        if (trainerData.zoneId === 'indigo_johto') {
          if (!context.silent) {
            setTimeout(() => globalThis.checkLegendaryMissionsUnlock?.(), 4500);
            setTimeout(() => globalThis.checkJohtoMissionsUnlock?.(), 3500);
          }
        }
        // Ligue Indigo (Kanto) — déclencher quêtes Kanto après victoire
        if (trainerData.zoneId === 'indigo_plateau') {
          if (!context.silent) setTimeout(() => globalThis.checkKantoMissionsUnlock?.(), 3500);
        }
        // Ligue Sinnoh — déclencher quêtes légendaires Sinnoh
        if (trainerData.zoneId === 'pokemon_league_sinnoh') {
          if (!context.silent) setTimeout(() => globalThis.checkSinnohMissionsUnlock?.(), 3500);
        }
      }
      if (trainerData.isGymRaid) {
        zs.gymRaidLastFight = Date.now();
      }
    }
    // XP to team (gyms give bonus XP)
    const zone = ZONE_BY_ID[trainerData.zoneId];
    const gymBonus = (zone?.type === 'city' && zone?.xpBonus) ? zone.xpBonus : 1;
    const xpEach = Math.round((10 + trainerData.trainer.diff * 5) * gymBonus * 0.75);
    for (const id of playerTeamIds) {
      const p = globalThis.pokemonById?.(id) ?? state.pokemons.find(pk => pk.id === id);
      if (p) {
        globalThis.levelUpPokemon(p, xpEach, { autoPick: !!context.silent, ...context });
        if (p.history) p.history.push({ type: 'combat', ts: Date.now(), won: true });
      }
    }
  } else {
    // Filet de sécurité : même si un appelant passe un repGain négatif, seul un
    // combat lancé par le joueur peut réellement retirer de la réputation.
    const repLoss = canLoseReputation(trainerData.initiatedBy) ? Math.min(0, result.repGain || 0) : 0;
    if (repLoss !== 0) {
      const prevRep = state.gang.reputation;
      state.gang.reputation = Math.max(0, prevRep + repLoss);
      EventBus.emit(EVENTS.REP_CHANGED, { delta: state.gang.reputation - prevRep, newTotal: state.gang.reputation });
    }
    for (const id of playerTeamIds) {
      const p = globalThis.pokemonById?.(id) ?? state.pokemons.find(pk => pk.id === id);
      if (p) {
        if (p.history) p.history.push({ type: 'combat', ts: Date.now(), won: false });
      }
    }
  }
  if (result.win) {
    EventBus.emit(EVENTS.COMBAT_WON, {
      zoneId: trainerData.zoneId,
      trainerKey: trainerData.trainerKey,
      elite: !!trainerData.elite,
      mode: trainerData.combatMode || 'system',
      initiatedBy: trainerData.initiatedBy || 'system',
    });
  } else {
    EventBus.emit(EVENTS.COMBAT_LOST, {
      zoneId: trainerData.zoneId,
      trainerKey: trainerData.trainerKey,
      mode: trainerData.combatMode || 'system',
      initiatedBy: trainerData.initiatedBy || 'system',
    });
  }
  requestSimulationSave(_save, context);
}

// ── Zone unlock detection ──────────────────────────────────────
function checkForNewlyUnlockedZones(prevRep, { silent = false } = {}) {
  const state = globalThis.state;
  const newZones = ZONES.filter(z => {
    if (!z.rep || z.rep === 0) return false;
    if (z.unlockItem && !state.purchases?.[z.unlockItem]) return false;
    // Cities require previous city to be defeated (any region gym order)
    if (z.type === 'city') {
      const allOrders = [
        globalThis.SINNOH_GYM_ORDER,
        globalThis.HOENN_GYM_ORDER,
        globalThis.JOHTO_GYM_ORDER,
        globalThis.GYM_ORDER,
      ];
      for (const order of allOrders) {
        if (!order) continue;
        const idx = order.indexOf(z.id);
        if (idx < 0) continue;
        if (idx > 0) {
          const prevId = order[idx - 1];
          if (!state.zones[prevId]?.gymDefeated) return false;
        }
        break;
      }
    }
    return prevRep < z.rep && state.gang.reputation >= z.rep;
  });
  if (!silent) {
    newZones.forEach((zone, i) => {
      setTimeout(() => showZoneUnlockPopup(zone), 400 + i * 300);
    });
  }

  // ── Déclencher les checks de quêtes légendaires quand la rep franchit leurs seuils ──
  // Ces checks ne sont appelés qu'au boot + après certains combats élites.
  // On les relance ici pour couvrir les gains de rep mid-session (missions, combats...).
  const _rep = state.gang.reputation;

  // Kanto : Zapdos 700 · Artikodin 800 · Sulfura 950
  if (!silent && [700, 800, 950].some(t => prevRep < t && _rep >= t)) {
    setTimeout(() => globalThis.checkKantoMissionsUnlock?.(), 500);
  }
  // Johto : Bêtes Sacrées 800 · Lugia + Ho-Oh 1000
  if (!silent && [800, 1000].some(t => prevRep < t && _rep >= t)) {
    setTimeout(() => globalThis.checkJohtoMissionsUnlock?.(), 600);
  }
  // Hoenn : Groudon + Kyogre 2500 (nécessite aussi hoennUnlocked)
  if (!silent && prevRep < 2500 && _rep >= 2500) {
    setTimeout(() => globalThis.checkLegendaryMissionsUnlock?.(), 650);
  }
  // Sinnoh : Trio du Lac 4200 · Team Galaxie 4500
  if (!silent && [4200, 4500].some(t => prevRep < t && _rep >= t)) {
    setTimeout(() => globalThis.checkSinnohMissionsUnlock?.(), 700);
  }
}

let _zoneUnlockQueue = [];
let _zoneUnlockActive = false;

function showZoneUnlockPopup(zone) {
  _zoneUnlockQueue.push(zone);
  if (!_zoneUnlockActive) _processZoneUnlockQueue();
}

function _processZoneUnlockQueue() {
  const state = globalThis.state;
  if (_zoneUnlockQueue.length === 0) { _zoneUnlockActive = false; return; }
  _zoneUnlockActive = true;
  const zone = _zoneUnlockQueue.shift();
  const popup = document.getElementById('zoneUnlockPopup');
  const nameEl = document.getElementById('zoneUnlockName');
  const repEl  = document.getElementById('zoneUnlockRep');
  if (!popup || !nameEl) return;
  nameEl.textContent = state.lang === 'en' ? (zone.en || zone.fr) : zone.fr;
  if (repEl) repEl.textContent = _t(`Réputation requise : ${zone.rep}`, `Required reputation: ${zone.rep}`);
  popup._zoneId = zone.id;
  popup.classList.add('show');
}

// ── Gym Raid (manual + auto) ──────────────────────────────────
function triggerGymRaid(zoneId, isAuto) {
  const state = globalThis.state;
  const zone = ZONE_BY_ID[zoneId];
  if (!zone || !zone.gymLeader) return false;
  const zs = initZone(zoneId);
  const raidCooldownMs = 5 * 60 * 1000;
  if (Date.now() - (zs.gymRaidLastFight || 0) < raidCooldownMs) {
    if (!isAuto) _notify(_t('⏳ Raid d\'arène en cooldown !', '⏳ Gym raid is on cooldown!'), 'error');
    return false;
  }
  if ((zs.combatsWon || 0) < 10) {
    if (!isAuto) _notify(_t('⚔ Remportez 10 combats d\'abord !', '⚔ Win 10 battles first!'), 'error');
    return false;
  }
  // Auto requires at least 1 manual win
  if (isAuto && !zs.gymDefeated) return false;

  // Build the gym leader's team
  const trainerKey = zone.gymLeader;
  const trainer = TRAINER_TYPES[trainerKey];
  if (!trainer) return false;

  const eliteDiff = trainer.diff + 3;
  const teamSize = 3;
  const team = [];
  for (let i = 0; i < teamSize; i++) {
    const sp = globalThis.pick(zone.pool);
    const level = globalThis.randInt(15 + eliteDiff * 5, 25 + eliteDiff * 7);
    team.push({ species_en: sp, level, stats: globalThis.calculateStats({ species_en: sp, level, nature: 'hardy', potential: 4 }) });
  }
  const raidTrainer = {
    ...trainer,
    fr: `⚔ ${trainer.fr} (Champion)`,
    en: `⚔ ${trainer.en} (Leader)`,
    diff: eliteDiff,
    reward: [trainer.reward[0] * 5, trainer.reward[1] * 5],
    rep: trainer.rep * 3,
  };

  if (isAuto) {
    zs.gymRaidLastFight = Date.now();
    _save();
    // Auto-fight via agent power + boss (si assigné à la zone)
    const raidAgents = state.agents.filter(a => a.assignedZone === zoneId);
    let agentPower = raidAgents.reduce((s, a) => s + globalThis.getAgentCombatPower(a), 0);
    const playerPks = raidAgents.flatMap(a => a.team.map(id => globalThis.pokemonById?.(id) ?? state.pokemons.find(pk => pk.id === id)).filter(Boolean));
    // Inclure le boss s'il est physiquement dans la zone
    if (state.gang?.bossZone === zoneId) {
      const bossTeamIds = (state.gang?.bossTeam || []).filter(Boolean);
      const bossPow = bossTeamIds.reduce((s, id) => {
        const p = state.pokemons?.find(pk => pk.id === id);
        return s + (p ? (globalThis.getPokemonPower?.(p) ?? 0) : 0);
      }, 0);
      agentPower += bossPow;
      playerPks.push(...bossTeamIds.map(id => state.pokemons?.find(pk => pk.id === id)).filter(Boolean));
    }
    const GYM_RAID_MULT = 1.45; // même que TRAINER_TYPE_MULTIPLIERS.gymRaid dans zoneCombat.js
    let enemyPower = 0;
    for (const t of team) enemyPower += _trainerPokemonPC(t);
    enemyPower = Math.round(enemyPower * GYM_RAID_MULT);
    const covMult = _typeCoverageMult(playerPks, team);
    const win = agentPower * covMult * (0.8 + Math.random() * 0.4) >= enemyPower * (0.8 + Math.random() * 0.4);
    if (win) {
      const reward = Math.min(globalThis.MAX_COMBAT_REWARD, globalThis.randInt(raidTrainer.reward[0], raidTrainer.reward[1]));
      zs.pendingIncome = (zs.pendingIncome || 0) + reward;
      state.gang.reputation += raidTrainer.rep;
      EventBus.emit(EVENTS.REP_CHANGED, { delta: raidTrainer.rep, newTotal: state.gang.reputation });
      state.stats.totalMoneyEarned += reward;
      state.stats.totalFights++;
      state.stats.totalFightsWon++;
      zs.combatsWon = (zs.combatsWon || 0) + 1;
      checkZoneTierUnlock(zoneId);
      zs.gymDefeated = true;
      const zoneName = state.lang === 'en' ? (zone.en || zone.fr) : zone.fr;
      _notify(_t(`🏆 RAID AUTO — ${zoneName} vaincu ! +${reward}₽`, `🏆 AUTO RAID — ${zoneName} defeated! +${reward}₽`), 'gold');
      globalThis.addBattleLogEntry({ ts: Date.now(), zoneName: `[RAID] ${zoneName}`, win: true,
        reward, repGain: raidTrainer.rep, lines: [_t(`Raid auto réussi contre ${trainerKey}`, `Auto raid won against ${trainerKey}`)], trainerKey, isAgent: true });
    } else {
      state.stats.totalFights++;
      const zoneName = state.lang === 'en' ? (zone.en || zone.fr) : zone.fr;
      _notify(_t(`❌ Raid auto échoué — ${zoneName}`, `❌ Auto raid failed — ${zoneName}`), 'error');
    }
    _save();
    _topBar();
    return win;
  }

  // Manual raid → open combat popup
  const opened = globalThis.openCombatPopup(zoneId, { type: 'trainer', trainerKey, trainer: raidTrainer, team, isGymRaid: true });
  if (!opened) {
    // Autre combat en cours, boss non montable… sans message le bouton semblait mort.
    _notify(_t('Un combat est déjà en cours — réessaie dans un instant.', 'A battle is already under way — try again in a moment.'), 'error');
    return false;
  }
  zs.gymRaidLastFight = Date.now();
  _save();
  return true;
}

// ── Background zone simulation ─────────────────────────────────
// ── Modèle actif / pausé ──────────────────────────────────────────
// Une zone est ACTIVE si : le joueur l'a ouverte OU ≥1 agent y est assigné.
// Sinon, elle est PAUSÉE : aucun calcul, aucun timer.
//
// Un seul dict "zoneTimers" remplace les anciens zoneSpawnTimers + backgroundZoneTimers.
// À chaque tick le callback décide du mode selon openZones :
//   • zone ouverte → tickZoneSpawn   (spawns visuels)
//   • zone fermée  → resolveBackgroundSpawnForZone  (résolution silencieuse)

function isZoneActive(zoneId) {
  const openZones = globalThis.openZones;
  const state     = globalThis.state;
  return openZones?.has(zoneId) || state.agents.some(a => a.assignedZone === zoneId);
}

// ── Background-suppression (Chantier 4) ──────────────────────────────────────
// Quand le tab passe en arrière-plan, on enregistre `hiddenSince` par zone
// et on ne fait RIEN dans le setInterval (zéro CPU background).
// Au retour du tab on batch-rattrape les ticks manqués, puis on redémarre
// normalement.
//
// Cap : 500 ticks par zone pour éviter un freeze à la reprise.
// Les absences > cap sont compensées par offlineCatchup.js (pension/XP/training).
const _ZONE_CATCHUP_CAP  = 500;
const _zoneHiddenSince   = new Map(); // zoneId → timestamp

// Apparitions supplémentaires par tick : bonus de vitesse du niveau de zone (+5 % → +50 %) et
// boosts Leurre (×2) / Super Leurre (×3). Un bonus fractionnaire se tire au sort à chaque tick,
// sans toucher à l'intervalle du minuteur (les boosts démarrent et expirent en cours de route).
function _extraSpawnTicks(zoneId) {
  const bonuses = globalThis.getZoneLevelBonuses?.(zoneId) || {};
  const lure = globalThis.isBoostActive?.('superlure') ? 2 : globalThis.isBoostActive?.('lure') ? 1 : 0;
  const extra = (bonuses.spawnRate || 0) + lure;
  return Math.floor(extra) + (Math.random() < extra % 1 ? 1 : 0);
}

function startActiveZone(zoneId) {
  const zoneTimers = globalThis.zoneTimers;
  if (zoneTimers[zoneId]) return; // déjà actif
  const zone = ZONE_BY_ID[zoneId];
  if (!zone || !zone.spawnRate) return;
  const interval = Math.round(1000 / zone.spawnRate);
  zoneTimers[zoneId] = setInterval(() => {
    if (document.hidden) {
      // Mémoriser le premier tick hidden, puis ne rien faire
      if (!_zoneHiddenSince.has(zoneId)) _zoneHiddenSince.set(zoneId, Date.now());
      return;
    }
    // Tab visible — effacer la marque hidden (le catchup est géré par visibilitychange)
    _zoneHiddenSince.delete(zoneId);

    const ticks = 1 + _extraSpawnTicks(zoneId);
    for (let i = 0; i < ticks; i++) {
      if (globalThis.openZones?.has(zoneId)) {
        globalThis.tickZoneSpawn?.(zoneId);                  // mode visuel
      } else {
        globalThis.resolveBackgroundSpawnForZone?.(zoneId);  // mode silencieux
      }
    }
  }, interval);
}

function stopActiveZone(zoneId) {
  const zoneTimers = globalThis.zoneTimers;
  if (zoneTimers[zoneId]) {
    clearInterval(zoneTimers[zoneId]);
    delete zoneTimers[zoneId];
  }
  _zoneHiddenSince.delete(zoneId);
}

// Délai de grâce 5 s avant de pauser — évite l'arrêt/redémarrage du timer
// quand le joueur ferme et rouvre rapidement une zone.
function pauseZoneIfIdle(zoneId) {
  setTimeout(() => {
    if (!isZoneActive(zoneId)) stopActiveZone(zoneId);
  }, 5000);
}

// Recalcule quels timers sont nécessaires (appelé au boot + assign/unassign agent)
function syncActiveZones() {
  const state    = globalThis.state;
  const openZones = globalThis.openZones;
  if (!openZones) return;
  // Démarrer les timers manquants
  for (const zoneId of openZones) startActiveZone(zoneId);
  for (const a of state.agents) { if (a.assignedZone) startActiveZone(a.assignedZone); }
  // Arrêter les timers orphelins (zone ni ouverte ni avec agent)
  const zoneTimers = globalThis.zoneTimers;
  for (const zoneId of Object.keys(zoneTimers)) {
    if (!isZoneActive(zoneId)) stopActiveZone(zoneId);
  }
}

// ── Rattrapage zones au retour du tab ─────────────────────────────────────────
// Déclenché par le handler visibilitychange ci-dessous.
async function _catchupHiddenZones({ metrics, simulationContext = null } = {}) {
  const now       = Date.now();
  const jobs = [];
  for (const [zoneId, hiddenSince] of [..._zoneHiddenSince.entries()]) {
    _zoneHiddenSince.delete(zoneId);

    // Les zones ouvertes (visuelles) ne nécessitent pas de résolution silencieuse
    if (globalThis.openZones?.has(zoneId)) continue;

    const zone = ZONE_BY_ID[zoneId];
    if (!zone || !zone.spawnRate) continue;

    const interval    = Math.round(1000 / zone.spawnRate);
    const elapsed     = now - hiddenSince;
    const speed       = 1 + (globalThis.getZoneLevelBonuses?.(zoneId)?.spawnRate || 0);
    const missedTicks = Math.min(Math.floor(elapsed / interval * speed), _ZONE_CATCHUP_CAP);
    if (missedTicks > 0) jobs.push({ zoneId, ticks: missedTicks });
  }
  const context = simulationContext || createSimulationContext({ metrics });
  return runOfflineCatchupBatch({
    jobs,
    resolveTick: zoneId => withSimulationContext(
      context,
      () => globalThis.resolveBackgroundSpawnForZone?.(zoneId, context) ?? false,
    ),
  });
}

// Exposé pour l'orchestrateur offlineReport.js
globalThis._catchupHiddenZones = _catchupHiddenZones;

// ── Pause / Resume total — zéro CPU en background ────────────────────────────
// Appelé par offlineReport.js à chaque visibilitychange.
// Sur masquage : snapshot hiddenSince + clear tous les setInterval.
// Sur retour   : offlineReport rattrape d'abord les ticks manqués par chunks,
// puis syncActiveZones() relance exactement les timers nécessaires.

function _pauseAllZoneTimers() {
  const now        = Date.now();
  const zoneTimers = globalThis.zoneTimers;
  if (!zoneTimers) return;
  for (const zoneId of Object.keys(zoneTimers)) {
    // N'écraser que si on n'a pas encore de marque (cas où _onVisibilityChange
    // est appelé plusieurs fois de suite, ou race avec un tick in-flight)
    if (!_zoneHiddenSince.has(zoneId)) _zoneHiddenSince.set(zoneId, now);
    clearInterval(zoneTimers[zoneId]);
    delete zoneTimers[zoneId];
  }
}

function _resumeAllZoneTimers() {
  // syncActiveZones relit openZones + agents et (re)démarre exactement
  // les timers nécessaires — rien de plus.
  syncActiveZones();
}

function _prepareOfflineCatchupForDev(absentMs, zoneIds = null) {
  const wanted = zoneIds ? new Set(zoneIds) : null;
  const now = Date.now();
  const assigned = globalThis.state?.agents?.map(agent => agent.assignedZone).filter(Boolean) || [];
  const activeZoneIds = new Set(assigned);
  for (const zoneId of activeZoneIds) {
    if (wanted && !wanted.has(zoneId)) continue;
    if (globalThis.openZones?.has(zoneId)) continue;
    _zoneHiddenSince.set(zoneId, now - Math.max(0, absentMs || 0));
  }
  return [..._zoneHiddenSince.keys()];
}

globalThis._pauseAllZoneTimers  = _pauseAllZoneTimers;
globalThis._resumeAllZoneTimers = _resumeAllZoneTimers;

// Aliases de compatibilité (appelés depuis app.js wrappers, gardés temporairement)
const startBackgroundZone = startActiveZone;
const stopBackgroundZone  = stopActiveZone;
const syncBackgroundZones = syncActiveZones;

Object.assign(globalThis, {
  // Zone activity (état exclusif par zone)
  zoneActivity,
  getZoneActivityMode,
  getEligibleSpecialEvents, // lu par la planche de données (tools/build-zone-sheet.mjs)
  setZoneActivity,
  clearZoneActivity,
  cleanExpiredZoneActivities,
  // Zone system pure logic
  _zsys_initZone:                     initZone,
  _zsys_isZoneUnlocked:               isZoneUnlocked,
  _zsys_isZoneDegraded:               isZoneDegraded,
  _zsys_getZoneMastery:               getZoneMastery,
  _zsys_getZoneDifficulty:            getZoneDifficulty,
  _zsys_getZoneAgentSlots:            getZoneAgentSlots,
  _zsys_makeTrainerTeam:              makeTrainerTeam,
  _zsys_makeRaidSpawn:                makeRaidSpawn,
  _zsys_spawnInZone:                  spawnInZone,
  _zsys_rollChestLoot:                rollChestLoot,
  _zsys_activateEvent:                activateEvent,
  _zsys_investInZone:                 investInZone,
  _zsys_tryCapture:                   tryCapture,
  _zsys_getCombatRepGain:             getCombatRepGain,
  _zsys_canLoseReputation:            canLoseReputation,
  _zsys_resolveCombat:                resolveCombat,
  _zsys_applyCombatResult:            applyCombatResult,
  _zsys_checkForNewlyUnlockedZones:   checkForNewlyUnlockedZones,
  _zsys_showZoneUnlockPopup:          showZoneUnlockPopup,
  _zsys_processZoneUnlockQueue:       _processZoneUnlockQueue,
  _zsys_triggerGymRaid:               triggerGymRaid,
  // Unified active/paused zone timer (accès via préfixe _zsys_ — évite les conflits avec wrappers app.js)
  _zsys_isZoneActive:                 isZoneActive,
  _zsys_startActiveZone:              startActiveZone,
  _zsys_stopActiveZone:               stopActiveZone,
  _zsys_pauseZoneIfIdle:              pauseZoneIfIdle,
  _zsys_syncActiveZones:              syncActiveZones,
  // Aliases de compatibilité
  _zsys_startBackgroundZone:          startActiveZone,
  _zsys_stopBackgroundZone:           stopActiveZone,
  _zsys_syncBackgroundZones:          syncActiveZones,
  // Pause/resume globaux (utilisés par offlineReport.js)
  _zsys_pauseAllZoneTimers:           _pauseAllZoneTimers,
  _zsys_resumeAllZoneTimers:          _resumeAllZoneTimers,
  _zsys_prepareOfflineCatchupForDev:  _prepareOfflineCatchupForDev,
  ZONE_DIFFICULTY_SCALING,
  // Palier de difficulté (choix du joueur) — cf. getZoneDifficulty
  setZoneDifficulty,
  describeZoneTiers,
  checkZoneTierUnlock,
  trainerLevelRange,
  eliteTeamSpec,
  zoneDiffCap,
  raidTeamSize,
  makeEliteTeam,
  MASTERY_WINS,
  TIER_ROMAN,
});

export {};
