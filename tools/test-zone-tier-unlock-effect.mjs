// Palier II débloqué à 10 victoires : le bouton ⚔ de la zone « pope » une fois, sans collision d'animations.
// Run: node tools/test-zone-tier-unlock-effect.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { MOTION_POSES } from '../data/motion-data.js';
import { playZoneTierUnlockEffect } from '../modules/ui/zoneDifficultyMenu.js';
import { freshState, loadZoneEnv } from './zone-test-env.mjs';

// ── 1. Catalogue ──
assert.deepEqual({ ...MOTION_POSES.unlock }, { kind: 'oneshot', ms: 1600, next: 'idle' });

// ── 2. CSS : une seule animation à la fois sur le bouton ──
const css = readFileSync(new URL('../css/game-ui.css', import.meta.url), 'utf8');
const BTN = '.zone-headbar .headbar-tier-btn';
const rule = selector => {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `${selector} must exist`);
  return css.slice(start, css.indexOf('}', start));
};
assert.match(rule(`${BTN}[data-pose="unlock"]`), /animation:\s*tierUnlockPop var\(--pose-ms,\s*1600ms\)/, 'unlock reads its duration from --pose-ms (catalogue default)');
assert.match(css, new RegExp(`${BTN.replace(/[.]/g, '\\.')}\\.tier-new:not\\(\\[data-pose="unlock"\\]\\)\\s*\\{\\s*animation:\\s*glow`),
  'the "new" glow yields to the unlock pose: two animation writers must never match at once');
assert.ok(!css.includes(`${BTN}.tier-new {`), 'no unconditional glow rule left');
assert.match(css, /html\[data-motion="reduced"\] \.zone-headbar \.headbar-tier-btn\[data-pose="unlock"\]\s*\{\s*animation-name:\s*tierUnlockFade/);
for (const name of ['tierUnlockPop', 'tierUnlockFade']) assert.match(css, new RegExp(`@keyframes ${name}\\b`), `@keyframes ${name}`);

// ── 3. L'effet : visible avant de s'animer, pose posée, rien si la fenêtre est fermée ──
const g = globalThis;
function fakeButton() {
  return { dataset: {}, offsetWidth: 0, textContent: '', title: '', style: { display: 'none', setProperty() {} }, classList: { toggle() {} } };
}
const rootWith = btn => ({ querySelector: sel => (sel === '[data-zone-tier="route1"]' ? btn : null) });
g.state = { settings: {}, discoveryProgress: {} };
g.getZoneMastery = () => 2;
g.getZoneDifficulty = () => 1;
g.TIER_ROMAN = { 1: 'I', 2: 'II', 3: 'III' };
{
  const btn = fakeButton();
  assert.equal(playZoneTierUnlockEffect('route1', rootWith(btn)), true);
  assert.equal(btn.style.display, 'flex', 'the button is shown before it animates');
  assert.equal(btn.dataset.pose, 'unlock');
  assert.equal(playZoneTierUnlockEffect('route1', rootWith(null)), false, 'closed zone window: nothing to animate');
  assert.equal(playZoneTierUnlockEffect('mt_moon', rootWith(fakeButton())), false, 'another zone is not touched');
}
{
  g.state.settings.motionProfile = 'minimal';
  const btn = fakeButton();
  playZoneTierUnlockEffect('route1', rootWith(btn));
  assert.equal(btn.dataset.pose, 'idle', 'no-motion profile: the final state, no animation');
  g.state.settings.motionProfile = 'auto';
}

// ── 4. Le moteur le déclenche une fois, à la victoire qui franchit le seuil ──
await loadZoneEnv();
const played = [];
g.playZoneTierUnlockEffect = zoneId => { played.push(zoneId); };
const win = (wins, ctx) => {
  g.state = freshState();
  g.state.zones.route1 = { unlocked: true, combatsWon: wins, captures: 0 };
  return g.checkZoneTierUnlock('route1', ctx);
};
assert.equal(win(9), false); assert.deepEqual(played, [], 'nine wins: nothing yet');
assert.equal(win(10), true); assert.deepEqual(played, ['route1'], 'tenth win: the effect plays');
assert.equal(g.checkZoneTierUnlock('route1'), false); assert.deepEqual(played, ['route1'], 'announced once per tier');
assert.equal(win(10, { silent: true }), true); assert.deepEqual(played, ['route1'], 'silent (offline batch): no effect');
assert.equal(win(50), true); assert.deepEqual(played, ['route1', 'route1'], 'tier III unlock plays it too');

console.log('zone tier unlock effect: one pose at a time, shown before animating, fired once at the threshold');
