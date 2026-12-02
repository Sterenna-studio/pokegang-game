// ════════════════════════════════════════════════════════════════
//  AUTH REDIRECT — où le lien de confirmation e-mail ramène le joueur
//
//  Sans `emailRedirectTo`, Supabase Auth renvoie vers le « Site URL » du
//  Dashboard : si celui-ci pointe sur localhost (défaut d'un projet neuf),
//  le lien du mail de confirmation ouvre localhost chez le joueur.
//  signUp() doit donc toujours passer une cible explicite.
//
//  Règles :
//   - pokegang.sterenna.fr  → URL de production canonique, quel que soit
//                              le protocole/port avec lequel la page a été vue ;
//   - lab.sterenna.fr (QA)  → sa propre origine, pour tester le flux de bout en bout ;
//   - localhost / *.localhost → l'origine courante (dev : le serveur local
//                              tourne sur un port variable, rien n'est codé en dur) ;
//   - itch.io (iframe *.itch.zone, *.hwcdn.st, *.itch.io) → la page itch du jeu. itch utilise un
//     projet Supabase DÉDIÉ (ojklmobv…, cf. nitro-supabase.js), distinct de celui du site
//     (nmdjrcsw…, via Nitro) : un compte créé sur itch n'existe pas sur le site, donc le lien de
//     confirmation doit ramener le joueur là où il pourra se connecter ;
//   - tout autre hôte inconnu → URL de production.
//
//  Supabase ne suit `emailRedirectTo` que s'il figure dans « Redirect URLs » ;
//  sinon il retombe sur le Site URL sans erreur. Le Dashboard doit donc aussi
//  être configuré (voir docs/supabase-setup.md, section 4).
// ════════════════════════════════════════════════════════════════

export const PRODUCTION_SITE_URL = 'https://pokegang.sterenna.fr/';
export const ITCH_GAME_URL = 'https://sterenna.itch.io/pokegang';

const PRODUCTION_HOST = 'pokegang.sterenna.fr';
const QA_HOST = 'lab.sterenna.fr';
// Même détection que modules/nitro/nitro-supabase.js (_isItchRuntime).
const isItchHost = host => host.endsWith('.itch.io') || host.includes('itch.zone') || host.endsWith('.hwcdn.st');
const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\]|::1|[a-z0-9-]+\.localhost)$/i;

/**
 * @param {{ hostname?: string, origin?: string } | null | undefined} [loc]
 *        Défaut : globalThis.location (injectable pour les tests).
 * @returns {string} URL absolue, terminée par « / ».
 */
export function resolveAuthRedirectUrl(loc = globalThis.location) {
  const host = String(loc?.hostname || '').toLowerCase();
  if (host === PRODUCTION_HOST) return PRODUCTION_SITE_URL;
  if (host === QA_HOST) return `https://${QA_HOST}/`;
  if (isItchHost(host)) return ITCH_GAME_URL;
  if (LOCAL_HOST_RE.test(host) && /^https?:\/\//i.test(loc?.origin || '')) {
    return `${loc.origin.replace(/\/+$/, '')}/`;
  }
  return PRODUCTION_SITE_URL;
}
