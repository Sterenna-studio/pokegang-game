// Garde-fou #93, version structurelle. Le bug : .combat-hit et l'animation d'apparition
// écrivaient la même propriété `animation` sur le même sprite ; retirer .combat-hit
// relançait l'apparition (opacity 0) et le Pokémon clignotait après chaque coup.
//
// Depuis spriteMotion, l'invariant n'est plus « garder l'apparition au premier rang d'une
// liste » mais : un sprite de combat ne porte AUCUNE animation de base, et chaque pose
// (data-pose) en déclare exactement une. Rien ne peut donc être relancé par un retrait.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { MOTION_POSES } from '../data/motion-data.js';

const css = (await readFile(new URL('../css/game-ui.css', import.meta.url), 'utf8'))
  .replace(/\/\*[\s\S]*?\*\//g, '');

function rulesFor(selector) {
  const out = [];
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectors.split(',').map(s => s.trim()).includes(selector)) out.push(body);
  }
  return out;
}
const animationOf = body => body.match(/(?:^|;)\s*animation\s*:\s*([^;]+)/)?.[1].trim() ?? null;

// 1. Les sprites de combat n'ont plus d'animation propre : seules les poses animent.
for (const sel of ['.combat-enemy-pk', '.combat-sent-pk', '.combat-player-pk']) {
  for (const body of rulesFor(sel)) {
    assert.equal(animationOf(body), null, `${sel} must not declare its own animation (use a pose)`);
  }
}

// 2. Les anciennes classes qui entraient en collision ont disparu.
assert.equal(rulesFor('.combat-hit').length, 0, '.combat-hit no longer exists');
assert.equal(rulesFor('.fainted').length, 0, '.fainted no longer exists');
assert.doesNotMatch(css, /\.combat-(enemy|sent)-pk\.combat-hit/);

// 3. Chaque pose animée du catalogue a exactement une règle d'animation, durée lue dans --pose-ms.
//    Les poses du décor (walk, react) vivent dans gang/gang.css : voir tools/test-sprite-actor.mjs.
const DECOR_POSES = new Set(['walk', 'react', 'unlock']); // 'unlock' : bouton ⚔ de zone, voir test-zone-tier-unlock-effect.mjs
for (const [name, def] of Object.entries(MOTION_POSES)) {
  if (DECOR_POSES.has(name)) continue;
  if (def.kind === 'rest') {
    assert.equal(rulesFor(`[data-pose="${name}"]`).filter(b => animationOf(b)).length, 0, `${name} (rest) must not animate`);
    continue;
  }
  const withAnimation = rulesFor(`[data-pose="${name}"]`).map(animationOf).filter(Boolean);
  assert.equal(withAnimation.length, 1, `[data-pose="${name}"] must have exactly one animation rule`);
  assert.match(withAnimation[0], new RegExp(`^combat\\w+\\s+var\\(--pose-ms,\\s*${def.ms}ms\\)`),
    `[data-pose="${name}"] must read its duration from --pose-ms with the catalogue default (${def.ms}ms)`);
}
// Le K.O. reste affiché après son animation.
assert.match(animationOf(rulesFor('[data-pose="faint"]')[0]), /\bforwards\b/);

// 4. Les keyframes référencées existent, y compris les variantes du profil « réduit ».
const keyframes = new Set([...css.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1]));
for (const name of ['combatPkAppear', 'combatHit', 'combatFaint', 'combatPkFade', 'combatHitFlash', 'combatFaintFade']) {
  assert.ok(keyframes.has(name), `@keyframes ${name} must exist`);
}
for (const pose of ['appear', 'hit', 'faint']) {
  const reduced = rulesFor(`html[data-motion="reduced"] [data-pose="${pose}"]`);
  assert.equal(reduced.length, 1, `reduced profile must override ${pose}`);
  assert.match(reduced[0], /animation-name:\s*combat\w+/);
}

// 5. Le combat automatique d'une zone passe par la même pose : playCombatHitEffect() avait été
// supprimée en laissant deux appels, d'où des ReferenceError en production et aucun coup animé.
const zoneSrc = await readFile(new URL('../modules/ui/zoneWindows.js', import.meta.url), 'utf8');
assert.ok(!zoneSrc.includes('playCombatHitEffect'), 'no call to the removed hit helper');
assert.equal([...zoneSrc.matchAll(/getSpriteMotion\(\)\.play\([^\n]*'hit'\)/g)].length, 2,
  'auto-combat animates both sides through the hit pose');

console.log('✓ combat pose CSS: no base animation on combat sprites, one animation per pose');
