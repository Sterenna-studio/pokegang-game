'use strict';

// Rendu texte de la planche (modules/systems/zoneSpawnTable.js) : Markdown pour la lecture,
// CSV pour les tableurs. Déterministe — aucune date ni valeur variable — pour que la planche
// versionnée ne change que lorsque le jeu change.

const pct = (v, digits = 1) => (v == null ? '—' : `${(v * 100).toFixed(digits)} %`);
const num = v => (v == null ? '—' : String(v));
const range = ([lo, hi]) => (lo === hi ? `${lo}` : `${lo}–${hi}`);
const roman = { 1: 'I', 2: 'II', 3: 'III' };

function mdTable(headers, rows) {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  return [head, sep, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');
}

const TYPE_LABEL = { route: 'route', city: 'ville', special: 'spécial', onboarding: 'départ' };

export function sheetToMarkdown(sheet) {
  const { constants: c, zones, meta } = sheet;
  const tiers = meta.tiers;
  const out = [];
  out.push('# Planche de données — zones, spawns et paliers de difficulté');
  out.push('');
  out.push(`Générée depuis le code (jeu ${meta.gameVersion ?? '?'}, ${meta.zoneCount} zones) par \`node tools/build-zone-sheet.mjs\`. Ne pas éditer à la main : `
    + '`node tools/test-zone-spawn-table.mjs` échoue si cette planche n\'est plus celle du code. '
    + 'Le même contenu, filtrable, est disponible dans le laboratoire (`tools/zone-data.html`).');
  out.push('');
  out.push('Les pourcentages sont des **probabilités par apparition** (un spawn = un tirage unique, évalué dans l\'ordre coffre → événement → élite → raid → dresseur → Pokémon). '
    + 'Les dernières colonnes donnent le rythme en apparitions par minute, sans bonus de niveau de zone.');
  out.push('');

  // ── Paramètres ────────────────────────────────────────────────────────────
  out.push('## 1. Paramètres actuels');
  out.push('');
  out.push('### Tranches du tirage de spawn');
  out.push(mdTable(['Règle', 'Valeur', 'Condition'], [
    ['Coffre', pct(c.spawnBands.chest, 0), `${pct(c.spawnBands.chestBoosted, 0)} pendant le boost Coffres`],
    ['Événement', `+${pct(c.spawnBands.event, 0)}`, 'zone au repos et ≥ 1 événement actif éligible'],
    ['Élite', `jusqu\'à ${pct(c.spawnBands.chest + c.spawnBands.elite, 0)}`, `maîtrise ≥ 2 (${c.masteryWins[2]} victoires dans la zone), zone avec élite`],
    ['Raid', `jusqu\'à ${pct(c.spawnBands.raidBase, 0)} + bonus du palier`, '≥ 2 agents dans la zone (ou 1 agent + le Boss)'],
    ['Dresseur', `jusqu\'à ${pct(c.spawnBands.trainer, 0)}`, 'zone avec dresseurs'],
    ['Dresseur (villes)', `jusqu\'à ${pct(c.spawnBands.city, 0)}`, 'zones de type ville'],
    ['Pokémon', 'le reste', ''],
  ]));
  out.push('');
  out.push('### Choix de l\'espèce');
  const rw = c.pokemonSpawn.rarityWeights;
  out.push(mdTable(['Rareté', 'Poids'], [
    ...Object.entries(rw).map(([k, v]) => [k, String(v)]),
    ['inconnue', String(c.pokemonSpawn.unknownRarityWeight)],
    ['legendary', `part visée ≈ ${pct(c.pokemonSpawn.legendaryShare, 2)} du pool, partagée entre les légendaires`],
  ]));
  out.push('');
  out.push(`rarePool (Safari…) : ${pct(c.pokemonSpawn.rarePoolBase, 0)} par spawn de Pokémon (${pct(c.pokemonSpawn.rarePoolRarescope, 0)} avec Rarescope, plafonné à ${pct(c.pokemonSpawn.rarePoolCap, 0)}). `
    + `Rarescope : ${pct(c.pokemonSpawn.rarescopeRareShare, 0)} des spawns forcent une espèce rare/very_rare du pool.`);
  out.push('');
  out.push('### Paliers de difficulté');
  out.push(mdTable(['Palier', 'Niveau +', 'Stats ×', 'Potentiel +', 'Raid +', 'Triple raid', 'Argent ×'],
    tiers.map(t => {
      const s = c.tierScaling[t];
      return [roman[t] ?? t, `+${s.levelBonus}`, `×${s.statMult.toFixed(2)}`, `+${s.potentialBoost}`, `+${pct(s.raidChanceBonus, 0)}`, pct(s.tripleRaidChance, 0), `×${s.rewardMult.toFixed(2)}`];
    })));
  out.push('');
  out.push(`Maîtrise d'une zone : palier II débloqué à ${c.masteryWins[2]} victoires, palier III à ${c.masteryWins[3]}. Le palier joué est un choix (⚔), tier I par défaut.`);
  out.push('');
  out.push('### Shiny');
  out.push(`Base ${pct(c.shiny.base, 2)} · Aura ${pct(c.shiny.aura, 2)} (remplace la base) · Charme Chroma ×${c.shiny.charmMult} · bonus de zone plafonné à ${pct(c.shiny.zoneBonusCap, 2)}.`);
  out.push('');
  out.push('### Bonus de niveau de zone');
  out.push(mdTable(['Niveau', 'Vitesse de spawn', 'Argent', 'Chance de rare'],
    Object.entries(c.zoneLevelBonuses).map(([lvl, b]) => [lvl, b.spawnRate ? `+${pct(b.spawnRate, 0)}` : '—', b.moneyMult ? `+${pct(b.moneyMult, 0)}` : '—', b.rareChance ? `+${pct(b.rareChance, 0)}` : '—'])));
  out.push('');

  // ── Constats ──────────────────────────────────────────────────────────────
  out.push('## 2. Constats relevés en lisant le code');
  out.push('');
  out.push('À valider côté design : ce sont des faits de lecture, pas des décisions.');
  out.push('');
  out.push('- **`poolTiers` n\'agit pas sur les spawns.** `regions-config.js` définit quels paliers de rareté s\'ouvrent selon le niveau de zone (`getActivePoolTiers`), mais aucune fonction du jeu ne l\'appelle : `spawnInZone` tire dans tout `zone.pool`, quel que soit le niveau de la zone.');
  out.push('- **Le champ `chance` des événements de zone n\'est pas lu par `spawnInZone`.** La bande « événement » est fixe (8 %) et l\'événement est tiré uniformément parmi les éligibles. `chance` ne sert qu\'aux dons d\'objets de quête (`questDrops.js`).');
  out.push("- **Avec un raid actif, les dresseurs ordinaires ne spawnent plus (hors villes).** La bande « raid » (jusqu'à 40 % + bonus) englobe celle des dresseurs (30 %) et passe avant : dès qu'une zone a ≥ 2 agents (ou 1 agent + le Boss), elle ne propose plus que des raids, des élites, des Pokémon et des coffres. En ville (55 %), il reste des dresseurs ordinaires aux paliers I et II seulement.");
  out.push("- **La bande « événement » (8 %) prend sur celle des dresseurs, pas sur celle des Pokémon.** Elle n'existe qu'à partir de la réputation minimale du premier événement actif (colonne « Événement »). Avant, les dresseurs ordinaires sont plus fréquents.");
  out.push('- **Le palier ne change pas les probabilités de spawn, sauf les raids** (+bonus). Il agit sur le niveau, les stats, le potentiel et l\'argent des dresseurs.');
  out.push('- **Les élites ne dépendent pas du palier pour leur apparition**, seulement de la maîtrise (victoires), et un raid n\'apparaît qu\'avec ≥ 2 agents dans la zone.');
  out.push('');

  // ── Vue d'ensemble par région ─────────────────────────────────────────────
  out.push('## 3. Vue d\'ensemble par zone');
  out.push('');
  out.push("Zone sans élite ni raid. « Dresseur » : avant → après l'ouverture des événements. « Élite » : une fois la maîtrise ≥ 2. « Raid » : avec ≥ 2 agents dans la zone, par palier I / II / III (les dresseurs ordinaires disparaissent alors, cf. constats).");
  out.push('');
  const regions = [...new Set(zones.map(z => z.region))];
  for (const region of regions) {
    const list = zones.filter(z => z.region === region && z.spawnsPerMin > 0);
    if (!list.length) continue;
    out.push(`### ${region}`);
    out.push(mdTable(
      ['Zone', 'Type', 'Rép.', 'Spawns/min', 'Pokémon', 'Dresseur', 'Coffre', 'Événement', 'Élite', 'Raid I / II / III', 'Pokémon/min'],
      list.map(z => {
        const std = z.tiers[1].categories.standard;
        const early = z.tiers[1].categories.early;
        const full = tiers.map(t => z.tiers[t].categories.raid);
        const trainer = std.trainer + std.cityTrainer;
        const earlyTrainer = early.trainer + early.cityTrainer;
        const minRep = z.events.length ? Math.min(...z.events.map(e => e.minRep)) : null;
        return [
          `${z.fr} (\`${z.id}\`)`, TYPE_LABEL[z.type] ?? z.type, num(z.rep), num(z.spawnsPerMin),
          pct(std.pokemon), earlyTrainer === trainer ? pct(trainer) : `${pct(earlyTrainer)} → ${pct(trainer)}`, pct(std.chest, 0),
          minRep == null ? '—' : `${pct(std.event, 0)} (rép. ≥ ${minRep})`,
          pct(z.tiers[1].categories.elite.elite),
          full.map(f => pct(f.raid, 0)).join(' / '),
          (z.spawnsPerMin * std.pokemon).toFixed(2),
        ];
      }),
    ));
    out.push('');
  }

  // ── Niveaux et récompenses par palier ─────────────────────────────────────
  out.push('## 4. Dresseurs par palier');
  out.push('');
  out.push('Niveaux des dresseurs ordinaires (tous types de la zone confondus), niveau de l\'élite et récompense moyenne d\'un dresseur ordinaire.');
  out.push('');
  for (const region of regions) {
    const list = zones.filter(z => z.region === region && z.trainerKeys.length > 0 && z.spawnsPerMin > 0);
    if (!list.length) continue;
    out.push(`### ${region}`);
    out.push(mdTable(
      ['Zone', ...tiers.flatMap(t => [`Niv. ${roman[t]}`, `Élite ${roman[t]}`, `₽ moy. ${roman[t]}`])],
      list.map(z => [
        `${z.fr}`,
        ...tiers.flatMap(t => {
          const d = z.tiers[t];
          const lo = Math.min(...d.trainers.map(x => x.level[0])), hi = Math.max(...d.trainers.map(x => x.level[1]));
          const rewards = d.trainers.map(x => x.rewardAvg);
          const avgReward = rewards.length ? Math.round(rewards.reduce((a, b) => a + b, 0) / rewards.length) : null;
          return [range([lo, hi]), d.elite ? `${range(d.elite.level)} ×${d.elite.teamSize}` : '—', num(avgReward)];
        }),
      ]),
    ));
    out.push('');
  }

  out.push('## 5. Aller plus loin');
  out.push('');
  out.push('Les listes d\'espèces avec probabilités (normal, Rarescope, zone niveau 10), le détail des dresseurs, élites et raids par palier sont dans les CSV `zone-species.csv`, `zone-trainers.csv`, `zone-tiers.csv` et dans `tools/zone-spawn-sheet.json` (lu par le laboratoire).');
  out.push('');
  return out.join('\n');
}

function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (headers, rows) => [headers.join(','), ...rows.map(r => r.map(csvCell).join(','))].join('\n') + '\n';
const p2 = v => (v == null ? '' : +(v * 100).toFixed(2));

export function sheetToCsvs(sheet) {
  const tiers = sheet.meta.tiers;
  const tierRows = [], speciesRows = [], trainerRows = [];
  for (const z of sheet.zones) {
    if (z.spawnsPerMin > 0) {
      for (const t of tiers) {
        const d = z.tiers[t];
        for (const scenario of ['standard', 'elite', 'raid']) {
          const cat = d.categories[scenario];
          const lo = d.trainers.length ? Math.min(...d.trainers.map(x => x.level[0])) : null;
          const hi = d.trainers.length ? Math.max(...d.trainers.map(x => x.level[1])) : null;
          const avgReward = d.trainers.length ? Math.round(d.trainers.reduce((a, x) => a + x.rewardAvg, 0) / d.trainers.length) : null;
          tierRows.push([
            z.id, z.region, z.type, z.rep, z.intervalSec, z.spawnsPerMin, t, scenario,
            p2(cat.pokemon), p2(cat.trainer), p2(cat.cityTrainer), p2(cat.chest), p2(cat.event), p2(cat.elite), p2(cat.raid),
            lo, hi, d.elite?.level[0] ?? null, d.elite?.level[1] ?? null, d.elite?.teamSize ?? null,
            d.scaling.rewardMult, avgReward,
            +(z.spawnsPerMin * cat.pokemon).toFixed(3), +(z.spawnsPerMin * (cat.trainer + cat.cityTrainer)).toFixed(3),
          ]);
        }
        for (const x of d.trainers) trainerRows.push([z.id, t, 'trainer', x.key, x.diff, x.teamSize, x.level[0], x.level[1], x.potential, x.reward[0], x.reward[1], x.rep]);
        if (d.elite) trainerRows.push([z.id, t, 'elite', d.elite.key, d.elite.diff, d.elite.teamSize, d.elite.level[0], d.elite.level[1], d.elite.potential, d.elite.reward[0], d.elite.reward[1], d.elite.rep]);
        if (d.raid) for (const m of d.raid.members) trainerRows.push([z.id, t, 'raid_member', m.key, null, m.teamSize, m.level[0], m.level[1], d.raid.potential, null, null, null]);
      }
    }
    if (z.species) {
      for (const [variant, data] of Object.entries(z.species)) {
        for (const s of data.species) speciesRows.push([z.id, z.region, s.en, s.rarity, variant, p2(s.probability), p2(s.fromPool), p2(s.fromRarePool)]);
      }
    }
  }
  return {
    'zone-tiers.csv': csv(
      ['zone', 'region', 'type', 'rep', 'interval_s', 'spawns_per_min', 'tier', 'scenario', 'pct_pokemon', 'pct_trainer', 'pct_city_trainer', 'pct_chest', 'pct_event', 'pct_elite', 'pct_raid',
        'trainer_lvl_min', 'trainer_lvl_max', 'elite_lvl_min', 'elite_lvl_max', 'elite_team', 'reward_mult', 'avg_trainer_reward', 'pokemon_per_min', 'trainer_per_min'],
      tierRows),
    'zone-species.csv': csv(['zone', 'region', 'species', 'rarity', 'variant', 'pct', 'pct_from_pool', 'pct_from_rare_pool'], speciesRows),
    'zone-trainers.csv': csv(['zone', 'tier', 'role', 'trainer', 'diff', 'team_size', 'lvl_min', 'lvl_max', 'potential', 'reward_min', 'reward_max', 'rep'], trainerRows),
  };
}
