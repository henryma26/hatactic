import type { TerrainType } from './types';

export type TerrainTextureKey =
  | 'stone'
  | 'moss'
  | 'circuit'
  | 'crystal_cyan'
  | 'crystal_violet'
  | 'pad_gold'
  | 'pad_cyan';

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
  } satisfies Record<TerrainTextureKey, string>,
  // Optional pre-baked floating island backdrop for Stage 1+
  islandBackdrop: {
    stage01: './assets/islands/stage_01_base.png',
  },
} as const;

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
      return nodeOwner === 'player' ? 'pad_cyan' : 'pad_gold';
    case 'water':
      return 'pad_cyan';
    case 'cliff':
      return 'crystal_violet';
  }
}
