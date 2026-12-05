// Acteur de sprite (Vivarium) : une seule activité à la fois, pose via spriteMotion, minuteurs
// injectables. Aucun navigateur : élément factice + fausse horloge.
// Run: node tools/test-sprite-actor.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { makeClock } from './fake-clock.mjs';
import { createSpriteActor } from '../modules/ui/spriteActor.js';
import { createSpriteMotion } from '../modules/ui/spriteMotion.js';
import { MOTION_POSES, MOTION_PROFILES } from '../data/motion-data.js';

function setup(profile = MOTION_PROFILES.full) {
  const clock = makeClock();
  const motion = createSpriteMotion({ getProfile: () => profile, setTimeoutRef: clock.setTimeoutRef, clearTimeoutRef: clock.clearTimeoutRef });
  const el = { dataset: {}, style: { props: {}, setProperty(k, v) { this.props[k] = v; } }, offsetWidth: 0, getBoundingClientRect() { reflows++; } };
  let reflows = 0;
  let screen = { x: 0, y: 0 };      // position « affichée » (ce que lirait getComputedStyle)
  const writes = [], animations = [];
  const actor = createSpriteActor({
    el, motion,
    later: clock.setTimeoutRef, cancelLater: clock.clearTimeoutRef,
    readPosition: () => ({ ...screen }),
    writePosition: (_el, x, y) => { writes.push([x, y, el.style.transition]); },
    onAnimation: (name, dx, dy) => animations.push([name, dx, dy]),
  });
  return { clock, motion, el, actor, writes, animations, setScreen: p => { screen = p; }, reflows: () => reflows };
}

// Catalogue : les poses du décor existent et ont la bonne forme.
assert.equal(MOTION_POSES.walk.kind, 'rest');
assert.deepEqual({ ...MOTION_POSES.react }, { kind: 'oneshot', ms: 500, next: 'idle' });

// ── walkTo : pose walk, transition CSS, arrivée sur minuteur, retour idle ──
{
  const t = setup();
  const arrived = [];
  t.actor.walkTo(100, 40, { duration: 2, onArrive: () => arrived.push('x') });
  assert.equal(t.el.dataset.pose, 'walk');
  assert.deepEqual(t.writes.at(-1), [100, 40, 'transform 2s ease-in-out']);
  assert.deepEqual(t.animations.at(-1), ['Walk', 100, 40], 'direction computed from the displayed position');
  assert.equal(t.actor.isWalking(), true);
  t.clock.advance(1999);
  assert.equal(arrived.length, 0, 'not arrived yet');
  t.clock.advance(1);
  assert.deepEqual(arrived, ['x']);
  assert.equal(t.el.dataset.pose, 'idle');
  assert.equal(t.animations.at(-1)[0], 'Idle');
  assert.equal(t.actor.isWalking(), false);
}

// ── Une seule activité : en lancer une annule la précédente ──
{
  const t = setup();
  const log = [];
  t.actor.walkTo(10, 10, { duration: 1, onArrive: () => log.push('first') });
  t.actor.walkTo(20, 20, { duration: 3, onArrive: () => log.push('second') });
  t.clock.advance(1000);
  assert.deepEqual(log, [], 'the first walk was replaced, its arrival never fires');
  t.clock.advance(2000);
  assert.deepEqual(log, ['second']);
  assert.equal(t.clock.pending(), 0, 'no stray timer left');

  t.actor.pause(500, () => log.push('pause'));
  t.actor.walkTo(5, 5, { duration: 1, onArrive: () => log.push('third') });
  t.clock.advance(5000);
  assert.deepEqual(log, ['second', 'third'], 'a walk replaces a pending pause');
}

// ── rest : gèle à la position affichée, annule le minuteur ──
{
  const t = setup();
  const log = [];
  t.actor.walkTo(300, 0, { duration: 4, onArrive: () => log.push('arrived') });
  t.setScreen({ x: 120, y: 7 });
  t.clock.advance(1000);
  const pos = t.actor.rest();
  assert.deepEqual(pos, { x: 120, y: 7 });
  assert.deepEqual(t.writes.at(-1), [120, 7, 'none'], 'transition cut and position pinned');
  assert.equal(t.el.dataset.pose, 'idle');
  t.clock.advance(10000);
  assert.deepEqual(log, [], 'the interrupted walk never arrives');
}

// ── pause ──
{
  const t = setup();
  const log = [];
  t.actor.pause(300, () => log.push('a'));
  t.actor.pause(100, () => log.push('b'));
  t.clock.advance(1000);
  assert.deepEqual(log, ['b'], 'second pause replaces the first');
}

// ── react : rebond puis retour au repos tout seul ──
{
  const t = setup();
  t.actor.rest();
  t.actor.react();
  assert.equal(t.el.dataset.pose, 'react');
  assert.equal(t.el.style.props['--pose-ms'], '500ms');
  t.clock.advance(500);
  assert.equal(t.el.dataset.pose, 'idle');
  // Profil minimal : pas d'animation, l'état final directement.
  const m = setup(MOTION_PROFILES.minimal);
  m.actor.react();
  assert.equal(m.el.dataset.pose, 'idle');
}

// ── retime : même cible, nouvelle durée, position gelée puis reflow ──
{
  const t = setup();
  const log = [];
  t.actor.walkTo(200, 0, { duration: 10, easing: 'linear', onArrive: () => log.push('arrived') });
  t.setScreen({ x: 50, y: 0 });
  t.clock.advance(2500);
  const durations = [];
  assert.equal(t.actor.retime((from, to) => { durations.push([from.x, to.x]); return 2; }), true);
  assert.deepEqual(durations, [[50, 200]]);
  assert.ok(t.reflows() >= 1, 'a reflow commits the frozen position before retiming');
  assert.deepEqual(t.writes.at(-2), [50, 0, 'none']);
  assert.deepEqual(t.writes.at(-1), [200, 0, 'transform 2s linear'], 'easing kept');
  t.clock.advance(1999);
  assert.deepEqual(log, []);
  t.clock.advance(1);
  assert.deepEqual(log, ['arrived'], 'arrives once, on the new schedule');
  assert.equal(t.actor.retime(() => 1), false, 'nothing to retime when not walking');
}

// ── cancel ──
{
  const t = setup();
  t.actor.walkTo(1, 1, { duration: 1 });
  t.actor.cancel();
  assert.equal(t.clock.pending(), 0);
  assert.equal(t.actor.isWalking(), false);
}

// ── Garde source : le Vivarium ne pilote plus ses poses par classes ni par minuteurs à la main ──
const src = readFileSync(new URL('../gang/environment.js', import.meta.url), 'utf8');
assert.ok(!/classList\.(add|remove)\([^)]*'(idle|gang-env-clicked)'/.test(src), 'poses go through spriteMotion, not .idle / .gang-env-clicked');
assert.ok(!/entry\.timer|legTimer/.test(src), 'movement timers belong to the actor');
const css = readFileSync(new URL('../gang/gang.css', import.meta.url), 'utf8');
assert.ok(!/\.gang-env-clicked|\.gang-env-sprite\.idle/.test(css), 'CSS keys off data-pose');
assert.ok(/\.gang-env-sprite\[data-pose="idle"\] img/.test(css) && /\.gang-env-sprite\[data-pose="react"\] img/.test(css));
assert.ok(/html\[data-motion="minimal"\] \.gang-env-sprite img/.test(css), 'minimal profile stills the vivarium');

console.log('sprite actor: one activity at a time, poses via spriteMotion, retiming and rest verified');
