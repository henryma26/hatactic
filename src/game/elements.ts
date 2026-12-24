import { ElementType, TerrainType, TimeOfDay } from './types';

export interface ElementMeta {
  id: ElementType;
  label: string;
  color: string;
  bg: string;
  border: string;
  particle: string;
  counters: ElementType;
  weakTo: ElementType;
}

// 五行相剋：金 -> 木 -> 土 -> 水 -> 火 -> 金
export const ELEMENTS: Record<ElementType, ElementMeta> = {
  metal: {
    id: 'metal',
    label: '金',
    color: '#e6edf7',
    bg: 'rgba(130, 148, 174, 0.28)',
    border: '#cbd5e1',
    particle: '#f1f5f9',
    counters: 'wood',
    weakTo: 'fire'
  },
  wood: {
    id: 'wood',
    label: '木',
    color: '#8cf0b4',
    bg: 'rgba(42, 128, 78, 0.34)',
    border: '#5cd68d',
    particle: '#6ee7a0',
    counters: 'earth',
    weakTo: 'metal'
  },
  water: {
    id: 'water',
    label: '水',
    color: '#8ad4ff',
    bg: 'rgba(34, 98, 152, 0.36)',
    border: '#58b8f5',
    particle: '#6acbff',
    counters: 'fire',
    weakTo: 'earth'
  },
  fire: {
    id: 'fire',
    label: '火',
    color: '#ffab91',
    bg: 'rgba(168, 56, 38, 0.38)',
    border: '#ff7043',
    particle: '#ff8a50',
    counters: 'metal',
    weakTo: 'water'
  },
  earth: {
    id: 'earth',
    label: '土',
    color: '#f0ce99',
    bg: 'rgba(130, 94, 48, 0.36)',
    border: '#d4a359',
    particle: '#e2b874',
    counters: 'water',
    weakTo: 'wood'
  }
};

export function getElementRelation(
  attacker: ElementType,
  defender: ElementType
): { relation: 'counter' | 'weak' | 'neutral'; multiplier: number } {
  if (ELEMENTS[attacker].counters === defender) {
    return { relation: 'counter', multiplier: 1.35 };
  }
  if (ELEMENTS[attacker].weakTo === defender) {
    return { relation: 'weak', multiplier: 0.75 };
  }
  return { relation: 'neutral', multiplier: 1.0 };
}

export interface TerrainMeta {
  name: string;
  defBonus: number; // additive % defense bonus e.g. 0.15
  moveCost: number;
  passable: boolean;
}

export const TERRAIN_META: Record<TerrainType, TerrainMeta> = {
  grass: { name: '瑩光苔原', defBonus: 0, moveCost: 1, passable: true },
  forest: { name: '晶葉林帶', defBonus: 0.18, moveCost: 2, passable: true },
  bridge: { name: '光軌浮橋', defBonus: 0.05, moveCost: 1, passable: true },
  stone: { name: '星合金甲板', defBonus: 0.12, moveCost: 1, passable: true },
  shrine: { name: '星能節點', defBonus: 0.2, moveCost: 1, passable: true },
  water: { name: '星泉淺溪', defBonus: -0.05, moveCost: 2, passable: true },
  cliff: { name: '浮岩晶壁', defBonus: 0.25, moveCost: 99, passable: false }
};

export const TIME_META: Record<
  TimeOfDay,
  { label: string; icon: string; tint: string; skyTop: string; skyBottom: string; fireflyAlpha: number }
> = {
  dawn: {
    label: '晨霧星光',
    icon: '🌄',
    tint: 'rgba(130, 232, 224, 0.06)',
    skyTop: '#13263d',
    skyBottom: '#2d586e',
    fireflyAlpha: 0.55
  },
  day: {
    label: '蒼穹星晝',
    icon: '✦',
    tint: 'rgba(170, 240, 255, 0.03)',
    skyTop: '#0d2238',
    skyBottom: '#22526b',
    fireflyAlpha: 0.42
  },
  dusk: {
    label: '霞光暮色',
    icon: '🌆',
    tint: 'rgba(255, 168, 130, 0.08)',
    skyTop: '#1b203a',
    skyBottom: '#4e3b5c',
    fireflyAlpha: 0.78
  },
  night: {
    label: '極光永夜',
    icon: '🌙',
    tint: 'rgba(56, 189, 248, 0.07)',
    skyTop: '#060e1f',
    skyBottom: '#132944',
    fireflyAlpha: 1.0
  }
};

export const TIME_ORDER: TimeOfDay[] = ['day', 'dusk', 'night', 'dawn'];
