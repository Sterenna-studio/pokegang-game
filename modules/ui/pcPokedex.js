// ════════════════════════════════════════════════════════════════
//  PC / POKÉDEX UI MODULE
//  Extracted from app.js — PC tab, Pokédex tab, event feed, player stats
// ════════════════════════════════════════════════════════════════
//
//  app.js injects runtime dependencies through configurePcPokedex().
//  Legacy global exports are centralized in app.js while older modules migrate.
// ════════════════════════════════════════════════════════════════

import { getDexDesc } from '../../data/dex-helpers.js';
import { BASE_SHINY_RATE, AURA_SHINY_RATE, CHROMA_CHARM_MULT } from '../../data/gameplay-config-data.js';
import { TRAINER_TYPES } from '../../data/trainers-data.js';

import { EventBus, EVENTS } from '../core/eventBus.js';
import { esc as _esc } from '../core/escape.js';
import { requestSimulationSave, resolveSimulationContext } from '../core/simulationContext.js';
import {
  getEggIncubationAgent,
  getEggIncubationSummary,
  recordEggHatched,
  reconcileEggIncubationAssignments,
  startEggIncubation,
  tryAutoIncubateWithAgents,
} from '../systems/eggIncubation.js';
import { getLv100Data as _getLv100Data } from '../systems/pokemonRating.js';
import { renderTopPowerView as _renderTopPower } from './pcTopPower.js';
import { computeSellCandidates } from '../systems/sellCandidates.js';

const _notify = (msg, type = '') => EventBus.emit(EVENTS.UI_NOTIFY,        { msg, type });
const _dirty  = ()               => EventBus.emit(EVENTS.STATE_DIRTY);
const _topBar = ()               => EventBus.emit(EVENTS.UI_TOPBAR_UPDATE);
const _save   = ()               => globalThis.saveState?.();
const _t      = (...a)           => globalThis.t?.(...a) ?? a[0];


let pcPokedexContext = {};

function configurePcPokedex(ctx = {}) {
  pcPokedexContext = { ...pcPokedexContext, ...ctx };
}

function requireContext(name) {
  const value = pcPokedexContext[name];
  if (value === undefined) {
    throw new Error(`[pcPokedex] Missing context dependency: ${name}`);
  }
  return value;
}

function getState() {
  return requireContext('getState')();
}

function getActiveTab() {
  return requireContext('getActiveTab')();
}

function getDocument() {
  return requireContext('document');
}

function getSpeciesList() {
  return requireContext('getSpeciesList')();
}

function getSpeciesMap() {
  return requireContext('getSpeciesMap')();
}

function getWindow() {
  return requireContext('window');
}

function getPcView() {
  return requireContext('getPcView')();
}

function setPcView(value) {
  requireContext('setPcView')(value);
  return value;
}

function getEvolutionsBySpecies() {
  return requireContext('getEvolutionsBySpecies')();
}

function getPotentialUpgradeCosts() {
  return requireContext('getPotentialUpgradeCosts')();
}

function getNatures() {
  return requireContext('getNatures')();
}

function getBalls() {
  return requireContext('getBalls')();
}

function getZones() {
  return requireContext('getZones')();
}

function getZoneById() {
  return requireContext('getZoneById')();
}

function getKantoDexSize() {
  return requireContext('getKantoDexSize')();
}

function getJohtoDexSize() {
  return requireContext('getJohtoDexSize')();
}

function getNationalDexSize() {
  return requireContext('getNationalDexSize')();
}

function callContext(name, ...args) {
  const fn = requireContext(name);
  return typeof fn === 'function' ? fn(...args) : undefined;
}

function saveState() { return callContext('saveState'); }
function notify(...args) { return callContext('notify', ...args); }
function showConfirm(...args) { return callContext('showConfirm', ...args); }
function switchTab(...args) { return callContext('switchTab', ...args); }
function updateTopBar() { return callContext('updateTopBar'); }
function t(...args) { return callContext('t', ...args) ?? args[0]; }
function calculateStats(pokemon) { return callContext('calculateStats', pokemon) ?? pokemon.stats ?? {}; }
function evolvePokemon(pokemon, targetEN) { return callContext('evolvePokemon', pokemon, targetEN); }
function tryAutoEvolution(pokemon, opts) { return callContext('tryAutoEvolution', pokemon, opts); }
function rollMoves(speciesEN) { return callContext('rollMoves', speciesEN) ?? []; }
function getPokemonPower(pokemon) { return callContext('getPokemonPower', pokemon) ?? 0; }
function getBaseSpecies(en) { return callContext('getBaseSpecies', en) ?? en; }
function makePokemon(...args) { return callContext('makePokemon', ...args); }
function speciesName(en) { return callContext('speciesName', en) ?? en; }
function typeFr(type) { return callContext('typeFr', type) ?? type; }
function pokeSprite(en, shiny = false) { return callContext('pokeSprite', en, shiny) ?? ''; }
function calculatePrice(pokemon) { return callContext('calculatePrice', pokemon) ?? 0; }
function getMarketSaturation(species) { return callContext('getMarketSaturation', species) ?? 0; }
function removePokemonFromAllAssignments(...args) { return callContext('removePokemonFromAllAssignments', ...args); }
function sellPokemon(...args) { return callContext('sellPokemon', ...args); }
function getPensionSlotIds() { return callContext('getPensionSlotIds') ?? new Set(); }
function getMaxPensionSlots() { return callContext('getMaxPensionSlots') ?? 2; }
function openAssignToPicker(...args) { return callContext('openAssignToPicker', ...args); }
function renderAgentsTab() { return callContext('renderAgentsTab'); }
function renderGangTab() { return callContext('renderGangTab'); }
function renderLabTabInEl(...args) { return callContext('renderLabTabInEl', ...args); }
function renderTrainingTab(...args) { return callContext('renderTrainingTab', ...args); }
function renderPensionView(...args) { return callContext('renderPensionView', ...args); }
function eggSprite(...args) { return callContext('eggSprite', ...args) ?? ''; }
function eggImgTag(...args) { return callContext('eggImgTag', ...args) ?? ''; }
function getDexKantoCaught() { return callContext('getDexKantoCaught') ?? 0; }
function getDexJohtoCaught() { return callContext('getDexJohtoCaught') ?? 0; }
function getDexNationalCaught() { return callContext('getDexNationalCaught') ?? 0; }
function getShinySpeciesCount() { return callContext('getShinySpeciesCount') ?? 0; }
function playSfx(key) {
  return requireContext('playSfx')(key);
}

const state = new Proxy({}, {
  get(_target, prop) {
    return getState()?.[prop];
  },
  set(_target, prop, value) {
    const current = getState();
    if (!current) return false;
    current[prop] = value;
    return true;
  },
  ownKeys() {
    return Reflect.ownKeys(getState() ?? {});
  },
  getOwnPropertyDescriptor(_target, prop) {
    const current = getState() ?? {};
    return Object.getOwnPropertyDescriptor(current, prop) || {
      configurable: true,
      enumerable: true,
      writable: true,
      value: current[prop],
    };
  },
});

const document = new Proxy({}, {
  get(_target, prop) {
    const doc = getDocument();
    const value = doc?.[prop];
    return typeof value === 'function' ? value.bind(doc) : value;
  },
});

const window = new Proxy({}, {
  get(_target, prop) {
    const win = getWindow();
    const value = win?.[prop];
    return typeof value === 'function' ? value.bind(win) : value;
  },
});

function createObjectProxy(getter) {
  return new Proxy({}, {
    get(_target, prop) {
      return getter()?.[prop];
    },
    ownKeys() {
      return Reflect.ownKeys(getter() ?? {});
    },
    getOwnPropertyDescriptor(_target, prop) {
      const source = getter() ?? {};
      return Object.getOwnPropertyDescriptor(source, prop) || {
        configurable: true,
        enumerable: true,
        writable: true,
        value: source[prop],
      };
    },
  });
}

function createArrayProxy(getter) {
  return new Proxy([], {
    get(_target, prop) {
      const list = getter() ?? [];
      const value = list[prop];
      return typeof value === 'function' ? value.bind(list) : value;
    },
    ownKeys() {
      return Reflect.ownKeys(getter() ?? []);
    },
    getOwnPropertyDescriptor(_target, prop) {
      const list = getter() ?? [];
      return Object.getOwnPropertyDescriptor(list, prop) || {
        configurable: true,
        enumerable: true,
        writable: true,
        value: list[prop],
      };
    },
  });
}

const POKEMON_GEN1 = new Proxy([], {
  get(_target, prop) {
    const list = getSpeciesList();
    const value = list?.[prop];
    return typeof value === 'function' ? value.bind(list) : value;
  },
  ownKeys() {
    return Reflect.ownKeys(getSpeciesList());
  },
  getOwnPropertyDescriptor(_target, prop) {
    const list = getSpeciesList();
    return Object.getOwnPropertyDescriptor(list, prop) || {
      configurable: true,
      enumerable: true,
      writable: true,
      value: list[prop],
    };
  },
});

const SPECIES_BY_EN = new Proxy({}, {
  get(_target, prop) {
    return getSpeciesMap()?.[prop];
  },
  ownKeys() {
    return Reflect.ownKeys(getSpeciesMap());
  },
  getOwnPropertyDescriptor(_target, prop) {
    const map = getSpeciesMap();
    return Object.getOwnPropertyDescriptor(map, prop) || {
      configurable: true,
      enumerable: true,
      writable: true,
      value: map[prop],
    };
  },
});

const EVO_BY_SPECIES = createObjectProxy(getEvolutionsBySpecies);
const POT_UPGRADE_COSTS = createArrayProxy(getPotentialUpgradeCosts);
const NATURES = createObjectProxy(getNatures);
const BALLS = createObjectProxy(getBalls);
const ZONES = createArrayProxy(getZones);
const ZONE_BY_ID = createObjectProxy(getZoneById);

// 17.  UI — PC TAB
// ════════════════════════════════════════════════════════════════

let pcSelectedId = null;
let pcSelectedIds = new Set(); // Ctrl/Shift+click multi-selection
let _pcAnchorId = null;   // ancre pour la sélection par plage (Shift+click)
let _pcSelectedGroups = new Set(); // multi-sélection en mode groupé
let pcPage = 0;
let pcGridCols = 6;   // colonnes de la grille (configurable)
let pcGridRows = 6;   // lignes par page (configurable)
let pcGroupMode = false; // regroupement par espèce
let pcGroupSpecies = null; // espèce sélectionnée en mode groupe
let _pcLastRenderKey = ''; // tracks last filter/sort/page combo to avoid unnecessary rebuilds
// (version v2 de la fiche Pokémon validée — anciens v1/v3 retirés)

function resetPcSelection() {
  pcSelectedId = null;
  pcSelectedIds.clear();
  _pcAnchorId = null;
  _pcSelectedGroups.clear();
  pcGroupSpecies = null;
  _grpPotFilter = 0;
  _grpIncludeShiny = false;
}

// Helper exposé sur globalThis pour les modules externes (ex: pcTopPower.js)
// qui veulent pré-sélectionner un Pokémon et basculer vers la vue grille.
function _pcSetSelectedIds(ids) {
  resetPcSelection();
  if (Array.isArray(ids) && ids.length) {
    ids.forEach(id => pcSelectedIds.add(id));
    pcSelectedId = ids[0];
  } else {
    pcSelectedId = null;
  }
}
Object.assign(globalThis, {
  _pcSetSelectedIds,
  // Wrappers d'API exposés pour les sous-modules (pcTopPower, etc.) qui ont
  // besoin de piloter la vue PC sans dépendance directe vers app.js.
  setPcView:   (v) => setPcView(v),
  renderPCTab: () => renderPCTab(),
});

function resetPcRenderCache() {
  _pcLastRenderKey = '';
}

function setPcPage(value = 0) {
  pcPage = Math.max(0, Number(value) || 0);
  return pcPage;
}

// ── Filter PC to a specific species (from detail panel or Pokédex) ──
function filterPCBySpecies(species_en) {
  resetPcSelection();
  setPcView('grid');
  const searchEl = document.getElementById('pcSearch');
  const filterEl = document.getElementById('pcFilter');
  const dex = SPECIES_BY_EN[species_en]?.dex;
  if (searchEl) searchEl.value = dex == null ? speciesName(species_en) : '#' + String(dex).padStart(3, '0');
  if (filterEl) filterEl.value = 'all';
  pcGroupMode = false;
  pcPage = 0;
  _pcLastRenderKey = '';
  switchTab('tabPC');
}

// ── Context Menu ──────────────────────────────────────────────
let ctxMenu = null;
function showContextMenu(x, y, items) {
  closeContextMenu();
  ctxMenu = document.createElement('div');
  ctxMenu.id = 'ctxMenu';
  ctxMenu.style.cssText = `position:fixed;left:${x}px;top:${y}px;background:var(--bg-panel);border:1px solid var(--border);border-radius:var(--radius-sm);z-index:9000;min-width:150px;box-shadow:0 4px 12px rgba(0,0,0,.5);overflow:hidden`;
  ctxMenu.innerHTML = items.filter(it => it !== '---').map(it =>
    `<div class="ctx-item" data-action="${it.action}" style="padding:8px 14px;font-size:11px;cursor:pointer;white-space:nowrap">${it.label}</div>`
  ).join('');
  document.body.appendChild(ctxMenu);
  const actionMap = {};
  items.forEach(it => { if (it !== '---' && it.action) actionMap[it.action] = it.fn; });
  ctxMenu.querySelectorAll('.ctx-item').forEach(el => {
    el.addEventListener('mouseenter', () => el.style.background = 'rgba(255,255,255,.07)');
    el.addEventListener('mouseleave', () => el.style.background = '');
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const fn = actionMap[el.dataset.action];
      if (fn) fn();
      closeContextMenu();
    });
  });
  requestAnimationFrame(() => {
    if (!ctxMenu) return;
    const r = ctxMenu.getBoundingClientRect();
    if (r.right > window.innerWidth) ctxMenu.style.left = (x - r.width) + 'px';
    if (r.bottom > window.innerHeight) ctxMenu.style.top = (y - r.height) + 'px';
  });
  setTimeout(() => document.addEventListener('click', closeContextMenu, { once: true }), 0);
}
function closeContextMenu() {
  ctxMenu?.remove();
  ctxMenu = null;
}

// ── Game Event Feed ─────────────────────────────────────────────
// Remplace l'ancien battleLog — reçoit toutes les catégories d'événements.
// Appelé via pushFeedEvent({ category, title, detail?, win? })
const gameFeed = [];
const FEED_MAX = 100;
let feedFilter = 'all';

const FEED_CAT = {
  combat:  { icon: '⚔', labelKey: 'pc_feed_combat' },
  capture: { icon: '🔴', labelKey: 'pc_feed_capture' },
  agent:   { icon: '🕵', labelKey: 'pc_feed_agent' },
  loot:    { icon: '💰', labelKey: 'pc_feed_loot' },
  zone:    { icon: '🗺', labelKey: 'pc_feed_zone' },
  system:  { icon: '⚙', labelKey: 'pc_feed_system' },
};

function _exportFeed() {
  const state = globalThis.state;
  const ts = new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-');
  const payload = {
    exportedAt: new Date().toISOString(),
    gang: state?.gang?.name ?? 'unknown',
    boss: state?.gang?.bossName ?? 'unknown',
    reputation: state?.gang?.reputation ?? 0,
    eventCount: gameFeed.length,
    events: gameFeed,
    textLog: state?.log ?? [],
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pokegang-logs-${ts}.json`;
  a.click();
  URL.revokeObjectURL(url);
  _notify(_t('pc_logs_exported'), 'success');
}

function pushFeedEvent({ category = 'system', title = '', detail = '', win = null, ...extra } = {}) {
  const cat = FEED_CAT[category] || FEED_CAT.system;
  gameFeed.unshift({ ts: Date.now(), category, icon: cat.icon, title, detail, win, ...extra });
  if (gameFeed.length > FEED_MAX) gameFeed.pop();
  if (getActiveTab() === 'tabBattleLog') renderEventsTab();
}

let feedWinFilter = 'all'; // 'all' | 'win' | 'loss'

function renderEventsTab() {
  const filtersEl = document.getElementById('feedFilters');
  const listEl    = document.getElementById('feedList');
  if (!listEl) return;

  // Wire export button once
  const exportBtn = document.getElementById('feedExportBtn');
  if (exportBtn && !exportBtn.dataset.wired) {
    exportBtn.dataset.wired = '1';
    exportBtn.addEventListener('click', _exportFeed);
  }

  if (filtersEl && !filtersEl.dataset.wired) {
    filtersEl.dataset.wired = '1';
    const cats = ['all', ...Object.keys(FEED_CAT)];
    const winFilterHtml = `
      <div class="feed-win-filters" style="display:flex;gap:4px;margin-left:auto">
      <button class="feed-filter-btn" data-wf="all">${_t('pc_feed_all')}</button>
      <button class="feed-filter-btn" data-wf="win" style="color:var(--green)">✓ ${_t('pc_feed_win_short')}</button>
      <button class="feed-filter-btn" data-wf="loss" style="color:var(--red)">✗ ${_t('pc_feed_loss_short')}</button>
      </div>`;
    filtersEl.innerHTML = cats.map(c => {
      const label = c === 'all' ? _t('pc_feed_all') : (FEED_CAT[c].icon + ' ' + _t(FEED_CAT[c].labelKey));
      return `<button class="feed-filter-btn" data-ff="${c}">${label}</button>`;
    }).join('') + winFilterHtml;
    filtersEl.querySelectorAll('[data-ff]').forEach(btn => {
      btn.addEventListener('click', () => { feedFilter = btn.dataset.ff; renderEventsTab(); });
    });
    filtersEl.querySelectorAll('[data-wf]').forEach(btn => {
      btn.addEventListener('click', () => { feedWinFilter = btn.dataset.wf; renderEventsTab(); });
    });
  }
  // Highlight active filters
  filtersEl?.querySelectorAll('[data-ff]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.ff === feedFilter);
  });
  filtersEl?.querySelectorAll('[data-wf]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.wf === feedWinFilter);
  });

  let filtered = feedFilter === 'all' ? gameFeed : gameFeed.filter(e => e.category === feedFilter);
  if (feedWinFilter === 'win')  filtered = filtered.filter(e => e.win === true);
  if (feedWinFilter === 'loss') filtered = filtered.filter(e => e.win === false);

  if (filtered.length === 0) {
    listEl.innerHTML = `<div style="color:var(--text-dim);text-align:center;padding:24px;font-size:9px">${_t('pc_feed_no_event')}</div>`;
    return;
  }

  listEl.innerHTML = filtered.map((e, i) => {
    const time  = new Date(e.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const color = e.win === true ? 'var(--green)' : e.win === false ? 'var(--red)' : 'var(--text)';
    const hasExpandable = e.detail || e.combatLog?.length || e.species_en;

    // Capture entry: show sprite + stars + level
    let captureHtml = '';
    if (e.category === 'capture' && e.species_en) {
      const stars = '★'.repeat(e.potential || 0) + '☆'.repeat(5 - (e.potential || 0));
      const shinyGlow   = e.shiny ? 'filter:drop-shadow(0 0 5px var(--gold))' : '';
      const shinyBorder = e.shiny ? 'border:1px solid var(--gold);border-radius:4px;' : '';
      const levelTag    = e.level ? _t('pc_level_short', { level: e.level }) + ' ' : '';
      captureHtml = `<div class="feed-capture-preview" style="display:flex;align-items:center;gap:8px;margin-top:4px;padding:4px 6px;background:${e.shiny ? 'rgba(255,204,90,.08)' : 'rgba(255,255,255,.04)'};border-radius:6px;${shinyBorder}">
        <img src="${pokeSprite(e.species_en, e.shiny)}" style="width:36px;height:36px;image-rendering:pixelated;${shinyGlow}" alt="${e.species_en}">
        <div style="display:flex;flex-direction:column;gap:1px">
          <span style="font-family:var(--font-pixel);font-size:9px;color:${e.shiny ? 'var(--gold)' : 'var(--text)'}">${levelTag}${stars}</span>
          ${e.detail ? `<span style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim)">${e.detail}</span>` : ''}
        </div>
      </div>`;
    }

    // Combat log — affiché directement, un round à la fois
    let combatLogHtml = '';
    if (e.combatLog?.length) {
      combatLogHtml = `<div class="feed-combat-log" style="margin-top:6px;border-top:1px solid var(--border);padding-top:4px;max-height:160px;overflow-y:auto">
        ${e.combatLog.map(line => `<div style="font-family:var(--font-pixel);font-size:8px;color:var(--text-dim);margin-bottom:2px;line-height:1.4">${line}</div>`).join('')}
      </div>`;
    }

    return `<div class="feed-entry${hasExpandable ? ' feed-has-detail' : ''}" data-fi="${i}">
      <span class="feed-icon">${e.icon}</span>
      <div class="feed-body">
        <div class="feed-title" style="color:${e.shiny && e.category === 'capture' ? 'var(--gold)' : color}">${e.title}</div>
        ${e.detail && e.category !== 'capture' ? `<div class="feed-detail">${e.detail}</div>` : ''}
        ${captureHtml}
        ${combatLogHtml}
      </div>
      <span class="feed-time">${time}</span>
    </div>`;
  }).join('');

  // Toggle detail on click
  listEl.querySelectorAll('.feed-entry.feed-has-detail').forEach(el => {
    el.addEventListener('click', () => el.classList.toggle('feed-open'));
  });
}

// Compatibility shim for legacy addBattleLogEntry calls (gym auto-raids, etc.)
function addBattleLogEntry(entry) {
  const zoneName = entry.zoneName || '?';
  const result   = entry.win
    ? `+${entry.reward || 0}₽ +${entry.repGain || 0}rep`
    : _t('pc_defeat');
  pushFeedEvent({
    category: 'combat',
    title: _t('pc_feed_battle_result', { result: entry.win ? _t('pc_victory') : _t('pc_defeat'), zone: zoneName, detail: result }),
    detail: (entry.lines || []).join(' · '),
    win: !!entry.win,
  });
}

function openProtectedSpeciesModal() {
  const existing = document.getElementById('protectedSpeciesModal');
  if (existing) existing.remove();

  // Build unique species list from owned pokémon, sorted by name
  const owned = [...new Set(state.pokemons.map(p => p.species_en))].sort((a, b) => {
    const na = speciesName(a), nb = speciesName(b);
    return na.localeCompare(nb);
  });

  const modal = document.createElement('div');
  modal.id = 'protectedSpeciesModal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:9500;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;';

  function buildHTML() {
    const protected_ = state.settings?.protectedSpecies || [];
    const rows = owned.map(sp_en => {
      const isProtected = protected_.includes(sp_en);
      const sp = SPECIES_BY_EN[sp_en];
      const rarityCol = { common:'#aaa', uncommon:'#5be06c', rare:'#5b9be0', very_rare:'#c05be0', legendary:'#ffcc5a' }[sp?.rarity] || '#aaa';
      return `<label style="display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:var(--radius-sm);cursor:pointer;${isProtected ? 'background:rgba(255,255,255,.05)' : ''}">
        <input type="checkbox" data-species="${sp_en}" ${isProtected ? 'checked' : ''} style="accent-color:var(--gold);flex-shrink:0">
        <span style="font-size:9px;flex:1">${speciesName(sp_en)}</span>
        <span style="font-size:8px;color:${rarityCol}">${sp?.rarity === 'legendary' ? '🌟' : ''}</span>
      </label>`;
    }).join('');

    const count = protected_.filter(s => owned.includes(s)).length;
    return `<div style="background:var(--bg-panel);border:2px solid var(--border);border-radius:var(--radius);padding:20px 22px;max-width:340px;width:92%;display:flex;flex-direction:column;gap:12px;font-family:var(--font-pixel)">
      <div style="display:flex;align-items:center;justify-content:space-between">
      <div style="font-size:12px;color:var(--text)">🛡 ${_t('pc_protected_species')}</div>
        <div style="font-size:8px;color:var(--text-dim)">${count} / ${owned.length}</div>
      </div>
    <div style="font-size:8px;color:var(--text-dim);line-height:1.5">${_t('pc_protected_species_hint')}</div>
      <div style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:2px;padding-right:4px">
      ${owned.length > 0 ? rows : `<div style="font-size:9px;color:var(--text-dim);text-align:center;padding:20px">${_t('pc_empty')}</div>`}
      </div>
      <div style="display:flex;gap:6px;justify-content:flex-end">
      <button id="psmClearAll" style="font-size:9px;padding:6px 10px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">${_t('pc_remove_all')}</button>
      <button id="psmClose" style="font-size:9px;padding:6px 14px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text);cursor:pointer">${_t('pc_close')}</button>
      </div>
    </div>`;
  }

  function refresh() { modal.innerHTML = buildHTML(); bindEvents(); }

  function bindEvents() {
    modal.querySelectorAll('[data-species]').forEach(cb => {
      cb.addEventListener('change', () => {
        if (!state.settings.protectedSpecies) state.settings.protectedSpecies = [];
        if (cb.checked) {
          if (!state.settings.protectedSpecies.includes(cb.dataset.species))
            state.settings.protectedSpecies.push(cb.dataset.species);
        } else {
          state.settings.protectedSpecies = state.settings.protectedSpecies.filter(s => s !== cb.dataset.species);
        }
        saveState();
        refresh();
      });
    });
    document.getElementById('psmClearAll')?.addEventListener('click', () => {
      state.settings.protectedSpecies = [];
      saveState();
      refresh();
    });
    document.getElementById('psmClose')?.addEventListener('click', () => modal.remove());
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  }

  modal.innerHTML = buildHTML();
  document.body.appendChild(modal);
  bindEvents();
}

// `options.potentials` : étoiles préselectionnées (le conseiller ouvre le modal sur ★1-2 ou ★3-4).
function openBulkSellModal(options = {}) {
  const existing = document.getElementById('bulkSellModal');
  if (existing) existing.remove();

  // Default filter state
  const startPotentials = Array.isArray(options?.potentials) && options.potentials.length ? options.potentials : [1, 2];
  let potFilter       = new Set(startPotentials); // potentials to sell
  let keepBest        = true;            // keep ≥1 top-potential per species
  let keepFav         = true;
  let keepTeam        = true;            // covers team + training + pension
  let keepShiny       = true;            // keep shinies by default
  let keepLegendary   = true;            // keep legendaries by default

  // Les filtres vivent dans sellCandidates.js : le conseiller annonce exactement ce chiffre.
  function computeSellList() {
    return computeSellCandidates(state, { potentials: potFilter, keepBest, keepFav, keepTeam, keepShiny, keepLegendary },
      { speciesByEn: SPECIES_BY_EN, pensionIds: getPensionSlotIds() });
  }

  const modal = document.createElement('div');
  modal.id = 'bulkSellModal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:9500;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;';

  function buildHTML() {
    const list  = computeSellList();
    const total = list.reduce((s, pk) => s + calculatePrice(pk), 0);
    const potLabels = [1, 2, 3, 4, 5].map(n =>
      `<label style="display:flex;align-items:center;gap:4px;cursor:pointer;font-size:9px">
        <input type="checkbox" data-pot="${n}" ${potFilter.has(n) ? 'checked' : ''} style="accent-color:var(--gold)">
        ${'★'.repeat(n)}
      </label>`
    ).join('');

    return `<div style="background:var(--bg-panel);border:2px solid var(--gold-dim);border-radius:var(--radius);padding:22px 24px;max-width:380px;width:92%;display:flex;flex-direction:column;gap:14px;font-family:var(--font-pixel)">
      <div style="font-size:12px;color:var(--gold)">💸 ${_t('pc_bulk_sell')}</div>

      <div>
      <div style="font-size:8px;color:var(--text-dim);margin-bottom:6px">${_t('pc_sell_potentials').toUpperCase()}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">${potLabels}</div>
      </div>

      <div style="display:flex;flex-direction:column;gap:6px">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:9px">
          <input type="checkbox" id="bsmKeepBest" ${keepBest ? 'checked' : ''} style="accent-color:var(--gold)">
          ${_t('pc_keep_best_species')}
        </label>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:9px">
          <input type="checkbox" id="bsmKeepFav" ${keepFav ? 'checked' : ''} style="accent-color:var(--gold)">
          ${_t('pc_keep_favorites')}
        </label>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:9px">
          <input type="checkbox" id="bsmKeepTeam" ${keepTeam ? 'checked' : ''} style="accent-color:var(--gold)">
          ${_t('pc_keep_assignments')}
        </label>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:9px">
          <input type="checkbox" id="bsmKeepShiny" ${keepShiny ? 'checked' : ''} style="accent-color:var(--gold)">
          ✨ ${_t('pc_keep_shinies')}
        </label>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:9px">
          <input type="checkbox" id="bsmKeepLegendary" ${keepLegendary ? 'checked' : ''} style="accent-color:var(--gold)">
          🌟 ${_t('pc_keep_legendaries')}
        </label>
      </div>

      <div id="bsmPreview" style="padding:8px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);text-align:center">
        <span style="font-size:11px;color:var(--gold)">${_t('pc_pokemon_total_value', { n: list.length, total: total.toLocaleString() })}</span>
      </div>

      <div style="display:flex;gap:8px;justify-content:flex-end">
      <button id="bsmCancel" style="font-size:9px;padding:8px 14px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">${_t('pc_cancel')}</button>
        <button id="bsmSell" style="font-size:9px;padding:8px 14px;background:var(--red-dark);border:1px solid var(--red);border-radius:var(--radius-sm);color:#fff;cursor:pointer" ${list.length === 0 ? 'disabled style="opacity:.4"' : ''}>
          ${_t('pc_sell_count', { n: list.length })}
        </button>
      </div>
    </div>`;
  }

  function refresh() {
    modal.innerHTML = buildHTML();
    bindModalEvents();
  }

  function bindModalEvents() {
    modal.querySelectorAll('[data-pot]').forEach(cb => {
      cb.addEventListener('change', () => {
        const n = parseInt(cb.dataset.pot);
        cb.checked ? potFilter.add(n) : potFilter.delete(n);
        refresh();
      });
    });
    document.getElementById('bsmKeepBest')?.addEventListener('change',      e => { keepBest      = e.target.checked; refresh(); });
    document.getElementById('bsmKeepFav')?.addEventListener('change',       e => { keepFav       = e.target.checked; refresh(); });
    document.getElementById('bsmKeepTeam')?.addEventListener('change',      e => { keepTeam      = e.target.checked; refresh(); });
    document.getElementById('bsmKeepShiny')?.addEventListener('change',     e => { keepShiny     = e.target.checked; refresh(); });
    document.getElementById('bsmKeepLegendary')?.addEventListener('change', e => { keepLegendary = e.target.checked; refresh(); });
    document.getElementById('bsmCancel')?.addEventListener('click', () => modal.remove());
    document.getElementById('bsmSell')?.addEventListener('click', () => {
      const list = computeSellList();
      if (!list.length) return;
      const total = list.reduce((s, pk) => s + calculatePrice(pk), 0);
      modal.remove();
      showConfirm(
    _t('pc_bulk_sell_confirm', { n: list.length, total: total.toLocaleString() }),
        () => { sellPokemon(list.map(pk => pk.id)); _pcLastRenderKey = ''; updateTopBar(); renderPCTab(); },
        null, { confirmLabel: _t('pc_sell'), cancelLabel: _t('pc_cancel'), danger: true }
      );
    });
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  }

  modal.innerHTML = buildHTML();
  document.body.appendChild(modal);
  bindModalEvents();
}

function renderPCTab() {
  // Inject view switcher if not present
  const pcLayout = document.querySelector('#tabPC .pc-layout');
  if (pcLayout) {
    let switcher = document.getElementById('pcViewSwitcher');
    if (!switcher) {
      switcher = document.createElement('div');
      switcher.id = 'pcViewSwitcher';
      switcher.className = 'pc-view-switcher';
      switcher.innerHTML = `
        <button class="pc-view-btn" id="pcBtnGrid" data-pcview="grid">[PC]</button>
        <button class="pc-view-btn" id="pcBtnTop" data-pcview="top">[🏆 TOP]</button>
    <button class="pc-view-btn" id="pcBtnPension" data-pcview="pension">[${_t('pc_pension').toUpperCase()}]</button>
    <button class="pc-view-btn" id="pcBtnTraining" data-pcview="training">[${_t('pc_training').toUpperCase()}]</button>
    <button class="pc-view-btn" id="pcBtnLab" data-pcview="lab">[${_t('pc_lab').toUpperCase()}]</button>`;
      pcLayout.parentNode.insertBefore(switcher, pcLayout);
      switcher.querySelectorAll('.pc-view-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          setPcView(btn.dataset.pcview);
          renderPCTab();
        });
      });
    }
    // Redirect legacy 'eggs' pcView to 'pension' (merged)
    if (getPcView() === 'eggs') setPcView('pension');

    // Update active state + eggs count (always refresh)
    switcher.querySelectorAll('.pc-view-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.pcview === getPcView());
    });
    const pensionBtn = switcher.querySelector('#pcBtnPension');
    if (pensionBtn) {
      const pensionOcc = getPensionSlotIds().size;
      const pensionMax = getMaxPensionSlots();
      pensionBtn.textContent = `[PENSION ${pensionOcc}/${pensionMax}]`;
    }
    const trainingBtn = switcher.querySelector('#pcBtnTraining');
    if (trainingBtn) {
      const trainOcc = (state.trainingRoom?.pokemon || []).length;
      const trainMax = 6 + (state.trainingRoom?.extraSlots || 0);
      trainingBtn.textContent = `[FORMATION ${trainOcc}/${trainMax}]`;
    }

    const subViews = ['trainingInPC', 'labInPC', 'pensionInPC', 'topInPC'];
    if (getPcView() === 'top') {
      pcLayout.style.display = 'none';
      subViews.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = id === 'topInPC' ? '' : 'none'; });
      let topInPC = document.getElementById('topInPC');
      if (!topInPC) {
        topInPC = document.createElement('div');
        topInPC.id = 'topInPC';
        pcLayout.parentNode.appendChild(topInPC);
      }
      topInPC.style.display = '';
      _renderTopPower(topInPC);
      return;
    } else if (getPcView() === 'training') {
      pcLayout.style.display = 'none';
      subViews.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = id === 'trainingInPC' ? '' : 'none'; });
      let trainingInPC = document.getElementById('trainingInPC');
      if (!trainingInPC) {
        trainingInPC = document.createElement('div');
        trainingInPC.id = 'trainingInPC';
        pcLayout.parentNode.appendChild(trainingInPC);
      }
      trainingInPC.style.display = '';
      renderTrainingTab();
      return;
    } else if (getPcView() === 'lab') {
      pcLayout.style.display = 'none';
      subViews.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = id === 'labInPC' ? '' : 'none'; });
      let labInPC = document.getElementById('labInPC');
      if (!labInPC) {
        labInPC = document.createElement('div');
        labInPC.id = 'labInPC';
        pcLayout.parentNode.appendChild(labInPC);
      }
      labInPC.style.display = '';
      renderLabTabInEl(labInPC);
      return;
    } else if (getPcView() === 'pension') {
      pcLayout.style.display = 'none';
      subViews.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = id === 'pensionInPC' ? '' : 'none'; });
      let pensionInPC = document.getElementById('pensionInPC');
      if (!pensionInPC) {
        pensionInPC = document.createElement('div');
        pensionInPC.id = 'pensionInPC';
        pcLayout.parentNode.appendChild(pensionInPC);
      }
      pensionInPC.style.display = '';
      renderPensionView(pensionInPC);
      return;
    } else {
      pcLayout.style.display = '';
      subViews.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
    }
  }

  // ── Barre d'outils PC (grille + groupement) ───────────────────
  let pcToolbar = document.getElementById('pcToolbar');
  const pcGrid = document.getElementById('pokemonGrid');
  if (!pcToolbar && pcGrid) {
    pcToolbar = document.createElement('div');
    pcToolbar.id = 'pcToolbar';
    pcGrid.parentNode.insertBefore(pcToolbar, pcGrid);
  }
  if (pcToolbar) {
    // Compute evo counts across all pokémon in PC
    const _tbXpEvo   = state.pokemons.filter(pk => {
      const evos = EVO_BY_SPECIES[pk.species_en];
      return evos && evos.some(e => e.req !== 'item' && typeof e.req === 'number' && pk.level >= e.req);
    });
    const _tbStoneEvo = state.pokemons.filter(pk => {
      const evos = EVO_BY_SPECIES[pk.species_en];
      return evos && evos.some(e => e.req === 'item');
    });
    const _stoneHave = state.inventory.evostone || 0;

    pcToolbar.style.cssText = 'display:flex;align-items:center;gap:8px;padding:4px 0 4px 2px;flex-wrap:wrap';
    pcToolbar.innerHTML = `
        <span style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim)">${_t('pc_grid')}:</span>
      <select id="pcColsSel" style="font-size:9px;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:3px;padding:2px 4px">
          <option value="4" ${pcGridCols===4?'selected':''}>${_t('pc_columns_short', { n: 4 })}</option>
          <option value="6" ${pcGridCols===6?'selected':''}>${_t('pc_columns_short', { n: 6 })}</option>
          <option value="8" ${pcGridCols===8?'selected':''}>${_t('pc_columns_short', { n: 8 })}</option>
          <option value="10" ${pcGridCols===10?'selected':''}>${_t('pc_columns_short', { n: 10 })}</option>
      </select>
      <select id="pcRowsSel" style="font-size:9px;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:3px;padding:2px 4px">
          <option value="4" ${pcGridRows===4?'selected':''}>${_t('pc_rows_short', { n: 4 })}</option>
          <option value="6" ${pcGridRows===6?'selected':''}>${_t('pc_rows_short', { n: 6 })}</option>
          <option value="8" ${pcGridRows===8?'selected':''}>${_t('pc_rows_short', { n: 8 })}</option>
      </select>
      <label style="display:flex;align-items:center;gap:4px;font-family:var(--font-pixel);font-size:8px;color:var(--text-dim);cursor:pointer;user-select:none">
        <input type="checkbox" id="pcGroupChk" ${pcGroupMode?'checked':''} style="accent-color:var(--gold)">
        ${_t('pc_group')}
      </label>
      <div style="flex:1"></div>
      <span style="font-size:10px;color:var(--text-dim)">${_t('pc_entire_collection')}</span>
        ${_tbXpEvo.length > 0 ? `<button id="pcBtnEvoXP" style="font-family:var(--font-pixel);font-size:7px;padding:3px 8px;background:var(--bg);border:1px solid var(--green,#4caf50);border-radius:var(--radius-sm);color:var(--green,#4caf50);cursor:pointer" title="${_t('pc_evolve_all_ready')}">⬆ XP (${_tbXpEvo.length})</button>` : ''}
        ${_tbStoneEvo.length > 0 ? `<button id="pcBtnEvoStone" style="font-family:var(--font-pixel);font-size:7px;padding:3px 8px;background:var(--bg);border:1px solid ${_stoneHave > 0 ? 'var(--gold)' : 'var(--border)'};border-radius:var(--radius-sm);color:${_stoneHave > 0 ? 'var(--gold)' : 'var(--text-dim)'};cursor:pointer" title="${_t('pc_evolve_all_stone', { n: _stoneHave })}">💎 ${_t('pc_stone')} (${_tbStoneEvo.length})</button>` : ''}
        ${(() => { const n = (state.settings?.protectedSpecies||[]).length; return `<button id="pcBtnProtected" style="font-family:var(--font-pixel);font-size:7px;padding:3px 8px;background:var(--bg);border:1px solid ${n>0?'var(--green)':'var(--border)'};border-radius:var(--radius-sm);color:${n>0?'var(--green)':'var(--text-dim)'};cursor:pointer" title="${_t('pc_protected_auto_sales')}">🛡 ${_t('pc_protected')}${n>0?` (${n})`:''}</button>`; })()}
        <button id="pcBtnBulkSell" style="font-family:var(--font-pixel);font-size:7px;padding:3px 8px;background:var(--bg);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer">💸 ${_t('pc_sell_max')}</button>`;
    document.getElementById('pcColsSel')?.addEventListener('change', e => {
      pcGridCols = parseInt(e.target.value); pcPage = 0; renderPokemonGrid(true);
    });
    document.getElementById('pcRowsSel')?.addEventListener('change', e => {
      pcGridRows = parseInt(e.target.value); pcPage = 0; renderPokemonGrid(true);
    });
    document.getElementById('pcGroupChk')?.addEventListener('change', e => {
      pcGroupMode = e.target.checked;
      resetPcSelection();
      pcPage = 0;
      renderPokemonGrid(true); renderPokemonDetail();
    });
    document.getElementById('pcBtnEvoXP')?.addEventListener('click', () => {
      _showEvoPreviewPopup(_tbXpEvo, 'xp', pks => _xpBulkEvolve(pks));
    });
    document.getElementById('pcBtnEvoStone')?.addEventListener('click', () => {
      _showEvoPreviewPopup(_tbStoneEvo, 'stone', pks => _stoneBulkEvolve(pks));
    });
    document.getElementById('pcBtnProtected')?.addEventListener('click', openProtectedSpeciesModal);
    document.getElementById('pcBtnBulkSell')?.addEventListener('click', openBulkSellModal);
  }

  renderPokemonGrid();
  renderPokemonDetail();
}

// Auto-incubation — chaque agent sans œuf va en chercher un à la pension.
function tryAutoIncubate(context = {}) {
  context = resolveSimulationContext(context);
  const started = tryAutoIncubateWithAgents({
    state,
    baseMsForEgg: egg => egg.hatchMs || globalThis.EGG_HATCH_MS?.[egg.rarity] || 2700000,
  });
  if (started > 0) requestSimulationSave(saveState, context);
}

function hatchEgg(eggId) {
  const egg = state.eggs.find(e => e.id === eggId);
  if (!egg) return;

  // Always hatch as the lowest evolution stage (Dodrio → Doduo, etc.)
  const baseEn  = getBaseSpecies(egg.species_en);
  const hatched = makePokemon(baseEn, 'pension', 'pokeball');
  if (!hatched) { state.eggs = state.eggs.filter(e => e.id !== eggId); saveState(); renderPCTab(); return; }

  hatched.level = 1; hatched.xp = 0;
  hatched.potential = egg.potential;
  hatched.shiny     = egg.shiny;
  hatched.stats     = calculateStats(hatched);
  hatched.history   = [{ type: 'hatched', ts: Date.now() }];

  state.eggs = state.eggs.filter(e => e.id !== eggId);
  state.pokemons.push(hatched); _dirty();
  EventBus.emit(EVENTS.POKEMON_CAPTURED, { pokemon: hatched, zoneId: 'pension', source: 'hatch' });
  state.stats.totalCaught++;
  state.stats.eggsHatched = (state.stats.eggsHatched || 0) + 1;
  recordEggHatched(egg, state);
  if (hatched.shiny) state.stats.shinyCaught++;
  globalThis.registerPokedexCapture?.(state, hatched);
  // Fabric BG unlock
  globalThis._unlockFabricBg?.(hatched.dex, hatched.shiny);
  saveState();

  // ── Animation popup ─────────────────────────────────────────────
  // Try PokéOS species egg for pension eggs, fallback to rarity sprite
  const _sp = SPECIES_BY_EN[egg.species_en];
  const _dex = _sp?.dex;
  const _hasPokeos = _dex && (egg.parentA || egg.scanned);
  const eggUrl = _hasPokeos
    ? `https://s3.pokeos.com/pokeos-uploads/forgotten-dex/eggs/${_dex}-animegg.png`
    : eggSprite(egg);
  const eggFallback = eggSprite(egg);
  const pkUrl  = pokeSprite(baseEn, egg.shiny);
  const name   = speciesName(baseEn);
  const stars  = '★'.repeat(hatched.potential || 0);

  const modal = document.createElement('div');
  modal.id = 'hatchModal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:9400;background:rgba(0,0,0,.95);display:flex;align-items:center;justify-content:center;';
  modal.innerHTML = `
    <style>
      @keyframes _eggWobble {
        0%,100%{transform:rotate(0deg)}
        20%{transform:rotate(-9deg)}
        40%{transform:rotate(9deg)}
        60%{transform:rotate(-5deg)}
        80%{transform:rotate(5deg)}
      }
      @keyframes _eggCrack {
        0%{transform:scale(1);opacity:1}
        50%{transform:scale(1.2);opacity:.8}
        100%{transform:scale(0) rotate(20deg);opacity:0}
      }
      @keyframes _pkReveal {
        0%{transform:scale(0) translateY(16px);opacity:0}
        65%{transform:scale(1.15) translateY(-4px);opacity:1}
        100%{transform:scale(1) translateY(0);opacity:1}
      }
      #_hatchEgg { animation:_eggWobble .55s ease-in-out infinite; }
      #_hatchEgg.cracking { animation:_eggCrack .45s ease-in forwards; }
      #_hatchPk { display:none; animation:_pkReveal .5s cubic-bezier(.17,.67,.37,1.3) forwards; image-rendering:pixelated; }
      #_hatchPk.visible { display:block; }
    </style>
    <div style="background:var(--bg-panel);border:2px solid var(--gold);border-radius:var(--radius);padding:32px 28px;max-width:300px;width:90%;display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center">
      <div style="font-family:var(--font-pixel);font-size:10px;color:var(--gold);letter-spacing:.1em">✦ ${_t('pc_hatching').toUpperCase()} ✦</div>
      <div style="position:relative;width:88px;height:88px;display:flex;align-items:center;justify-content:center">
        <img id="_hatchEgg" src="${eggUrl}" style="width:64px;height:64px;object-fit:contain" onerror="if(!this._f){this._f=1;this.src='${eggFallback}'}">
        <img id="_hatchPk"  src="${pkUrl}"  style="width:88px;height:88px;position:absolute;inset:0;${egg.shiny ? 'filter:drop-shadow(0 0 8px gold)' : ''}">
      </div>
      <div id="_hatchInfo" style="opacity:0;transition:opacity .4s;display:flex;flex-direction:column;gap:6px">
        <div style="font-family:var(--font-pixel);font-size:12px;${egg.shiny ? 'color:gold' : 'color:var(--text)'}">${egg.shiny ? '✨ SHINY !  ' : ''}${name}</div>
        <div style="font-family:var(--font-pixel);font-size:9px;color:var(--gold)">Lv. 1 &nbsp; ${stars}</div>
      </div>
      <button id="_hatchClose" style="font-family:var(--font-pixel);font-size:8px;padding:6px 22px;background:var(--bg);border:1px solid var(--gold);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer;opacity:0;pointer-events:none;transition:opacity .3s">OK !</button>
    </div>`;
  document.body.appendChild(modal);

  // Wobble 2.4s → crack → reveal pokemon
  setTimeout(() => document.getElementById('_hatchEgg')?.classList.add('cracking'), 2400);
  setTimeout(() => {
    const eggEl = document.getElementById('_hatchEgg');
    const pkEl  = document.getElementById('_hatchPk');
    const info  = document.getElementById('_hatchInfo');
    const btn   = document.getElementById('_hatchClose');
    if (eggEl) eggEl.style.display = 'none';
    if (pkEl)  pkEl.classList.add('visible');
    if (info)  info.style.opacity  = '1';
    if (btn)   { btn.style.opacity = '1'; btn.style.pointerEvents = 'auto'; }
    playSfx('unlock');
  }, 3000);

  document.getElementById('_hatchClose').addEventListener('click', () => {
    modal.remove();
    updateTopBar();
    renderPCTab();
  });
}

function renderEggsView(container) {
  const eggs = state.eggs || [];
  reconcileEggIncubationAssignments(state);
  const incubationSummary = getEggIncubationSummary(state);
  const incubatorCount = incubationSummary.capacity;
  const freeIncubators = incubationSummary.free;

  if (eggs.length === 0) {
    container.innerHTML = `<div style="padding:24px;text-align:center;color:var(--text-dim);font-family:var(--font-pixel);font-size:10px">${_t('pc_no_egg_hint')}</div>`;
    return;
  }

  const now = Date.now();
  container.innerHTML = `
    <div style="padding:8px 8px 0;color:var(--text-dim);font-size:9px">
      ${_t('pc_agent_hatching_slots', { used: incubationSummary.used, cap: incubationSummary.capacity })}
      · ${_t('pc_agent_hatching_hint')}
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:12px;padding:8px">
      ${eggs.map(egg => {
        const isReady = egg.status === 'ready' || (egg.incubating && egg.hatchAt && egg.hatchAt <= now);
        const isIncubating = egg.incubating && !isReady;
        const timeLeft = isIncubating && egg.hatchAt ? Math.max(0, Math.ceil((egg.hatchAt - now) / 60000)) : null;
        const progress = isIncubating && egg.hatchAt && egg.incubatedAt
          ? Math.min(100, Math.round((now - egg.incubatedAt) / (egg.hatchAt - egg.incubatedAt) * 100))
          : 0;

        // Parents info
        let parentHtml = '';
        if (egg.parentA && egg.parentB) {
          const pA = state.pokemons.find(p => p.id === egg.parentA) || { species_en: egg.parentASpecies };
          const pB = state.pokemons.find(p => p.id === egg.parentB) || { species_en: egg.parentBSpecies };
          const pAName = pA?.species_en ? speciesName(pA.species_en) : '?';
          const pBName = pB?.species_en ? speciesName(pB.species_en) : '?';
          const pALvl = pA?.level ? ` Lv.${pA.level}` : '';
          const pBLvl = pB?.level ? ` Lv.${pB.level}` : '';
          const pAPot = pA?.potential ? ' ' + '★'.repeat(pA.potential) : '';
          const pBPot = pB?.potential ? ' ' + '★'.repeat(pB.potential) : '';
          parentHtml = `<div style="display:flex;flex-direction:column;gap:3px;margin-top:4px;align-items:center">
            <div style="display:flex;align-items:center;gap:4px">
              ${pA?.species_en ? `<img src="${pokeSprite(pA.species_en)}" style="width:22px;height:22px" title="${pAName}${pALvl}${pAPot}">` : ''}
              <span style="font-size:9px;color:var(--red)">♥</span>
              ${pB?.species_en ? `<img src="${pokeSprite(pB.species_en)}" style="width:22px;height:22px" title="${pBName}${pBLvl}${pBPot}">` : ''}
            </div>
            <div style="font-size:7px;color:var(--text-dim);text-align:center">${pAName}${pAPot} × ${pBName}${pBPot}</div>
          </div>`;
        } else if (egg.source) {
          parentHtml = `<div style="font-size:8px;color:var(--text-dim);margin-top:4px">${egg.source}</div>`;
        } else {
          parentHtml = `<div style="font-size:8px;color:var(--text-dim);margin-top:4px">${_t('pc_mystery')}</div>`;
        }

        const statusColor = isReady ? 'var(--green)' : isIncubating ? 'var(--gold)' : 'var(--text-dim)';
        const statusText = isReady
          ? _t('pc_egg_ready')
          : isIncubating ? _t('pc_egg_minutes_left', { n: timeLeft })
          : _t('pc_egg_waiting_incubator');
        const refAgent = getEggIncubationAgent(egg, state);
        const refHtml = refAgent
          ? `<div style="font-size:8px;color:var(--text-dim);text-align:center">${_t('pc_egg_referent')} ${_esc(refAgent.name)} · ×${(egg.incubationSpeedMultiplier || 1).toFixed(2)}</div>`
          : '';

        return `<div style="background:var(--bg-card);border:1px solid ${isReady ? 'var(--green)' : 'var(--border)'};border-radius:var(--radius);padding:10px;min-width:130px;max-width:150px;display:flex;flex-direction:column;align-items:center;gap:6px;${isReady ? 'box-shadow:0 0 8px rgba(68,187,85,.3)' : ''}">
          ${eggImgTag(egg, isReady, `width:64px;height:64px;${isReady ? 'filter:drop-shadow(0 0 6px var(--green))' : ''}`)}
          ${parentHtml}
          ${refHtml}
          <div style="font-size:8px;color:${statusColor};text-align:center;font-family:var(--font-pixel);line-height:1.4">${statusText}</div>
          ${isIncubating && !isReady ? `
            <div style="width:100%;height:4px;background:var(--bg);border-radius:2px;overflow:hidden">
              <div style="height:100%;width:${progress}%;background:var(--gold);transition:width .5s"></div>
            </div>` : ''}
          <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:center">
            ${isReady ? `<button class="egg-hatch-btn" data-egg-id="${egg.id}" style="font-family:var(--font-pixel);font-size:7px;padding:4px 8px;background:var(--green);border:none;border-radius:var(--radius-sm);color:#000;cursor:pointer">${_t('pc_hatch')}</button>` : ''}
            ${!isIncubating && freeIncubators > 0 ? `<button class="egg-incubate-btn" data-egg-id="${egg.id}" style="font-family:var(--font-pixel);font-size:7px;padding:4px 8px;background:var(--bg);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer">${_t('pc_incubate')}</button>` : ''}
            ${!isIncubating && incubatorCount > 0 && freeIncubators === 0 ? `<span style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim)">${_t('pc_incubators_full')}</span>` : ''}
            ${!isIncubating && incubatorCount === 0 ? `<span style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim)">${_t('pc_no_agent')}</span>` : ''}
            <button class="egg-sell-btn" data-egg-id="${egg.id}" style="font-family:var(--font-pixel);font-size:7px;padding:4px 8px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">${_t('pc_sell')}</button>
            ${!egg.scanned && (state.inventory?.egg_scanner || 0) > 0
              ? `<button class="egg-scan-btn" data-egg-id="${egg.id}" style="font-family:var(--font-pixel);font-size:7px;padding:4px 8px;background:var(--bg);border:1px solid #c05be0;border-radius:var(--radius-sm);color:#c05be0;cursor:pointer">🔬 ${_t('pc_scan')}</button>`
              : ''}
            ${egg.scanned && egg.revealedSpecies
              ? `<div style="font-size:8px;color:#c05be0;text-align:center;font-family:var(--font-pixel)">🔬 ${speciesName(egg.revealedSpecies)}</div>`
              : egg.scanned && !egg.revealedSpecies
              ? `<div style="font-size:8px;color:#666;text-align:center">🔬 ${_t('pc_unknown')}</div>`
              : ''}
          </div>
        </div>`;
      }).join('')}
    </div>`;

  // Bind buttons
  container.querySelectorAll('.egg-hatch-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const egg = state.eggs.find(e => e.id === btn.dataset.eggId);
      if (egg) globalThis.openHatchAnimation?.(egg, () => renderPCTab());
    });
  });
  container.querySelectorAll('.egg-incubate-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const egg = state.eggs.find(e => e.id === btn.dataset.eggId);
      if (!egg) return;
      if (!startEggIncubation(egg, { state, baseMs: egg.hatchMs || globalThis.EGG_HATCH_MS?.[egg.rarity] || 2700000 })) {
        notify(_t('pc_no_agent_slot_free'), 'error');
        renderPCTab();
        return;
      }
      saveState();
      renderPCTab();
      notify(_t('pc_egg_incubating_notice'), 'success');
    });
  });
  container.querySelectorAll('.egg-sell-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const egg = state.eggs.find(e => e.id === btn.dataset.eggId);
      if (!egg) return;
      const price = egg.sellPrice || 500;
      showConfirm(
        _t('pc_sell_egg_confirm', { price: price.toLocaleString() }),
        () => {
          state.eggs = state.eggs.filter(e => e.id !== egg.id);
          state.gang.money += price;
          EventBus.emit(EVENTS.MONEY_CHANGED, { delta: price, newTotal: state.gang.money });
          saveState();
          renderPCTab();
          notify(_t('pc_egg_sold_notice', { price }), 'gold');
        },
        null,
        { confirmLabel: _t('pc_sell'), cancelLabel: _t('pc_keep'), danger: true }
      );
    });
  });
  container.querySelectorAll('.egg-scan-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const egg = state.eggs.find(e => e.id === btn.dataset.eggId);
      if (!egg || egg.scanned) return;
      if ((state.inventory.egg_scanner || 0) < 1) { notify(_t('pc_no_egg_scanner'), 'error'); return; }
      // Roll d100: 1-89 = reveal (scanner survives), 90-99 = scanner détruit, 100 = oeuf détruit
      const roll = Math.random() * 100;
      if (roll < 89) {
        egg.revealedSpecies = egg.species_en;
        egg.scanned = true;
        notify(_t('pc_scan_success', { pokemon: speciesName(egg.species_en) }), 'gold');
      } else if (roll < 99) {
        state.inventory.egg_scanner--;
        egg.scanned = true;
        egg.revealedSpecies = null;
        notify(_t('pc_scanner_destroyed'), 'error');
      } else {
        state.inventory.egg_scanner--;
        const idx = state.eggs.indexOf(egg);
        if (idx !== -1) state.eggs.splice(idx, 1);
        notify(_t('pc_egg_destroyed'), 'error');
        saveState();
        const eggsEl = document.getElementById('eggsInPC');
        if (eggsEl) renderEggsView(eggsEl);
        return;
      }
      saveState();
      const eggsEl = document.getElementById('eggsInPC');
      if (eggsEl) renderEggsView(eggsEl);
    });
  });
}

// ── PC grid helpers ──────────────────────────────────────────────────────────

function _buildPCCard(p, teamIds, trainingIds, pensionIds) {
  const inTeam = teamIds.has(p.id);
  const inTraining = trainingIds.has(p.id);
  const inPension = pensionIds ? pensionIds.has(p.id) : false;
  return `<div class="pc-pokemon ${p.shiny ? 'shiny' : ''} ${pcSelectedId === p.id ? 'selected' : ''} ${pcSelectedIds.has(p.id) ? 'multi-selected' : ''} ${inTeam ? 'in-team' : ''} ${inTraining ? 'in-training' : ''}" data-pk-id="${p.id}" title="${speciesName(p.species_en)} Lv.${p.level} ${'★'.repeat(p.potential)}${p.shiny ? ' ✨' : ''}${inTraining ? ' [ENTRAINEMENT]' : ''}${inPension ? ' [PENSION]' : ''}">
    <img src="${pokeSprite(p.species_en, p.shiny)}" alt="${speciesName(p.species_en)}">
    ${p.favorite ? '<div class="pc-fav-badge">FAV</div>' : ''}
    ${inTeam ? '<div class="pc-team-badge">EQ</div>' : ''}
    ${inTraining ? '<div class="pc-training-badge">TR</div>' : ''}
    ${inPension ? '<div class="pc-pension-badge">PS</div>' : ''}
  </div>`;
}

function syncCardSelection(cards) {
  for (const card of cards) {
    card.classList.toggle('selected', card.dataset.pkId === pcSelectedId);
    card.classList.toggle('multi-selected', pcSelectedIds.has(card.dataset.pkId));
  }
}

function _bindPCCardListeners(el) {
  el.addEventListener('click', (e) => {
    const cards = [...document.getElementById('pokemonGrid').querySelectorAll('.pc-pokemon')];
    const id = el.dataset.pkId;
    const anchor = cards.findIndex(c => c.dataset.pkId === _pcAnchorId);
    const idx = cards.indexOf(el);
    if (e.shiftKey && anchor >= 0 && idx >= 0) {
      // Only extend from a card still visible on this page, even after sorting.
      for (const card of cards.slice(Math.min(anchor, idx), Math.max(anchor, idx) + 1)) {
        pcSelectedIds.add(card.dataset.pkId);
      }
    } else {
      _pcAnchorId = id;
      if (e.ctrlKey || e.metaKey) {
        if (pcSelectedIds.has(id)) pcSelectedIds.delete(id);
        else pcSelectedIds.add(id);
      } else {
        pcSelectedIds.clear();
        pcSelectedId = id;
        renderPCTab();
        return;
      }
    }
    pcSelectedId = pcSelectedIds.size === 1 ? pcSelectedIds.values().next().value : null;
    syncCardSelection(cards);
    renderPokemonDetail();
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const pId = el.dataset.pkId;
    const pk = state.pokemons.find(p => p.id === pId);
    if (!pk) return;
    const price = calculatePrice(pk);
    const inTeam = state.gang.bossTeam.includes(pk.id) || state.agents.some(a => a.team.includes(pk.id));
    const sameSpecies = state.pokemons.filter(p => p.species_en === pk.species_en && p.id !== pk.id && !p.shiny);
    const sameSpeciesTotal = calculatePrice(pk) * sameSpecies.length;
    const has5StarDonor = state.pokemons.some(p =>
      p.species_en === pk.species_en && p.id !== pk.id && p.potential === 5 && !p.shiny
      && !state.gang.bossTeam.includes(p.id) && !state.agents.some(a => a.team.includes(p.id))
    );
    const items = [
      { action:'sell', label:_t('pc_sell_price', { price }) + (pk.shiny ? ' ✨' : ''), fn: () => {
        if (pk.shiny) {
          showConfirm(_t('pc_sell_shiny_confirm', { pokemon: speciesName(pk.species_en), price: price.toLocaleString() }),
            () => { sellPokemon([pk.id]); renderPCTab(); updateTopBar(); },
            null, { confirmLabel: _t('pc_sell'), cancelLabel: _t('pc_keep'), danger: true });
        } else { sellPokemon([pk.id]); renderPCTab(); updateTopBar(); }
      }},
      sameSpecies.length > 0 ? { action:'sellSpecies', label:_t('pc_sell_all_species', { pokemon: speciesName(pk.species_en), n: sameSpecies.length, total: sameSpeciesTotal.toLocaleString() }), fn: () => {
        showConfirm(_t('pc_sell_species_confirm', { n: sameSpecies.length, pokemon: speciesName(pk.species_en), total: sameSpeciesTotal.toLocaleString() }),
          () => { sellPokemon(sameSpecies.map(p => p.id)); renderPCTab(); updateTopBar(); },
          null, { confirmLabel: _t('pc_sell_all'), cancelLabel: _t('pc_cancel'), danger: true });
      }} : null,
      sameSpecies.filter(p => p.potential < 5).length > 0 ? { action:'sellSpeciesNon5', label:_t('pc_sell_except_five', { pokemon: speciesName(pk.species_en) }), fn: () => {
        const toSell = sameSpecies.filter(p => p.potential < 5);
        const total = toSell.reduce((s, p) => s + calculatePrice(p), 0);
        showConfirm(_t('pc_sell_except_five_confirm', { n: toSell.length, pokemon: speciesName(pk.species_en), total: total.toLocaleString() }),
          () => { sellPokemon(toSell.map(p => p.id)); renderPCTab(); updateTopBar(); },
          null, { confirmLabel: _t('pc_sell'), cancelLabel: _t('pc_cancel'), danger: true });
      }} : null,
      state.purchases.scientist && state.purchases.scientistEnabled !== false && pk.potential < 5 && has5StarDonor ? { action:'scientist', label:_t('pc_mutation_sacrifice_label', { pokemon: speciesName(pk.species_en) }), fn: () => {
        const donor = state.pokemons.find(p =>
          p.species_en === pk.species_en && p.id !== pk.id && p.potential === 5 && !p.shiny
          && !state.gang.bossTeam.includes(p.id) && !state.agents.some(a => a.team.includes(p.id))
        );
        if (!donor) { notify(_t('pc_no_five_star_donor'), 'error'); return; }
        showConfirm(_t('pc_mutation_confirm', { donor: speciesName(donor.species_en), pokemon: speciesName(pk.species_en), from: pk.potential, to: pk.potential + 1 }),
          () => {
            state.pokemons = state.pokemons.filter(p => p.id !== donor.id); _dirty();
            pk.potential = Math.min(5, pk.potential + 1);
            pk.stats = calculateStats(pk);
            saveState(); notify(`🧬 ${_t('pc_mutation_success', { pokemon: speciesName(pk.species_en), stars: '★'.repeat(pk.potential) })}`, 'gold');
            renderPCTab(); updateTopBar();
          },
          null, { confirmLabel: _t('pc_confirm'), cancelLabel: _t('pc_cancel'), danger: true });
      }} : null,
      inTeam
        ? { action:'unteam', label:_t('pc_remove_from_team_short'), fn: () => { state.gang.bossTeam = state.gang.bossTeam.filter(id => id !== pk.id); state.agents.forEach(a => { a.team = a.team.filter(id => id !== pk.id); }); saveState(); renderPCTab(); } }
        : { action:'team', label:_t('pc_assign_to'), fn: () => { openAssignToPicker(pk.id); } },
      (state.purchases.scientist && state.purchases.scientistEnabled !== false && pk.level < 100)
        ? { action:'candy', label:`🍬 +1 niveau (${_superCandyCost(pk.level).toLocaleString()}₽)`, fn: () => {
            const cost = _superCandyCost(pk.level);
            if ((state.gang.money || 0) < cost) { notify(_t('pc_insufficient_pokedollars'), 'error'); return; }
            state.gang.money -= cost;
            EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -cost, newTotal: state.gang.money });
            state.stats.totalMoneySpent = (state.stats.totalMoneySpent || 0) + cost;
            pk.level++; pk.xp = 0; tryAutoEvolution(pk); pk.stats = calculateStats(pk);
            saveState(); notify(`🍬 ${speciesName(pk.species_en)} → Lv.${pk.level} (−${cost.toLocaleString()}₽)`, 'gold');
            globalThis.SFX?.play('levelUp'); renderPCTab(); updateTopBar();
          } }
        : null,
      { action:'fav', label: pk.favorite ? _t('pc_remove_favorite') : _t('pc_add_favorite'), fn: () => { pk.favorite = !pk.favorite; saveState(); renderPCTab(); } },
    ].filter(Boolean);
    showContextMenu(e.clientX, e.clientY, items);
  });
}

function normalizeSearch(value) {
  return String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

function matchesSpecies(sp, search) {
  if (search.startsWith('#')) return /^#\d+$/.test(search) && Number(search.slice(1)) === sp.dex;
  return normalizeSearch(sp.en).includes(search) || normalizeSearch(sp.fr).includes(search) ||
    String(sp.dex ?? '').includes(search) || String(sp.dex ?? '').padStart(3, '0') === search;
}

function filteredPcList() {
  const search = normalizeSearch(document.getElementById('pcSearch')?.value);
  // A large PC can contain thousands of copies of the same species.
  const matches = new Map();
  let list = !search ? [...state.pokemons] : state.pokemons.filter(p => {
    const en = p.species_en;
    if (!matches.has(en)) matches.set(en, matchesSpecies(SPECIES_BY_EN[en] ?? { en, dex: p.dex }, search));
    return matches.get(en) || (!search.startsWith('#') && p.nick && normalizeSearch(p.nick).includes(search));
  });

  // Filter
  const filter = document.getElementById('pcFilter')?.value || 'all';
  if (filter === 'shiny') list = list.filter(p => p.shiny);
  else if (filter === 'fav') list = list.filter(p => p.favorite);
  else if (filter === 'team') {
    const tIds = new Set([...state.gang.bossTeam]);
    for (const a of state.agents) a.team.forEach(id => tIds.add(id));
    list = list.filter(p => tIds.has(p.id));
  }
  else if (filter.startsWith('pot')) list = list.filter(p => p.potential === parseInt(filter.replace('pot', '')));
  else if (filter === 'pension') {
    const psIds = getPensionSlotIds();
    list = list.filter(p => psIds.has(p.id));
  }
  else if (filter === 'training') list = list.filter(p => state.trainingRoom?.pokemon?.includes(p.id));

  return { list, search, filter };
}

// Mirror sellPokemon's hard exclusions before quoting a selection.
function selectionForSale(pks, teamIds, includeShiny = false) {
  const pension = getPensionSlotIds();
  const training = new Set(state.trainingRoom?.pokemon);
  return pks.filter(p => !p.favorite && (!p.shiny || includeShiny) &&
    !teamIds.has(p.id) && !training.has(p.id) && !pension.has(p.id) &&
    !p.homesick && !SPECIES_BY_EN[p.species_en]?.noSell);
}

function renderPokemonGrid(forceRebuild = false) {
  const grid = document.getElementById('pokemonGrid');
  if (!grid) return;
  const { list, search, filter } = filteredPcList();

  // Sort
  const sort = document.getElementById('pcSort')?.value || 'recent';
  switch (sort) {
    case 'id':        list.sort((a, b) => a.dex - b.dex); break;
    case 'name':      list.sort((a, b) => speciesName(a.species_en).localeCompare(speciesName(b.species_en))); break;
    case 'cp':        list.sort((a, b) => getPokemonPower(b) - getPokemonPower(a)); break;
    case 'potential': list.sort((a, b) => (b.potential + (b.shiny ? 10 : 0)) - (a.potential + (a.shiny ? 10 : 0))); break;
    case 'level':     list.sort((a, b) => b.level - a.level); break;
    case 'species':   list.sort((a, b) => a.dex - b.dex || (b.potential - a.potential)); break;
    case 'price':     list.sort((a, b) => calculatePrice(b) - calculatePrice(a)); break;
    case 'recent':    break;
  }

  const pageSize = pcGroupMode ? Math.max(1, list.length) : (pcGridCols * pcGridRows);
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  if (pcPage >= totalPages) pcPage = totalPages - 1;
  const pageList = pcGroupMode ? list : list.slice(pcPage * pageSize, (pcPage + 1) * pageSize);

  const pagination = document.getElementById('pcPagination');
  const teamIds = new Set([...state.gang.bossTeam]);
  for (const a of state.agents) a.team.forEach(id => teamIds.add(id));
  const trainingIds = new Set(state.trainingRoom.pokemon);
  const pensionIds = getPensionSlotIds();

  // Compare visible data, not the length of concatenated species names.
  const groups = new Map();
  if (pcGroupMode) {
    for (const p of list) {
      const species = p.species_en;
      if (!groups.has(species)) groups.set(species, {
        count: 0, maxPot: 0, maxLvl: 0, hasFav: false, hasShiny: false,
      });
      const group = groups.get(species);
      group.count++;
      group.maxPot = Math.max(group.maxPot, p.potential);
      group.maxLvl = Math.max(group.maxLvl, p.level);
      group.hasFav ||= !!p.favorite;
      group.hasShiny ||= !!p.shiny;
    }
  }
  const visible = pcGroupMode ? [...groups] : pageList.map(p => [
    p.id, p.species_en, p.level, p.potential, p.favorite, p.shiny,
    teamIds.has(p.id), trainingIds.has(p.id), pensionIds.has(p.id),
  ]);
  const renderKey = JSON.stringify([
    search, filter, sort, pcPage, totalPages, list.length, state.pokemons.length, pcGridCols, pcGroupMode,
    pcGroupSpecies, [..._pcSelectedGroups], state.lang, state.settings?.spriteMode, visible,
  ]);
  const needsRebuild = forceRebuild || renderKey !== _pcLastRenderKey;

  if (needsRebuild) {
    _pcLastRenderKey = renderKey;

    grid.title = _t(pcGroupMode ? 'pc_ctrl_click_species' : 'pc_ctrl_click');
    // Apply dynamic grid columns
    grid.style.gridTemplateColumns = `repeat(${pcGridCols}, 1fr)`;

    const filtered = !!search || filter !== 'all';
    const summary = document.getElementById('pcResults');
    if (summary) summary.textContent = filtered ? _t('pc_matches', { n: list.length, total: state.pokemons.length }) : '';
    const reset = document.getElementById('pcClearFilters');
    if (reset) reset.hidden = !filtered;
    const empty = filtered ? 'pc_no_result' : 'pc_no_pokemon';

    // Pagination (hidden in group mode)
    if (pagination) {
      pagination.innerHTML = (pcGroupMode || totalPages <= 1) ? '' :
        `<button class="pc-page-btn" id="pcPrev" ${pcPage === 0 ? 'disabled' : ''}>&lt;</button>
         <span style="font-size:9px;color:var(--text-dim)">${pcPage + 1} / ${totalPages} (${list.length})</span>
         <button class="pc-page-btn" id="pcNext" ${pcPage >= totalPages - 1 ? 'disabled' : ''}>&gt;</button>`;
      pagination.querySelector('#pcPrev')?.addEventListener('click', () => { pcPage--; renderPokemonGrid(true); });
      pagination.querySelector('#pcNext')?.addEventListener('click', () => { pcPage++; renderPokemonGrid(true); });
    }

    if (pcGroupMode) {
      // ── Mode regroupement : une carte par espèce ──────────────
      const sortedGroups = visible.sort((a, b) => b[1].count - a[1].count);
      grid.innerHTML = sortedGroups.map(([species, { count, maxPot, maxLvl, hasShiny, hasFav }]) => {
        const isSelected = pcGroupSpecies === species || _pcSelectedGroups.has(species);
        return `<div class="pc-group-card${isSelected ? ' selected' : ''}" data-group-species="${species}"
          style="position:relative;cursor:pointer;padding:4px 2px;border-radius:var(--radius-sm);
          border:2px solid ${isSelected ? 'var(--gold)' : 'var(--border)'};
          background:var(--bg-card);text-align:center;transition:border-color .15s;overflow:hidden">
          <img src="${pokeSprite(species, hasShiny)}" style="width:48px;height:48px;${hasShiny ? 'filter:drop-shadow(0 0 4px gold)' : ''}">
          <div style="font-size:7px;font-family:var(--font-pixel);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 2px">${speciesName(species)}</div>
          <div style="font-size:8px;color:var(--gold)">×${count}</div>
          <div style="font-size:6px;color:var(--text-dim)">${'★'.repeat(maxPot)} Lv.${maxLvl}</div>
          ${hasFav  ? '<div style="position:absolute;top:2px;right:2px;font-size:9px;line-height:1">⭐</div>' : ''}
          ${hasShiny ? '<div style="position:absolute;top:2px;left:2px;font-size:9px;line-height:1">✨</div>' : ''}
        </div>`;
      }).join('') || `<div style="color:var(--text-dim);padding:16px;grid-column:1/-1;text-align:center">${_t(empty)}</div>`;

      grid.querySelectorAll('.pc-group-card').forEach(el => {
        el.addEventListener('click', (e) => {
          const species = el.dataset.groupSpecies;
          _grpIncludeShiny = false;
          _grpPotFilter = 0;
          if (e.ctrlKey || e.metaKey) {
            pcGroupSpecies = null;
            // Ctrl+Click : multi-sélection de groupes
            if (_pcSelectedGroups.has(species)) {
              _pcSelectedGroups.delete(species);
            } else {
              _pcSelectedGroups.add(species);
            }
            renderPokemonGrid(true);
            renderPokemonDetail();
          } else {
            _pcSelectedGroups.clear();
            pcGroupSpecies = species;
            renderPokemonGrid(true);
            renderPokemonDetailGroup(pcGroupSpecies);
          }
        });
      });

    } else {
      // ── Mode normal : une carte par Pokémon ───────────────────
      grid.innerHTML = pageList.map(p => _buildPCCard(p, teamIds, trainingIds, pensionIds)).join('')
        || `<div style="color:var(--text-dim);padding:16px;grid-column:1/-1;text-align:center">${_t(empty)}</div>`;
      grid.querySelectorAll('.pc-pokemon').forEach(el => _bindPCCardListeners(el));
    }

  } else if (!pcGroupMode) {
    syncCardSelection(grid.querySelectorAll('.pc-pokemon'));
  }
}

// ── Super Bonbons (achat direct de niveaux, débloqué par le Scientifique) ──────
// Courbe de prix croissante : coût pour passer du niveau L au niveau L+1.
function _superCandyCost(level) {
  return Math.round(50 * Math.pow(level, 1.6));
}
// Coût total + nombre réel de niveaux gagnés (plafonné à 100) pour `n` niveaux.
function _superCandyQuote(fromLevel, n) {
  let cost = 0, levels = 0;
  for (let L = fromLevel; L < 100 && levels < n; L++, levels++) {
    cost += _superCandyCost(L);
  }
  return { cost, levels };
}

function renderSuperCandyPanel(p) {
  // Réservé au Scientifique (synthétise les Super Bonbons)
  const owned   = !!state.purchases?.scientist;
  const enabled = state.purchases?.scientistEnabled !== false;
  if (!owned || !enabled) return '';
  if (p.level >= 100) {
    return `<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border)">
      <div style="font-size:9px;color:var(--text-dim);margin-bottom:4px">🧬 ${_t('pc_super_candy_scientist').toUpperCase()}</div>
      <div style="font-size:10px;color:var(--gold);text-align:center;padding:4px">${_t('pc_max_level_reached')}</div>
    </div>`;
  }

  const money = state.gang.money || 0;
  const options = [
    { n: 1,   label: '+1' },
    { n: 5,   label: '+5' },
    { n: 10,  label: '+10' },
    { n: 100, label: 'MAX' }, // plafonné automatiquement à Lv.100
  ];

  const btns = options.map(opt => {
    const { cost, levels } = _superCandyQuote(p.level, opt.n);
    if (levels === 0) return '';
    const afford = money >= cost;
    const sub = opt.n === 100 ? `→ Lv.100` : `+${levels} niv.`;
    return `<button class="btn-super-candy" data-candy-n="${opt.n}"
      style="flex:1;min-width:0;font-size:9px;padding:5px 4px;background:var(--bg);
      border:1px solid ${afford ? 'var(--gold)' : 'var(--border)'};border-radius:var(--radius-sm);
      color:${afford ? 'var(--gold)' : 'var(--text-dim)'};cursor:${afford ? 'pointer' : 'default'};
      display:flex;flex-direction:column;gap:1px;align-items:center"${afford ? '' : ' disabled'}>
      <span style="font-family:var(--font-pixel);font-size:9px">🍬 ${opt.label}</span>
      <span style="font-size:7px;opacity:.85">${sub}</span>
      <span style="font-size:7px;color:${afford ? 'var(--gold)' : 'var(--red)'}">${cost.toLocaleString()}₽</span>
    </button>`;
  }).filter(Boolean).join('');

  return `<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border)">
    <div style="font-size:9px;color:var(--text-dim);margin-bottom:6px">🧬 ${_t('pc_super_candy_scientist').toUpperCase()}</div>
    <div style="display:flex;gap:5px">${btns}</div>
  </div>`;
}

function renderPotentialUpgradePanel(p) {
  if (p.potential >= 5) return '';
  const teamIds = new Set([...state.gang.bossTeam]);
  for (const a of state.agents) a.team.forEach(id => teamIds.add(id));
  const cost = POT_UPGRADE_COSTS[p.potential - 1];
  const donors = state.pokemons.filter(d =>
    d.species_en === p.species_en && d.id !== p.id &&
    !d.shiny && d.potential <= p.potential &&
    !teamIds.has(d.id) && !state.trainingRoom.pokemon?.includes(d.id)
  );
  const canUpgrade = donors.length >= cost;
  return `<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border)">
    <div style="font-size:9px;color:var(--text-dim);margin-bottom:6px">${_t('pc_potential_mutation').toUpperCase()}</div>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
      <div style="font-size:10px;flex:1">
        ${'*'.repeat(p.potential)} <span style="color:var(--text-dim)">→</span> ${'*'.repeat(p.potential + 1)}
        <span style="font-size:9px;color:${canUpgrade ? 'var(--green)' : 'var(--red)'}"> (${_t('pc_specimen_count', { have: donors.length, need: cost })})</span>
      </div>
    </div>
    <button id="btnPotUpgrade" style="width:100%;font-size:9px;padding:5px;background:var(--bg);border:1px solid ${canUpgrade ? 'var(--gold)' : 'var(--border)'};border-radius:var(--radius-sm);color:${canUpgrade ? 'var(--gold)' : 'var(--text-dim)'};cursor:${canUpgrade ? 'pointer' : 'default'}"${canUpgrade ? '' : ' disabled'}>
      ${canUpgrade ? _t('pc_mutate_potential').toUpperCase() : _t('pc_not_enough_specimens')}
    </button>
  </div>`;
}

function renderEvolutionPanel(p) {
  const evos = EVO_BY_SPECIES[p.species_en];
  if (!evos || evos.length === 0) return '';

  const hasStone      = (state.inventory.evostone || 0) > 0;
  const itemEvos      = evos.filter(e => e.req === 'item');
  const levelEvos     = evos.filter(e => e.req !== 'item' && typeof e.req === 'number');
  const readyLvlEvos  = levelEvos.filter(e => p.level >= e.req);
  const multiItem     = itemEvos.length > 1;
  const multiLevel    = readyLvlEvos.length > 1;

  let html = '<div style="margin-top:12px;padding-top:8px;border-top:1px solid var(--border)">';
  html += `<div style="font-size:10px;color:var(--text-dim);margin-bottom:6px">${_t('pc_evolution')}</div>`;

  for (const evo of evos) {
    const targetSp = SPECIES_BY_EN[evo.to];
    if (!targetSp) continue;
    const targetName = state.lang === 'fr' ? targetSp.fr : evo.to;

    if (evo.req === 'item') {
      html += '<div style="display:flex;align-items:center;gap:8px;margin-top:6px">'
        + '<img src="' + pokeSprite(evo.to) + '" style="width:32px;height:32px;opacity:' + (hasStone ? 1 : 0.4) + '">'
        + '<div style="flex:1;font-size:10px">' + targetName + '</div>';
      if (!multiItem) {
        // Single item evo → direct button
        html += '<button class="btn-evolve-item" data-evo-target="' + evo.to + '" style="font-size:9px;padding:4px 10px;background:' + (hasStone ? 'var(--gold-dim)' : 'var(--bg)') + ';border:1px solid ' + (hasStone ? 'var(--gold)' : 'var(--border)') + ';border-radius:var(--radius-sm);color:' + (hasStone ? 'var(--bg)' : 'var(--text-dim)') + ';cursor:' + (hasStone ? 'pointer' : 'default') + '"' + (hasStone ? '' : ' disabled') + '>💎 ' + _t('pc_evolve') + '</button>';
      }
      html += '</div>';
    } else {
      const ready = p.level >= evo.req;
      html += '<div style="display:flex;align-items:center;gap:8px;margin-top:6px">'
        + '<img src="' + pokeSprite(evo.to) + '" style="width:32px;height:32px;opacity:' + (ready ? 1 : 0.4) + '">'
        + '<div style="flex:1;font-size:10px">' + targetName + ' (Lv.' + evo.req + ')</div>';
      if (ready && !multiLevel) {
        // Single ready level evo → direct button
        html += '<button class="btn-evolve-level" data-evo-target="' + evo.to + '" style="font-size:9px;padding:4px 10px;background:var(--green);border:1px solid var(--green);border-radius:var(--radius-sm);color:var(--bg);cursor:pointer">' + _t('pc_evolve_bang') + '</button>';
      } else if (!ready) {
        html += '<span style="font-size:9px;color:var(--text-dim)">Lv.' + p.level + '/' + evo.req + '</span>';
      }
      // If ready && multiLevel: individual button omitted — group button below
      html += '</div>';
    }
  }

  // Multi-choice group buttons (card popup)
  if (multiLevel) {
    html += '<button class="btn-evolve-level-multi" style="margin-top:10px;width:100%;font-family:var(--font-pixel);font-size:8px;padding:6px;background:var(--green);border:1px solid var(--green);border-radius:var(--radius-sm);color:var(--bg);cursor:pointer">🎴 ' + _t('pc_choose_evolution', { n: readyLvlEvos.length }) + '</button>';
  }
  if (multiItem) {
    html += '<button class="btn-evolve-item-multi"' + (hasStone ? '' : ' disabled') + ' style="margin-top:6px;width:100%;font-family:var(--font-pixel);font-size:8px;padding:6px;background:' + (hasStone ? 'var(--gold-dim)' : 'var(--bg)') + ';border:1px solid ' + (hasStone ? 'var(--gold)' : 'var(--border)') + ';border-radius:var(--radius-sm);color:' + (hasStone ? 'var(--bg)' : 'var(--text-dim)') + ';cursor:' + (hasStone ? 'pointer' : 'default') + '">🎴 ' + _t('pc_choose_evolution_stone', { n: itemEvos.length }) + '</button>';
  }

  html += '</div>';
  return html;
}

// ── Évoluer un Pokémon jusqu'au stade maximum (level + item) ──
// Branches multiples (ex: Kirlia → Évoli-like double evo) résolues au hasard,
// même logique que _xpEvolveToMax()/checkEvolution() pour rester cohérent.
function _evolveToMax(pk) {
  let evolved = false;
  let sanity = 10;
  while (sanity-- > 0) {
    const evos = EVO_BY_SPECIES[pk.species_en];
    if (!evos || evos.length === 0) break;
    // Try level evolution first (random pick among simultaneously valid branches)
    const levelCandidates = evos.filter(e => e.req !== 'item' && typeof e.req === 'number' && pk.level >= e.req);
    if (levelCandidates.length) {
      const chosen = levelCandidates[Math.floor(Math.random() * levelCandidates.length)];
      evolvePokemon(pk, chosen.to);
      evolved = true; continue;
    }
    // Item evolution: consume a stone (random pick among simultaneously valid branches)
    const itemCandidates = evos.filter(e => e.req === 'item');
    if (itemCandidates.length && (state.inventory.evostone || 0) > 0) {
      state.inventory.evostone--;
      const chosen = itemCandidates[Math.floor(Math.random() * itemCandidates.length)];
      evolvePokemon(pk, chosen.to);
      evolved = true; continue;
    }
    break;
  }
  return evolved;
}


// ── XP-only chain evolution (auto-random for multi-path) ──
function _xpEvolveToMax(pk) {
  let evolved = false;
  let sanity = 10;
  while (sanity-- > 0) {
    const evos = EVO_BY_SPECIES[pk.species_en];
    if (!evos || evos.length === 0) break;
    const candidates = evos.filter(e => e.req !== 'item' && typeof e.req === 'number' && pk.level >= e.req);
    if (!candidates.length) break;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    evolvePokemon(pk, chosen.to);
    evolved = true;
  }
  return evolved;
}

// ── Bulk XP evo: evolve list, save, refresh ──
function _xpBulkEvolve(pks) {
  let count = 0;
  for (const pk of pks) { if (_xpEvolveToMax(pk)) count++; }
  saveState(); _pcLastRenderKey = ''; renderPCTab();
  if (count) notify(_t('pc_evolutions_done', { n: count }), 'gold');
}

// ── Bulk Stone evo: evolve list (level then item), save, refresh ──
function _stoneBulkEvolve(pks) {
  let count = 0;
  for (const pk of pks) { if (_evolveToMax(pk)) count++; }
  saveState(); _pcLastRenderKey = ''; renderPCTab();
  if (count) notify(_t('pc_pokemon_evolved_count', { n: count }), 'gold');
}

// ── Evo stats helper ──
function _getEvoInfo(pks) {
  const xpEvolvable = pks.filter(pk => {
    const evos = EVO_BY_SPECIES[pk.species_en];
    return evos && evos.some(e => e.req !== 'item' && typeof e.req === 'number' && pk.level >= e.req);
  });
  const stoneEvolvable = pks.filter(pk => {
    const evos = EVO_BY_SPECIES[pk.species_en];
    return evos && evos.some(e => e.req === 'item');
  });
  return { xpEvolvable, stoneEvolvable };
}

// ── Evolution preview popup ──────────────────────────────────────
// Shows market value before → cost → market value after evolution.
function _showEvoPreviewPopup(evolvable, type, onConfirm) {
  if (!evolvable.length) return;
  const stoneNeeded = type === 'stone' ? evolvable.length : 0;
  const stoneHave   = state.inventory.evostone || 0;
  const shortage    = Math.max(0, stoneNeeded - stoneHave);
  const canBuyMore  = shortage > 0 && state.gang.money >= shortage * 5000;
  const confirmDisabled = type === 'stone' && shortage > 0 && !canBuyMore;
  const shinyCount  = evolvable.filter(p => p.shiny).length;

  // Build transition preview (from → to) — first candidate per species pair
  const transitionMap = {};
  for (const pk of evolvable) {
    const evos = EVO_BY_SPECIES[pk.species_en] || [];
    const candidates = type === 'xp'
      ? evos.filter(e => e.req !== 'item' && typeof e.req === 'number' && pk.level >= e.req)
      : evos.filter(e => e.req === 'item');
    if (!candidates.length) continue;
    const sample = candidates[0];
    const key = `${pk.species_en}→${sample.to}`;
    if (!transitionMap[key]) transitionMap[key] = { from: pk.species_en, to: sample.to, count: 0 };
    transitionMap[key].count++;
  }

  // Market value before and after (mock evolved species for price estimation)
  const beforeTotal = evolvable.reduce((s, pk) => s + calculatePrice(pk), 0);
  const afterTotal  = evolvable.reduce((s, pk) => {
    const evos = EVO_BY_SPECIES[pk.species_en] || [];
    const candidates = type === 'xp'
      ? evos.filter(e => e.req !== 'item' && typeof e.req === 'number' && pk.level >= e.req)
      : evos.filter(e => e.req === 'item');
    if (!candidates.length) return s + calculatePrice(pk);
    return s + calculatePrice(Object.assign({}, pk, { species_en: candidates[0].to }));
  }, 0);
  const valueDiff = afterTotal - beforeTotal;

  const confirmLabel = type === 'stone' && shortage > 0 && canBuyMore
    ? _t('pc_buy_stones_and_evolve', { n: shortage, price: (shortage * 5000).toLocaleString() })
    : _t('pc_evolve_bang');

  const modal = document.createElement('div');
  modal.style.cssText = 'position:fixed;inset:0;z-index:9100;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center';
  modal.innerHTML = `
    <div style="background:var(--bg-panel);border:2px solid var(--gold-dim);border-radius:var(--radius);padding:20px;max-width:360px;width:90%;font-family:var(--font-pixel)">
      <div style="font-size:10px;color:var(--gold);margin-bottom:12px">${_t('pc_group_evolution').toUpperCase()} — ${type === 'xp' ? '⬆ XP' : `💎 ${_t('pc_stone').toUpperCase()}`}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:12px;text-align:center">
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px">
          <div style="font-size:11px;color:var(--text)">${beforeTotal.toLocaleString()}₽</div>
            <div style="font-size:7px;color:var(--text-dim);margin-top:3px">${_t('pc_before').toUpperCase()}</div>
        </div>
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px">
          <div style="font-size:13px;color:${type === 'stone' ? (shortage > 0 ? 'var(--red)' : 'var(--gold)') : 'var(--green,#4caf50)'}">
            ${type === 'stone' ? `💎×${stoneNeeded}` : 'XP ✓'}</div>
          <div style="font-size:7px;color:var(--text-dim)">${type === 'stone' ? _t('pc_available_count', { n: stoneHave }) : _t('pc_free').toUpperCase()}</div>
        </div>
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px">
          <div style="font-size:11px;color:var(--green,#4caf50)">${afterTotal.toLocaleString()}₽</div>
          <div style="font-size:7px;color:${valueDiff >= 0 ? 'var(--green,#4caf50)' : 'var(--red)'};margin-top:3px">${valueDiff >= 0 ? '+' : ''}${valueDiff.toLocaleString()}₽</div>
        </div>
      </div>
      ${shinyCount > 0 ? `<div style="font-size:8px;color:var(--gold);margin-bottom:8px;text-align:center">${_t('pc_shinies_included', { n: shinyCount })}</div>` : ''}
      <div style="font-size:8px;color:var(--text-dim);margin-bottom:6px">${_t('pc_planned_evolutions')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;max-height:100px;overflow-y:auto">
        ${Object.values(transitionMap).map(({ from, to, count }) =>
          `<div style="display:flex;align-items:center;gap:3px;background:var(--bg);border:1px solid var(--border);border-radius:3px;padding:3px 6px;font-size:8px">
            <img src="${pokeSprite(from)}" style="width:18px;height:18px">
            <span style="color:var(--text-dim)">→</span>
            <img src="${pokeSprite(to)}" style="width:18px;height:18px">
            <span style="color:var(--text-dim)">×${count}</span>
          </div>`
        ).join('')}
      </div>
      ${type === 'stone' && shortage > 0 ? `<div style="font-size:8px;margin-bottom:8px;color:${canBuyMore ? 'var(--gold)' : 'var(--red)'}">
        ${canBuyMore ? _t('pc_buy_stones', { n: shortage, price: (shortage * 5000).toLocaleString() }) : _t('pc_buy_stones_insufficient', { n: shortage })}
      </div>` : ''}
      <div style="display:flex;gap:8px">
      <button id="evoPrevCancel" style="flex:1;font-size:8px;padding:8px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">${_t('pc_cancel')}</button>
        <button id="evoPrevConfirm" ${confirmDisabled ? 'disabled' : ''} style="flex:1;font-size:8px;padding:8px;background:var(--bg);border:1px solid ${confirmDisabled ? 'var(--border)' : 'var(--gold)'};border-radius:var(--radius-sm);color:${confirmDisabled ? 'var(--text-dim)' : 'var(--gold)'};cursor:${confirmDisabled ? 'default' : 'pointer'}">${confirmLabel}</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.querySelector('#evoPrevCancel').addEventListener('click', () => modal.remove());
  modal.querySelector('#evoPrevConfirm').addEventListener('click', () => {
    if (confirmDisabled) return;
    modal.remove();
    if (type === 'stone' && shortage > 0 && canBuyMore) {
      const _stoneCost = shortage * 5000;
      state.gang.money -= _stoneCost;
      EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -_stoneCost, newTotal: state.gang.money });
      state.inventory.evostone = (state.inventory.evostone || 0) + shortage;
      updateTopBar();
    }
    onConfirm(evolvable);
  });
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
}

// ── Helpers communs pour les 3 versions de fiche ─────────────────────────────

// _getLv100Data extrait vers modules/systems/pokemonRating.js
// (importé en haut de fichier)

// Fiche stats (V2 validée) — Preview Duel : maintenant | Lv.100
function _statsV2(p) {
  const { lv100, lv100PC, grade, gradeColor, nat, natBonus, natMalus, s100 } = _getLv100Data(p);
  const curr = p.stats;
  const natTag = (natBonus || natMalus)
    ? `<div style="margin-top:4px;font-size:8px">
        ${natBonus ? `<span style="color:#81c784">${natBonus}</span>` : ''}
        ${natMalus ? `<span style="color:#e57373;margin-left:4px">${natMalus}</span>` : ''}
      </div>` : '';
  const statRow = (label, cur, lv, color) => `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--border)">
      <span style="font-size:8px;color:${color};font-family:var(--font-pixel);width:28px">${label}</span>
      <span style="font-size:10px;color:var(--text-dim)">${cur}</span>
      <span style="font-size:8px;color:var(--text-dim)">→</span>
      <span style="font-size:11px;font-weight:bold;color:${gradeColor}">${lv}</span>
    </div>`;
  return `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:10px">
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);padding:6px">
      <div style="font-size:8px;color:var(--text-dim);font-family:var(--font-pixel);margin-bottom:4px">${_t('pc_now').toUpperCase()}</div>
        <div style="font-size:12px;font-weight:bold;color:var(--text)">${getPokemonPower(p).toLocaleString()} <span style="font-size:8px;color:var(--text-dim)">PC</span></div>
        <div style="font-size:9px;color:var(--text-dim);margin-top:2px">ATK ${curr.atk} · DEF ${curr.def} · VIT ${curr.spd}</div>
        <div style="font-size:8px;color:var(--text-dim);margin-top:2px">Lv.${p.level}</div>
        ${natTag}
      </div>
      <div style="background:rgba(${gradeColor === 'var(--gold)' ? '255,200,60' : '100,181,246'},0.06);border:1px solid ${gradeColor};border-radius:var(--radius-sm);padding:6px">
        <div style="font-size:8px;font-family:var(--font-pixel);margin-bottom:4px;color:${gradeColor}">LV.100 ↑</div>
        <div style="font-size:12px;font-weight:bold;color:${gradeColor}">${lv100PC.toLocaleString()} <span style="font-size:8px;opacity:.7">PC</span></div>
        <div style="font-size:9px;color:var(--text-dim);margin-top:2px">ATK ${s100.atk} · DEF ${s100.def} · VIT ${s100.spd}</div>
        <div style="margin-top:4px;font-size:9px;font-weight:bold;color:${gradeColor};font-family:var(--font-pixel)">Grade ${grade}</div>
      </div>
    </div>
    <div style="margin-top:5px;display:flex;flex-direction:column;gap:2px">
      ${statRow('ATK', curr.atk, s100.atk, '#e57373')}
      ${statRow('DEF', curr.def, s100.def, '#64b5f6')}
      ${statRow('VIT', curr.spd, s100.spd, '#81c784')}
    </div>`;
}

function _statsBlockHTML(p) {
  return _statsV2(p);
}

// ─────────────────────────────────────────────────────────────────────────────
function renderPokemonDetail() {
  const panel = document.getElementById('pokemonDetail');
  if (!panel) return;

  // ── Mode groupe — multi-sélection de groupes (Ctrl+Clic) ─────
  if (pcGroupMode && _pcSelectedGroups.size > 0) {
    panel.classList.remove('hidden');
    const tIds = new Set([...state.gang.bossTeam]);
    for (const a of state.agents) a.team.forEach(id => tIds.add(id));
    // Preserve selection order when evolution stones are limited.
    const groups = new Map([..._pcSelectedGroups].map(sp => [sp, []]));
    for (const p of filteredPcList().list) groups.get(p.species_en)?.push(p);
    for (const [sp, members] of groups) if (!members.length) _pcSelectedGroups.delete(sp);
    const allPks = [...groups.values()].flat();
    if (!allPks.length) { panel.classList.add('hidden'); return; }
    const sellable = selectionForSale(allPks, tIds);
    const totalValue = sellable.reduce((s, pk) => s + calculatePrice(pk), 0);
    const shinyCount = allPks.filter(p => p.shiny).length;
    const { xpEvolvable: gmXpEvo, stoneEvolvable: gmStoneEvo } = _getEvoInfo(allPks);
    const gmStoneHave = state.inventory.evostone || 0;

    panel.innerHTML = `
      <div style="padding:10px;font-family:var(--font-pixel)">
        <div style="font-size:11px;color:var(--gold);margin-bottom:4px">${_t('pc_selected_species_count', { n: _pcSelectedGroups.size })}</div>
        <div style="font-size:8px;color:var(--text-dim);margin-bottom:8px">${_t('pc_ctrl_click_species')}</div>
        <div style="display:flex;flex-wrap:wrap;gap:3px;justify-content:center;margin-bottom:10px">
          ${[..._pcSelectedGroups].slice(0, 10).map(sp => `<img src="${pokeSprite(sp, false)}" style="width:32px;height:32px">`).join('')}
          ${_pcSelectedGroups.size > 10 ? `<div style="font-size:9px;color:var(--text-dim);align-self:center">+${_pcSelectedGroups.size - 10}</div>` : ''}
        </div>
        <div style="font-size:8px;color:var(--text-dim);margin-bottom:8px">
          ${_t('pc_group_summary', { total: allPks.length, sellable: sellable.length })}
          ${shinyCount > 0 ? `<br><span style="color:var(--gold)">${_t('pc_shinies_in_evos', { n: shinyCount })}</span>` : ''}
        </div>
        <div style="display:flex;flex-direction:column;gap:5px">
          ${gmXpEvo.length > 0 ? `
          <button id="btnEvoXPGroupMulti" style="width:100%;font-size:9px;padding:6px;background:var(--bg);border:1px solid var(--green,#4caf50);border-radius:var(--radius-sm);color:var(--green,#4caf50);cursor:pointer">
            ⬆ ${_t('pc_evolve_xp_count', { n: gmXpEvo.length })}
          </button>` : ''}
          ${gmStoneEvo.length > 0 ? `
          <button id="btnEvoStoneGroupMulti" style="width:100%;font-size:9px;padding:6px;background:var(--bg);border:1px solid ${gmStoneHave > 0 ? 'var(--gold)' : 'var(--border)'};border-radius:var(--radius-sm);color:${gmStoneHave > 0 ? 'var(--gold)' : 'var(--text-dim)'};cursor:pointer">
            💎 ${_t('pc_evolve_stone_count', { n: gmStoneEvo.length, available: gmStoneHave })}
          </button>` : ''}
          ${sellable.length > 0 ? `
          <button id="btnSellGroupMulti" style="width:100%;font-size:9px;padding:6px;background:var(--red-dark);border:1px solid var(--red);border-radius:var(--radius-sm);color:var(--text);cursor:pointer">
            ${_t('pc_sell_pokemon_value', { n: sellable.length, total: totalValue.toLocaleString() })}
          </button>` : ''}
          <button id="btnClearGroupMulti" style="width:100%;font-size:9px;padding:5px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">
            ${_t('pc_cancel_selection')}
          </button>
        </div>
      </div>`;

    document.getElementById('btnEvoXPGroupMulti')?.addEventListener('click', () => {
      _showEvoPreviewPopup(gmXpEvo, 'xp', pks => _xpBulkEvolve(pks));
    });
    document.getElementById('btnEvoStoneGroupMulti')?.addEventListener('click', () => {
      _showEvoPreviewPopup(gmStoneEvo, 'stone', pks => _stoneBulkEvolve(pks));
    });
    document.getElementById('btnSellGroupMulti')?.addEventListener('click', () => {
      const ids = sellable.map(pk => pk.id);
      showConfirm(_t('pc_sell_selected_species_confirm', { n: ids.length, species: [..._pcSelectedGroups].map(sp => speciesName(sp)).join(', '), total: totalValue.toLocaleString() }), () => {
        sellPokemon(ids);
        _pcSelectedGroups.clear();
        _pcLastRenderKey = '';
        updateTopBar(); renderPCTab();
      }, null, { confirmLabel: _t('pc_sell'), cancelLabel: _t('pc_cancel'), danger: true });
    });
    document.getElementById('btnClearGroupMulti')?.addEventListener('click', () => {
      _pcSelectedGroups.clear();
      renderPokemonGrid(true); renderPokemonDetail();
    });
    return;
  }

  // ── Mode groupe — espèce unique sélectionnée ──────────────────
  if (pcGroupMode && pcGroupSpecies) {
    renderPokemonDetailGroup(pcGroupSpecies);
    return;
  }

  // ── Multi-sélection ───────────────────────────────────────────
  if (pcSelectedIds.size > 1) {
    panel.classList.remove('hidden');
    const byId = new Map(state.pokemons.map(p => [p.id, p]));
    const pks = [...pcSelectedIds].map(id => byId.get(id)).filter(Boolean);
    const tIds = new Set([...state.gang.bossTeam]);
    for (const a of state.agents) a.team.forEach(id => tIds.add(id));
    // Shinies excluded from group sell by default — must sell from individual sheet
    const sellable = selectionForSale(pks, tIds);
    const totalValue = sellable.reduce((s, pk) => s + calculatePrice(pk), 0);
    const shinyCount = pks.filter(pk => pk.shiny).length;
    const favCount   = pks.filter(pk => pk.favorite).length;
    const allFav     = pks.every(pk => pk.favorite);

    // Evolvable Pokémon analysis (includes shinies — they evolve too)
    const { xpEvolvable: msXpEvo, stoneEvolvable: msStoneEvo } = _getEvoInfo(pks);
    const msStoneHave = state.inventory.evostone || 0;

    panel.innerHTML = `
      <div style="padding:10px;font-family:var(--font-pixel)">
        <div style="font-size:11px;color:var(--gold);margin-bottom:4px">${_t('pc_selected_count', { n: pks.length })}</div>
        <div style="font-size:8px;color:var(--text-dim);margin-bottom:8px">${_t('pc_ctrl_click')}</div>
        <div style="display:flex;flex-wrap:wrap;gap:3px;justify-content:center;margin-bottom:10px">
          ${pks.slice(0, 15).map(pk => `<img src="${pokeSprite(pk.species_en, pk.shiny)}" style="width:28px;height:28px;${pk.shiny ? 'filter:drop-shadow(0 0 3px gold)' : ''}">`).join('')}
          ${pks.length > 15 ? `<div style="font-size:9px;color:var(--text-dim);align-self:center">+${pks.length - 15}</div>` : ''}
        </div>

        <div style="display:flex;flex-direction:column;gap:5px">

          <!-- Favoris -->
          <button id="btnMultiFav" style="width:100%;font-size:9px;padding:6px;background:var(--bg);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer">
            ${allFav ? _t('pc_remove_all_favorites') : _t('pc_mark_favorite_count', { n: pks.length - favCount })}
          </button>

          <!-- Évoluer XP -->
          ${msXpEvo.length > 0 ? `
          <button id="btnMultiEvoXP" style="width:100%;font-size:9px;padding:6px;background:var(--bg);border:1px solid var(--green,#4caf50);border-radius:var(--radius-sm);color:var(--green,#4caf50);cursor:pointer">
            ⬆ ${_t('pc_evolve_xp_count', { n: msXpEvo.length })}
          </button>` : ''}

          <!-- Évoluer Pierre -->
          ${msStoneEvo.length > 0 ? `
          <button id="btnMultiEvoStone" style="width:100%;font-size:9px;padding:6px;background:var(--bg);border:1px solid ${msStoneHave > 0 ? 'var(--gold)' : 'var(--border)'};border-radius:var(--radius-sm);color:${msStoneHave > 0 ? 'var(--gold)' : 'var(--text-dim)'};cursor:pointer">
            💎 ${_t('pc_evolve_stone_count', { n: msStoneEvo.length, available: msStoneHave })}
          </button>` : ''}

          <!-- Vente groupée -->
          ${sellable.length > 0 ? `
          <div style="font-size:8px;color:var(--text-dim);margin-top:4px">
            ${_t('pc_sellable_count', { n: sellable.length })} — <span style="color:var(--gold)">${totalValue.toLocaleString()}₽</span>
            ${shinyCount > 0 ? `<br><span style="color:var(--gold)">${_t('pc_shinies_excluded', { n: shinyCount })}</span>` : ''}
          </div>
          <button id="btnSellMulti" style="width:100%;font-size:9px;padding:6px;background:var(--red-dark);border:1px solid var(--red);border-radius:var(--radius-sm);color:var(--text);cursor:pointer">
            ${_t('pc_sell_pokemon_value', { n: sellable.length, total: totalValue.toLocaleString() })}
          </button>` : (shinyCount > 0 ? `<div style="font-size:8px;color:var(--text-dim);margin-top:4px">${_t('pc_shinies_not_sellable_here')}</div>` : '')}

          <!-- Annuler -->
          <button id="btnClearMulti" style="width:100%;font-size:9px;padding:5px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">
            ${_t('pc_cancel_selection')}
          </button>
        </div>
      </div>`;

    // Favourite toggle
    document.getElementById('btnMultiFav')?.addEventListener('click', () => {
      const newFav = !allFav;
      pks.forEach(pk => { pk.favorite = newFav; });
      saveState();
      _pcLastRenderKey = ''; renderPCTab();
    });

    // XP bulk evolve
    document.getElementById('btnMultiEvoXP')?.addEventListener('click', () => {
      _showEvoPreviewPopup(msXpEvo, 'xp', pks => _xpBulkEvolve(pks));
    });

    // Stone bulk evolve
    document.getElementById('btnMultiEvoStone')?.addEventListener('click', () => {
      _showEvoPreviewPopup(msStoneEvo, 'stone', pks => _stoneBulkEvolve(pks));
    });

    // Sell
    document.getElementById('btnSellMulti')?.addEventListener('click', () => {
      const ids = sellable.map(pk => pk.id);
      showConfirm(_t('pc_sell_selected_confirm', { n: ids.length, total: totalValue.toLocaleString() }), () => {
        sellPokemon(ids);
        pcSelectedIds.clear();
        _pcLastRenderKey = '';
        updateTopBar(); renderPCTab();
      }, null, { confirmLabel: _t('pc_sell'), cancelLabel: _t('pc_cancel'), danger: true });
    });

    document.getElementById('btnClearMulti')?.addEventListener('click', () => {
      resetPcSelection();
      syncCardSelection(document.getElementById('pokemonGrid').querySelectorAll('.pc-pokemon'));
      renderPokemonDetail();
    });
    return;
  }

  if (!pcSelectedId) {
    panel.classList.add('hidden');
    return;
  }

  const p = state.pokemons.find(pk => pk.id === pcSelectedId);
  if (!p) {
    panel.classList.add('hidden');
    pcSelectedId = null;
    return;
  }

  panel.classList.remove('hidden');
  const sp = SPECIES_BY_EN[p.species_en];
  const nat = NATURES[p.nature];
  const natName = nat ? (state.lang === 'fr' ? nat.fr : nat.en) : p.nature;
  const zoneDef = ZONE_BY_ID[p.capturedIn];
  const zoneName = zoneDef ? (state.lang === 'fr' ? zoneDef.fr : zoneDef.en) : p.capturedIn;
  const power = getPokemonPower(p);
  const price = calculatePrice(p);

  panel.innerHTML = `
    <div style="text-align:center;margin-bottom:12px">
      <img src="${pokeSprite(p.species_en, p.shiny)}" style="width:96px;height:96px;${p.shiny ? 'filter:drop-shadow(0 0 6px var(--gold))' : ''}">
      <div style="font-family:var(--font-pixel);font-size:12px;margin-top:4px">${speciesName(p.species_en)}${p.shiny ? ' ✨' : ''}</div>
      <div style="font-size:10px;color:var(--text-dim)">#${String(p.dex).padStart(3, '0')} — ${sp?.types.map(typeFr).join('/') || '?'}</div>
      ${p.homesick ? `<div style="display:inline-block;margin-top:4px;padding:2px 8px;background:#1a100a;border:1px solid #8b4513;border-radius:3px;font-size:9px;color:#cd853f">🏠 ${_t('pc_homesick')}</div>` : ''}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11px;margin-bottom:12px">
      <div>${t('level')}: <b>${p.level}</b></div>
      <div>${t('nature')}: <b>${natName}</b></div>
      <div>${t('potential')}: <b style="color:var(--gold)">${'★'.repeat(p.potential)}</b></div>
      <div>PC: <b>${power}</b></div>
    </div>
    <div style="font-size:11px;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
        <span style="color:var(--text-dim)">${t('moves')}:</span>
        <button id="btnChangeMoves" style="font-size:8px;padding:2px 7px;background:var(--bg);border:1px solid var(--border-light);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer" title="${_t('pc_change_moves_cost')}">🔄 10k₽</button>
      </div>
      ${p.moves.map(m => `<div style="padding:2px 0">▸ ${state.lang === 'fr' ? m : (typeof MOVES_DATA_EN !== 'undefined' ? (MOVES_DATA_EN[m] || m) : m)}</div>`).join('')}
    </div>
    <div id="pcStatsBlock" style="font-size:11px;margin-bottom:8px;padding:8px;background:rgba(255,255,255,.02);border:1px solid var(--border);border-radius:var(--radius-sm)">
      ${_statsBlockHTML(p)}
    </div>
    <div style="font-size:10px;color:var(--text-dim);margin-bottom:8px">${t('zone_caught')}: ${zoneName}</div>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px">
      <div style="font-size:10px;color:var(--gold);flex:1">${_t('pc_value', { price })}${getMarketSaturation(p.species_en) > 0 ? ` <span style="color:var(--red);font-size:9px">${_t('pc_market_supply', { percent: getMarketSaturation(p.species_en) })}</span>` : ''}</div>
      <button id="btnFavToggle" style="font-size:10px;padding:4px 10px;background:${p.favorite ? 'var(--gold-dim)' : 'var(--bg)'};border:1px solid ${p.favorite ? 'var(--gold)' : 'var(--border)'};border-radius:var(--radius-sm);color:${p.favorite ? 'var(--bg)' : 'var(--text-dim)'};cursor:pointer">${p.favorite ? '⭐' : '☆'} ${_t('pc_favorite')}</button>
    </div>
    ${(() => {
      // Check if in a team
      const inBossTeam = state.gang.bossTeam.includes(p.id);
      const inAgentTeam = state.agents.find(a => a.team.includes(p.id));
      const teamLabel = inBossTeam ? _t('pc_boss_team')
        : inAgentTeam ? _t('pc_agent_team', { agent: inAgentTeam.name })
        : null;
      if (teamLabel) {
        return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px"><button style="flex:1;font-size:10px;padding:6px;background:var(--bg);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer" id="btnRemoveFromTeam">🔓 ${_t('pc_remove_from_team', { team: teamLabel })}</button></div>`;
      }
      return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px"><button style="flex:1;font-size:10px;padding:6px;background:var(--bg);border:1px solid var(--green);border-radius:var(--radius-sm);color:var(--green);cursor:pointer" id="btnAssignTo">📋 ${_t('pc_assign_to')}</button></div>`;
    })()}
    ${(() => {
      const pensionSlots = state.pension?.slots || [];
      const maxPensionSlots = 2 * (1 + (state.pension?.extraPairsPurchased || 0));
      const inPension = pensionSlots.includes(p.id);
      const inTraining = state.trainingRoom?.pokemon?.includes(p.id);
      const inTeam = state.gang.bossTeam.includes(p.id) || state.agents.some(a => a.team.includes(p.id));
      if (inTeam) return '';
      const pensionFull = pensionSlots.length >= maxPensionSlots;
      const trainingFull = (state.trainingRoom?.pokemon?.length || 0) >= 6 + (state.trainingRoom?.extraSlots || 0);
      let btns = '';
      if (!inPension && !inTraining) {
        btns += `<button style="flex:1;font-size:10px;padding:6px;background:var(--bg);border:1px solid var(--border-light);border-radius:var(--radius-sm);color:${pensionFull ? 'var(--text-dim)' : 'var(--text)'};cursor:${pensionFull ? 'default' : 'pointer'}" id="btnSendPension"${pensionFull ? ' disabled' : ''}>${_t('pc_pension')}${pensionFull ? ` ${_t('pc_full')}` : ''}</button>`;
        btns += `<button style="flex:1;font-size:10px;padding:6px;background:var(--bg);border:1px solid var(--border-light);border-radius:var(--radius-sm);color:${trainingFull ? 'var(--text-dim)' : 'var(--text)'};cursor:${trainingFull ? 'default' : 'pointer'}" id="btnSendTraining"${trainingFull ? ' disabled' : ''}>${_t('pc_training')}${trainingFull ? ` ${_t('pc_full')}` : ''}</button>`;
      } else if (inPension) {
        btns += `<button style="flex:1;font-size:10px;padding:6px;background:var(--bg);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer" id="btnRemovePension">${_t('pc_remove_pension')}</button>`;
      } else if (inTraining) {
        btns += `<button style="flex:1;font-size:10px;padding:6px;background:var(--bg);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer" id="btnRemoveTraining">${_t('pc_remove_training')}</button>`;
      }
      return btns ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">${btns}</div>` : '';
    })()}
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button style="flex:1;font-size:10px;padding:6px;background:var(--red-dark);border:1px solid var(--red);border-radius:var(--radius-sm);color:var(--text);cursor:pointer" id="btnSellOne">${t('sell')} (${price}₽)</button>
      <button style="flex:1;font-size:10px;padding:6px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer" id="btnRelease">${t('release')}</button>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
      <button id="btnRename" style="flex:1;font-size:10px;padding:6px;background:var(--bg);border:1px solid var(--border-light);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">✏ ${_t('pc_rename')}</button>
    </div>
    <div style="margin-top:8px">
      <button id="btnFilterSpecies" style="width:100%;font-size:9px;padding:5px;background:var(--bg);border:1px solid var(--blue);border-radius:var(--radius-sm);color:var(--blue);cursor:pointer;font-family:var(--font-pixel)">
        🔍 ${_t('pc_view_all_species', { pokemon: speciesName(p.species_en), n: state.pokemons.filter(x => x.species_en === p.species_en).length })}
      </button>
    </div>
    ${renderSuperCandyPanel(p)}
    ${renderEvolutionPanel(p)}
    ${renderPotentialUpgradePanel(p)}
    ${renderPokemonHistory(p)}
  `;

  // (selector V1/V2/V3 retiré — V2 validée comme version unique)

  document.getElementById('btnFavToggle')?.addEventListener('click', () => {
    p.favorite = !p.favorite;
    saveState();
    renderPCTab();
  });

  document.getElementById('btnChangeMoves')?.addEventListener('click', () => {
    const cost = 10000;
    if (state.gang.money < cost) {
      notify(_t('pc_insufficient_funds_moves'), 'error');
      return;
    }
    const sp2 = SPECIES_BY_EN[p.species_en];
    if (!sp2 || !sp2.moves?.length) {
      notify(_t('pc_no_moves_available'), 'error');
      return;
    }
    const confirmMsg = _t('pc_change_moves_confirm', { pokemon: speciesName(p.species_en) });
    showConfirm(confirmMsg,
      () => {
        state.gang.money -= cost;
        EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -cost, newTotal: state.gang.money });
        state.stats.totalMoneySpent = (state.stats.totalMoneySpent || 0) + cost;
        p.moves = rollMoves(p.species_en);
        saveState();
        const movesDisplay = p.moves.map(m => state.lang === 'fr' ? m : (typeof MOVES_DATA_EN !== 'undefined' ? (MOVES_DATA_EN[m] || m) : m)).join(', ');
        notify(_t('pc_moves_changed', { moves: movesDisplay }), 'gold');
        renderPCTab();
        updateTopBar();
      },
      null, { confirmLabel: _t('pc_change'), cancelLabel: _t('pc_cancel') }
    );
  });

  // ── Super Bonbons : achat direct de niveaux (Scientifique) ──
  panel.querySelectorAll('.btn-super-candy').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = parseInt(btn.dataset.candyN, 10);
      if (!n || p.level >= 100) return;
      const { cost, levels } = _superCandyQuote(p.level, n);
      if (levels === 0) return;
      if ((state.gang.money || 0) < cost) { notify(_t('pc_insufficient_pokedollars'), 'error'); return; }
      const fromLevel = p.level;
      // Monte niveau par niveau pour gérer correctement les évolutions par palier.
      // autoPick : résout les évolutions multi-branches sans popup (sinon un modal
      // par palier s'empilerait et le niveau grimperait sans attendre le choix).
      for (let i = 0; i < levels && p.level < 100; i++) {
        p.level++;
        tryAutoEvolution(p, { autoPick: true });
      }
      p.xp = 0;
      p.stats = calculateStats(p);
      state.gang.money -= cost;
      EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -cost, newTotal: state.gang.money });
      state.stats.totalMoneySpent = (state.stats.totalMoneySpent || 0) + cost;
      if (Array.isArray(p.history)) {
        p.history.push({ type: 'levelup', ts: Date.now(), level: p.level });
      }
      saveState();
      notify(`🍬 ${speciesName(p.species_en)} : Lv.${fromLevel} → Lv.${p.level} (−${cost.toLocaleString()}₽)`, 'gold');
      globalThis.SFX?.play('levelUp');
      renderPCTab();
      updateTopBar();
    });
  });

  document.getElementById('btnSellOne')?.addEventListener('click', () => {
    sellPokemon([p.id]);
    pcSelectedId = null;
    updateTopBar();
    renderPCTab();
  });
  document.getElementById('btnRelease')?.addEventListener('click', () => {
    // Unassign from agent
    for (const agent of state.agents) {
      agent.team = agent.team.filter(id => id !== p.id);
    }
    state.gang.bossTeam = state.gang.bossTeam.filter(id => id !== p.id);
    state.pokemons = state.pokemons.filter(pk => pk.id !== p.id); _dirty();
    pcSelectedId = null;
    saveState();
    renderPCTab();
  });
  document.getElementById('btnAssignTo')?.addEventListener('click', () => {
    openAssignToPicker(p.id);
  });
  document.getElementById('btnRemoveFromTeam')?.addEventListener('click', () => {
    // Remove from all teams
    state.gang.bossTeam = state.gang.bossTeam.filter(id => id !== p.id);
    for (const agent of state.agents) {
      agent.team = agent.team.filter(id => id !== p.id);
    }
    saveState();
    renderPCTab();
    notify(_t('pc_removed_from_team'), 'success');
  });

  document.getElementById('btnSendPension')?.addEventListener('click', () => {
    removePokemonFromAllAssignments(p.id);
    const maxSlots = 2 * (1 + (state.pension?.extraPairsPurchased || 0));
    if ((state.pension.slots || []).length >= maxSlots) { notify('Pension pleine'); return; }
    if (!state.pension.slots.includes(p.id)) state.pension.slots.push(p.id);
    saveState();
    notify(`${speciesName(p.species_en)} → Pension`, 'success');
    renderPCTab();
  });
  document.getElementById('btnSendTraining')?.addEventListener('click', () => {
    removePokemonFromAllAssignments(p.id);
    if (!state.trainingRoom.pokemon) state.trainingRoom.pokemon = [];
    if (state.trainingRoom.pokemon.length >= 6 + (state.trainingRoom.extraSlots || 0)) { notify(`Salle pleine (max ${6 + (state.trainingRoom.extraSlots || 0)})`); return; }
    if (!state.trainingRoom.pokemon.includes(p.id)) state.trainingRoom.pokemon.push(p.id);
    saveState();
    notify(`${speciesName(p.species_en)} → Formation`, 'success');
    renderPCTab();
  });
  document.getElementById('btnRemovePension')?.addEventListener('click', () => {
    state.pension.slots = (state.pension.slots || []).filter(id => id !== p.id);
    saveState();
    notify(_t('pc_removed_from_pension_notice', { pokemon: speciesName(p.species_en) }), 'success');
    renderPCTab();
  });
  document.getElementById('btnRemoveTraining')?.addEventListener('click', () => {
    state.trainingRoom.pokemon = state.trainingRoom.pokemon.filter(id => id !== p.id);
    saveState();
    notify(_t('pc_removed_from_training_notice', { pokemon: speciesName(p.species_en) }), 'success');
    renderPCTab();
  });

  document.getElementById('btnFilterSpecies')?.addEventListener('click', () => {
    filterPCBySpecies(p.species_en);
  });

  document.getElementById('btnRename')?.addEventListener('click', () => {
    openRenameModal(p.id);
  });

  // Potential upgrade button
  document.getElementById('btnPotUpgrade')?.addEventListener('click', () => {
    if (p.potential >= 5) return;
    const teamIds = new Set([...state.gang.bossTeam]);
    for (const a of state.agents) a.team.forEach(id => teamIds.add(id));
    const cost = POT_UPGRADE_COSTS[p.potential - 1];
    const donors = state.pokemons.filter(d =>
      d.species_en === p.species_en && d.id !== p.id && !d.shiny &&
      !teamIds.has(d.id) && !state.trainingRoom.pokemon?.includes(d.id)
    );
    if (donors.length < cost) return;
    donors.slice(0, cost).forEach(d => {
      state.pokemons = state.pokemons.filter(pk => pk.id !== d.id);
    }); _dirty();
    p.potential++;
    p.stats = calculateStats(p);
    saveState();
    notify(`${speciesName(p.species_en)} est maintenant ${'*'.repeat(p.potential)} !`, 'gold');
    renderPCTab();
    updateTopBar();
  });

  // Evolution buttons
  // Single level evo
  panel.querySelectorAll('.btn-evolve-level').forEach(btn => {
    btn.addEventListener('click', () => {
      evolvePokemon(p, btn.dataset.evoTarget);
      _pcLastRenderKey = ''; renderPCTab();
    });
  });
  // Multi level evo → card popup
  panel.querySelector('.btn-evolve-level-multi')?.addEventListener('click', () => {
    const readyEvos = (EVO_BY_SPECIES[p.species_en] || []).filter(e => e.req !== 'item' && typeof e.req === 'number' && p.level >= e.req);
    if (!readyEvos.length) return;
    showEvolutionChoicePopup(p, readyEvos, targetEN => {
      evolvePokemon(p, targetEN);
      _pcLastRenderKey = ''; renderPCTab();
    });
  });
  // Single item evo
  panel.querySelectorAll('.btn-evolve-item').forEach(btn => {
    btn.addEventListener('click', () => {
      if ((state.inventory.evostone || 0) <= 0) return;
      state.inventory.evostone--;
      evolvePokemon(p, btn.dataset.evoTarget);
      _pcLastRenderKey = ''; renderPCTab();
    });
  });
  // Multi item evo → card popup
  panel.querySelector('.btn-evolve-item-multi')?.addEventListener('click', () => {
    if ((state.inventory.evostone || 0) <= 0) return;
    const itemEvos = (EVO_BY_SPECIES[p.species_en] || []).filter(e => e.req === 'item');
    if (!itemEvos.length) return;
    showEvolutionChoicePopup(p, itemEvos, targetEN => {
      state.inventory.evostone--;
      evolvePokemon(p, targetEN);
      _pcLastRenderKey = ''; renderPCTab();
    });
  });
}

// ── Multi-evolution choice popup (face-down cards, random order) ──
// evos: array of { to, req } — the valid evolutions to choose from
// onChoose(targetEN): called after card flip animation with the chosen species_en
function showEvolutionChoicePopup(pokemon, evos, onChoose) {
  // Auto mode: skip popup, pick randomly
  if (state.settings?.autoEvoChoice) {
    onChoose(evos[Math.floor(Math.random() * evos.length)].to);
    return;
  }

  const shuffled = [...evos].sort(() => Math.random() - 0.5);
  const pkName = speciesName(pokemon.species_en);

  const overlay = document.createElement('div');
  overlay.className = 'evo-choice-overlay';
  overlay.innerHTML = `
    <div class="evo-choice-box">
      <div class="evo-choice-title">${_t('pc_evolution').toUpperCase()} — ${pkName.toUpperCase()}</div>
      <div class="evo-choice-sub">${_t('pc_evolution_choices', { n: shuffled.length })}</div>
      <div class="evo-choice-cards">
        ${shuffled.map((evo, i) => `
          <div class="evo-card-wrap" data-evo-idx="${i}">
            <div class="evo-card-inner">
              <div class="evo-card-face evo-card-back-face">🎴</div>
              <div class="evo-card-face evo-card-front-face">
                <img src="${pokeSprite(evo.to)}">
                <span>${speciesName(evo.to)}</span>
              </div>
            </div>
          </div>`).join('')}
      </div>
      <div class="evo-choice-hint">${_t('pc_evolution_choice_hint')}</div>
    </div>`;
  document.body.appendChild(overlay);

  let chosen = false;
  overlay.querySelectorAll('.evo-card-wrap').forEach((card, i) => {
    card.addEventListener('click', () => {
      if (chosen) return;
      chosen = true;
      overlay.querySelectorAll('.evo-card-wrap').forEach(c => c.classList.add('selected'));
      card.classList.add('flipped');
      setTimeout(() => { overlay.remove(); onChoose(shuffled[i].to); }, 650);
    });
  });
  overlay.addEventListener('click', e => { if (e.target === overlay && !chosen) overlay.remove(); });
  const escFn = e => { if (e.key === 'Escape' && !chosen) { overlay.remove(); document.removeEventListener('keydown', escFn); } };
  document.addEventListener('keydown', escFn);
}

function openRenameModal(pokemonId) {
  const p = state.pokemons.find(pk => pk.id === pokemonId);
  if (!p) return;
  const modal = document.createElement('div');
  modal.style.cssText = 'position:fixed;inset:0;z-index:9100;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center';
  modal.innerHTML = `
    <div style="background:var(--bg-panel);border:2px solid var(--gold-dim);border-radius:var(--radius);padding:20px;max-width:320px;width:90%;display:flex;flex-direction:column;gap:12px">
        <div style="font-family:var(--font-pixel);font-size:9px;color:var(--gold)">${_t('pc_rename').toUpperCase()}</div>
      <div style="display:flex;align-items:center;gap:10px">
        <img src="${pokeSprite(p.species_en, p.shiny)}" style="width:48px;height:48px;image-rendering:pixelated">
        <div>
          <div style="font-size:11px">${speciesName(p.species_en)}</div>
        <div style="font-size:9px;color:var(--text-dim)">${_t('pc_current_name', { name: p.nick || speciesName(p.species_en) })}</div>
        </div>
      </div>
      <input id="renameInput" type="text" maxlength="16" placeholder="${p.nick || speciesName(p.species_en)}" value="${p.nick || ''}"
        style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text);padding:8px 10px;font-size:12px;outline:none;width:100%;box-sizing:border-box">
      <div style="display:flex;gap:8px">
        <button id="renameClear" style="flex:1;font-family:var(--font-pixel);font-size:8px;padding:8px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">${_t('pc_clear_nickname')}</button>
        <button id="renameConfirm" style="flex:1;font-family:var(--font-pixel);font-size:8px;padding:8px;background:var(--bg);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer">${_t('pc_confirm')}</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.querySelector('#renameInput').focus();
  modal.querySelector('#renameConfirm').addEventListener('click', () => {
    const val = modal.querySelector('#renameInput').value.trim();
    p.nick = val || null;
    saveState();
    notify(val ? _t('pc_renamed_notice', { pokemon: speciesName(p.species_en), name: val }) : _t('pc_nickname_cleared'), 'success');
    modal.remove();
    _pcLastRenderKey = '';
    renderPokemonGrid(true);
  });
  modal.querySelector('#renameClear').addEventListener('click', () => {
    p.nick = null;
    saveState();
    notify(_t('pc_nickname_cleared'), 'success');
    modal.remove();
    _pcLastRenderKey = '';
    renderPokemonGrid(true);
  });
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  modal.querySelector('#renameInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') modal.querySelector('#renameConfirm').click();
    if (e.key === 'Escape') modal.remove();
  });
}

// ── Vue détail en mode "Grouper" ─────────────────────────────
let _grpPotFilter    = 0;     // 0 = tous, 1-5 = filtre par potentiel
let _grpIncludeShiny = false; // inclure chromas dans la vente groupée

function renderPokemonDetailGroup(species) {
  const panel = document.getElementById('pokemonDetail');
  if (!panel) return;
  const allPks = filteredPcList().list.filter(p => p.species_en === species);
  if (!allPks.length) { resetPcSelection(); panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  const sp = SPECIES_BY_EN[species];
  const tIds = new Set([...state.gang.bossTeam]);
  for (const a of state.agents) a.team.forEach(id => tIds.add(id));

  // A sale or evolution can remove the last member of the chosen tier.
  if (_grpPotFilter && !allPks.some(p => p.potential === _grpPotFilter)) {
    _grpPotFilter = 0;
    _grpIncludeShiny = false;
  }
  const pks = _grpPotFilter ? allPks.filter(p => p.potential === _grpPotFilter) : allPks;
  // Shinies exclus par défaut — toggle _grpIncludeShiny pour les inclure
  const sellable = selectionForSale(pks, tIds, _grpIncludeShiny);
  const totalValue = sellable.reduce((s, p) => s + calculatePrice(p), 0);
  const shinyCount = pks.filter(p => p.shiny).length;
  const maxPot = Math.max(...allPks.map(p => p.potential));
  const maxLvl = Math.max(...allPks.map(p => p.level));
  const allFav  = pks.length > 0 && pks.every(p => p.favorite);
  const potsPresent = [...new Set(allPks.map(p => p.potential))].sort();
  const { xpEvolvable: gdXpEvo, stoneEvolvable: gdStoneEvo } = _getEvoInfo(pks);
  const gdStoneHave = state.inventory.evostone || 0;

  panel.innerHTML = `
    <div style="text-align:center;margin-bottom:8px">
      <img src="${pokeSprite(species)}" style="width:64px;height:64px">
      <div style="font-family:var(--font-pixel);font-size:11px;margin-top:4px">${speciesName(species)}</div>
      <div style="font-size:9px;color:var(--text-dim)">#${String(sp?.dex||0).padStart(3,'0')} — ${(sp?.types||[]).join('/')}</div>
      <div style="font-size:9px;margin-top:2px">${_t('pc_group_max_level_summary', { count: allPks.length, level: maxLvl, stars: '★'.repeat(maxPot) })}</div>
    </div>

    <!-- Filtre potentiel -->
    ${potsPresent.length > 1 ? `
    <div style="display:flex;gap:3px;justify-content:center;margin-bottom:8px">
      <button class="grp-pot-btn${_grpPotFilter === 0 ? ' grp-pot-active' : ''}" data-pot="0"
        style="font-size:8px;padding:2px 6px;background:var(--bg);border:1px solid ${_grpPotFilter===0?'var(--gold)':'var(--border)'};border-radius:2px;color:${_grpPotFilter===0?'var(--gold)':'var(--text-dim)'};cursor:pointer">${_t('static_filter_all_pc')}</button>
      ${potsPresent.map(pot => `
        <button class="grp-pot-btn${_grpPotFilter === pot ? ' grp-pot-active' : ''}" data-pot="${pot}"
          style="font-size:8px;padding:2px 6px;background:var(--bg);border:1px solid ${_grpPotFilter===pot?'var(--gold)':'var(--border)'};border-radius:2px;color:${_grpPotFilter===pot?'var(--gold)':'var(--text-dim)'};cursor:pointer">
          ${'★'.repeat(pot)}</button>`).join('')}
    </div>` : ''}

    <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px">
      <!-- Favoris groupés -->
      <button id="btnGroupFav" style="width:100%;font-family:var(--font-pixel);font-size:8px;padding:5px;background:var(--bg);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer">
        ${allFav ? _t('pc_remove_favorite_count', { n: pks.length }) : _t('pc_mark_favorite_simple_count', { n: pks.length - pks.filter(p=>p.favorite).length })}
      </button>

      <!-- Évoluer XP -->
      ${gdXpEvo.length > 0 ? `
      <button id="btnGroupEvoXP" style="width:100%;font-family:var(--font-pixel);font-size:8px;padding:5px;background:var(--bg);border:1px solid var(--green,#4caf50);border-radius:var(--radius-sm);color:var(--green,#4caf50);cursor:pointer">
        ⬆ ${_t('pc_evolve_xp_count', { n: gdXpEvo.length })}
      </button>` : ''}

      <!-- Évoluer Pierre -->
      ${gdStoneEvo.length > 0 ? `
      <button id="btnGroupEvoStone" style="width:100%;font-family:var(--font-pixel);font-size:8px;padding:5px;background:var(--bg);border:1px solid ${gdStoneHave > 0 ? 'var(--gold)' : 'var(--border)'};border-radius:var(--radius-sm);color:${gdStoneHave > 0 ? 'var(--gold)' : 'var(--text-dim)'};cursor:pointer">
        💎 ${_t('pc_evolve_stone_count', { n: gdStoneEvo.length, available: gdStoneHave })}
      </button>` : ''}

      <!-- Toggle chromatiques + vente groupée -->
      ${shinyCount > 0 ? `
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:8px;color:var(--gold);padding:3px 0">
        <input type="checkbox" id="grpIncludeShiny" ${_grpIncludeShiny ? 'checked' : ''} style="accent-color:var(--gold)">
        ✨ ${_t('pc_include_shinies_sale', { n: shinyCount })}
      </label>` : ''}
      ${state.purchases?.autoSellAgent && shinyCount > 0 ? `
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:8px;color:var(--text-dim);padding:2px 0">
        <input type="checkbox" id="grpShinyUnprotect" ${state.pokedex[species]?.shinyUnprotected ? 'checked' : ''} style="accent-color:var(--red)">
        ⚠ ${_t('pc_allow_auto_sell')}
      </label>` : ''}
      ${sellable.length > 0 ? `
      <div style="font-size:8px;color:var(--text-dim);text-align:center">${_t('pc_sellable_count', { n: sellable.length })} — <span style="color:var(--gold)">${totalValue.toLocaleString()}₽</span></div>
      <button id="btnGroupSellAll" style="width:100%;font-family:var(--font-pixel);font-size:8px;padding:5px;background:var(--red-dark);border:1px solid var(--red);border-radius:var(--radius-sm);color:var(--text);cursor:pointer">
        ${_t('pc_sell_count_value', { n: sellable.length, total: totalValue.toLocaleString() })}
      </button>` : (shinyCount > 0 && !_grpIncludeShiny ? `<div style="font-size:8px;color:var(--text-dim);text-align:center">${_t('pc_check_include_shinies')}</div>` : '')}
    </div>

    <div style="display:flex;flex-direction:column;gap:3px;max-height:280px;overflow-y:auto">
      ${pks.sort((a,b) => b.potential - a.potential || b.level - a.level).map(p => {
        const inTeam = tIds.has(p.id);
        return `<div style="display:flex;align-items:center;gap:6px;padding:4px 6px;border:1px solid ${p.shiny ? 'var(--gold-dim)' : inTeam ? 'rgba(76,175,80,.4)' : 'var(--border)'};border-radius:3px;background:var(--bg);font-size:9px">
          <img src="${pokeSprite(p.species_en, p.shiny)}" style="width:24px;height:24px">
          <span style="flex:1">${p.shiny ? '✨ ' : ''}Lv.${p.level} ${'★'.repeat(p.potential)}</span>
          <span style="color:var(--text-dim);font-size:8px">${inTeam ? '👥' : p.favorite ? '⭐' : ''}</span>
          <button class="grp-detail-btn" data-pk-id="${p.id}" style="font-size:7px;padding:1px 5px;background:var(--bg);border:1px solid var(--border);border-radius:2px;color:var(--text-dim);cursor:pointer">→</button>
        </div>`;
      }).join('')}
    </div>`;

  // Potential filter buttons
  panel.querySelectorAll('.grp-pot-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _grpIncludeShiny = false;
      _grpPotFilter = parseInt(btn.dataset.pot);
      renderPokemonDetailGroup(species);
    });
  });

  // Favourite group toggle
  document.getElementById('btnGroupFav')?.addEventListener('click', () => {
    const newFav = !allFav;
    pks.forEach(p => { p.favorite = newFav; });
    saveState(); _pcLastRenderKey = ''; renderPCTab();
  });

  // Group XP evo
  document.getElementById('btnGroupEvoXP')?.addEventListener('click', () => {
    _showEvoPreviewPopup(gdXpEvo, 'xp', evolvePks => _xpBulkEvolve(evolvePks));
  });

  // Group Stone evo
  document.getElementById('btnGroupEvoStone')?.addEventListener('click', () => {
    _showEvoPreviewPopup(gdStoneEvo, 'stone', evolvePks => _stoneBulkEvolve(evolvePks));
  });

  // Toggle : inclure chromatiques dans la vente
  document.getElementById('grpIncludeShiny')?.addEventListener('change', e => {
    _grpIncludeShiny = e.target.checked;
    renderPokemonDetailGroup(species);
  });

  // Toggle : autoriser vente auto (agents) pour les chromas de cette espèce
  document.getElementById('grpShinyUnprotect')?.addEventListener('change', e => {
    if (!state.pokedex[species]) state.pokedex[species] = {};
    state.pokedex[species].shinyUnprotected = e.target.checked;
    saveState();
    notify(e.target.checked
      ? _t('pc_shinies_unprotected', { pokemon: speciesName(species) })
      : _t('pc_shinies_reprotected', { pokemon: speciesName(species) }),
      e.target.checked ? '' : 'success');
  });

  document.getElementById('btnGroupSellAll')?.addEventListener('click', () => {
    const ids = sellable.map(p => p.id);
    const shinyInSell = sellable.filter(p => p.shiny).length;
    const label = shinyInSell > 0
      ? _t('pc_sell_group_with_shinies', { n: ids.length, pokemon: speciesName(species), shinies: shinyInSell, total: totalValue.toLocaleString() })
      : _t('pc_sell_group_confirm', { n: ids.length, pokemon: speciesName(species), total: totalValue.toLocaleString() });
    showConfirm(label, () => {
      sellPokemon(ids); pcGroupSpecies = null; _grpPotFilter = 0; _grpIncludeShiny = false;
      _pcLastRenderKey = ''; updateTopBar(); renderPCTab();
    }, null, { confirmLabel: _t('pc_sell'), cancelLabel: _t('pc_cancel'), danger: true });
  });

  panel.querySelectorAll('.grp-detail-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      pcGroupMode = false; pcGroupSpecies = null; _grpPotFilter = 0; _grpIncludeShiny = false;
      const chk = document.getElementById('pcGroupChk');
      if (chk) chk.checked = false;
      pcSelectedId = btn.dataset.pkId;
      _pcLastRenderKey = ''; renderPCTab();
    });
  });
}

// ── Pokemon History ──────────────────────────────────────────
function renderPokemonHistory(pokemon) {
  if (!pokemon.history || pokemon.history.length === 0) return '';
  const entries = pokemon.history.slice(-10).reverse().map(h => {
    const date = new Date(h.ts);
    const timeStr = date.toLocaleTimeString(state.lang === 'fr' ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' });
    switch (h.type) {
      case 'captured': {
        const zDef = ZONE_BY_ID[h.zone];
        const zName = zDef ? (state.lang === 'fr' ? zDef.fr : zDef.en) : h.zone;
        const ballName = BALLS[h.ball] ? (state.lang === 'fr' ? BALLS[h.ball].fr : BALLS[h.ball].en) : h.ball;
        return `<div class="history-entry">${timeStr} — ${_t('pc_history_captured', { ball: ballName, zone: zName })}</div>`;
      }
      case 'combat':
        return `<div class="history-entry">${timeStr} — ${h.won ? _t('pc_history_battle_won') : _t('pc_history_battle_lost')}</div>`;
      case 'levelup':
        return `<div class="history-entry">${timeStr} — ${_t('pc_history_level', { level: h.level })}</div>`;
      case 'evolved':
        return `<div class="history-entry" style="color:var(--gold)">${timeStr} — ${h.from} → ${h.to} ✨</div>`;
      default:
        return `<div class="history-entry">${timeStr} — ${h.type}</div>`;
    }
  }).join('');
  return `<div class="pokemon-history">
    <div class="history-title">${_t('pc_history_title')}</div>
    ${entries}
  </div>`;
}

// ════════════════════════════════════════════════════════════════
// 18.  UI — POKEDEX TAB
// ════════════════════════════════════════════════════════════════

let dexSelectedEn  = null;
let dexViewFilter  = 'kanto'; // 'kanto' | 'johto' | 'hoenn' | 'sinnoh' | 'national' | 'shiny' | 'missing' | 'trainers'
let dexDetailTab   = 'info'; // 'info' | 'stats' — onglet actif dans le panneau fiche (#dexDetail)

// Taille des tuiles du Pokédex, réglable par le joueur (persistée dans
// state.settings.pokedexTileSize). 60 = taille historique, avant que la
// grille ne devienne redimensionnable.
const DEX_TILE_MIN     = 40;
const DEX_TILE_MAX     = 104;
const DEX_TILE_STEP    = 8;
const DEX_TILE_DEFAULT = 60;
const DEX_TILE_BTN_CSS = 'font-family:var(--font-pixel);font-size:9px;line-height:1;width:18px;height:16px;padding:0;'
  + 'background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text);cursor:pointer';

// Cascade de révélation : `dex-revealing` masque les surlignages pendant que
// les tuiles capturées se posent une à une ; on la retire quand la dernière a
// fini, pour que le doré balaie la grille en seconde vague.
const DEX_POP_STEP_MS      = 16;   // doit rester aligné sur l'animation-delay CSS
const DEX_POP_MAX_DELAY_MS = 3000; // idem : plafond du min() CSS
const DEX_POP_DURATION_MS  = 400;  // durée de dexEntryPopIn
let _dexRevealTimer = 0;

function getSpawnZones(species_en) {
  return ZONES
    .filter(z => z.pool && z.pool.includes(species_en))
    .map(z => ({ name: state.lang === 'fr' ? z.fr : z.en, rate: z.spawnRate, id: z.id }));
}

// ── Pokédex Assistant (Professeur Oak) ───────────────────────────────────────

const DEX_ASSISTANT_PRICES = {
  common:    100,
  uncommon:  300,
  rare:     1000,
  very_rare: 3000,
  legendary: 8000,
};

const DEX_ASSISTANT_TIPS = {
  legendary: [
    'pc_tip_legendary_agents',
    'pc_tip_legendary_raid',
    'pc_tip_legendary_scope',
  ],
  very_rare: [
    'pc_tip_very_rare_scope',
    'pc_tip_very_rare_agents',
    'pc_tip_very_rare_mastery',
  ],
  rare: [
    'pc_tip_rare_farm',
    'pc_tip_rare_scope',
    'pc_tip_rare_agent',
  ],
  uncommon: [
    'pc_tip_uncommon_farm',
    'pc_tip_uncommon_zone',
    'pc_tip_uncommon_chests',
  ],
  common: [
    'pc_tip_common_fast',
    'pc_tip_common_capture',
    'pc_tip_common_shiny',
  ],
};

function _getDexAssistantCostHtml(sp) {
  const price = DEX_ASSISTANT_PRICES[sp.rarity] ?? 500;
  const canAfford = state.gang.money >= price;
  return `<button id="dexAssistantBtn" style="
    width:100%;font-family:var(--font-pixel);font-size:8px;padding:7px 10px;
    background:rgba(255,204,90,.06);border:1px solid ${canAfford ? 'rgba(255,204,90,.4)' : 'var(--border)'};
    border-radius:var(--radius-sm);color:${canAfford ? 'var(--gold)' : 'var(--text-dim)'};
    cursor:${canAfford ? 'pointer' : 'default'};text-align:left;
    display:flex;align-items:center;justify-content:space-between;gap:6px
  ">
      <span>🎓 ${_t('pc_professor_advice')}</span>
    <span style="font-family:sans-serif;font-size:9px;color:${canAfford ? 'var(--gold-dim)' : '#444'}">${price.toLocaleString()}₽</span>
  </button>`;
}

function openDexAssistant(species_en) {
  const sp = SPECIES_BY_EN[species_en];
  if (!sp) return;

  const price = DEX_ASSISTANT_PRICES[sp.rarity] ?? 500;
  if (state.gang.money < price) {
    notify(_t('pc_funds_required', { price: price.toLocaleString() }), 'error');
    return;
  }

  const spawnZones = getSpawnZones(sp.en);
  const rarity     = sp.rarity ?? 'common';
  const rarityCol  = { common:'#aaa', uncommon:'#5be06c', rare:'#5b9be0', very_rare:'#c05be0', legendary:'#ffcc5a' };

  // Pick 2 random tips for this rarity
  const pool = DEX_ASSISTANT_TIPS[rarity] ?? DEX_ASSISTANT_TIPS.common;
  const tips = pool.length <= 2 ? pool : [pool[Math.floor(Math.random() * pool.length)]];

  // Best zone by spawnRate
  const bestZone = spawnZones.sort((a, b) => b.rate - a.rate)[0];

  const zonesHtml = spawnZones.length
    ? spawnZones.map(z => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid var(--border)">
          <span style="font-size:9px">${z.name}</span>
          <span style="font-size:8px;color:var(--text-dim)">${(z.rate * 100).toFixed(1)}% / tick</span>
        </div>`).join('')
      : `<div style="font-size:9px;color:var(--text-dim)">${_t('pc_no_known_zone_species')}</div>`;

  const tipsHtml = tips.map(tip =>
    `<div style="display:flex;gap:8px;align-items:flex-start;padding:6px 0;border-bottom:1px solid var(--border)">
      <span style="color:var(--gold);font-size:12px;flex-shrink:0">💡</span>
      <span style="font-size:9px;color:var(--text);line-height:1.5">${_t(tip)}</span>
    </div>`
  ).join('');

  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px';
  overlay.innerHTML = `
    <div style="background:var(--bg-panel);border:2px solid var(--gold-dim);border-radius:var(--radius);padding:22px;max-width:440px;width:100%;max-height:88vh;overflow-y:auto;display:flex;flex-direction:column;gap:14px">

      <div style="display:flex;justify-content:space-between;align-items:center">
      <div style="font-family:var(--font-pixel);font-size:10px;color:var(--gold)">🎓 ${_t('pc_professor_oak')}</div>
        <button id="btnDexAssistClose" style="background:none;border:none;color:var(--text-dim);font-size:18px;cursor:pointer">✕</button>
      </div>

      <!-- En-tête Pokémon -->
      <div style="display:flex;align-items:center;gap:12px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px">
        <img src="${pokeSprite(sp.en, false)}" style="width:52px;height:52px;image-rendering:pixelated">
        <div>
          <div style="font-family:var(--font-pixel);font-size:11px">${sp.fr}</div>
          <div style="font-size:8px;color:var(--text-dim)">#${String(sp.dex).padStart(3,'0')} — ${sp.types.map(typeFr).join('/')}</div>
          <div style="margin-top:4px">
            <span style="font-size:8px;padding:2px 8px;border-radius:8px;background:rgba(255,204,90,.12);border:1px solid ${rarityCol[rarity]};color:${rarityCol[rarity]}">${_t('rarity_' + rarity)}</span>
          </div>
        </div>
      </div>

      <!-- Zones de spawn -->
      <div>
        <div style="font-family:var(--font-pixel);font-size:8px;color:var(--text-dim);margin-bottom:6px">📍 ${_t('pc_spawn_zones').toUpperCase()}</div>
        ${zonesHtml}
        ${bestZone ? `<div style="font-size:8px;color:var(--green);margin-top:6px">${_t('pc_best_zone', { zone: bestZone.name, rate: (bestZone.rate * 100).toFixed(1) })}</div>` : ''}
      </div>

      <!-- Conseils -->
      <div>
        <div style="font-family:var(--font-pixel);font-size:8px;color:var(--text-dim);margin-bottom:4px">📋 ${_t('pc_tips').toUpperCase()}</div>
        ${tipsHtml}
      </div>

      <!-- Coût déduit -->
      <div style="font-size:8px;color:var(--text-dim);border-top:1px solid var(--border);padding-top:8px;text-align:right">
        ${_t('pc_advice_cost_balance', { price: price.toLocaleString(), balance: (state.gang.money - price).toLocaleString() })}
      </div>
    </div>`;

  // Déduire le prix
  state.gang.money -= price;
  EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -price, newTotal: state.gang.money });
  updateTopBar();
  saveState();

  document.body.appendChild(overlay);
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  overlay.querySelector('#btnDexAssistClose')?.addEventListener('click', () => overlay.remove());

  // Refresh le bouton dans le détail (plus assez d'argent peut-être)
  renderDexDetail(species_en);
}

function renderDexDetail(species_en) {
  const panel = document.getElementById('dexDetail');
  if (!panel) return;
  const sp = SPECIES_BY_EN[species_en];
  if (!sp) { panel.classList.add('hidden'); return; }

  const entry = state.pokedex[sp.en] || {};
  const caught = entry.caught || false;
  const ownedCount = state.pokemons.filter(p => p.species_en === sp.en).length;
  const spawnZones = getSpawnZones(sp.en);

  if (!caught) dexDetailTab = 'info'; // pas de stats pertinentes tant que l'espèce n'est pas capturée

  const infoTabHtml = `
    <div style="font-size:9px;color:var(--text);margin-bottom:10px;line-height:1.5;border-top:1px solid var(--border);padding-top:8px">
      ${getDexDesc(sp.en, SPECIES_BY_EN)}
    </div>

    <div style="font-size:9px;margin-bottom:10px">
      <div style="color:var(--text-dim);margin-bottom:4px;font-family:var(--font-pixel)">${_t('pc_captures').toUpperCase()}</div>
      <div>${_t('pc_total_caught', { n: entry.count || 0 })}</div>
      <div>${_t('pc_owned_in_pc', { n: ownedCount })}</div>
      ${entry.shiny ? `<div style="color:var(--gold)">${_t('pc_shiny_obtained')}</div>` : ''}
    </div>

    <div style="font-size:9px;margin-bottom:10px">
      <div style="color:var(--text-dim);margin-bottom:4px;font-family:var(--font-pixel)">${_t('pc_spawn_zones').toUpperCase()}</div>
      ${spawnZones.length ? spawnZones.map(z => {
        const interval = (1 / z.rate).toFixed(0);
        return `<div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--border)">
          <span>${z.name}</span>
          <span style="color:var(--text-dim)">1/${interval}s</span>
        </div>`;
      }).join('') : `<div style="color:var(--text-dim)">${_t('pc_no_known_zone')}</div>`}
    </div>

    <div style="font-size:9px">
      <div style="color:var(--text-dim);margin-bottom:4px;font-family:var(--font-pixel)">${_t('pc_base_stats').toUpperCase()}</div>
      <div style="display:flex;flex-direction:column;gap:3px">
        ${[['ATK', sp.baseAtk], ['DEF', sp.baseDef], ['SPD', sp.baseSpd]].map(([label, val]) => `
          <div style="display:flex;align-items:center;gap:6px">
            <span style="width:28px;color:var(--text-dim)">${label}</span>
            <div style="flex:1;background:var(--border);border-radius:2px;height:4px">
              <div style="background:var(--gold-dim);height:4px;border-radius:2px;width:${Math.round(val/150*100)}%"></div>
            </div>
            <span style="width:24px;text-align:right">${val}</span>
          </div>`).join('')}
      </div>
    </div>
    ${ownedCount > 0 ? `
    <div style="margin-top:10px">
      <button id="dexFilterPCBtn" style="width:100%;font-size:9px;padding:6px;background:var(--bg);border:1px solid var(--blue);border-radius:var(--radius-sm);color:var(--blue);cursor:pointer;font-family:var(--font-pixel)">
        🔍 ${_t('pc_view_in_pc', { n: ownedCount })}
      </button>
    </div>` : ''}
    ${state.purchases.autoSellAgent && entry.shiny ? `
    <div style="margin-top:6px;font-size:8px;color:var(--text-dim)">
      ⚠ ${_t('pc_shiny_auto_sell_hint')}
    </div>` : ''}
    <div style="margin-top:8px">
      ${_getDexAssistantCostHtml(sp)}
    </div>
  `;

  const statsTabHtml = _renderDexStatsTabHtml(entry, spawnZones);

  panel.classList.remove('hidden');
  panel.innerHTML = `
    <div style="text-align:center;margin-bottom:10px">
      <div style="display:inline-flex;gap:8px;align-items:flex-end;justify-content:center">
        <div style="position:relative;display:inline-block">
          <img src="${pokeSprite(sp.en, false)}" style="width:80px;height:80px;${!caught ? 'filter:grayscale(1) brightness(.5)' : ''}">
        </div>
        ${caught && entry.shiny ? `<div style="position:relative;display:inline-block">
          <img src="${pokeSprite(sp.en, true)}" style="width:64px;height:64px;filter:drop-shadow(0 0 6px gold)">
          <span style="position:absolute;top:-4px;right:-4px;font-size:11px">✨</span>
        </div>` : ''}
      </div>
      <div style="font-family:var(--font-pixel);font-size:11px;margin-top:4px">${caught ? (state.lang === 'fr' ? sp.fr : sp.en) : '???'}</div>
      <div style="font-size:9px;color:var(--text-dim)">#${String(sp.dex).padStart(3,'0')} — ${caught ? sp.types.map(typeFr).join('/') : '?'}</div>
    </div>

    ${caught ? `
    <div id="dexDetailTabBar" style="display:flex;gap:4px;margin-bottom:4px;border-top:1px solid var(--border);padding-top:8px">
      ${[['info', 'Info'], ['stats', '✨ Stats']].map(([id, label]) => `
        <button data-dex-detail-tab="${id}" style="
          flex:1;font-family:var(--font-pixel);font-size:7px;padding:5px 4px;border-radius:var(--radius-sm);cursor:pointer;
          background:${dexDetailTab === id ? 'var(--gold)' : 'var(--bg-card)'};
          color:${dexDetailTab === id ? '#000' : 'var(--text-dim)'};
          border:1px solid ${dexDetailTab === id ? 'var(--gold)' : 'var(--border)'};
          font-weight:${dexDetailTab === id ? 'bold' : 'normal'}">${label}</button>
      `).join('')}
    </div>
    ${dexDetailTab === 'stats' ? statsTabHtml : infoTabHtml}
    ` : `
    <div style="color:var(--text-dim);font-size:10px;padding:20px;text-align:center">${_t('pc_not_encountered')}</div>
    <div style="margin-top:4px">
      ${_getDexAssistantCostHtml(sp)}
    </div>`}
  `;

  document.getElementById('dexFilterPCBtn')?.addEventListener('click', () => filterPCBySpecies(sp.en));
  document.getElementById('dexAssistantBtn')?.addEventListener('click', () => openDexAssistant(species_en));
  document.querySelectorAll('[data-dex-detail-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      dexDetailTab = btn.dataset.dexDetailTab;
      renderDexDetail(species_en);
    });
  });
  // dexShinyUnprotect déplacé dans renderPokemonDetailGroup (PC — mode Grouper)
}

// ── Onglet Statistiques de la fiche Pokédex ───────────────────────────────
// Taux de chroma réel observé pour l'espèce, comparé à la moyenne du joueur.
// NB: contrairement à la capture (toujours garantie, cf. tryCapture), le shiny
// est un vrai tirage RNG — c'est le seul "taux" pertinent à afficher ici.
function _renderDexStatsTabHtml(entry, spawnZones = []) {
  const captureCount = entry.captureCount || 0;
  const shinyCount    = entry.shinyCount   || 0;
  const speciesRate   = captureCount > 0 ? (shinyCount / captureCount) * 100 : null;

  const globalCaught = state.stats?.totalCaught || 0;
  const globalShiny  = state.stats?.shinyCaught  || 0;
  const globalRate   = globalCaught > 0 ? (globalShiny / globalCaught) * 100 : null;

  const fmtRate = (r) => r === null ? '—' : `${r.toFixed(r < 1 ? 2 : 1)}%`;

  // ── Probabilité théorique — reflète rollShiny() (modules/systems/pokemon.js) :
  // base/Charme/Aura (globaux, valables partout) + le meilleur bonus de zone
  // actuellement disponible pour cette espèce (shinyBonus par niveau de zone,
  // spécifique à l'endroit de capture — cf. spawnCtx dans spawnInZone/
  // tryCapture). Fixe : dépend uniquement d'un achat permanent (Charme
  // Chroma). Dynamique : boost temporaire (Aura) + bonus de zone, tous deux
  // variables dans le temps/l'espace.
  const hasCharm    = !!state.purchases?.chromaCharm;
  const auraActive  = !!globalThis.isBoostActive?.('aura');
  const charmMult   = hasCharm ? CHROMA_CHARM_MULT : 1;
  const fixedRate   = BASE_SHINY_RATE * charmMult * 100;

  let bestZoneBonus = 0;
  let bestZoneName  = null;
  let bestZoneLevel = 0;
  for (const z of spawnZones) {
    const level = globalThis.getZoneLevel?.(z.id) || 0;
    const bonus = globalThis.getZoneLevelBonuses?.(z.id)?.shinyBonus || 0;
    if (bonus > bestZoneBonus) { bestZoneBonus = bonus; bestZoneName = z.name; bestZoneLevel = level; }
  }

  const currentRate = (auraActive ? AURA_SHINY_RATE : BASE_SHINY_RATE) * charmMult * 100 + bestZoneBonus * 100;
  const auraLeftMin = auraActive ? Math.ceil((globalThis.boostRemaining?.('aura') || 0) / 60) : 0;

  return `
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <div style="flex:1;background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px;text-align:center">
        <div style="font-size:8px;color:var(--text-dim);font-family:var(--font-pixel);margin-bottom:4px">${_t('pc_captures').toUpperCase()}</div>
        <div style="font-size:16px;font-weight:700;color:var(--text)">${captureCount.toLocaleString()}</div>
      </div>
      <div style="flex:1;background:var(--bg-card);border:1px solid var(--gold-dim,#665522);border-radius:var(--radius-sm);padding:8px;text-align:center">
        <div style="font-size:8px;color:var(--gold);font-family:var(--font-pixel);margin-bottom:4px">✨ ${_t('pc_chroma').toUpperCase()}</div>
        <div style="font-size:16px;font-weight:700;color:var(--gold)">${shinyCount.toLocaleString()}</div>
      </div>
    </div>

    <div style="font-size:9px;margin-bottom:10px">
      <div style="color:var(--text-dim);margin-bottom:6px;font-family:var(--font-pixel)">${_t('pc_theoretical_probability').toUpperCase()}</div>
      <div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border)">
        <span>${_t('pc_initial_rate')}${hasCharm ? ` · ${_t('pc_chroma_charm_multiplier')}` : ''}</span>
        <span style="color:var(--text)">${fmtRate(fixedRate)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:4px 0">
        <span>${_t('pc_current_player_rate')}</span>
        <span style="color:${auraActive ? 'var(--gold)' : 'var(--text)'};font-weight:bold">${fmtRate(currentRate)}</span>
      </div>
      ${auraActive ? `<div style="margin-top:4px;font-size:8px;color:var(--gold)">${_t('pc_shiny_aura_active', { minutes: auraLeftMin })}</div>` : ''}
      ${bestZoneBonus > 0
        ? `<div style="margin-top:4px;font-size:8px;color:var(--gold)">${_t('pc_zone_shiny_bonus', { bonus: (bestZoneBonus * 100).toFixed(1), zone: _esc(bestZoneName), level: bestZoneLevel })}</div>`
        : ''}
      ${!auraActive && bestZoneBonus === 0
        ? `<div style="margin-top:4px;font-size:8px;color:var(--text-dim)">${_t('pc_no_active_boost')}</div>`
        : ''}
    </div>

    <div style="font-size:9px;margin-bottom:10px">
      <div style="color:var(--text-dim);margin-bottom:6px;font-family:var(--font-pixel)">${_t('pc_observed_rate').toUpperCase()}</div>
      <div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border)">
        <span>${_t('pc_species_capture_count', { n: captureCount })}</span>
        <span style="color:var(--gold);font-weight:bold">${fmtRate(speciesRate)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:4px 0">
        <span>${_t('pc_player_average_all_species')}</span>
        <span style="color:var(--text-dim)">${fmtRate(globalRate)}</span>
      </div>
      ${captureCount < 20 ? `
      <div style="margin-top:6px;font-size:8px;color:var(--text-dim);font-style:italic">
        ${_t('pc_small_sample_warning')}
      </div>` : ''}
    </div>
  `;
}

// ── Pokédex integrity check ───────────────────────────────────────
// Rebuilds state.pokedex caught/shiny/count from the actual pokemon list.
// "seen" flags are preserved (they can't be reconstructed from ownership).
function rebuildPokedex() {
  // Step 1 — preserve existing seen AND shiny flags (both are historical — never reset)
  // "shiny" = has ever obtained a chroma of this species (includes sold ones)
  const next = {};
  // seen / caught / shiny = historical flags → only ever go UP, never down
  // count = rebuilt from current ownership (can go down if sold)
  for (const [en, entry] of Object.entries(state.pokedex)) {
    next[en] = {
      seen:   !!entry.seen,
      caught: !!entry.caught, // preserved — may have been sold but was once caught
      shiny:  !!entry.shiny,  // preserved — may have been sold but was once obtained
      count:  0,              // rebuilt from current ownership below
      captureCount: entry.captureCount || 0, // lifetime — never reconstructible from ownership, always preserved
      shinyCount:   entry.shinyCount   || 0, // lifetime — idem
    };
  }

  // Step 2 — add missing entries + rebuild count from owned pokemons
  for (const pk of state.pokemons) {
    const en = pk.species_en;
    if (!next[en]) next[en] = { seen: true, caught: false, shiny: false, count: 0, captureCount: 0, shinyCount: 0 };
    next[en].caught = true;   // add only
    next[en].seen   = true;   // add only
    next[en].count  = (next[en].count || 0) + 1;
    if (pk.shiny) next[en].shiny = true; // add only
  }

  // Step 3 — eggs: mark species as seen
  for (const egg of state.eggs || []) {
    if (!egg.species_en) continue;
    if (!next[egg.species_en]) next[egg.species_en] = { seen: false, caught: false, shiny: false, count: 0, captureCount: 0, shinyCount: 0 };
    next[egg.species_en].seen = true;
  }

  // Step 4 — detect discrepancies before committing
  let fixedCaught = 0, fixedShiny = 0, fixedCount = 0;
  for (const en of Object.keys(next)) {
    const old = state.pokedex[en] || {};
    if (!!old.caught !== next[en].caught) fixedCaught++;
    if (!!old.shiny  !== next[en].shiny)  fixedShiny++;
    if ((old.count || 0) !== next[en].count) fixedCount++;
  }

  // Step 5 — commit
  state.pokedex = next;

  // Step 6 — rebuild derived stats
  state.stats.dexCaught = POKEMON_GEN1.filter(s => !s.hidden && next[s.en]?.caught).length;
  // shinyCaught = cumulative total captures ever (includes sold).
  // Only correct upward: if currently owned shinies exceed the stored counter
  // (e.g. counter was never saved), bring it up — but never reduce it.
  const ownedShinyNow = state.pokemons.filter(p => p.shiny).length;
  if ((state.stats.shinyCaught || 0) < ownedShinyNow) {
    state.stats.shinyCaught = ownedShinyNow;
  }
  // shinySpeciesCount is derived on-the-fly from pokedex[en].shiny (getShinySpeciesCount())
  // — no separate stat to store; the dex flags are the source of truth.

  saveState();

  const kanto    = getDexKantoCaught();
  const shinyEsp = getShinySpeciesCount();
  const parts = [];
  if (fixedCaught) parts.push(_t('pc_rebuild_caught_fixed', { n: fixedCaught }));
  if (fixedShiny)  parts.push(_t('pc_rebuild_shiny_fixed', { n: fixedShiny }));
  if (fixedCount)  parts.push(_t('pc_rebuild_counts_fixed', { n: fixedCount }));
  const detail = parts.length ? ` (${parts.join(', ')})` : _t('pc_rebuild_already_consistent');
  notify(_t('pc_rebuild_complete', { detail, kanto, total: getKantoDexSize(), shinies: shinyEsp }), 'success');

  renderPokedexTab();
  renderGangTab();
}

// ── Trainer encounters view ────────────────────────────────────
function _renderTrainerEncountersView(grid) {
  const state = globalThis.state;
  const byTrainer = state.encounterStats?.byTrainer || {};
  const bySpecies = state.encounterStats?.bySpecies || {};

  // Trier les dresseurs par nb de rencontres décroissant
  const trainerEntries = Object.entries(byTrainer)
    .sort((a, b) => b[1] - a[1]);

  // Top 10 espèces les plus rencontrées
  const speciesEntries = Object.entries(bySpecies)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  const totalTrainer = trainerEntries.reduce((s, [, n]) => s + n, 0);
  const totalPokemon = Object.values(bySpecies).reduce((s, n) => s + n, 0);
  const rocketTotal  = (state.stats?.rocketDefeated || 0);
  const rocketJohto  = (state.stats?.rocketDefeatedJohto || 0);

  // Noms bilingues corrects tirés de TRAINER_TYPES (source d'autorité) — l'ancienne
  // map locale dupliquait des noms FR obsolètes/désynchronisés (ex: pryce→'Norman',
  // clair→'Sandra' — des noms d'AUTRES dresseurs) et n'avait aucune variante EN.
  const isEnLang = state.lang === 'en';

  const maxCount = trainerEntries[0]?.[1] || 1;

  grid.innerHTML = `
    <div style="grid-column:1/-1;padding:4px 0 12px">
      <!-- Stats summary -->
      <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px">
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius);padding:10px 16px;min-width:120px">
        <div style="font-size:9px;color:var(--text-dim);font-family:var(--font-pixel);margin-bottom:4px">${_t('pc_battles').toUpperCase()}</div>
          <div style="font-size:20px;font-weight:700;color:var(--text)">${totalTrainer.toLocaleString()}</div>
        </div>
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius);padding:10px 16px;min-width:120px">
        <div style="font-size:9px;color:var(--text-dim);font-family:var(--font-pixel);margin-bottom:4px">${_t('pc_pokemon_encounters').toUpperCase()}</div>
          <div style="font-size:20px;font-weight:700;color:var(--text)">${totalPokemon.toLocaleString()}</div>
        </div>
        <div style="background:var(--bg-card);border:1px solid var(--red-dim,#661111);border-radius:var(--radius);padding:10px 16px;min-width:120px">
        <div style="font-size:9px;color:var(--red);font-family:var(--font-pixel);margin-bottom:4px">🚀 ${_t('pc_rockets').toUpperCase()}</div>
          <div style="font-size:20px;font-weight:700;color:var(--red)">${rocketTotal.toLocaleString()}</div>
        <div style="font-size:9px;color:var(--text-dim);margin-top:2px">${_t('pc_including_johto', { n: rocketJohto })}</div>
        </div>
      </div>

      <!-- Dresseurs rencontrés -->
      <div style="font-size:9px;font-family:var(--font-pixel);color:var(--text-dim);margin-bottom:8px;letter-spacing:.05em">
        ${_t('pc_encountered_trainers').toUpperCase()} ${trainerEntries.length > 0 ? `(${_t('pc_type_count', { n: trainerEntries.length })})` : ''}
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:20px">
        ${trainerEntries.length === 0
      ? `<div style="color:var(--text-dim);font-size:10px;padding:8px">${_t('pc_no_recorded_battle')}</div>`
          : trainerEntries.map(([key, count]) => {
              const tType = TRAINER_TYPES[key];
              const label = tType ? (isEnLang ? tType.en : tType.fr) : key;
              const pct = Math.round(count / maxCount * 100);
              return `<div style="display:flex;align-items:center;gap:8px">
                <div style="font-size:10px;color:var(--text);width:130px;flex-shrink:0">${label}</div>
                <div style="flex:1;height:8px;background:var(--border);border-radius:4px;overflow:hidden">
                  <div style="width:${pct}%;height:100%;background:var(--accent,#cc1111);border-radius:4px;transition:width .3s"></div>
                </div>
                <div style="font-size:9px;color:var(--text-dim);width:36px;text-align:right">${count.toLocaleString()}</div>
              </div>`;
            }).join('')
        }
      </div>

      <!-- Top pokémon rencontrés -->
      <div style="font-size:9px;font-family:var(--font-pixel);color:var(--text-dim);margin-bottom:8px;letter-spacing:.05em">${_t('pc_top_encountered').toUpperCase()}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${speciesEntries.length === 0
      ? `<div style="color:var(--text-dim);font-size:10px;padding:8px">${_t('pc_no_recorded_encounter')}</div>`
          : speciesEntries.map(([en, count]) => {
              const label = speciesName(en);
              return `<div style="background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px;text-align:center;min-width:64px">
                <img src="${pokeSprite(en, false)}" style="width:32px;height:32px;display:block;margin:0 auto 4px">
                <div style="font-size:9px;color:var(--text)">${label}</div>
                <div style="font-size:8px;color:var(--text-dim);font-family:var(--font-pixel)">${count}×</div>
              </div>`;
            }).join('')
        }
      </div>
    </div>
  `;
}

// ── Familles d'évolution (halo Pokédex) ─────────────────────────────────────
// La topologie ne change jamais à l'exécution : mémorisée une fois calculée.
const _familyMembersCache = new Map();
function _evolutionFamilyMembers(species_en) {
  if (_familyMembersCache.has(species_en)) return _familyMembersCache.get(species_en);
  const base = getBaseSpecies(species_en);
  const members = [base];
  const queue = [base];
  while (queue.length) {
    const cur = queue.shift();
    for (const evo of (EVO_BY_SPECIES[cur] || [])) {
      if (!members.includes(evo.to)) { members.push(evo.to); queue.push(evo.to); }
    }
  }
  for (const m of members) _familyMembersCache.set(m, members);
  return members;
}
// Jamais vrai pour une famille de 1 (rien à "compléter") — sinon chaque
// espèce sans évolution briillerait dès sa toute première capture.
function _isFamilyComplete(species_en) {
  const members = _evolutionFamilyMembers(species_en);
  if (members.length < 2) return false;
  return members.every(m => state.pokedex[m]?.caught);
}

// Rejoue la cascade de remplissage même si state.settings.pokedexAnimations
// est désactivé — geste manuel explicite (bouton), distinct du déclenchement
// automatique à l'unlock, que ce réglage gouverne. Non persisté : un simple
// aller-retour de tab n'a pas besoin de la rejouer.
let _dexForceReplay = false;

function renderPokedexTab() {
  const grid = document.getElementById('pokedexGrid');
  if (!grid) return;

  const animationsEnabled = state.settings?.pokedexAnimations !== false;
  const shouldReplay = _dexForceReplay || (animationsEnabled && !!state.discoveryProgress?.pokedexRevealPending);
  _dexForceReplay = false;

  if (!state.settings) state.settings = {};
  // Tant que le joueur n'a rien réglé, on laisse le CSS décider : il a un
  // défaut plus petit sur mobile, qu'un style inline écraserait. Dès qu'il
  // touche aux boutons, son choix devient explicite et prime partout.
  const _savedTile = Number(state.settings.pokedexTileSize);
  const hasCustomTile = Number.isFinite(_savedTile) && _savedTile > 0;
  if (hasCustomTile) {
    grid.style.setProperty('--dex-tile',
      Math.max(DEX_TILE_MIN, Math.min(DEX_TILE_MAX, _savedTile)) + 'px');
  } else {
    grid.style.removeProperty('--dex-tile');
  }
  // Le compteur doit afficher la taille RÉELLEMENT appliquée, pas le défaut
  // supposé : sans réglage du joueur, le CSS mobile descend à 50px et
  // annoncer 60 serait faux. Les boutons partent eux aussi de cette valeur.
  const tileSize = Math.round(
    parseFloat(getComputedStyle(grid).getPropertyValue('--dex-tile'))
  ) || DEX_TILE_DEFAULT;
  if (state.discoveryProgress?.pokedexRevealPending) {
    state.discoveryProgress.pokedexRevealPending = false;
    saveState();
  }

  // ── Unlock state ───────────────────────────────────────────────
  const _purchases     = getState()?.purchases ?? {};
  const johtoUnlocked  = !!_purchases.johtoUnlocked;
  const hoennUnlocked  = !!_purchases.hoennUnlocked;
  const sinnohUnlocked = !!_purchases.sinnohUnlocked;

  // Guard: if active filter belongs to a locked region, reset to kanto
  if (dexViewFilter === 'hoenn'  && !hoennUnlocked)  dexViewFilter = 'kanto';
  if (dexViewFilter === 'sinnoh' && !sinnohUnlocked) dexViewFilter = 'kanto';
  if (dexViewFilter === 'johto'  && !johtoUnlocked)  dexViewFilter = 'kanto';

  // ── Counter bar ────────────────────────────────────────────────
  const kantoCaught    = getDexKantoCaught();
  const johtoCaught    = getDexJohtoCaught();
  const nationalCaught = getDexNationalCaught();
  const shinySpecies   = getShinySpeciesCount();

  // Hoenn / Sinnoh counts computed inline (no new context dep needed)
  const _allSp = POKEMON_GEN1;
  const _hoennSp  = hoennUnlocked  ? _allSp.filter(sp => !sp.hidden && sp.dex >= 252 && sp.dex <= 386) : [];
  const _sinnohSp = sinnohUnlocked ? _allSp.filter(sp => !sp.hidden && sp.dex >= 387 && sp.dex <= 493) : [];
  const hoennTotal    = _hoennSp.length;
  const sinnohTotal   = _sinnohSp.length;
  const hoennCaught   = _hoennSp.filter(sp => state.pokedex[sp.en]?.caught).length;
  const sinnohCaught  = _sinnohSp.filter(sp => state.pokedex[sp.en]?.caught).length;

  let dexCounter = document.getElementById('dexCounter');
  if (!dexCounter) {
    dexCounter = document.createElement('div');
    dexCounter.id = 'dexCounter';
    dexCounter.style.cssText = 'font-family:var(--font-pixel);font-size:9px;color:var(--text-dim);margin-bottom:6px;display:flex;gap:12px;flex-wrap:wrap;align-items:center';
    grid.parentNode.insertBefore(dexCounter, grid);
  }
  dexCounter.innerHTML = `
      <span title="${_t('pc_dex_kanto_title')}">📖 Kanto&nbsp;<b style="color:var(--text)">${kantoCaught}/${getKantoDexSize()}</b></span>
      ${johtoUnlocked  ? `<span title="${_t('pc_dex_johto_title')}" style="opacity:.85">🗾 Johto&nbsp;<b style="color:var(--text)">${johtoCaught}/${getJohtoDexSize()}</b></span>` : ''}
      ${hoennUnlocked  ? `<span title="${_t('pc_dex_hoenn_title')}" style="opacity:.85">🌊 Hoenn&nbsp;<b style="color:var(--text)">${hoennCaught}/${hoennTotal}</b></span>` : ''}
      ${sinnohUnlocked ? `<span title="${_t('pc_dex_sinnoh_title')}" style="opacity:.85">❄️ Sinnoh&nbsp;<b style="color:var(--text)">${sinnohCaught}/${sinnohTotal}</b></span>` : ''}
      <span title="${_t('pc_dex_national_title')}" style="opacity:.7">🌐 National&nbsp;<b style="color:var(--text)">${nationalCaught}/${getNationalDexSize()}</b></span>
      <span title="${_t('pc_dex_shiny_species_title')}">✨&nbsp;<b style="color:var(--gold)">${shinySpecies}</b></span>
      <label style="margin-left:auto;display:flex;align-items:center;gap:4px;cursor:pointer;user-select:none;opacity:.85" title="${_t('pc_dex_anim_toggle_title')}">
        <input type="checkbox" id="dexAnimToggle" ${animationsEnabled ? 'checked' : ''} style="accent-color:var(--gold)">
        ${_t('pc_dex_anim_toggle_label')}
      </label>
      <button id="dexReplayBtn" title="${_t('pc_dex_reload_title')}" style="font-family:var(--font-pixel);font-size:7px;padding:3px 7px;background:rgba(255,204,90,.08);border:1px solid rgba(255,204,90,.35);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer;white-space:nowrap">🔄 ${_t('pc_dex_reload_btn')}</button>
      <button id="dexRebuildBtn" title="${_t('pc_dex_rebuild_title')}" style="font-family:var(--font-pixel);font-size:7px;padding:3px 7px;background:rgba(255,204,90,.08);border:1px solid rgba(255,204,90,.35);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer;white-space:nowrap">🔄 ${_t('pc_recalibrate')}</button>
      <span style="display:flex;align-items:center;gap:3px" title="${_t('pc_dex_tile_size_title')}">
        <button id="dexTileMinus" aria-label="${_t('pc_dex_tile_smaller')}" title="${_t('pc_dex_tile_smaller')}" style="${DEX_TILE_BTN_CSS}">−</button>
        <span id="dexTileVal" style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim);min-width:26px;text-align:center">${tileSize}</span>
        <button id="dexTilePlus" aria-label="${_t('pc_dex_tile_bigger')}" title="${_t('pc_dex_tile_bigger')}" style="${DEX_TILE_BTN_CSS}">+</button>
      </span>
  `;
  document.getElementById('dexRebuildBtn')?.addEventListener('click', rebuildPokedex);
  // Taille de tuile : on applique la variable CSS et on met le libellé à jour
  // sur place, sans re-rendre la grille — 500 tuiles n'ont aucune raison
  // d'être reconstruites pour un changement purement visuel.
  const _applyTileSize = (next) => {
    const clamped = Math.max(DEX_TILE_MIN, Math.min(DEX_TILE_MAX, next));
    state.settings.pokedexTileSize = clamped;
    grid.style.setProperty('--dex-tile', clamped + 'px');
    const valEl = document.getElementById('dexTileVal');
    if (valEl) valEl.textContent = String(clamped);
    document.getElementById('dexTileMinus')?.toggleAttribute('disabled', clamped <= DEX_TILE_MIN);
    document.getElementById('dexTilePlus')?.toggleAttribute('disabled', clamped >= DEX_TILE_MAX);
    saveState();
  };
  // On repart de la taille réellement affichée, pas d'un défaut supposé, pour
  // qu'un premier clic sur mobile parte bien de 50 et non de 60.
  const _currentTile = () => Math.round(
    parseFloat(getComputedStyle(grid).getPropertyValue('--dex-tile'))
  ) || DEX_TILE_DEFAULT;
  document.getElementById('dexTileMinus')?.addEventListener('click', () => _applyTileSize(_currentTile() - DEX_TILE_STEP));
  document.getElementById('dexTilePlus')?.addEventListener('click', () => _applyTileSize(_currentTile() + DEX_TILE_STEP));
  document.getElementById('dexReplayBtn')?.addEventListener('click', () => {
    _dexForceReplay = true;
    renderPokedexTab();
  });
  document.getElementById('dexAnimToggle')?.addEventListener('change', (e) => {
    state.settings.pokedexAnimations = e.target.checked;
    saveState();
  });

  // ── Filter tabs ────────────────────────────────────────────────
  const DEX_FILTERS = [
    { id: 'kanto',    label: 'Kanto',        title: _t('pc_filter_kanto_title') },
    ...(johtoUnlocked  ? [{ id: 'johto',  label: 'Johto',  title: _t('pc_filter_johto_title') }] : []),
    ...(hoennUnlocked  ? [{ id: 'hoenn',  label: 'Hoenn',  title: _t('pc_filter_hoenn_title') }] : []),
    ...(sinnohUnlocked ? [{ id: 'sinnoh', label: 'Sinnoh', title: _t('pc_filter_sinnoh_title') }] : []),
    { id: 'national', label: _t('pc_national'), title: _t('pc_filter_national_title') },
    { id: 'shiny',    label: _t('pc_shinies_filter'), title: _t('pc_filter_shiny_title') },
    { id: 'missing',  label: _t('pc_missing_filter'), title: _t('pc_filter_missing_title') },
    { id: 'trainers', label: _t('pc_trainers_filter'),  title: _t('pc_filter_trainers_title') },
  ];
  let dexFilterBar = document.getElementById('dexFilterBar');
  if (!dexFilterBar) {
    dexFilterBar = document.createElement('div');
    dexFilterBar.id = 'dexFilterBar';
    dexFilterBar.style.cssText = 'display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap';
    grid.parentNode.insertBefore(dexFilterBar, grid);
  }
  dexFilterBar.innerHTML = DEX_FILTERS.map(f => `
    <button data-dexfilter="${f.id}" title="${f.title}" style="
      font-family:var(--font-pixel);font-size:7px;padding:3px 8px;border-radius:var(--radius-sm);cursor:pointer;
      background:${dexViewFilter === f.id ? 'var(--gold)' : 'var(--bg-card)'};
      color:${dexViewFilter === f.id ? '#000' : 'var(--text-dim)'};
      border:1px solid ${dexViewFilter === f.id ? 'var(--gold)' : 'var(--border)'};
      font-weight:${dexViewFilter === f.id ? 'bold' : 'normal'};
      transition:background .15s,color .15s">${f.label}</button>
  `).join('');
  dexFilterBar.querySelectorAll('[data-dexfilter]').forEach(btn => {
    btn.addEventListener('click', () => {
      dexViewFilter = btn.dataset.dexfilter;
      renderPokedexTab();
    });
  });

  // ── Vue Dresseurs ──────────────────────────────────────────────
  if (dexViewFilter === 'trainers') {
    _renderTrainerEncountersView(grid);
    return;
  }

  // ── Build species pool ─────────────────────────────────────────
  const search = normalizeSearch(document.getElementById('dexSearchInput')?.value);

  let pool;
  if (dexViewFilter === 'national' || dexViewFilter === 'shiny' || dexViewFilter === 'missing') {
    pool = POKEMON_GEN1.filter(sp => !sp.hidden);
  } else if (dexViewFilter === 'johto') {
    pool = POKEMON_GEN1.filter(sp => !sp.hidden && sp.dex >= 152 && sp.dex <= 251);
  } else if (dexViewFilter === 'hoenn') {
    pool = POKEMON_GEN1.filter(sp => !sp.hidden && sp.dex >= 252 && sp.dex <= 386);
  } else if (dexViewFilter === 'sinnoh') {
    pool = POKEMON_GEN1.filter(sp => !sp.hidden && sp.dex >= 387 && sp.dex <= 493);
  } else {
    // kanto (default)
    pool = POKEMON_GEN1.filter(sp => !sp.hidden && sp.dex >= 1 && sp.dex <= 151);
  }

  if (search) pool = pool.filter(sp => matchesSpecies(sp, search));

  // Predicate: is this entry "highlighted" by the current filter?
  function isHighlighted(sp) {
    switch (dexViewFilter) {
      case 'shiny':   return !!state.pokedex[sp.en]?.shiny;
      case 'missing': return !state.pokedex[sp.en]?.caught;
      default:        return true;
    }
  }
  const hasActiveOverlay = dexViewFilter === 'shiny' || dexViewFilter === 'missing';

  // ── Render grid ────────────────────────────────────────────────
  grid.classList.toggle('dex-reveal-fade', shouldReplay);
  // Phase 1 : seules les tuiles capturées se posent. Les surlignages
  // (badge chromatique, halo de famille) restent neutralisés par le CSS tant
  // que `dex-revealing` est là ; on la retire quand la dernière tuile a fini.
  clearTimeout(_dexRevealTimer);
  grid.classList.toggle('dex-revealing', shouldReplay);
  if (shouldReplay) {
    const lastDelay = Math.min((pool.length - 1) * DEX_POP_STEP_MS, DEX_POP_MAX_DELAY_MS);
    _dexRevealTimer = setTimeout(() => {
      document.getElementById('pokedexGrid')?.classList.remove('dex-revealing');
    }, lastDelay + DEX_POP_DURATION_MS + 120);
  }
  grid.innerHTML = pool.length ? pool.map((sp, i) => {
    const entry    = state.pokedex[sp.en];
    const caught   = entry?.caught;
    const seen     = entry?.seen;
    const sel      = dexSelectedEn === sp.en ? 'selected' : '';
    const hasShiny = !!entry?.shiny;
    const dimmed   = hasActiveOverlay && !isHighlighted(sp) ? 'dex-dimmed' : '';
    const familyComplete = animationsEnabled && caught && _isFamilyComplete(sp.en) ? 'dex-family-complete' : '';
    const popIn    = shouldReplay ? 'dex-pop-in' : '';
    // --dex-i cadence la cascade ET, en seconde vague, l'allumage des badges.
    const style     = `position:relative;--dex-i:${i}`;
    return `<div class="dex-entry ${caught ? 'caught' : ''} ${!seen && !caught ? 'unseen' : ''} ${dimmed} ${sel} ${familyComplete} ${popIn}" data-dex-en="${sp.en}" style="${style}">
      ${caught || seen
        ? `<img src="${pokeSprite(sp.en, hasShiny)}"${!caught ? ' style="filter:brightness(0)"' : ''}>`
        : `<div class="dex-placeholder">?</div>`
      }
      ${hasShiny ? `<span class="dex-shiny-badge" title="${_t('pc_shiny_obtained_short')}">✨</span>` : ''}
      <div class="dex-number">#${String(sp.dex).padStart(3, '0')}</div>
    </div>`;
  }).join('') : `<div style="grid-column:1/-1;text-align:center;color:var(--text-dim);font-size:9px;padding:16px;font-family:var(--font-pixel)">${_t('pc_no_result')}</div>`;

  // Délégation : un seul listener sur la grille, posé une fois pour toutes,
  // au lieu d'un par entrée réattaché à chaque rendu (le Pokédex national en
  // compte plusieurs centaines, et cette fonction re-rend à chaque frappe
  // dans la recherche comme à chaque changement de filtre).
  if (!grid.dataset.dexClickWired) {
    grid.dataset.dexClickWired = '1';
    grid.addEventListener('click', (e) => {
      const el = e.target.closest?.('.dex-entry[data-dex-en]');
      if (!el || !grid.contains(el)) return;
      dexSelectedEn = el.dataset.dexEn;
      grid.querySelector('.dex-entry.selected')?.classList.remove('selected');
      el.classList.add('selected');
      renderDexDetail(dexSelectedEn);
    });
  }

  // Search input wiring (once)
  const searchInput = document.getElementById('dexSearchInput');
  if (searchInput && !searchInput.dataset.wired) {
    searchInput.dataset.wired = '1';
    searchInput.addEventListener('input', () => renderPokedexTab());
  }

  // Restore detail panel
  if (dexSelectedEn) renderDexDetail(dexSelectedEn);

  // ── Sinnoh tease — affiché si la cinématique Darkrai a été vue (mais Sinnoh pas encore débloqué) ──
  const _sinnohTeased = !!state.discoveryProgress?.sinnohTeaseUnlocked;
  let sinnohSection = document.getElementById('dexSinnohTease');
  if (_sinnohTeased && !sinnohUnlocked && (dexViewFilter === 'national' || dexViewFilter === 'kanto')) {
    if (!sinnohSection) {
      sinnohSection = document.createElement('div');
      sinnohSection.id = 'dexSinnohTease';
      sinnohSection.style.cssText = `
        margin-top: 18px;
        border: 1px solid #1a1a3e;
        background: rgba(30,18,60,.35);
        padding: 14px 16px 12px;
        font-family: var(--font-pixel, monospace);
      `;
      grid.parentNode.appendChild(sinnohSection);
    }
    sinnohSection.innerHTML = `
      <div style="font-size:7px;color:#8866cc;letter-spacing:3px;margin-bottom:8px;">
        ★ ${_t('pc_sinnoh_coming_soon').toUpperCase()} ★
      </div>
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:6px;">
        <img src="assets/pokemon_sprite/legendary_fight_by_muzyun/darkray.png"
             style="width:48px;height:48px;filter:brightness(.15) sepia(1) saturate(4) hue-rotate(220deg);image-rendering:pixelated;flex-shrink:0;" alt="???">
        <div>
          <div style="font-size:8px;color:#e8e8e8;margin-bottom:3px;">#491 — ???</div>
          <div style="font-size:7.5px;color:#333;line-height:1.8;">
            ??? / ???<br>
            ?????? ???????? ???? ??????????? ????<br>
            ???? ????????? ??? ?? ??? ???.
          </div>
        </div>
      </div>
      <div style="font-size:7px;color:#444;letter-spacing:1px;">
        Il t'attend. Deviens plus fort.
      </div>
    `;
  } else if (sinnohSection) {
    sinnohSection.remove();
  }
}

// ════════════════════════════════════════════════════════════════

// Expose showEvolutionChoicePopup on globalThis so ES-module systems (pokemon.js)
// can call it without a direct import cycle.
Object.assign(globalThis, { showEvolutionChoicePopup, openBulkSellModal });

export {
  configurePcPokedex,
  resetPcSelection, resetPcRenderCache, setPcPage,
  filterPCBySpecies, showContextMenu, closeContextMenu,
  pushFeedEvent, renderEventsTab, addBattleLogEntry,
  openBulkSellModal, openProtectedSpeciesModal, tryAutoIncubate, hatchEgg, renderEggsView,
  renderPCTab, renderPokemonGrid, renderPokemonDetail,
  renderPokemonDetailGroup, renderPokemonHistory,
  openDexAssistant, renderDexDetail,
  rebuildPokedex, renderPokedexTab,
};
