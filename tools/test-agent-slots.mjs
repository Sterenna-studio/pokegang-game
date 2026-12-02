// Slots d'équipe d'un Agent : une recrue doit être utile tout de suite, et le
// joueur doit pouvoir lire quand le slot suivant se débloque.
// Run: node tools/test-agent-slots.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import { AGENT_SLOT_UNLOCK_LEVELS, TITLE_REQUIREMENTS } from '../data/game-config-data.js';
import { DEFAULT_STATE, SAVE_SCHEMA_VERSION } from '../state/defaultState.js';
import { migrateSave } from '../state/migrateSave.js';
import { EventBus, EVENTS } from '../modules/core/eventBus.js';
import {
  MAX_AGENT_TEAM_SLOTS, describeAgentSlots, nextSlotUnlockLevel, slotUnlockLevel, teamSlotsForLevel,
} from '../modules/systems/agentSlots.js';

// i18n-data.js n'est pas chargeable comme module Node (détection CJS) : on l'évalue telle quelle.
const I18N = vm.runInNewContext(`${readFileSync(new URL('../data/i18n-data.js', import.meta.url), 'utf8').replace(/export { I18N };?/, '')}
;I18N`);

// ── La table elle-même : croissante, 2e slot précoce, 3e bien avant la promotion Sergent (niv. 25) ──
assert.deepEqual([...AGENT_SLOT_UNLOCK_LEVELS], [...AGENT_SLOT_UNLOCK_LEVELS].sort((a, b) => a - b), 'sorted');
assert.equal(MAX_AGENT_TEAM_SLOTS, 3);
assert.ok(AGENT_SLOT_UNLOCK_LEVELS[0] === 1, 'the first slot exists from level 1');
assert.ok(AGENT_SLOT_UNLOCK_LEVELS[1] <= 5, 'the second slot comes within the first few levels');
assert.ok(AGENT_SLOT_UNLOCK_LEVELS.at(-1) <= 15, 'every slot is open long before the Sergeant promotion');
assert.ok(AGENT_SLOT_UNLOCK_LEVELS.at(-1) < TITLE_REQUIREMENTS.sergent.level);

// ── Niveau → slots ──
const expected = { 1: 1, 2: 1, 4: 1, 5: 2, 6: 2, 14: 2, 15: 3, 16: 3, 25: 3, 50: 3, 100: 3 };
for (const [level, slots] of Object.entries(expected)) {
  assert.equal(teamSlotsForLevel(Number(level)), slots, `Lv.${level}`);
}
for (const bogus of [undefined, null, NaN, 0, -4, '3']) {
  assert.ok(teamSlotsForLevel(bogus) >= 1, `bogus level ${bogus} never yields < 1 slot`);
}
assert.equal(teamSlotsForLevel(undefined), 1, 'an agent without level is a fresh agent');

// ── Prochain déblocage : lisible pour l'interface ──
assert.equal(nextSlotUnlockLevel(1), 5);
assert.equal(nextSlotUnlockLevel(4), 5);
assert.equal(nextSlotUnlockLevel(5), 15);
assert.equal(nextSlotUnlockLevel(14), 15);
assert.equal(nextSlotUnlockLevel(15), null);
assert.equal(nextSlotUnlockLevel(99), null);
assert.deepEqual(describeAgentSlots({ level: 1 }), { slots: 1, max: 3, nextLevel: 5 });
assert.deepEqual(describeAgentSlots({ level: 5 }), { slots: 2, max: 3, nextLevel: 15 });
assert.deepEqual(describeAgentSlots({ level: 15 }), { slots: 3, max: 3, nextLevel: null });
assert.equal(slotUnlockLevel(1), 5);
assert.equal(slotUnlockLevel(2), 15);
assert.equal(slotUnlockLevel(9), null);

// ── Jamais moins de slots qu'avec l'ancienne règle par grade (aucune équipe n'est rognée) ──
const oldSlots = level => (level >= TITLE_REQUIREMENTS.lieutenant.level || level >= TITLE_REQUIREMENTS.sergent.level
  ? (level >= TITLE_REQUIREMENTS.lieutenant.level ? 3 : 2) : 1);
for (let level = 1; level <= 100; level++) {
  assert.ok(teamSlotsForLevel(level) >= oldSlots(level), `Lv.${level} must not lose slots`);
}

// ── Le vrai getAgentTeamSlots (agent.js) ──
globalThis.ZONE_BY_ID = {};
globalThis.SPECIES_BY_EN = {};
globalThis.TITLE_REQUIREMENTS = TITLE_REQUIREMENTS;
globalThis.RANK_CHAIN = [];
globalThis.AGENT_RANK_LABELS = {};
globalThis.TITLE_BONUSES = {};
globalThis.saveState = () => {};
globalThis.addLog = () => {};
await import('../modules/systems/agent.js');
const getAgentTeamSlots = globalThis.getAgentTeamSlots;
const grantAgentXP = globalThis.grantAgentXP;
assert.equal(getAgentTeamSlots({ level: 1, title: 'grunt' }), 1, 'fresh Grunt has one slot');
assert.equal(getAgentTeamSlots({ level: 1, title: 'sergent' }), 1, 'rank no longer decides the slot count');
assert.equal(getAgentTeamSlots({ level: 5, title: 'grunt' }), 2);
assert.equal(getAgentTeamSlots({ level: 15, title: 'grunt' }), 3);
assert.equal(getAgentTeamSlots({ level: 100, title: 'general' }), 3);
assert.equal(getAgentTeamSlots(null), 1);

// ── Franchir le niveau d'un slot : annonce dédiée, une seule fois ──
const notes = [];
EventBus.on(EVENTS.UI_NOTIFY, ({ msg }) => notes.push(msg));
globalThis.state = { lang: 'en', agents: [], stats: {}, gang: {} };
globalThis.activeTab = 'tabZones';
const agent = { id: 'a1', name: 'Jessie', level: 4, xp: 119, title: 'grunt' };
grantAgentXP(agent, 1); // 120 XP requis au niv. 4 (4 × 30)
assert.equal(agent.level, 5);
assert.ok(notes.some(n => /team slot 2 unlocked/.test(n)), `2nd slot announced, got ${JSON.stringify(notes)}`);
notes.length = 0;
grantAgentXP(agent, 10);
assert.ok(!notes.some(n => /team slot/.test(n)), 'no repeat between two unlocks');
agent.level = 14; agent.xp = 419; // 420 XP requis au niv. 14
grantAgentXP(agent, 1);
assert.equal(agent.level, 15);
assert.ok(notes.some(n => /team slot 3 unlocked/.test(n)), 'the 3rd slot is announced at Lv.15');
notes.length = 0;
grantAgentXP(agent, 5000);
assert.ok(!notes.some(n => /team slot/.test(n)), 'no slot message once all slots are open');
const quiet = { id: 'a2', name: 'James', level: 4, xp: 119, title: 'grunt' };
notes.length = 0;
grantAgentXP(quiet, 1, { silent: true });
assert.equal(notes.length, 0, 'silent (offline) catch-up does not spam notifications');

// ── Grades du gang : indépendants des slots (les promotions ne changent rien au nombre de slots) ──
// Les slots suivent le niveau, le grade suit aussi le niveau mais par ses propres seuils (25/50/75/100) et ne
// porte que le bonus de puissance. Tous les slots sont ouverts bien avant la première promotion : aucune
// promotion ne peut donc en ajouter ou en retirer.
globalThis.TITLE_REQUIREMENTS = { sergent: { level: 25 }, lieutenant: { level: 50 }, commandant: { level: 75 }, elite: { level: 100 }, general: { level: 100 } };
globalThis.state = { lang: 'en', agents: [], stats: {}, gang: { name: 'Test' } };
const promotionPath = [[24, 'grunt', 25, 'sergent'], [49, 'sergent', 50, 'lieutenant'], [74, 'lieutenant', 75, 'commandant'], [99, 'commandant', 100, 'elite']];
for (const [from, fromTitle, to, toTitle] of promotionPath) {
  const promoted = { id: `pr${to}`, name: 'Rank', level: from, xp: from * 30 - 1, title: fromTitle, team: [] };
  const slotsBefore = getAgentTeamSlots(promoted);
  grantAgentXP(promoted, 1, { silent: true });
  assert.equal(promoted.level, to, `Lv.${from} -> Lv.${to}`);
  assert.equal(promoted.title, toTitle, `the ${toTitle} promotion still happens at Lv.${to}`);
  assert.equal(getAgentTeamSlots(promoted), slotsBefore, `promotion to ${toTitle} does not change the slot count`);
  assert.equal(slotsBefore, MAX_AGENT_TEAM_SLOTS, `all slots are open before the ${toTitle} promotion`);
}
for (const title of ['grunt', 'sergent', 'lieutenant', 'commandant', 'elite', 'general']) {
  for (const level of [1, 5, 15, 40]) {
    assert.equal(getAgentTeamSlots({ level, title }), teamSlotsForLevel(level), `${title} Lv.${level}: rank is irrelevant to slots`);
  }
}
// Le bonus de grade (puissance) reste intact : seule la table des slots a changé.
assert.deepEqual(Object.keys(TITLE_REQUIREMENTS), ['sergent', 'lieutenant', 'commandant', 'elite', 'general']);
assert.deepEqual(Object.values(TITLE_REQUIREMENTS).map(r => r.level), [25, 50, 75, 100, 100], 'rank thresholds untouched');

// ── Migration : une équipe plus longue que le niveau ne le permet est rognée, pas l'inverse ──
const deps = {
  DEFAULT_STATE, SAVE_SCHEMA_VERSION, SPECIES_BY_EN: {},
  uid: () => 'x', now: () => 1_700_000_000_000,
};
function migrated(agents) {
  const save = { _schemaVersion: SAVE_SCHEMA_VERSION, gang: { ...DEFAULT_STATE.gang }, pokemons: [], agents };
  return migrateSave(JSON.parse(JSON.stringify(save)), deps).agents;
}
const [lvl1One, lvl5Two, lvl1Four, lvl15Three, lvl30Three] = migrated([
  { id: 'g1', name: 'A', level: 1, title: 'grunt', team: ['p1'] },
  { id: 'g2', name: 'B', level: 5, title: 'grunt', team: ['p1', 'p2'] },
  { id: 'g3', name: 'C', level: 1, title: 'grunt', team: ['p1', 'p2', 'p3', 'p4'] },
  { id: 'g4', name: 'D', level: 15, title: 'grunt', team: ['p1', 'p2', 'p3'] },
  { id: 'g5', name: 'E', level: 30, title: 'sergent', team: ['p1', 'p2', 'p3'] },
]);
assert.deepEqual(lvl1One.team, ['p1'], 'a recruit keeps its one Pokémon');
assert.deepEqual(lvl5Two.team, ['p1', 'p2'], 'Lv.5 keeps two');
assert.deepEqual(lvl1Four.team, ['p1'], 'an over-long team is clamped to the level (the rest goes back to the PC)');
assert.deepEqual(lvl15Three.team, ['p1', 'p2', 'p3'], 'Lv.15 keeps three');
assert.deepEqual(lvl30Three.team, ['p1', 'p2', 'p3'], 'an existing Sergeant keeps all three');

// ── Textes : le joueur lit « n / max » et « prochain slot au niv. X » (FR + EN) ──
for (const key of ['agent_slot_unlock_at', 'agent_slot_unlock_short', 'agent_slots_progress', 'agent_slots_next', 'agent_slots_full']) {
  assert.ok(I18N[key]?.fr && I18N[key]?.en, `i18n key ${key} exists in both languages`);
}
assert.match(I18N.agent_slots_progress.en, /\{n\}.*\{max\}/);
assert.match(I18N.agent_slots_next.en, /\{level\}/);
assert.match(I18N.agent_slots_next.fr, /\{level\}/);
const tabSource = readFileSync(new URL('../modules/ui/agentsTab.js', import.meta.url), 'utf8');
const sheetSource = readFileSync(new URL('../modules/ui/agentSheet.js', import.meta.url), 'utf8');
for (const [name, src] of [['agentsTab', tabSource], ['agentSheet', sheetSource]]) {
  assert.match(src, /agent_slots_progress/, `${name} shows "n / max"`);
  assert.match(src, /agent_slots_next/, `${name} shows the next unlock level`);
  assert.match(src, /agent_slot_unlock_at/, `${name} explains each locked slot`);
  assert.match(src, /MAX_AGENT_TEAM_SLOTS/, `${name} lays out every slot, locked ones included`);
}
assert.doesNotMatch(sheetSource, /slot_req_sgt|slot_req_lt/, 'no stale rank-based lock labels');

console.log('agent slots: table, real getAgentTeamSlots, migration, unlock notice and UI wiring OK');
