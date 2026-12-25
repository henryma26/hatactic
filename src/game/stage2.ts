import { Tile, Unit } from './types';
import { coordKey } from './hex';
import { createUnit, ENEMY_TEMPLATES, PLAYER_TEMPLATES } from './stage1';

export interface StageConfig {
  id: number;
  name: string;
  subtitle: string;
  playerStartEn: number;
  enemyStartEn: number;
  tiles: Map<string, Tile>;
  units: Unit[];
}

/**
 * Generates Stage 2: 《星泉高地》 (Sector 02 — Player-Favored Vanguard Isle)
 * Designed for faster onboarding:
 * - Resources: Player starts with 90 EN (vs enemy 45 EN) and owns 2/4 Star-Energy Nodes (1 neutral nearby, 1 enemy).
 * - Terrain: Player commands elevated high ground (h=2–3) with clean energy conduit bridges; enemy sits lower (h=1).
 * - Visuals: Showcases newly archived FUTURE_STAGE_TILES (gold_vein, ancient_runes, warp_pad, relic_altar, etc.).
 */
export function buildStage2(): StageConfig {
  const tiles = new Map<string, Tile>();
  const radius = 4;

  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) {
      const hash = Math.abs((q * 41 + r * 83 + 23) % 100);
      let terrain: Tile['terrain'] = 'grass';
      let height = 2;
      let prop: Tile['prop'];
      let nodeOwner: Tile['nodeOwner'] = undefined;
      let spriteOverride: string | undefined = undefined;

      // Center crossing (r === 0): wide friendly energy conduit flanked by deep water & force barriers
      if (r === 0) {
        if (q === -1 || q === 0 || q === 1) {
          terrain = 'bridge';
          height = 2;
          spriteOverride = 'energy_conduit';
        } else if (q === -3 || q === 3) {
          terrain = 'water';
          height = 0;
          spriteOverride = 'deep_water';
        } else if (q === -4 || q === 4) {
          terrain = 'cliff';
          height = 3;
          spriteOverride = 'force_barrier';
        } else {
          terrain = 'grass';
          height = 2;
          spriteOverride = 'alien_roots';
        }
      }

      // Player side (r >= 1): commanding high ground (h = 2–3), rich sci-fi gold/rune tiles
      if (r >= 1) {
        height = r >= 3 ? 3 : 2;
        if (q === 0 && r === 3) {
          terrain = 'stone';
          spriteOverride = 'warp_pad';
        } else if ((q === -1 && r === 3) || (q === 1 && r === 2) || (q === -2 && r === 2)) {
          terrain = 'stone';
          spriteOverride = 'gold_vein';
        } else if (r >= 2 && (q === 0 || q === -1)) {
          terrain = 'stone';
          spriteOverride = 'ancient_runes';
        } else if ((q === -3 && r === 3) || (q === 2 && r === 1)) {
          terrain = 'forest';
          spriteOverride = 'amber_crystals';
        } else if (q === -2 && r === 3) {
          terrain = 'grass';
          spriteOverride = 'biolum_fungi';
        } else {
          terrain = 'grass';
          spriteOverride = hash % 3 === 0 ? 'biolum_fungi' : 'ancient_runes';
        }
      }

      // Enemy side (r <= -1): lower ground (h = 1), corrupted volcanic terrain
      if (r <= -1) {
        height = r <= -3 ? 1 : 1;
        if (q === 1 && r === -3) {
          terrain = 'stone';
          spriteOverride = 'demonic_spires';
        } else if (r <= -2 && q >= -1 && q <= 2) {
          terrain = 'stone';
          spriteOverride = hash % 2 === 0 ? 'scorched_ash' : 'corrupted_soil';
        } else if ((q === -2 && r === -2) || (q === 3 && r === -2)) {
          terrain = 'cliff';
          height = 2;
          spriteOverride = 'demonic_spires';
        } else if (q === -1 && r === -1) {
          terrain = 'forest';
          spriteOverride = 'alien_roots';
        } else {
          terrain = 'grass';
          spriteOverride = hash % 3 === 0 ? 'corrupted_soil' : 'scorched_ash';
        }
      }

      // Star-Energy Nodes (4 total): Player owns 2, Neutral 1 (close to player!), Enemy 1
      if (q === -1 && r === 2) {
        terrain = 'shrine';
        height = 3;
        nodeOwner = 'player';
        spriteOverride = 'relic_altar';
      } else if (q === 1 && r === 1) {
        terrain = 'shrine';
        height = 2;
        nodeOwner = 'player';
        spriteOverride = 'power_reactor';
      } else if (q === -2 && r === 0) {
        terrain = 'shrine';
        height = 2;
        nodeOwner = null;
        spriteOverride = 'relic_altar';
      } else if (q === 2 && r === -2) {
        terrain = 'shrine';
        height = 1;
        nodeOwner = 'enemy';
        spriteOverride = 'power_reactor';
      }

      tiles.set(coordKey(q, r), {
        q,
        r,
        terrain,
        height,
        prop,
        nodeOwner,
        decorSeed: hash,
        spriteOverride,
      });
    }
  }

  // Player starts active on high ground (0, 3) with generous EN advantage!
  const units: Unit[] = [
    createUnit(PLAYER_TEMPLATES.commander, 0, 3, 1, 0),
    createUnit(ENEMY_TEMPLATES.boss, 1, -3, -1, 35),
  ];

  return {
    id: 2,
    name: '星泉高地',
    subtitle: 'SECTOR 02 · 資源高地優勢',
    playerStartEn: 90,
    enemyStartEn: 45,
    tiles,
    units,
  };
}
