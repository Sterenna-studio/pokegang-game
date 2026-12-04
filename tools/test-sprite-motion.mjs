// Noyau d'animation des sprites : poses exclusives, fin pilotée par minuteur, profils.
// Run: node tools/test-sprite-motion.mjs
import assert from 'node:assert/strict';

import {
  MOTION_POSES, MOTION_PROFILES, MOTION_SETTING_VALUES, resolveMotionProfile,
} from '../data/motion-data.js';
import { createSpriteMotion } from '../modules/ui/spriteMotion.js';

// Fausse horloge : aucun vrai minuteur, le temps n'avance que sur demande.
function makeClock() {
  let now = 0, nextId = 1;
  const timers = new Map();
  return {
    setTimeoutRef: (fn, ms) => { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeoutRef: id => { timers.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = target;
    },
    pending: () => timers.size,
  };
}

// Faux élément : trace chaque écriture de data-pose pour vérifier les relances.
function makeEl() {
  const writes = [];
  let pose;
  const dataset = {};
  Object.defineProperty(dataset, 'pose', {
    configurable: true, enumerable: true,
    get: () => pose,
    set: v => { pose = v; writes.push(v); },
  });
  const el = { dataset, style: { vars: {}, setProperty(k, v) { this.vars[k] = v; } }, reflows: 0 };
  Object.defineProperty(el, 'offsetWidth', { get() { el.reflows++; return 0; } });
  // `delete el.dataset.pose` retire l'attribut : on le trace comme une écriture vide.
  const realDataset = new Proxy(dataset, { deleteProperty() { pose = undefined; writes.push(null); return true; } });
  el.dataset = realDataset;
  el.writes = writes;
  return el;
}

const flush = () => new Promise(r => setImmediate(r));
function setup(profile = MOTION_PROFILES.full) {
  const clock = makeClock();
  const motion = createSpriteMotion({ getProfile: () => profile, ...clock });
  return { clock, motion };
}

// ── 1. Catalogue cohérent : toute pose oneshot a une durée et une pose suivante valide ──
for (const [name, def] of Object.entries(MOTION_POSES)) {
  if (def.kind === 'rest') continue;
  assert.ok(def.ms > 0, `${name} needs a duration`);
  if (def.kind === 'oneshot') assert.ok(MOTION_POSES[def.next], `${name}.next must be a known pose`);
}
assert.ok(MOTION_POSES.idle && MOTION_POSES.appear && MOTION_POSES.hit && MOTION_POSES.faint);

// ── 2. Une pose oneshot joue, expose sa durée au CSS, puis retombe au repos ──
{
  const { clock, motion } = setup();
  const el = makeEl();
  let result = null;
  motion.play(el, 'hit').then(r => { result = r; });
  assert.equal(motion.poseOf(el), 'hit');
  assert.equal(el.style.vars['--pose-ms'], '320ms');
  clock.advance(319);
  await flush();
  assert.equal(motion.poseOf(el), 'hit', 'still playing 1 ms before the end');
  assert.equal(result, null);
  clock.advance(1);
  await flush();
  assert.equal(motion.poseOf(el), 'idle');
  assert.deepEqual(result, { pose: 'hit', completed: true });
  assert.equal(clock.pending(), 0, 'no timer left behind');
}

// ── 3. Rejouer la même pose la relance vraiment (retrait + reflow + repose) ──
{
  const { clock, motion } = setup();
  const el = makeEl();
  const first = motion.play(el, 'hit');
  clock.advance(100);
  const second = motion.play(el, 'hit');
  assert.deepEqual(el.writes, ['hit', null, 'hit'], 'second hit removes then re-applies the pose');
  assert.equal(el.reflows, 1, 'a reflow separates the two so the animation restarts');
  assert.deepEqual(await first, { pose: 'hit', completed: false }, 'the interrupted play reports it did not complete');
  clock.advance(319);
  assert.equal(motion.poseOf(el), 'hit', 'the second hit has its own full duration');
  clock.advance(1);
  assert.deepEqual(await second, { pose: 'hit', completed: true });
  assert.equal(motion.poseOf(el), 'idle');
}

// ── 4. Une autre pose remplace la précédente — jamais deux animations empilées ──
{
  const { clock, motion } = setup();
  const el = makeEl();
  const appear = motion.play(el, 'appear');
  clock.advance(100);
  const hit = motion.play(el, 'hit');
  assert.equal(motion.poseOf(el), 'hit');
  assert.deepEqual(await appear, { pose: 'hit', completed: false });
  clock.advance(320);
  assert.deepEqual(await hit, { pose: 'hit', completed: true });
  assert.equal(motion.poseOf(el), 'idle', 'back to idle, appear is NOT replayed (#93)');
  assert.equal(el.writes.filter(w => w === 'appear').length, 1, 'appear was applied exactly once');
  assert.equal(clock.pending(), 0);
}

// ── 5. K.O. : la pose est tenue, un coup en retard ne relève pas le sprite ──
{
  const { clock, motion } = setup();
  const el = makeEl();
  const faint = motion.play(el, 'faint');
  clock.advance(300);
  assert.deepEqual(await faint, { pose: 'faint', completed: true });
  assert.equal(motion.poseOf(el), 'faint', 'faint holds after its animation');
  const late = await motion.play(el, 'hit');
  assert.deepEqual(late, { pose: 'faint', completed: false });
  assert.equal(motion.poseOf(el), 'faint', 'a late hit effect must not resurrect a fainted sprite');
  const forced = motion.play(el, 'hit', { force: true });
  assert.equal(motion.poseOf(el), 'hit', 'force overrides the hold');
  clock.advance(320);
  assert.deepEqual(await forced, { pose: 'hit', completed: true });
}

// ── 6. settle() : remise au repos inconditionnelle, annule le minuteur en cours ──
{
  const { clock, motion } = setup();
  const el = makeEl();
  const faint = motion.play(el, 'faint');
  motion.settle(el);
  assert.equal(motion.poseOf(el), 'idle');
  assert.deepEqual(await faint, { pose: 'idle', completed: false });
  assert.equal(clock.pending(), 0, 'settle cancels the pending timer');
  const hit = motion.play(el, 'hit');
  assert.equal(motion.poseOf(el), 'hit', 'a settled node can animate again');
  clock.advance(320);
  assert.equal((await hit).completed, true);
}

// ── 7. Les éléments sont indépendants ──
{
  const { clock, motion } = setup();
  const a = makeEl(), b = makeEl();
  motion.play(a, 'faint');
  motion.play(b, 'hit');
  clock.advance(320);
  assert.equal(motion.poseOf(a), 'faint');
  assert.equal(motion.poseOf(b), 'idle');
}

// ── 8. Profils ──
{
  const { motion } = setup(MOTION_PROFILES.minimal);
  const el = makeEl();
  const hit = await motion.play(el, 'hit');
  assert.deepEqual(hit, { pose: 'hit', completed: true });
  assert.equal(motion.poseOf(el), 'idle', 'minimal: a one-shot never animates, it lands on its end state');
  assert.equal(el.writes.includes('hit'), false);
  await motion.play(el, 'faint');
  assert.equal(motion.poseOf(el), 'faint', 'minimal: a K.O. is still shown as a state');
}
{
  const half = { id: 'half', timeScale: 0.5 };
  const { clock, motion } = setup(half);
  const el = makeEl();
  motion.play(el, 'hit');
  assert.equal(el.style.vars['--pose-ms'], '160ms', 'timeScale scales the duration exposed to CSS');
  clock.advance(160);
  await flush();
  assert.equal(motion.poseOf(el), 'idle');
}
{
  // Le profil se relit à chaque play : un changement de réglage prend effet tout de suite.
  const clock = makeClock();
  let profile = MOTION_PROFILES.full;
  const motion = createSpriteMotion({ getProfile: () => profile, ...clock });
  const el = makeEl();
  motion.play(el, 'hit');
  assert.equal(el.style.vars['--pose-ms'], '320ms');
  profile = MOTION_PROFILES.minimal;
  await motion.play(el, 'hit');
  assert.equal(motion.poseOf(el), 'idle');
}

// ── 9. resolveMotionProfile : réglage explicite > lowSpec > prefers-reduced-motion ──
assert.equal(resolveMotionProfile().id, 'full');
assert.equal(resolveMotionProfile({ setting: 'auto' }).id, 'full');
assert.equal(resolveMotionProfile({ lowSpec: true }).id, 'minimal');
assert.equal(resolveMotionProfile({ reducedMotion: true }).id, 'reduced');
assert.equal(resolveMotionProfile({ lowSpec: true, reducedMotion: true }).id, 'minimal');
assert.equal(resolveMotionProfile({ setting: 'full', lowSpec: true, reducedMotion: true }).id, 'full', 'an explicit choice wins');
assert.equal(resolveMotionProfile({ setting: 'reduced' }).id, 'reduced');
assert.equal(resolveMotionProfile({ setting: 'nonsense', lowSpec: true }).id, 'minimal', 'unknown value falls back to auto');
assert.equal(resolveMotionProfile({ setting: undefined }).id, 'full');
assert.deepEqual([...MOTION_SETTING_VALUES], ['auto', 'full', 'reduced', 'minimal']);

// ── 10. Erreurs franches et entrées vides ──
{
  const { motion } = setup();
  assert.throws(() => motion.play(makeEl(), 'moonwalk'), RangeError);
  assert.deepEqual(await motion.play(null, 'hit'), { pose: 'hit', completed: false });
  motion.settle(null);
}

console.log('sprite motion: poses, restarts, hold, profiles OK');
