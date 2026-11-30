// ════════════════════════════════════════════════════════════════
//  SELL CANDIDATES — quels Pokémon sont « à vendre » sans regret
//
//  Source unique des filtres de la vente groupée (modal « Vendre » de l'onglet PC)
//  ET du conseiller, qui annonce « tu as N Pokémon à vendre » : le chiffre
//  annoncé est exactement celui que le modal préselectionnera.
//
//  Module pur : aucune écriture de state. Lit globalThis.getPensionSlotIds et le
//  global classique SPECIES_BY_EN, tous deux surchargeables via `env` (tests).
// ════════════════════════════════════════════════════════════════

/**
 * @param {object} state
 * @param {object} [filters]
 * @param {Iterable<number>} [filters.potentials=[1,2]] potentiels (étoiles) à vendre
 * @param {boolean} [filters.keepBest=true]      garde le meilleur de chaque espèce
 * @param {boolean} [filters.keepFav=true]
 * @param {boolean} [filters.keepTeam=true]      équipe Boss, Agents, entraînement, pension
 * @param {boolean} [filters.keepShiny=true]
 * @param {boolean} [filters.keepLegendary=true]
 * @param {{ speciesByEn?: object, pensionIds?: Set<string> }} [env]
 */
export function computeSellCandidates(state, filters = {}, env = {}) {
  const {
    potentials = [1, 2], keepBest = true, keepFav = true,
    keepTeam = true, keepShiny = true, keepLegendary = true,
  } = filters;
  const potFilter = potentials instanceof Set ? potentials : new Set(potentials);
  const species = env.speciesByEn ?? (typeof SPECIES_BY_EN !== 'undefined' ? SPECIES_BY_EN : {});
  const pensionIds = env.pensionIds ?? globalThis.getPensionSlotIds?.() ?? new Set();

  const teamIds = new Set(state.gang?.bossTeam || []);
  for (const agent of state.agents || []) (agent.team || []).forEach(id => teamIds.add(id));
  const trainingIds = new Set(state.trainingRoom?.pokemon || []);
  const protectedSpecies = new Set(state.settings?.protectedSpecies || []);
  const assigned = id => teamIds.has(id) || trainingIds.has(id) || pensionIds.has(id);

  const all = state.pokemons || [];
  // Potentiel maximal non assigné par espèce, calculé une fois (O(n)) : le conseiller rappelle ce
  // filtre souvent et un PC peut contenir des milliers de Pokémon.
  const bestPotential = new Map();
  if (keepBest) {
    for (const p of all) {
      if ((keepShiny && p.shiny) || assigned(p.id)) continue;
      if (p.potential > (bestPotential.get(p.species_en) ?? -Infinity)) bestPotential.set(p.species_en, p.potential);
    }
  }

  return all.filter(pk => {
    if (pk.homesick) return false;                       // invendable (market.sellPokemon le refuserait)
    if (keepShiny && pk.shiny) return false;
    if (!potFilter.has(pk.potential)) return false;
    if (keepFav && pk.favorite) return false;
    if (protectedSpecies.has(pk.species_en)) return false;
    if (keepTeam && assigned(pk.id)) return false;
    if (keepLegendary && species[pk.species_en]?.rarity === 'legendary') return false;
    // Les meilleurs exemplaires de l'espèce restent : on ne vend que ce qui est STRICTEMENT moins
    // bien que le meilleur potentiel libre (à égalité tous sont gardés — ils servent de couple à la
    // pension). Règle identique à l'ancien calcul du modal, dont ce module est extrait.
    if (keepBest && pk.potential >= (bestPotential.get(pk.species_en) ?? -Infinity)) return false;
    return true;
  });
}
