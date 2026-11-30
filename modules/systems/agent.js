// ════════════════════════════════════════════════════════════════
//  AGENT MODULE
//  Extracted from app.js
// ════════════════════════════════════════════════════════════════

import { resolveTrainerCombat } from './zoneCombat.js';
import { AUTO_COMBAT_VISUAL_MS, AGENT_PRISON_MS, AGENT_DEFEAT_XP_RATIO } from '../../data/gameplay-config-data.js';
import { EventBus, EVENTS } from '../core/eventBus.js';
import {
  deferSimulationUi,
  requestSimulationSave,
  resolveSimulationContext,
} from '../core/simulationContext.js';
import { isOnboardingFreeAgentPending } from './onboardingFlow.js';
import { teamSlotsForLevel } from './agentSlots.js';
import { esc as _esc } from '../core/escape.js';

// ── Convenience shims (progressive migration from globalThis.*) ─
const _notify     = (msg, type = '', category = null) => EventBus.emit(EVENTS.UI_NOTIFY, { msg, type, category });
const _dirty      = ()               => EventBus.emit(EVENTS.STATE_DIRTY);
const _topBar     = ()               => EventBus.emit(EVENTS.UI_TOPBAR_UPDATE);
const _save       = ()               => globalThis.saveState?.();
const _t          = (fr, en)         => (globalThis.state?.lang === 'en' ? en : fr);

// Background/silent agent flows (captures, raids, boss fights) build their
// own log/feed text and never went through zoneWindows.js's lang-aware
// zone-name ternary — they read ZONE_BY_ID[...].fr unconditionally, which
// silently showed French zone names to EN players.
function _localizedZoneName(zoneId) {
  const zone = ZONE_BY_ID?.[zoneId];
  if (!zone) return zoneId;
  return (globalThis.state?.lang === 'en' ? (zone.en || zone.fr) : zone.fr) || zoneId;
}
function _localizedBallName(ballKey) {
  const ball = globalThis.BALLS?.[ballKey];
  if (!ball) return ballKey;
  return (globalThis.state?.lang === 'en' ? (ball.en || ball.fr) : ball.fr) || ballKey;
}

// Met un Agent en « capture seule » : plus de combat ni de raid, il continue de capturer pendant
// qu'il s'améliore (ou que le joueur lui donne de meilleurs Pokémon). Proposé par le conseiller
// quand un Agent perd trop souvent ; le joueur peut tout réactiver depuis la carte de l'Agent.
function setAgentCaptureOnly(agentId, source = 'advisor') {
  const state = globalThis.state;
  const agent = state?.agents?.find(a => a.id === agentId);
  if (!agent) return false;
  const next = { autoCombat: false, autoRaid: false, autoCapture: true };
  for (const [flag, value] of Object.entries(next)) {
    if ((agent[flag] !== false) === value) continue;   // absent = activé (défaut)
    agent[flag] = value;
    EventBus.emit(EVENTS.AGENT_FLAG_CHANGED, { agentId: agent.id, flag, value, source });
  }
  _save();
  if (globalThis.activeTab === 'tabAgents') globalThis.renderAgentsTab?.();
  return true;
}

// ── Slots d'équipe par niveau ───────────────────────────────────────
// Table AGENT_SLOT_UNLOCK_LEVELS (data/game-config-data.js), logique dans
// agentSlots.js. Le grade ne change plus le nombre de slots : son avantage
// passe par le multiplicateur TITLE_BONUSES.
function getAgentTeamSlots(agent) {
  return teamSlotsForLevel(agent?.level);
}

// Courbe d'accès aux agents (coût pour recruter le (n+1)ième agent) :
//   Agent 1  :      5 000₽
//   Agent 2  :     15 000₽  ← était 50 000₽ : mur pour le joueur sortant de
//                              l'onboarding V2 (transfuge gratuit + 5 500₽ en
//                              poche, cf. issue #59)
//   Agent 3  :    100 000₽
//   Agent 4  :    250 000₽
//   Agent 5  :    500 000₽
//   Agent 6  :  1 000 000₽
//   Agent 7  :  2 000 000₽
//   Agent 8  :  3 000 000₽  ← palier +1M jusqu'à 10M
//   …
//   Agent 15 : 10 000 000₽  ← palier +10M au-delà
//   Agent 16 : 20 000 000₽
//   …
function _agentCostAtIndex(n) {
  const FIXED = [5_000, 15_000, 100_000, 250_000, 500_000, 1_000_000, 2_000_000];
  if (n < FIXED.length) return FIXED[n];
  const steps   = n - 7;
  const linearM = 3 + steps;
  if (linearM <= 10) return linearM * 1_000_000;
  const stepsPast = linearM - 10;
  return (10 + stepsPast * 10) * 1_000_000;
}

function getAgentRecruitCost() {
  return _agentCostAtIndex(globalThis.state.agents.length);
}

function rollNewAgent() {
  const AGENT_NAMES_M    = globalThis.AGENT_NAMES_M;
  const AGENT_NAMES_F    = globalThis.AGENT_NAMES_F;
  const AGENT_SPRITES    = globalThis.AGENT_SPRITES;
  const AGENT_PERSONALITIES = globalThis.AGENT_PERSONALITIES;
  const isFemale = Math.random() < 0.5;
  const name   = globalThis.pick(isFemale ? AGENT_NAMES_F : AGENT_NAMES_M);
  const sprite = globalThis.pick(AGENT_SPRITES);
  const personality = [];
  const pool = [...AGENT_PERSONALITIES];
  for (let i = 0; i < 2; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    personality.push(pool.splice(idx, 1)[0]);
  }

  return {
    id:            `ag-${globalThis.uid()}`,
    name,
    sprite:        globalThis.trainerSprite(sprite),
    spriteKey:     sprite,
    title:         'grunt',
    level:         1,
    xp:            0,
    combatsWon:    0,
    combatsLost:   0,
    ball: 'pokeball', // skin cosmétique — pas d'effet mécanique
    behavior:      'all',
    personality,
    team:          [],
    assignedZone:  null,
    // Un agent frais ne se bat pas et ne raide pas tant que le joueur ne l'a
    // pas décidé : il ramène des captures, c'est tout. Ces drapeaux étaient
    // simplement absents, et tout le code les lit en `!== false` — un agent
    // recruté partait donc au combat sans qu'on le lui ait demandé, ce qui
    // contredisait le transfuge quand il réclame ensuite qu'on active son
    // option de combat. Les agents des saves existantes gardent leur
    // comportement (undefined y reste traité comme actif) : on ne désarme
    // personne rétroactivement.
    autoCombat:    false,
    autoRaid:      false,
    autoCapture:   true,
    notifyCaptures: true,
    legacyLocked:  false,
    energy:        10,
    maxEnergy:     10,
    resting:       false,
    restUntil:     null,
    lastEnergyReset: 0,
    eggStats: {
      hatched: 0,
      lastHatchedAt: null,
    },
  };
}

function recruitAgent(agentData, { source = 'paid', cost = 0 } = {}) {
  const state = globalThis.state;
  if (!agentData?.id || state.agents.some(agent => agent.id === agentData.id)) return false;
  state.agents.push(agentData); _dirty();
  globalThis.addLog(globalThis.t('recruit_agent') + ': ' + agentData.name);
  _save();
  EventBus.emit(EVENTS.AGENT_RECRUITED, { agentId: agentData.id, source, cost });
  return true;
}

function openAgentRecruitModal(onAfterRecruit, options = {}) {
  const state = globalThis.state;
  const SFX   = globalThis.SFX;
  const onboardingRecruit = isOnboardingFreeAgentPending(state);
  const source = options.source || (onboardingRecruit ? 'onboarding' : 'paid');
  const cost  = Number.isFinite(options.cost)
    ? Math.max(0, options.cost)
    : (onboardingRecruit ? 0 : getAgentRecruitCost());

  if (document.getElementById('agentRecruitModal')) return false;

  if ((state.gang?.money || 0) < cost) {
    _notify(_t(`Fonds insuffisants (${cost.toLocaleString()}₽ requis)`, `Insufficient funds (${cost.toLocaleString()}₽ required)`), 'error');
    SFX?.play('error');
    return false;
  }

  const candidates = [rollNewAgent(), rollNewAgent(), rollNewAgent()];

  const cardsHtml = candidates.map((ag, i) => `
    <div class="recruit-card" data-idx="${i}" style="
      flex:1;min-width:140px;max-width:190px;
      background:var(--bg-card);border:2px solid var(--gold-dim);
      border-radius:var(--radius);padding:12px 10px;
      display:flex;flex-direction:column;align-items:center;gap:8px;
      cursor:pointer;transition:border-color .15s,box-shadow .15s">
      <img src="${ag.sprite}" style="width:48px;height:48px;image-rendering:pixelated">
      <div style="font-family:var(--font-pixel);font-size:10px;color:var(--text);text-align:center">${_esc(ag.name)}</div>
      <div style="font-size:8px;color:var(--text-dim);text-align:center">${ag.personality.map(p => globalThis.state?.lang === 'en' ? (p.en || p.fr || p) : (p.fr || p)).join(' · ')}</div>
      <div style="font-size:8px;color:var(--text-dim);opacity:.7;font-family:var(--font-pixel);text-align:center">Lv.1 · Grunt</div>
      <button class="recruit-pick-btn" data-idx="${i}" style="
        margin-top:4px;font-family:var(--font-pixel);font-size:8px;
        padding:5px 14px;background:var(--bg);border:1px solid var(--gold-dim);
        border-radius:var(--radius-sm);color:var(--gold);cursor:pointer;width:100%">
        ${_t('Recruter', 'Recruit')}
      </button>
    </div>`).join('');

  const modal = document.createElement('div');
  modal.id = 'agentRecruitModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;z-index:9999';
  modal.innerHTML = `
    <div style="background:var(--bg-panel);border:2px solid var(--gold-dim);border-radius:var(--radius);padding:20px;max-width:640px;width:96%;display:flex;flex-direction:column;gap:14px">
      <div style="text-align:center">
        <div style="font-family:var(--font-pixel);font-size:11px;color:var(--gold);letter-spacing:1px">${_t('RECRUTEMENT', 'RECRUITMENT')}</div>
        <div style="font-size:8px;color:var(--text-dim);margin-top:4px">
          ${_t(`Agent ${state.agents.length + 1} — Coût :`, `Agent ${state.agents.length + 1} — Cost:`)} <span style="color:var(--gold);font-family:var(--font-pixel)">${cost.toLocaleString()}₽</span>
        </div>
      </div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">${cardsHtml}</div>
      <div style="text-align:center">
        <button id="recruitCancelBtn" style="font-family:var(--font-pixel);font-size:8px;padding:6px 16px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-dim);cursor:pointer">${_t('Annuler', 'Cancel')}</button>
      </div>
    </div>`;
  document.body.appendChild(modal);

  modal.querySelectorAll('.recruit-card').forEach(card => {
    card.addEventListener('mouseenter', () => { card.style.borderColor = 'var(--gold)'; card.style.boxShadow = '0 0 10px rgba(255,200,0,.2)'; });
    card.addEventListener('mouseleave', () => { card.style.borderColor = 'var(--gold-dim)'; card.style.boxShadow = ''; });
  });

  modal.querySelectorAll('.recruit-pick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx);
      // Revérifier : la modale reste ouverte pendant que le jeu tourne en
      // arrière-plan (raid hostile, etc.) — le solde a pu baisser depuis
      // le check initial à l'ouverture.
      if ((state.gang?.money || 0) < cost) {
        _notify(_t(`Fonds insuffisants (${cost.toLocaleString()}₽ requis)`, `Insufficient funds (${cost.toLocaleString()}₽ required)`), 'error');
        modal.remove();
        return;
      }
      if (cost > 0) {
        state.gang.money -= cost;
        EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -cost, newTotal: state.gang.money });
      }
      recruitAgent(candidates[idx], { source, cost });
      _notify(_t(`${candidates[idx].name} rejoint votre organisation !`, `${candidates[idx].name} joined your organization!`), 'gold');
      _topBar();
      modal.remove();
      onAfterRecruit?.();
    });
  });

  modal.querySelector('#recruitCancelBtn').addEventListener('click', () => modal.remove());
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  return true;
}

function assignAgentToZone(agentId, zoneId, { source = 'ui' } = {}) {
  const state = globalThis.state;
  const agent = state.agents.find(a => a.id === agentId);
  if (!agent) return false;

  // ── Hard cap : 1 agent par zone ──────────────────────────────
  if (zoneId) {
    const occupant = state.agents.find(a => a.id !== agentId && a.assignedZone === zoneId);
    if (occupant) {
      _notify(_t(`${occupant.name} est déjà assigné à cette zone.`, `${occupant.name} is already assigned to this zone.`), 'error');
      return false;
    }
  }

  const previousZoneId = agent.assignedZone || null;
  if (previousZoneId === (zoneId || null)) return true;

  // Retirer l'agent de son ancienne zone
  if (agent.assignedZone) {
    const oldZ = state.zones[agent.assignedZone];
    if (oldZ) {
      oldZ.assignedAgents = oldZ.assignedAgents.filter(id => id !== agentId);
    }
  }

  agent.assignedZone = zoneId;
  if (zoneId) {
    const z = globalThis.initZone(zoneId);
    if (!z.assignedAgents.includes(agentId)) {
      z.assignedAgents.push(agentId);
    }
  }
  _save();
  EventBus.emit(EVENTS.AGENT_ASSIGNED, {
    agentId, zoneId: zoneId || null, previousZoneId, source,
  });
  globalThis.syncActiveZones?.();
  return true;
}

// ── Auto-sell on agent capture ────────────────────────────────────
function _autoSellCaptured(pokemon, context = {}) {
  context = resolveSimulationContext(context);
  const state = globalThis.state;
  const kept = () => ({ sold: false, salePrice: 0 });
  if (!state.purchases?.autoSellAgent) return kept();
  if (state.purchases?.autoSellAgentEnabled === false) return kept();
  if (pokemon.favorite) return kept();
  const protected_ = state.settings?.protectedSpecies || [];
  if (protected_.includes(pokemon.species_en)) return kept();
  if (pokemon.shiny && !state.pokedex?.[pokemon.species_en]?.shinyUnprotected) return kept();
  const cfg = state.settings?.autoSellAgent;
  if (!cfg) return kept();
  if (cfg.mode === 'by_potential') {
    const targets = cfg.potentials || [];
    if (!targets.includes(pokemon.potential)) return kept();
  }
  const idx = state.pokemons.findIndex(p => p.id === pokemon.id);
  if (idx === -1) return kept();
  const price = globalThis.calculatePrice(pokemon);
  state.pokemons.splice(idx, 1); _dirty();
  state.gang.money += price;
  state.stats.totalSold++;
  state.stats.totalMoneyEarned += price;
  EventBus.emit(EVENTS.MONEY_CHANGED, { delta: price, newTotal: state.gang.money });
  EventBus.emit(EVENTS.POKEMON_SOLD, { pokemonIds: [pokemon.id], totalPrice: price });
  if (!state.stats.mostExpensiveSold || price > (state.stats.mostExpensiveSold.price || 0)) {
    state.stats.mostExpensiveSold = { name: globalThis.speciesName(pokemon.species_en), price };
  }
  if (!context.silent) globalThis.addLog(`[Auto-vente] ${globalThis.speciesName(pokemon.species_en)} → ${price}₽`);
  return { sold: true, salePrice: price };
}

// XP variable selon la rareté du Pokémon capturé
const RARITY_XP = { common: 3, uncommon: 5, rare: 8, very_rare: 15, legendary: 20 };
function captureXP(species_en, potential, shiny) {
  const sp = SPECIES_BY_EN[species_en];
  const base = RARITY_XP[sp?.rarity] ?? 3;
  return base + Math.max(0, (potential || 1) - 1) * 2 + (shiny ? 10 : 0);
}

function grantAgentXP(agent, amount, context = {}) {
  if (agent.legacyLocked) return;
  agent.xp += amount;
  const prevLevel = agent.level;
  const needed = () => agent.level * 30;
  while (agent.xp >= needed() && agent.level < 100) {
    agent.xp -= needed();
    agent.level++;
  }
  if (agent.level > prevLevel) {
    if (!context.silent) _notify(`📈 ${agent.name} Lv.${agent.level} !`, 'gold');
    if (context.collecting) {
      globalThis.OfflineReport?.pushLevelUp?.({ name: agent.name, fromLvl: prevLevel, toLvl: agent.level, agent: true });
    }
    // Nouveau slot d'équipe : l'annoncer (et rafraîchir la carte) pour que le joueur
    // sache qu'il peut équiper un Pokémon de plus — c'était invisible avant.
    if (teamSlotsForLevel(agent.level) > teamSlotsForLevel(prevLevel)) {
      if (!context.silent) {
        _notify(_t(`🔓 ${agent.name} : slot d'équipe n°${teamSlotsForLevel(agent.level)} débloqué !`, `🔓 ${agent.name}: team slot ${teamSlotsForLevel(agent.level)} unlocked!`), 'gold');
      }
      if (!deferSimulationUi('agents', context) && globalThis.activeTab === 'tabAgents') globalThis.renderAgentsTab?.();
    }
    checkPromotion(agent, context);
  }
}

// Retourne le label d'affichage du grade d'un agent
function getAgentRankLabel(agent) {
  const AGENT_RANK_LABELS = globalThis.AGENT_RANK_LABELS;
  const state = globalThis.state;
  const def = AGENT_RANK_LABELS?.[agent.title];
  if (!def) return agent.title;
  const base = state.lang === 'fr' ? def.fr : def.en;
  if (agent.title === 'elite' || agent.title === 'general') {
    return `${base} ${state.gang?.name || ''}`.trim();
  }
  return base;
}

// Vérifie et applique la promotion de grade pour un agent.
// Chaîne : grunt → sergent (25) → lieutenant (50) → commandant (75) → élite/général (100)
function checkPromotion(agent, context = {}) {
  const RANK_CHAIN        = globalThis.RANK_CHAIN;
  const TITLE_REQUIREMENTS = globalThis.TITLE_REQUIREMENTS;
  const AGENT_RANK_LABELS  = globalThis.AGENT_RANK_LABELS;
  const state = globalThis.state;

  const steps = [
    { from: 'grunt',      to: 'sergent',    level: TITLE_REQUIREMENTS.sergent.level },
    { from: 'sergent',    to: 'lieutenant', level: TITLE_REQUIREMENTS.lieutenant.level },
    { from: 'lieutenant', to: 'commandant', level: TITLE_REQUIREMENTS.commandant.level },
  ];

  let promoted = false;
  for (const step of steps) {
    if (agent.title === step.from && agent.level >= step.level) {
      agent.title = step.to;
      const rank = AGENT_RANK_LABELS?.[step.to];
      const label = globalThis.state?.lang === 'en' ? (rank?.en || rank?.fr || step.to) : (rank?.fr || step.to);
      if (!context.silent) {
        _notify(_t(`🏅 ${agent.name} promu ${label} !`, `🏅 ${agent.name} promoted to ${label}!`), 'gold');
        globalThis.addLog(_t(`${agent.name} — promotion : ${label}`, `${agent.name} — promotion: ${label}`));
      }
      if (context.collecting) globalThis.OfflineReport?.pushAgentEvent?.({ kind: 'promotion', name: agent.name, title: label });
      promoted = true;
    }
  }

  if (agent.title === 'commandant' && agent.level >= 100) {
    if (!state.stats) state.stats = {};
    const eliteCount = state.stats.agentsEliteCount || 0;
    const gangName   = state.gang?.name || '';
    if (eliteCount < 4) {
      agent.title = 'elite';
      state.stats.agentsEliteCount = eliteCount + 1;
      if (!context.silent) {
        _notify(_t(`★★ ${agent.name} est désormais Élite ${gangName} ! ★★`, `★★ ${agent.name} is now ${gangName} Elite! ★★`), 'gold');
        globalThis.addLog(_t(`${agent.name} — grade ÉLITE ${gangName} obtenu !`, `${agent.name} — ${gangName} ELITE rank earned!`));
      }
    } else {
      agent.title = 'general';
      if (!context.silent) {
        _notify(_t(`★ ${agent.name} est désormais Général ${gangName} !`, `★ ${agent.name} is now ${gangName} General!`), 'gold');
        globalThis.addLog(_t(`${agent.name} — grade GÉNÉRAL ${gangName} obtenu !`, `${agent.name} — ${gangName} GENERAL rank earned!`));
      }
    }
    promoted = true;
  }

  if (promoted && !deferSimulationUi('agents', context)) {
    if (globalThis.activeTab === 'tabAgents') globalThis.renderAgentsTab?.();
    if (globalThis.activeTab === 'tabGang')   globalThis.renderGangTab?.();
  }
}

// Type-coverage multiplier
function _typeCoverageMult(playerPks, enemyPks) {
  const getEff = globalThis.getTypeEffectiveness;
  if (!getEff || typeof MOVES_DATA === 'undefined') return 1;
  const enemyTypes = enemyPks.flatMap(ep => SPECIES_BY_EN[ep.species_en]?.types || ['Normal']);
  if (enemyTypes.length === 0) return 1;
  let total = 0, count = 0;
  for (const pk of playerPks) {
    const sp = SPECIES_BY_EN[pk.species_en];
    const dmgMoves = (pk.moves || []).filter(m => (MOVES_DATA[m]?.basePower || 0) > 0);
    if (dmgMoves.length === 0) { total += 1; count++; continue; }
    let best = 0;
    for (const m of dmgMoves) {
      const mType  = MOVES_DATA[m].type;
      const stab   = (sp?.types || []).includes(mType) ? 1.5 : 1;
      const avgEff = enemyTypes.reduce((s, et) => s + getEff(mType, [et]), 0) / enemyTypes.length;
      const mult   = avgEff * stab;
      if (mult > best) best = mult;
    }
    total += best;
    count++;
  }
  const raw = count > 0 ? total / count : 1;
  return Math.min(1.4, Math.max(0.7, raw));
}

// Puissance de combat d'un agent.
// Formula : sum(pokemonPower sur slots actifs) × rankMult
// Le niveau de l'agent n'entre plus en compte directement :
// il se reflète via l'évolution de son équipe Pokémon et son rang.
function getAgentCombatPower(agent) {
  const state = globalThis.state;
  const rankMult = globalThis.TITLE_BONUSES?.[agent.title] ?? 1.0;
  const slots = getAgentTeamSlots(agent);
  let teamPower = 0;
  for (const pkId of (agent.team || []).slice(0, slots)) {
    const p = globalThis.pokemonById?.(pkId) ?? state.pokemons.find(pk => pk.id === pkId);
    if (p) teamPower += globalThis.getPokemonPower(p);
  }
  return Math.round(teamPower * rankMult);
}

function _zoneCombatAgents(zoneId, { isRaid = false, preferredAgent = null } = {}) {
  const state = globalThis.state;
  const preferredId = preferredAgent?.id ?? null;
  return [...(state.agents || [])]
    .filter(agent => agent.assignedZone === zoneId)
    .filter(agent => !agent.resting)
    .filter(agent => isRaid ? agent.autoRaid !== false : agent.autoCombat !== false)
    .sort((a, b) => {
      if (a.id === preferredId) return -1;
      if (b.id === preferredId) return 1;
      return getAgentCombatPower(b) - getAgentCombatPower(a);
    })
    .slice(0, 3);
}

// Assemble les IDs Pokémon pour un combat d'agents dans une zone.
// Le boss n'est ajouté que s'il est physiquement dans la zone (state.gang.bossZone).
function _combatTeamIdsForAgents(agentIds = [], zoneId = null) {
  const state = globalThis.state;
  const ids = [];
  const bossInZone = zoneId && state.gang?.bossZone === zoneId;
  if (bossInZone) {
    for (const id of state.gang?.bossTeam || []) {
      if (id) ids.push(id);
    }
  }
  for (const agentId of agentIds) {
    const agent = globalThis.agentById?.(agentId) ?? state.agents.find(a => a.id === agentId);
    if (!agent) continue;
    const slots = getAgentTeamSlots(agent);
    for (const id of (agent.team || []).slice(0, slots)) {
      if (id) ids.push(id);
    }
  }
  return [...new Set(ids)].filter(id => state.pokemons.some(pokemon => pokemon.id === id));
}

function _trainerCombatLogLines(result, mainAgentName, trainerName, reward, repGain) {
  const bossName = globalThis.state?.gang?.bossName || 'Boss';
  const bossContrib = (result.bossTeamPower ?? 0) > 0;
  const agentNames = (result.attackers || []).map(a => a.name);
  const allParties = [...(bossContrib ? [bossName] : []), ...agentNames];
  const allies = allParties.length ? allParties.join(' + ') : bossName;
  const lines = [
    `${allies} vs ${trainerName} — ⚡${Math.round(result.attackerPower ?? 0)} / 🛡${Math.round(result.defenderPower ?? 0)}`,
    result.attackerWin
      ? _t(`Victoire ! +${reward}₽ +${repGain}rep`, `Victory! +${reward}₽ +${repGain} rep`)
      : _t(`Défaite contre ${trainerName}.`, `Defeat against ${trainerName}.`),
  ];
  return lines;
}

function _applyResolvedAgentCombat(zoneId, spawnObj, combatAgents, result, context = {}) {
  context = resolveSimulationContext(context);
  const state = globalThis.state;
  const agentIds   = combatAgents.map(agent => agent.id);
  const teamIds    = _combatTeamIdsForAgents(agentIds, zoneId);
  const trainerData = { ...spawnObj, zoneId, combatMode: 'agent', initiatedBy: 'agent' };
  const trainer    = trainerData.trainer || {};
  const rewardRange = trainer.reward || [10, 50];
  const reward     = result.attackerWin
    ? Math.min(globalThis.MAX_COMBAT_REWARD, globalThis.randInt(rewardRange[0], rewardRange[1]))
    : 0;
  const repGain    = globalThis.getCombatRepGain(trainerData.trainerKey || trainerData.trainer?.sprite, result.attackerWin, trainerData.initiatedBy);
  const mainAgent  = combatAgents[0];
  const trainerName = trainer.fr || trainer.en || trainerData.trainerKey || 'dresseur';
  const winXp      = Math.round((10 + (trainer.diff || 1) * 5) * 0.75);

  // Tier auto-résolu pour les combats agents en background (sans UI)
  const _bgTier = globalThis._getDifficultyTier?.(result.attackerPower, result.defenderPower);
  globalThis.applyCombatResult({ win: result.attackerWin, reward, repGain, tier: _bgTier }, teamIds, trainerData, context);

  const _collecting = context.collecting;

  if (result.attackerWin) {
    const zoneState = state.zones[zoneId];
    if (zoneState) zoneState.combatsWon = (zoneState.combatsWon || 0) + 1;
    globalThis.checkZoneTierUnlock?.(zoneId, { silent: !!context.silent });
    globalThis.addZoneXP?.(zoneId, 'combat_win', { silent: !!context.silent }); // XP de zone v2
    for (const agent of combatAgents) {
      agent.combatsWon = (agent.combatsWon || 0) + 1;
      grantAgentXP(agent, winXp, context);
    }
    if (_collecting) {
      globalThis.OfflineReport.pushCombat(true, reward);
    } else if (mainAgent?.notifyCaptures !== false) {
      _notify(`⚔️ ${mainAgent.name} +${reward}₽ +${repGain}rep`, 'success', 'combat');
    }
    if (!_collecting) globalThis.addLog(globalThis.t('agent_win', { agent: mainAgent?.name || 'Agent' }));
  } else {
    // Pas de pénalité XP/niveau : un compteur pour repérer un agent qui encaisse trop
    // (cf. le conseil "équipe-le mieux" dans sessionObjectives.js) et une XP de
    // consolation, pour qu'une recrue qui perd progresse quand même vers ses slots.
    const consolationXp = Math.max(1, Math.round(winXp * AGENT_DEFEAT_XP_RATIO));
    for (const agent of combatAgents) {
      agent.combatsLost = (agent.combatsLost || 0) + 1;
      grantAgentXP(agent, consolationXp, context);
    }
    if (_collecting) {
      globalThis.OfflineReport.pushCombat(false, 0);
    } else if (mainAgent?.notifyCaptures !== false) {
      _notify(_t(`💀 ${mainAgent?.name || 'Agent'} — défaite`, `💀 ${mainAgent?.name || 'Agent'} — defeat`), 'error', 'combat');
    }
    if (!_collecting) globalThis.addLog(globalThis.t('agent_lose', { agent: mainAgent?.name || 'Agent' }));
  }

  // ── Popup mini-combat — si le joueur ne regarde pas cette zone ────────────
  // Zone fermée (agent seul) = "background" ; zone ouverte mais onglet Zones
  // pas actif = "unfocused". Chaque cas est activable indépendamment via les
  // réglages (state.settings.miniCombatNotify{Background,Unfocused}).
  if (!_collecting) {
    const isOpenZone    = globalThis.openZones?.has(zoneId);
    const onZonesTab    = globalThis.activeTab === 'tabZones';
    const wasBackground = !isOpenZone && state.settings?.miniCombatNotifyBackground !== false;
    const wasUnfocused  = isOpenZone && !onZonesTab && state.settings?.miniCombatNotifyUnfocused !== false;
    if (wasBackground || wasUnfocused) {
      globalThis.showMiniCombatPopup?.({
        win: result.attackerWin,
        zoneId,
        trainerKey: trainerData.trainerKey,
        trainerName,
        agentSprite: mainAgent?.sprite,
        reward,
        repGain,
      });
    }
  }

  if (!_collecting) globalThis.addBattleLogEntry?.({
    ts: Date.now(),
    zoneName: `[BG] ${mainAgent?.name || 'Agent'} — ${_localizedZoneName(zoneId)}`,
    win: result.attackerWin,
    reward,
    repGain,
    lines: _trainerCombatLogLines(result, mainAgent?.name || 'Agent', trainerName, reward, repGain),
    trainerKey: trainerData.trainerKey,
    isAgent: true,
  });

  requestSimulationSave(_save, context);
  return { reward, repGain };
}

// ── Énergie agent ─────────────────────────────────────────────────
function _tickAgentEnergy(agent, context = {}) {
  if (!agent.resting) return;
  if (Date.now() >= (agent.restUntil || 0)) {
    agent.resting = false;
    agent.restUntil = null;
    agent.energy = 5; // retour à 5, pas full
    if (!context.silent) _notify(_t(`${agent.name} est sorti de prison et reprend du service.`, `${agent.name} left prison and is back on duty.`), 'success');
  }
}

// ── Coût de rachat (bail) ────────────────────────────────────────
// Linéaire au niveau de l'agent (1-100) : Lv.1→200₽, Lv.25→5 000₽,
// Lv.50→10 000₽, Lv.100→20 000₽ — reste petit devant le coût de recrutement
// d'un nouvel agent, même pour un agent haut niveau.
function getAgentBailCost(agent) {
  return Math.round(200 * (agent?.level || 1));
}

// Rachète immédiatement un agent en prison contre des pokédollars.
function bailOutAgent(agentId) {
  const state = globalThis.state;
  const agent = state.agents.find(a => a.id === agentId);
  if (!agent || !agent.resting) return false;
  // Le tick périodique qui remet resting à false (_tickAgentEnergy) ne
  // s'exécute que pour les agents sur une zone active — un agent sur une
  // zone en arrière-plan à faible spawnRate peut donc rester "resting" en
  // mémoire bien après l'écoulement réel de sa peine. Sans ce contrôle, le
  // joueur paierait pour une caution déjà purgée.
  if (Date.now() >= (agent.restUntil || 0)) {
    agent.resting = false;
    agent.restUntil = null;
    agent.energy = 5;
    _save();
    return true;
  }
  const cost = getAgentBailCost(agent);
  if ((state.gang.money || 0) < cost) {
    _notify(_t(`Pas assez d'argent pour payer la caution (${cost.toLocaleString()}₽).`, `Not enough money to pay bail (${cost.toLocaleString()}₽).`), 'error');
    return false;
  }
  state.gang.money -= cost;
  agent.resting = false;
  agent.restUntil = null;
  agent.energy = 5; // même valeur que la sortie naturelle — payer accélère, ne soigne pas plus
  _notify(_t(`${agent.name} est sorti de prison contre ${cost.toLocaleString()}₽.`, `${agent.name} was released from prison for ${cost.toLocaleString()}₽.`), 'gold');
  _save();
  return true;
}

// ── Résolution background d'un spawn pour une zone fermée ────────
function resolveBackgroundSpawnForZone(zoneId, context = {}) {
  context = resolveSimulationContext(context);
  const state = globalThis.state;
  if (!state.settings.autoCombat) return false;

  const zone = ZONE_BY_ID[zoneId];
  if (!zone || zone.spawnRate === 0) return false;

  const allAgents = state.agents.filter(a => a.assignedZone === zoneId);
  if (allAgents.length === 0) return false;

  // Tick énergie + filtre agents en repos
  for (const agent of allAgents) { _tickAgentEnergy(agent, context); }
  const agents = allAgents.filter(a => !a.resting);
  if (agents.length === 0) return false;

  const zState = state.zones[zoneId] || {};

  const entry = globalThis.spawnInZone(zoneId);
  if (!entry) return false;

  let changed = false;

  // ── Pokémon ──────────────────────────────────────────────────
  if (entry.type === 'pokemon') {
    const capAgents = agents.filter(a => a.autoCapture !== false);
    // Pas d'agent en mode capture sur cette zone → skip silencieux
    if (capAgents.length === 0) return false;
    const capturer = capAgents[0];

    const visualBall = capturer.ball || 'pokeball'; // skin cosmétique de l'agent
    const pokemon = globalThis.makePokemon(entry.species_en, zoneId, visualBall, entry.spawnCtx || {});
    if (!pokemon) return false;

    // Crit de capture basé sur le niveau de l'agent
    const isCrit = Math.random() < capturer.level / 200;
    if (isCrit) {
      pokemon.potential = Math.min(5, (pokemon.potential || 1) + 1);
    }

    state.pokemons.push(pokemon); _dirty();
    EventBus.emit(EVENTS.POKEMON_CAPTURED, { pokemon, zoneId: state.zoneFocus, agentId: capturer?.id, source: 'background' });
    state.stats.totalCaught++;
    capturer.captureCount = (capturer.captureCount || 0) + 1;
    // XP de zone v2
    const _rarity = SPECIES_BY_EN?.[pokemon.species_en]?.rarity || 'common';
    globalThis.addZoneXP?.(capturer.assignedZone, `capture_${_rarity}`, { silent: !!context.silent });
    const sale = _autoSellCaptured(pokemon, context);
    const _isNewDexEntry = !state.pokedex[pokemon.species_en];
    globalThis.registerPokedexCapture(state, pokemon);
    if (_isNewDexEntry) state.stats.dexCaught = (state.stats.dexCaught || 0) + 1;
    if (pokemon.shiny) state.stats.shinyCaught++;
    globalThis._unlockFabricBg?.(pokemon.dex, pokemon.shiny);
    grantAgentXP(capturer, captureXP(entry.species_en, pokemon.potential, pokemon.shiny), context);

    const name    = globalThis.speciesName(pokemon.species_en);
    const stars   = '★'.repeat(pokemon.potential) + '☆'.repeat(5 - pokemon.potential);
    const rarity  = SPECIES_BY_EN[pokemon.species_en]?.rarity;
    const zoneName = _localizedZoneName(zoneId);
    const ballName = _localizedBallName(visualBall);

    // Pendant le catchup offline : accumuler dans le rapport, pas de notif individuelle
    const _collecting = context.collecting;
    if (_collecting) {
      globalThis.OfflineReport.pushCapture({
        species_en: pokemon.species_en,
        shiny:      pokemon.shiny,
        potential:  pokemon.potential,
        rarity,
        byAgent:    capturer.name,
        sold:       sale.sold,
        salePrice:  sale.salePrice,
      });
    } else if (pokemon.shiny) {
      _notify(`✨ ${capturer.name} — SHINY ! ${name} ${stars} ✨`, 'gold', 'capture');
      setTimeout(() => globalThis.showShinyPopup?.(pokemon.species_en), 200);
    } else if (rarity === 'legendary') {
      _notify(_t(`🏆 ${capturer.name} — LÉGENDAIRE ! ${name} ${stars}`, `🏆 ${capturer.name} — LEGENDARY! ${name} ${stars}`), 'gold', 'capture');
    } else if (rarity === 'very_rare') {
      _notify(_t(`⭐ ${capturer.name} — Très rare ! ${name} ${stars}`, `⭐ ${capturer.name} — Very rare! ${name} ${stars}`), 'gold', 'capture');
    }
    if (!_collecting) globalThis.addLog(globalThis.t('agent_catch', { agent: capturer.name, pokemon: name }));
    if (!_collecting) globalThis.pushFeedEvent?.({
      category: 'capture',
      title:    `${name}${pokemon.shiny ? ' ✨' : ''} — ${stars}`,
      detail:   `${capturer.name} · ${zoneName} · ${ballName}`,
      win: true,
      species_en: pokemon.species_en,
      level:      pokemon.level,
      potential:  pokemon.potential,
      shiny:      pokemon.shiny,
      byAgent:    capturer.name,
      zone:       zoneName,
      ball:       ballName,
    });
    changed = true;

  // ── Dresseur / Raid ──────────────────────────────────────────
  } else if (entry.type === 'trainer' || entry.type === 'raid') {
    const isRaid = entry.type === 'raid';
    const combatAgents = _zoneCombatAgents(zoneId, { isRaid });
    if (combatAgents.length === 0) return false;
    const result = resolveTrainerCombat({ ...entry, zoneId }, combatAgents.map(agent => agent.id));
    _applyResolvedAgentCombat(zoneId, entry, combatAgents, result, context);

    // ── Énergie agent sur défaite ────────────────────────────────
    const mainAgent = combatAgents[0];
    if (!result.attackerWin) {
      const tier = zone?.tier || 1;
      const energyCost = tier >= 4 ? 3 : 2;
      if (mainAgent) {
        mainAgent.energy = Math.max(0, (mainAgent.energy ?? 10) - energyCost);
        if (mainAgent.energy === 0) {
          mainAgent.resting = true;
          mainAgent.restUntil = Date.now() + AGENT_PRISON_MS;
          if (!context.silent) _notify(_t(`${mainAgent.name} est épuisé — en prison 1h (rachat possible).`, `${mainAgent.name} is exhausted — imprisoned for 1 hour (bail available).`), 'error');
          if (context.collecting) globalThis.OfflineReport?.pushAgentEvent?.({ kind: 'exhausted', name: mainAgent.name });
          if (!context.silent) globalThis.pushFeedEvent?.({
            category:'zone',
            title:_t(`${mainAgent.name} KO — en prison`, `${mainAgent.name} KO — imprisoned`),
            detail:_t(`Zone ${zoneId} · rachetable, ou sort seul dans 1h à 50% d'énergie`, `Zone ${zoneId} · bail available, or released in 1 hour at 50% energy`),
            win:false,
          });
        }
      }
    }

    changed = true;

  // ── Coffre ───────────────────────────────────────────────────
  } else if (entry.type === 'chest') {
    state.stats.chestsOpened = (state.stats.chestsOpened || 0) + 1;
    const loot      = globalThis.rollChestLoot(zoneId, true, context);
    const mainAgent = agents[0];
    const _collecting = context.collecting;
    if (_collecting) {
      globalThis.OfflineReport.pushChest();
      // loot.delta peut contenir { money, items } selon rollChestLoot
      if (loot?.delta?.money)  globalThis.OfflineReport.pushMoney(loot.delta.money, 'chest');
      if (loot?.delta?.items)  globalThis.OfflineReport.pushItems(loot.delta.items);
      if (loot?.delta?.capture) {
        const chestPokemon = loot.delta.capture;
        globalThis.OfflineReport.pushCapture({
          species_en: chestPokemon.species_en,
          shiny: chestPokemon.shiny,
          potential: chestPokemon.potential,
          rarity: SPECIES_BY_EN[chestPokemon.species_en]?.rarity,
          byAgent: mainAgent?.name || '',
          sold: false,
          salePrice: 0,
        });
      }
    } else if (mainAgent?.notifyCaptures !== false) {
      _notify(`📦 ${mainAgent.name} — ${loot.msg}`, loot.type);
    }
    changed = true;

  // ── Événement spécial — ignoré en background ──────────────────
  } else if (entry.type === 'event') {
    // nécessite interaction joueur
  }

  if (changed) requestSimulationSave(_save, context);
  if (changed && !deferSimulationUi('agent-zone', context)) {
    _topBar();
    globalThis.refreshZoneIncomeTile?.(zoneId);
    globalThis.updateZoneButtons?.();
    globalThis._refreshZoneStatsView?.();
    if (globalThis.activeTab === 'tabPC') {
      if (globalThis.pcView === 'grid') globalThis.renderPokemonGrid();
      else if (globalThis.pcView === 'pension') {
        const el = document.getElementById('pensionInPC');
        if (el) globalThis.renderPensionView?.(el);
      }
    }
    if (globalThis.activeTab === 'tabGang') globalThis.renderGangTab();
  }

  // Raid hostile sur zone occupée (≈ 1 % / spawn)
  if (Math.random() < 0.01 && agents.length > 0) {
    _resolveOccupiedZoneRaid(zoneId, agents, context);
  }

  return changed;
}

// ── Raid hostile sur zone occupée ────────────────────────────────
function _resolveOccupiedZoneRaid(zoneId, agents, context = {}) {
  context = resolveSimulationContext(context);
  const state  = globalThis.state;
  const zone   = ZONE_BY_ID[zoneId];
  if (!zone) return;

  const defensePower = agents.reduce((acc, a) => acc + getAgentCombatPower(a), 0);
  const zoneDiff     = globalThis.getZoneDifficulty?.(zoneId) ?? 1;
  const attackPower  = Math.round(zoneDiff * 10 * (0.7 + Math.random() * 0.7));
  const zoneName     = _localizedZoneName(zoneId);
  const won          = defensePower >= attackPower;

  if (won) {
    const repGain   = Math.round(zoneDiff * (1 + Math.random()));
    const moneyGain = Math.round(zoneDiff * 200 * (1 + Math.random()));
    state.gang.reputation = (state.gang.reputation || 0) + repGain;
    state.gang.money      = (state.gang.money || 0) + moneyGain;
    EventBus.emit(EVENTS.REP_CHANGED,   { delta: repGain, newTotal: state.gang.reputation });
    EventBus.emit(EVENTS.MONEY_CHANGED, { delta: moneyGain, newTotal: state.gang.money });
    if (context.collecting) globalThis.OfflineReport?.pushCombat?.(true, moneyGain);
    if (!context.silent) {
      _notify(_t(`🛡 Raid repoussé sur ${zoneName} ! +${repGain} REP +${moneyGain.toLocaleString()}₽`, `🛡 Raid repelled in ${zoneName}! +${repGain} REP +${moneyGain.toLocaleString()}₽`), 'gold', 'combat');
      globalThis.pushFeedEvent?.({ category: 'raid', title: _t(`Raid repoussé — ${zoneName}`, `Raid repelled — ${zoneName}`), detail: _t(`Défense ${defensePower} vs Attaque ${attackPower} · +${repGain} REP`, `Defense ${defensePower} vs Attack ${attackPower} · +${repGain} REP`), win: true });
    }
  } else {
    const moneyLoss = Math.round(Math.min(state.gang.money * 0.03, zoneDiff * 500));
    state.gang.money = Math.max(0, (state.gang.money || 0) - moneyLoss);
    EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -moneyLoss, newTotal: state.gang.money });
    if (context.collecting) {
      globalThis.OfflineReport?.pushCombat?.(false, 0);
      globalThis.OfflineReport?.pushMoney?.(-moneyLoss, 'raid');
    }
    if (!context.silent) {
      _notify(_t(`⚠️ Raid ennemi sur ${zoneName} ! −${moneyLoss.toLocaleString()}₽`, `⚠️ Enemy raid in ${zoneName}! −${moneyLoss.toLocaleString()}₽`), 'error', 'combat');
      globalThis.pushFeedEvent?.({ category: 'raid', title: _t(`Raid subi — ${zoneName}`, `Raid suffered — ${zoneName}`), detail: _t(`Défense ${defensePower} vs Attaque ${attackPower} · −${moneyLoss.toLocaleString()}₽`, `Defense ${defensePower} vs Attack ${attackPower} · −${moneyLoss.toLocaleString()}₽`), win: false });
    }
  }
  requestSimulationSave(_save, context);
  if (!deferSimulationUi('topbar', context)) _topBar();
}

// ── Passive agent tick (toutes les 10s) ──────────────────────────
// Gère uniquement les gym raids automatiques.
function passiveAgentTick() {
  const state = globalThis.state;
  if (!state.settings.autoCombat) return;
  const openZones = globalThis.openZones;
  if (!openZones) return;

  // ── Reset quotidien de l'énergie des agents ──────────────────
  const now = Date.now();
  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);
  for (const agent of state.agents) {
    if (!agent.resting && (agent.lastEnergyReset || 0) < todayMidnight.getTime()) {
      agent.energy = agent.maxEnergy || 10;
      agent.lastEnergyReset = now;
    }
  }

  let changed = false;
  const raidCooldownMs = 5 * 60 * 1000;
  const checkedRaidZones = new Set();
  for (const agent of state.agents) {
    if (!agent.assignedZone) continue;
    if (agent.autoRaid === false) continue;
    const zid = agent.assignedZone;
    if (checkedRaidZones.has(zid)) continue;
    if (openZones.has(zid)) continue;
    const raidZone = ZONE_BY_ID[zid];
    if (!raidZone || raidZone.type !== 'city' || !raidZone.gymLeader) continue;
    const rzs = state.zones[zid];
    if (!rzs || !rzs.gymDefeated) continue;
    if ((rzs.combatsWon || 0) < 10) continue;
    if (Date.now() - (rzs.gymRaidLastFight || 0) < raidCooldownMs) continue;
    checkedRaidZones.add(zid);
    if (globalThis.triggerGymRaid(zid, true)) changed = true;
  }

  if (changed) {
    _save();
    _topBar();
    if (globalThis.activeTab === 'tabGang') globalThis.renderGangTab();
  }
}

// ── Agent tick (toutes les 2s) — zones ouvertes uniquement ───────
function agentTick() {
  const state = globalThis.state;
  if (!state.settings.autoCombat) return;
  if (document.hidden) return;

  const openZones  = globalThis.openZones;
  const zoneSpawns = globalThis.zoneSpawns;
  const zoneDone   = new Set();
  for (const agent of state.agents) {
    if (!agent.assignedZone) continue;
    const zoneId = agent.assignedZone;
    if (!openZones.has(zoneId)) continue;
    // Même règle de repos que resolveBackgroundSpawnForZone (zones fermées) :
    // sans ce tick+filtre, un agent épuisé assigné à une zone laissée ouverte
    // continuait de combattre/capturer normalement, ET restait bloqué en
    // repos pour toujours (rien d'autre ne réévalue restUntil tant que la
    // zone reste ouverte).
    _tickAgentEnergy(agent);
    if (agent.resting) continue;
    const spawns = zoneSpawns[zoneId];
    if (!spawns || spawns.length === 0) continue;
    if (zoneDone.has(zoneId)) continue;
    const actChance = Math.min(0.95, 0.4 + agent.level / 100);
    if (Math.random() > actChance) continue;

    const canCombat  = agent.autoCombat  !== false;
    const canRaid    = agent.autoRaid    !== false;
    const canCapture = agent.autoCapture !== false;
    const raidSpawn    = canRaid    ? spawns.find(s => s.type === 'raid'    && !s._agentClaimed) : null;
    const trainerSpawn = canCombat  ? spawns.find(s => s.type === 'trainer' && !s._agentClaimed) : null;
    const pokemonSpawn = canCapture ? spawns.find(s => s.type === 'pokemon' && !s._agentClaimed && !s.playerCatching) : null;
    const chestSpawn   = spawns.find(s => s.type === 'chest' && !s._agentClaimed);

    if (raidSpawn) {
      raidSpawn._agentClaimed = true; zoneDone.add(zoneId);
      agentAutoCombat(zoneId, raidSpawn, agent);
    } else if (trainerSpawn) {
      trainerSpawn._agentClaimed = true; zoneDone.add(zoneId);
      agentAutoCombat(zoneId, trainerSpawn, agent);
    } else if (pokemonSpawn) {
      pokemonSpawn._agentClaimed = true; zoneDone.add(zoneId);
      agentCaptureVisibleSpawn(agent, zoneId, pokemonSpawn);
    } else if (chestSpawn) {
      chestSpawn._agentClaimed = true; zoneDone.add(zoneId);
      agentOpenChest(agent, zoneId, chestSpawn);
    }
  }

  // ── Boss auto-combat (indépendant des agents) ─────────────────
  // Si activé, le boss s'engage automatiquement contre les dresseurs
  // dans sa zone ouverte, même sans agent assigné.
  const bossZoneId = state.gang?.bossZone;
  if (
    state.gang?.bossAutoCombat &&
    bossZoneId &&
    openZones.has(bossZoneId) &&
    !zoneDone.has(bossZoneId)
  ) {
    const bossSpawns = zoneSpawns[bossZoneId];
    if (bossSpawns && bossSpawns.length > 0) {
      const raidSpawn    = bossSpawns.find(s => s.type === 'raid'    && !s._agentClaimed);
      const trainerSpawn = bossSpawns.find(s => s.type === 'trainer' && !s._agentClaimed);
      const target = raidSpawn || trainerSpawn;
      if (target) {
        target._agentClaimed = true;
        zoneDone.add(bossZoneId);
        _bossAutoCombat(bossZoneId, target);
      }
    }
  }
}

// Agent captures a visible pokemon spawn with ball throw animation
function agentCaptureVisibleSpawn(agent, zoneId, spawnObj) {
  const BALL_SPRITES = globalThis.BALL_SPRITES;
  const win = document.getElementById(`zw-${zoneId}`);
  if (!win) return;
  const viewport = win.querySelector('.zone-viewport');
  if (!viewport) return;
  const spawnEl = viewport.querySelector(`[data-spawn-id="${spawnObj.id}"]`);
  if (!spawnEl) return;
  if (spawnObj.playerCatching) return;
  spawnEl.classList.add('catching');

  const agentEls = win.querySelectorAll('.zone-agent');
  let agentEl = null;
  for (const el of agentEls) {
    const label = el.querySelector('.agent-label');
    if (label && label.textContent === agent.name) { agentEl = el; break; }
  }
  let startX = viewport.clientWidth / 2;
  let startY  = viewport.clientHeight - 8;
  if (agentEl) {
    const r  = agentEl.getBoundingClientRect();
    const wr = viewport.getBoundingClientRect();
    startX = r.left - wr.left + r.width / 2;
    startY = Math.min(viewport.clientHeight - 8, r.top - wr.top);
  }
  const targetX = parseInt(spawnEl.style.left) + 28;
  const targetY = parseInt(spawnEl.style.top) + 28;

  const ball = document.createElement('div');
  ball.className = 'ball-projectile';
  ball.innerHTML = `<img src="${BALL_SPRITES.pokeball}">`;
  ball.style.left = startX + 'px';
  ball.style.top  = startY + 'px';
  viewport.appendChild(ball);

  globalThis.SFX.play('ballThrow');
  requestAnimationFrame(() => {
    ball.style.transition = 'left .35s ease-out, top .35s ease-in';
    ball.style.left = targetX + 'px';
    ball.style.top  = targetY + 'px';
  });

  setTimeout(() => {
    ball.remove();
    const state   = globalThis.state;
    // pokeball = ressource unique ; agent.ball = skin cosmétique
    const usedBall  = agent.ball || 'pokeball'; // pour l'historique
    const prevBall  = state.activeBall;
    state.activeBall = usedBall; // temporairement pour que tryCapture log le bon skin
    globalThis._agentCaptureCtx = { agentName: agent.name, ball: usedBall, zoneId };
    // tryCapture émet POKEMON_CAPTURED lui-même : on lui décrit le contexte
    // au lieu de réémettre après coup (ce qui doublait chaque capture d'agent).
    const caught = globalThis.tryCapture(zoneId, spawnObj.species_en, 0, {
      ...(spawnObj.spawnCtx || {}),
      captureSource: 'agent',
      capturedByAgentId: agent.id,
    });
    globalThis._agentCaptureCtx = null;
    state.activeBall = prevBall;
    if (caught) {
      if (agent.level >= 20 && caught.potential < 3 && Math.random() < agent.level / 100) {
        caught.potential = globalThis.randInt(3, 5);
        caught.stats = globalThis.calculateStats(caught);
      }
      _autoSellCaptured(caught);
      globalThis.showCaptureBurst(viewport, targetX, targetY, caught.potential, caught.shiny);
      grantAgentXP(agent, captureXP(caught.species_en, caught.potential, caught.shiny));
      const cName   = globalThis.speciesName(caught.species_en);
      const cStars  = '★'.repeat(caught.potential || 0) + '☆'.repeat(5 - (caught.potential || 0));
      const cRarity = SPECIES_BY_EN[caught.species_en]?.rarity;
      const zoneName = _localizedZoneName(zoneId);
      const ballName = _localizedBallName(usedBall);
      if (caught.shiny) {
        _notify(`✨ ${agent.name} — SHINY ! ${cName} ${cStars} ✨`, 'gold', 'capture');
      } else if (cRarity === 'legendary') {
        _notify(_t(`🏆 ${agent.name} — LÉGENDAIRE ! ${cName} ${cStars}`, `🏆 ${agent.name} — LEGENDARY! ${cName} ${cStars}`), 'gold', 'capture');
      } else if (cRarity === 'very_rare') {
        _notify(_t(`⭐ ${agent.name} — Très rare ! ${cName} ${cStars}`, `⭐ ${agent.name} — Very rare! ${cName} ${cStars}`), 'gold', 'capture');
      }
      globalThis.addLog(globalThis.t('agent_catch', { agent: agent.name, pokemon: cName }));
      globalThis.pushFeedEvent({
        category: 'capture',
        title:    `${cName}${caught.shiny ? ' ✨' : ''} — ${cStars}`,
        detail:   `${agent.name} · ${zoneName} · ${ballName}`,
        win: true,
        species_en: caught.species_en,
        level:      caught.level,
        potential:  caught.potential,
        shiny:      caught.shiny,
        byAgent:    agent.name,
        zone:       zoneName,
        ball:       ballName,
      });
      // (POKEMON_CAPTURED déjà émis par tryCapture ci-dessus, avec l'agent
      // et la source dans son contexte — ne pas réémettre ici.)
      globalThis.removeSpawn(zoneId, spawnObj.id);
      _topBar();
      globalThis.updateZoneTimers(zoneId);
    } else {
      spawnEl.classList.remove('catching');
      spawnObj._agentClaimed = false;
    }
  }, 380);
}

// ── Boss auto-combat (sans agent) ────────────────────────────────
// Déclenché par agentTick() quand state.gang.bossAutoCombat = true
// et que le boss est dans une zone ouverte avec un spawn trainer/raid.
function _bossAutoCombat(zoneId, spawnObj) {
  if (globalThis.currentCombat) { spawnObj._agentClaimed = false; return; }
  const state = globalThis.state;
  const bossName = state.gang?.bossName || 'Boss';

  // Vérifier que le boss a une équipe non vide dans cette zone
  const bossTeam = (state.gang.bossTeam || []).filter(id =>
    id && state.pokemons.some(p => p.id === id)
  );
  if (bossTeam.length === 0) { spawnObj._agentClaimed = false; return; }

  // Badge visuel (VS) sur le spawn
  const _win = document.getElementById(`zw-${zoneId}`);
  const _vp  = _win?.querySelector('.zone-viewport');
  const _el  = _vp?.querySelector(`[data-spawn-id="${spawnObj.id}"]`);
  if (_el) globalThis._addVSBadge?.(_el);

  setTimeout(() => {
    if (globalThis.currentCombat) { spawnObj._agentClaimed = false; return; }

    // resolveTrainerCombat avec agentIds=[] : boss auto-inclus via bossZone === zoneId
    const result = resolveTrainerCombat({ ...spawnObj, zoneId }, []);
    if (!result) { spawnObj._agentClaimed = false; return; }

    const trainer    = spawnObj.trainer || {};
    const rewardRange = trainer.reward || [10, 50];
    const reward     = result.attackerWin
      ? Math.min(globalThis.MAX_COMBAT_REWARD, globalThis.randInt(rewardRange[0], rewardRange[1]))
      : 0;
    const repGain    = globalThis.getCombatRepGain(spawnObj.trainerKey || trainer.sprite, result.attackerWin, 'boss-auto');
    const trainerName = trainer.fr || trainer.en || spawnObj.trainerKey || 'Dresseur';
    const _bgTier    = globalThis._getDifficultyTier?.(result.attackerPower, result.defenderPower);

    // Appliquer argent + rep + stats
    globalThis.applyCombatResult(
      { win: result.attackerWin, reward, repGain, tier: _bgTier },
      bossTeam,
      { ...spawnObj, zoneId, combatMode: 'agent', initiatedBy: 'boss-auto' },
    );

    if (result.attackerWin) {
      const zs = state.zones[zoneId];
      if (zs) zs.combatsWon = (zs.combatsWon || 0) + 1;
      globalThis.checkZoneTierUnlock?.(zoneId);
      globalThis.addZoneXP?.(zoneId, 'combat_win');
      _notify(`⚔️ ${bossName} +${reward}₽ +${repGain}rep`, 'success', 'combat');
      globalThis.addLog?.(globalThis.t?.('agent_win', { agent: bossName }) ?? `${bossName} a vaincu ${trainerName}.`);
    } else {
      _notify(_t(`💀 ${bossName} — défaite contre ${trainerName}`, `💀 ${bossName} — defeat against ${trainerName}`), 'error', 'combat');
      globalThis.addLog?.(globalThis.t?.('agent_lose', { agent: bossName }) ?? _t(`${bossName} a perdu contre ${trainerName}.`, `${bossName} lost against ${trainerName}.`));
    }

    globalThis.addBattleLogEntry?.({
      ts: Date.now(),
      zoneName: `[Boss] ${bossName} — ${typeof ZONE_BY_ID !== 'undefined' ? _localizedZoneName(zoneId) : zoneId}`,
      win:      result.attackerWin,
      reward,
      repGain,
      lines: [
        `${bossName} vs ${trainerName} — ⚡${Math.round(result.attackerPower)} / 🛡${Math.round(result.defenderPower)}`,
        result.attackerWin
          ? _t(`Victoire ! +${reward}₽ +${repGain}rep`, `Victory! +${reward}₽ +${repGain} rep`)
          : _t(`Défaite contre ${trainerName}.`, `Defeat against ${trainerName}.`),
      ],
      trainerKey: spawnObj.trainerKey,
      isAgent: true,
    });

    globalThis.removeSpawn(zoneId, spawnObj.id);
    _save();
    _topBar();
    globalThis.updateZoneTimers?.(zoneId);
    globalThis.refreshZoneIncomeTile?.(zoneId);
    globalThis.updateZoneButtons?.();
    if (globalThis.activeTab === 'tabGang') globalThis.renderGangTab();
  }, 360);
}

// Agent auto-fights a trainer
function agentAutoCombat(zoneId, spawnObj, agent) {
  if (globalThis.currentCombat) { spawnObj._agentClaimed = false; return; }
  const isRaid = spawnObj.type === 'raid' || spawnObj.isRaid;
  const combatAgents = _zoneCombatAgents(zoneId, { isRaid, preferredAgent: agent });
  if (combatAgents.length === 0) { spawnObj._agentClaimed = false; return; }

  const _win = document.getElementById(`zw-${zoneId}`);
  const _vp  = _win?.querySelector('.zone-viewport');
  const _el  = _vp?.querySelector(`[data-spawn-id="${spawnObj.id}"]`);
  // Empêche un clic joueur sur ce spawn pendant que l'agent le résout (même
  // garde que les handlers de clic manuels — évite une double résolution).
  if (_el) _el.dataset.challenged = '1';

  // Zone "visible" = fenêtre ouverte ET onglet Zones actif. Dans ce cas
  // uniquement, on illustre le combat avec de vrais sprites (dresseurs +
  // pokémon, y compris pour les raids) au lieu du simple badge VS — sans
  // texte de log, juste du visuel (cf. audit combat).
  const isVisible = globalThis.openZones?.has(zoneId) && globalThis.activeTab === 'tabZones';
  if (_el && !isVisible) globalThis._addVSBadge(_el);

  // Résolu une seule fois, immédiatement : le visuel et l'application du
  // résultat doivent refléter exactement le même tirage, jamais deux rolls
  // séparés qui pourraient diverger.
  const result = resolveTrainerCombat({ ...spawnObj, zoneId }, combatAgents.map(a => a.id));

  if (isVisible) {
    globalThis.playAutoCombatVisual?.(zoneId, spawnObj, combatAgents, result.attackerWin);
  }

  setTimeout(() => {
    // Un combat manuel a démarré dans CETTE zone entre-temps (fenêtre de
    // isVisible ? AUTO_COMBAT_VISUAL_MS : 360 ms) — reporter plutôt que
    // d'appliquer par-dessus. Zone-scopé (contrairement à l'ancien garde
    // global retiré ici) : un combat manuel dans une AUTRE zone ne doit pas
    // mettre en pause l'auto-combat de celle-ci.
    if (globalThis.currentCombat?.zoneId === zoneId) { spawnObj._agentClaimed = false; return; }

    _applyResolvedAgentCombat(zoneId, spawnObj, combatAgents, result);

    // ── Énergie agent sur défaite — même règle que resolveBackgroundSpawnForZone,
    // absente ici jusqu'ici : un agent ne pouvait jamais s'épuiser en combattant
    // dans une zone laissée ouverte à l'écran.
    if (!result.attackerWin) {
      const zone = ZONE_BY_ID[zoneId];
      const tier = zone?.tier || 1;
      const energyCost = tier >= 4 ? 3 : 2;
      const mainAgent = combatAgents[0];
      if (mainAgent) {
        mainAgent.energy = Math.max(0, (mainAgent.energy ?? 10) - energyCost);
        if (mainAgent.energy === 0) {
          mainAgent.resting = true;
          mainAgent.restUntil = Date.now() + AGENT_PRISON_MS;
          _notify(_t(`${mainAgent.name} est épuisé — en prison 1h (rachat possible).`, `${mainAgent.name} is exhausted — imprisoned for 1 hour (bail available).`), 'error');
          globalThis.pushFeedEvent?.({ category: 'zone', title: _t(`${mainAgent.name} KO — en prison`, `${mainAgent.name} KO — imprisoned`), detail: _t(`Zone ${zoneId} · rachetable, ou sort seul dans 1h à 50% d'énergie`, `Zone ${zoneId} · bail available, or released in 1 hour at 50% energy`), win: false });
        }
      }
    }

    globalThis.removeSpawn(zoneId, spawnObj.id);
    _topBar();
    globalThis.updateZoneTimers?.(zoneId);
    globalThis.refreshZoneIncomeTile?.(zoneId);
    globalThis.updateZoneButtons?.();
    if (globalThis.activeTab === 'tabGang') globalThis.renderGangTab();
  }, isVisible ? AUTO_COMBAT_VISUAL_MS : 360);
}

// Agent opens a chest
function agentOpenChest(agent, zoneId, spawnObj) {
  const state = globalThis.state;
  state.stats.chestsOpened = (state.stats.chestsOpened || 0) + 1;
  const loot = globalThis.rollChestLoot(zoneId);
  if (agent?.notifyCaptures !== false) {
    _notify(`${agent.name}: ${loot.msg}`, loot.type);
  }
  grantAgentXP(agent, 1);
  globalThis.SFX.play('chest');
  globalThis.removeSpawn(zoneId, spawnObj.id);
  _topBar();
  globalThis.updateZoneTimers(zoneId);
  _save();
}

// ── Déverrouillage d'un agent bloqué (slot 6+) ───────────────────
function getAgentUnlockCost(agentIndex) {
  return _agentCostAtIndex(agentIndex);
}

function unlockAgent(agentId) {
  const state = globalThis.state;
  const idx   = state.agents.findIndex(a => a.id === agentId);
  const agent = state.agents[idx];
  if (!agent || !agent.legacyLocked) return;

  const cost = getAgentUnlockCost(idx);
  if ((state.gang?.money || 0) < cost) {
    _notify(_t(`Fonds insuffisants (${cost.toLocaleString()}₽ requis)`, `Insufficient funds (${cost.toLocaleString()}₽ required)`), 'error');
    return;
  }

  globalThis.showConfirm?.(
    _t(`Débloquer <b>${_esc(agent.name)}</b> pour <b>${cost.toLocaleString()}₽</b> ?<br>
     <span style="color:var(--text-dim);font-size:10px">
       De nos jours, le management coûte cher…<br>
       Cet agent rejoindra pleinement votre organisation.
     </span>`, `Unlock <b>${_esc(agent.name)}</b> for <b>${cost.toLocaleString()}₽</b>?<br>
     <span style="color:var(--text-dim);font-size:10px">
       Management is expensive these days…<br>
       This agent will fully join your organization.
     </span>`),
    () => {
      // Revérifier : showConfirm est async (attend un clic utilisateur), le
      // solde a pu baisser depuis le check initial.
      if ((state.gang?.money || 0) < cost) {
        _notify(_t(`Fonds insuffisants (${cost.toLocaleString()}₽ requis)`, `Insufficient funds (${cost.toLocaleString()}₽ required)`), 'error');
        return;
      }
      state.gang.money -= cost;
      EventBus.emit(EVENTS.MONEY_CHANGED, { delta: -cost, newTotal: state.gang.money });
      agent.legacyLocked = false;
      _save();
      _notify(_t(`✅ ${agent.name} intègre officiellement votre organisation !`, `✅ ${agent.name} officially joined your organization!`), 'success');
      globalThis.renderAgentsTab?.();
      _topBar();
    },
    null,
    { confirmLabel: _t('Débloquer', 'Unlock'), cancelLabel: _t('Annuler', 'Cancel') }
  );
}

Object.assign(globalThis, {
  getAgentTeamSlots,
  setAgentCaptureOnly,
  getAgentRecruitCost,
  getAgentUnlockCost,
  getAgentBailCost,
  bailOutAgent,
  unlockAgent,
  rollNewAgent,
  recruitAgent,
  openAgentRecruitModal,
  assignAgentToZone,
  grantAgentXP,
  captureXP,
  checkPromotion,
  getAgentRankLabel,
  getAgentCombatPower,
  resolveBackgroundSpawnForZone,
  passiveAgentTick,
  agentTick,
  agentCaptureVisibleSpawn,
  agentAutoCombat,
  agentOpenChest,
});

export {};
