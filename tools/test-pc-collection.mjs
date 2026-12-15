import assert from 'node:assert/strict';
import { I18N } from '../data/i18n-data.js';
import { configurePcPokedex, filterPCBySpecies, renderPokedexTab, renderPCTab, renderPokemonGrid } from '../modules/ui/pcPokedex.js';

// Minimal DOM for the real grid and panel handlers. Never load sprites or storage.
function element(dataset = {}) {
  return {
    dataset, style: {}, classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(event, handler) { this[event] = handler; },
    querySelectorAll: () => [],
  };
}
globalThis.t = (key, args) => args ? `${key} ${JSON.stringify(args)}` : key;
const grid = element(), panel = element(), filter = { value: 'pot2' }, search = { value: '' };
const controls = {
  pokemonGrid: grid, pokemonDetail: panel, pcFilter: filter, pcSearch: search,
  pcToolbar: element(), pcGroupChk: element(), btnGroupFav: element(),
  grpIncludeShiny: element(), btnGroupSellAll: element(), btnSellGroupMulti: element(),
};
let cards;
Object.defineProperty(grid, 'innerHTML', {
  set(html) {
    this.html = html;
    cards = [...html.matchAll(/data-(group-species|pk-id)="([^"]+)"/g)]
      .map(([, key, id]) => element(key === 'pk-id' ? { pkId: id } : { groupSpecies: id }));
  },
});
grid.querySelectorAll = () => cards;
const species = { eevee: { en: 'eevee', fr: 'Évoli', dex: 133 }, mew: { en: 'mew', fr: 'Mew', dex: 151 } };
const pokemons = ['free', 'hidden', 'team', 'training', 'pension', 'shiny', 'fav', 'away', 'other']
  .map(id => ({
    id, species_en: id === 'other' ? 'mew' : 'eevee', level: 5, potential: id === 'hidden' ? 5 : 2,
    shiny: id === 'shiny', homesick: id === 'away', favorite: id === 'fav',
  }));
const state = { pokemons, gang: { bossTeam: ['team'] }, agents: [], inventory: {}, trainingRoom: { pokemon: ['training'] } };
let sold;
configurePcPokedex({
  document: { getElementById: id => controls[id], querySelector: () => null },
  getState: () => state, getSpeciesMap: () => species, getEvolutionsBySpecies: () => ({}),
  getPensionSlotIds: () => new Set(['pension']), pokeSprite: () => '', speciesName: en => species[en].fr,
  calculatePrice: () => 10, showConfirm: (_, yes) => yes(), sellPokemon: ids => { sold = ids; },
  updateTopBar() {}, saveState() {},
});

renderPCTab();
controls.pcGroupChk.change({ target: { checked: true } });
cards[0].click({});
assert.doesNotMatch(panel.innerHTML, /data-pk-id="hidden"/);
assert.match(panel.innerHTML, /id="btnGroupSellAll"/);
controls.btnGroupSellAll.click();
assert.deepEqual(sold, ['free']);
cards[0].click({});
controls.grpIncludeShiny.change({ target: { checked: true } });
cards[1].click({});
cards[0].click({});
assert.doesNotMatch(panel.innerHTML, /id="grpIncludeShiny" checked/);
cards[0].click({ ctrlKey: true });
cards[1].click({ ctrlKey: true });
assert.match(panel.innerHTML, /id="btnSellGroupMulti"/);
controls.btnSellGroupMulti.click();
assert.deepEqual(sold, ['free', 'other']);
cards[0].click({});
controls.btnGroupFav.click();
assert.equal(pokemons[0].favorite, true);
assert.equal(pokemons[1].favorite, false);

assert.match(grid.html, /Lv\.5/);
pokemons[0].level = 6;
renderPokemonGrid();
assert.match(grid.html, /Lv\.6/);
controls.pcGroupChk.change({ target: { checked: false } });
const unchanged = cards;
renderPokemonGrid();
assert.equal(cards, unchanged);
pokemons[0].favorite = false;
renderPokemonGrid();
assert.notEqual(cards, unchanged);
pokemons[0].id = 'replacement';
renderPokemonGrid();
assert.equal(cards[0].dataset.pkId, 'replacement');
assert.equal(cards.length, 8);

// A normal click opens a full detail sheet, outside this small DOM fixture.
controls.pokemonDetail = null;
cards[3].click({});
controls.pokemonDetail = panel;
cards[0].click({ shiftKey: true });
assert.match(panel.innerHTML, /pc_selected_count {"n":4}/);
assert.match(panel.innerHTML, /pc_sellable_count {"n":1}/);
cards[2].click({ metaKey: true });
assert.match(panel.innerHTML, /pc_selected_count {"n":3}/);

controls.pcResults = element();
controls.pcClearFilters = element();
pokemons[0].nick = 'Éclair';
for (const [query, count] of [[' EVOLI ', 7], ['eevee', 7], ['eclair', 1], ['#133', 7], ['#151', 1], ['#15', 0]]) {
  search.value = query;
  renderPokemonGrid();
  assert.equal(cards.length, count, query);
  assert.equal(controls.pcResults.textContent, 'pc_matches ' + JSON.stringify({ n: count, total: 9 }));
  assert.equal(controls.pcClearFilters.hidden, false);
}
assert.match(grid.html, /pc_no_result/);
filter.value = 'shiny';
configurePcPokedex({
  setPcView: view => assert.equal(view, 'grid'),
  switchTab(tab) { assert.equal(tab, 'tabPC'); renderPCTab(); },
});
filterPCBySpecies('eevee');
assert.equal(filter.value, 'all');
assert.equal(search.value, '#133');
assert.equal(cards.length, 8);
search.value = '';
renderPokemonGrid();
assert.equal(controls.pcClearFilters.hidden, true);

const dex = controls.pokedexGrid = element();
dex.style.removeProperty = () => {};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '60px' });
controls.dexCounter = element();
controls.dexFilterBar = element();
controls.dexSearchInput = element();
state.pokedex = {};
configurePcPokedex({
  getSpeciesList: () => [...Object.values(species), { en: 'pikachu', fr: 'Pikachu', dex: 25 }],
  getDexKantoCaught: () => 0, getDexJohtoCaught: () => 0, getDexNationalCaught: () => 0,
  getShinySpeciesCount: () => 0, getKantoDexSize: () => 151, getNationalDexSize: () => 493,
});
controls.dexSearchInput.value = '#025';
renderPokedexTab();
assert.match(dex.innerHTML, /data-dex-en="pikachu"/);
assert.doesNotMatch(dex.innerHTML, /data-dex-en="eevee"/);
controls.dexSearchInput.value = ' evoli ';
controls.dexSearchInput.input();
assert.match(dex.innerHTML, /data-dex-en="eevee"/);
for (const key of ['pc_group', 'pc_entire_collection', 'pc_search_hint', 'dex_search_hint', 'pc_matches', 'pc_clear_filters']) {
  assert.ok(I18N[key].fr && I18N[key].en, key);
}
console.log('PC and Pokédex collection checks passed');
