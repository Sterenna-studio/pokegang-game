// Planche de données des zones : exactitude face au VRAI spawnInZone, et fraîcheur des fichiers versionnés.
//
// La planche reproduit les règles de spawn sous forme de probabilités. Ce test les confronte au moteur :
//  - catégories (coffre / événement / élite / raid / dresseur / Pokémon) : balayage stratifié du tirage
//    de zoneSystem.spawnInZone — résultat exact à la résolution du balayage ;
//  - espèces : tirages à graine fixe, tolérance statistique ;
//  - fichiers versionnés (docs/balance-sheet, tools/zone-spawn-sheet.json) : identiques à une régénération.
// Run: node tools/test-zone-spawn-table.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { generateSheet } from './build-zone-sheet.mjs';
import { seededRandom } from './zone-test-env.mjs';
import { spawnCategoryOdds, speciesSpawnOdds, SPAWN_BANDS } from '../modules/systems/zoneSpawnTable.js';

const { sheet, files } = await generateSheet();
const g = globalThis;
const ZONE = Object.fromEntries(sheet.zones.map(z => [z.id, z]));

// ── 1. spawnCategoryOdds : arithmétique de base ──
{
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  const none = spawnCategoryOdds({});
  assert.deepEqual(none, { chest: 0.05, event: 0, elite: 0, raid: 0, trainer: 0, cityTrainer: 0, pokemon: 0.95 });
  const all = spawnCategoryOdds({ eventAvailable: true, eliteUnlocked: true, hasEliteTrainer: true, raidEnabled: true, raidChanceBonus: 0.18, trainerCount: 2, isCity: true });
  assert.ok(Math.abs(sum(all) - 1) < 1e-9, 'shares sum to 1');
  assert.equal(all.trainer, 0, 'an active raid band (40 %+) swallows the ordinary trainer band (30 %)');
  assert.equal(all.cityTrainer, 0, 'at tier III the raid band (58 %) also swallows the city band (55 %)');
  const city1 = spawnCategoryOdds({ trainerCount: 1, isCity: true, raidEnabled: true });
  assert.ok(Math.abs(city1.cityTrainer - (SPAWN_BANDS.city - SPAWN_BANDS.raidBase)) < 1e-9, 'tier I city keeps 15 % of ordinary trainers');
  assert.equal(spawnCategoryOdds({ trainerCount: 0, raidEnabled: true, eliteUnlocked: true, hasEliteTrainer: true }).raid, 0, 'no trainer type, no raid');
  assert.equal(spawnCategoryOdds({ chestBoosted: true }).chest, 0.25);
}

// ── 2. Invariants sur toute la planche ──
for (const z of sheet.zones) {
  if (z.spawnsPerMin > 0) {
    for (const t of sheet.meta.tiers) {
      for (const [name, shares] of Object.entries(z.tiers[t].categories)) {
        const total = Object.values(shares).reduce((a, b) => a + b, 0);
        assert.ok(Math.abs(total - 1) < 1e-5, `${z.id} tier ${t} ${name}: shares sum to ${total}`);
      }
    }
  }
  for (const key of ['normal', 'rarescope', 'atZoneLevel10']) {
    const data = z.species?.[key];
    if (!data) continue;
    const total = data.species.reduce((a, s) => a + s.probability, 0);
    assert.ok(Math.abs(total - 1) < 1e-4, `${z.id} species ${key} sum to ${total}`);
  }
}
assert.deepEqual(sheet.meta.tiers, [1, 2, 3]);
assert.equal(sheet.zones.length, new Set(sheet.zones.map(z => z.id)).size, 'zone ids are unique');
assert.ok(ZONE.route1.tiers[1].trainers.length > 0 && ZONE.route1.tiers[1].elite, 'Route 1 lists trainers and an elite');
assert.deepEqual(ZONE.route1.tiers[1].trainers[0].level, g.trainerLevelRange(1, g.ZONE_BY_ID.route1, g.ZONE_DIFFICULTY_SCALING[1]), 'levels come from the real trainerLevelRange');
assert.ok(ZONE.route1.events.length > 0 && ZONE.route1.events.every(e => e.minRep >= 0));

// ── 3. Catégories : balayage stratifié du vrai spawnInZone ──
const SWEEP = 2000;
function sweepCategories(zoneId, { reputation, wins = 0, tier = 1, agents = 0 }) {
  const z = g.ZONE_BY_ID[zoneId];
  g.state.gang.reputation = reputation;
  g._zsys_initZone(zoneId);
  g.state.zones[zoneId].combatsWon = wins;
  g.state.zones[zoneId].selectedTier = tier;
  g.state.agents = Array.from({ length: agents }, (_, i) => ({ id: `a${i}`, assignedZone: zoneId }));
  const rest = seededRandom(11);
  const counts = { chest: 0, event: 0, elite: 0, raid: 0, trainer: 0, pokemon: 0 };
  for (let i = 0; i < SWEEP; i++) {
    delete g.zoneActivity[zoneId]; // un événement précédent ne doit pas bloquer le suivant
    let first = true;
    const r = (i + 0.5) / SWEEP;
    Math.random = () => { if (first) { first = false; return r; } return rest(); };
    const spawn = g._zsys_spawnInZone(zoneId);
    if (spawn === null) counts.event++; // un événement-dresseur ne renvoie rien (rendu à part)
    else if (spawn.type === 'trainer') counts[spawn.elite ? 'elite' : 'trainer']++;
    else if (spawn.type === 'event') counts.event++;
    else counts[spawn.type]++;
  }
  Math.random = Math.random; // restauré ci-dessous
  return Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / SWEEP]));
}
const realRandom = Math.random;
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1 / SWEEP + 1e-9, `${label}: engine ${actual} vs sheet ${expected}`);
function compare(zoneId, scenario, tier, opts) {
  const real = sweepCategories(zoneId, { tier, ...opts });
  const sheetShares = ZONE[zoneId].tiers[tier].categories[scenario];
  for (const key of ['chest', 'event', 'elite', 'raid']) near(real[key], sheetShares[key], `${zoneId} T${tier} ${scenario} ${key}`);
  near(real.trainer, sheetShares.trainer + sheetShares.cityTrainer, `${zoneId} T${tier} ${scenario} trainer`);
  near(real.pokemon, sheetShares.pokemon, `${zoneId} T${tier} ${scenario} pokemon`);
}
try {
  const HIGH_REP = 1e9;
  // Début de partie : réputation sous le seuil du premier événement.
  compare('route1', 'early', 1, { reputation: 0 });
  compare('pallet_garden', 'early', 1, { reputation: 30 });
  // Événements actifs.
  for (const id of ['route1', 'pewter_gym', 'mt_moon', 'safari_zone']) compare(id, 'standard', 1, { reputation: HIGH_REP });
  // Élite (maîtrise ≥ 2) puis raid (≥ 2 agents), aux trois paliers.
  for (const id of ['route1', 'pewter_gym', 'mt_moon']) {
    for (const tier of [1, 2, 3]) {
      compare(id, 'elite', tier, { reputation: HIGH_REP, wins: 50 });
      compare(id, 'raid', tier, { reputation: HIGH_REP, wins: 50, agents: 2 });
    }
  }
  // Une zone sans dresseurs (onboarding) : coffre / événement / Pokémon seulement.
  compare('unknown_field', 'standard', 1, { reputation: HIGH_REP });
  // Une zone de Johto (événements propres à la région).
  const johto = sheet.zones.find(z => z.region === 'Johto' && z.spawnsPerMin > 0 && z.trainerKeys.length && z.eliteTrainer);
  compare(johto.id, 'raid', 2, { reputation: HIGH_REP, wins: 50, agents: 2 });
} finally {
  Math.random = realRandom;
}

// ── 4. Espèces : tirages à graine fixe contre speciesSpawnOdds ──
function sampleSpecies(zoneId, { rarescope = false, rareChance = 0 }, draws = 60000) {
  g.state.gang.reputation = 1e9;
  g._zsys_initZone(zoneId);
  g.state.agents = [];
  g.isBoostActive = key => rarescope && key === 'rarescope';
  g.getZoneLevelBonuses = () => (rareChance ? { rareChance } : {});
  const rng = seededRandom(7 + zoneId.length);
  const counts = {};
  let total = 0;
  for (let i = 0; i < draws; i++) {
    // Premier tirage = 0.99 : toujours la tranche « Pokémon » (au-delà de 0,55), puis tirages libres.
    let first = true;
    Math.random = () => { if (first) { first = false; return 0.99; } return rng(); };
    const spawn = g._zsys_spawnInZone(zoneId);
    if (spawn?.type !== 'pokemon') continue;
    counts[spawn.species_en] = (counts[spawn.species_en] || 0) + 1;
    total++;
  }
  return { counts, total };
}
try {
  const legendaryZone = sheet.zones.find(z => z.species?.normal.species.some(s => s.rarity === 'legendary'));
  const cases = [
    ['route1', { rarescope: false }, 'normal'],
    ['route1', { rarescope: true }, 'rarescope'],
    ['safari_zone', { rarescope: false }, 'normal'],
    ['safari_zone', { rarescope: true }, 'rarescope'],
    ['safari_zone', { rareChance: 0.4 }, 'atZoneLevel10'],
    [legendaryZone.id, { rarescope: false }, 'normal'],
  ];
  for (const [zoneId, opts, variant] of cases) {
    const { counts, total } = sampleSpecies(zoneId, opts);
    assert.ok(total > 50000, `${zoneId} ${variant}: enough Pokémon draws (${total})`);
    for (const s of ZONE[zoneId].species[variant].species) {
      const observed = (counts[s.en] || 0) / total;
      assert.ok(Math.abs(observed - s.probability) < 0.007, `${zoneId} ${variant} ${s.en}: engine ${observed.toFixed(4)} vs sheet ${s.probability}`);
    }
    // Rien d'inattendu côté moteur.
    const known = new Set(ZONE[zoneId].species[variant].species.map(s => s.en));
    for (const en of Object.keys(counts)) assert.ok(known.has(en), `${zoneId} ${variant}: engine spawned ${en}, absent from the sheet`);
  }
  // babyOnly : jamais dans la planche.
  const withBaby = Object.entries(g.SPECIES_BY_EN).filter(([, s]) => s.babyOnly).map(([en]) => en);
  for (const z of sheet.zones) for (const en of withBaby) assert.ok(!z.species?.normal.species.some(s => s.en === en), `${z.id}: babyOnly ${en} must not spawn`);
  // speciesSpawnOdds ne dépend d'aucun global : mêmes entrées, mêmes sorties.
  assert.deepEqual(speciesSpawnOdds(g.ZONE_BY_ID.route1, g.SPECIES_BY_EN), speciesSpawnOdds(g.ZONE_BY_ID.route1, g.SPECIES_BY_EN));
} finally {
  Math.random = realRandom;
}

// ── 5. Les fichiers versionnés sont ceux du code ──
const normalize = text => text.replace(/\r\n/g, '\n');
for (const [path, text] of Object.entries(files)) {
  const file = new URL(`../${path}`, import.meta.url);
  assert.ok(existsSync(file), `${path} is missing — run: node tools/build-zone-sheet.mjs`);
  assert.equal(normalize(readFileSync(file, 'utf8')), text, `${path} is stale — run: node tools/build-zone-sheet.mjs`);
}

console.log(`zone spawn table: ${sheet.zones.length} zones × ${sheet.meta.tiers.length} tiers match the engine; committed sheet is current`);
