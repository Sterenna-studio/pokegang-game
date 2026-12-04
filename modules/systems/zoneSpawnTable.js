'use strict';

// Planche de données des zones : taux de spawn, pools, dresseurs, élites et raids par zone ET par palier.
//
// Module PUR (aucun accès au DOM ni à globalThis) : tout ce qui vient du jeu lui est injecté
// (cf. tools/build-zone-sheet.mjs). Il reproduit les règles de modules/systems/zoneSystem.js
// (spawnInZone) sous forme de probabilités exactes plutôt que de tirages. Les constantes
// ci-dessous DOIVENT rester alignées sur zoneSystem.js ; tools/test-zone-spawn-table.mjs le
// vérifie en balayant le vrai spawnInZone, donc une dérive fait échouer le test.

export const SPAWN_BANDS = Object.freeze({
  chest: 0.05,          // coffre
  chestBoosted: 0.25,   // coffre pendant l'événement Coffres
  event: 0.08,          // largeur de la bande « événement » (zone au repos uniquement)
  elite: 0.13,          // borne haute (depuis 0) de la bande « élite », maîtrise ≥ 2
  raidBase: 0.40,       // borne haute du raid, + raidChanceBonus du palier
  trainer: 0.30,        // dresseur ordinaire
  city: 0.55,           // villes : dresseur supplémentaire
});

export const POKEMON_SPAWN = Object.freeze({
  rarityWeights: Object.freeze({ common: 10, uncommon: 5, rare: 2, very_rare: 1 }),
  unknownRarityWeight: 5,
  legendaryShare: 1 / 99,       // part visée des légendaires dans un pool (≈ 1 %)
  rarePoolBase: 0.10,           // zones à rarePool (Safari…)
  rarePoolRarescope: 0.30,      // avec le Rarescope
  rarePoolCap: 0.60,
  rarescopeRareShare: 0.5,      // Rarescope : 1 spawn sur 2 force une espèce rare/very_rare du pool
});

const round = (v, digits = 6) => Math.round(v * 10 ** digits) / 10 ** digits;

/**
 * Part de chaque catégorie de spawn pour UN tirage uniforme r ∈ [0,1).
 * Les règles s'évaluent dans l'ordre et se consomment : une règle ne prend que la tranche
 * de r que les précédentes n'ont pas déjà prise (chaque test est `r < borne`).
 */
export function spawnCategoryOdds({
  chestBoosted = false,
  eventAvailable = false,   // ≥ 1 événement actif éligible dans la zone (et zone au repos)
  eliteUnlocked = false,    // maîtrise ≥ 2 (10 victoires dans la zone)
  hasEliteTrainer = false,
  raidEnabled = false,      // ≥ 2 agents dans la zone (ou 1 agent + le Boss)
  raidChanceBonus = 0,
  trainerCount = 0,
  isCity = false,
} = {}) {
  const chest = chestBoosted ? SPAWN_BANDS.chestBoosted : SPAWN_BANDS.chest;
  const shares = { chest, event: 0, elite: 0, raid: 0, trainer: 0, cityTrainer: 0, pokemon: 0 };
  let consumed = chest;
  const take = (key, bound) => {
    shares[key] = Math.max(0, bound - consumed);
    consumed = Math.max(consumed, bound);
  };
  if (eventAvailable) take('event', chest + SPAWN_BANDS.event);
  if (eliteUnlocked && hasEliteTrainer) take('elite', chest + SPAWN_BANDS.elite);
  if (raidEnabled && trainerCount > 0) take('raid', SPAWN_BANDS.raidBase + raidChanceBonus);
  if (trainerCount > 0) take('trainer', SPAWN_BANDS.trainer);
  if (isCity && trainerCount > 0) take('cityTrainer', SPAWN_BANDS.city);
  shares.pokemon = Math.max(0, 1 - consumed);
  for (const key of Object.keys(shares)) shares[key] = round(shares[key]);
  return shares;
}

/**
 * Probabilité de chaque espèce, sachant qu'un spawn de Pokémon a eu lieu.
 * `rareBonus` : bonus de niveau de zone (rareChance) ; `rarescope` : boost Rarescope actif.
 */
export function speciesSpawnOdds(zone, speciesByEn, { rareBonus = 0, rarescope = false } = {}) {
  const babyOnly = en => !!speciesByEn[en]?.babyOnly;
  const pool = (zone.pool || []).filter(en => !babyOnly(en));
  const rarePool = zone.rarePool
    ? zone.rarePool.filter(e => !babyOnly(typeof e === 'string' ? e : e.en))
    : null;
  if (pool.length === 0) return { rarePoolChance: 0, species: [] };

  const rarityOf = en => speciesByEn[en]?.rarity;
  const W = POKEMON_SPAWN.rarityWeights;
  const baseWeight = rarity => W[rarity] ?? POKEMON_SPAWN.unknownRarityWeight;
  const isRareTier = rarity => rarity === 'rare' || rarity === 'very_rare';

  const rarePoolChance = rarePool?.length
    ? Math.min(POKEMON_SPAWN.rarePoolCap, (rarescope ? POKEMON_SPAWN.rarePoolRarescope : POKEMON_SPAWN.rarePoolBase) + rareBonus)
    : 0;

  const out = new Map();
  const add = (en, probability, source) => {
    if (!(probability > 0)) return;
    const row = out.get(en) || { en, rarity: rarityOf(en) ?? null, probability: 0, fromPool: 0, fromRarePool: 0 };
    row.probability += probability;
    row[source] += probability;
    out.set(en, row);
  };

  // Branche 1 : rarePool pondérée par `w`.
  if (rarePoolChance > 0) {
    const total = rarePool.reduce((s, e) => s + (e.w ?? 0), 0);
    for (const e of rarePool) add(e.en, rarePoolChance * (e.w ?? 0) / total, 'fromRarePool');
  }
  const rest = 1 - rarePoolChance;

  // Branche 2 : Rarescope — une espèce rare/very_rare du pool, tirée uniformément (sinon tout le pool).
  let weightedShare = rest;
  if (rarescope) {
    const rareOnes = pool.filter(en => isRareTier(rarityOf(en)));
    const targets = rareOnes.length ? rareOnes : pool;
    const share = rest * POKEMON_SPAWN.rarescopeRareShare;
    for (const en of targets) add(en, share / targets.length, 'fromPool');
    weightedShare = rest - share;
  }

  // Branche 3 : pondération par rareté. rareMult majore les rare/very_rare ; les légendaires
  // se partagent ~1 % du total hors légendaires.
  const rareMult = 1 + rareBonus * 4;
  const legendaries = pool.filter(en => rarityOf(en) === 'legendary');
  const weightOf = en => {
    const rarity = rarityOf(en);
    return isRareTier(rarity) ? baseWeight(rarity) * rareMult : baseWeight(rarity);
  };
  const nonLegTotal = pool.reduce((s, en) => (rarityOf(en) === 'legendary' ? s : s + weightOf(en)), 0);
  const legendaryWeight = legendaries.length > 0 && nonLegTotal > 0
    ? (nonLegTotal / 99) / legendaries.length
    : 1;
  const weights = pool.map(en => ({ en, w: rarityOf(en) === 'legendary' ? legendaryWeight : weightOf(en) }));
  const totalW = weights.reduce((s, x) => s + x.w, 0);
  for (const { en, w } of weights) add(en, weightedShare * w / totalW, 'fromPool');

  const species = [...out.values()]
    .map(r => ({ ...r, probability: round(r.probability), fromPool: round(r.fromPool), fromRarePool: round(r.fromRarePool) }))
    .sort((a, b) => b.probability - a.probability || a.en.localeCompare(b.en));
  return { rarePoolChance: round(rarePoolChance), species };
}

const avg = ([lo, hi]) => (lo + hi) / 2;
const scaleRange = ([lo, hi], mult) => [Math.round(lo * mult), Math.round(hi * mult)];

/**
 * Construit la planche complète. `env` (tout est injecté, rien n'est lu en global) :
 *   zones             [{ zone, region }] — zones de toutes les régions
 *   regions           REGIONS_CONFIG (nom + échelle de bonus shiny par niveau)
 *   speciesByEn, trainerTypes, scaling (ZONE_DIFFICULTY_SCALING)
 *   helpers           { trainerLevelRange, eliteTeamSpec, zoneDiffCap, raidTeamSize, clamp }
 *   masteryWins       ZONE_MASTERY_WINS
 *   eventsFor(zone)   événements ACTIFS qui peuvent survenir dans cette zone
 *   shiny             { base, aura, charmMult, zoneBonusCap }
 *   zoneLevelBonuses  ZONE_LEVEL_BONUSES
 *   gameVersion
 */
export function buildSpawnSheet(env) {
  const { speciesByEn, trainerTypes, scaling, helpers, masteryWins } = env;
  const tiers = Object.keys(scaling).map(Number).sort((a, b) => a - b);

  const trainerRow = (key, zone, tier) => {
    const t = trainerTypes[key];
    if (!t) return null;
    const s = scaling[tier];
    const [levelMin, levelMax] = helpers.trainerLevelRange(t.diff, zone, s);
    const reward = scaleRange(t.reward, s.rewardMult);
    return {
      key, fr: t.fr, en: t.en, diff: t.diff,
      teamSize: helpers.clamp(t.diff, 1, 3),
      level: [levelMin, levelMax],
      potential: Math.min(5, 2 + s.potentialBoost),
      reward, rewardAvg: Math.round(avg(reward)),
      rep: t.rep,
    };
  };

  const eliteRow = (zone, tier) => {
    const t = trainerTypes[zone.eliteTrainer];
    if (!t) return null;
    const s = scaling[tier];
    const spec = helpers.eliteTeamSpec(zone, t, s);
    const reward = scaleRange([t.reward[0] * 3, t.reward[1] * 3], s.rewardMult);
    return {
      key: zone.eliteTrainer, fr: t.fr, en: t.en, diff: spec.eliteDiff,
      teamSize: spec.teamSize, level: [spec.levelMin, spec.levelMax], potential: spec.potential,
      reward, rewardAvg: Math.round(avg(reward)), rep: t.rep * 2,
    };
  };

  const raidRow = (zone, tier) => {
    if (!zone.trainers?.length) return null;
    const s = scaling[tier];
    const cap = helpers.zoneDiffCap(zone);
    // Un raid tire 3 emplacements : 2 dresseurs de la zone + l'élite (ou 3 × l'élite si 1 seul type).
    const keys = zone.trainers.length >= 2
      ? [...zone.trainers, zone.eliteTrainer || zone.trainers[0]]
      : [zone.eliteTrainer || 'acetrainer'];
    const members = [...new Set(keys)].map(k => {
      const t = trainerTypes[k] ?? trainerTypes[zone.eliteTrainer || 'acetrainer'];
      const diff = Math.min(t.diff, cap);
      const [levelMin, levelMax] = helpers.trainerLevelRange(diff, zone, s);
      return { key: k, teamSize: helpers.raidTeamSize(t, zone), level: [levelMin, levelMax] };
    });
    return {
      trainers: s.tripleRaidChance > 0 ? '2–3 (3 forcé à ' + Math.round(s.tripleRaidChance * 100) + ' %)' : '2–3',
      tripleRaidChance: s.tripleRaidChance,
      members,
      potential: Math.min(5, 2 + s.potentialBoost),
      // Récompense et réputation = somme des membres × 1,5 (pas de multiplicateur de palier ici).
      note: 'récompense = Σ récompenses des membres × 1,5',
    };
  };

  const zones = env.zones.map(({ zone, region }) => {
    const trainerCount = zone.trainers?.length ?? 0;
    const events = env.eventsFor ? env.eventsFor(zone) : [];
    const spawns = zone.spawnRate > 0;
    const intervalMs = spawns ? Math.round(1000 / zone.spawnRate) : null;
    const base = { chestBoosted: false, eventAvailable: events.length > 0, hasEliteTrainer: !!zone.eliteTrainer, trainerCount, isCity: zone.type === 'city' };
    // early : réputation sous le seuil du premier événement ; standard : événements actifs ;
    // elite : + maîtrise ≥ 2 ; raid : + ≥ 2 agents dans la zone.
    const scenarios = {
      early: { eventAvailable: false },
      standard: {},
      elite: { eliteUnlocked: true },
      raid: { eliteUnlocked: true, raidEnabled: true },
    };

    const tierData = {};
    for (const tier of tiers) {
      const s = scaling[tier];
      const categories = {};
      if (spawns) {
        for (const [name, extra] of Object.entries(scenarios)) {
          categories[name] = spawnCategoryOdds({ ...base, ...extra, raidChanceBonus: s.raidChanceBonus });
        }
      }
      tierData[tier] = {
        scaling: { ...s },
        categories,
        trainers: (zone.trainers || []).map(k => trainerRow(k, zone, tier)).filter(Boolean),
        elite: eliteRow(zone, tier),
        raid: raidRow(zone, tier),
      };
    }

    const species = zone.pool?.length
      ? {
        normal: speciesSpawnOdds(zone, speciesByEn),
        rarescope: speciesSpawnOdds(zone, speciesByEn, { rarescope: true }),
        atZoneLevel10: speciesSpawnOdds(zone, speciesByEn, { rareBonus: env.zoneLevelBonuses?.[10]?.rareChance ?? 0 }),
      }
      : null;

    return {
      id: zone.id, region, type: zone.type, fr: zone.fr, en: zone.en,
      rep: zone.rep ?? 0, investCost: zone.investCost ?? 0,
      spawnRate: zone.spawnRate ?? 0,
      intervalSec: spawns ? round(intervalMs / 1000, 2) : null,
      spawnsPerMin: spawns ? round(60000 / intervalMs, 2) : 0,
      trainerKeys: zone.trainers || [], eliteTrainer: zone.eliteTrainer ?? null,
      poolSize: zone.pool?.length ?? 0, rarePoolSize: zone.rarePool?.length ?? 0,
      events: events.map(e => ({ id: e.id, minRep: e.minRep ?? 0, trainerKey: e.trainerKey ?? null })),
      tiers: tierData,
      species,
    };
  });

  return {
    meta: { gameVersion: env.gameVersion ?? null, tiers, zoneCount: zones.length },
    constants: {
      spawnBands: { ...SPAWN_BANDS },
      pokemonSpawn: { ...POKEMON_SPAWN, rarityWeights: { ...POKEMON_SPAWN.rarityWeights } },
      tierScaling: Object.fromEntries(tiers.map(t => [t, { ...scaling[t] }])),
      masteryWins: [...masteryWins],
      shiny: { ...env.shiny },
      zoneLevelBonuses: env.zoneLevelBonuses ?? {},
      regionShinyBonus: Object.fromEntries((env.regions || []).map(r => [r.id, r.levelBonusScale?.shinyBonus ?? []])),
    },
    zones,
  };
}
