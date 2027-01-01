# PokéGang — Audit des données joueurs, décembre 2026

**Établi le :** 1er janvier 2027 — lecture seule, agrégats uniquement.
**Période :** 2026-12-01 à 2026-12-31 (les 1–3 décembre recoupent l'audit précédent, ne pas additionner).
**Sources :** Supabase itch `ojklmobvafovftqvevzh` (analytics GA4 agrégés + comptes itch) et web `nmdjrcswlnydglrxaivx` (comptes web).
**Synchronisation :** 45 succès / 45 sur les 15 derniers jours, données jusqu'au 31/12.

## À traiter

1. **Bug en production (web) :** `playCombatHitEffect is not defined`, **4 268 occurrences** du 12 au 31/12 (un seul navigateur par jour, pic 25–27/12). Le commit `cdd3561` (refactor des animations, PR #107) a supprimé la fonction en laissant deux appels dans `modules/ui/zoneWindows.js` (combat automatique d'une zone ouverte). Effet : l'animation de coup ne se joue plus. Aucune occurrence sur itch, dont le build publié semble antérieur ; `pokegang-v0.7.1-itch.zip` présent sur le disque contient le bug. **Corrigé le 01/01/2027** (`7744cb5`, déployé sur le web).
2. **Attribution du trafic faussée (très probable) :** `analytics.js` envoie un paramètre d'événement nommé `source`, que GA4 interprète comme source de trafic. `window_error`, `team-picker`, `ui`, `agent-card` apparaissent comme sources d'acquisition (au moins 53 sessions).

## Audience

| | Sessions | Engagées |
| --- | ---: | ---: |
| itch, hors Limoges (géo inconnue incluse) | 355 | 186 (52 %) |
| site public, hors Limoges (géo inconnue incluse) | 57 | 55 |

- itch : 11,5 sessions/jour, contre 12,5 sur 18/11–03/12 : stable.
- Site public : hausse à partir du 21/12 (33 puis 14 sessions par semaine, contre 1 à 5 avant).
- Nouvelle source visible : `fangamedb.com`, 69 sessions, 37 engagées, 26 nouveaux utilisateurs.

## Lancements et activation (audience `external`)

| | itch | web |
| --- | ---: | ---: |
| `play_started` | 39 | 67 |
| `onboarding_started` | 11 | 8 |
| `starter_choice_completed` | 9 | 7 |
| `first_wild_capture` | 9 | 7 |
| `ambush_started` | 6 | 5 |
| `identity_completed` | 6 | 4 |
| `onboarding_completed` | 5 | 4 |

Comptes de jalons, pas un funnel individuel. La plus forte marche reste **première capture → embuscade** (itch 9 → 6, web 7 → 5), comme dans l'audit précédent.

## Jeu

| | itch | web |
| --- | ---: | ---: |
| Captures | 22 894 | 39 623 |
| dont manuelles | 14 % | 4 % |
| dont agents / fond | 80 % / 2 % | 16 % / 75 % |
| Combats d'agents perdus | 8 % | 5 % |
| Combats manuels gagnés | 98 % | 86 % |

- Très concentré : les 3 plus gros jours font 68 % des captures itch et 33 % des captures web ; 1 à 3 utilisateurs au maximum par jour. Ces volumes décrivent quelques joueurs actifs, pas un joueur moyen.
- `play_started` : 1,3 utilisateur en moyenne les jours où il y en a.
- Onglets découverts (itch / web) : Zones 39/67, Agents 22/35, PC 21/38, Marché 16/33, Classement 4/11, Compte 3/28.

## Comptes

| | itch | web |
| --- | ---: | ---: |
| Comptes (total / créés en décembre / connectés en décembre) | 18 / 9 / 9 | 15 / 1 / 2 |
| Joueurs synchronisés actifs en décembre | 6 | 2 |
| Réputation médiane / max (actifs) | 1 344 / 12 728 | 390 968 / 585 536 |
| Dex national médian / max (actifs) | 64 / 113 | 278 / 326 |
| Lignes de classement (dont anonymes) | 15 (4) | 18 (10) |

itch recrute de nouveaux comptes (9 en décembre contre 2 en novembre) ; le web repose sur quelques anciens joueurs très avancés. Les 4 lignes anonymes itch sont apparues depuis la réparation du classement (29/12). Les 10 lignes reconstituées sont toujours en place.

## Limites

- Rétention : les cohortes restent `platform=all` / `audience=unknown` (D1 9/236, D7 1/194) : ce n'est pas la rétention des joueurs.
- `game_version` vaut `v0.7 — open beta` partout : impossible de séparer 0.7.0 de 0.7.1.
- `audience=external` n'exclut que les testeurs marqués internes.

## Suites proposées

1. ~~Corriger `playCombatHitEffect`~~ (fait, `7744cb5`) ; étendre `check-dead-calls.mjs` aux appels de fonctions non définies.
2. Renommer le paramètre `source` des événements (ex. `action_source`), avec le mapping de synchronisation.
3. Observer la marche première capture → embuscade.
4. Segmenter la rétention sur `play_started`.
