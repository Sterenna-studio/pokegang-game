# Playtest hotfix — retours d'un testeur (≈ 5 h de jeu)

Retour externe : le lien de confirmation du compte menait à `localhost`, les Agents
« perdaient tout le temps et baissaient la réputation », ils n'avaient qu'un Pokémon,
et passé un certain point les dresseurs étaient niv. ~40 contre une équipe Boss niv. 25.
Rien de tout cela n'est une erreur d'utilisation : chaque point a une cause dans le code.

## Causes et corrections

| # | Symptôme | Cause racine | Correction |
|---|---|---|---|
| 1 | Mail de confirmation → localhost | `supaSignUp` appelait `auth.signUp({ email, password })` sans `emailRedirectTo` : Supabase utilise alors le **Site URL** du Dashboard (localhost par défaut sur un projet neuf). Le code ne pouvait pas le corriger seul. | `modules/systems/authRedirect.js` choisit la cible (prod / QA / origine locale / prod pour itch) et `signUp` la passe. **Il faut aussi régler le Dashboard** — voir `docs/supabase-setup.md` §4. |
| 2 | Une défaite d'Agent baisse la réputation de 5 | `getCombatRepGain` renvoyait −5 sur toute défaite et le pipeline Agent/arrière-plan (y compris le rattrapage hors ligne) le passait tel quel à `applyCombatResult`. | Règle explicite (`canLoseReputation`) : seul un combat `initiatedBy: 'player'` peut perdre de la réputation. `agent`, `boss-auto` et tout inconnu : 0. `applyCombatResult` l'impose aussi. |
| 3 | « Ils ne peuvent avoir qu'un Pokémon » | Slots liés au grade : 1 jusqu'au niv. 25. Une recrue à 1 Pokémon perdait, ne gagnait aucune XP sur défaite et restait bloquée ; l'interface n'indiquait rien. | Slots par niveau (`AGENT_SLOT_UNLOCK_LEVELS` = [1, 5, 15]) : 1 à la recrue, 2e au niv. 5, 3e au niv. 15. Affichage « Slots d'équipe : n / 3 — prochain slot au niv. X », slots verrouillés étiquetés, annonce au déblocage, 30 % d'XP de consolation sur défaite. |
| 4 | Mur de difficulté « niv. 40 » | `getZoneDifficulty` retombait sur la **maîtrise** sans choix : à la 10e victoire d'une zone le palier II s'activait seul (+niveaux ET stats ×1,5), et les élites (diff+2, 4 Pokémon niv. 36-56 sur Route 1, ×5 un dresseur normal) apparaissaient. `selectedTier` n'avait aucune interface. | Un palier débloqué n'est jamais activé ; sélecteur ⚔ dans la zone ; élites/raids plafonnés par la zone ; paliers retunés (II ≈ ×1,3, III ≈ ×1,7 au lieu de ×1,7 / ×3,4) avec une prime d'argent (×1,25 / ×1,6). |

## Conseils du conseiller (vendre, entraîner, Agent qui perd)

Le conseiller (le transfuge, en bas à gauche) propose maintenant trois conseils ponctuels, avec une
notification une fois par session, le « ! » habituel, et un bouton d'action :

| Conseil | Déclencheur | Bouton |
|---|---|---|
| Vendre le surplus | ≥ 25 Pokémon et ≥ 8 ★1-2 strictement moins bons que le meilleur de leur espèce, hors équipes/pension/entraînement/favoris/chromatiques/légendaires/protégés | « Ouvrir la vente » : modal de vente en masse préselectionné sur ★1-2 |
| Revendre les doublons | ≥ 4 copies ★3-4 de moindre potentiel que le meilleur de l'espèce | Le même modal, préselectionné sur ★3-4 |
| Salle d'entraînement | ≥ 3 Pokémon ★3+ de niveau ≤ 20 au PC, et une place libre | Ouvre PC → Entraînement |
| Agent qui perd (≥ 3 défaites, plus de défaites que de victoires, combat actif) | déjà existant, texte réécrit | « Passer en capture seule » : coupe Combat et Raid, garde Capture |

Les chiffres annoncés (nombre, valeur marchande) viennent de `modules/systems/sellCandidates.js`, le même
filtre que le modal de vente — extrait du modal sans changer sa règle (sauf qu'un Pokémon « mal du pays »,
invendable, n'est plus proposé). Un conseil entendu ne se répète qu'à un palier supérieur ou une fois la
situation résolue puis réapparue (`discoveryProgress.advisorTips`, `modules/systems/advisorTips.js`).

## Spirale négative

Avant : défaite d'Agent → −5 REP → zone sous son seuil → **mode dégradé** (plus de Pokémon, coffres ni événements) → l'Agent continue de perdre. Après la correction 2, la
réputation ne baisse plus que sur des actions du joueur (défaite manuelle −5, interception de
collecte −3), et seulement jusqu'à 0. Le mode dégradé est **conservé** : il reste la
conséquence voulue d'une réputation qui chute, mais l'automatisation ne peut plus la
provoquer. Une zone déjà visitée reste accessible (`isZoneUnlocked`).

## Migration

- `selectedTier` invalide supprimé ; rien d'autre n'est écrit dans les zones (le dernier palier
  annoncé, `tierSeen`, se déduit des victoires : pas de re-notification zone par zone). Une zone à
  maîtrise 2/3 sans choix repasse **au palier I** (le palier précédent est à un clic) ; le
  conseiller propose l'explication une fois (`difficultyIntroShown`, défaut ajouté à
  `DEFAULT_STATE`, rattrapé par la fusion de `migrateSave`).
- Les Agents ne perdent aucun slot (la règle par niveau donne ≥ à l'ancienne).
- Pas d'incrément de `SAVE_SCHEMA_VERSION` : champs optionnels, tous rattrapés par `migrateSave`.

## Tests

`tools/test-auth-redirect.mjs`, `tools/test-agent-defeat-reputation.mjs`,
`tools/test-agent-slots.mjs`, `tools/test-zone-difficulty.mjs`, `tools/test-early-balance.mjs`
(imprime le tableau Route 1 / premières zones et échoue si un mur niv. 25 → 50 réapparaît).

## Risques d'équilibrage à observer avec de vrais joueurs

- Les raids restent la rencontre la plus dure d'une zone à 2 Agents (≈ ×4 un dresseur normal) ; ils
  ne sont déclenchés qu'avec ≥ 2 Agents (ou Agent + Boss).
- Les élites des zones avancées ont été plafonnées (jusqu'à −15 % de puissance en fin de partie).
- La prime ×1,25 / ×1,6 est une première valeur ; surveiller l'argent/heure aux paliers II-III.
- L'énergie d'Agent (−2 par défaite, prison à 0) reste la sanction d'automatisation : à surveiller
  si des Agents récents finissent encore en prison trop souvent.
