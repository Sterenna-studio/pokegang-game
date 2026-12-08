import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { MOTION_PROFILES } from '../data/motion-data.js';
import { nextCombatSpeed, renderCombatPokemonSprite } from '../modules/ui/combatSequence.js';
import { createSpriteMotion } from '../modules/ui/spriteMotion.js';
import { makeClock } from './fake-clock.mjs';
import {
  createCombatReplayPresenter,
  createCombatReplayRunner,
  mountCombatHud,
  setCombatHudAction,
} from '../modules/ui/combatReplayDom.js';

function makeClassList() {
  const values = new Set();
  return {
    add: (...names) => names.forEach(name => values.add(name)),
    remove: (...names) => names.forEach(name => values.delete(name)),
    contains: name => values.has(name),
  };
}

function makeButton(className) {
  return {
    className,
    textContent: '',
    disabled: false,
    onclick: null,
    click() {
      if (!this.disabled) this.onclick?.({ currentTarget: this, target: this });
    },
  };
}

function makeElement(tagName = 'div') {
  const selectors = new Map();
  const element = {
    tagName: tagName.toUpperCase(),
    id: '',
    className: '',
    children: [],
    parentNode: null,
    style: {},
    classList: makeClassList(),
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    querySelector(selector) {
      if (selectors.has(selector)) return selectors.get(selector);
      return this.children.find(child => selector === `.${child.className}`) ?? null;
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter(child => child !== this);
      this.parentNode = null;
    },
    set innerHTML(value) {
      this._innerHTML = value;
      if (value.includes('zchud-speed')) selectors.set('.zchud-speed', makeButton('zchud-speed'));
      if (value.includes('zchud-flee')) selectors.set('.zchud-flee', makeButton('zchud-flee'));
    },
    get innerHTML() { return this._innerHTML || ''; },
  };
  return element;
}

const fakeDocument = { createElement: tagName => makeElement(tagName) };

// DOM wiring: speed cycles through all supported values and the action button
// replaces its flee handler with close instead of accumulating both handlers.
{
  const viewport = makeElement();
  const state = { settings: { combatSpeed: 1 } };
  let saves = 0;
  let flees = 0;
  let closes = 0;
  const mounted = mountCombatHud({
    documentRef: fakeDocument,
    viewport,
    zoneId: 'dom-test',
    html: '<button class="zchud-speed">×1</button><button class="zchud-flee">Fuir</button>',
    onSpeed({ button }) {
      state.settings.combatSpeed = nextCombatSpeed(state.settings.combatSpeed);
      button.textContent = `×${state.settings.combatSpeed}`;
      saves++;
    },
    onAction: () => { flees++; },
  });

  assert.equal(mounted.hud.id, 'zchud-dom-test');
  assert.equal(viewport.children[0], mounted.hud);
  mounted.speedButton.click();
  mounted.speedButton.click();
  mounted.speedButton.click();
  assert.equal(state.settings.combatSpeed, 1);
  assert.equal(mounted.speedButton.textContent, '×1');
  assert.equal(saves, 3);

  mounted.actionButton.click();
  assert.equal(flees, 1);
  setCombatHudAction(mounted.hud, { label: 'Combat en cours', disabled: true });
  mounted.actionButton.click();
  assert.equal(flees, 1, 'disabled in-progress button must not flee');
  setCombatHudAction(mounted.hud, { label: 'Fermer', onAction: () => { closes++; } });
  mounted.actionButton.click();
  assert.equal(flees, 1, 'close must replace the stale flee handler');
  assert.equal(closes, 1);
  assert.equal(mounted.actionButton.textContent, 'Fermer');
}

// Shared runner: ordered steps complete exactly once and stop immediately when
// the owning combat generation is no longer active.
{
  const queued = [];
  const seen = [];
  let active = true;
  let completed = 0;
  const runner = createCombatReplayRunner({
    items: [{ type: 'switch' }, { type: 'attack' }, { type: 'faint' }],
    isActive: () => active,
    schedule: callback => queued.push(callback),
    onItem: item => seen.push(item.type),
    onComplete: () => { completed++; },
  });
  assert.equal(runner.start(), true);
  assert.equal(runner.start(), false);
  while (queued.length) queued.shift()();
  assert.deepEqual(seen, ['switch', 'attack', 'faint']);
  assert.equal(completed, 1);
  assert.equal(runner.isCompleted(), true);

  const staleQueue = [];
  const staleSeen = [];
  active = true;
  const staleRunner = createCombatReplayRunner({
    items: [{ type: 'attack' }],
    isActive: () => active,
    schedule: callback => staleQueue.push(callback),
    onItem: item => staleSeen.push(item.type),
  });
  staleRunner.start();
  active = false;
  staleQueue.shift()();
  assert.deepEqual(staleSeen, []);
}

// Shared presenter: both combat paths now rely on this one state/DOM mutation
// pipeline for switch, attack and faint events.
{
  const playerAnchor = makeElement();
  const enemyAnchor = makeElement();
  const combat = { active: { player: null, enemy: null } };
  const logs = [];
  const hits = [];
  const overlays = {};

  function makeOverlay(_anchor, side) {
    const overlay = { name: { textContent: '' }, fill: { style: {} }, txt: { textContent: '' } };
    overlays[side] = overlay;
    return overlay;
  }
  function setHpBar(overlay, hp, maxHp) {
    if (!overlay) return;
    overlay.fill.style.width = `${Math.round(hp / maxHp * 100)}%`;
    overlay.txt.textContent = `${hp}/${maxHp}`;
  }
  const motion = createSpriteMotion({ getProfile: () => MOTION_PROFILES.minimal });
  function renderSprite({ anchor, previous, src, className }) {
    const sprite = previous || makeElement('img');
    sprite.src = src;
    sprite.className = className;
    if (!sprite.parentNode) anchor.appendChild(sprite);
    motion.settle(sprite);
    return sprite;
  }

  const presenter = createCombatReplayPresenter({
    documentRef: fakeDocument,
    combat,
    playerAnchor,
    enemyOverlayAnchor: enemyAnchor,
    makeOverlay,
    setHpBar,
    renderSprite,
    speciesName: value => value.toUpperCase(),
    playerSpriteUrl: turn => `back-${turn.species_en}.png`,
    enemySpriteUrl: turn => `front-${turn.species_en}.png`,
    logLine: text => logs.push(text),
    formatAttack: turn => `${turn.attackerSpecies} attacks`,
    formatFaint: turn => `${turn.species_en} fainted`,
    playHitEffect: target => hits.push(target),
    motion,
  });

  presenter.handle({ type: 'switch', side: 'enemy', teamIndex: 0, species_en: 'alpha', level: 5, hp: 20, maxHp: 20 });
  assert.equal(combat.active.enemy.index, 0);
  assert.equal(presenter.getEnemySprite().src, 'front-alpha.png');
  presenter.handle({ type: 'attack', side: 'player', attackerSpecies: 'bravo', defenderIndex: 0, defenderHp: 7, defenderMaxHp: 20 });
  assert.equal(combat.active.enemy.hp, 7);
  assert.equal(overlays.enemy.txt.textContent, '7/20');
  assert.equal(hits.at(-1), presenter.getEnemySprite());
  presenter.handle({ type: 'faint', side: 'enemy', teamIndex: 0, species_en: 'alpha' });
  assert.equal(combat.active.enemy.hp, 0);
  assert.equal(motion.poseOf(presenter.getEnemySprite()), 'faint');
  presenter.handle({ type: 'switch', side: 'player', teamIndex: 1, species_en: 'charlie', level: 6, hp: 18, maxHp: 18 });
  assert.equal(combat.active.player.index, 1);
  assert.ok(presenter.getPlayerSpriteHost().querySelector('.combat-player-pk'));
  assert.deepEqual(logs, ['ALPHA entre en jeu !', 'bravo attacks', 'alpha fainted', 'CHARLIE entre en jeu !']);
}

// Séquence de combat complète (switch → coups → K.O. → switch suivant) rejouée à trois
// cadences, avec le vrai renderCombatPokemonSprite et le vrai moteur de poses. Famille #77/#93 :
// un sprite ne doit jamais rester invisible, tomber en K.O. sans raison ni garder la pose
// du Pokémon précédent.
for (const [label, gapMs] of [['x1', 600], ['x5', 120], ['x100', 6]]) {
  const clock = makeClock();
  const motion = createSpriteMotion({ getProfile: () => MOTION_PROFILES.full, ...clock });
  const anchor = makeElement();
  anchor.ownerDocument = { createElement: tag => makeElement(tag) };
  const enemyAnchor = makeElement();
  enemyAnchor.ownerDocument = anchor.ownerDocument;
  const combat = { active: { player: null, enemy: null } };
  const trace = [];

  const presenter = createCombatReplayPresenter({
    documentRef: anchor.ownerDocument,
    combat,
    playerAnchor: anchor,
    enemyOverlayAnchor: enemyAnchor,
    makeOverlay: () => ({ name: { textContent: '' }, fill: { style: {} }, txt: { textContent: '' } }),
    setHpBar: () => {},
    renderSprite: args => renderCombatPokemonSprite({ ...args, motion }),
    playerSpriteUrl: turn => `back-${turn.species_en}.png`,
    enemySpriteUrl: turn => `front-${turn.species_en}.png`,
    motion,
  });
  const step = turn => { presenter.handle(turn); trace.push(motion.poseOf(presenter.getEnemySprite())); clock.advance(gapMs); };

  step({ type: 'switch', side: 'player', teamIndex: 0, species_en: 'alpha', level: 5, hp: 30, maxHp: 30 });
  step({ type: 'switch', side: 'enemy', teamIndex: 0, species_en: 'delta', level: 5, hp: 20, maxHp: 20 });
  const first = presenter.getEnemySprite();
  assert.equal(motion.poseOf(first), gapMs >= 250 ? 'idle' : 'appear', `${label}: entry plays, then rests`);
  for (const hp of [14, 8]) {
    step({ type: 'attack', side: 'player', attackerSpecies: 'alpha', defenderIndex: 0, defenderHp: hp, defenderMaxHp: 20 });
  }
  step({ type: 'faint', side: 'enemy', teamIndex: 0, species_en: 'delta' });
  assert.equal(motion.poseOf(first), 'faint', `${label}: K.O. is held`);

  // Un effet de coup en retard (déjà en vol au moment du K.O.) ne relève pas le sprite.
  presenter.attackTurn({ type: 'attack', side: 'player', attackerSpecies: 'alpha', defenderIndex: 0, defenderHp: 0, defenderMaxHp: 20 });
  assert.equal(motion.poseOf(first), 'faint', `${label}: a late hit does not undo the K.O.`);

  // L'adversaire suivant réutilise le nœud : il repart de zéro, il ne reste pas K.O.
  presenter.handle({ type: 'switch', side: 'enemy', teamIndex: 1, species_en: 'echo', level: 6, hp: 25, maxHp: 25 });
  const second = presenter.getEnemySprite();
  assert.equal(second, first, `${label}: the sprite node is reused for the next opponent`);
  assert.equal(motion.poseOf(second), 'appear', `${label}: next opponent enters from a clean pose, not 'faint'`);
  assert.equal(second.src, 'front-echo.png');

  clock.advance(250);
  assert.equal(motion.poseOf(second), 'idle', `${label}: entry finishes, sprite rests visible`);
  presenter.attackTurn({ type: 'attack', side: 'player', attackerSpecies: 'alpha', defenderIndex: 1, defenderHp: 12, defenderMaxHp: 25 });
  assert.equal(motion.poseOf(second), 'hit');
  clock.advance(320);
  assert.equal(motion.poseOf(second), 'idle', `${label}: after a hit the sprite is back at rest (not replaying its entry)`);
  assert.equal(clock.pending(), 0, `${label}: no timer leaked`);
}

// Integration guard: standard and event entry points must both use the shared
// HUD, presenter and runner rather than reintroducing local turn interpreters.
{
  const source = await readFile(new URL('../modules/ui/zoneWindows.js', import.meta.url), 'utf8');
  assert.equal((source.match(/mountCombatHud\(\{/g) || []).length, 2);
  assert.equal((source.match(/onSpeed: handleCombatSpeedClick/g) || []).length, 2);
  assert.equal((source.match(/createCombatReplayPresenter\(\{/g) || []).length, 1);
  // Plus aucune animation de combat pilotée par des classes : tout passe par spriteMotion (#93).
  for (const file of ['zoneWindows.js', 'combatReplayDom.js', 'combatSequence.js']) {
    const text = await readFile(new URL(`../modules/ui/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /combat-hit|classList\??\.(add|remove)\([^)]*'fainted'/, `${file} must not drive combat animations with CSS classes`);
  }
  assert.doesNotMatch(source, /function playCombatHitEffect/);
  assert.equal((source.match(/const presenter = createZoneCombatReplayPresenter\(\{/g) || []).length, 2);
  assert.equal((source.match(/createCombatReplayRunner\(\{/g) || []).length, 2);
  assert.doesNotMatch(source, /function playSwitch\(/);
  assert.doesNotMatch(source, /addEventListener\('click'.*zchud-speed/);
  // Un clic sur un dresseur/raid/PNJ d'événement passe par _challengeSpawn : si le combat ne
  // s'ouvre pas, le spawn est relâché (sinon il restait marqué « défié » et inclicable).
  assert.equal((source.match(/_challengeSpawn\(\s*el,/g) || []).length, 4, 'définition + dresseur + raid + PNJ d’événement');
  assert.equal((source.match(/dataset\.challenged = '1'/g) || []).length, 1, 'le marquage « défié » n’existe que dans _challengeSpawn');
}

console.log('combat replay DOM: shared presenter, runner and button wiring OK');
