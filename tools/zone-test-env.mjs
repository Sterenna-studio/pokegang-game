// Environnement partagé par les tests de zones (test-zone-difficulty, test-early-balance) :
// charge les vraies données de zones (scripts classiques → globals) puis le vrai
// modules/systems/zoneSystem.js. Ce n'est pas un test (pas de préfixe `test-`).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);

export async function loadZoneEnv() {
  const ctx = vm.createContext({ console });
  const classic = [
    'data/species-data.js', 'data/evolutions-data.js', 'data/zones-data.js',
    'data/zones-johto-data.js', 'data/zones-hoenn-data.js', 'data/zones-sinnoh-data.js',
  ];
  vm.runInContext(
    classic.map(f => readFileSync(new URL(f, root), 'utf8')).join('\n;\n')
      + '\n;globalThis.__d = { SPECIES_BY_EN, ZONES, ZONES_JOHTO, ZONES_HOENN, ZONES_SINNOH };',
    ctx,
  );
  const { SPECIES_BY_EN, ZONES, ZONES_JOHTO, ZONES_HOENN, ZONES_SINNOH } = ctx.__d;
  const allZones = [...ZONES, ...ZONES_JOHTO, ...ZONES_HOENN, ...ZONES_SINNOH];
  const ZONE_BY_ID = Object.fromEntries(allZones.map(z => [z.id, z]));
  Object.assign(globalThis, {
    SPECIES_BY_EN, ZONES, ZONE_BY_ID,
    ZONE_JOHTO_BY_ID: {}, SPECIAL_EVENTS: [], CHEST_LOOT: [],
    SPECIAL_TRAINER_KEYS: new Set(['brock']),
    MAX_COMBAT_REWARD: 100000,
    isBoostActive: () => false,
    getZoneLevelBonuses: () => ({}),
    saveState: () => {},
  });
  globalThis.state = freshState();
  await import(new URL('modules/core/utils.js', root));
  await import(new URL('modules/systems/pokemon.js', root));
  await import(new URL('modules/systems/zoneSystem.js', root));
  const { TRAINER_TYPES } = await import(new URL('data/trainers-data.js', root));
  const power = await import(new URL('data/power-config-data.js', root));
  const pokemonPower = stats => {
    const raw = stats.atk * power.POWER_W_ATK + stats.def * power.POWER_W_DEF + stats.spd * power.POWER_W_SPD;
    return raw <= power.POWER_SOFT_CAP ? raw : power.POWER_SOFT_CAP + (raw - power.POWER_SOFT_CAP) * power.POWER_SOFT_RATE;
  };
  return { ZONE_BY_ID, allZones, TRAINER_TYPES, pokemonPower, zs: globalThis };
}

export function freshState() {
  return {
    lang: 'fr',
    settings: {},
    gang: { money: 0, reputation: 0, bossTeam: [], bossZone: null },
    stats: { totalFights: 0, totalFightsWon: 0, totalMoneyEarned: 0 },
    zones: {},
    pokemons: [],
    agents: [],
    discoveryProgress: { difficultyIntroShown: false },
  };
}

/** RNG déterministe (LCG) : mêmes tirages à chaque exécution. */
export function seededRandom(seed = 1) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export const median = values => [...values].sort((a, b) => a - b)[values.length >> 1];
