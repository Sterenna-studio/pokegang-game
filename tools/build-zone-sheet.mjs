// Génère la planche de données des zones (spawns, pools, dresseurs, paliers) à partir du VRAI code :
// données de zones, zoneSystem.js (niveaux, élites, raids), configs de gameplay.
//
//   node tools/build-zone-sheet.mjs          écrit docs/balance-sheet/* et tools/zone-spawn-sheet.json
//   node tools/build-zone-sheet.mjs --check  échoue si les fichiers versionnés ne sont plus à jour
//
// `generateSheet()` est aussi utilisé par tools/test-zone-spawn-table.mjs.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';

import { loadZoneEnv } from './zone-test-env.mjs';

const root = new URL('../', import.meta.url);
const OUT_DIR = new URL('docs/balance-sheet/', root);
const LAB_JSON = new URL('tools/zone-spawn-sheet.json', root);

export async function generateSheet() {
  const env = await loadZoneEnv();
  const g = globalThis;

  // Données que zone-test-env laisse vides : événements, régions.
  const ctx = vm.createContext({ console });
  const classic = ['data/species-data.js', 'data/zones-data.js', 'data/zones-johto-data.js', 'data/zones-hoenn-data.js', 'data/zones-sinnoh-data.js', 'data/regions-config.js'];
  vm.runInContext(
    classic.map(f => readFileSync(new URL(f, root), 'utf8')).join('\n;\n')
      + '\n;globalThis.__x = { SPECIAL_EVENTS, SPECIAL_EVENTS_JOHTO, SPECIAL_EVENTS_HOENN, SPECIAL_EVENTS_SINNOH, REGIONS_CONFIG, ZONES_JOHTO };',
    ctx,
  );
  const { SPECIAL_EVENTS, SPECIAL_EVENTS_JOHTO, SPECIAL_EVENTS_HOENN, SPECIAL_EVENTS_SINNOH, REGIONS_CONFIG, ZONES_JOHTO } = ctx.__x;

  // Même fusion que register{Johto,Hoenn,Sinnoh}SpecialEvents() au démarrage du jeu : dédoublonnée par id
  // (zones-johto-data.js pousse déjà ses événements dans SPECIAL_EVENTS).
  const events = [...SPECIAL_EVENTS];
  const seen = new Set(events.map(ev => ev.id));
  for (const [list, region] of [[SPECIAL_EVENTS_JOHTO, 'johto'], [SPECIAL_EVENTS_HOENN, 'hoenn'], [SPECIAL_EVENTS_SINNOH, 'sinnoh']]) {
    for (const ev of list) if (!seen.has(ev.id)) { events.push({ ...ev, region }); seen.add(ev.id); }
  }
  g.SPECIAL_EVENTS = events;
  g.ZONE_JOHTO_BY_ID = Object.fromEntries(ZONES_JOHTO.map(z => [z.id, z]));
  g.state.gang.reputation = Infinity; // « événements éligibles » = tous ceux que la zone peut recevoir

  const gameplay = await import(new URL('data/gameplay-config-data.js', root));
  const v2 = await import(new URL('data/zones-v2-config.js', root));
  const { GAME_VERSION } = await import(new URL('state/defaultState.js', root));
  const { buildSpawnSheet } = await import(new URL('modules/systems/zoneSpawnTable.js', root));

  const regionName = Object.fromEntries(REGIONS_CONFIG.map(r => [r.id, r.fr]));
  const zones = env.allZones.map(zone => ({ zone, region: regionName[zone.region ?? 'kanto'] ?? zone.region ?? 'Kanto' }));

  const sheet = buildSpawnSheet({
    zones,
    regions: REGIONS_CONFIG,
    speciesByEn: g.SPECIES_BY_EN,
    trainerTypes: env.TRAINER_TYPES,
    scaling: g.ZONE_DIFFICULTY_SCALING,
    helpers: {
      trainerLevelRange: g.trainerLevelRange,
      eliteTeamSpec: g.eliteTeamSpec,
      zoneDiffCap: g.zoneDiffCap,
      raidTeamSize: g.raidTeamSize,
      clamp: g.clamp,
    },
    masteryWins: gameplay.ZONE_MASTERY_WINS,
    eventsFor: zone => g.getEligibleSpecialEvents(zone.id),
    shiny: { base: gameplay.BASE_SHINY_RATE, aura: gameplay.AURA_SHINY_RATE, charmMult: gameplay.CHROMA_CHARM_MULT, zoneBonusCap: v2.ZONE_SHINY_BONUS_CAP },
    zoneLevelBonuses: v2.ZONE_LEVEL_BONUSES,
    gameVersion: GAME_VERSION,
  });

  const { sheetToMarkdown, sheetToCsvs } = await import(new URL('modules/systems/zoneSpawnSheetFormat.js', root));
  const json = JSON.stringify(sheet) + '\n'; // compact : lu par la page du laboratoire
  return {
    sheet,
    files: {
      'docs/balance-sheet/zone-spawn-sheet.md': sheetToMarkdown(sheet) + '\n',
      ...Object.fromEntries(Object.entries(sheetToCsvs(sheet)).map(([name, text]) => [`docs/balance-sheet/${name}`, text])),
      'tools/zone-spawn-sheet.json': json,
    },
  };
}

const normalize = text => text.replace(/\r\n/g, '\n');

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { files } = await generateSheet();
  if (process.argv.includes('--check')) {
    const stale = Object.entries(files).filter(([path, text]) => {
      const file = new URL(path, root);
      return !existsSync(file) || normalize(readFileSync(file, 'utf8')) !== text;
    }).map(([path]) => path);
    if (stale.length) {
      console.error(`Planche de données obsolète : ${stale.join(', ')}\n→ node tools/build-zone-sheet.mjs`);
      process.exit(1);
    }
    console.log('Planche de données à jour.');
  } else {
    mkdirSync(OUT_DIR, { recursive: true });
    for (const [path, text] of Object.entries(files)) writeFileSync(new URL(path, root), text);
    console.log(`Planche écrite : ${Object.keys(files).length} fichiers (docs/balance-sheet/, tools/zone-spawn-sheet.json).`);
  }
}
