import commanderCastUrl from '../assets/commander_cast_sheet.png';
import commanderWalkUrl from '../assets/commander_walk_sheet.png';
import commanderStandeeUrl from '../assets/commander_standee.png';
import {
  ActionMode,
  CombatForecast,
  FloatingText,
  GamePhase,
  HudSnapshot,
  Particle,
  Projectile,
  SummonBeam,
  TerrainType,
  Tile,
  TimeOfDay,
  Unit,
  UnitTemplate
} from './types';
import { ELEMENTS, getElementRelation, TERRAIN_META, TIME_META, TIME_ORDER } from './elements';
import {
  axialToWorld,
  computeReachableTiles,
  coordKey,
  getHexVertices,
  HEIGHT_STEP,
  HEX_DIRS,
  HEX_RADIUS_X,
  HEX_RADIUS_Y,
  hexDistance,
  pointInPolygon,
  reconstructPath
} from './hex';
import { getUnitSprite } from './sprites';
import { buildStage1, createUnit, ENEMY_SUMMON_POOL, MAX_UNITS_PER_SIDE, SUMMON_POOL } from './stage1';
import { sound } from './audio';

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  color: string;
}

interface StarPoint {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  size: number;
  phase: number;
  tint: string;
}

interface UndoSnapshot {
  units: Unit[];
  nodeOwners: Array<[string, 'player' | 'enemy' | null]>;
  mp: number;
  enemyMp: number;
  playerSummonedThisTurn: boolean;
  kills: number;
  logMessage: string;
}

// Dreamy Sci-Fi Astral Planet Palette (luminous teal moss, star-alloy decks, plasma rivers)
const TERRAIN_PALETTE: Record<TerrainType, { top: string; topHi: string; left: string; right: string }> = {
  grass: { top: '#24585c', topHi: '#2f6d72', left: '#1a3842', right: '#132830' },
  forest: { top: '#1a454d', topHi: '#245963', left: '#152f38', right: '#0f2229' },
  bridge: { top: '#4e677a', topHi: '#628096', left: '#344757', right: '#253340' },
  stone: { top: '#3f5163', topHi: '#4e647a', left: '#2b3745', right: '#1f2833' },
  shrine: { top: '#264d5e', topHi: '#336378', left: '#1c3745', right: '#142730' },
  water: { top: '#156282', topHi: '#1f7ba0', left: '#0e4159', right: '#0a2f42' },
  cliff: { top: '#2f3d52', topHi: '#3c4d66', left: '#212b3b', right: '#171f2b' }
};

export class TacticsEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onHudUpdate: (snap: HudSnapshot) => void;

  private tiles = new Map<string, Tile>();
  private sortedTiles: Tile[] = [];
  private units: Unit[] = [];
  private undoStack: UndoSnapshot[] = [];
  private stars: StarPoint[] = [];

  private phase: GamePhase = 'title';
  private turn = 1;
  private timeIndex = 0;
  private mp = 60;
  private enemyMp = 60;
  private playerSummonedThisTurn = false;
  private kills = 0;
  private logMessage = '點擊我方指揮官「陸離」，開始召喚五行英雄！';

  private selectedUnitId: string | null = null;
  private actionMode: ActionMode = 'idle';
  private reachable = new Map<string, { cost: number; parent: string | null }>();
  private attackTargets = new Set<string>();
  private healTargets = new Set<string>();
  private summonTiles = new Set<string>();
  private pendingSummonTemplate: UnitTemplate | null = null;

  private hoveredKey: string | null = null;
  private isAnimating = false;

  // Camera
  private camX = 0;
  private camY = 12;
  private zoom = 1.1;
  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;
  private commanderStandeeImg: HTMLImageElement;
  private commanderStandeeLoaded = false;
  private commanderWalkImg: HTMLImageElement;
  private commanderWalkLoaded = false;
  private commanderCastImg: HTMLImageElement;
  private commanderCastLoaded = false;
  private commanderCastTimer = -1;
  private commanderCastDuration = 0.62;

  // Pointer drag state
  private dragging = false;
  private dragMoved = false;
  private lastPtrX = 0;
  private lastPtrY = 0;

  // Effects
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private projectiles: Projectile[] = [];
  private summonBeams: SummonBeam[] = [];
  private motes: AmbientMote[] = [];
  private shakeTimer = 0;
  private shakeStrength = 0;
  private clock = 0;
  private rafId = 0;
  private lastFrameTime = 0;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.onHudUpdate = onHudUpdate;

    this.commanderStandeeImg = new Image();
    this.commanderStandeeImg.onload = () => { this.commanderStandeeLoaded = true; };
    this.commanderStandeeImg.src = commanderStandeeUrl;
    this.commanderWalkImg = new Image();
    this.commanderWalkImg.onload = () => { this.commanderWalkLoaded = true; };
    this.commanderWalkImg.src = commanderWalkUrl;
    this.commanderCastImg = new Image();
    this.commanderCastImg.onload = () => { this.commanderCastLoaded = true; };
    this.commanderCastImg.src = commanderCastUrl;
    this.initAmbientMotes();
    this.resize();
    this.loadStage();
    this.bindEvents();

    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
    this.emitHud();
  }

  private initAmbientMotes(): void {
    this.motes = [];
    for (let i = 0; i < 42; i++) {
      this.motes.push({
        x: (Math.random() - 0.5) * 920,
        y: (Math.random() - 0.5) * 520,
        vx: (Math.random() - 0.5) * 14,
        vy: -7 - Math.random() * 11,
        size: Math.random() > 0.65 ? 3 : 2,
        phase: Math.random() * Math.PI * 2,
        color: Math.random() > 0.45 ? '#7ef9ff' : Math.random() > 0.5 ? '#ffe89c' : '#a7f3d0'
      });
    }
    this.stars = [];
    for (let i = 0; i < 95; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random() * 0.78,
        size: Math.random() > 0.8 ? 2 : 1,
        phase: Math.random() * Math.PI * 2,
        tint: Math.random() > 0.6 ? '#bff6ff' : Math.random() > 0.5 ? '#fff3cf' : '#e2e8f0'
      });
    }
  }

  public loadStage(): void {
    const stage = buildStage1();
    this.tiles = stage.tiles;
    this.units = stage.units;
    this.sortedTiles = Array.from(this.tiles.values()).sort((a, b) => {
      if (a.r !== b.r) return a.r - b.r;
      if (a.q !== b.q) return a.q - b.q;
      return a.height - b.height;
    });

    this.turn = 1;
    this.timeIndex = 0;
    this.mp = 60;
    this.enemyMp = 60;
    this.playerSummonedThisTurn = false;
    this.undoStack = [];
    this.kills = 0;
    this.selectedUnitId = null;
    this.actionMode = 'idle';
    this.reachable.clear();
    this.attackTargets.clear();
    this.healTargets.clear();
    this.summonTiles.clear();
    this.pendingSummonTemplate = null;
    this.particles = [];
    this.floatingTexts = [];
    this.projectiles = [];
    this.summonBeams = [];
    this.isAnimating = false;
    this.logMessage = '開拓目標：淨化「骸曜」· 點擊「躍遷部署」召喚先遣英雄！';
    this.resetCamera();
    this.emitHud();
  }

  public startGame(): void {
    sound.turnPlayer();
    this.phase = 'player';
    // Auto-select player Commander on Turn 1 for immediate intuitive flow
    const cmd = this.getPlayerCommander();
    if (cmd) {
      this.selectedUnitId = cmd.uid;
      this.actionMode = 'move';
      this.reachable = computeReachableTiles(cmd, this.tiles, this.units);
      this.computeTargets(cmd);
    }
    this.logMessage = '登陸成功！按「躍遷部署」從軌道召喚先遣英雄';
    this.emitHud();
  }

  public restartGame(): void {
    this.loadStage();
    this.startGame();
  }

  public resetCamera(): void {
    this.camX = 0;
    this.camY = 12;
    const fitW = this.viewW / 760;
    const fitH = this.viewH / 560;
    this.zoom = Math.max(0.46, Math.min(1.22, Math.min(fitW, fitH)));
  }

  public adjustZoom(delta: number): void {
    this.zoom = Math.max(0.6, Math.min(2.0, this.zoom + delta));
  }

  public toggleMute(): boolean {
    sound.muted = !sound.muted;
    this.emitHud();
    return sound.muted;
  }

  private getTimeOfDay(): TimeOfDay {
    return TIME_ORDER[this.timeIndex % TIME_ORDER.length];
  }

  private getSelectedUnit(): Unit | null {
    if (!this.selectedUnitId) return null;
    return this.units.find((u) => u.uid === this.selectedUnitId && u.hp > 0) ?? null;
  }

  private getPlayerCommander(): Unit | undefined {
    return this.units.find((u) => u.faction === 'player' && u.isCommander && u.hp > 0);
  }

  private getEnemyCommander(): Unit | undefined {
    return this.units.find((u) => u.faction === 'enemy' && u.isCommander && u.hp > 0);
  }

  private getUnitAt(q: number, r: number): Unit | undefined {
    return this.units.find((u) => u.hp > 0 && u.q === q && u.r === r);
  }

  private countUnits(faction: 'player' | 'enemy'): number {
    return this.units.filter((u) => u.faction === faction && u.hp > 0).length;
  }

  private getOpenSummonTiles(commander: Unit): string[] {
    const res: string[] = [];
    for (const d of HEX_DIRS) {
      const nq = commander.q + d.q;
      const nr = commander.r + d.r;
      const t = this.tiles.get(coordKey(nq, nr));
      if (!t || !TERRAIN_META[t.terrain].passable) continue;
      if (this.getUnitAt(nq, nr)) continue;
      res.push(coordKey(nq, nr));
    }
    return res;
  }

  private canPlayerSummon(): boolean {
    const cmd = this.getPlayerCommander();
    if (!cmd || this.phase !== 'player' || this.playerSummonedThisTurn) return false;
    if (this.countUnits('player') >= MAX_UNITS_PER_SIDE) return false;
    if (this.getOpenSummonTiles(cmd).length === 0) return false;
    return this.mp >= 22;
  }

  // ===== PUBLIC UI ACTIONS =====

  public triggerAttackMode(): void {
    const u = this.getSelectedUnit();
    if (!u || u.faction !== 'player' || u.acted || this.isAnimating) return;
    this.actionMode = 'attack';
    this.computeTargets(u);
    sound.select();
    this.logMessage = '選擇紅色目標進行攻擊';
    this.emitHud();
  }

  public triggerHealMode(): void {
    const u = this.getSelectedUnit();
    if (!u || !u.canHeal || u.acted || this.isAnimating) return;
    this.actionMode = 'heal';
    this.computeTargets(u);
    sound.select();
    this.logMessage = '選擇綠色我方單位進行治療';
    this.emitHud();
  }

  public selectSummonTemplate(tpl: UnitTemplate): void {
    const cmd = this.getPlayerCommander();
    if (!cmd || this.phase !== 'player' || this.playerSummonedThisTurn) return;
    if (this.countUnits('player') >= MAX_UNITS_PER_SIDE) {
      this.logMessage = `我方場上單位已達上限 (${MAX_UNITS_PER_SIDE})`;
      this.emitHud();
      return;
    }
    if ((tpl.summonCost ?? 99) > this.mp) return;
    const open = this.getOpenSummonTiles(cmd);
    if (open.length === 0) {
      this.logMessage = '指揮官周圍沒有空地可以召喚';
      this.emitHud();
      return;
    }
    this.selectedUnitId = cmd.uid;
    this.pendingSummonTemplate = tpl;
    this.actionMode = 'summon';
    this.summonTiles = new Set(open);
    this.reachable.clear();
    this.attackTargets.clear();
    this.healTargets.clear();
    sound.select();
    this.logMessage = `點擊指揮官周圍發光格召喚【${tpl.name}】`;
    this.emitHud();
  }

  private pushUndoSnapshot(): void {
    const nodeOwners: Array<[string, 'player' | 'enemy' | null]> = [];
    for (const [k, t] of this.tiles.entries()) {
      if (t.terrain === 'shrine') {
        nodeOwners.push([k, t.nodeOwner ?? null]);
      }
    }
    this.undoStack.push({
      units: this.units.map((u) => ({
        ...u,
        visX: undefined,
        visY: undefined,
        animOffsetX: 0,
        animOffsetY: 0,
        hitFlash: 0,
        spawnScale: 1
      })),
      nodeOwners,
      mp: this.mp,
      enemyMp: this.enemyMp,
      playerSummonedThisTurn: this.playerSummonedThisTurn,
      kills: this.kills,
      logMessage: this.logMessage
    });
    if (this.undoStack.length > 24) this.undoStack.shift();
  }

  public undoLastAction(): void {
    if (this.phase !== 'player' || this.isAnimating || this.undoStack.length === 0) return;
    const snap = this.undoStack.pop()!;
    this.units = snap.units.map((u) => ({ ...u }));
    for (const [k, owner] of snap.nodeOwners) {
      const t = this.tiles.get(k);
      if (t) t.nodeOwner = owner;
    }
    this.mp = snap.mp;
    this.enemyMp = snap.enemyMp;
    this.playerSummonedThisTurn = snap.playerSummonedThisTurn;
    this.kills = snap.kills;
    this.clearSelection();
    sound.cancel();
    this.logMessage = `已還原上一步指令（可再還原 ${this.undoStack.length} 次）`;
    this.emitHud();
  }

  public waitSelectedUnit(): void {
    const u = this.getSelectedUnit();
    if (!u || u.faction !== 'player' || u.acted || this.isAnimating) return;
    this.pushUndoSnapshot();
    u.acted = true;
    u.moved = true;
    this.checkNodeCapture(u);
    this.clearSelection();
    sound.select();
    this.logMessage = `${u.name} 待機完成（可按「還原」取消）`;
    this.emitHud();
  }

  public cancelSelection(): void {
    if (this.isAnimating) return;
    this.clearSelection();
    sound.cancel();
    this.emitHud();
  }

  private clearSelection(): void {
    this.selectedUnitId = null;
    this.actionMode = 'idle';
    this.reachable.clear();
    this.attackTargets.clear();
    this.healTargets.clear();
    this.summonTiles.clear();
    this.pendingSummonTemplate = null;
  }

  public endPlayerTurn(): void {
    if (this.phase !== 'player' || this.isAnimating) return;
    this.clearSelection();
    this.undoStack = [];
    this.phase = 'enemy';
    sound.turnEnemy();
    this.logMessage = '敵方回合：失控核心「骸曜」行動中…';
    this.emitHud();
    void this.runEnemyTurn();
  }

  // ===== TARGETING & FORECAST =====

  private computeTargets(unit: Unit): void {
    this.attackTargets.clear();
    this.healTargets.clear();
    for (const other of this.units) {
      if (other.hp <= 0) continue;
      const dist = hexDistance(unit, other);
      if (other.faction !== unit.faction && dist >= unit.rangeMin && dist <= unit.rangeMax) {
        this.attackTargets.add(coordKey(other.q, other.r));
      }
      if (unit.canHeal && other.faction === unit.faction && other.hp < other.maxHp && dist <= 2) {
        this.healTargets.add(coordKey(other.q, other.r));
      }
    }
  }

  private calculateCombat(attacker: Unit, target: Unit): CombatForecast {
    const aTile = this.tiles.get(coordKey(attacker.q, attacker.r));
    const tTile = this.tiles.get(coordKey(target.q, target.r));
    const { relation, multiplier } = getElementRelation(attacker.element, target.element);
    const heightDiff = (aTile?.height ?? 1) - (tTile?.height ?? 1);
    const heightBonus = heightDiff > 0 ? 0.15 : heightDiff < 0 ? -0.08 : 0;
    const terrainDef = tTile ? TERRAIN_META[tTile.terrain].defBonus : 0;

    const raw = attacker.atk - target.def * (0.58 + terrainDef * 0.5);
    const dmg = Math.max(6, Math.round(raw * multiplier * (1 + heightBonus)));

    return {
      attackerId: attacker.uid,
      targetId: target.uid,
      kind: 'attack',
      amount: dmg,
      multiplier,
      relation,
      heightBonus,
      remainingHp: Math.max(0, target.hp - dmg)
    };
  }

  private calculateHeal(healer: Unit, target: Unit): CombatForecast {
    const amount = healer.healPower ?? 26;
    return {
      attackerId: healer.uid,
      targetId: target.uid,
      kind: 'heal',
      amount,
      multiplier: 1,
      relation: 'neutral',
      heightBonus: 0,
      remainingHp: Math.min(target.maxHp, target.hp + amount)
    };
  }

  private getActiveForecast(): CombatForecast | null {
    if (this.phase !== 'player' || !this.hoveredKey) return null;
    const sel = this.getSelectedUnit();
    if (!sel || sel.faction !== 'player' || sel.acted) return null;
    const [q, r] = this.hoveredKey.split(',').map(Number);
    const target = this.getUnitAt(q, r);
    if (!target) return null;

    if (this.actionMode === 'heal' && this.healTargets.has(this.hoveredKey)) {
      return this.calculateHeal(sel, target);
    }
    if (
      (this.actionMode === 'attack' || this.actionMode === 'move') &&
      target.faction === 'enemy' &&
      this.attackTargets.has(this.hoveredKey)
    ) {
      return this.calculateCombat(sel, target);
    }
    return null;
  }

  // ===== INTERACTION =====

  private selectHex(key: string): void {
    if (this.phase !== 'player' || this.isAnimating) return;
    const [q, r] = key.split(',').map(Number);
    const clickedUnit = this.getUnitAt(q, r);
    const sel = this.getSelectedUnit();

    // Summon placement
    if (sel && this.actionMode === 'summon' && this.pendingSummonTemplate && this.summonTiles.has(key)) {
      void this.executeSummon(sel, this.pendingSummonTemplate, q, r);
      return;
    }

    // Heal target
    if (sel && this.actionMode === 'heal' && clickedUnit && this.healTargets.has(key)) {
      void this.executeHeal(sel, clickedUnit);
      return;
    }

    // Attack target
    if (
      sel &&
      sel.faction === 'player' &&
      !sel.acted &&
      clickedUnit &&
      clickedUnit.faction === 'enemy' &&
      this.attackTargets.has(key)
    ) {
      void this.executeAttack(sel, clickedUnit);
      return;
    }

    // Move selected unit
    if (
      sel &&
      sel.faction === 'player' &&
      !sel.moved &&
      this.actionMode === 'move' &&
      this.reachable.has(key) &&
      key !== coordKey(sel.q, sel.r)
    ) {
      void this.executeMove(sel, key);
      return;
    }

    // Select a unit
    if (clickedUnit) {
      this.selectedUnitId = clickedUnit.uid;
      this.summonTiles.clear();
      this.pendingSummonTemplate = null;
      if (clickedUnit.faction === 'player' && !clickedUnit.acted) {
        this.actionMode = clickedUnit.moved ? 'attack' : 'move';
        this.reachable = clickedUnit.moved ? new Map() : computeReachableTiles(clickedUnit, this.tiles, this.units);
        this.computeTargets(clickedUnit);
        this.logMessage = `已選取【${clickedUnit.name}】(${ELEMENTS[clickedUnit.element].label})${clickedUnit.isCommander && !this.playerSummonedThisTurn ? ' · 可召喚 1 名英雄' : ''}`;
      } else {
        this.actionMode = 'idle';
        this.reachable.clear();
        this.attackTargets.clear();
        this.healTargets.clear();
        this.logMessage = `檢視【${clickedUnit.name}】(${ELEMENTS[clickedUnit.element].label})`;
      }
      sound.select();
      this.emitHud();
      return;
    }

    // Empty ground click clears selection
    if (this.selectedUnitId) {
      this.clearSelection();
      sound.cancel();
      this.emitHud();
    }
  }

  // ===== ACTIONS & ANIMATIONS =====

  private sleep(ms: number): Promise<void> {
    return new Promise((res) => setTimeout(res, ms));
  }

  private async executeMove(unit: Unit, targetKey: string): Promise<void> {
    if (unit.faction === 'player') this.pushUndoSnapshot();
    this.isAnimating = true;
    const path = reconstructPath(targetKey, this.reachable);
    const startPos = axialToWorld(unit.q, unit.r, this.tiles.get(coordKey(unit.q, unit.r))?.height ?? 1);
    unit.visX = startPos.x;
    unit.visY = startPos.y;

    for (let i = 1; i < path.length; i++) {
      const from = path[i - 1];
      const to = path[i];
      const p0 = axialToWorld(from.q, from.r, this.tiles.get(coordKey(from.q, from.r))?.height ?? 1);
      const p1 = axialToWorld(to.q, to.r, this.tiles.get(coordKey(to.q, to.r))?.height ?? 1);
      if (p1.x > p0.x + 1) unit.facing = 1;
      else if (p1.x < p0.x - 1) unit.facing = -1;

      sound.step();
      const steps = 10;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        unit.visX = p0.x + (p1.x - p0.x) * t;
        unit.visY = p0.y + (p1.y - p0.y) * t - (unit.spriteKey === 'player_commander' ? Math.abs(Math.sin(t * Math.PI * 2)) * 2.5 : Math.sin(t * Math.PI) * 14);
        await this.sleep(16);
      }
    }

    const dest = path[path.length - 1];
    unit.q = dest.q;
    unit.r = dest.r;
    unit.visX = undefined;
    unit.visY = undefined;
    unit.moved = true;

    this.checkNodeCapture(unit);
    this.isAnimating = false;

    if (unit.faction === 'player') {
      this.reachable.clear();
      this.computeTargets(unit);
      this.actionMode = this.attackTargets.size > 0 ? 'attack' : 'idle';
      this.logMessage = `${unit.name} 移動完畢${unit.isCommander && !this.playerSummonedThisTurn ? '，可召喚援軍或待機' : ''}`;
      this.emitHud();
    }
  }

  private async executeAttack(attacker: Unit, target: Unit): Promise<void> {
    if (attacker.faction === 'player') this.pushUndoSnapshot();
    this.isAnimating = true;
    const aTile = this.tiles.get(coordKey(attacker.q, attacker.r));
    const tTile = this.tiles.get(coordKey(target.q, target.r));
    const aPos = axialToWorld(attacker.q, attacker.r, aTile?.height ?? 1);
    if (attacker.spriteKey === 'player_commander') {
      this.commanderCastDuration = 0.56;
      this.commanderCastTimer = 0;
    }
    const tPos = axialToWorld(target.q, target.r, tTile?.height ?? 1);
    attacker.facing = tPos.x >= aPos.x ? 1 : -1;

    const forecast = this.calculateCombat(attacker, target);
    const dist = hexDistance(attacker, target);
    const elColor = ELEMENTS[attacker.element].particle;

    if (dist > 1) {
      this.projectiles.push({
        x: aPos.x,
        y: aPos.y - 30,
        startX: aPos.x,
        startY: aPos.y - 30,
        targetX: tPos.x,
        targetY: tPos.y - 26,
        t: 0,
        duration: 0.24,
        color: elColor,
        element: attacker.element
      });
      await this.sleep(240);
    } else {
      const dx = (tPos.x - aPos.x) * 0.48;
      const dy = (tPos.y - aPos.y) * 0.48;
      for (let i = 1; i <= 5; i++) {
        attacker.animOffsetX = (dx * i) / 5;
        attacker.animOffsetY = (dy * i) / 5;
        await this.sleep(16);
      }
    }

    target.hp = Math.max(0, target.hp - forecast.amount);
    target.hitFlash = 0.24;
    this.shakeTimer = forecast.relation === 'counter' ? 0.24 : 0.14;
    this.shakeStrength = forecast.relation === 'counter' ? 7 : 4;
    sound.hit(forecast.relation === 'counter');

    this.spawnBurst(tPos.x, tPos.y - 24, elColor, forecast.relation === 'counter' ? 20 : 12);
    const tag = forecast.relation === 'counter' ? ' 克制!' : forecast.relation === 'weak' ? ' 抵抗' : '';
    this.spawnFloatingText(
      tPos.x,
      tPos.y - 54,
      `-${forecast.amount}${tag}`,
      forecast.relation === 'counter' ? '#ffd166' : '#ff8a73',
      forecast.relation === 'counter' ? 1.25 : 1.0
    );

    if (dist <= 1) {
      for (let i = 4; i >= 0; i--) {
        attacker.animOffsetX = ((tPos.x - aPos.x) * 0.48 * i) / 5;
        attacker.animOffsetY = ((tPos.y - aPos.y) * 0.48 * i) / 5;
        await this.sleep(16);
      }
    }
    attacker.animOffsetX = 0;
    attacker.animOffsetY = 0;
    attacker.acted = true;
    attacker.moved = true;

    if (target.hp <= 0) {
      this.spawnBurst(tPos.x, tPos.y - 18, '#fff2c2', 24);
      if (target.faction === 'enemy') {
        this.kills++;
        this.mp += 10;
        this.spawnFloatingText(tPos.x, tPos.y - 76, '+10 星能', '#7cc4fa', 0.92);
      }
      this.logMessage = `${attacker.name} 擊敗了 ${target.name}！`;
    } else {
      this.logMessage = `${attacker.name} 對 ${target.name} 造成 ${forecast.amount} 傷害${tag}`;
    }

    await this.sleep(200);
    this.isAnimating = false;
    this.checkVictoryOrDefeat();
    if (attacker.faction === 'player' && this.phase === 'player') {
      this.clearSelection();
    }
    this.emitHud();
  }

  private async executeHeal(healer: Unit, target: Unit): Promise<void> {
    if (healer.faction === 'player') this.pushUndoSnapshot();
    this.isAnimating = true;
    const tTile = this.tiles.get(coordKey(target.q, target.r));
    const tPos = axialToWorld(target.q, target.r, tTile?.height ?? 1);
    const amount = healer.healPower ?? 26;
    target.hp = Math.min(target.maxHp, target.hp + amount);
    sound.heal();
    this.spawnBurst(tPos.x, tPos.y - 18, '#66e6a1', 16);
    this.spawnFloatingText(tPos.x, tPos.y - 52, `+${amount} HP`, '#7cf5b5', 1.1);
    healer.acted = true;
    healer.moved = true;
    this.logMessage = `${healer.name} 治癒了 ${target.name} (+${amount} HP)`;
    await this.sleep(260);
    this.isAnimating = false;
    this.clearSelection();
    this.emitHud();
  }

  private async executeSummon(commander: Unit, tpl: UnitTemplate, q: number, r: number): Promise<void> {
    if (commander.faction === 'player') this.pushUndoSnapshot();
    this.isAnimating = true;
    const cost = tpl.summonCost ?? 22;
    if (commander.faction === 'player') {
      this.mp -= cost;
      this.playerSummonedThisTurn = true;
    } else {
      this.enemyMp -= cost;
    }

    const tTile = this.tiles.get(coordKey(q, r));
    const pos = axialToWorld(q, r, tTile?.height ?? 1);
    if (commander.spriteKey === 'player_commander') {
      this.commanderCastDuration = 0.62;
      this.commanderCastTimer = 0;
    }
    const beamColor = ELEMENTS[tpl.element].border;

    this.summonBeams.push({
      x: pos.x,
      y: pos.y,
      color: commander.faction === 'player' ? beamColor : '#ff5e57',
      life: 0.55,
      maxLife: 0.55
    });
    sound.summon();
    this.spawnBurst(pos.x, pos.y - 22, beamColor, 26);

    const newUnit = createUnit(tpl, q, r, commander.faction === 'player' ? 1 : -1);
    newUnit.acted = true; // summoning sickness: cannot act on the turn summoned
    newUnit.moved = true;
    newUnit.spawnScale = 0.05;
    this.units.push(newUnit);

    this.spawnFloatingText(
      pos.x,
      pos.y - 60,
      commander.faction === 'player' ? `召喚 ${ELEMENTS[tpl.element].label}!` : `敵軍召喚!`,
      commander.faction === 'player' ? '#9be7ff' : '#ff9f96',
      1.12
    );

    this.checkNodeCapture(newUnit);
    this.logMessage = `${commander.name} 召喚了【${tpl.name}】(${ELEMENTS[tpl.element].label})！`;
    await this.sleep(360);
    this.isAnimating = false;

    if (commander.faction === 'player') {
      this.summonTiles.clear();
      this.pendingSummonTemplate = null;
      // Let Commander still move/act after summoning if they haven't moved yet!
      if (!commander.moved) {
        this.selectedUnitId = commander.uid;
        this.actionMode = 'move';
        this.reachable = computeReachableTiles(commander, this.tiles, this.units);
        this.computeTargets(commander);
      } else {
        this.clearSelection();
      }
    }
    this.emitHud();
  }

  private checkNodeCapture(unit: Unit): void {
    const t = this.tiles.get(coordKey(unit.q, unit.r));
    if (!t || t.terrain !== 'shrine') return;
    if (t.nodeOwner === unit.faction) return;
    t.nodeOwner = unit.faction;
    const pos = axialToWorld(t.q, t.r, t.height);
    sound.capture();
    this.spawnBurst(pos.x, pos.y - 16, unit.faction === 'player' ? '#62d4c8' : '#ff6b57', 22);
    this.spawnFloatingText(
      pos.x,
      pos.y - 52,
      unit.faction === 'player' ? '佔領靈脈！' : '靈脈失守',
      unit.faction === 'player' ? '#82f5e7' : '#ff9482',
      1.08
    );
  }

  private checkVictoryOrDefeat(): void {
    const bossAlive = Boolean(this.getEnemyCommander());
    const commanderAlive = Boolean(this.getPlayerCommander());

    if (!bossAlive) {
      this.phase = 'victory';
      sound.victory();
      this.logMessage = '開拓成功！失控核心「骸曜」已被淨化！';
    } else if (!commanderAlive) {
      this.phase = 'defeat';
      sound.defeat();
      this.logMessage = '任務中斷：星拓指揮官「陸離」撤離。';
    }
  }

  // ===== ENEMY AI (WITH COUNTER-ELEMENT SUMMONING!) =====

  private pickEnemySummon(): UnitTemplate | null {
    const affordable = ENEMY_SUMMON_POOL.filter((t) => (t.summonCost ?? 99) <= this.enemyMp);
    if (affordable.length === 0) return null;

    const playerUnits = this.units.filter((u) => u.faction === 'player' && u.hp > 0);
    // Score each candidate based on countering player units on the board
    let best: UnitTemplate[] = [];
    let bestScore = -999;

    for (const cand of affordable) {
      let score = 0;
      for (const p of playerUnits) {
        const rel = getElementRelation(cand.element, p.element);
        if (rel.relation === 'counter') score += 28;
        else if (rel.relation === 'weak') score -= 12;
      }
      // Small diversity bonus so enemy doesn't spam only 1 unit type
      const alreadyCount = this.units.filter((u) => u.faction === 'enemy' && u.hp > 0 && u.id === cand.id).length;
      score -= alreadyCount * 14;
      score += Math.random() * 8;

      if (score > bestScore) {
        bestScore = score;
        best = [cand];
      } else if (Math.abs(score - bestScore) < 0.1) {
        best.push(cand);
      }
    }
    return best[0] ?? affordable[0];
  }

  private async runEnemyTurn(): Promise<void> {
    await this.sleep(580);

    // 1. Enemy MP regeneration
    let enemyNodes = 0;
    for (const t of this.tiles.values()) {
      if (t.terrain === 'shrine' && t.nodeOwner === 'enemy') enemyNodes++;
    }
    if (this.turn > 1) {
      this.enemyMp += 10 + enemyNodes * 8;
    }

    // 2. Enemy Commander summons a counter-element unit if under cap & enough MP
    const boss = this.getEnemyCommander();
    if (boss && this.countUnits('enemy') < MAX_UNITS_PER_SIDE) {
      const openTiles = this.getOpenSummonTiles(boss);
      const summonTpl = this.pickEnemySummon();
      if (openTiles.length > 0 && summonTpl) {
        // Prefer summoning closer to the center bridge / Spirit Node
        openTiles.sort((a, b) => {
          const [aq, ar] = a.split(',').map(Number);
          const [bq, br] = b.split(',').map(Number);
          return hexDistance({ q: aq, r: ar }, { q: 0, r: 0 }) - hexDistance({ q: bq, r: br }, { q: 0, r: 0 });
        });
        const [sq, sr] = openTiles[0].split(',').map(Number);
        await this.executeSummon(boss, summonTpl, sq, sr);
        await this.sleep(240);
      }
    }

    // 3. Act with all ready enemy units (newly summoned ones have acted = true)
    const enemies = this.units.filter((u) => u.faction === 'enemy' && u.hp > 0 && !u.acted);
    for (const enemy of enemies) {
      if (this.phase !== 'enemy') break;
      const players = this.units.filter((u) => u.faction === 'player' && u.hp > 0);
      if (players.length === 0) break;

      const reach = computeReachableTiles(enemy, this.tiles, this.units);
      let bestScore = -9999;
      let bestMoveKey = coordKey(enemy.q, enemy.r);
      let bestTarget: Unit | null = null;

      for (const key of reach.keys()) {
        const [mq, mr] = key.split(',').map(Number);
        const mTile = this.tiles.get(key);
        let foundAttack = false;

        for (const p of players) {
          const dist = hexDistance({ q: mq, r: mr }, p);
          if (dist >= enemy.rangeMin && dist <= enemy.rangeMax) {
            foundAttack = true;
            const rel = getElementRelation(enemy.element, p.element);
            let score = 100 + rel.multiplier * 42 + (1 - p.hp / p.maxHp) * 45;
            if (p.isCommander) score += 28;
            if (mTile?.terrain === 'shrine' && mTile.nodeOwner !== 'enemy') score += 18;
            if (mTile?.height) score += mTile.height * 4;
            if (score > bestScore) {
              bestScore = score;
              bestMoveKey = key;
              bestTarget = p;
            }
          }
        }

        if (!foundAttack) {
          const closestDist = Math.min(...players.map((p) => hexDistance({ q: mq, r: mr }, p)));
          let score = -closestDist * 10;
          if (mTile?.terrain === 'shrine' && mTile.nodeOwner !== 'enemy') score += 32;
          if (enemy.isCommander && this.turn <= 3) {
            // Keep Enemy Commander safely near the northern bastion early on
            score -= Math.abs(mr - -3) * 18;
          }
          if (score > bestScore) {
            bestScore = score;
            bestMoveKey = key;
            bestTarget = null;
          }
        }
      }

      if (bestMoveKey !== coordKey(enemy.q, enemy.r)) {
        this.reachable = reach;
        await this.executeMove(enemy, bestMoveKey);
        await this.sleep(160);
      }

      if (bestTarget && bestTarget.hp > 0 && this.phase === 'enemy') {
        await this.executeAttack(enemy, bestTarget);
        await this.sleep(220);
      }
    }

    if (this.phase === 'enemy') {
      this.startNextPlayerTurn();
    }
  }

  private startNextPlayerTurn(): void {
    this.turn++;
    this.timeIndex = (this.timeIndex + 1) % TIME_ORDER.length;
    this.phase = 'player';
    this.playerSummonedThisTurn = false;

    let playerNodes = 0;
    for (const t of this.tiles.values()) {
      if (t.terrain === 'shrine' && t.nodeOwner === 'player') {
        playerNodes++;
      }
    }
    const mpGain = 10 + playerNodes * 8;
    this.mp += mpGain;

    for (const u of this.units) {
      if (u.hp <= 0) continue;
      u.acted = false;
      u.moved = false;
      const t = this.tiles.get(coordKey(u.q, u.r));
      if (t?.terrain === 'shrine' && t.nodeOwner === u.faction && u.hp < u.maxHp) {
        const heal = 8;
        u.hp = Math.min(u.maxHp, u.hp + heal);
        const pos = axialToWorld(u.q, u.r, t.height);
        this.spawnFloatingText(pos.x, pos.y - 48, `+${heal}`, '#66e6a1', 0.85);
      }
    }

    sound.turnPlayer();
    this.logMessage = `第 ${this.turn} 回合（${TIME_META[this.getTimeOfDay()].label}）· 回復 +${mpGain} 星能`;
    this.emitHud();
  }

  // ===== PARTICLES & VFX =====

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 35 + Math.random() * 115;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 50,
        size: Math.random() > 0.45 ? 4 : 3,
        color,
        life: 0.35 + Math.random() * 0.38,
        maxLife: 0.72,
        gravity: 190
      });
    }
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string, scale = 1): void {
    this.floatingTexts.push({
      x,
      y,
      vy: -40,
      text,
      color,
      life: 1.05,
      maxLife: 1.05,
      scale
    });
  }

  // ===== INPUT & RESIZE =====

  private resize = (): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.viewW = Math.max(320, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);
  };

  private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.viewW / 2) / this.zoom - this.camX,
      y: (sy - this.viewH / 2) / this.zoom - this.camY
    };
  }

  private pickTileAtWorld(wx: number, wy: number): Tile | null {
    for (let i = this.sortedTiles.length - 1; i >= 0; i--) {
      const t = this.sortedTiles[i];
      const pos = axialToWorld(t.q, t.r, t.height);
      const poly = getHexVertices(pos.x, pos.y);
      if (pointInPolygon(wx, wy, poly)) return t;
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.dragging = true;
    this.dragMoved = false;
    this.lastPtrX = e.clientX;
    this.lastPtrY = e.clientY;
    this.canvas.setPointerCapture(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.dragging) {
      const dx = e.clientX - this.lastPtrX;
      const dy = e.clientY - this.lastPtrY;
      if (Math.hypot(dx, dy) > 3) this.dragMoved = true;
      if (this.dragMoved) {
        this.camX += dx / this.zoom;
        this.camY += dy / this.zoom;
        this.camX = Math.max(-360, Math.min(360, this.camX));
        this.camY = Math.max(-240, Math.min(240, this.camY));
      }
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;
    }

    if (e.target !== this.canvas) return;
    const w = this.screenToWorld(e.clientX, e.clientY);
    const tile = this.pickTileAtWorld(w.x, w.y);
    const nextKey = tile ? coordKey(tile.q, tile.r) : null;
    if (nextKey !== this.hoveredKey) {
      this.hoveredKey = nextKey;
      this.emitHud();
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.dragging) return;
    const wasClick = !this.dragMoved;
    this.dragging = false;
    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }
    if (wasClick && e.target === this.canvas) {
      const w = this.screenToWorld(e.clientX, e.clientY);
      const tile = this.pickTileAtWorld(w.x, w.y);
      if (tile) this.selectHex(coordKey(tile.q, tile.r));
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const step = e.deltaY > 0 ? -0.09 : 0.09;
    this.adjustZoom(step);
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.resize);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
  }

  // ===== MAIN LOOP =====

  private loop = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    this.clock += dt;

    this.update(dt);
    this.render();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.commanderCastTimer >= 0) {
      this.commanderCastTimer += dt;
      if (this.commanderCastTimer >= this.commanderCastDuration) {
        this.commanderCastTimer = -1;
      }
    }

    for (const u of this.units) {
      if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt);
      if (u.spawnScale < 1) u.spawnScale = Math.min(1, u.spawnScale + dt * 4.2);
    }

    for (let i = this.summonBeams.length - 1; i >= 0; i--) {
      this.summonBeams[i].life -= dt;
      if (this.summonBeams[i].life <= 0) this.summonBeams.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.t += dt / pr.duration;
      if (pr.t >= 1) {
        this.projectiles.splice(i, 1);
        continue;
      }
      pr.x = pr.startX + (pr.targetX - pr.startX) * pr.t;
      pr.y = pr.startY + (pr.targetY - pr.startY) * pr.t - Math.sin(pr.t * Math.PI) * 28;
      if (Math.random() > 0.4) {
        this.particles.push({
          x: pr.x,
          y: pr.y,
          vx: (Math.random() - 0.5) * 18,
          vy: (Math.random() - 0.5) * 18,
          size: 3,
          color: pr.color,
          life: 0.22,
          maxLife: 0.22,
          gravity: 0
        });
      }
    }

    for (const m of this.motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -280) {
        m.y = 280;
        m.x = (Math.random() - 0.5) * 900;
      }
      if (m.x > 460) m.x = -460;
      if (m.x < -460) m.x = 460;
    }
  }

  // ===== RENDERING =====

  private render(): void {
    const ctx = this.ctx;
    const tMeta = TIME_META[this.getTimeOfDay()];

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const grad = ctx.createLinearGradient(0, 0, 0, this.viewH);
    grad.addColorStop(0, tMeta.skyTop);
    grad.addColorStop(1, tMeta.skyBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    this.drawClouds(ctx);

    const sx = this.shakeTimer > 0 ? (Math.random() - 0.5) * this.shakeStrength * 2 : 0;
    const sy = this.shakeTimer > 0 ? (Math.random() - 0.5) * this.shakeStrength * 2 : 0;

    ctx.translate(this.viewW / 2 + sx, this.viewH / 2 + sy);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(this.camX, this.camY);

    // Floating island deep shadow silhouette
    ctx.fillStyle = 'rgba(5, 10, 16, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 148, 332, 82, 0, 0, Math.PI * 2);
    ctx.fill();

    const unitByKey = new Map<string, Unit>();
    for (const u of this.units) {
      if (u.hp > 0 && u.visX === undefined) {
        unitByKey.set(coordKey(u.q, u.r), u);
      }
    }

    for (const tile of this.sortedTiles) {
      const key = coordKey(tile.q, tile.r);
      this.drawHexTile(ctx, tile, key);
      if (tile.prop) this.drawProp(ctx, tile);
      const u = unitByKey.get(key);
      if (u) this.drawUnit(ctx, u);
    }

    for (const u of this.units) {
      if (u.hp > 0 && u.visX !== undefined) {
        this.drawUnit(ctx, u);
      }
    }

    // Summon Beams (dramatic vertical magic pillar)
    for (const beam of this.summonBeams) {
      const alpha = Math.max(0, beam.life / beam.maxLife);
      const w = 18 + (1 - alpha) * 28;
      ctx.save();
      ctx.globalAlpha = alpha * 0.72;
      const bGrad = ctx.createLinearGradient(beam.x, beam.y - 220, beam.x, beam.y + 8);
      bGrad.addColorStop(0, 'transparent');
      bGrad.addColorStop(0.55, beam.color);
      bGrad.addColorStop(1, '#ffffff');
      ctx.fillStyle = bGrad;
      ctx.fillRect(beam.x - w / 2, beam.y - 220, w, 224);
      ctx.strokeStyle = beam.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(beam.x, beam.y + 2, 18 + (1 - alpha) * 24, 9 + (1 - alpha) * 12, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const pr of this.projectiles) {
      ctx.fillStyle = pr.color;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x - p.size / 2), Math.round(p.y - p.size / 2), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    for (const m of this.motes) {
      const pulse = 0.4 + 0.6 * Math.sin(this.clock * 2.4 + m.phase);
      ctx.globalAlpha = pulse * Math.max(0.18, tMeta.fireflyAlpha);
      ctx.fillStyle = m.color;
      ctx.fillRect(Math.round(m.x), Math.round(m.y), m.size, m.size);
    }
    ctx.globalAlpha = 1;

    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, (ft.life / ft.maxLife) * 1.3));
      const size = Math.round(14 * ft.scale);
      ctx.font = `900 ${size}px "Silkscreen", "Noto Sans TC", sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0c1118';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.fillStyle = tMeta.tint;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    ctx.restore();
  }

  private drawClouds(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    // Twinkling starfield
    for (const st of this.stars) {
      const twinkle = 0.35 + 0.65 * Math.sin(this.clock * 2.1 + st.phase);
      ctx.globalAlpha = twinkle * 0.85;
      ctx.fillStyle = st.tint;
      ctx.fillRect(Math.round(st.x * this.viewW), Math.round(st.y * this.viewH), st.size, st.size);
    }

    // Soft dreamy aurora / nebula ribbons
    ctx.globalAlpha = 0.14;
    const auroraGrad = ctx.createLinearGradient(0, this.viewH * 0.12, this.viewW, this.viewH * 0.48);
    auroraGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
    auroraGrad.addColorStop(0.32, 'rgba(94, 234, 212, 0.65)');
    auroraGrad.addColorStop(0.65, 'rgba(125, 211, 252, 0.5)');
    auroraGrad.addColorStop(1, 'rgba(196, 181, 253, 0)');
    ctx.fillStyle = auroraGrad;
    ctx.beginPath();
    const sway = Math.sin(this.clock * 0.35) * 20;
    ctx.moveTo(0, this.viewH * 0.22 + sway);
    ctx.bezierCurveTo(
      this.viewW * 0.3, this.viewH * 0.08 - sway,
      this.viewW * 0.7, this.viewH * 0.34 + sway,
      this.viewW, this.viewH * 0.18 - sway
    );
    ctx.lineTo(this.viewW, this.viewH * 0.38);
    ctx.bezierCurveTo(
      this.viewW * 0.65, this.viewH * 0.5 + sway,
      this.viewW * 0.35, this.viewH * 0.26 - sway,
      0, this.viewH * 0.4
    );
    ctx.closePath();
    ctx.fill();

    // Distant ringed alien moon silhouette in upper-right sky
    const mx = this.viewW * 0.84;
    const my = this.viewH * 0.2;
    ctx.globalAlpha = 0.26;
    const moonGrad = ctx.createRadialGradient(mx - 12, my - 12, 6, mx, my, 46);
    moonGrad.addColorStop(0, '#e0f7ff');
    moonGrad.addColorStop(0.65, '#7dd3fc');
    moonGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(mx, my, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.32)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(mx, my, 68, 14, -0.22, 0, Math.PI * 2);
    ctx.stroke();

    // Faint drifting cloud wisps
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = '#bae6fd';
    for (let i = 0; i < 4; i++) {
      const cx = ((this.clock * (5 + i * 2) + i * 340) % (this.viewW + 300)) - 150;
      const cy = 70 + i * 110;
      ctx.fillRect(Math.round(cx), cy, 130 + i * 20, 12);
      ctx.fillRect(Math.round(cx + 26), cy - 8, 76 + i * 12, 8);
    }
    ctx.restore();
  }

  private drawHexTile(ctx: CanvasRenderingContext2D, tile: Tile, key: string): void {
    const pos = axialToWorld(tile.q, tile.r, tile.height);
    const pal = TERRAIN_PALETTE[tile.terrain];
    const verts = getHexVertices(pos.x, pos.y);
    const baseDepth = (tile.height + 1.2) * HEIGHT_STEP + 16;

    const drawSide = (i0: number, i1: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(verts[i0].x, verts[i0].y);
      ctx.lineTo(verts[i1].x, verts[i1].y);
      ctx.lineTo(verts[i1].x, verts[i1].y + baseDepth);
      ctx.lineTo(verts[i0].x, verts[i0].y + baseDepth);
      ctx.closePath();
      ctx.fill();
    };

    drawSide(0, 1, pal.right);
    drawSide(1, 2, pal.left);
    drawSide(2, 3, pal.left);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.lineWidth = 1;
    for (let d = 10; d < baseDepth; d += 12) {
      ctx.beginPath();
      ctx.moveTo(verts[2].x, verts[2].y + d);
      ctx.lineTo(verts[1].x, verts[1].y + d);
      ctx.lineTo(verts[0].x, verts[0].y + d);
      ctx.stroke();
    }

    ctx.fillStyle = tile.decorSeed % 2 === 0 ? pal.top : pal.topHi;
    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    for (let i = 1; i < 6; i++) ctx.lineTo(verts[i].x, verts[i].y);
    ctx.closePath();
    ctx.fill();

    if (tile.terrain === 'water') {
      const wave = Math.sin(this.clock * 2.5 + tile.q * 0.9) * 3;
      ctx.fillStyle = 'rgba(125, 249, 255, 0.42)';
      ctx.fillRect(Math.round(pos.x - 16 + wave), Math.round(pos.y - 4), 14, 2);
      ctx.fillRect(Math.round(pos.x + 2 - wave), Math.round(pos.y + 4), 12, 2);
    }

    if (tile.terrain === 'bridge' || tile.terrain === 'stone') {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pos.x - 18, pos.y - 4);
      ctx.lineTo(pos.x + 18, pos.y - 4);
      ctx.moveTo(pos.x - 12, pos.y + 6);
      ctx.lineTo(pos.x + 14, pos.y + 6);
      ctx.stroke();
    }

    if (tile.terrain === 'shrine') {
      const pulse = 0.55 + 0.45 * Math.sin(this.clock * 3.2 + tile.q);
      const nodeColor =
        tile.nodeOwner === 'player'
          ? '#62f5e3'
          : tile.nodeOwner === 'enemy'
            ? '#ff6b57'
            : '#f5c96b';
      ctx.save();
      ctx.strokeStyle = nodeColor;
      ctx.globalAlpha = 0.55 + pulse * 0.4;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y, 24, 12, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = nodeColor;
      ctx.globalAlpha = 0.16 + pulse * 0.14;
      ctx.fill();
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(12, 18, 26, 0.48)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    for (let i = 1; i < 6; i++) ctx.lineTo(verts[i].x, verts[i].y);
    ctx.closePath();
    ctx.stroke();

    const pulse = 0.22 + 0.12 * Math.sin(this.clock * 4.5);
    const drawOverlay = (fill: string, stroke: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < 6; i++) ctx.lineTo(verts[i].x, verts[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    };

    if (this.summonTiles.has(key)) {
      drawOverlay(`rgba(124, 196, 250, ${pulse + 0.16})`, '#9be7ff');
    } else if (this.actionMode === 'heal' && this.healTargets.has(key)) {
      drawOverlay(`rgba(85, 214, 148, ${pulse + 0.14})`, '#6ef2ad');
    } else if ((this.actionMode === 'attack' || this.actionMode === 'move') && this.attackTargets.has(key)) {
      drawOverlay(`rgba(228, 94, 75, ${pulse + 0.16})`, '#ff8875');
    } else if (this.actionMode === 'move' && this.reachable.has(key)) {
      drawOverlay(`rgba(88, 184, 245, ${pulse})`, 'rgba(130, 212, 255, 0.85)');
    }

    if (this.hoveredKey === key && this.phase === 'player') {
      const inner = getHexVertices(pos.x, pos.y, HEX_RADIUS_X - 2, HEX_RADIUS_Y - 1);
      ctx.strokeStyle = '#fff0b8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(inner[0].x, inner[0].y);
      for (let i = 1; i < 6; i++) ctx.lineTo(inner[i].x, inner[i].y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  private drawProp(ctx: CanvasRenderingContext2D, tile: Tile): void {
    const pos = axialToWorld(tile.q, tile.r, tile.height);
    const x = Math.round(pos.x);
    const y = Math.round(pos.y);

    switch (tile.prop) {
      case 'tree': {
        const px = x + 19;
        const py = y - 6;
        ctx.fillStyle = '#3b291c';
        ctx.fillRect(px - 2, py - 8, 4, 9);
        ctx.fillStyle = '#0e7490';
        ctx.fillRect(px - 10, py - 15, 20, 8);
        ctx.fillStyle = '#22d3ee';
        ctx.fillRect(px - 8, py - 22, 16, 8);
        ctx.fillStyle = '#a5f3fc';
        ctx.fillRect(px - 5, py - 28, 10, 7);
        break;
      }
      case 'bamboo': {
        const px = x - 20;
        const py = y - 4;
        const sway = Math.round(Math.sin(this.clock * 2 + tile.decorSeed) * 1.5);
        ctx.fillStyle = '#337544';
        ctx.fillRect(px, py - 24, 3, 24);
        ctx.fillRect(px + 6, py - 19, 3, 19);
        ctx.fillStyle = '#63b874';
        ctx.fillRect(px - 4 + sway, py - 26, 9, 4);
        ctx.fillRect(px + 3 + sway, py - 21, 8, 3);
        break;
      }
      case 'pillar': {
        ctx.fillStyle = '#48515c';
        ctx.fillRect(x - 20, y - 24, 9, 22);
        ctx.fillStyle = '#7c8794';
        ctx.fillRect(x - 22, y - 27, 13, 4);
        ctx.fillRect(x - 22, y - 4, 13, 3);
        break;
      }
      case 'crystal': {
        const floatY = Math.round(Math.sin(this.clock * 2.8 + tile.q) * 3);
        ctx.fillStyle = 'rgba(104, 220, 255, 0.28)';
        ctx.beginPath();
        ctx.arc(x, y - 22 + floatY, 19, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#58c6f5';
        ctx.beginPath();
        ctx.moveTo(x, y - 38 + floatY);
        ctx.lineTo(x + 9, y - 22 + floatY);
        ctx.lineTo(x, y - 8 + floatY);
        ctx.lineTo(x - 9, y - 22 + floatY);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e6f9ff';
        ctx.fillRect(x - 2, y - 30 + floatY, 3, 10);
        break;
      }
      case 'lantern': {
        const px = x + 23;
        const py = y - 2;
        const glow = 0.35 + 0.15 * Math.sin(this.clock * 4 + tile.q);
        ctx.fillStyle = `rgba(255, 206, 115, ${glow})`;
        ctx.beginPath();
        ctx.arc(px, py - 14, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4e555c';
        ctx.fillRect(px - 2, py - 12, 4, 12);
        ctx.fillStyle = '#ffda7a';
        ctx.fillRect(px - 3, py - 17, 6, 5);
        ctx.fillStyle = '#363b40';
        ctx.fillRect(px - 5, py - 20, 10, 3);
        break;
      }
      case 'banner': {
        const wave = Math.round(Math.sin(this.clock * 4) * 2);
        ctx.fillStyle = '#362d30';
        ctx.fillRect(x + 19, y - 30, 3, 30);
        ctx.fillStyle = '#b53328';
        ctx.fillRect(x + 21, y - 28, 12 + wave, 14);
        ctx.fillStyle = '#f5c96b';
        ctx.fillRect(x + 24, y - 24, 5, 5);
        break;
      }
      case 'rock': {
        ctx.fillStyle = '#4f5761';
        ctx.fillRect(x - 19, y - 5, 10, 6);
        ctx.fillStyle = '#737d8a';
        ctx.fillRect(x - 17, y - 7, 6, 3);
        break;
      }
    }
  }

  private drawUnit(ctx: CanvasRenderingContext2D, u: Unit): void {
    const tile = this.tiles.get(coordKey(u.q, u.r));
    const basePos =
      u.visX !== undefined && u.visY !== undefined
        ? { x: u.visX, y: u.visY }
        : axialToWorld(u.q, u.r, tile?.height ?? 1);

    const x = basePos.x + u.animOffsetX;
    const y = basePos.y + u.animOffsetY;
    const bob = u.acted ? 0 : Math.sin(this.clock * 4.2 + u.bobPhase) * 2;
    const isSelected = u.uid === this.selectedUnitId;
    const elMeta = ELEMENTS[u.element];
    const sel = this.getSelectedUnit();

    // 1. Contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.ellipse(x, y + 3, 19, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Strong element-colored ground pedestal ring (INSTANT Five Elements readability!)
    ctx.save();
    ctx.fillStyle = elMeta.bg;
    ctx.strokeStyle = elMeta.border;
    ctx.lineWidth = u.isCommander ? 3 : 2.2;
    ctx.beginPath();
    ctx.ellipse(x, y + 1, u.isCommander ? 23 : 19, u.isCommander ? 11 : 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Extra double ring for Commander & Boss so win/loss targets stand out
    if (u.isCommander) {
      ctx.save();
      ctx.strokeStyle = u.faction === 'player' ? '#fde68a' : '#ff6b6b';
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(this.clock * 3.5);
      ctx.beginPath();
      ctx.ellipse(x, y + 1, 28, 13.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Selected bright gold ring
    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = '#fff3b0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(x, y + 1, 26, 12.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Crisp HD Pixel Sprite (24x24 hero scale for commander + 5 orbiting Five Elements orbs!)
    const sprite = getUnitSprite(u.spriteKey);
    const isRefCommander = u.spriteKey === 'player_commander';
    const scale = (isRefCommander ? 2.5 : u.isCommander ? 2.85 : 2.55) * u.spawnScale;

    if (isRefCommander && !u.acted) {
      const orbColors = ['#f5c96b', '#5eeea0', '#4cc9ff', '#ff7043', '#d4a359'];
      const orbAngles = [-2.68, -2.12, -1.57, -1.02, -0.46];
      ctx.save();
      for (let i = 0; i < 5; i++) {
        const ang = orbAngles[i] + Math.sin(this.clock * 1.6 + i * 0.9) * 0.06;
        const ox = x + Math.cos(ang) * 44;
        const oy = y - 68 + Math.sin(ang) * 32 + Math.sin(this.clock * 3.1 + i * 1.2) * 2.0;
        ctx.fillStyle = orbColors[i];
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.arc(ox, oy, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.arc(ox, oy, 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ox - 0.8, oy - 0.8, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    const dw = sprite.width * scale;
    const dh = sprite.height * scale;

    let barAnchorY = Math.round(y - dh - 5);
    ctx.save();
    ctx.translate(x, y + bob);
    if (u.facing === -1) ctx.scale(-1, 1);
    if (u.acted && u.faction === 'player') {
      ctx.filter = 'grayscale(38%) brightness(0.78)';
    }
    if (u.hitFlash > 0) {
      ctx.filter = 'brightness(2.8)';
    }
    if (isRefCommander && this.commanderCastTimer >= 0 && this.commanderCastLoaded) {
      // REAL 4-frame Attack / Command Cast animation!
      const fw = this.commanderCastImg.width / 4;
      const fh = this.commanderCastImg.height;
      const progress = Math.min(0.999, this.commanderCastTimer / this.commanderCastDuration);
      const frameIdx = Math.floor(progress * 4);
      const sh = 104 * u.spawnScale;
      const sw = sh * (fw / fh);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.commanderCastImg, frameIdx * fw, 0, fw, fh, -sw / 2, -sh + 8, sw, sh);
      barAnchorY = Math.round(y - sh - 2);
    } else if (isRefCommander && u.visX !== undefined && this.commanderWalkLoaded) {
      // REAL 4-frame alternating walk cycle!
      const fw = this.commanderWalkImg.width / 4;
      const fh = this.commanderWalkImg.height;
      const frameIdx = Math.floor(this.clock * 9.5) % 4;
      const sh = 104 * u.spawnScale;
      const sw = sh * (fw / fh);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.commanderWalkImg, frameIdx * fw, 0, fw, fh, -sw / 2, -sh + 8, sw, sh);
      barAnchorY = Math.round(y - sh - 2);
    } else if (isRefCommander && this.commanderStandeeLoaded) {
      const sh = 104 * u.spawnScale;
      const sw = sh * (this.commanderStandeeImg.width / this.commanderStandeeImg.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.commanderStandeeImg, -sw / 2, -sh + 8, sw, sh);
      barAnchorY = Math.round(y - sh - 2);
    } else {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite, -dw / 2, -dh + 6, dw, dh);
    }
    ctx.restore();

    // 4. High-contrast Element Emblem Badge + HP Bar above unit
    const barW = 42;
    const barH = 6;
    const bx = Math.round(x - barW / 2 + 6);
    const by = barAnchorY;
    const ratio = Math.max(0, u.hp / u.maxHp);

    // HP bar background & fill
    ctx.fillStyle = '#090e14';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    ctx.fillStyle = u.faction === 'player' ? '#38e294' : '#ff5f4f';
    ctx.fillRect(bx, by, Math.round(barW * ratio), barH);

    // Large circular Element Emblem badge on left of HP bar
    const ex = bx - 9;
    const ey = by + 3;
    ctx.save();
    ctx.fillStyle = '#0d151e';
    ctx.beginPath();
    ctx.arc(ex, ey, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = elMeta.border;
    ctx.beginPath();
    ctx.arc(ex, ey, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0c1118';
    ctx.font = '900 10px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(elMeta.label, ex, ey + 0.5);
    ctx.restore();

    // 5. Commander crown marker (clarifies Victory/Defeat targets!)
    if (u.isCommander) {
      ctx.save();
      ctx.font = '900 11px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = u.faction === 'player' ? '#fde047' : '#ff7b72';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#0c1118';
      const label = u.faction === 'player' ? '👑 主將' : '☠ 目標';
      ctx.strokeText(label, x, by - 8);
      ctx.fillText(label, x, by - 8);
      ctx.restore();
    }

    // 6. Live Five Elements Counter Indicator when a player unit is selected!
    if (sel && sel.faction === 'player' && u.faction === 'enemy' && this.phase === 'player') {
      const rel = getElementRelation(sel.element, u.element);
      if (rel.relation === 'counter' || rel.relation === 'weak') {
        const iy = by - (u.isCommander ? 22 : 11) + Math.sin(this.clock * 6) * 2;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '900 11px "Noto Sans TC", sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#0c1118';
        const txt = rel.relation === 'counter' ? '▲ 克!' : '▼ 危';
        ctx.strokeText(txt, x, iy);
        ctx.fillStyle = rel.relation === 'counter' ? '#ffe066' : '#9eb0c0';
        ctx.fillText(txt, x, iy);
        ctx.restore();
      }
    }
  }

  // ===== HUD SYNC =====

  public getHudSnapshot(): HudSnapshot {
    let playerNodes = 0;
    let enemyNodes = 0;
    let totalNodes = 0;
    for (const t of this.tiles.values()) {
      if (t.terrain === 'shrine') {
        totalNodes++;
        if (t.nodeOwner === 'player') playerNodes++;
        else if (t.nodeOwner === 'enemy') enemyNodes++;
      }
    }

    const sel = this.getSelectedUnit();
    const cmd = this.getPlayerCommander();

    return {
      phase: this.phase,
      turn: this.turn,
      timeOfDay: this.getTimeOfDay(),
      mp: this.mp,
      enemyMp: this.enemyMp,
      playerNodes,
      enemyNodes,
      totalNodes,
      playerUnits: this.countUnits('player'),
      enemyUnits: this.countUnits('enemy'),
      maxUnitsPerSide: MAX_UNITS_PER_SIDE,
      selectedUnit: sel ? { ...sel } : null,
      actionMode: this.actionMode,
      hoveredTile: this.hoveredKey ? this.tiles.get(this.hoveredKey) ?? null : null,
      forecast: this.getActiveForecast(),
      kills: this.kills,
      alivePlayers: this.countUnits('player'),
      logMessage: this.logMessage,
      canSummonNow: this.canPlayerSummon(),
      commanderAvailable: Boolean(cmd),
      undoCount: this.undoStack.length,
      summonTemplates: SUMMON_POOL,
      muted: sound.muted
    };
  }

  private emitHud(): void {
    this.onHudUpdate(this.getHudSnapshot());
  }
}
