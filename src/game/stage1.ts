import { Tile, Unit, UnitTemplate } from './types';
import { coordKey } from './hex';

export const MAX_UNITS_PER_SIDE = 6; // Commander + up to 5 deployed heroes / guardians

export const PLAYER_TEMPLATES: Record<string, UnitTemplate> = {
  commander: {
    id: 'commander',
    name: '星拓指揮官・陸離',
    element: 'metal',
    faction: 'player',
    archetype: '星際先遣・軌道統帥',
    spriteKey: 'player_commander',
    maxHp: 110,
    atk: 26,
    def: 12,
    move: 3,
    rangeMin: 1,
    rangeMax: 2,
    baseWt: 85,
    skillLabel: '軌道躍遷：部署 1 名五行先遣英雄（WT 回復較高）',
    isCommander: true,
  },
  metal: {
    id: 'metal',
    name: '星刃劍衛',
    element: 'metal',
    faction: 'player',
    archetype: '先遣隊・光刃突擊',
    spriteKey: 'player_metal',
    maxHp: 82,
    atk: 29,
    def: 12,
    move: 3,
    rangeMin: 1,
    rangeMax: 1,
    baseWt: 90,
    skillLabel: '高頻合金刃：克制木屬性 ×1.35',
    summonCost: 22,
  },
  wood: {
    id: 'wood',
    name: '翠影遊俠',
    element: 'wood',
    faction: 'player',
    archetype: '先遣隊・光矢狙擊',
    spriteKey: 'player_wood',
    maxHp: 68,
    atk: 27,
    def: 8,
    move: 3,
    rangeMin: 2,
    rangeMax: 3,
    baseWt: 75,
    skillLabel: '生態光矢：快節奏射程 2–3，克制土',
    summonCost: 24,
  },
  water: {
    id: 'water',
    name: '瀾星醫療官',
    element: 'water',
    faction: 'player',
    archetype: '先遣隊・納米治癒',
    spriteKey: 'player_water',
    maxHp: 70,
    atk: 24,
    def: 9,
    move: 3,
    rangeMin: 1,
    rangeMax: 2,
    baseWt: 100,
    skillLabel: '星泉修復：治療 2 格內隊友 26 HP，克制火',
    canHeal: true,
    healPower: 26,
    summonCost: 28,
  },
  fire: {
    id: 'fire',
    name: '赤焰先鋒',
    element: 'fire',
    faction: 'player',
    archetype: '先遣隊・等離子槍',
    spriteKey: 'player_fire',
    maxHp: 78,
    atk: 31,
    def: 9,
    move: 4,
    rangeMin: 1,
    rangeMax: 1,
    baseWt: 65,
    skillLabel: '熔焰突進：極短 WT 高頻行動，克制金',
    summonCost: 26,
  },
  earth: {
    id: 'earth',
    name: '磐岳重盾',
    element: 'earth',
    faction: 'player',
    archetype: '先遣隊・力場護衛',
    spriteKey: 'player_earth',
    maxHp: 108,
    atk: 22,
    def: 16,
    move: 2,
    rangeMin: 1,
    rangeMax: 1,
    baseWt: 120,
    skillLabel: '重力偏折盾：高防厚血（WT 較長），克制水',
    summonCost: 22,
  },
};

export const ENEMY_TEMPLATES: Record<string, UnitTemplate> = {
  boss: {
    id: 'enemy_boss',
    name: '失控核心・骸曜',
    element: 'fire',
    faction: 'enemy',
    archetype: '星骸異變・守衛主體',
    spriteKey: 'enemy_boss',
    maxHp: 115,
    atk: 28,
    def: 12,
    move: 3,
    rangeMin: 1,
    rangeMax: 2,
    baseWt: 95,
    skillLabel: '目標：淨化 / 擊敗此核心主體即可完成開拓',
    isCommander: true,
  },
  metal: {
    id: 'enemy_metal',
    name: '異變刃犬',
    element: 'metal',
    faction: 'enemy',
    archetype: '失控機體・疾速巡獵',
    spriteKey: 'enemy_metal',
    maxHp: 64,
    atk: 25,
    def: 9,
    move: 4,
    rangeMin: 1,
    rangeMax: 1,
    baseWt: 70,
    skillLabel: '鋸刃突襲：高速單位，克制木屬性',
    summonCost: 22,
  },
  wood: {
    id: 'enemy_wood',
    name: '晶蝕妖狼',
    element: 'wood',
    faction: 'enemy',
    archetype: '異變生態・伏擊群體',
    spriteKey: 'enemy_wood',
    maxHp: 66,
    atk: 24,
    def: 8,
    move: 3,
    rangeMin: 1,
    rangeMax: 1,
    baseWt: 80,
    skillLabel: '孢子利爪：克制土屬性',
    summonCost: 22,
  },
  water: {
    id: 'enemy_water',
    name: '深空魅影',
    element: 'water',
    faction: 'enemy',
    archetype: '星霧生命・遠距干擾',
    spriteKey: 'enemy_water',
    maxHp: 62,
    atk: 26,
    def: 7,
    move: 3,
    rangeMin: 1,
    rangeMax: 2,
    baseWt: 95,
    skillLabel: '星瀾震盪：壓制火屬性單位',
    summonCost: 26,
  },
  fire: {
    id: 'enemy_fire',
    name: '熔核守機',
    element: 'fire',
    faction: 'enemy',
    archetype: '遺蹟機兵・砲擊型',
    spriteKey: 'enemy_fire',
    maxHp: 74,
    atk: 28,
    def: 11,
    move: 2,
    rangeMin: 1,
    rangeMax: 2,
    baseWt: 105,
    skillLabel: '熱能砲擊：克制金屬性',
    summonCost: 26,
  },
  earth: {
    id: 'enemy_earth',
    name: '晶岩巨獸',
    element: 'earth',
    faction: 'enemy',
    archetype: '異變巨體・重甲防線',
    spriteKey: 'enemy_earth',
    maxHp: 90,
    atk: 23,
    def: 14,
    move: 2,
    rangeMin: 1,
    rangeMax: 1,
    baseWt: 125,
    skillLabel: '重力衝擊：慢速重裝，克制水屬性',
    summonCost: 24,
  },
};

export const SUMMON_POOL: UnitTemplate[] = [
  PLAYER_TEMPLATES.metal,
  PLAYER_TEMPLATES.wood,
  PLAYER_TEMPLATES.water,
  PLAYER_TEMPLATES.fire,
  PLAYER_TEMPLATES.earth,
];

export const ENEMY_SUMMON_POOL: UnitTemplate[] = [
  ENEMY_TEMPLATES.metal,
  ENEMY_TEMPLATES.wood,
  ENEMY_TEMPLATES.water,
  ENEMY_TEMPLATES.fire,
  ENEMY_TEMPLATES.earth,
];

let uidCounter = 1;
export function createUnit(tpl: UnitTemplate, q: number, r: number, facing: 1 | -1 = 1, initialWt?: number): Unit {
  return {
    ...tpl,
    uid: `u_${uidCounter++}_${tpl.id}`,
    q,
    r,
    hp: tpl.maxHp,
    facing,
    acted: false,
    moved: false,
    wt: initialWt ?? Math.round(tpl.baseWt * 0.78),
    animOffsetX: 0,
    animOffsetY: 0,
    hitFlash: 0,
    bobPhase: Math.random() * Math.PI * 2,
    spawnScale: 1,
  };
}

/**
 * Generates Stage 1: 《星嵐浮嶼》 (Astral Drift Isle — Sector 01)
 */
export function buildStage1(): { tiles: Map<string, Tile>; units: Unit[] } {
  const tiles = new Map<string, Tile>();
  const radius = 4;

  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) {
      const hash = Math.abs((q * 37 + r * 91 + 17) % 100);
      let terrain: Tile['terrain'] = 'grass';
      let height = 1;
      let prop: Tile['prop'];
      let nodeOwner: Tile['nodeOwner'] = undefined;

      if (r === 0) {
        if (q === 0) {
          terrain = 'bridge';
          height = 2;
          prop = 'lantern';
        } else if (q === -2 || q === 2) {
          terrain = 'bridge';
          height = 1;
        } else {
          terrain = 'water';
          height = 0;
        }
      }

      if (r <= -2 && q >= -1 && q <= 2) {
        terrain = 'stone';
        height = r === -4 ? 3 : 2;
        if (q === -1 && r === -3) prop = 'pillar';
        if (q === 2 && r === -3) prop = 'banner';
      }

      if (r >= 2 && q >= -2 && q <= 1) {
        terrain = 'stone';
        height = r === 4 ? 2 : 1;
        if (q === 0 && r === 3) prop = 'lantern';
      }

      if ((q === -4 && r === 1) || (q === 4 && r === -1)) {
        terrain = 'cliff';
        height = 3;
        prop = 'crystal';
      }

      if (
        (q === -2 && r === 1) ||
        (q === -3 && r === 2) ||
        (q === 1 && r === 1) ||
        (q === 2 && r === -1) ||
        (q === 3 && r === -2) ||
        (q === -1 && r === -1) ||
        (q === 1 && r === -2)
      ) {
        terrain = 'forest';
        height = r === -2 || r === -1 ? 2 : 1;
        prop = hash % 2 === 0 ? 'tree' : 'bamboo';
      }

      if (q === -1 && r === 2) {
        terrain = 'shrine';
        height = 2;
        nodeOwner = 'player';
      } else if (q === -2 && r === -1) {
        terrain = 'shrine';
        height = 2;
        nodeOwner = null;
      } else if (q === 2 && r === 1) {
        terrain = 'shrine';
        height = 2;
        nodeOwner = null;
      } else if (q === 2 && r === -2) {
        terrain = 'shrine';
        height = 2;
        nodeOwner = 'enemy';
      }

      if (terrain === 'grass' && !prop && hash > 84) {
        prop = 'rock';
      }

      tiles.set(coordKey(q, r), {
        q,
        r,
        terrain,
        height,
        prop,
        nodeOwner,
        decorSeed: hash,
      });
    }
  }

  uidCounter = 1;
  // Player Commander starts active (WT = 0); Enemy Boss starts at WT = 25
  const units: Unit[] = [
    createUnit(PLAYER_TEMPLATES.commander, -1, 3, 1, 0),
    createUnit(ENEMY_TEMPLATES.boss, 1, -3, -1, 25),
  ];

  return { tiles, units };
}
