'use strict';

// Pose d'un sprite — l'unique point d'entrée pour animer un sprite de combat.
//
// Problème d'origine (#77, #93) : l'animation d'un sprite était pilotée en ajoutant
// et retirant des classes CSS (.combat-hit, .fainted…) sur un élément qui portait déjà
// une autre animation. Ces classes écrivent la même propriété `animation` : retirer
// l'une pouvait relancer l'autre (le sprite repartait de opacity 0 après chaque coup).
//
// Ici un élément n'a qu'UNE pose à la fois (`data-pose`), le CSS associe exactement une
// animation à chaque pose, et ce module décide quand on passe de l'une à l'autre.
// Il ne dépend ni du DOM réel ni d'animationend : la fin d'une pose est un minuteur
// injectable, donc testable avec une fausse horloge et indépendant de l'onglet actif.
//
// API : play(el, pose) -> Promise<{ pose, completed }>, settle(el), poseOf(el).

import { MOTION_POSES, MOTION_PROFILES, resolveMotionProfile } from '../../data/motion-data.js';

export { resolveMotionProfile };

export function createSpriteMotion({
  poses = MOTION_POSES,
  getProfile = () => MOTION_PROFILES.full,
  setTimeoutRef = (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeoutRef = id => globalThis.clearTimeout(id),
} = {}) {
  // État par élément : minuteur de fin, résolveur de la promesse en cours, pose tenue.
  const states = new WeakMap();

  function stateOf(el) {
    let state = states.get(el);
    if (!state) { state = { timer: null, resolve: null, held: null }; states.set(el, state); }
    return state;
  }

  function write(el, pose, ms) {
    if (!el.dataset) el.dataset = {};
    el.dataset.pose = pose;
    el.style?.setProperty?.('--pose-ms', `${ms}ms`);
  }

  // Relancer la même pose exige de la retirer, de forcer un reflow, puis de la reposer.
  function restart(el) {
    if (el.dataset) delete el.dataset.pose;
    void el.offsetWidth;
  }

  function interrupt(state, el) {
    if (state.timer != null) clearTimeoutRef(state.timer);
    state.timer = null;
    const resolve = state.resolve;
    state.resolve = null;
    return resolve;
  }

  function poseOf(el) {
    return el?.dataset?.pose ?? 'idle';
  }

  // Remet l'élément au repos sans condition : nouvelle réutilisation d'un nœud, fin de combat.
  function settle(el) {
    if (!el) return;
    const state = stateOf(el);
    const resolve = interrupt(state, el);
    state.held = null;
    write(el, 'idle', 0);
    resolve?.({ pose: 'idle', completed: false });
  }

  function play(el, pose, { force = false } = {}) {
    if (!el) return Promise.resolve({ pose, completed: false });
    const def = poses[pose];
    if (!def) throw new RangeError(`spriteMotion: unknown pose "${pose}"`);

    const state = stateOf(el);
    // Un sprite K.O. ne se relève pas parce qu'un effet de coup en retard arrive.
    if (state.held && state.held !== pose && !force) {
      return Promise.resolve({ pose: state.held, completed: false });
    }

    const wasPlaying = poseOf(el) === pose;
    const resolvePrevious = interrupt(state, el);
    state.held = null;
    resolvePrevious?.({ pose, completed: false });

    if (def.kind === 'rest') {
      write(el, pose, 0);
      return Promise.resolve({ pose, completed: true });
    }

    const ms = Math.round(def.ms * (getProfile()?.timeScale ?? 1));
    if (ms <= 0) {
      // Instantané : on n'anime pas, on applique l'état final.
      if (def.kind === 'hold') { write(el, pose, 0); state.held = pose; }
      else write(el, def.next ?? 'idle', 0);
      return Promise.resolve({ pose, completed: true });
    }

    if (wasPlaying) restart(el);
    write(el, pose, ms);
    if (def.kind === 'hold') state.held = pose;

    return new Promise(resolve => {
      state.resolve = resolve;
      state.timer = setTimeoutRef(() => {
        state.timer = null;
        state.resolve = null;
        if (def.kind === 'oneshot') write(el, def.next ?? 'idle', 0);
        resolve({ pose, completed: true });
      }, ms);
    });
  }

  return { play, settle, poseOf };
}

// ── Instance partagée ───────────────────────────────────────────────────────
// Le profil se lit à chaque play() : changer le réglage ou l'OS prend effet sans rechargement.
function currentProfile() {
  const settings = globalThis.state?.settings;
  return resolveMotionProfile({
    setting: settings?.motionProfile,
    lowSpec: settings?.lowSpec === true,
    reducedMotion: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true,
  });
}

let shared = null;
export function getSpriteMotion() {
  if (!shared) {
    shared = createSpriteMotion({ getProfile: currentProfile });
    syncMotionProfile(); // le CSS (data-motion) doit connaître le profil avant la première pose
  }
  return shared;
}

// Expose le profil actif au CSS (variantes sans mouvement). Appelé au boot et quand
// les réglages changent ; sans effet hors navigateur.
export function syncMotionProfile(doc = globalThis.document) {
  const root = doc?.documentElement;
  if (!root) return null;
  const profile = currentProfile();
  root.setAttribute('data-motion', profile.id);
  return profile;
}
