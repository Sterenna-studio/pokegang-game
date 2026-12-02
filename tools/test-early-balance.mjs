// Courbe de difficulté du début de partie, chiffrée et déterministe (RNG à graine).
//
// Le retour d'un testeur (≈ 5 h de jeu, équipe Boss niv. 25) : « le palier suivant, ce
// sont des dresseurs niv. 40, je me fais one-shot ». Ce test imprime les niveaux et la
// puissance des adversaires de Route 1 (et des premières zones) palier par palier, et
// échoue si un futur changement recrée un mur du type niv. 25 → niv. 50.
//
// Run: node tools/test-early-balance.mjs
import assert from 'node:assert/strict';

import { loadZoneEnv, median, seededRandom } from './zone-test-env.mjs';

const env = await loadZoneEnv();
const g = globalThis;
const { ZONE_BY_ID, TRAINER_TYPES, pokemonPower } = env;
const SC = g.ZONE_DIFFICULTY_SCALING;
const SAMPLES = 400;

// Multiplicateurs de type de combat (modules/systems/zoneCombat.js) : l'élite pèse ×1,2, le raid ×1,35.
const ELITE_MULT = 1.2;
const RAID_MULT = 1.35;

const teamPower = team => team.reduce((sum, p) => sum + pokemonPower(p.stats), 0);
const levels = team => team.map(p => p.level);

function sample(fn, seed) {
  Math.random = seededRandom(seed);
  const powers = [];
  let lo = Infinity, hi = -Infinity, size = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const { team, mult = 1 } = fn();
    size = Math.max(size, team.length);
    for (const lvl of levels(team)) { lo = Math.min(lo, lvl); hi = Math.max(hi, lvl); }
    powers.push(teamPower(team) * mult);
  }
  return { lo, hi, size, power: Math.round(median(powers)) };
}

// Référence « 5 h de jeu » du rapport : 6 Pokémon évolués niv. 25, potentiel ★3.
const BOSS_TEAM = ['raticate', 'pidgeotto', 'butterfree', 'beedrill', 'nidorino', 'fearow'];
const bossPower = Math.round(BOSS_TEAM.reduce(
  (sum, sp) => sum + pokemonPower(g.calculateStats({ species_en: sp, level: 25, nature: 'hardy', potential: 3 })), 0));

const row = (label, s) => `  ${label.padEnd(34)} Lv.${String(s.lo).padStart(2)}–${String(s.hi).padEnd(2)} ×${s.size}  puissance ${String(s.power).padStart(5)}  (${(s.power / bossPower * 100).toFixed(0)} % de l'équipe niv. 25)`;
const lines = [`Équipe Boss de référence : 6 Pokémon niv. 25 ★3 → puissance ${bossPower}`];
function measure(zoneId, tier, seed) {
  const zone = ZONE_BY_ID[zoneId];
  const key = zone.trainers[0];
  const normal = sample(() => ({ team: g._zsys_makeTrainerTeam(zone, key, undefined, tier) }), seed);
  const elite = sample(() => ({ team: g.makeEliteTeam(zone, TRAINER_TYPES[zone.eliteTrainer], SC[tier]).team, mult: ELITE_MULT }), seed + 1);
  const raid = sample(() => ({ team: g._zsys_makeRaidSpawn(zone, zoneId, tier).team, mult: RAID_MULT }), seed + 2);
  return { normal, elite, raid };
}

// ── Route 1 : le cas du rapport ──
const route1 = { 1: measure('route1', 1, 100), 2: measure('route1', 2, 200), 3: measure('route1', 3, 300) };
lines.push('', 'Route 1 — dresseur ordinaire / élite / raid, par palier joué');
for (const tier of [1, 2, 3]) {
  lines.push(`  ── Palier ${tier === 1 ? 'I' : tier === 2 ? 'II' : 'III'} ──`);
  lines.push(row('dresseur (Gamin)', route1[tier].normal));
  lines.push(row('élite ⭐ (Topdresseur)', route1[tier].elite));
  lines.push(row('raid', route1[tier].raid));
}

// ── Scénarios de progression sur Route 1 ──
// 0 victoire → palier I seul. 10 victoires → palier II débloqué MAIS le palier joué reste I.
function playedTier(wins, selectedTier) {
  g.state = { zones: { route1: { combatsWon: wins, ...(selectedTier ? { selectedTier } : {}) } } };
  return g._zsys_getZoneDifficulty('route1');
}
lines.push('', 'Palier réellement joué sur Route 1');
for (const [label, wins, sel] of [['0 victoire', 0], ['10 victoires, rien choisi', 10], ['10 victoires, palier II choisi', 10, 2], ['50 victoires, rien choisi', 50]]) {
  lines.push(`  ${label.padEnd(34)} → palier ${playedTier(wins, sel)}`);
}
assert.equal(playedTier(0), 1);
assert.equal(playedTier(10), 1, 'ten wins must not silently raise the difficulty');
assert.equal(playedTier(10, 2), 2);
assert.equal(playedTier(50), 1);

// ── Premières zones : élites et raids face à l'équipe de référence ──
const EARLY = ['route1', 'pallet_garden', 'viridian_forest', 'route22', 'pewter_gym', 'mt_moon', 'cerulean_gym', 'diglett_cave'];
lines.push('', "Premières zones — médiane de puissance d'une élite / d'un raid (en % de l'équipe niv. 25)");
const early = {};
for (const [i, id] of EARLY.entries()) {
  early[id] = { 1: measure(id, 1, 1000 + i * 10), 2: measure(id, 2, 2000 + i * 10) };
  const e1 = early[id][1].elite.power, e2 = early[id][2].elite.power, r1 = early[id][1].raid.power, r2 = early[id][2].raid.power;
  lines.push(`  ${id.padEnd(16)} élite I ${String(Math.round(e1 / bossPower * 100)).padStart(3)} %  II ${String(Math.round(e2 / bossPower * 100)).padStart(3)} %   raid I ${String(Math.round(r1 / bossPower * 100)).padStart(3)} %  II ${String(Math.round(r2 / bossPower * 100)).padStart(3)} %   (dresseur I : Lv.${early[id][1].normal.lo}–${early[id][1].normal.hi})`);
}

// ── Agents au fil de leurs slots (AGENT_SLOT_UNLOCK_LEVELS = [1, 5, 15], grade Grunt ×0,9) ──
// Face à un dresseur de Route 1 palier I, avec la formule de résolution de zoneCombat (jets ±15 %).
// Une recrue n'a qu'UN Pokémon : sa réussite dépend donc beaucoup de ce Pokémon — c'est ce que le
// conseiller (« équipe-le mieux » / capture seule) doit rattraper. Le 2e slot (niv. 5) la rend sûre.
function agentWinRateWith(team) {
  const power = Math.round(0.9 * team.reduce(
    (sum, [sp, level, potential]) => sum + pokemonPower(g.calculateStats({ species_en: sp, level, nature: 'hardy', potential })), 0));
  Math.random = seededRandom(7);
  let won = 0;
  const FIGHTS = 2000;
  for (let i = 0; i < FIGHTS; i++) {
    const enemy = teamPower(g._zsys_makeTrainerTeam(ZONE_BY_ID.route1, 'youngster', undefined, 1));
    if (power * (0.85 + Math.random() * 0.3) >= enemy * (0.85 + Math.random() * 0.3)) won++;
  }
  return { power, rate: won / FIGHTS };
}
const agentCases = [
  ['recrue, 1 Pokémon niv. 10 ★2 (faible)', [['pidgey', 10, 2]]],
  ['recrue, 1 Pokémon niv. 15 ★3', [['pidgey', 15, 3]]],
  ['recrue, 1 Pokémon niv. 20 ★3 (bien choisi)', [['rattata', 20, 3]]],
  ['niv. 5, 2 Pokémon niv. 15 ★3', [['pidgey', 15, 3], ['rattata', 15, 3]]],
];
const agentRates = agentCases.map(([label, team]) => ({ label, ...agentWinRateWith(team) }));
lines.push('', 'Agent vs dresseur Route 1 palier I (victoires)');
for (const r of agentRates) lines.push(`  ${r.label.padEnd(44)} puissance ${String(r.power).padStart(4)}  ${(r.rate * 100).toFixed(0).padStart(3)} %`);
const [weakRecruit, midRecruit, goodRecruit, twoSlots] = agentRates.map(r => r.rate);

console.log(lines.join('\n'));

// ══ Garde-fous : un futur changement qui recrée le mur échoue ici ══
// 1. Route 1, palier I : les niveaux restent ceux d'un début de partie.
assert.ok(route1[1].normal.hi <= 21, `Route 1 tier I trainers must stay <= Lv.21 (got ${route1[1].normal.hi})`);
assert.ok(route1[1].elite.hi <= 32, `Route 1 tier I elites must stay <= Lv.32 (got ${route1[1].elite.hi})`);
assert.ok(route1[1].elite.size <= 2, 'Route 1 tier I elites field at most 2 Pokémon');
// 2. Le saut de palier se lit : II ≈ ×1,3 et III ≈ ×1,7 la puissance du palier I, jamais un mur.
const ratio = (a, b) => b.power / a.power;
assert.ok(ratio(route1[1].normal, route1[2].normal) >= 1.15 && ratio(route1[1].normal, route1[2].normal) <= 1.45, `tier II/I trainer ratio ${ratio(route1[1].normal, route1[2].normal).toFixed(2)}`);
assert.ok(ratio(route1[1].normal, route1[3].normal) >= 1.45 && ratio(route1[1].normal, route1[3].normal) <= 2.05, `tier III/I trainer ratio ${ratio(route1[1].normal, route1[3].normal).toFixed(2)}`);
assert.ok(route1[2].normal.hi - route1[1].normal.hi <= 5, 'tier II adds at most 5 levels');
assert.ok(route1[3].normal.hi - route1[1].normal.hi <= 12, 'tier III adds at most 12 levels');
// 3. Aucune zone de début de partie ne dépasse l'équipe niv. 25 du rapport au palier I ni II.
for (const id of EARLY) {
  assert.ok(early[id][1].elite.power <= bossPower * 0.7, `${id}: tier I elite ${early[id][1].elite.power} > 70% of the Lv.25 team (${bossPower})`);
  assert.ok(early[id][2].elite.power <= bossPower * 0.9, `${id}: tier II elite ${early[id][2].elite.power} > 90% of the Lv.25 team (${bossPower})`);
  assert.ok(early[id][1].raid.power <= bossPower * 0.9, `${id}: tier I raid ${early[id][1].raid.power} > 90% of the Lv.25 team (${bossPower})`);
}
// 4. Une élite reste un cran au-dessus d'un dresseur, pas une autre catégorie : < ×4 à Route 1.
assert.ok(route1[1].elite.power / route1[1].normal.power < 4, 'Route 1 elite is < 4x a regular trainer');
// 5. Un Agent récent bat un dresseur de Route 1 la plupart du temps.
// 5. Agents : une recrue bien équipée gagne la plupart du temps, la plus faible reste jouable (pas un mur),
//    et le 2e slot (niv. 5) la rend fiable.
assert.ok(goodRecruit >= 0.6, `a recruit with one good Pokémon should usually win (got ${(goodRecruit * 100).toFixed(0)} %)`);
assert.ok(midRecruit >= 0.3, `a recruit with one average Pokémon should still win a fair share (got ${(midRecruit * 100).toFixed(0)} %)`);
assert.ok(weakRecruit >= 0.15, `even the weakest recruit must not be hopeless on Route 1 (got ${(weakRecruit * 100).toFixed(0)} %)`);
assert.ok(twoSlots >= 0.9, `with its 2nd slot an Agent should be reliable (got ${(twoSlots * 100).toFixed(0)} %)`);

console.log('\nearly-game balance: Lv.25 -> Lv.50 cliff guards OK');
