# Planche de données — zones, spawns et paliers de difficulté

Générée depuis le code (jeu v0.7 — open beta, 122 zones) par `node tools/build-zone-sheet.mjs`. Ne pas éditer à la main : `node tools/test-zone-spawn-table.mjs` échoue si cette planche n'est plus celle du code. Le même contenu, filtrable, est disponible dans le laboratoire (`tools/zone-data.html`).

Les pourcentages sont des **probabilités par apparition** (un spawn = un tirage unique, évalué dans l'ordre coffre → événement → élite → raid → dresseur → Pokémon). Les dernières colonnes donnent le rythme en apparitions par minute, sans bonus de niveau de zone.

## 1. Paramètres actuels

### Tranches du tirage de spawn
| Règle | Valeur | Condition |
| --- | --- | --- |
| Coffre | 5 % | 25 % pendant le boost Coffres |
| Événement | +8 % | zone au repos et ≥ 1 événement actif éligible |
| Élite | jusqu'à 18 % | maîtrise ≥ 2 (10 victoires dans la zone), zone avec élite |
| Raid | jusqu'à 40 % + bonus du palier | ≥ 2 agents dans la zone (ou 1 agent + le Boss) |
| Dresseur | jusqu'à 30 % | zone avec dresseurs |
| Dresseur (villes) | jusqu'à 55 % | zones de type ville |
| Pokémon | le reste |  |

### Choix de l'espèce
| Rareté | Poids |
| --- | --- |
| common | 10 |
| uncommon | 5 |
| rare | 2 |
| very_rare | 1 |
| inconnue | 5 |
| legendary | part visée ≈ 1.01 % du pool, partagée entre les légendaires |

rarePool (Safari…) : 10 % par spawn de Pokémon (30 % avec Rarescope, plafonné à 60 %). Rarescope : 50 % des spawns forcent une espèce rare/very_rare du pool.

### Paliers de difficulté
| Palier | Niveau + | Stats × | Potentiel + | Raid + | Triple raid | Argent × |
| --- | --- | --- | --- | --- | --- | --- |
| I | +0 | ×1.00 | +0 | +0 % | 0 % | ×1.00 |
| II | +3 | ×1.15 | +1 | +8 % | 0 % | ×1.25 |
| III | +8 | ×1.35 | +2 | +18 % | 15 % | ×1.60 |

Maîtrise d'une zone : palier II débloqué à 10 victoires, palier III à 50. Le palier joué est un choix (⚔), tier I par défaut.

### Shiny
Base 0.50 % · Aura 2.50 % (remplace la base) · Charme Chroma ×2 · bonus de zone plafonné à 2.50 %.

### Bonus de niveau de zone
| Niveau | Vitesse de spawn | Argent | Chance de rare |
| --- | --- | --- | --- |
| 1 | — | — | — |
| 2 | +5 % | — | — |
| 3 | +10 % | +5 % | — |
| 4 | +15 % | +10 % | +5 % |
| 5 | +20 % | +15 % | +10 % |
| 6 | +25 % | +20 % | +15 % |
| 7 | +30 % | +25 % | +20 % |
| 8 | +35 % | +30 % | +25 % |
| 9 | +40 % | +35 % | +30 % |
| 10 | +50 % | +50 % | +40 % |

## 2. Constats relevés en lisant le code

À valider côté design : ce sont des faits de lecture, pas des décisions.

- **`poolTiers` n'agit pas sur les spawns.** `regions-config.js` définit quels paliers de rareté s'ouvrent selon le niveau de zone (`getActivePoolTiers`), mais aucune fonction du jeu ne l'appelle : `spawnInZone` tire dans tout `zone.pool`, quel que soit le niveau de la zone.
- **Le champ `chance` des événements de zone n'est pas lu par `spawnInZone`.** La bande « événement » est fixe (8 %) et l'événement est tiré uniformément parmi les éligibles. `chance` ne sert qu'aux dons d'objets de quête (`questDrops.js`).
- **Avec un raid actif, les dresseurs ordinaires ne spawnent plus (hors villes).** La bande « raid » (jusqu'à 40 % + bonus) englobe celle des dresseurs (30 %) et passe avant : dès qu'une zone a ≥ 2 agents (ou 1 agent + le Boss), elle ne propose plus que des raids, des élites, des Pokémon et des coffres. En ville (55 %), il reste des dresseurs ordinaires aux paliers I et II seulement.
- **La bande « événement » (8 %) prend sur celle des dresseurs, pas sur celle des Pokémon.** Elle n'existe qu'à partir de la réputation minimale du premier événement actif (colonne « Événement »). Avant, les dresseurs ordinaires sont plus fréquents.
- **Le palier ne change pas les probabilités de spawn, sauf les raids** (+bonus). Il agit sur le niveau, les stats, le potentiel et l'argent des dresseurs.
- **Les élites ne dépendent pas du palier pour leur apparition**, seulement de la maîtrise (victoires), et un raid n'apparaît qu'avec ≥ 2 agents dans la zone.

## 3. Vue d'ensemble par zone

Zone sans élite ni raid. « Dresseur » : avant → après l'ouverture des événements. « Élite » : une fois la maîtrise ≥ 2. « Raid » : avec ≥ 2 agents dans la zone, par palier I / II / III (les dresseurs ordinaires disparaissent alors, cf. constats).

### Kanto
| Zone | Type | Rép. | Spawns/min | Pokémon | Dresseur | Coffre | Événement | Élite | Raid I / II / III | Pokémon/min |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Zone inconnue (`unknown_field`) | départ | 0 | 30 | 87.0 % | 0.0 % | 5 % | 8 % (rép. ≥ 150) | 0.0 % | 0 % / 0 % / 0 % | 26.10 |
| Route 1 (`route1`) | route | 0 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Forêt de Jade (`viridian_forest`) | route | 15 | 4.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 3.36 |
| Mont Sélénite (`mt_moon`) | route | 200 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Grotte Taupiqueur (`diglett_cave`) | route | 250 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Grotte Sombre (`rock_tunnel`) | route | 400 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Tour Pokémon (`pokemon_tower`) | route | 550 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |
| Centrale Électrique (`power_plant`) | route | 700 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |
| Îles Écume (`seafoam_islands`) | route | 800 | 3.6 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.52 |
| Route Victoire (`victory_road`) | route | 950 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Caverne Azurée (`unknown_cave`) | route | 1100 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |
| Argenta (`pewter_gym`) | ville | 150 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Azuria (`cerulean_gym`) | ville | 300 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Céladopole (`celadon_gym`) | ville | 450 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Parmanie (`fuchsia_gym`) | ville | 650 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Safrania (`saffron_gym`) | ville | 800 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Cramois'île (`cinnabar_gym`) | ville | 850 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Plateau Indigo (`indigo_plateau`) | ville | 1000 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Parc Safari (`safari_zone`) | spécial | 500 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Casino de Céladopole (`celadon_casino`) | spécial | 600 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Sylphe SARL (`silph_co`) | spécial | 900 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Jardin de Pallet (`pallet_garden`) | ville | 30 | 4.2 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.89 |
| Chenal 22 (`route22`) | route | 50 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| L'Océane (`ss_anne`) | spécial | 350 | 3.6 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.52 |
| Manoir Pokémon (`pokemon_mansion`) | spécial | 870 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Mt. Argenté (`mt_silver`) | route | 1200 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |
| Lavanville (`lavender_town`) | ville | 480 | 3 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.35 |

### Johto
| Zone | Type | Rép. | Spawns/min | Pokémon | Dresseur | Coffre | Événement | Élite | Raid I / II / III | Pokémon/min |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Route 29 (`route29`) | route | 0 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Routes 30 & 31 (`route30_31`) | route | 20 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Antre Noir (`dark_cave`) | route | 80 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Bois aux Chênes (`ilex_forest`) | route | 180 | 4.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 3.36 |
| Routes 36 & 37 (`route36_37`) | route | 280 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Mont Mortier (`mt_mortar`) | route | 380 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Routes 42 & 43 (`route42_43`) | route | 480 | 3.6 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.52 |
| Route de Glace (`ice_path`) | route | 650 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Routes 44, 45 & 46 (`route44_45_46`) | route | 700 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Mont Argenté (versant Johto) (`mt_silver_johto`) | route | 1100 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |
| Ecorfeuil (`violet_gym`) | ville | 50 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Azalée (`azalea_gym`) | ville | 150 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Doublonville (`goldenrod_gym`) | ville | 250 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Ecorcia (`ecruteak_gym`) | ville | 400 | 3 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.35 |
| Irisia (`cianwood_gym`) | ville | 500 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Oliville (`olivine_gym`) | ville | 560 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Acajou (`mahogany_gym`) | ville | 650 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Saquedenave (`blackthorn_gym`) | ville | 800 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Plateau Indigo (Johto) (`indigo_johto`) | ville | 1000 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Puits Ramoloss (`slowpoke_well`) | spécial | 130 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| QG Team Rocket Mahogany (`team_rocket_hq`) | spécial | 620 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Tour Radio Doublonville (`radio_tower`) | spécial | 700 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Ruines d'Alpha (`ruins_of_alph`) | spécial | 200 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Tour Cendrée (`burned_tower`) | spécial | 380 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Tour Carillon (`tin_tower`) | spécial | 950 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Parc National (`national_park`) | spécial | 270 | 4.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 3.36 |
| Parc Safari de Johto (`safari_johto`) | spécial | 450 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Tourb'Îles (`whirl_islands`) | spécial | 900 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Antre du Dragon (`dragons_den`) | spécial | 850 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Mont Argenté — Sommet (`mt_silver_summit`) | spécial | 1200 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |

### Hoenn
| Zone | Type | Rép. | Spawns/min | Pokémon | Dresseur | Coffre | Événement | Élite | Raid I / II / III | Pokémon/min |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Route 101 (`route101`) | route | 2000 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Bois de Bourg Épée (`petalburg_woods`) | route | 2050 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Routes 102 & 103 (`route102_103`) | route | 2100 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Grotte Granite (`granite_cave`) | route | 2180 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Routes 104, 105 & 106 (`route104_106`) | route | 2100 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Route 110 (`route110`) | route | 2300 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Route 111 & Désert de Maupos (`route111_desert`) | route | 2450 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Mont Cendreux (`mt_chimney`) | route | 2550 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Sentier Escarpé (`jagged_pass`) | route | 2700 | 3.6 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.52 |
| Routes 114 & 115 (`route114_115`) | route | 2800 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Route 119 (`route119`) | route | 2950 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Routes 120 & 121 (`route120_121`) | route | 3100 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Zone Safari Hoenn (`safari_hoenn`) | spécial | 3000 | 4.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 3.36 |
| Ligue Victoire Hoenn (`victory_road_hoenn`) | route | 3600 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Tour Céleste (`sky_pillar`) | spécial | 3500 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Laboratoire Spatial Devon (`laboratoire_spatial`) | building | 4500 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Bourg-en-Roc (`rustboro_gym`) | ville | 2050 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Hectorville (`dewford_gym`) | ville | 2200 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Falbarr (`mauville_gym`) | ville | 2350 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Lavandia (`lavaridge_gym`) | ville | 2600 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Bourg-Épée (`petalburg_gym`) | ville | 2750 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Brocélome (`fortree_gym`) | ville | 3000 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Moussîle (`mossdeep_gym`) | ville | 3200 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Blanche-Fontaine (`sootopolis_gym`) | ville | 3350 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Grand-Large (Ligue Hoenn) (`ever_grande_hoenn`) | ville | 3700 | 3 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.35 |
| QG Team Magma (`team_magma_hideout`) | spécial | 2850 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| QG Team Aqua (`team_aqua_hideout`) | spécial | 2900 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Caverne Originelle (`cave_of_origin`) | spécial | 3300 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Roche Ardente (`scorched_slab`) | spécial | 2650 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Grottes des Régis (`island_cave_ruins`) | spécial | 3400 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |

### Sinnoh
| Zone | Type | Rép. | Spawns/min | Pokémon | Dresseur | Coffre | Événement | Élite | Raid I / II / III | Pokémon/min |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Routes 201 & 202 (`route201_202`) | route | 4000 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Grottes Ventosses (`ravaged_path`) | route | 4050 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Forêt Éternelle (`eterna_forest`) | route | 4100 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Routes 205, 206 & 207 (`route205_207`) | route | 4150 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Mont Couronné (bas) (`mt_coronet_base`) | route | 4200 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Grand Marais (`great_marsh`) | spécial | 4350 | 4.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 3.36 |
| Routes 208, 209 & 210 (`route208_210`) | route | 4400 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Ruines de Bonheur (`solaceon_ruins`) | spécial | 4450 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Routes 211, 213, 214 & 215 (`route211_215`) | route | 4500 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Mont Couronné (sommet) (`mt_coronet_peak`) | route | 4600 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Île Acier (`iron_island`) | route | 4700 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Routes 216 & 217 (`route216_217`) | route | 4800 | 3.6 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.52 |
| Rives des Trois Lacs (`lake_trio_shores`) | spécial | 4900 | 3.6 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.52 |
| Routes 218, 219, 220 & 221 (`route218_221`) | route | 5000 | 4.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.94 |
| Ligue Victoire Sinnoh (`victory_road_sinnoh`) | route | 5600 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Pilier Axial (`spear_pillar`) | spécial | 5500 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |
| Grotte Sans Retour (`turnback_cave`) | spécial | 5400 | 1.8 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.26 |
| Orcebar (`oreburgh_gym`) | ville | 4050 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Vestigion (`eterna_gym`) | ville | 4150 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Joliberges (`veilstone_gym`) | ville | 4300 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Marékéble (`pastoria_gym`) | ville | 4450 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Arestia (`hearthome_gym`) | ville | 4550 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Joliberges (Canalave) (`canalave_gym`) | ville | 4700 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Blizargent (`snowpoint_gym`) | ville | 4900 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Rivamar (`sunyshore_gym`) | ville | 5100 | 3.6 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.62 |
| Ligue Pokémon Sinnoh (`pokemon_league_sinnoh`) | ville | 5700 | 3 | 45.0 % | 50.0 % → 42.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.35 |
| QG Team Galaxie (`galactic_hq`) | spécial | 4850 | 3 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 2.10 |
| Mont Ardent (`stark_mountain`) | spécial | 5200 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Source Abandon (`sendoff_spring`) | spécial | 5300 | 2.4 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 1.68 |
| Salle de l'Origine (`hall_of_origin`) | spécial | 5800 | 1.2 | 70.0 % | 25.0 % → 17.0 % | 5 % | 8 % (rép. ≥ 150) | 5.0 % | 22 % / 30 % / 40 % | 0.84 |

## 4. Dresseurs par palier

Niveaux des dresseurs ordinaires (tous types de la zone confondus), niveau de l'élite et récompense moyenne d'un dresseur ordinaire.

### Kanto
| Zone | Niv. I | Élite I | ₽ moy. I | Niv. II | Élite II | ₽ moy. II | Niv. III | Élite III | ₽ moy. III |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Route 1 | 12–21 | 18–32 ×2 | 20 | 15–24 | 21–35 ×2 | 26 | 20–29 | 26–40 ×2 | 32 |
| Forêt de Jade | 12–21 | 18–32 ×2 | 20 | 15–24 | 21–35 ×2 | 26 | 20–29 | 26–40 ×2 | 32 |
| Mont Sélénite | 16–39 | 30–50 ×4 | 100 | 19–42 | 33–53 ×4 | 125 | 24–47 | 38–58 ×4 | 160 |
| Grotte Taupiqueur | 12–27 | 22–38 ×3 | 39 | 15–30 | 25–41 ×3 | 49 | 20–35 | 30–46 ×3 | 62 |
| Grotte Sombre | 16–27 | 22–38 ×3 | 54 | 19–30 | 25–41 ×3 | 68 | 24–35 | 30–46 ×3 | 86 |
| Tour Pokémon | 16–39 | 30–50 ×4 | 111 | 19–42 | 33–53 ×4 | 139 | 24–47 | 38–58 ×4 | 177 |
| Centrale Électrique | 16–33 | 26–44 ×4 | 75 | 19–36 | 29–47 ×4 | 95 | 24–41 | 34–52 ×4 | 120 |
| Îles Écume | 16–33 | 26–44 ×4 | 75 | 19–36 | 29–47 ×4 | 95 | 24–41 | 34–52 ×4 | 120 |
| Route Victoire | 16–33 | 26–44 ×4 | 79 | 19–36 | 29–47 ×4 | 99 | 24–41 | 34–52 ×4 | 126 |
| Caverne Azurée | 32–57 | 42–68 ×4 | 6800 | 35–60 | 45–71 ×4 | 8500 | 40–65 | 50–76 ×4 | 10880 |
| Argenta | 12–27 | 22–38 ×3 | 30 | 15–30 | 25–41 ×3 | 38 | 20–35 | 30–46 ×3 | 47 |
| Azuria | 12–27 | 22–38 ×3 | 30 | 15–30 | 25–41 ×3 | 38 | 20–35 | 30–46 ×3 | 47 |
| Céladopole | 12–33 | 26–44 ×4 | 60 | 15–36 | 29–47 ×4 | 76 | 20–41 | 34–52 ×4 | 96 |
| Parmanie | 16–45 | 34–56 ×4 | 999 | 19–48 | 37–59 ×4 | 1249 | 24–53 | 42–64 ×4 | 1598 |
| Safrania | 16–33 | 26–44 ×4 | 78 | 19–36 | 29–47 ×4 | 97 | 24–41 | 34–52 ×4 | 124 |
| Cramois'île | 16–33 | 26–44 ×4 | 83 | 19–36 | 29–47 ×4 | 105 | 24–41 | 34–52 ×4 | 133 |
| Plateau Indigo | 20–39 | 30–50 ×4 | 146 | 23–42 | 33–53 ×4 | 183 | 28–47 | 38–58 ×4 | 233 |
| Parc Safari | 16–33 | 26–44 ×4 | 80 | 19–36 | 29–47 ×4 | 101 | 24–41 | 34–52 ×4 | 128 |
| Casino de Céladopole | 16–39 | 30–50 ×4 | 166 | 19–42 | 33–53 ×4 | 208 | 24–47 | 38–58 ×4 | 266 |
| Sylphe SARL | 20–39 | 30–50 ×4 | 221 | 23–42 | 33–53 ×4 | 276 | 28–47 | 38–58 ×4 | 353 |
| Jardin de Pallet | 12–21 | 18–32 ×2 | 20 | 15–24 | 21–35 ×2 | 26 | 20–29 | 26–40 ×2 | 32 |
| Chenal 22 | 12–21 | 18–32 ×2 | 23 | 15–24 | 21–35 ×2 | 29 | 20–29 | 26–40 ×2 | 36 |
| L'Océane | 16–27 | 22–38 ×3 | 54 | 19–30 | 25–41 ×3 | 68 | 24–35 | 30–46 ×3 | 87 |
| Manoir Pokémon | 16–33 | 26–44 ×4 | 83 | 19–36 | 29–47 ×4 | 105 | 24–41 | 34–52 ×4 | 133 |
| Mt. Argenté | 16–33 | 26–44 ×4 | 79 | 19–36 | 29–47 ×4 | 99 | 24–41 | 34–52 ×4 | 126 |
| Lavanville | 16–33 | 26–44 ×4 | 67 | 19–36 | 29–47 ×4 | 83 | 24–41 | 34–52 ×4 | 106 |

### Johto
| Zone | Niv. I | Élite I | ₽ moy. I | Niv. II | Élite II | ₽ moy. II | Niv. III | Élite III | ₽ moy. III |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Route 29 | 32–41 | 18–32 ×2 | 21 | 35–44 | 21–35 ×2 | 27 | 40–49 | 26–40 ×2 | 33 |
| Routes 30 & 31 | 33–42 | 18–32 ×2 | 20 | 36–45 | 21–35 ×2 | 26 | 41–50 | 26–40 ×2 | 32 |
| Antre Noir | 34–49 | 22–38 ×3 | 39 | 37–52 | 25–41 ×3 | 49 | 42–57 | 30–46 ×3 | 62 |
| Bois aux Chênes | 37–46 | 18–32 ×2 | 20 | 40–49 | 21–35 ×2 | 26 | 45–54 | 26–40 ×2 | 32 |
| Routes 36 & 37 | 40–55 | 22–38 ×3 | 29 | 43–58 | 25–41 ×3 | 36 | 48–63 | 30–46 ×3 | 46 |
| Mont Mortier | 47–58 | 22–38 ×3 | 54 | 50–61 | 25–41 ×3 | 68 | 55–66 | 30–46 ×3 | 86 |
| Routes 42 & 43 | 46–61 | 22–38 ×3 | 40 | 49–64 | 25–41 ×3 | 51 | 54–69 | 30–46 ×3 | 64 |
| Route de Glace | 55–66 | 22–38 ×3 | 49 | 58–69 | 25–41 ×3 | 62 | 63–74 | 30–46 ×3 | 79 |
| Routes 44, 45 & 46 | 52–73 | 26–44 ×4 | 50 | 55–76 | 29–47 ×4 | 63 | 60–81 | 34–52 ×4 | 80 |
| Mont Argenté (versant Johto) | 68–85 | 26–44 ×4 | 73 | 71–88 | 29–47 ×4 | 93 | 76–93 | 34–52 ×4 | 117 |
| Ecorfeuil | 34–43 | 18–32 ×2 | 22 | 37–46 | 21–35 ×2 | 28 | 42–51 | 26–40 ×2 | 35 |
| Azalée | 36–45 | 18–32 ×2 | 20 | 39–48 | 21–35 ×2 | 26 | 44–53 | 26–40 ×2 | 32 |
| Doublonville | 39–54 | 22–38 ×3 | 49 | 42–57 | 25–41 ×3 | 62 | 47–62 | 30–46 ×3 | 79 |
| Ecorcia | 48–65 | 26–44 ×4 | 84 | 51–68 | 29–47 ×4 | 105 | 56–73 | 34–52 ×4 | 134 |
| Irisia | 51–62 | 22–38 ×3 | 54 | 54–65 | 25–41 ×3 | 67 | 59–70 | 30–46 ×3 | 85 |
| Oliville | 52–69 | 26–44 ×4 | 77 | 55–72 | 29–47 ×4 | 96 | 60–77 | 34–52 ×4 | 122 |
| Acajou | 55–66 | 22–38 ×3 | 49 | 58–69 | 25–41 ×3 | 62 | 63–74 | 30–46 ×3 | 79 |
| Saquedenave | 59–76 | 26–44 ×4 | 79 | 62–79 | 29–47 ×4 | 99 | 67–84 | 34–52 ×4 | 126 |
| Plateau Indigo (Johto) | 69–100 | 42–68 ×4 | 3573 | 72–100 | 45–71 ×4 | 4467 | 77–100 | 50–76 ×4 | 5717 |
| Puits Ramoloss | 44–63 | 30–50 ×4 | 167 | 47–66 | 33–53 ×4 | 209 | 52–71 | 38–58 ×4 | 267 |
| QG Team Rocket Mahogany | 58–77 | 30–50 ×4 | 221 | 61–80 | 33–53 ×4 | 276 | 66–85 | 38–58 ×4 | 353 |
| Tour Radio Doublonville | 60–79 | 30–50 ×4 | 204 | 63–82 | 33–53 ×4 | 255 | 68–87 | 38–58 ×4 | 326 |
| Ruines d'Alpha | 42–53 | 22–38 ×3 | 60 | 45–56 | 25–41 ×3 | 76 | 50–61 | 30–46 ×3 | 96 |
| Tour Cendrée | 47–64 | 26–44 ×4 | 89 | 50–67 | 29–47 ×4 | 112 | 55–72 | 34–52 ×4 | 143 |
| Tour Carillon | 64–81 | 26–44 ×4 | 85 | 67–84 | 29–47 ×4 | 107 | 72–89 | 34–52 ×4 | 136 |
| Parc National | 40–49 | 18–32 ×2 | 21 | 43–52 | 21–35 ×2 | 27 | 48–57 | 26–40 ×2 | 33 |
| Parc Safari de Johto | 49–72 | 30–50 ×4 | 115 | 52–75 | 33–53 ×4 | 144 | 57–80 | 38–58 ×4 | 183 |
| Tourb'Îles | 62–79 | 26–44 ×4 | 75 | 65–82 | 29–47 ×4 | 95 | 70–87 | 34–52 ×4 | 120 |
| Antre du Dragon | 61–78 | 26–44 ×4 | 79 | 64–81 | 29–47 ×4 | 99 | 69–86 | 34–52 ×4 | 126 |
| Mont Argenté — Sommet | 71–88 | 26–44 ×4 | 79 | 74–91 | 29–47 ×4 | 99 | 79–96 | 34–52 ×4 | 126 |

### Hoenn
| Zone | Niv. I | Élite I | ₽ moy. I | Niv. II | Élite II | ₽ moy. II | Niv. III | Élite III | ₽ moy. III |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Route 101 | 67–76 | 18–32 ×2 | 20 | 70–79 | 21–35 ×2 | 26 | 75–84 | 26–40 ×2 | 32 |
| Bois de Bourg Épée | 68–77 | 18–32 ×2 | 20 | 71–80 | 21–35 ×2 | 26 | 76–85 | 26–40 ×2 | 32 |
| Routes 102 & 103 | 69–78 | 18–32 ×2 | 24 | 72–81 | 21–35 ×2 | 30 | 77–86 | 26–40 ×2 | 38 |
| Grotte Granite | 74–91 | 26–44 ×4 | 68 | 77–94 | 29–47 ×4 | 86 | 82–99 | 34–52 ×4 | 109 |
| Routes 104, 105 & 106 | 69–84 | 22–38 ×3 | 36 | 72–87 | 25–41 ×3 | 45 | 77–92 | 30–46 ×3 | 57 |
| Route 110 | 72–87 | 22–38 ×3 | 38 | 75–90 | 25–41 ×3 | 48 | 80–95 | 30–46 ×3 | 60 |
| Route 111 & Désert de Maupos | 78–95 | 26–44 ×4 | 67 | 81–98 | 29–47 ×4 | 84 | 86–100 | 34–52 ×4 | 107 |
| Mont Cendreux | 79–100 | 30–50 ×4 | 140 | 82–100 | 33–53 ×4 | 175 | 87–100 | 38–58 ×4 | 223 |
| Sentier Escarpé | 80–91 | 22–38 ×3 | 51 | 83–94 | 25–41 ×3 | 64 | 88–99 | 30–46 ×3 | 81 |
| Routes 114 & 115 | 81–98 | 26–44 ×4 | 97 | 84–100 | 29–47 ×4 | 121 | 89–100 | 34–52 ×4 | 155 |
| Route 119 | 83–100 | 26–44 ×4 | 99 | 86–100 | 29–47 ×4 | 124 | 91–100 | 34–52 ×4 | 159 |
| Routes 120 & 121 | 88–100 | 34–56 ×4 | 1105 | 91–100 | 37–59 ×4 | 1381 | 96–100 | 42–64 ×4 | 1768 |
| Zone Safari Hoenn | 88–100 | 30–50 ×4 | 179 | 91–100 | 33–53 ×4 | 224 | 96–100 | 38–58 ×4 | 286 |
| Ligue Victoire Hoenn | 91–100 | 30–50 ×4 | 125 | 94–100 | 33–53 ×4 | 156 | 99–100 | 38–58 ×4 | 199 |
| Tour Céleste | 94–100 | 30–50 ×4 | 131 | 97–100 | 33–53 ×4 | 164 | 100 | 38–58 ×4 | 210 |
| Laboratoire Spatial Devon | 100 | 26–44 ×4 | 99 | 100 | 29–47 ×4 | 124 | 100 | 34–52 ×4 | 158 |
| Bourg-en-Roc | 68–83 | 22–38 ×3 | 30 | 71–86 | 25–41 ×3 | 38 | 76–91 | 30–46 ×3 | 48 |
| Hectorville | 71–86 | 22–38 ×3 | 43 | 74–89 | 25–41 ×3 | 54 | 79–94 | 30–46 ×3 | 68 |
| Falbarr | 73–88 | 22–38 ×3 | 32 | 76–91 | 25–41 ×3 | 40 | 81–96 | 30–46 ×3 | 51 |
| Lavandia | 79–90 | 22–38 ×3 | 49 | 82–93 | 25–41 ×3 | 62 | 87–98 | 30–46 ×3 | 78 |
| Bourg-Épée | 76–97 | 26–44 ×4 | 70 | 79–100 | 29–47 ×4 | 88 | 84–100 | 34–52 ×4 | 112 |
| Brocélome | 84–100 | 26–44 ×4 | 97 | 87–100 | 29–47 ×4 | 121 | 92–100 | 34–52 ×4 | 155 |
| Moussîle | 90–100 | 38–62 ×4 | 1584 | 93–100 | 41–65 ×4 | 1980 | 98–100 | 46–70 ×4 | 2534 |
| Blanche-Fontaine | 88–100 | 26–44 ×4 | 73 | 91–100 | 29–47 ×4 | 92 | 96–100 | 34–52 ×4 | 117 |
| Grand-Large (Ligue Hoenn) | 98–100 | 38–62 ×4 | 2440 | 100 | 41–65 ×4 | 3050 | 100 | 46–70 ×4 | 3904 |
| QG Team Magma | 90–100 | 34–56 ×4 | 1740 | 93–100 | 37–59 ×4 | 2176 | 98–100 | 42–64 ×4 | 2784 |
| QG Team Aqua | 91–100 | 34–56 ×4 | 1740 | 94–100 | 37–59 ×4 | 2176 | 99–100 | 42–64 ×4 | 2784 |
| Caverne Originelle | 91–100 | 26–44 ×4 | 120 | 94–100 | 29–47 ×4 | 150 | 99–100 | 34–52 ×4 | 192 |
| Roche Ardente | 80–100 | 30–50 ×4 | 109 | 83–100 | 33–53 ×4 | 137 | 88–100 | 38–58 ×4 | 175 |
| Grottes des Régis | 89–100 | 26–44 ×4 | 73 | 92–100 | 29–47 ×4 | 91 | 97–100 | 34–52 ×4 | 116 |

### Sinnoh
| Zone | Niv. I | Élite I | ₽ moy. I | Niv. II | Élite II | ₽ moy. II | Niv. III | Élite III | ₽ moy. III |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Routes 201 & 202 | 92–100 | 18–32 ×2 | 20 | 95–100 | 21–35 ×2 | 26 | 100 | 26–40 ×2 | 32 |
| Grottes Ventosses | 97–100 | 26–44 ×4 | 67 | 100 | 29–47 ×4 | 83 | 100 | 34–52 ×4 | 106 |
| Forêt Éternelle | 94–100 | 22–38 ×3 | 32 | 97–100 | 25–41 ×3 | 40 | 100 | 30–46 ×3 | 51 |
| Routes 205, 206 & 207 | 95–100 | 22–38 ×3 | 39 | 98–100 | 25–41 ×3 | 49 | 100 | 30–46 ×3 | 62 |
| Mont Couronné (bas) | 100 | 30–50 ×4 | 136 | 100 | 33–53 ×4 | 170 | 100 | 38–58 ×4 | 217 |
| Grand Marais | 98–100 | 22–38 ×3 | 48 | 100 | 25–41 ×3 | 60 | 100 | 30–46 ×3 | 76 |
| Routes 208, 209 & 210 | 99–100 | 30–50 ×4 | 102 | 100 | 33–53 ×4 | 128 | 100 | 38–58 ×4 | 163 |
| Ruines de Bonheur | 100 | 30–50 ×4 | 153 | 100 | 33–53 ×4 | 191 | 100 | 38–58 ×4 | 244 |
| Routes 211, 213, 214 & 215 | 100 | 26–44 ×4 | 106 | 100 | 29–47 ×4 | 133 | 100 | 34–52 ×4 | 169 |
| Mont Couronné (sommet) | 100 | 30–50 ×4 | 186 | 100 | 33–53 ×4 | 232 | 100 | 38–58 ×4 | 297 |
| Île Acier | 100 | 26–44 ×4 | 67 | 100 | 29–47 ×4 | 83 | 100 | 34–52 ×4 | 106 |
| Routes 216 & 217 | 100 | 26–44 ×4 | 106 | 100 | 29–47 ×4 | 133 | 100 | 34–52 ×4 | 169 |
| Rives des Trois Lacs | 100 | 34–56 ×4 | 2138 | 100 | 37–59 ×4 | 2672 | 100 | 42–64 ×4 | 3420 |
| Routes 218, 219, 220 & 221 | 100 | 26–44 ×4 | 84 | 100 | 29–47 ×4 | 104 | 100 | 34–52 ×4 | 133 |
| Ligue Victoire Sinnoh | 100 | 30–50 ×4 | 149 | 100 | 33–53 ×4 | 186 | 100 | 38–58 ×4 | 238 |
| Pilier Axial | 100 | 42–68 ×4 | 3013 | 100 | 45–71 ×4 | 3766 | 100 | 50–76 ×4 | 4820 |
| Grotte Sans Retour | 100 | 30–50 ×4 | 200 | 100 | 33–53 ×4 | 250 | 100 | 38–58 ×4 | 320 |
| Orcebar | 93–100 | 22–38 ×3 | 39 | 96–100 | 25–41 ×3 | 49 | 100 | 30–46 ×3 | 62 |
| Vestigion | 95–100 | 22–38 ×3 | 32 | 98–100 | 25–41 ×3 | 40 | 100 | 30–46 ×3 | 51 |
| Joliberges | 97–100 | 26–44 ×4 | 77 | 100 | 29–47 ×4 | 96 | 100 | 34–52 ×4 | 123 |
| Marékéble | 100 | 26–44 ×4 | 84 | 100 | 29–47 ×4 | 104 | 100 | 34–52 ×4 | 133 |
| Arestia | 100 | 26–44 ×4 | 58 | 100 | 29–47 ×4 | 74 | 100 | 34–52 ×4 | 93 |
| Joliberges (Canalave) | 100 | 30–50 ×4 | 131 | 100 | 33–53 ×4 | 164 | 100 | 38–58 ×4 | 209 |
| Blizargent | 100 | 26–44 ×4 | 106 | 100 | 29–47 ×4 | 133 | 100 | 34–52 ×4 | 169 |
| Rivamar | 100 | 30–50 ×4 | 118 | 100 | 33–53 ×4 | 148 | 100 | 38–58 ×4 | 189 |
| Ligue Pokémon Sinnoh | 100 | 30–50 ×4 | 168 | 100 | 33–53 ×4 | 210 | 100 | 38–58 ×4 | 268 |
| QG Team Galaxie | 100 | 34–56 ×4 | 2510 | 100 | 37–59 ×4 | 3138 | 100 | 42–64 ×4 | 4016 |
| Mont Ardent | 100 | 30–50 ×4 | 148 | 100 | 33–53 ×4 | 185 | 100 | 38–58 ×4 | 237 |
| Source Abandon | 100 | 30–50 ×4 | 200 | 100 | 33–53 ×4 | 250 | 100 | 38–58 ×4 | 320 |
| Salle de l'Origine | 100 | 30–50 ×4 | 200 | 100 | 33–53 ×4 | 250 | 100 | 38–58 ×4 | 320 |

## 5. Aller plus loin

Les listes d'espèces avec probabilités (normal, Rarescope, zone niveau 10), le détail des dresseurs, élites et raids par palier sont dans les CSV `zone-species.csv`, `zone-trainers.csv`, `zone-tiers.csv` et dans `tools/zone-spawn-sheet.json` (lu par le laboratoire).

