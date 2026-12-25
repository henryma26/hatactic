import type { ElementType as GameElementType } from './types';

export type ElementType = 'gold' | 'wood' | 'water' | 'fire' | 'earth';

export const SPACE_THEME_TOKENS = {
  palette: {
    voidTop: 0x091124,
    voidMid: 0x162447,
    nebulaViolet: 0x3b2c63,
    nebulaCyan: 0x0ea5e9,
    rimCyan: 0x5eead4,
    rimIce: 0x7dd3fc,
    coreBurst: 0xfbbf24,
    tileBase: 0x2b3648,
    tileBaseHi: 0x364459,
    tileEdge: 0x4b6584,
    tileCliffDark: 0x131926,
    tileCliffMid: 0x1b2436,
    grassMoss: 0x2c5652,
    grassMossHi: 0x3a6e63,
    bridgeDeck: 0x3e556e,
    bridgeDeckHi: 0x4c6885,
    waterTop: 0x164e78,
    waterHi: 0x1f6999,
    shrineTop: 0x24425c,
    cliffTop: 0x273145,
    crystalCyan: 0x38bdf8,
    crystalViolet: 0xa855f7,
    hpFill: 0x22c55e,
    hpEnemy: 0xef4444,
    hpTrack: 0x0f172a,
  },
  elements: {
    gold:  { primary: 0xfacc15, glow: 0xfef08a, label: '金' },
    wood:  { primary: 0x22c55e, glow: 0x86efac, label: '木' },
    water: { primary: 0x38bdf8, glow: 0xbae6fd, label: '水' },
    fire:  { primary: 0xf97316, glow: 0xfdba74, label: '火' },
    earth: { primary: 0xc084fc, glow: 0xe9d5ff, label: '土' },
  } satisfies Record<ElementType, { primary: number; glow: number; label: string }>,
  hex: {
    radiusX: 44,
    radiusY: 23,
    stepElevation: 14,
  },
  lighting: {
    rimLightAngleRad: -Math.PI * 0.75,
    bloomStrength: 0.65,
    vignetteAlpha: 0.38,
  },
  spine: {
    rootOrigin: { x: 0, y: 0 },
    defaultMixDuration: 0.15,
    events: {
      footstep: 'event_footstep',
      hit: 'event_hit',
      vfxSpawn: 'event_vfx_spawn',
      fadeOut: 'event_fade_out',
    },
  },
} as const;

export function toTokenElement(el: GameElementType): ElementType {
  return el === 'metal' ? 'gold' : el;
}
