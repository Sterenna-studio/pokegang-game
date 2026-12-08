# PokéGang v0.7.1 — Smoother animations, roomier Zones tab

**itch.io devlog type:** Minor Update

A small update on top of v0.7.0: the Zones tab fits the itch.io window better, combat animations got a proper fix, harder tiers are easier to spot, and you can now choose how much things move.

## 🪟 A Zones tab that fits the itch.io window

In the standard itch.io frame (about 1200×800), your hideout and the zone windows used to end up stacked, so you scrolled past one to reach the other. They now **stay side by side whenever there is room**, and only wrap when the window really is too narrow. Nothing changes in the website version except where it was already cramped.

## ⚔️ Cleaner combat animations

Sprite animation in combat was driven by several effects that could step on each other: a Pokémon restarting from invisible after a hit, or the next opponent inheriting the previous one's knocked-out look. Earlier fixes patched the symptoms; this removes the cause. Each sprite now has **one animation state at a time** (appearing, idle, hit, knocked out), so hits flash and knock-outs stay put, at ×1, ×5 and ×100 speed. A new opponent now **fades in** instead of popping in.

## 🎛️ New setting: Animations

**Settings → Display → Animations**: *Auto*, *Full*, *Reduced* or *None*. It applies to combat and to the Vivarium and takes effect immediately.

- **Auto** (default) follows Low-spec mode and your system's "reduce motion" setting.
- **Reduced** swaps the bounces and shakes for simple fades.
- **None** shows every state without movement. The Vivarium stops bobbing too, and residents keep walking.

## ⚔️ Harder tiers are easier to spot

When a zone reaches **10 wins**, the little **⚔ button in its header** (where you pick the zone's difficulty tier) now **pops in gold** so you know where to click. It keeps glowing until you have opened the difficulty menu once. Nothing becomes harder on its own: the zone stays on the tier you chose. The effect follows the Animations setting above.

## 🏠 Vivarium, same look, tidier inside

Residents and visitors now move through the same animation system as combat: one thing at a time per Pokémon (walking, resting, bouncing when clicked), which avoids two behaviours fighting over the same sprite. You should not notice a difference, apart from the new setting above.

## 🔄 Your save is safe

**No need to start over.** Your save is kept as is; the new setting starts on *Auto*.

Thanks for the feedback. If an animation looks off, tell me which one and at what speed: it helps a lot.

— MutenRock

---

# 🇫🇷 PokéGang v0.7.1 — Animations plus propres, onglet Zones plus à l'aise

**Type de devlog itch.io :** Minor Update

Une petite mise à jour par-dessus la v0.7.0 : l'onglet Zones tient mieux dans la fenêtre itch.io, les animations de combat sont vraiment corrigées, les paliers plus durs se repèrent mieux, et vous pouvez désormais choisir à quel point ça bouge.

## 🪟 Un onglet Zones adapté à la fenêtre itch.io

Dans le cadre itch.io standard (environ 1200×800), votre base et les fenêtres de zone finissaient empilées : il fallait faire défiler pour passer de l'une à l'autre. Elles **restent maintenant côte à côte dès qu'il y a la place**, et ne passent à la ligne que si la fenêtre est vraiment trop étroite. Rien ne change sur la version du site, sauf là où c'était déjà à l'étroit.

## ⚔️ Des animations de combat plus propres

L'animation des sprites en combat reposait sur plusieurs effets qui pouvaient se marcher dessus : un Pokémon qui repart d'invisible après un coup, ou l'adversaire suivant qui hérite de l'aspect K.O. du précédent. Les correctifs précédents traitaient les symptômes ; celui-ci supprime la cause. Chaque sprite n'a plus maintenant **qu'un état d'animation à la fois** (apparition, repos, coup, K.O.) : les coups clignotent, les K.O. restent K.O., à ×1, ×5 comme à ×100. Un nouvel adversaire **apparaît en fondu** au lieu de surgir d'un coup.

## 🎛️ Nouveau réglage : Animations

**Paramètres → Affichage → Animations** : *Auto*, *Complètes*, *Réduites* ou *Aucune*. Il concerne le combat et le Vivarium, et s'applique immédiatement.

- **Auto** (par défaut) suit le mode léger et le réglage « réduire les animations » de votre système.
- **Réduites** remplace les rebonds et secousses par de simples fondus.
- **Aucune** affiche chaque état sans mouvement. Le Vivarium cesse aussi de « respirer », et les résidents continuent de marcher.

## ⚔️ Les paliers plus durs se repèrent mieux

Quand une zone atteint **10 victoires**, le petit **bouton ⚔ de son en-tête** (celui qui permet de choisir le palier de difficulté) **« pope » en doré** pour vous montrer où cliquer. Il continue de briller tant que vous n'avez pas ouvert une fois le menu de difficulté. Rien ne devient plus dur tout seul : la zone reste au palier que vous avez choisi. L'effet suit le réglage Animations ci-dessus.

## 🏠 Vivarium : même rendu, plus propre à l'intérieur

Résidents et visiteurs passent désormais par le même système d'animation que le combat : une seule chose à la fois par Pokémon (marche, repos, rebond au clic), ce qui évite que deux comportements se disputent le même sprite. Vous ne devriez rien remarquer, hormis le nouveau réglage ci-dessus.

## 🔄 Votre sauvegarde est en sécurité

**Pas besoin de recommencer.** Votre sauvegarde est conservée telle quelle ; le nouveau réglage démarre sur *Auto*.

Merci pour vos retours. Si une animation vous semble étrange, dites-moi laquelle et à quelle vitesse : ça aide énormément.

— MutenRock
