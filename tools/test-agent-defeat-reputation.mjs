// Une défaite d'Agent (zone ouverte, fermée ou rattrapage hors ligne) ne doit
// jamais retirer de réputation ; un combat lancé par le joueur garde sa pénalité.
// Run: node tools/test-agent-defeat-reputation.mjs
import assert from 'node:assert/strict';

// ── Globals que l'application pose avant de charger les modules ──────────────
globalThis.ZONE_BY_ID = { route1: { id: 'route1', fr: 'Route 1', en: 'Route 1', spawnRate: 1, tier: 1, rep: 0, type: 'route' } };
globalThis.ZONES = Object.values(globalThis.ZONE_BY_ID);
globalThis.SPECIES_BY_EN = { rattata: { en: 'rattata', fr: 'Rattata', rarity: 'common', types: ['Normal'] } };
globalThis.MOVES_DATA = {};
globalThis.TITLE_BONUSES = { grunt: 0.9, sergent: 1.0, lieutenant: 1.1 };
globalThis.TITLE_REQUIREMENTS = { sergent: { level: 25 }, lieutenant: { level: 50 }, commandant: { level: 75 } };
globalThis.AGENT_RANK_LABELS = {};
globalThis.RANK_CHAIN = [];
globalThis.MAX_COMBAT_REWARD = 500;
globalThis.SPECIAL_TRAINER_KEYS = new Set(['brock']);
globalThis.randInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
globalThis.t = key => key;
globalThis.addLog = () => {};
globalThis.pushFeedEvent = () => {};
globalThis.saveState = () => {};
globalThis.levelUpPokemon = (pk, xp) => { pk.xp = (pk.xp || 0) + xp; };
globalThis.getZoneLevelBonuses = () => ({});

await import('../modules/systems/zoneSystem.js');
await import('../modules/systems/agent.js');
const { applyCombatResult, getCombatRepGain, resolveBackgroundSpawnForZone } = Object.assign({}, {
  applyCombatResult: globalThis._zsys_applyCombatResult,
  getCombatRepGain: globalThis._zsys_getCombatRepGain,
  resolveBackgroundSpawnForZone: globalThis.resolveBackgroundSpawnForZone,
});
globalThis.getCombatRepGain = getCombatRepGain;
globalThis.applyCombatResult = applyCombatResult;
const canLose = globalThis._zsys_canLoseReputation;

// ── 1. La règle, explicitement, pour chaque origine de combat ────────────────
assert.equal(getCombatRepGain('youngster', false, 'player'), -5, 'manual loss keeps its penalty');
assert.equal(getCombatRepGain('youngster', false), -5, 'default origin is the player (manual UI path)');
for (const origin of ['agent', 'boss-auto', 'system', undefined, null, '']) {
  if (origin === undefined) continue; // `undefined` active le défaut « player » ci-dessus
  assert.equal(getCombatRepGain('youngster', false, origin), 0, `loss by ${JSON.stringify(origin)} costs nothing`);
}
assert.equal(canLose('player'), true);
for (const origin of ['agent', 'boss-auto', 'system', undefined, null, 'raid', 'pvp']) {
  assert.equal(canLose(origin), false, `${origin} cannot lose reputation`);
}
// Les victoires ne changent pas, quelle que soit l'origine.
for (const origin of ['player', 'agent', 'boss-auto']) {
  assert.equal(getCombatRepGain('youngster', true, origin), 1);
  assert.equal(getCombatRepGain('brock', true, origin), 10);
}

// ── 2. Le filet de sécurité de applyCombatResult ─────────────────────────────
function freshState(rep = 100) {
  return {
    lang: 'fr',
    settings: { autoCombat: true },
    gang: { money: 0, reputation: rep, bossTeam: [], bossZone: null },
    stats: { totalFights: 0, totalFightsWon: 0, totalMoneyEarned: 0 },
    zones: { route1: { unlocked: true, combatsWon: 0 } },
    pokemons: [],
    agents: [],
    discoveryProgress: {},
  };
}
function lose(initiatedBy, repGain) {
  globalThis.state = freshState(100);
  applyCombatResult({ win: false, reward: 0, repGain }, [], { zoneId: 'route1', trainerKey: 'youngster', trainer: { diff: 1 }, initiatedBy });
  return globalThis.state.gang.reputation;
}
assert.equal(lose('player', -5), 95, 'manual defeat: -5');
assert.equal(lose('player', 0), 100, 'no repGain, no loss');
for (const origin of ['agent', 'boss-auto', 'system', undefined]) {
  assert.equal(lose(origin, -5), 100, `a stray -5 from a ${origin} combat is ignored`);
}
globalThis.state = freshState(3);
applyCombatResult({ win: false, reward: 0, repGain: -5 }, [], { zoneId: 'route1', trainerKey: 'youngster', trainer: { diff: 1 }, initiatedBy: 'player' });
assert.equal(globalThis.state.gang.reputation, 0, 'manual penalty is floored at 0');

// ── 3. Chemin réel : Agent en arrière-plan, en ligne et en rattrapage hors ligne ─
const ENEMY = { species_en: 'rattata', level: 90, stats: { atk: 900, def: 900, spd: 900 } };
const WEAK = { id: 'pk1', species_en: 'rattata', level: 3, potential: 1, stats: { atk: 8, def: 8, spd: 8 } };
function worldWithAgent({ enemyStrong }) {
  const s = freshState(100);
  s.pokemons = [{ ...WEAK }];
  s.agents = [{
    id: 'ag1', name: 'Jessie', assignedZone: 'route1', team: ['pk1'], level: 1, xp: 0, title: 'grunt',
    energy: 10, maxEnergy: 10, resting: false, autoCapture: true, autoCombat: true, autoRaid: true,
    stats: { combat: 1 },
  }];
  globalThis.state = s;
  globalThis.spawnInZone = () => ({
    type: 'trainer', trainerKey: 'youngster',
    trainer: { fr: 'Gamin', en: 'Youngster', sprite: 'youngster', diff: 1, reward: [10, 30], rep: 1 },
    team: [enemyStrong ? ENEMY : { ...ENEMY, level: 1, stats: { atk: 1, def: 1, spd: 1 } }],
  });
  return s;
}
const ONLINE = {};
const OFFLINE = { silent: true, collecting: true, deferSave: true, deferUi: true, metrics: { deferredSaveCalls: 0, deferredUiRefreshes: 0 } };
globalThis.OfflineReport = { pushCombat() {}, pushLevelUp() {}, pushAgentEvent() {}, pushCapture() {}, pushMoney() {}, pushItems() {}, pushChest() {} };

function run(context, { enemyStrong, ticks }) {
  const s = worldWithAgent({ enemyStrong });
  const realRandom = Math.random;
  Math.random = () => 0.5; // tirages de combat déterministes
  try {
    for (let i = 0; i < ticks; i++) resolveBackgroundSpawnForZone('route1', { ...context });
  } finally { Math.random = realRandom; }
  const a = s.agents[0];
  return { rep: s.gang.reputation, lost: a.combatsLost || 0, won: a.combatsWon || 0, energy: a.energy, resting: !!a.resting, fights: s.stats.totalFights, level: a.level, xp: a.xp };
}

const onlineLoss = run(ONLINE, { enemyStrong: true, ticks: 3 });
const offlineLoss = run(OFFLINE, { enemyStrong: true, ticks: 3 });
assert.equal(onlineLoss.rep, 100, 'online: three Agent defeats leave reputation untouched');
assert.equal(offlineLoss.rep, 100, 'offline catch-up: three Agent defeats leave reputation untouched');
assert.equal(onlineLoss.lost, 3);
assert.equal(onlineLoss.fights, 3);
assert.deepEqual(offlineLoss, onlineLoss, 'online and offline simulations agree on a losing streak');
assert.equal(onlineLoss.energy, 4, 'defeats still cost energy (10 - 3x2): the loss is real, just not global');
assert.equal(onlineLoss.xp, 9, 'a defeated Agent still earns consolation XP (3 per loss) so it can reach its next slot');

const onlineWin = run(ONLINE, { enemyStrong: false, ticks: 3 });
const offlineWin = run(OFFLINE, { enemyStrong: false, ticks: 3 });
assert.equal(onlineWin.rep, 103, 'Agent victories still grant +1 reputation each');
assert.deepEqual(offlineWin, onlineWin, 'online and offline simulations agree on a winning streak');
assert.equal(onlineWin.won, 3);
assert.equal(onlineWin.level, 2, '3 victories (11 XP each) level a fresh Agent up');
assert.ok(onlineWin.xp + (onlineWin.level - 1) * 30 > onlineLoss.xp, 'winning is worth more XP than losing');

// Une longue série de défaites ne fait jamais descendre sous le seuil d'une zone.
const grind = run(OFFLINE, { enemyStrong: true, ticks: 40 });
assert.equal(grind.rep, 100, 'grinding against an unbeatable trainer cannot spiral reputation down');

console.log('agent defeat reputation: rule matrix, manual penalty, online == offline OK');
