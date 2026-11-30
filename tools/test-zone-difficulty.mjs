// Palier de difficulté de zone : débloquer ≠ activer, choix explicite, persistance, anciennes saves.
// Run: node tools/test-zone-difficulty.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import { EventBus, EVENTS } from '../modules/core/eventBus.js';
import { buildSavePayload } from '../state/serialization.js';
import { DEFAULT_STATE, SAVE_SCHEMA_VERSION } from '../state/defaultState.js';
import { migrateSave } from '../state/migrateSave.js';
import { freshState, loadZoneEnv, seededRandom } from './zone-test-env.mjs';

const env = await loadZoneEnv();
const g = globalThis;
const notes = [];
EventBus.on(EVENTS.UI_NOTIFY, ({ msg }) => notes.push(msg));
const reset = (wins = 0, extra = {}) => {
  g.state = freshState();
  g.state.zones.route1 = { unlocked: true, combatsWon: wins, captures: 0, ...extra };
  notes.length = 0;
};
const D = () => g._zsys_getZoneDifficulty('route1');
const M = () => g._zsys_getZoneMastery('route1');

// ── 1. Débloquer un palier ne l'active jamais ──
reset(0);
assert.equal(M(), 1); assert.equal(D(), 1);
reset(9);
assert.equal(M(), 1);
reset(10);
assert.equal(M(), 2, '10 wins unlock tier II');
assert.equal(D(), 1, 'Route 1 stays on tier I after ten wins unless the player chooses tier II');
reset(50);
assert.equal(M(), 3, '50 wins unlock tier III');
assert.equal(D(), 1, 'tier III unlocked but not active');
reset(500);
assert.equal(D(), 1);

// ── 2. Choix explicite, paliers verrouillés refusés ──
reset(10);
assert.equal(g.setZoneDifficulty('route1', 3), false, 'locked tier cannot be selected');
assert.equal(D(), 1);
assert.equal(g.setZoneDifficulty('route1', 2), true);
assert.equal(D(), 2);
assert.equal(g.state.zones.route1.selectedTier, 2, 'choice is stored on the zone (saved with it)');
for (const bogus of [0, -1, 4, 1.5, NaN, '2', null, undefined]) {
  assert.equal(g.setZoneDifficulty('route1', bogus), false, `rejects ${String(bogus)}`);
  assert.equal(D(), 2, 'a rejected choice changes nothing');
}
assert.equal(g.setZoneDifficulty('nowhere', 1), false, 'unknown zone');
assert.equal(g.setZoneDifficulty('route1', 1), true, 'the player can step back down');
assert.equal(D(), 1);

// Une sélection supérieure à la maîtrise (sauvegarde bricolée) est ignorée, pas appliquée.
reset(10, { selectedTier: 3 });
assert.equal(D(), 1);
reset(10, { selectedTier: '2' });
assert.equal(D(), 1, 'non-integer selection ignored');
reset(10, { selectedTier: 2 });
assert.equal(D(), 2);

// ── 3. La sélection survit à une sauvegarde/rechargement ──
const deps = { DEFAULT_STATE, SAVE_SCHEMA_VERSION, SPECIES_BY_EN: g.SPECIES_BY_EN, uid: () => 'u', now: () => 1_700_000_000_000 };
const roundTrip = state => migrateSave(JSON.parse(JSON.stringify(buildSavePayload(state))), deps);
reset(60);
g.setZoneDifficulty('route1', 3);
let reloaded = roundTrip({ ...DEFAULT_STATE, ...g.state, gang: { ...DEFAULT_STATE.gang, ...g.state.gang } });
assert.equal(reloaded.zones.route1.selectedTier, 3, 'selected tier persists through save/reload');
g.state = reloaded;
assert.equal(D(), 3);

// ── 4. Anciennes saves : la maîtrise suivait la difficulté ──
// Avant ce correctif une zone à 60 victoires tournait au palier III sans aucun choix.
const legacy = migrateSave(JSON.parse(JSON.stringify({
  ...DEFAULT_STATE,
  _schemaVersion: SAVE_SCHEMA_VERSION - 1,
  zones: {
    route1: { unlocked: true, combatsWon: 60, captures: 3 },
    viridian_forest: { unlocked: true, combatsWon: 12, captures: 1, selectedTier: 9 },
    mt_moon: { unlocked: true, combatsWon: 2, captures: 0 },
  },
})), deps);
g.state = legacy;
assert.equal(D(), 1, 'an old save with 60 wins is NOT trapped on tier III');
assert.equal(M(), 3, '...but keeps the tier III unlock');
assert.equal(legacy.zones.route1.tierSeen, undefined, 'migration writes nothing extra into a valid zone');
assert.equal(legacy.zones.viridian_forest.selectedTier, undefined, 'an invalid selection is dropped');
// Un joueur qui avait déjà débloqué ces paliers n'est pas re-notifié à la victoire suivante.
for (const [id, zone] of Object.entries(legacy.zones)) {
  zone.combatsWon += 1;
  notes.length = 0;
  assert.equal(g.checkZoneTierUnlock(id), false, `${id}: no announcement for a tier unlocked long ago`);
  assert.equal(notes.length, 0);
}
legacy.zones.mt_moon.combatsWon = 10;
assert.equal(g.checkZoneTierUnlock('mt_moon'), true, 'but crossing a threshold now still announces');
assert.equal(legacy.discoveryProgress.difficultyIntroShown, false, 'the one-time explanation is still owed');
assert.equal(g.setZoneDifficulty('route1', 3), true, 'the old tier is one click away');

// ── 5. Annonce du déblocage : une fois, sans changer la difficulté ──
reset(9);
assert.equal(g.checkZoneTierUnlock('route1'), false, 'nothing to announce below 10 wins');
g.state.zones.route1.combatsWon = 10;
assert.equal(g.checkZoneTierUnlock('route1'), true);
assert.equal(g.state.zones.route1.tierSeen, 2);
assert.equal(D(), 1, 'announcing never activates the tier');
assert.equal(notes.length, 1);
assert.match(notes[0], /palier II débloqué/);
assert.match(notes[0], /reste au palier I/, 'the message states the zone stays on tier I');
assert.equal(g.checkZoneTierUnlock('route1'), false, 'announced once');
g.state.zones.route1.combatsWon = 50;
assert.equal(g.checkZoneTierUnlock('route1'), true, 'tier III is announced separately');
assert.equal(notes.length, 2);
reset(10);
g.checkZoneTierUnlock('route1', { silent: true });
assert.equal(notes.length, 0, 'offline catch-up stays silent');
assert.equal(g.state.zones.route1.tierSeen, 2, '...but still records the announcement');
g.state.lang = 'en';
g.state.zones.route1.combatsWon = 50;
g.checkZoneTierUnlock('route1');
assert.match(notes.at(-1), /tier III unlocked/);

// ── 6. Le palier joué règle la force des dresseurs ; la maîtrise ouvre les élites ──
const sampleSpawn = (spawnRandom, tier) => {
  const realRandom = Math.random;
  Math.random = () => spawnRandom;
  try { reset(10, tier ? { selectedTier: tier } : {}); return g._zsys_spawnInZone('route1'); }
  finally { Math.random = realRandom; }
};
const elite1 = sampleSpawn(0.15);          // r = 0.15 → branche élite (maîtrise II débloquée)
assert.equal(elite1.elite, true, 'mastery II unlocks elites even while playing tier I');
assert.equal(elite1.difficultyTier, 1, 'spawn is stamped with the tier it was generated at');
const elite2 = sampleSpawn(0.15, 2);
assert.equal(elite2.difficultyTier, 2);
const t1 = g.describeZoneTiers('route1');   // état courant = tier II, valeurs indépendantes du palier joué
assert.ok(elite1.team.every(p => p.level >= t1[0].eliteRange[0] && p.level <= t1[0].eliteRange[1]), 'tier I elite inside its announced range');
assert.ok(elite2.team.every(p => p.level >= t1[1].eliteRange[0] && p.level <= t1[1].eliteRange[1]), 'tier II elite inside its announced range');
reset(0);
Math.random = () => 0.15;
const noElite = g._zsys_spawnInZone('route1');
Math.random = seededRandom(1);
assert.notEqual(noElite?.elite, true, 'no elite before mastery II');

// ── 7. L'aperçu du menu n'invente rien : il borne exactement ce que la génération produit ──
reset(60);
const rng = seededRandom(42);
Math.random = rng;
const tiers = g.describeZoneTiers('route1');
assert.equal(tiers.length, 3);
assert.deepEqual(tiers.map(t => [t.unlocked, t.selected]), [[true, true], [true, false], [true, false]]);
for (const info of tiers) {
  for (let i = 0; i < 300; i++) {
    for (const p of g._zsys_makeTrainerTeam(env.ZONE_BY_ID.route1, 'youngster', undefined, info.tier)) {
      assert.ok(p.level >= info.levelRange[0] && p.level <= info.levelRange[1], `tier ${info.tier} trainer Lv.${p.level} outside ${info.levelRange}`);
    }
    const { team } = g.makeEliteTeam(env.ZONE_BY_ID.route1, env.TRAINER_TYPES.acetrainer, g.ZONE_DIFFICULTY_SCALING[info.tier]);
    assert.equal(team.length, info.eliteSize);
    assert.ok(team.every(p => p.level >= info.eliteRange[0] && p.level <= info.eliteRange[1]));
  }
}
assert.deepEqual(tiers.map(t => t.rewardMult), [1, 1.25, 1.6], 'higher tiers pay more');
reset(10);
assert.deepEqual(g.describeZoneTiers('route1').map(t => t.unlocked), [true, true, false]);
assert.equal(g.describeZoneTiers('route1')[2].winsRequired, 50);

// ── 8. La prime d'argent suit le palier du dresseur (figé à l'apparition) ──
const payout = difficultyTier => {
  reset(0);
  g._zsys_applyCombatResult(
    { win: true, reward: 100, repGain: 1 }, [],
    { zoneId: 'route1', trainerKey: 'youngster', trainer: { diff: 1 }, initiatedBy: 'agent', ...(difficultyTier ? { difficultyTier } : {}) },
  );
  return g.state.zones.route1.pendingIncome;
};
assert.equal(payout(undefined), 100, 'untagged fights (events, gym raids) pay the base reward');
assert.equal(payout(1), 100);
assert.equal(payout(2), 125);
assert.equal(payout(3), 160);

// i18n-data.js n'est pas chargeable comme module Node : on l'évalue telle quelle. t() ne remplace
// qu'UNE occurrence de chaque {variable} — un texte qui en répète une afficherait « {wins} » à l'écran.
const I18N = vm.runInNewContext(`${readFileSync(new URL('../data/i18n-data.js', import.meta.url), 'utf8').replace(/export { I18N };?/, '')}
;I18N`);
const newKeys = Object.keys(I18N).filter(k => k.startsWith('zone_tier_') || k.startsWith('agent_slot'));
assert.ok(newKeys.length >= 14, 'the new i18n keys exist');
for (const key of newKeys) {
  for (const lang of ['fr', 'en']) {
    assert.ok(I18N[key][lang], `${key}.${lang} missing`);
    const placeholders = I18N[key][lang].match(/{w+}/g) || [];
    assert.equal(new Set(placeholders).size, placeholders.length, `${key}.${lang} repeats a placeholder: ${I18N[key][lang]}`);
  }
}

// ── 9. Interface : bouton ⚔, menu, conseiller, textes FR + EN ──
const zoneWindows = readFileSync(new URL('../modules/ui/zoneWindows.js', import.meta.url), 'utf8');
assert.match(zoneWindows, /data-zone-tier="\$\{zoneId\}"/, 'headbar has the difficulty button');
assert.match(zoneWindows, /openZoneDifficultyMenu\(zoneId, tierBtn\)/);
assert.match(zoneWindows, /refreshZoneDifficultyButton\(zoneId, headbar\)/, 'patchZoneWindow keeps the button in sync');
assert.equal((zoneWindows.match(/checkZoneTierUnlock\?\.\(zoneId\)/g) || []).length, 2, 'both manual win paths announce unlocks');
const menu = readFileSync(new URL('../modules/ui/zoneDifficultyMenu.js', import.meta.url), 'utf8');
assert.match(menu, /setZoneDifficulty\(zoneId, tier\)/, 'the menu goes through the validated setter');
assert.match(menu, /difficultyIntroShown = true/, 'opening the menu marks the one-time explanation as seen');
const objectives = readFileSync(new URL('../modules/systems/sessionObjectives.js', import.meta.url), 'utf8');
assert.match(objectives, /id: 'difficulty_choice'/);
assert.match(readFileSync(new URL('../data/advisor-data.js', import.meta.url), 'utf8'), /difficulty_choice:/);

console.log('zone difficulty: unlock != activate, explicit choice, locked tiers refused, persistence, legacy saves, preview == generation OK');
