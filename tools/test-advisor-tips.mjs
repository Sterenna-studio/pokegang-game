// Conseils ponctuels du conseiller : vendre le surplus, entraîner, Agent qui perd.
// Run: node tools/test-advisor-tips.mjs
import assert from 'node:assert/strict';

import { ADVISOR_COPY, ADVISOR_LINES } from '../data/advisor-data.js';
import { EventBus, EVENTS } from '../modules/core/eventBus.js';
import { ONBOARDING_STEPS } from '../modules/systems/onboardingFlow.js';
import { computeSellCandidates } from '../modules/systems/sellCandidates.js';
import {
  TIP_THRESHOLDS, evaluateTips, getActiveTip, markTipDone, pruneResolvedTips,
} from '../modules/systems/advisorTips.js';
import { seededRandom } from './zone-test-env.mjs';

const SPECIES = {
  rattata: { rarity: 'common' }, pidgey: { rarity: 'common' }, eevee: { rarity: 'rare' },
  zubat: { rarity: 'common' }, mewtwo: { rarity: 'legendary' }, onix: { rarity: 'uncommon' },
};
const env = { speciesByEn: SPECIES, pensionIds: new Set(), calculatePrice: pk => pk.potential * 100 };
globalThis.SPECIES_BY_EN = SPECIES;
globalThis.getPensionSlotIds = () => env.pensionIds;
globalThis.calculatePrice = env.calculatePrice;

let uid = 0;
const mon = (species, potential, extra = {}) => ({ id: `p${++uid}`, species_en: species, potential, level: 40, ...extra });
const baseState = (pokemons = [], extra = {}) => ({
  lang: 'fr', settings: {}, gang: { bossTeam: [], initialized: true }, agents: [],
  trainingRoom: { pokemon: [], extraSlots: 0 }, pokemons, discoveryProgress: { advisorTips: {} }, ...extra,
});

// ── 1. sellCandidates ≡ l'ancien calcul du modal de vente (refactor sans changement de comportement) ──
function legacyModalList(state, { potFilter, keepBest, keepFav, keepTeam, keepShiny, keepLegendary }, pensionIds) {
  const teamIds = new Set([...state.gang.bossTeam]);
  for (const a of state.agents) a.team.forEach(id => teamIds.add(id));
  const trainingIds = new Set(state.trainingRoom?.pokemon || []);
  const protectedSpecies = new Set(state.settings?.protectedSpecies || []);
  return state.pokemons.filter(pk => {
    if (pk.homesick) return false; // seule différence assumée : l'invendable n'est plus proposé
    if (keepShiny && pk.shiny) return false;
    if (!potFilter.has(pk.potential)) return false;
    if (keepFav && pk.favorite) return false;
    if (protectedSpecies.has(pk.species_en)) return false;
    if (keepTeam && (teamIds.has(pk.id) || trainingIds.has(pk.id) || pensionIds.has(pk.id))) return false;
    if (keepLegendary && SPECIES[pk.species_en]?.rarity === 'legendary') return false;
    if (keepBest) {
      const best = state.pokemons
        .filter(p => p.species_en === pk.species_en && !(keepShiny && p.shiny)
          && !teamIds.has(p.id) && !trainingIds.has(p.id) && !pensionIds.has(p.id))
        .reduce((a, b) => (b.potential > a.potential ? b : a), pk);
      if (pk.id === best.id) return false;
    }
    return true;
  });
}
const rnd = seededRandom(2024);
const pickOf = list => list[Math.floor(rnd() * list.length)];
let comparisons = 0;
for (let round = 0; round < 60; round++) {
  const pokemons = Array.from({ length: 40 }, () => mon(pickOf(Object.keys(SPECIES)), 1 + Math.floor(rnd() * 5), {
    shiny: rnd() < 0.08, favorite: rnd() < 0.08, homesick: rnd() < 0.04,
  }));
  const state = baseState(pokemons, {
    settings: { protectedSpecies: rnd() < 0.5 ? ['zubat'] : [] },
    gang: { bossTeam: pokemons.slice(0, 3).map(p => p.id), initialized: true },
    agents: [{ id: 'a', team: pokemons.slice(3, 5).map(p => p.id) }],
    trainingRoom: { pokemon: [pokemons[5].id], extraSlots: 0 },
  });
  const pensionIds = new Set([pokemons[6].id]);
  for (const potentials of [[1, 2], [3, 4], [1, 2, 3, 4, 5]]) {
    for (const flags of [{}, { keepBest: false }, { keepTeam: false }, { keepShiny: false }, { keepFav: false, keepLegendary: false }]) {
      const filters = { keepBest: true, keepFav: true, keepTeam: true, keepShiny: true, keepLegendary: true, ...flags };
      const expected = legacyModalList(state, { potFilter: new Set(potentials), ...filters }, pensionIds).map(p => p.id);
      const actual = computeSellCandidates(state, { potentials, ...filters }, { speciesByEn: SPECIES, pensionIds }).map(p => p.id);
      assert.deepEqual(actual, expected, `round ${round} potentials ${potentials} flags ${JSON.stringify(flags)}`);
      comparisons++;
    }
  }
}

// ── 2. Règles d'exclusion : jamais proposé = jamais vendu ──
const bossMon = mon('eevee', 1), agentMon = mon('eevee', 1), trainMon = mon('eevee', 1), penMon = mon('eevee', 1);
const shinyMon = mon('eevee', 1, { shiny: true }), favMon = mon('eevee', 1, { favorite: true });
const homeMon = mon('eevee', 1, { homesick: true }), legMon = mon('mewtwo', 1), keeper = mon('eevee', 5);
const sellable = mon('eevee', 2);
const exclState = baseState([bossMon, agentMon, trainMon, penMon, shinyMon, favMon, homeMon, legMon, keeper, sellable], {
  gang: { bossTeam: [bossMon.id], initialized: true },
  agents: [{ id: 'a', team: [agentMon.id] }],
  trainingRoom: { pokemon: [trainMon.id], extraSlots: 0 },
});
const exclEnv = { speciesByEn: SPECIES, pensionIds: new Set([penMon.id]) };
assert.deepEqual(computeSellCandidates(exclState, { potentials: [1, 2] }, exclEnv).map(p => p.id), [sellable.id],
  'team/agent/training/pension/shiny/favorite/homesick/legendary/best copy are never offered');
exclState.settings.protectedSpecies = ['eevee'];
assert.deepEqual(computeSellCandidates(exclState, { potentials: [1, 2] }, exclEnv), [], 'protected species are never offered');

// ── 3. Seuils : pas de conseil sur une petite collection ni sans assez de surplus ──
const surplus = (n, species = 'rattata') => [mon(species, 4), ...Array.from({ length: n }, () => mon(species, 1))];
const small = baseState(surplus(12));
assert.equal(evaluateTips(small, env).find(t => t.key === 'sell_surplus').bucket, 0, `under ${TIP_THRESHOLDS.sellMinOwned} Pokémon: no sell tip`);
assert.equal(getActiveTip(small, env), null);
const fewLow = baseState([...surplus(5), ...Array.from({ length: 25 }, (_, i) => mon(['pidgey', 'zubat', 'onix'][i % 3], 4))]);
assert.equal(evaluateTips(fewLow, env).find(t => t.key === 'sell_surplus').bucket, 0, 'a few ★1-2 are not worth a nag');
const big = baseState([...surplus(8), ...Array.from({ length: 22 }, (_, i) => mon(['pidgey', 'zubat', 'onix'][i % 3], 4))]);
const bigTip = evaluateTips(big, env).find(t => t.key === 'sell_surplus');
assert.equal(bigTip.bucket, 1);
assert.equal(bigTip.vars.count, 8);
assert.equal(bigTip.vars.value, (8 * 100).toLocaleString(), 'announced market value = what the sale list is worth');
assert.equal(bigTip.vars.owned, 31);
assert.deepEqual(bigTip.action, { type: 'bulk_sell', potentials: [1, 2] });
const huge = baseState([...surplus(17), ...Array.from({ length: 20 }, (_, i) => mon(['pidgey', 'zubat'][i % 2], 4))]);
assert.equal(evaluateTips(huge, env).find(t => t.key === 'sell_surplus').bucket, 2, 'the bucket grows with the surplus');

// ── 4. Doublons ★3-4 d'une espèce où l'on a mieux ──
const dupes = baseState([mon('eevee', 5), ...Array.from({ length: 4 }, () => mon('eevee', 3)), ...Array.from({ length: 26 }, (_, i) => mon(['pidgey', 'zubat', 'onix'][i % 3], 5))]);
const dupTip = evaluateTips(dupes, env).find(t => t.key === 'sell_duplicates');
assert.equal(dupTip.bucket, 1);
assert.equal(dupTip.vars.count, 4);
assert.deepEqual(dupTip.action, { type: 'bulk_sell', potentials: [3, 4] });

// ── 5. Priorité, « entendu », palier supérieur, ré-armement ──
const both = baseState([...surplus(8), mon('eevee', 5), ...Array.from({ length: 4 }, () => mon('eevee', 3)), ...Array.from({ length: 20 }, (_, i) => mon(['pidgey', 'zubat', 'onix'][i % 3], 5))]);
const first = getActiveTip(both, env);
assert.equal(first.tip.key, 'sell_surplus', 'surplus ★1-2 comes before duplicates');
assert.equal(first.id, 'tip_sell_surplus:1');
assert.equal(first.tab, 'tabPC');
assert.equal(markTipDone(both, first.tip), true);
assert.equal(markTipDone(both, first.tip), false, 'marking twice changes nothing');
assert.equal(getActiveTip(both, env).tip.key, 'sell_duplicates', 'after hearing the first, the next applies');
markTipDone(both, getActiveTip(both, env).tip);
assert.equal(getActiveTip(both, env), null, 'everything heard: silence, not a repeat');
assert.equal(pruneResolvedTips(both, env), false, 'still unresolved: nothing re-armed');
both.pokemons = both.pokemons.filter(p => !(p.species_en === 'rattata' && p.potential === 1));
assert.equal(pruneResolvedTips(both, env), true, 'selling the surplus re-arms that tip');
assert.equal(both.discoveryProgress.advisorTips.sell_surplus, undefined);
assert.equal(both.discoveryProgress.advisorTips.sell_duplicates, 1, 'the unresolved duplicate tip stays heard');
both.pokemons.push(...Array.from({ length: 9 }, () => mon('rattata', 1)));
assert.equal(getActiveTip(both, env).tip.key, 'sell_surplus', 'a new surplus later is announced again');
const grown = baseState(huge.pokemons, { discoveryProgress: { advisorTips: { sell_surplus: 1 } } });
assert.equal(getActiveTip(grown, env).id, 'tip_sell_surplus:2', 'heard at bucket 1, bucket 2 is news');

// ── 6. Salle d'entraînement ──
const promising = Array.from({ length: 3 }, () => mon('eevee', 4, { level: 8 }));
const trainState = baseState(promising);
const train = evaluateTips(trainState, env).find(t => t.key === 'train_pokemon');
assert.equal(train.bucket, 1);
assert.equal(train.vars.count, 3);
assert.deepEqual(train.action, { type: 'training' });
assert.equal(evaluateTips(baseState(promising.slice(0, 2)), env).find(t => t.key === 'train_pokemon').bucket, 0, 'needs 3 promising Pokémon');
assert.equal(evaluateTips(baseState(Array.from({ length: 3 }, () => mon('eevee', 2, { level: 8 }))), env).find(t => t.key === 'train_pokemon').bucket, 0, '★1-2 are not worth training');
assert.equal(evaluateTips(baseState(Array.from({ length: 3 }, () => mon('eevee', 4, { level: 40 }))), env).find(t => t.key === 'train_pokemon').bucket, 0, 'already high level');
const fullRoom = baseState(promising, { trainingRoom: { pokemon: Array.from({ length: 6 }, (_, i) => `x${i}`), extraSlots: 0 } });
assert.equal(evaluateTips(fullRoom, env).find(t => t.key === 'train_pokemon').bucket, 0, 'no free slot in the training room');
const inUse = baseState(promising, { gang: { bossTeam: promising.map(p => p.id), initialized: true } });
assert.equal(evaluateTips(inUse, env).find(t => t.key === 'train_pokemon').bucket, 0, 'Pokémon already on a team are not "sleeping in the PC"');

// ── 7. Performance : le conseiller rappelle ces filtres à chaque capture ──
const crowd = baseState(Array.from({ length: 5000 }, (_, i) => mon(['rattata', 'pidgey', 'zubat', 'onix', 'eevee'][i % 5], 1 + (i % 5))));
const started = performance.now();
for (let i = 0; i < 10; i++) evaluateTips(crowd, env);
const perCall = (performance.now() - started) / 10;
assert.ok(perCall < 60, `evaluateTips on 5000 Pokémon must stay cheap (got ${perCall.toFixed(1)} ms)`);

// ── 8. Message du conseiller : variables injectées, action, bilingue ──
globalThis.trainerSprite = key => `sprite:${key}`;
const { configureAdvisor, getAdvisorMessage } = await import('../modules/ui/advisor.js');
const advisorState = lang => baseState(big.pokemons, {
  lang, agents: [{ id: 'g', name: 'Zane', spriteKey: 'burglar' }],
  onboarding: { step: ONBOARDING_STEPS.COMPLETED, guideAgentId: 'g' },
});
for (const lang of ['fr', 'en']) {
  const state = advisorState(lang);
  const objective = getActiveTip(state, { ...env, t: (fr, en) => (lang === 'en' ? en : fr) });
  configureAdvisor({ getNextObjective: () => objective });
  const message = getAdvisorMessage(state);
  assert.equal(message.id, 'tip_sell_surplus:1');
  assert.ok(message.tip && message.action?.type === 'bulk_sell');
  assert.ok(!/\{\w+\}/.test(message.line), `no raw placeholder left in "${message.line}"`);
  assert.ok(message.line.includes('31') && message.line.includes('8'), 'owned and count injected');
  assert.ok(message.line.includes((8 * 100).toLocaleString()), 'market value injected');
  assert.ok(message.text.length > 0, 'short text available for the notification');
}
// Tous les conseils ont une ligne FR+EN, un libellé de bouton, et n'utilisent que des variables fournies.
for (const key of ['tip_sell_surplus', 'tip_sell_duplicates', 'tip_train_pokemon', 'agent_struggling']) {
  assert.ok(ADVISOR_LINES[key]?.fr && ADVISOR_LINES[key]?.en, `${key} has both languages`);
}
const provided = new Set(['owned', 'count', 'value', 'agent', 'zone']);
for (const key of ['tip_sell_surplus', 'tip_sell_duplicates', 'tip_train_pokemon']) {
  for (const lang of ['fr', 'en']) {
    for (const [, name] of ADVISOR_LINES[key][lang].matchAll(/\{(\w+)\}/g)) assert.ok(provided.has(name), `${key}.${lang} uses unknown {${name}}`);
  }
}
for (const type of ['bulk_sell', 'training', 'agent_capture_only', 'default']) {
  assert.ok(ADVISOR_COPY.actions[type]?.fr && ADVISOR_COPY.actions[type]?.en, `button label for ${type}`);
}
assert.match(ADVISOR_LINES.agent_struggling.fr, /capture seule/, 'the struggling-Agent advice proposes capture-only');
assert.match(ADVISOR_LINES.agent_struggling.en, /capture-only/);

// ── 9. Action « capture seule » (vrai agent.js) ──
globalThis.ZONE_BY_ID = {}; globalThis.SPECIES_BY_EN = SPECIES;
globalThis.TITLE_REQUIREMENTS = { sergent: { level: 25 }, lieutenant: { level: 50 }, commandant: { level: 75 } };
globalThis.RANK_CHAIN = []; globalThis.AGENT_RANK_LABELS = {}; globalThis.TITLE_BONUSES = {};
let saves = 0;
globalThis.saveState = () => { saves++; };
await import('../modules/systems/agent.js');
const flagEvents = [];
EventBus.on(EVENTS.AGENT_FLAG_CHANGED, event => flagEvents.push(event));
globalThis.state = baseState([], { agents: [{ id: 'weak', name: 'Jessie', level: 3, team: [], combatsLost: 5, combatsWon: 1 }] });
assert.equal(globalThis.setAgentCaptureOnly('nobody'), false, 'unknown Agent');
assert.equal(globalThis.setAgentCaptureOnly('weak'), true);
const weak = globalThis.state.agents[0];
assert.equal(weak.autoCombat, false); assert.equal(weak.autoRaid, false);
assert.notEqual(weak.autoCapture, false, 'capture stays on');
assert.deepEqual(flagEvents.map(e => e.flag).sort(), ['autoCombat', 'autoRaid'], 'only the flags that actually changed are announced');
assert.ok(saves >= 1, 'change is saved');
flagEvents.length = 0;
globalThis.setAgentCaptureOnly('weak');
assert.equal(flagEvents.length, 0, 'idempotent: no duplicate events');
weak.autoCapture = false;
globalThis.setAgentCaptureOnly('weak');
assert.equal(weak.autoCapture, true, 'a capture-disabled Agent is switched back to capturing');

// ── 10. Chaîne d'objectifs réelle : Agent en difficulté > palier > conseils ──
globalThis.document ??= { addEventListener() {}, getElementById: () => null, hidden: false };  // sessionObjectives enregistre des écouteurs à l'import
globalThis.window ??= { addEventListener() {} };
await import('../modules/systems/sessionObjectives.js');
const getNextObjective = (...args) => globalThis.getNextObjective(...args);
globalThis.ZONES = [];
globalThis.openZones = new Set();
globalThis.isZoneUnlocked = () => true;
globalThis.getZoneMastery = () => 1;
const rich = () => baseState([...surplus(8), ...Array.from({ length: 22 }, (_, i) => mon(['pidgey', 'zubat', 'onix'][i % 3], 4))], {
  gang: { bossTeam: ['a', 'b', 'c'], initialized: true, money: 1e6, reputation: 5 },
  agents: [{ id: 'ag', name: 'Zane', level: 5, team: [], combatsLost: 0, combatsWon: 0 }],
  onboarding: { step: ONBOARDING_STEPS.COMPLETED }, zones: {}, pokedex: {},
});
globalThis.state = rich();
assert.equal(getNextObjective().id, 'tip_sell_surplus:1', 'surplus tip reaches the real objective chain');
globalThis.state = rich();
globalThis.state.agents[0].combatsLost = 4;
assert.match(getNextObjective().id, /^agent_struggling:/, 'a struggling Agent outranks the sell tip');
assert.deepEqual(getNextObjective().action, { type: 'agent_capture_only', agentId: 'ag' });
globalThis.state.agents[0].autoCombat = false;
assert.equal(getNextObjective().id, 'tip_sell_surplus:1', 'once capture-only, the Agent is no longer reported as struggling');
globalThis.state = rich();
markTipDone(globalThis.state, { key: 'sell_surplus', bucket: 1 });
assert.ok(!getNextObjective().id.startsWith('tip_'), 'heard tips fall out of the objective chain');

console.log(`advisor tips: ${comparisons} sell-filter comparisons identical to the old modal, thresholds, exclusions, priority, re-arming, actions OK`);
