// Catalogue des poses de sprite et profils de mouvement (ES module).
//
// Tout ce qui se règle côté « expérience graphique » vit ici, en données : durée de
// chaque pose et facteur de temps de chaque profil. Les keyframes restent en CSS
// (css/game-ui.css, sélecteurs [data-pose="…"]) et lisent la durée via --pose-ms ;
// modules/ui/spriteMotion.js est le seul code qui change la pose d'un élément.

// kind :
//   rest    — état de repos, aucune animation.
//   oneshot — joue `ms` puis retombe sur `next`.
//   hold    — joue `ms` puis RESTE (ex. K.O.) ; seul settle()/force le quitte.
export const MOTION_POSES = Object.freeze({
  idle:   Object.freeze({ kind: 'rest' }),
  appear: Object.freeze({ kind: 'oneshot', ms: 250, next: 'idle' }),
  hit:    Object.freeze({ kind: 'oneshot', ms: 320, next: 'idle' }),
  faint:  Object.freeze({ kind: 'hold', ms: 300 }),
  // Décor (Vivarium) : marche = déplacement par transition CSS, sans animation propre ;
  // react = rebond court au clic ou lors d'une rencontre.
  walk:   Object.freeze({ kind: 'rest' }),
  react:  Object.freeze({ kind: 'oneshot', ms: 500, next: 'idle' }),
  // Interface : bouton ⚔ de palier de zone qui vient d'être débloqué (10 victoires).
  unlock: Object.freeze({ kind: 'oneshot', ms: 1600, next: 'idle' }),
});

// timeScale multiplie les durées ; 0 = instantané (la pose finale s'applique sans animer).
// `data-motion` posé sur <html> permet au CSS de proposer des variantes sans mouvement.
export const MOTION_PROFILES = Object.freeze({
  full:    Object.freeze({ id: 'full',    timeScale: 1 }),
  reduced: Object.freeze({ id: 'reduced', timeScale: 1 }),
  minimal: Object.freeze({ id: 'minimal', timeScale: 0 }),
});

export const MOTION_SETTING_VALUES = Object.freeze(['auto', ...Object.keys(MOTION_PROFILES)]);

// Réglage explicite du joueur (settings.motionProfile) > réglages existants.
// 'auto' (ou absent) : « Machine modeste » → minimal ; prefers-reduced-motion → reduced.
export function resolveMotionProfile({ setting = 'auto', lowSpec = false, reducedMotion = false } = {}) {
  if (setting !== 'auto' && Object.hasOwn(MOTION_PROFILES, setting)) return MOTION_PROFILES[setting];
  if (lowSpec) return MOTION_PROFILES.minimal;
  if (reducedMotion) return MOTION_PROFILES.reduced;
  return MOTION_PROFILES.full;
}
