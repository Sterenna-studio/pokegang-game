# PokéGang — essai Astra 6.3

Branche locale `exp/gpt-astra-improve`. Le parcours retenu va de la recherche d’un Pokémon à la gestion de ses doubles. Le risque le plus important était de vendre ou de faire évoluer des exemplaires masqués par le filtre.

## Parcours QA

Utiliser une partie de test avec le PC et le Pokédex débloqués, au moins quatre Pokémon et deux exemplaires d’une espèce avec des potentiels différents. Les vérifications de vente se font en annulant la confirmation.

### 1. Vérifier la portée des actions

La fiche d’une espèce reprenait toute l’espèce alors que la grille comptait uniquement les résultats filtrés. La fiche, les favoris, les aperçus d’évolution et la vente utilisent maintenant le même périmètre. La sélection de plusieurs groupes respecte aussi ce périmètre. Le montant exclut les exemplaires en pension, en formation, atteints du mal du pays ou invendables, en plus des protections existantes.

1. Dans **Pokémon → PC**, cocher **Grouper** et filtrer sur un potentiel présent dans les doubles. Cliquer sur l’espèce. Comparer le nombre de la carte, le total de la fiche et les étoiles de chaque ligne.
2. Marquer le groupe comme favori, puis effacer les filtres et décocher **Grouper**. Vérifier que le double d’un autre potentiel conserve son statut initial.
3. Revenir au mode groupé. Filtrer sur **Pension** ou **Formation**. La fiche ne doit proposer aucune vente. Répéter avec Ctrl + clic ou ⌘ + clic sur plusieurs espèces. Avec un filtre de potentiel et des exemplaires vendables, comparer le nombre et le prix au récapitulatif de confirmation, puis annuler.
4. Si un groupe contient un chromatique, cocher son inclusion dans la vente. Ouvrir un autre groupe et revenir. La case doit être décochée. Vérifier aussi après un changement de potentiel dans la fiche.

**Attention** aux commandes sous **Tout le PC**. Les évolutions de la barre d’outils et **Vendre max** gardent leurs propres critères sur toute la collection. Le réglage de vente automatique des chromatiques par les agents vaut pour toute l’espèce. Son libellé le précise.

Fichiers concernés — `modules/ui/pcPokedex.js`, `app.js`, `data/i18n-data.js`.

### 2. Sélectionner une plage et suivre les changements

Maj + clic cherchait les cartes dans une grille inexistante. La sélection suit maintenant l’identifiant du Pokémon dans la page affichée. Le cache comparait uniquement la longueur d’une chaîne, ce qui pouvait laisser des cartes obsolètes. Il compare désormais les données visibles des cartes ou les résumés par espèce.

1. Décocher **Grouper**. Cliquer sur la quatrième carte puis maintenir Maj et cliquer sur la première. Vérifier que quatre cartes sont marquées et que le panneau annonce quatre Pokémon.
2. Retirer une carte avec Ctrl + clic ou ⌘ + clic. Le total passe à trois. Changer de filtre ou saisir une recherche. Le panneau de sélection doit se fermer.
3. Choisir un Pokémon, changer son statut de favori et vérifier le badge. Si un Pokémon gagne un niveau, vérifier son infobulle au prochain rafraîchissement. En mode groupé, vérifier le maximum de l’espèce lorsque son meilleur niveau change.

Fichiers concernés — `modules/ui/pcPokedex.js`, `data/i18n-data.js`.

### 3. Retrouver un Pokémon

Les deux recherches reconnaissent les noms français et anglais et ignorent les accents, la casse et les espaces extérieurs. Le PC reconnaît aussi les surnoms. Un nombre seul permet la recherche partielle. Le préfixe `#` réserve la recherche au numéro exact.

1. Dans le Pokédex de Kanto, essayer **evoli**, **ÉVOLI** et **eevee**. La même case 133 doit rester. **#025** doit isoler Pikachu. La région choisie continue de limiter les résultats.
2. Dans le PC, renommer un Pokémon de test **Éclair**. Chercher **eclair**, puis une suite de lettres absente. Vérifier le compteur et le message **Aucun résultat**. Le compteur indique des individus, y compris en mode groupé.
3. Choisir un tri et un filtre, puis cliquer sur **Effacer les filtres**. La recherche se vide, le filtre revient à **Tous**, le tri reste et le curseur revient dans la recherche.
4. Laisser un filtre restrictif dans le PC. Depuis la fiche d’une espèce possédée dans le Pokédex, cliquer sur **Voir dans le PC**. La grille individuelle doit afficher tous ses exemplaires avec le numéro exact. Par exemple, **#151** exclut Mewtwo même si son nom contient Mew.
5. Refaire la recherche en anglais et à largeur de téléphone. Vérifier les indications des champs, le compteur, **Group** et **Clear filters**.

Fichiers concernés — `index.html`, `app.js`, `modules/ui/pcPokedex.js`, `data/i18n-data.js`.

## Limites et validation

- Aucun changement de sauvegarde, de migration, de prix, de probabilités, de combat ou de cadence. Les règles du marché restent inchangées. Aucun nouveau mode visuel expérimental.
- Changer la recherche ou le filtre efface volontairement la sélection. Maj + clic requiert une ancre visible sur la même page. Le tactile conserve ses commandes existantes.
- Une capture ou une évolution peut modifier un groupe entre deux rafraîchissements. Les exclusions des estimations devront rester synchronisées avec celles du marché si ses règles changent.
- `tools/test-pc-collection.mjs` exécute les rendus et gestionnaires avec un DOM simulé et une vente fictive. `CLAUDE.md` recense les 59 fichiers de test. Tous passent, ainsi que `check-events.js`, `check-dead-calls.mjs` et les vérifications de syntaxe des modules modifiés.
- Aucun navigateur lancé ni appel réseau. La disposition mobile, le rendu graphique et les interactions natives restent à vérifier en QA. Aucun déploiement, push ou export itch. Le hook local actualise automatiquement les empreintes HTML et `deploy-trigger.txt`.
