// Le lien de confirmation e-mail ne doit jamais ramener le joueur sur localhost
// en production. Run: node tools/test-auth-redirect.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ITCH_GAME_URL, PRODUCTION_SITE_URL, resolveAuthRedirectUrl } from '../modules/systems/authRedirect.js';

const at = (hostname, origin = `https://${hostname}`) => ({ hostname, origin });

// ── Production : toujours l'URL canonique, même vue en http ou sur un port ──
assert.equal(PRODUCTION_SITE_URL, 'https://pokegang.sterenna.fr/');
assert.equal(resolveAuthRedirectUrl(at('pokegang.sterenna.fr')), PRODUCTION_SITE_URL);
assert.equal(resolveAuthRedirectUrl(at('POKEGANG.sterenna.fr')), PRODUCTION_SITE_URL);
assert.equal(
  resolveAuthRedirectUrl(at('pokegang.sterenna.fr', 'http://pokegang.sterenna.fr:8080')),
  PRODUCTION_SITE_URL,
);

// ── itch.io : retour sur la page itch du jeu (projet Supabase dédié, comptes distincts du site) ──
assert.equal(ITCH_GAME_URL, 'https://sterenna.itch.io/pokegang');
for (const host of ['html-classic.itch.zone', 'v6p9d9t4.ssl.hwcdn.st', 'sterenna.itch.io']) {
  assert.equal(resolveAuthRedirectUrl(at(host)), ITCH_GAME_URL, `itch host ${host}`);
}

// ── hôtes inconnus : retour sur le site, jamais sur une iframe ni localhost ──
for (const host of ['preview.example.org', 'notitch.io.evil.example', '']) {
  assert.equal(resolveAuthRedirectUrl(at(host)), PRODUCTION_SITE_URL, `host ${JSON.stringify(host)}`);
}
assert.equal(resolveAuthRedirectUrl(null), PRODUCTION_SITE_URL);
assert.equal(resolveAuthRedirectUrl(undefined), PRODUCTION_SITE_URL);
// Sans location global (Node), le défaut retombe aussi sur la production.
assert.equal(resolveAuthRedirectUrl(), PRODUCTION_SITE_URL);

// ── QA : sa propre origine, pour tester le flux complet ──
assert.equal(resolveAuthRedirectUrl(at('lab.sterenna.fr')), 'https://lab.sterenna.fr/');

// ── Dev : l'origine courante, port variable compris, rien de codé en dur ──
assert.equal(resolveAuthRedirectUrl(at('localhost', 'http://localhost:8080')), 'http://localhost:8080/');
assert.equal(resolveAuthRedirectUrl(at('127.0.0.1', 'http://127.0.0.1:5500')), 'http://127.0.0.1:5500/');
assert.equal(resolveAuthRedirectUrl(at('app.localhost', 'http://app.localhost:3000/')), 'http://app.localhost:3000/');
// Un hostname local sans origine exploitable (file://, "null") ne doit pas produire d'URL cassée.
assert.equal(resolveAuthRedirectUrl({ hostname: 'localhost', origin: 'null' }), PRODUCTION_SITE_URL);

// ── Aucun chemin de production ne peut résoudre vers du local ──
for (const host of ['pokegang.sterenna.fr', 'html-classic.itch.zone', 'lab.sterenna.fr', 'example.com']) {
  const url = resolveAuthRedirectUrl(at(host));
  assert.doesNotMatch(url, /localhost|127\.0\.0\.1|\[::1\]/i, `production-like host ${host} -> ${url}`);
}

// ── Le module ne code aucune URL locale en dur (seulement une détection par regex) ──
const moduleSource = readFileSync(new URL('../modules/systems/authRedirect.js', import.meta.url), 'utf8');
assert.doesNotMatch(moduleSource, /https?:\/\/(localhost|127\.0\.0\.1)/i);

// ── signUp passe bien la cible explicite (garde contre un retour à l'appel nu) ──
const cloud = readFileSync(new URL('../modules/systems/cloudAccount.js', import.meta.url), 'utf8');
assert.match(cloud, /import \{ resolveAuthRedirectUrl \} from '\.\/authRedirect\.js'/);
const signUp = cloud.match(/auth\.signUp\(\{[\s\S]*?\}\);/)?.[0] ?? '';
assert.match(signUp, /emailRedirectTo:\s*resolveAuthRedirectUrl\(\)/, 'signUp must set emailRedirectTo');
assert.equal((cloud.match(/auth\.signUp\(/g) || []).length, 1, 'un seul chemin d\'inscription');

console.log('auth redirect: production/itch/QA/dev resolution and signUp wiring OK');
