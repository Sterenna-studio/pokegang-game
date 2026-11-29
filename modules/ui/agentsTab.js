'use strict';

import { BALL_SPRITES, FALLBACK_TRAINER_SVG } from '../../data/assets-data.js';
import { BOSS_TEAM_SLOTS } from '../../data/game-config-data.js';
import { EventBus, EVENTS } from '../core/eventBus.js';
import { deferSimulationUi } from '../core/simulationContext.js';
import { isOnboardingFreeAgentPending } from '../systems/onboardingFlow.js';
import { MAX_AGENT_TEAM_SLOTS, describeAgentSlots, slotUnlockLevel } from '../systems/agentSlots.js';

const _esc = s => String(s ?? '').replace(/[&<>"']/g, ch => (
  ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'));

// Rafraîchit la barre du haut (argent, réputation). Comme partout ailleurs :
// EVENTS.UI_TOPBAR_UPDATE est écouté dans app.js et appelle updateTopBar().
// MONEY_CHANGED ne suffit pas — seul gangTab l'écoute, pour son propre rendu.
const _topBar = () => EventBus.emit(EVENTS.UI_TOPBAR_UPDATE);

const _t = (fr, en) => (globalThis.state?.lang === 'en' ? en : fr);
const _k = (...a) => globalThis.t?.(...a) ?? a[0]; // clés i18n (data/i18n-data.js)

// ════════════════════════════════════════════════════════════════
// UI — AGENTS TAB
// ════════════════════════════════════════════════════════════════

const ALL_BALL_SKINS = ['pokeball','greatball','duskball','ultraball','masterball'];
const AGENT_BALL_LABELS = () => ({
  pokeball:   _t('Poké Ball',   'Poké Ball'),
  greatball:  _t('Super Ball',  'Great Ball'),
  ultraball:  _t('Hyper Ball',  'Ultra Ball'),
  duskball:   _t('Sombre Ball', 'Dusk Ball'),
  masterball: _t('Master Ball', 'Master Ball'),
});
function getUnlockedBallSkins() {
  const s = globalThis.state;
  return ALL_BALL_SKINS.filter(b => b === 'pokeball' || !!(s?.purchases?.[`skin_${b}`]));
}
const BEHAVIOR_FLAGS = [
  { key:'autoCombat',  icon:'⚔️',  labelFr:'Combat',  labelEn:'Battle'  },
  { key:'autoRaid',    icon:'💣',  labelFr:'Raid',    labelEn:'Raid'    },
  { key:'autoCapture', icon:'🎯', labelFr:'Capture', labelEn:'Capture' },
];
const _bfLabel = f => _t(f.labelFr, f.labelEn);
const BOSS_TEAM_SLOT_COSTS = [0, 500_000, 1_000_000];

// ── Render guard ───────────────────────────────────────────────────────
let _agentsTabTimer         = null;
let _agentsTabPendingRender = false;
let _agentsFocusOutWired    = false;

function _ensureAgentsFocusOutHandler(grid) {
  if (_agentsFocusOutWired) return;
  _agentsFocusOutWired = true;
  grid.addEventListener('focusout', function onFocusOut(e) {
    if (grid.contains(e.relatedTarget)) return;
    _agentsFocusOutWired = false;
    grid.removeEventListener('focusout', onFocusOut);
    if (_agentsTabPendingRender) { _agentsTabPendingRender = false; renderAgentsTab(); }
  });
}

function renderAgentsTab() {
  if (_agentsTabTimer) { clearTimeout(_agentsTabTimer); _agentsTabTimer = null; }
  _agentsTabTimer = setTimeout(() => {
    _agentsTabTimer = null;
    const grid = document.getElementById('agentsGrid');
    if (!grid) return;
    const focused = document.activeElement;
    const isBlockingField = focused && grid.contains(focused)
      && ['INPUT', 'SELECT', 'TEXTAREA'].includes(focused.tagName)
      && focused.type !== 'checkbox';
    if (isBlockingField) {
      _agentsTabPendingRender = true;
      _ensureAgentsFocusOutHandler(grid);
      return;
    }
    _doRenderAgentsTab();
  }, 80);
}

function _agentEnergyRowHtml(a, agentTeamSlots) {
  const stillResting = a.resting && Date.now() < (a.restUntil || 0);
  if (stillResting) {
    const cost = globalThis.getAgentBailCost?.(a) ?? 0;
    return `<span style="font-family:var(--font-pixel);font-size:7px;color:var(--red)">🔒 ${_t('PRISON', 'PRISON')} ${Math.max(0, Math.round(((a.restUntil || 0) - Date.now()) / 60000))}min</span>
      <button data-bail-agent="${a.id}" style="font-size:7px;padding:2px 6px;background:var(--bg-card);border:1px solid var(--gold-dim,#665522);border-radius:var(--radius-sm);color:var(--gold);cursor:pointer;margin-left:4px">🔓 ${_t('Payer', 'Pay')} ${cost.toLocaleString()}₽</button>`;
  }
  return `<div style="flex:1;height:3px;background:var(--border);border-radius:2px;overflow:hidden">
         <div style="width:${Math.round((a.energy ?? 10) / (a.maxEnergy || 10) * 100)}%;height:100%;background:${(a.energy ?? 10) <= 3 ? 'var(--red)' : 'var(--green)'};border-radius:2px"></div>
       </div>
       <span style="font-size:8px;color:var(--text-dim)">${a.energy ?? 10}⚡</span>
       <span style="font-size:8px;color:var(--text-dim);margin-left:4px">${agentTeamSlots} slot${agentTeamSlots > 1 ? 's' : ''}</span>`;
}

function _formatShortDuration(ms) {
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return _t('prêt', 'ready');
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return `${minutes}min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, '0')}` : `${hours}h`;
}

function _agentEggSlotHtml(agent) {
  const egg = (state.eggs || []).find(e => e?.incubating && e.incubationAgentId === agent.id);
  const hatched = globalThis.getAgentHatchStats?.(agent)?.hatched ?? 0;
  const title = egg
    ? `${_t('Œuf récupéré à la pension', 'Egg picked up at the Daycare')} · ${_formatShortDuration((egg.hatchAt || 0) - Date.now())}`
    : `${_t('Slot œuf agent', 'Agent egg slot')} · ${hatched} ${_t('éclos', 'hatched')}`;
  const slot = `<div class="agent-egg-slot${egg ? ' filled' : ''}" title="${_esc(title)}" aria-label="${_esc(title)}">
    <span class="agent-egg-icon" aria-hidden="true">🥚</span>
    <span class="agent-egg-text">${egg ? _formatShortDuration((egg.hatchAt || 0) - Date.now()) : '—'}</span>
  </div>`;
  return slot + _agentHatchStackHtml(agent);
}

// « À éclore » : les œufs arrivés à terme restent rattachés à l'agent (son sprite passe en
// ombre derrière l'œuf, avec un « ! »). L'agent n'est pas bloqué : son slot ci-dessus se remplit
// d'un nouvel œuf pendant que les prêts s'empilent ; un clic les craquelle à la suite.
function _agentHatchStackHtml(agent) {
  const ready = globalThis.getAgentReadyEggs?.(agent, state) || [];
  if (!ready.length) return '';
  const title = `${_t('À éclore', 'To hatch')} · ${ready.length} ${_t('œuf(s) — clique pour les craqueler', 'egg(s) — click to crack them')}`;
  return `<button class="agent-hatch-stack" data-hatch-agent="${_esc(agent.id)}" title="${_esc(title)}" aria-label="${_esc(title)}">
    <img class="agent-hatch-shadow" src="${_esc(agent.sprite || '')}" alt="" onerror="this.style.display='none'">
    <span class="agent-hatch-egg" aria-hidden="true">🥚</span>
    <span class="agent-hatch-alert" aria-hidden="true">!</span>
    ${ready.length > 1 ? `<span class="agent-hatch-count">×${ready.length}</span>` : ''}
  </button>`;
}

function _bossTeamCompositionsHtml() {
  const g = state.gang || {};
  const activeSlot = g.activeBossTeamSlot || 0;
  const purchased = g.bossTeamSlotsPurchased || [true, false, false];
  const bossTeamSlots = g.bossTeamSlots || [[...(g.bossTeam || [])], [], []];

  const cards = [0, 1, 2].map(slotIdx => {
    const isActive = slotIdx === activeSlot;
    const isPurchased = !!purchased[slotIdx];
    const teamIds = isActive ? (g.bossTeam || []) : (bossTeamSlots[slotIdx] || []);
    const count = teamIds.filter(Boolean).length;
    const cp = Math.round(globalThis.getTeamPower?.(teamIds) || 0);
    const label = _t(`Compo ${slotIdx + 1}`, `Team ${slotIdx + 1}`);
    const lockedLabel = _t('Verrouillée', 'Locked');
    const slots = Array.from({ length: BOSS_TEAM_SLOTS }, (_, i) => {
      const pkId = teamIds[i];
      const pk = pkId ? state.pokemons.find(p => p.id === pkId) : null;
      const slotTitle = pk
        ? `${speciesName(pk.species_en)} Lv.${pk.level}`
        : isPurchased
          ? _t('Ajouter un Pokémon', 'Add a Pokémon')
          : `${lockedLabel} · ${BOSS_TEAM_SLOT_COSTS[slotIdx].toLocaleString()}₽`;
      if (pk) {
        return `<div class="agent-boss-team-slot filled" data-boss-team-slot="${i}" data-boss-comp-slot="${slotIdx}" title="${_esc(slotTitle)}">
          <img src="${pokeIcon(pk.species_en)}" alt="${_esc(speciesName(pk.species_en))}" onerror="this.src='${pokeSprite(pk.species_en, pk.shiny)}'">
          <span>${_esc(speciesName(pk.species_en))}</span>
        </div>`;
      }
      return `<div class="agent-boss-team-slot empty" data-boss-team-slot="${i}" data-boss-comp-slot="${slotIdx}" title="${_esc(slotTitle)}">${isPurchased ? '+' : '🔒'}</div>`;
    }).join('');
    return `<div class="agent-boss-comp-card${isActive ? ' active' : ''}${!isPurchased ? ' locked' : ''}" data-boss-comp-select="${slotIdx}">
      <div class="agent-boss-comp-head">
        <div>
          <div class="agent-boss-comp-title">${!isPurchased ? '🔒 ' : ''}${label}</div>
          <div class="agent-boss-comp-sub">${isPurchased ? `${count}/${BOSS_TEAM_SLOTS} ${_t('Pokémon', 'Pokémon')}` : `${lockedLabel} · ${BOSS_TEAM_SLOT_COSTS[slotIdx].toLocaleString()}₽`}</div>
        </div>
        <div class="agent-boss-comp-cp">
          <span>${_t('CP', 'CP')}</span>
          <strong>${cp.toLocaleString()}</strong>
        </div>
      </div>
      <div class="agent-boss-team-slots">${slots}</div>
    </div>`;
  }).join('');

  return `<section class="agent-boss-comps-panel">
    <div class="agent-boss-comps-header">
      <div>
        <div class="agent-boss-comps-title">${_t('Compositions du boss', 'Boss team compositions')}</div>
        <div class="agent-boss-comps-help">${_t('Sélectionne une compo, puis clique un slot pour ajouter ou retirer un Pokémon.', 'Select a team, then click a slot to add or remove a Pokémon.')}</div>
      </div>
      <div class="agent-boss-active-pill">${_t('Active', 'Active')} · ${_t(`Compo ${activeSlot + 1}`, `Team ${activeSlot + 1}`)}</div>
    </div>
    <div class="agent-boss-comps-grid">${cards}</div>
  </section>`;
}

function _ensureBossTeamSlots() {
  const g = state.gang;
  if (!Array.isArray(g.bossTeamSlots)) g.bossTeamSlots = [[...(g.bossTeam || [])], [], []];
  if (!Array.isArray(g.bossTeamSlotsPurchased)) g.bossTeamSlotsPurchased = [true, false, false];
  if (g.activeBossTeamSlot === undefined) g.activeBossTeamSlot = 0;
}

function _activateBossTeamComposition(slotIdx) {
  _ensureBossTeamSlots();
  state.gang.activeBossTeamSlot = slotIdx;
  state.gang.bossTeam = [...(state.gang.bossTeamSlots[slotIdx] || [])];
  globalThis.invalidateBossTeamPower?.();
  saveState();
  globalThis.renderZoneWindows?.();
}

function _promptUnlockBossTeamComposition(slotIdx) {
  _ensureBossTeamSlots();
  const cost = BOSS_TEAM_SLOT_COSTS[slotIdx] || 0;
  globalThis.showConfirm?.(
    _t(`Débloquer la Compo ${slotIdx + 1} pour ${cost.toLocaleString()}₽ ?`, `Unlock Team ${slotIdx + 1} for ${cost.toLocaleString()}₽?`),
    () => {
      if ((state.gang.money || 0) < cost) {
        notify(_t('Fonds insuffisants.', 'Insufficient funds.'), 'error');
        globalThis.SFX?.play?.('error');
        return;
      }
      state.gang.money -= cost;
      state.gang.bossTeamSlotsPurchased[slotIdx] = true;
      _activateBossTeamComposition(slotIdx);
      _topBar();
      globalThis.SFX?.play?.('unlock');
      renderAgentsTab();
    },
    null,
    { confirmLabel: _t('Acheter', 'Buy'), cancelLabel: _t('Annuler', 'Cancel') }
  );
}

function _doRenderAgentsTab() {
  const grid = document.getElementById('agentsGrid');
  if (!grid) return;

  // gang_park/vivarium ne sont pas de vraies zones de travail (pas de spawns,
  // pas de combat) et onboarding est le terrain de départ réservé à l'intro —
  // aucun des trois ne doit apparaître comme zone assignable à un agent.
  const unlockedZones = ZONES.filter(z => isZoneUnlocked(z.id)
    && z.type !== 'gang_park' && z.type !== 'vivarium' && z.type !== 'onboarding');
  // The onboarding gives this one away; openAgentRecruitModal() already charges
  // 0₽, so advertising the normal price here contradicted both the modal and
  // the "premier agent offert" objective.
  const RECRUIT_FREE  = isOnboardingFreeAgentPending(state);
  const RECRUIT_COST  = RECRUIT_FREE ? 0 : getAgentRecruitCost();
  const ballLabels    = AGENT_BALL_LABELS();

  // ── Boss card ───────────────────────────────────────────────────────────
const bossRep   = state.gang.reputation || 0;
  const bossTitle = typeof getBossFullTitle === 'function' ? getBossFullTitle() : '';

  let html = `
    <div class="agent-card-full agent-boss-card" id="playerStatCard">
      <div class="agent-header">
        ${state.gang.bossSprite ? `<img src="${trainerSprite(state.gang.bossSprite)}" alt="${_t('Boss','Boss')}" style="width:44px;height:44px;image-rendering:pixelated">` : `<div style="width:44px;height:44px;background:var(--bg-card);border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:20px">👤</div>`}
        <div class="agent-meta">
          <div class="agent-name" style="color:var(--gold)">${_esc(state.gang.bossName || 'Boss')}</div>
          <div class="agent-title" style="color:var(--gold)">${bossTitle || _t('Chef de gang', 'Gang Leader')}</div>
          <div id="agentBossCounters" style="font-size:8px;color:var(--text-dim)">
            ${state.pokemons.length} Pokémon · ${state.agents.filter(a => !a.legacyLocked).length} ${_t('agents actifs', 'active agents')} · REP ${bossRep}
          </div>
        </div>
      </div>
    </div>`;
  html += _bossTeamCompositionsHtml();

  // ── Global ball setters ────────────────────────────────────────────────
  const availBalls = getUnlockedBallSkins();
  html += `<div id="agentGlobalControls" style="grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);margin-bottom:4px">
    <span style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim)">${_t('TOUT :', 'ALL:')}}</span>
    ${availBalls.map(b => `<button data-setallball="${b}" title="${_t('Définir','Set')} ${ballLabels[b]} ${_t('pour tous','for all')}" style="display:flex;align-items:center;gap:3px;padding:3px 7px;font-size:8px;background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;color:var(--text)">
      <img src="${BALL_SPRITES[b] || ''}" style="width:14px;height:14px;image-rendering:pixelated"> ${ballLabels[b]}
    </button>`).join('')}
    <span style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim);margin-left:8px">${_t('AUTO :', 'AUTO:')}</span>
    ${BEHAVIOR_FLAGS.map(f => `<button data-setallflag="${f.key}" data-val="true" title="${_bfLabel(f)} ON ${_t('pour tous','for all')}" style="padding:3px 7px;font-size:8px;background:var(--bg-card);border:1px solid var(--gold-dim);border-radius:var(--radius-sm);cursor:pointer;color:var(--gold)">${f.icon} ${_bfLabel(f)} ON</button><button data-setallflag="${f.key}" data-val="false" title="${_bfLabel(f)} OFF ${_t('pour tous','for all')}" style="padding:3px 7px;font-size:8px;background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;color:var(--text-dim)">${f.icon} OFF</button>`).join('')}
  </div>`;

  // ── Agent cards ────────────────────────────────────────────────────────────
  for (let agIdx = 0; agIdx < state.agents.length; agIdx++) {
    const a = state.agents[agIdx];
    const xpNeeded = a.level * 30;
    const xpPct    = Math.min(100, (a.xp / xpNeeded) * 100);
    const zoneOptions = unlockedZones.map(z =>
      `<option value="${z.id}" ${a.assignedZone === z.id ? 'selected' : ''}>${state.lang === 'en' ? z.en : z.fr}</option>`
    ).join('');

    const agentTeamSlots = getAgentTeamSlots(a);
    const teamSlots = Array.from({length: MAX_AGENT_TEAM_SLOTS}, (_, i) => {
      if (i >= agentTeamSlots) {
        const at = slotUnlockLevel(i);
        return `<div class="agent-team-slot agent-team-slot-locked" style="opacity:.5;border-style:dashed;font-size:8px;cursor:default;flex-direction:column;gap:1px" title="${_k('agent_slot_unlock_at', { level: at })}">🔒<span style="font-size:7px">${_k('agent_slot_unlock_short', { level: at })}</span></div>`;
      }
      const pkId = a.team[i];
      const pk   = pkId ? state.pokemons.find(p => p.id === pkId) : null;
      if (pk) return `<div class="agent-team-slot filled" data-agent-team="${a.id}" data-slot="${i}" title="${speciesName(pk.species_en)} Lv.${pk.level}"><img src="${pokeIcon(pk.species_en)}" style="${pk.shiny ? 'filter:drop-shadow(0 0 2px var(--gold))' : ''}" onerror="this.src='${pokeSprite(pk.species_en, pk.shiny)}'"></div>`;
      return `<div class="agent-team-slot" data-agent-team="${a.id}" data-slot="${i}">+</div>`;
    }).join('');
    const slotInfo = describeAgentSlots(a);
    const slotsLine = slotInfo.nextLevel == null
      ? `${_k('agent_slots_progress', { n: slotInfo.slots, max: slotInfo.max })} (${_k('agent_slots_full')})`
      : `${_k('agent_slots_progress', { n: slotInfo.slots, max: slotInfo.max })} — ${_k('agent_slots_next', { level: slotInfo.nextLevel })}`;

    const curBall   = a.ball || 'pokeball';
    const unlockedSkins = getUnlockedBallSkins();
    const ballBtns  = unlockedSkins.map(b => {
      const active = b === curBall;
      return `<button data-agent-ball="${a.id}" data-ball="${b}" title="${ballLabels[b]}" style="padding:2px 4px;border:1px solid ${active ? 'var(--gold)' : 'var(--border)'};background:${active ? 'rgba(255,204,90,.15)' : 'var(--bg)'};border-radius:3px;cursor:pointer">
        <img src="${BALL_SPRITES[b] || ''}" style="width:16px;height:16px;image-rendering:pixelated">
      </button>`;
    }).join('');

    const _bhBtn = (flag, icon, labelFr, labelEn) => {
      const on = a[flag] !== false;
      const label = _t(labelFr, labelEn);
      const activeStyle = on ? 'border:1px solid var(--gold);background:rgba(255,204,90,.15);color:var(--gold)' : 'border:1px solid var(--border);background:var(--bg);color:var(--text-dim)';
      return `<button data-ag-flag="${a.id}" data-flag="${flag}" style="padding:2px 7px;font-size:8px;border-radius:3px;cursor:pointer;${activeStyle}">${icon} ${label}${on ? '' : ' ✗'}</button>`;
    };
    const bhBtns = _bhBtn('autoCombat','⚔️','Combat','Battle') + _bhBtn('autoRaid','💣','Raid','Raid') + _bhBtn('autoCapture','🎯','Capture','Capture');

    if (a.legacyLocked) {
      const unlockCost = globalThis.getAgentUnlockCost?.(agIdx) ?? 0;
      html += `<div class="agent-card-full" data-agent-id="${a.id}"
        style="opacity:.55;position:relative;border-color:var(--border);overflow:hidden">
        <div style="position:absolute;inset:0;background:rgba(0,0,0,.45);z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:12px">
          <div style="font-size:28px">🔒</div>
          <div style="font-family:var(--font-pixel);font-size:8px;color:var(--text-dim);text-align:center">
            ${_t('De nos jours, le management coûte cher…', 'Management is expensive these days…')}
          </div>
          <button class="agent-unlock-btn" data-agent-id="${a.id}"
            style="font-family:var(--font-pixel);font-size:8px;padding:7px 14px;
                   background:rgba(255,204,90,.1);border:1px solid var(--gold-dim);
                   border-radius:var(--radius-sm);color:var(--gold);cursor:pointer;z-index:2">
            ${_t('Débloquer', 'Unlock')} — ${unlockCost.toLocaleString()}₽
          </button>
        </div>
        <div class="agent-header" style="filter:blur(2px)">
          <img src="${a.sprite}" alt="${_esc(a.name)}" onerror="this.src='${FALLBACK_TRAINER_SVG}';this.onerror=null">
          <div class="agent-meta">
            <div style="font-family:var(--font-pixel);font-size:9px">${_esc(a.name)}</div>
            <div style="font-size:8px;color:var(--text-dim)">Lv.${a.level} · ${getAgentRankLabel(a)}</div>
          </div>
        </div>
      </div>`;
      continue;
    }

    const cosmUnlockedAgent = state.purchases?.cosmeticsPanel;
    html += `<div class="agent-card-full" data-agent-id="${a.id}" data-rank="${a.title || 'grunt'}">
      <div class="agent-header">
        <img src="${a.sprite}" alt="${_esc(a.name)}" onerror="this.src='${FALLBACK_TRAINER_SVG}';this.onerror=null"
          style="cursor:pointer" class="agent-sprite-open-sheet" data-agent-id="${a.id}" title="${_t('Voir la fiche', 'View profile')}">
        <div class="agent-meta">
          <div class="agent-title agent-rank-${a.title}" style="display:flex;align-items:baseline;gap:5px;flex-wrap:nowrap;overflow:hidden">
            <span style="font-size:7px;opacity:.75;flex-shrink:0">[${getAgentRankLabel(a)}]</span>
            <span style="font-family:var(--font-pixel);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(a.name)}</span>
            <span class="agent-lv" style="font-size:8px;opacity:.7;flex-shrink:0">Lv.${a.level}</span>
          </div>
          <div class="agent-xp-bar"><div class="agent-xp-fill" style="width:${xpPct}%"></div></div>
          <div class="agent-energy-row" style="display:flex;align-items:center;gap:4px;margin-top:2px">
            ${_agentEnergyRowHtml(a, agentTeamSlots)}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:3px;margin-left:auto;padding-left:6px">
          <button class="agent-open-sheet" data-agent-id="${a.id}" title="${_t('Fiche détaillée', 'Detailed profile')}"
            style="font-size:10px;padding:2px 6px;background:var(--bg);border:1px solid var(--red);border-radius:3px;cursor:pointer;color:var(--red)">📋</button>
          ${cosmUnlockedAgent ? `
          <button class="agent-card-rename" data-agent-id="${a.id}" title="${_t('Renommer (2 000₽)', 'Rename (2,000₽)')}" style="font-size:10px;padding:2px 5px;background:var(--bg);border:1px solid var(--border);border-radius:3px;cursor:pointer;color:var(--text-dim)">✏</button>
          <button class="agent-card-sprite" data-agent-id="${a.id}" title="${_t('Changer sprite (5 000₽)', 'Change sprite (5,000₽)')}" style="font-size:10px;padding:2px 5px;background:var(--bg);border:1px solid var(--border);border-radius:3px;cursor:pointer;color:var(--text-dim)">🎨</button>` : ''}
          ${_agentEggSlotHtml(a)}
        </div>
      </div>

      <!-- Ball selector -->
      <div style="display:flex;align-items:center;gap:4px;margin:4px 0;flex-wrap:wrap">
        <span style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim)">BALL :</span>
        ${ballBtns}
      </div>

      <!-- Comportements auto -->
      <div style="display:flex;align-items:center;gap:4px;margin-bottom:6px;flex-wrap:wrap">
        <span style="font-family:var(--font-pixel);font-size:7px;color:var(--text-dim)">AUTO :</span>
        ${bhBtns}
      </div>

      <div style="font-size:9px">
        <select class="agents-zone-select" data-agent-id="${a.id}" style="background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:4px;font-size:9px;padding:2px 4px;width:100%">
          <option value="">${_t('— Aucune zone —', '— No zone —')}</option>
          ${zoneOptions}
        </select>
      </div>
      <div class="agent-team-slots">${teamSlots}</div>
      <div class="agent-slots-info" style="font-size:8px;color:var(--text-dim);margin:2px 0 4px">${slotsLine}</div>
      <div class="agent-personality">${a.personality.join(', ')}</div>

      <label class="agent-notify-toggle">
        <input type="checkbox" class="agent-notify-cb" data-agent-id="${a.id}" ${a.notifyCaptures !== false ? 'checked' : ''}>
        ${a.notifyCaptures !== false ? '🔔' : '🔕'} ${_t('Notifications', 'Notifications')}
      </label>
    </div>`;
  }

  // Recruit button
  html += `<div class="agent-card-full" id="btnRecruitAgentFull"
    style="display:flex;align-items:center;justify-content:center;cursor:pointer;min-height:120px;
           border:2px dashed var(--border)">
    <div style="text-align:center">
      <div style="font-size:22px;margin-bottom:6px">+</div>
      <div style="font-family:var(--font-pixel);font-size:8px;color:var(--text-dim)">
        ${_t('RECRUTER UN AGENT', 'RECRUIT AN AGENT')}
      </div>
      <div style="font-size:9px;color:var(--gold);margin-top:3px">
        ${_t('Agent', 'Agent')} ${state.agents.length + 1} — ${RECRUIT_FREE
          ? _t('offert', 'free')
          : `${RECRUIT_COST.toLocaleString()}₽`}
      </div>
    </div>
  </div>`;

  grid.innerHTML = html;

  const treeBtn = document.getElementById('btnToggleAgentTree');
  const treeCon = document.getElementById('agentTreeContainer');
  if (treeBtn && treeCon && !treeBtn.dataset.wired) {
    treeBtn.dataset.wired = '1';
    treeBtn.addEventListener('click', () => {
      const open = treeCon.style.display === 'none';
      treeCon.style.display = open ? 'block' : 'none';
      treeBtn.textContent  = open ? _t('🌳 Masquer l\'arbre', '🌳 Hide tree') : _t('🌳 Afficher l\'arbre', '🌳 Show tree');
      if (open) renderAgentTree(treeCon);
    });
  }

  const unequipBtn = document.getElementById('btnUnequipAll');
  if (unequipBtn && !unequipBtn.dataset.wired) {
    unequipBtn.dataset.wired = '1';
    unequipBtn.addEventListener('click', () => {
      for (const a of state.agents) a.team = [];
      saveState();
      renderAgentsTab();
      notify(_t('Toutes les équipes vidées', 'All teams cleared'), 'success');
    });
  }

  document.getElementById('btnRecruitAgentFull')?.addEventListener('click', () => {
    openAgentRecruitModal(() => renderAgentsTab());
  });

  grid.querySelectorAll('.agent-hatch-stack').forEach(btn => {
    btn.addEventListener('click', () => {
      globalThis.openEggCrackQueue?.(() => renderAgentsTab(), { agentId: btn.dataset.hatchAgent });
    });
  });

  grid.querySelectorAll('.agent-open-sheet, .agent-sprite-open-sheet').forEach(btn => {
    btn.addEventListener('click', () => {
      openAgentSheet(btn.dataset.agentId, () => renderAgentsTab());
    });
  });

  grid.querySelectorAll('.agents-zone-select').forEach(sel => {
    sel.addEventListener('change', (e) => {
      assignAgentToZone(e.target.dataset.agentId, e.target.value || null);
      if (activeTab === 'tabZones') renderZoneWindows();
    });
  });

  grid.querySelectorAll('[data-agent-team]').forEach(slot => {
    slot.addEventListener('click', () => {
      const agentId = slot.dataset.agentTeam;
      const slotIdx = parseInt(slot.dataset.slot);
      const agent = state.agents.find(a => a.id === agentId);
      if (!agent) return;
      const pkId = agent.team[slotIdx];
      if (pkId) {
        agent.team.splice(slotIdx, 1);
        saveState();
        renderAgentsTab();
      } else {
        openTeamPicker('agent', agentId, () => renderAgentsTab());
      }
    });
  });

  grid.querySelectorAll('[data-boss-team-slot]').forEach(slot => {
    slot.addEventListener('click', (event) => {
      event.stopPropagation();
      _ensureBossTeamSlots();
      const compIdx = parseInt(slot.dataset.bossCompSlot, 10);
      if (!state.gang.bossTeamSlotsPurchased[compIdx]) {
        _promptUnlockBossTeamComposition(compIdx);
        return;
      }
      if ((state.gang.activeBossTeamSlot || 0) !== compIdx) {
        _activateBossTeamComposition(compIdx);
        renderAgentsTab();
        return;
      }
      const idx = parseInt(slot.dataset.bossTeamSlot, 10);
      const pkId = state.gang.bossTeam[idx];
      if (pkId) {
        state.gang.bossTeam.splice(idx, 1);
        if (state.gang.bossTeamSlots) state.gang.bossTeamSlots[state.gang.activeBossTeamSlot || 0] = [...state.gang.bossTeam];
        globalThis.invalidateBossTeamPower?.();
        saveState();
        globalThis.renderZoneWindows?.();
        renderAgentsTab();
      } else {
        openTeamPicker('boss', null, () => {
          globalThis.renderZoneWindows?.();
          renderAgentsTab();
        });
      }
    });
  });

  grid.querySelectorAll('[data-boss-comp-select]').forEach(card => {
    card.addEventListener('click', () => {
      const compIdx = parseInt(card.dataset.bossCompSelect, 10);
      _ensureBossTeamSlots();
      if (!state.gang.bossTeamSlotsPurchased[compIdx]) {
        _promptUnlockBossTeamComposition(compIdx);
        return;
      }
      if ((state.gang.activeBossTeamSlot || 0) === compIdx) return;
      _activateBossTeamComposition(compIdx);
      renderAgentsTab();
    });
  });

  grid.querySelectorAll('.agent-notify-cb').forEach(cb => {
    cb.addEventListener('change', (e) => {
      const agent = state.agents.find(a => a.id === e.target.dataset.agentId);
      if (agent) {
        agent.notifyCaptures = e.target.checked;
        saveState();
        renderAgentsTab();
      }
    });
  });

  grid.querySelectorAll('[data-agent-ball]').forEach(btn => {
    btn.addEventListener('click', () => {
      const agent = state.agents.find(a => a.id === btn.dataset.agentBall);
      if (!agent) return;
      agent.ball = btn.dataset.ball;
      saveState();
      renderAgentsTab();
    });
  });

  grid.querySelectorAll('[data-ag-flag]').forEach(btn => {
    btn.addEventListener('click', () => {
      const agent = state.agents.find(a => a.id === btn.dataset.agFlag);
      if (!agent) return;
      const flag = btn.dataset.flag;
      agent[flag] = agent[flag] === false ? true : false;
      saveState();
      EventBus.emit(EVENTS.AGENT_FLAG_CHANGED, {
        agentId: agent.id, flag, value: agent[flag], source: 'agent-card',
      });
      renderAgentsTab();
    });
  });

  grid.querySelectorAll('[data-setallball]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ball = btn.dataset.setallball;
      state.agents.forEach(a => { a.ball = ball; });
      saveState();
      renderAgentsTab();
      notify(`${_t('Tous les agents →', 'All agents →')} ${ballLabels[ball]}`, 'success');
    });
  });

  grid.querySelectorAll('[data-setallflag]').forEach(btn => {
    btn.addEventListener('click', () => {
      const flag = btn.dataset.setallflag;
      const val  = btn.dataset.val === 'true';
      state.agents.forEach(a => { a[flag] = val; });
      saveState();
      state.agents.forEach(a => EventBus.emit(EVENTS.AGENT_FLAG_CHANGED, {
        agentId: a.id, flag, value: val, source: 'set-all',
      }));
      renderAgentsTab();
      const cfg = BEHAVIOR_FLAGS.find(f => f.key === flag);
      notify(`${_t('Tous les agents →', 'All agents →')} ${cfg ? _bfLabel(cfg) : flag} ${val ? 'ON' : 'OFF'}`, val ? 'success' : '');
    });
  });

  grid.querySelectorAll('.agent-unlock-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      globalThis.unlockAgent?.(btn.dataset.agentId);
    });
  });

  grid.querySelectorAll('.agent-card-full[data-agent-id]').forEach(card => {
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const aId = card.dataset.agentId;
      const agent = state.agents.find(a => a.id === aId);
      if (!agent) return;
      const unlockedZones = ZONES.filter(z => isZoneUnlocked(z.id)
        && z.type !== 'gang_park' && z.type !== 'vivarium' && z.type !== 'onboarding');
      const zoneItems = unlockedZones.slice(0, 8).map(z => ({
        action: 'zone_' + z.id,
        label: (state.lang === 'en' ? z.en : z.fr),
        fn: () => {
          if (!assignAgentToZone(agent.id, z.id)) return;
          renderAgentsTab();
          notify(agent.name + ' → ' + (state.lang === 'en' ? z.en : z.fr), 'success');
        }
      }));
      showContextMenu(e.clientX, e.clientY, [
        { action:'clearteam', label: _t('Vider l\'equipe', 'Clear team'), fn: () => { agent.team = []; saveState(); renderAgentsTab(); } },
        { action:'autoteam', label: _t(`Auto-equipe (top ${getAgentTeamSlots(agent)})`, `Auto-team (top ${getAgentTeamSlots(agent)})`), fn: () => {
          const usedIds = new Set();
          state.agents.forEach(a => { if (a.id !== agent.id) a.team.forEach(id => usedIds.add(id)); });
          state.gang.bossTeam.forEach(id => usedIds.add(id));
          const avail = state.pokemons.filter(p => !usedIds.has(p.id)).sort((a,b) => getPokemonPower(b) - getPokemonPower(a));
          agent.team = avail.slice(0, getAgentTeamSlots(agent)).map(p => p.id);
          saveState(); renderAgentsTab(); notify(_t('Equipe auto assignée', 'Auto-team assigned'), 'success');
        }},
        ...zoneItems.length ? [{ action:'envoyer', label: _t('Envoyer en zone', 'Send to zone'), fn: () => {} }, ...zoneItems] : [],
        { action:'unassign', label: _t('Retirer de la zone', 'Remove from zone'), fn: () => { assignAgentToZone(agent.id, null); renderAgentsTab(); } },
      ]);
    });
  });

  grid.querySelectorAll('.agent-card-rename').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.gang.money < 2000) { notify(_t('Fonds insuffisants (2 000₽)', 'Insufficient funds (2,000₽)'), 'error'); return; }
      const agent = state.agents.find(a => a.id === btn.dataset.agentId);
      if (!agent) return;
      openNameModal({ title: _t(`Renommer ${agent.name}`, `Rename ${agent.name}`), current: agent.name, cost: 2000, onConfirm: (val) => {
        state.gang.money -= 2000;
        EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -2000, newTotal: state.gang.money });
        _topBar();
        agent.name = val;
        saveState(); renderAgentsTab();
        notify(_t(`Agent renommé : ${val}`, `Agent renamed: ${val}`), 'gold');
      }});
    });
  });
  grid.querySelectorAll('.agent-card-sprite').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.gang.money < 5000) { notify(_t('Fonds insuffisants (5 000₽)', 'Insufficient funds (5,000₽)'), 'error'); return; }
      const agent = state.agents.find(a => a.id === btn.dataset.agentId);
      if (!agent) return;
      openSpritePicker(null, (newSprite) => {
        state.gang.money -= 5000;
        EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -5000, newTotal: state.gang.money });
        _topBar();
        agent.sprite = trainerSprite(newSprite);
        saveState(); renderAgentsTab();
        notify(_t(`Sprite de ${agent.name} mis à jour !`, `${agent.name}'s sprite updated!`), 'gold');
      });
    });
  });
}

// ── Agent org-chart ────────────────────────────────────────────────────────────
const RANK_CAPACITY = { grunt: 0, sergent: 2, lieutenant: 3, commandant: 4, elite: 5, general: 6 };
const RANK_LEVEL    = { grunt: 0, sergent: 1, lieutenant: 2, commandant: 3, elite: 4, general: 5 };

function renderAgentTree(container) {
  const RANK_COLOR = {
    grunt:      'var(--text-dim)',
    sergent:    '#7eb8f7',
    lieutenant: '#6ecf8a',
    commandant: '#f0a842',
    elite:      'var(--gold)',
    general:    '#e05c5c',
  };

  const sorted = [...state.agents].sort((a, b) => (RANK_LEVEL[b.title] ?? 0) - (RANK_LEVEL[a.title] ?? 0));
  const byRank = {};
  for (const a of sorted) {
    (byRank[a.title] = byRank[a.title] || []).push(a);
  }
  const rankOrder = ['general','elite','commandant','lieutenant','sergent','grunt'];
  const usedRanks = rankOrder.filter(r => byRank[r]?.length);

  const prisonBadge = (a) => a.resting
    ? `<div style="font-size:7px;color:var(--red);margin-top:2px;font-family:var(--font-pixel)">🔒 ${Math.max(0, Math.round(((a.restUntil || 0) - Date.now()) / 60000))}min</div>`
    : '';

  const agentNode = (a) => {
    const cap  = RANK_CAPACITY[a.title] || 0;
    const col  = RANK_COLOR[a.title]   || 'var(--text-dim)';
    const zone = a.assignedZone ? (ZONE_BY_ID[a.assignedZone]?.[state.lang === 'en' ? 'en' : 'fr'] || a.assignedZone) : '—';
    return `<div class="agent-tree-node" style="border-color:${col};background:var(--bg-panel)">
      <img src="${a.sprite}" style="width:32px;height:32px;image-rendering:pixelated" onerror="this.style.display='none'">
      <div>
        <div style="font-family:var(--font-pixel);font-size:7px;color:${col}">${_esc(getAgentRankLabel(a))}</div>
        <div style="font-size:9px;margin-top:1px">${_esc(a.name)}</div>
        <div style="font-size:8px;color:var(--text-dim);margin-top:1px">Lv.${a.level} · ${_esc(zone)}</div>
        ${cap > 0 ? `<div style="font-size:7px;color:var(--text-dim);margin-top:2px;font-family:var(--font-pixel)">⬇ ${cap} max</div>` : ''}
        ${prisonBadge(a)}
      </div>
    </div>`;
  };

  const bossNode = `<div class="agent-tree-node" style="border-color:var(--gold);background:rgba(255,204,90,.06)">
    ${state.gang.bossSprite ? `<img src="${trainerSprite(state.gang.bossSprite)}" style="width:36px;height:36px;image-rendering:pixelated">` : '<span style="font-size:26px">👤</span>'}
    <div>
      <div style="font-family:var(--font-pixel);font-size:7px;color:var(--gold)">BOSS</div>
      <div style="font-size:9px;margin-top:1px">${_esc(state.gang.bossName || 'Boss')}</div>
      <div style="font-size:8px;color:var(--text-dim);margin-top:1px">${getBossFullTitle()}</div>
    </div>
  </div>`;

  const tiers = [
    { label: 'Boss', color: 'var(--gold)', nodes: [bossNode] },
    ...usedRanks.map(r => ({
      label: getAgentRankLabel({ title: r }) + (byRank[r].length > 1 ? ` ×${byRank[r].length}` : ''),
      color: RANK_COLOR[r],
      nodes: byRank[r].map(agentNode),
    })),
  ];

  if (!state.agents.length) {
    container.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-dim);font-size:10px;font-family:var(--font-pixel)">${_t('Recrutez des agents pour construire votre organisation.', 'Recruit agents to build your organisation.')}</div>`;
    return;
  }

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;gap:4px;width:100%">
      ${tiers.map((tier, ti) => `
        ${ti > 0 ? '<div class="agent-tree-divider">▾</div>' : ''}
        <div style="display:flex;flex-direction:column;align-items:center;gap:6px;width:100%">
          <div style="font-family:var(--font-pixel);font-size:7px;color:${tier.color};padding:2px 10px;border:1px solid ${tier.color};border-radius:99px;white-space:nowrap">${_esc(tier.label)}</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;width:100%">
            ${tier.nodes.join('')}
          </div>
        </div>
      `).join('')}
    </div>
    <div style="margin-top:12px;font-size:8px;color:var(--text-dim);font-family:var(--font-pixel);opacity:.6;text-align:center">
      ${_t('Vue organisationnelle — l\'assignation hiérarchique n\'est pas encore mécanique.', 'Organisational view — hierarchical assignment is not yet mechanical.')}
    </div>`;
}

// ── Patch ciblé des valeurs dynamiques ─────────────────────────────────────────
function _patchAgentsTabDynamic() {
  if (globalThis.activeTab !== 'tabAgents') return;
  const grid = document.getElementById('agentsGrid');
  if (!grid) return;
  const state = globalThis.state;

  const counters = grid.querySelector('#agentBossCounters');
  if (counters) {
    counters.textContent =
      `${state.pokemons.length} Pokémon · ${state.agents.filter(a => !a.legacyLocked).length} ${_t('agents actifs', 'active agents')} · REP ${state.gang.reputation || 0}`;
  }

  for (const a of state.agents) {
    if (a.legacyLocked) continue;
    const card = grid.querySelector(`.agent-card-full[data-agent-id="${a.id}"]`);
    if (!card || card.dataset.rank !== (a.title || 'grunt')) { renderAgentsTab(); return; }

    const lvEl = card.querySelector('.agent-lv');
    if (lvEl) lvEl.textContent = `Lv.${a.level}`;
    const xpFill = card.querySelector('.agent-xp-fill');
    if (xpFill) xpFill.style.width = `${Math.min(100, (a.xp / (a.level * 30)) * 100)}%`;
    const energyRow = card.querySelector('.agent-energy-row');
    if (energyRow) energyRow.innerHTML = _agentEnergyRowHtml(a, getAgentTeamSlots(a));
  }
}

const AGENTS_TAB_EVENT_DEBOUNCE_MS = 400;
let _agentsPatchTimer = null;
let _agentsTabEventsRegistered = false;

function _registerAgentsTabEvents() {
  if (_agentsTabEventsRegistered) return;
  _agentsTabEventsRegistered = true;

  document.getElementById('agentsGrid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bail-agent]');
    if (!btn) return;
    globalThis.bailOutAgent?.(btn.dataset.bailAgent);
    renderAgentsTab();
  });

  const _patchIfActive = () => {
    if (deferSimulationUi('agents')) return;
    if (globalThis.activeTab !== 'tabAgents') return;
    clearTimeout(_agentsPatchTimer);
    _agentsPatchTimer = setTimeout(_patchAgentsTabDynamic, AGENTS_TAB_EVENT_DEBOUNCE_MS);
  };
  EventBus.on(EVENTS.COMBAT_WON,       _patchIfActive);
  EventBus.on(EVENTS.COMBAT_LOST,      _patchIfActive);
  EventBus.on(EVENTS.POKEMON_CAPTURED, _patchIfActive);
  EventBus.on(EVENTS.POKEMON_SOLD,     _patchIfActive);
}
_registerAgentsTabEvents();

Object.assign(globalThis, { renderAgentsTab, renderAgentTree });
export { renderAgentsTab, renderAgentTree };
