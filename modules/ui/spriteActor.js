'use strict';

// Acteur de sprite : l'unique propriétaire du mouvement d'un sprite de décor (Vivarium).
//
// Avant, chaque comportement (résident qui flâne, visiteur qui traverse, clic, interaction,
// Ho-Oh qui accélère) refaisait à la main la même séquence — poser la transition CSS, écrire
// la position, armer un minuteur d'arrivée, geler la position en cours de route — avec ses
// propres minuteurs et classes (`idle`, `gang-env-clicked`). Ici, un acteur n'a qu'UNE activité
// à la fois : en lancer une annule la précédente, donc deux minuteurs ne peuvent plus se
// disputer le même sprite. La pose visuelle passe par spriteMotion (`data-pose`).
//
// Rien ici ne connaît le DOM réel : position, minuteurs et pose sont injectés (tests avec
// tools/fake-clock.mjs). Les décisions (où aller, quand parler) restent chez l'appelant.
//
// API : walkTo(x, y, opts), rest(), pause(ms, fn), react(), retime(), cancel(), where().

export function createSpriteActor({
  el,
  motion,
  later,
  cancelLater,
  readPosition,
  writePosition,
  onAnimation = () => {},
}) {
  let timer = null;
  let walk = null;        // { x, y, easing, onArrive } : déplacement en cours
  let position = null;    // dernière position connue (cible si en marche)

  const clearTimer = () => {
    if (timer != null) cancelLater(timer);
    timer = null;
  };

  function setTransition(value) {
    el.style.transition = value;
  }

  // Fige l'élément à sa position réellement affichée (une transition en cours est coupée).
  function freezeHere() {
    const pos = readPosition(el);
    setTransition('none');
    writePosition(el, pos.x, pos.y);
    position = pos;
    return pos;
  }

  // `from` : point de départ pour calculer la direction (par défaut, la position affichée).
  function walkTo(x, y, { duration, easing = 'ease-in-out', onArrive = null, from = null } = {}) {
    clearTimer();
    const start = from ?? readPosition(el);
    motion.play(el, 'walk', { force: true });
    onAnimation('Walk', x - start.x, y - start.y);
    setTransition(`transform ${duration}s ${easing}`);
    position = { x, y };
    writePosition(el, x, y);
    walk = { x, y, easing, onArrive };
    timer = later(() => {
      timer = null;
      walk = null;
      motion.play(el, 'idle', { force: true });
      onAnimation('Idle', 0, 0);
      onArrive?.();
    }, duration * 1000);
  }

  // S'arrête là où le sprite est. Annule le déplacement et le minuteur en cours.
  function rest() {
    clearTimer();
    walk = null;
    const pos = freezeHere();
    motion.play(el, 'idle', { force: true });
    onAnimation('Idle', 0, 0);
    return pos;
  }

  // Reste immobile `ms`, puis exécute fn. Remplace l'activité en cours.
  function pause(ms, fn) {
    clearTimer();
    timer = later(() => { timer = null; fn?.(); }, ms);
  }

  // Rebond court (clic, rencontre) : pose `react`, puis retombe sur `idle` toute seule.
  function react() {
    return motion.play(el, 'react', { force: true });
  }

  // Reprend le déplacement en cours avec une nouvelle durée (Ho-Oh qui change de vitesse) :
  // gèle la position affichée, force un reflow pour que le navigateur la valide, relance.
  function retime(duration) {
    if (!walk) return false;
    const { x, y, easing, onArrive } = walk;
    clearTimer();
    const pos = freezeHere();
    void el.getBoundingClientRect?.();
    walkTo(x, y, { duration: duration(pos, { x, y }), easing, onArrive, from: pos });
    return true;
  }

  function cancel() {
    clearTimer();
    walk = null;
  }

  return {
    walkTo, rest, pause, react, retime, cancel,
    isWalking: () => walk !== null,
    isScheduled: () => timer !== null,
    where: () => position,
  };
}
