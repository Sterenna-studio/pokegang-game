// ════════════════════════════════════════════════════════════════
//  ZONE DIFFICULTY MENU — choisir le palier (I / II / III) d'une zone
//
//  Le bouton ⚔ de l'en-tête de zone (modules/ui/zoneWindows.js) ouvre ce menu.
//  Débloquer un palier ne l'active jamais : c'est ici que le joueur le choisit.
//  Les chiffres affichés viennent de zoneSystem.describeZoneTiers(), calculé avec
//  les formules de génération des dresseurs — l'aperçu ne peut pas diverger.
//
//  Globals lus via globalThis : state, t, describeZoneTiers, setZoneDifficulty,
//  getZoneDifficulty, notify (via EventBus), saveState
// ════════════════════════════════════════════════════════════════

import { EventBus, EVENTS } from '../core/eventBus.js';
import { esc as _esc } from '../core/escape.js';
import { getSpriteMotion } from './spriteMotion.js';

const MENU_ID = 'zone-tier-menu';
const _k = (...a) => globalThis.t?.(...a) ?? a[0];

export function closeZoneDifficultyMenu() {
  document.getElementById(MENU_ID)?.remove();
  document.removeEventListener('mousedown', _onOutside, true);
  document.removeEventListener('keydown', _onKey, true);
}

function _onOutside(event) {
  const menu = document.getElementById(MENU_ID);
  if (menu && !menu.contains(event.target) && !event.target.closest?.('[data-zone-tier]')) closeZoneDifficultyMenu();
}
function _onKey(event) {
  if (event.key === 'Escape') closeZoneDifficultyMenu();
}

function _tierRowHtml(info) {
  const [lo, hi] = info.levelRange ?? ['?', '?'];
  const head = `<span style="font-family:var(--font-pixel);font-size:9px">${info.selected ? '●' : info.unlocked ? '○' : '🔒'} ${_k('zone_tier_name', { tier: info.roman })}</span>`;
  const badge = info.selected ? `<span style="font-size:8px;color:var(--gold)">${_k('zone_tier_active')}</span>` : '';
  if (!info.unlocked) {
    return `<div class="zone-tier-row locked" style="opacity:.55;padding:6px 8px;border:1px dashed var(--border);border-radius:var(--radius-sm)">
      <div style="display:flex;justify-content:space-between;align-items:center">${head}</div>
      <div style="font-size:8px;color:var(--text-dim);margin-top:3px">${_k('zone_tier_locked', { wins: info.winsRequired, have: Math.min(info.wins, info.winsRequired) })}</div>
    </div>`;
  }
  const elite = info.eliteRange ? ` · ⭐ ${_k('zone_tier_elite', { n: info.eliteSize, min: info.eliteRange[0], max: info.eliteRange[1] })}` : '';
  return `<button class="zone-tier-row" data-pick-tier="${info.tier}" style="text-align:left;cursor:pointer;padding:6px 8px;border:1px solid ${info.selected ? 'var(--gold)' : 'var(--border)'};background:${info.selected ? 'rgba(255,204,90,.12)' : 'var(--bg)'};border-radius:var(--radius-sm);color:var(--text)">
    <div style="display:flex;justify-content:space-between;align-items:center">${head}${badge}</div>
    <div style="font-size:8px;color:var(--text-dim);margin-top:3px">${_k('zone_tier_levels', { min: lo, max: hi })}${elite}</div>
    <div style="font-size:8px;color:var(--gold-dim, var(--gold));margin-top:2px">${_k('zone_tier_reward', { mult: info.rewardMult.toFixed(2).replace(/\.?0+$/, '') })}</div>
  </button>`;
}

/** Ouvre (ou referme) le menu de palier de `zoneId`, ancré sous `anchorEl`. */
export function openZoneDifficultyMenu(zoneId, anchorEl) {
  const existing = document.getElementById(MENU_ID);
  if (existing && existing.dataset.zone === zoneId) { closeZoneDifficultyMenu(); return; }
  closeZoneDifficultyMenu();

  const state = globalThis.state;
  const zone = ZONE_BY_ID[zoneId];
  if (!zone) return;
  const tiers = globalThis.describeZoneTiers(zoneId);
  const name = state.lang === 'en' ? (zone.en || zone.fr) : zone.fr;

  // Première ouverture : c'est ici que la mécanique est expliquée, une fois.
  const firstTime = !state.discoveryProgress?.difficultyIntroShown;
  if (firstTime && state.discoveryProgress) {
    state.discoveryProgress.difficultyIntroShown = true;
    globalThis.saveState?.();
  }

  const menu = document.createElement('div');
  menu.id = MENU_ID;
  menu.dataset.zone = zoneId;
  menu.style.cssText = 'position:fixed;z-index:9400;width:260px;max-width:92vw;background:var(--bg-panel);border:2px solid var(--border-light, var(--border));border-radius:var(--radius);padding:10px;display:flex;flex-direction:column;gap:6px;box-shadow:0 6px 24px rgba(0,0,0,.6)';
  menu.innerHTML = `
    <div style="font-family:var(--font-pixel);font-size:9px;color:var(--gold)">⚔ ${_esc(name)} — ${_k('zone_tier_menu_title')}</div>
    ${firstTime ? `<div class="zone-tier-intro" style="font-size:9px;line-height:1.5;color:var(--text)">${_k('zone_tier_intro')}</div>` : ''}
    ${tiers.map(_tierRowHtml).join('')}
    <div style="font-size:8px;color:var(--text-dim)">${_k('zone_tier_footer')}</div>`;
  document.body.appendChild(menu);

  const rect = anchorEl?.getBoundingClientRect?.();
  const left = Math.max(8, Math.min((rect?.left ?? 40), window.innerWidth - menu.offsetWidth - 8));
  const top = Math.max(8, Math.min((rect?.bottom ?? 40) + 4, window.innerHeight - menu.offsetHeight - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  menu.querySelectorAll('[data-pick-tier]').forEach(btn => {
    btn.addEventListener('click', event => {
      event.stopPropagation();
      const tier = Number(btn.dataset.pickTier);
      if (globalThis.setZoneDifficulty(zoneId, tier)) {
        const roman = tiers.find(t => t.tier === tier)?.roman ?? String(tier);
        EventBus.emit(EVENTS.UI_NOTIFY, { msg: _k('zone_tier_set', { zone: name, tier: roman }), type: 'success', category: null });
        refreshZoneDifficultyButton(zoneId);
      }
      closeZoneDifficultyMenu();
    });
  });
  setTimeout(() => {
    document.addEventListener('mousedown', _onOutside, true);
    document.addEventListener('keydown', _onKey, true);
  }, 0);
  refreshZoneDifficultyButton(zoneId);
}

/**
 * Petit effet au moment où un palier plus difficile vient d'être débloqué (10 victoires) :
 * le bouton ⚔ de la zone apparaît en « pop » dorée, puis reprend son halo « nouveau ».
 * Sans fenêtre de zone ouverte il n'y a rien à animer (l'annonce écrite reste faite par
 * zoneSystem.checkZoneTierUnlock, et le halo attend l'ouverture de la fenêtre).
 * @returns {boolean} true si l'effet a été joué
 */
export function playZoneTierUnlockEffect(zoneId, root = document) {
  const btn = root.querySelector?.(`[data-zone-tier="${zoneId}"]`);
  if (!btn) return false;
  refreshZoneDifficultyButton(zoneId, root); // le bouton doit être visible avant de s'animer
  getSpriteMotion().play(btn, 'unlock', { force: true });
  return true;
}

/** Met à jour le bouton ⚔ de l'en-tête (libellé, visibilité, pulsation « nouveau »). */
export function refreshZoneDifficultyButton(zoneId, root = document) {
  const btn = root.querySelector?.(`[data-zone-tier="${zoneId}"]`);
  if (!btn) return;
  const state = globalThis.state;
  const mastery = globalThis.getZoneMastery?.(zoneId) ?? 0;
  const tier = globalThis.getZoneDifficulty?.(zoneId) ?? 1;
  // Un seul palier = pas de choix à faire : le bouton n'apparaît qu'avec le palier II débloqué.
  btn.style.display = mastery >= 2 ? 'flex' : 'none';
  btn.textContent = `⚔ ${globalThis.TIER_ROMAN?.[tier] ?? tier}`;
  btn.title = _k('zone_tier_btn_title');
  btn.classList.toggle('tier-new', mastery >= 2 && !state.discoveryProgress?.difficultyIntroShown);
}
