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

// ── La table elle-même : croissante, 2 slots dès la recrue, 3e bien avant le niv. 25 ──
assert.deepEqual([...AGENT_SLOT_UNLOCK_LEVELS], [...AGENT_SLOT_UNLOCK_LEVELS].sort((a, b) => a - b), 'sorted');
assert.equal(MAX_AGENT_TEAM_SLOTS, 3);
assert.ok(AGENT_SLOT_UNLOCK_LEVELS[0] === 1, 'the first slot exists from level 1');
assert.ok(AGENT_SLOT_UNLOCK_LEVELS[1] <= 2, 'a fresh recruit gets its second slot immediately (or at Lv.2 at the latest)');
assert.ok(AGENT_SLOT_UNLOCK_LEVELS.at(-1) <= 10, 'every slot is open long before the Sergeant promotion');
assert.ok(AGENT_SLOT_UNLOCK_LEVELS.at(-1) < TITLE_REQUIREMENTS.sergent.level);

// ── Niveau → slots ──
const expected = { 1: 2, 2: 2, 5: 2, 6: 3, 7: 3, 24: 3, 25: 3, 50: 3, 100: 3 };
for (const [level, slots] of Object.entries(expected)) {
  assert.equal(teamSlotsForLevel(Number(level)), slots, `Lv.${level}`);
}
for (const bogus of [undefined, null, NaN, 0, -4, '3']) {
  assert.ok(teamSlotsForLevel(bogus) >= 1, `bogus level ${bogus} never yields < 1 slot`);
}
assert.equal(teamSlotsForLevel(undefined), 2, 'an agent without level is a fresh agent');

// ── Prochain déblocage : lisible pour l'interface ──
assert.equal(nextSlotUnlockLevel(1), 6);
assert.equal(nextSlotUnlockLevel(5), 6);
assert.equal(nextSlotUnlockLevel(6), null);
assert.equal(nextSlotUnlockLevel(99), null);
assert.deepEqual(describeAgentSlots({ level: 1 }), { slots: 2, max: 3, nextLevel: 6 });
assert.deepEqual(describeAgentSlots({ level: 6 }), { slots: 3, max: 3, nextLevel: null });
assert.equal(slotUnlockLevel(2), 6);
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
assert.equal(getAgentTeamSlots({ level: 1, title: 'grunt' }), 2, 'fresh Grunt has two slots');
assert.equal(getAgentTeamSlots({ level: 1, title: 'sergent' }), 2, 'rank no longer decides the slot count');
assert.equal(getAgentTeamSlots({ level: 6, title: 'grunt' }), 3);
assert.equal(getAgentTeamSlots({ level: 100, title: 'general' }), 3);
assert.equal(getAgentTeamSlots(null), 2);

// ── Franchir le niveau d'un slot : annonce dédiée, une seule fois ──
const notes = [];
EventBus.on(EVENTS.UI_NOTIFY, ({ msg }) => notes.push(msg));
globalThis.state = { lang: 'en', agents: [], stats: {}, gang: {} };
globalThis.activeTab = 'tabZones';
const agent = { id: 'a1', name: 'Jessie', level: 5, xp: 149, title: 'grunt' };
grantAgentXP(agent, 1); // 150 XP requis au niv. 5 (5 × 30)
assert.equal(agent.level, 6);
assert.ok(notes.some(n => /team slot 3 unlocked/.test(n)), `slot unlock announced, got ${JSON.stringify(notes)}`);
notes.length = 0;
grantAgentXP(agent, 500);
assert.ok(!notes.some(n => /team slot/.test(n)), 'no slot message once all slots are open');
const quiet = { id: 'a2', name: 'James', level: 5, xp: 149, title: 'grunt' };
notes.length = 0;
grantAgentXP(quiet, 1, { silent: true });
assert.equal(notes.length, 0, 'silent (offline) catch-up does not spam notifications');

// ── Migration : une équipe plus longue que le niveau ne le permet est rognée, pas l'inverse ──
const deps = {
  DEFAULT_STATE, SAVE_SCHEMA_VERSION, SPECIES_BY_EN: {},
  uid: () => 'x', now: () => 1_700_000_000_000,
};
function migrated(agents) {
  const save = { _schemaVersion: SAVE_SCHEMA_VERSION, gang: { ...DEFAULT_STATE.gang }, pokemons: [], agents };
  return migrateSave(JSON.parse(JSON.stringify(save)), deps).agents;
}
const [freshTwo, lvl6Three, lvl1Four, lvl30Three] = migrated([
  { id: 'g1', name: 'A', level: 1, title: 'grunt', team: ['p1', 'p2'] },
  { id: 'g2', name: 'B', level: 6, title: 'grunt', team: ['p1', 'p2', 'p3'] },
  { id: 'g3', name: 'C', level: 1, title: 'grunt', team: ['p1', 'p2', 'p3', 'p4'] },
  { id: 'g4', name: 'D', level: 30, title: 'sergent', team: ['p1', 'p2', 'p3'] },
]);
assert.deepEqual(freshTwo.team, ['p1', 'p2'], 'a Grunt that already had a 2nd Pokémon (old rule: impossible) keeps it');
assert.deepEqual(lvl6Three.team, ['p1', 'p2', 'p3'], 'Lv.6 keeps three');
assert.deepEqual(lvl1Four.team, ['p1', 'p2'], 'an over-long team is clamped to the level');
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
