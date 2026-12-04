import { openLab } from './lab-access.js';

// Page du laboratoire : affiche tools/zone-spawn-sheet.json (généré depuis le code par
// tools/build-zone-sheet.mjs). Tout est inséré via textContent : aucune donnée n'est interprétée comme HTML.

const $ = selector => document.querySelector(selector);
const ROMAN = { 1: 'I', 2: 'II', 3: 'III' };
const SCENARIOS = {
  early: ['Début de partie', 'Réputation sous le seuil du premier événement : pas d’événement, ni élite, ni raid.'],
  standard: ['Événements actifs', 'Réputation suffisante pour les événements ; zone neuve (pas d’élite), sans raid.'],
  elite: ['Maîtrise ≥ 2 (élite)', 'Les élites apparaissent (10 victoires dans la zone).'],
  raid: ['Raid (≥ 2 agents)', 'Les raids s’ajoutent : ils englobent la bande des dresseurs ordinaires (hors villes).'],
};
const VARIANTS = { normal: 'Normal', rarescope: 'Avec Rarescope', atZoneLevel10: 'Zone niveau 10' };
const TYPE_LABEL = { route: 'route', city: 'ville', special: 'spécial', onboarding: 'départ', building: 'bâtiment' };
const pct = (v, digits = 1) => (v == null ? '—' : `${(v * 100).toFixed(digits)} %`);
const range = ([lo, hi]) => (lo === hi ? `${lo}` : `${lo}–${hi}`);

function cell(tag, value, className) {
  const el = document.createElement(tag);
  el.textContent = value;
  if (className) el.className = className;
  return el;
}
function fillTable(table, headers, rows, { onSort = null, sortKey = null, sortDir = 1 } = {}) {
  const head = table.querySelector('thead'); head.replaceChildren();
  const tr = document.createElement('tr');
  headers.forEach(h => {
    const th = cell('th', h.label + (sortKey === h.key ? (sortDir > 0 ? ' ▲' : ' ▼') : ''), h.numeric ? 'n' : '');
    if (onSort && h.key) { th.tabIndex = 0; th.style.cursor = 'pointer'; th.onclick = () => onSort(h.key); th.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSort(h.key); } }; }
    tr.append(th);
  });
  head.append(tr);
  const body = table.querySelector('tbody'); body.replaceChildren();
  for (const row of rows) {
    const r = document.createElement('tr');
    row.cells.forEach((v, i) => r.append(cell('td', v, headers[i].numeric ? 'n' : '')));
    if (row.onClick) { r.style.cursor = 'pointer'; r.tabIndex = 0; r.onclick = row.onClick; r.onkeydown = e => { if (e.key === 'Enter') row.onClick(); }; }
    if (row.selected) r.style.background = '#2a2b30';
    body.append(r);
  }
}
function fillSelect(select, options, value) {
  select.replaceChildren(...options.map(([v, label]) => { const o = document.createElement('option'); o.value = v; o.textContent = label; return o; }));
  select.value = value;
}
function kvTable(title, headers, rows) {
  const wrap = document.createElement('div');
  wrap.append(cell('h3', title));
  const scroll = document.createElement('div'); scroll.className = 'table-scroll';
  const table = document.createElement('table'); table.append(document.createElement('thead'), document.createElement('tbody'));
  fillTable(table, headers.map(label => ({ label })), rows.map(cells => ({ cells })));
  scroll.append(table); wrap.append(scroll);
  return wrap;
}

if (openLab()) {
  let sheet;
  try {
    const response = await fetch('./zone-spawn-sheet.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(String(response.status));
    sheet = await response.json();
  } catch (error) {
    $('#status').textContent = `Planche introuvable (${error.message}). Générer : node tools/build-zone-sheet.mjs`;
    $('#status').className = 'error';
    throw error;
  }
  $('#status').textContent = `${sheet.zones.filter(z => z.spawnsPerMin > 0).length} zones · jeu ${sheet.meta.gameVersion}.`;

  const view = { region: '', type: '', q: '', tier: 1, scenario: 'standard', sort: { key: 'rep', dir: 1 }, selected: null, variant: 'normal' };
  const regions = [...new Set(sheet.zones.map(z => z.region))];
  const types = [...new Set(sheet.zones.filter(z => z.spawnsPerMin > 0).map(z => z.type))];
  fillSelect($('#fRegion'), [['', 'Toutes'], ...regions.map(r => [r, r])], '');
  fillSelect($('#fType'), [['', 'Tous'], ...types.map(t => [t, TYPE_LABEL[t] ?? t])], '');
  fillSelect($('#fTier'), sheet.meta.tiers.map(t => [String(t), `Palier ${ROMAN[t]}`]), '1');
  fillSelect($('#fScenario'), Object.entries(SCENARIOS).map(([k, [label]]) => [k, label]), view.scenario);
  fillSelect($('#fVariant'), Object.entries(VARIANTS), view.variant);

  const cat = z => z.tiers[view.tier].categories[view.scenario];
  const trainerLevels = z => {
    const list = z.tiers[view.tier].trainers;
    return list.length ? [Math.min(...list.map(t => t.level[0])), Math.max(...list.map(t => t.level[1]))] : null;
  };
  const avgReward = z => {
    const list = z.tiers[view.tier].trainers;
    return list.length ? Math.round(list.reduce((s, t) => s + t.rewardAvg, 0) / list.length) : null;
  };
  const COLUMNS = [
    { key: 'name', label: 'Zone', get: z => z.fr, text: z => `${z.fr} (${z.id})` },
    { key: 'region', label: 'Région', get: z => z.region, text: z => z.region },
    { key: 'type', label: 'Type', get: z => z.type, text: z => TYPE_LABEL[z.type] ?? z.type },
    { key: 'rep', label: 'Rép.', numeric: true, get: z => z.rep, text: z => z.rep },
    { key: 'spm', label: 'Spawns/min', numeric: true, get: z => z.spawnsPerMin, text: z => z.spawnsPerMin },
    { key: 'pokemon', label: 'Pokémon', numeric: true, get: z => cat(z).pokemon, text: z => pct(cat(z).pokemon) },
    { key: 'trainer', label: 'Dresseur', numeric: true, get: z => cat(z).trainer + cat(z).cityTrainer, text: z => pct(cat(z).trainer + cat(z).cityTrainer) },
    { key: 'chest', label: 'Coffre', numeric: true, get: z => cat(z).chest, text: z => pct(cat(z).chest, 0) },
    { key: 'event', label: 'Événement', numeric: true, get: z => cat(z).event, text: z => pct(cat(z).event, 0) },
    { key: 'elite', label: 'Élite', numeric: true, get: z => cat(z).elite, text: z => pct(cat(z).elite) },
    { key: 'raid', label: 'Raid', numeric: true, get: z => cat(z).raid, text: z => pct(cat(z).raid, 0) },
    { key: 'ppm', label: 'Pokémon/min', numeric: true, get: z => z.spawnsPerMin * cat(z).pokemon, text: z => (z.spawnsPerMin * cat(z).pokemon).toFixed(2) },
    { key: 'lvl', label: 'Niv. dresseurs', numeric: true, get: z => trainerLevels(z)?.[1] ?? -1, text: z => (trainerLevels(z) ? range(trainerLevels(z)) : '—') },
    { key: 'reward', label: '₽ moyen', numeric: true, get: z => avgReward(z) ?? -1, text: z => avgReward(z) ?? '—' },
  ];

  function visibleZones() {
    const q = view.q.trim().toLowerCase();
    return sheet.zones.filter(z => z.spawnsPerMin > 0
      && (!view.region || z.region === view.region)
      && (!view.type || z.type === view.type)
      && (!q || z.fr.toLowerCase().includes(q) || z.en.toLowerCase().includes(q) || z.id.includes(q)));
  }

  function renderZones() {
    const col = COLUMNS.find(c => c.key === view.sort.key) ?? COLUMNS[0];
    const zones = visibleZones().sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return order * view.sort.dir || a.id.localeCompare(b.id);
    });
    fillTable($('#zones'), COLUMNS, zones.map(z => ({
      cells: COLUMNS.map(c => String(c.text(z))),
      selected: z.id === view.selected,
      onClick: () => { view.selected = z.id; renderZones(); renderDetail(); $('#detail').scrollIntoView({ block: 'nearest' }); },
    })), { sortKey: view.sort.key, sortDir: view.sort.dir, onSort: key => { view.sort = { key, dir: view.sort.key === key ? -view.sort.dir : 1 }; renderZones(); } });
    $('#scenarioHelp').textContent = `${SCENARIOS[view.scenario][0]} — ${SCENARIOS[view.scenario][1]} ${zones.length} zone(s) affichée(s).`;
  }

  function renderDetail() {
    const z = sheet.zones.find(x => x.id === view.selected);
    $('#detail').hidden = !z;
    if (!z) return;
    $('#detailTitle').textContent = `${z.fr} · ${z.en} (${z.id})`;
    const events = z.events.length ? z.events.map(e => `${e.id} (rép. ≥ ${e.minRep})`).join(', ') : 'aucun';
    $('#detailFacts').textContent = `${z.region} · ${TYPE_LABEL[z.type] ?? z.type} · réputation ${z.rep} · 1 spawn toutes les ${z.intervalSec} s (${z.spawnsPerMin}/min) · pool ${z.poolSize} espèces`
      + (z.rarePoolSize ? ` + rarePool ${z.rarePoolSize}` : '') + ` · investissement ${z.investCost} ₽ · événements : ${events}.`;

    fillTable($('#tierTable'), [
      { label: 'Palier' }, { label: 'Niv. dresseurs', numeric: true }, { label: 'Potentiel ★', numeric: true }, { label: 'Élite (niv. × Pokémon)', numeric: true },
      { label: 'Élite ₽', numeric: true }, { label: 'Raid (dresseurs)' }, { label: 'Raid %', numeric: true }, { label: 'Dresseur %', numeric: true }, { label: 'Argent ×', numeric: true },
    ], sheet.meta.tiers.map(t => {
      const d = z.tiers[t], levels = d.trainers.length ? [Math.min(...d.trainers.map(x => x.level[0])), Math.max(...d.trainers.map(x => x.level[1]))] : null;
      const c = d.categories[view.scenario];
      return {
        selected: t === view.tier,
        cells: [ROMAN[t], levels ? range(levels) : '—', d.trainers[0]?.potential ?? '—',
          d.elite ? `${range(d.elite.level)} × ${d.elite.teamSize}` : '—', d.elite ? range(d.elite.reward) : '—',
          d.raid ? d.raid.trainers : '—', pct(c.raid, 0), pct(c.trainer + c.cityTrainer), `×${d.scaling.rewardMult}`],
      };
    }));

    const d = z.tiers[view.tier];
    const trainerRows = d.trainers.map(t => ({ cells: ['ordinaire', `${t.fr} (${t.key})`, t.diff, t.teamSize, range(t.level), t.potential, range(t.reward), t.rep] }));
    if (d.elite) trainerRows.push({ cells: ['élite', `${d.elite.fr} (${d.elite.key})`, d.elite.diff, d.elite.teamSize, range(d.elite.level), d.elite.potential, range(d.elite.reward), d.elite.rep] });
    if (d.raid) for (const m of d.raid.members) trainerRows.push({ cells: ['raid', m.key, '—', m.teamSize, range(m.level), d.raid.potential, 'Σ membres × 1,5', '—'] });
    fillTable($('#trainerTable'), [
      { label: 'Rôle' }, { label: 'Dresseur' }, { label: 'Difficulté', numeric: true }, { label: 'Pokémon', numeric: true },
      { label: 'Niveaux', numeric: true }, { label: 'Potentiel ★', numeric: true }, { label: '₽', numeric: true }, { label: 'Rép.', numeric: true },
    ], trainerRows);

    const data = z.species?.[view.variant];
    fillTable($('#speciesTable'), [
      { label: 'Espèce' }, { label: 'Rareté' }, { label: 'Probabilité', numeric: true }, { label: 'Pool', numeric: true }, { label: 'rarePool', numeric: true },
    ], (data?.species ?? []).map(s => ({ cells: [s.en, s.rarity ?? '—', pct(s.probability, 2), pct(s.fromPool, 2), s.fromRarePool ? pct(s.fromRarePool, 2) : '—'] })));
  }

  function renderConstants() {
    const c = sheet.constants, host = $('#constants'); host.replaceChildren();
    const b = c.spawnBands;
    host.append(kvTable('Tranches du tirage de spawn', ['Règle', 'Valeur'], [
      ['Coffre', `${pct(b.chest, 0)} (${pct(b.chestBoosted, 0)} avec le boost)`], ['Événement', `+${pct(b.event, 0)}`], ['Élite', `jusqu’à ${pct(b.chest + b.elite, 0)}`],
      ['Raid', `jusqu’à ${pct(b.raidBase, 0)} + bonus du palier`], ['Dresseur', `jusqu’à ${pct(b.trainer, 0)}`], ['Dresseur (villes)', `jusqu’à ${pct(b.city, 0)}`], ['Pokémon', 'le reste'],
    ]));
    host.append(kvTable('Poids de rareté', ['Rareté', 'Poids'], [...Object.entries(c.pokemonSpawn.rarityWeights).map(([k, v]) => [k, v]), ['inconnue', c.pokemonSpawn.unknownRarityWeight], ['legendary', `≈ ${pct(c.pokemonSpawn.legendaryShare, 2)} du pool`]]));
    host.append(kvTable('Paliers de difficulté', ['Palier', 'Niveau +', 'Stats ×', 'Potentiel +', 'Raid +', 'Triple raid', 'Argent ×'],
      Object.entries(c.tierScaling).map(([t, s]) => [ROMAN[t], `+${s.levelBonus}`, `×${s.statMult}`, `+${s.potentialBoost}`, `+${pct(s.raidChanceBonus, 0)}`, pct(s.tripleRaidChance, 0), `×${s.rewardMult}`])));
    host.append(kvTable('Shiny', ['Paramètre', 'Valeur'], [['Base', pct(c.shiny.base, 2)], ['Aura (remplace la base)', pct(c.shiny.aura, 2)], ['Charme Chroma', `×${c.shiny.charmMult}`], ['Plafond du bonus de zone', pct(c.shiny.zoneBonusCap, 2)],
      ['Maîtrise : palier II / III', `${c.masteryWins[2]} / ${c.masteryWins[3]} victoires`]]));
    host.append(kvTable('Bonus de niveau de zone', ['Niveau', 'Vitesse de spawn', 'Argent', 'Chance de rare'],
      Object.entries(c.zoneLevelBonuses).map(([l, v]) => [l, v.spawnRate ? `+${pct(v.spawnRate, 0)}` : '—', v.moneyMult ? `+${pct(v.moneyMult, 0)}` : '—', v.rareChance ? `+${pct(v.rareChance, 0)}` : '—'])));
  }

  $('#fRegion').onchange = e => { view.region = e.target.value; renderZones(); };
  $('#fType').onchange = e => { view.type = e.target.value; renderZones(); };
  $('#fTier').onchange = e => { view.tier = Number(e.target.value); renderZones(); renderDetail(); };
  $('#fScenario').onchange = e => { view.scenario = e.target.value; renderZones(); renderDetail(); };
  $('#fSearch').oninput = e => { view.q = e.target.value; renderZones(); };
  $('#fVariant').onchange = e => { view.variant = e.target.value; renderDetail(); };

  renderZones();
  renderConstants();
}
