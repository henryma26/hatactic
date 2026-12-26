export type ElementType = 'metal' | 'wood' | 'water' | 'fire' | 'earth';

export type Faction = 'player' | 'enemy';

export type TerrainType =
  | 'grass'
  | 'forest'
  | 'bridge'
  | 'stone'
  | 'water'
  | 'shrine'
  | 'cliff';

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';

export type GamePhase = 'title' | 'player' | 'enemy' | 'victory' | 'defeat';

export type ActionMode = 'idle' | 'move' | 'attack' | 'heal' | 'summon';

export interface AxialCoord {
  q: number;
  r: number;
}

export interface Tile {
  q: number;
  r: number;
  terrain: TerrainType;
  height: number; // 0 (water) .. 3 (high bastion)
  prop?: 'tree' | 'bamboo' | 'pillar' | 'crystal' | 'banner' | 'rock' | 'lantern';
  nodeOwner?: Faction | null; // Spirit Node ownership if terrain === 'shrine'
  decorSeed: number;
  /** Optional key from FUTURE_STAGE_TILES for Stage 02+ visual theming */
  spriteOverride?: string;
  /** Decorative-only tile: renders visually but cannot be stood on or deployed onto */
  decor?: boolean;
}

export interface UnitTemplate {
  id: string;
  name: string;
  element: ElementType;
  faction: Faction;
  archetype: string;
  spriteKey: string;
  maxHp: number;
  atk: number;
  def: number;
  move: number;
  rangeMin: number;
  rangeMax: number;
  skillLabel: string;
  isCommander?: boolean;
  canHeal?: boolean;
  healPower?: number;
  summonCost?: number;
  flying?: boolean;
  /** Base recovery Wait Time after acting (lower = faster unit) */
  baseWt: number;
}

export interface Unit extends UnitTemplate {
  uid: string;
  q: number;
  r: number;
  hp: number;
  facing: 1 | -1; // 1 = right, -1 = left
  acted: boolean;
  moved: boolean;
  /** Current remaining Wait Time (0 = active now) */
  wt: number;
  // Visual animation state
  visX?: number;
  visY?: number;
  animOffsetX: number;
  animOffsetY: number;
  hitFlash: number;
  bobPhase: number;
  spawnScale: number; // pop-in scale when summoned (0..1)
}

export interface TimelineEntry {
  uid: string;
  name: string;
  faction: Faction;
  element: ElementType;
  spriteKey: string;
  wt: number;
  isActive: boolean;
  isCommander?: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  glow?: boolean;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface Projectile {
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  t: number;
  duration: number;
  color: string;
  element: ElementType;
}

export interface SummonBeam {
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface CombatForecast {
  attackerId: string;
  targetId: string;
  kind: 'attack' | 'heal';
  amount: number;
  multiplier: number;
  relation: 'counter' | 'weak' | 'neutral';
  heightBonus: number;
  remainingHp: number;
}

export interface HudSnapshot {
  stageId: number;
  stageName: string;
  phase: GamePhase;
  turn: number;
  worldTime: number;
  timeOfDay: TimeOfDay;
  mp: number;
  enemyMp: number;
  playerNodes: number;
  enemyNodes: number;
  totalNodes: number;
  playerUnits: number;
  enemyUnits: number;
  maxUnitsPerSide: number;
  selectedUnit: Unit | null;
  activeUnitId: string | null;
  activeUnitName: string | null;
  timeline: TimelineEntry[];
  actionMode: ActionMode;
  hoveredTile: Tile | null;
  forecast: CombatForecast | null;
  kills: number;
  alivePlayers: number;
  logMessage: string;
  canSummonNow: boolean;
  commanderAvailable: boolean;
  undoCount: number;
  summonTemplates: UnitTemplate[];
  muted: boolean;
}
