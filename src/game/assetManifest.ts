import type { TerrainType } from './types';

export type TerrainTextureKey =
  | 'stone'
  | 'moss'
  | 'circuit'
  | 'crystal_cyan'
  | 'crystal_violet'
  | 'pad_gold'
  | 'pad_cyan'
  | 'star_node';

/**
 * Relative paths (./assets/...) are required so Vite `base: './'` works
 * cleanly on both local dev servers and GitHub Pages (/hatactic/).
 */
export const ASSET_MANIFEST = {
  background: {
    spaceSkyCore: './assets/bg/space_sky_core.png',
  },
  tiles: {
    stone: './assets/tiles/hex_stone.png',
    moss: './assets/tiles/hex_moss.png',
    circuit: './assets/tiles/hex_circuit.png',
    crystal_cyan: './assets/tiles/hex_crystal_cyan.png',
    crystal_violet: './assets/tiles/hex_crystal_violet.png',
    pad_gold: './assets/tiles/hex_pad_gold.png',
    pad_cyan: './assets/tiles/hex_pad_cyan.png',
    star_node: './assets/tiles/hex_star_node.png',
  } satisfies Record<TerrainTextureKey, string>,
  // Optional pre-baked floating island backdrop for Stage 1+
  islandBackdrop: {
    stage01: './assets/islands/stage_01_base.png',
  },
} as const;

export type FutureTileTextureKey =
  | 'magma'
  | 'frozen_ice'
  | 'deep_water'
  | 'corrupted_soil'
  | 'mechanized_grate'
  | 'scorched_ash'
  | 'gold_vein'
  | 'alien_roots'
  | 'toxic_sludge'
  | 'ancient_runes'
  | 'desert_sand'
  | 'amber_crystals'
  | 'power_reactor'
  | 'energy_conduit'
  | 'demonic_spires'
  | 'warp_pad'
  | 'biolum_fungi'
  | 'plasma_fissure'
  | 'force_barrier'
  | 'relic_altar';

/** Archived hex tile sprites ready for Stage 02+ (loaded on demand when used) */
export const FUTURE_STAGE_TILES: Record<FutureTileTextureKey, string> = {
  magma: './assets/tiles/hex_magma.png',
  frozen_ice: './assets/tiles/hex_frozen_ice.png',
  deep_water: './assets/tiles/hex_deep_water.png',
  corrupted_soil: './assets/tiles/hex_corrupted_soil.png',
  mechanized_grate: './assets/tiles/hex_mechanized_grate.png',
  scorched_ash: './assets/tiles/hex_scorched_ash.png',
  gold_vein: './assets/tiles/hex_gold_vein.png',
  alien_roots: './assets/tiles/hex_alien_roots.png',
  toxic_sludge: './assets/tiles/hex_toxic_sludge.png',
  ancient_runes: './assets/tiles/hex_ancient_runes.png',
  desert_sand: './assets/tiles/hex_desert_sand.png',
  amber_crystals: './assets/tiles/hex_amber_crystals.png',
  power_reactor: './assets/tiles/hex_power_reactor.png',
  energy_conduit: './assets/tiles/hex_energy_conduit.png',
  demonic_spires: './assets/tiles/hex_demonic_spires.png',
  warp_pad: './assets/tiles/hex_warp_pad.png',
  biolum_fungi: './assets/tiles/hex_biolum_fungi.png',
  plasma_fissure: './assets/tiles/hex_plasma_fissure.png',
  force_barrier: './assets/tiles/hex_force_barrier.png',
  relic_altar: './assets/tiles/hex_relic_altar.png',
};

export type IslandBackdropKey = keyof typeof ASSET_MANIFEST.islandBackdrop;

export function mapTerrainToTextureKey(
  terrain: TerrainType,
  nodeOwner?: 'player' | 'enemy' | null,
): TerrainTextureKey {
  switch (terrain) {
    case 'grass':
      return 'moss';
    case 'forest':
      return 'crystal_cyan';
    case 'bridge':
      return 'circuit';
    case 'stone':
      return 'stone';
    case 'shrine':
      return 'star_node';
    case 'water':
      return 'pad_cyan';
    case 'cliff':
      return 'crystal_violet';
  }
}
