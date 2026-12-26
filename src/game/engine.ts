import {
  ActionMode,
  CombatForecast,
  FloatingText,
  GamePhase,
  HudSnapshot,
  Particle,
  Projectile,
  SummonBeam,
  Tile,
  TimelineEntry,
  TimeOfDay,
  Unit,
  UnitTemplate,
} from './types';
import { Container } from 'pixi.js';
import { ELEMENTS, getElementRelation, TERRAIN_META, TIME_META, TIME_ORDER } from './elements';
import {
  axialToWorld,
  computeReachableTiles,
  coordKey,
  getHexVertices,
  HEX_DIRS,
  hexDistance,
  pointInPolygon,
  reconstructPath,
} from './hex';
import { buildStage1, createUnit, ENEMY_SUMMON_POOL, MAX_UNITS_PER_SIDE, SUMMON_POOL } from './stage1';
import { buildStage2 } from './stage2';
import { sound, STAGE_BGM } from './audio';
import { SpaceTacticsRenderer, type UnitAnimTimer } from './pixiRenderer';
import { toTokenElement } from './themeTokens';
import { UNIT_ASSET_MANIFEST } from './unitAssetManifest';

interface UndoSnapshot {
  units: Unit[];
  nodeOwners: Array<[string, 'player' | 'enemy' | null]>;
  mp: number;
  enemyMp: number;
  playerSummonedThisTurn: boolean;
  activeUnitId: string | null;
  worldTime: number;
  turn: number;
  timeIndex: number;
  kills: number;
  logMessage: string;
}

export class TacticsEngine {
  private canvas: HTMLCanvasElement;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private renderer: SpaceTacticsRenderer;
  private rendererReady = false;
  private spineViews = new Map<string, Container>();

  private tiles = new Map<string, Tile>();
  private sortedTiles: Tile[] = [];
  private units: Unit[] = [];
  private undoStack: UndoSnapshot[] = [];

  private currentStage = 1;
  private stageName = '星嵐浮嶼';
  private phase: GamePhase = 'title';
  private turn = 1; // World cycle counter (advances every 100 WT)
  private worldTime = 0;
  private nextCycleTime = 100;
  private timeIndex = 0;
  private mp = 60;
  private enemyMp = 60;
  private activeUnitId: string | null = null;
  private playerSummonedThisTurn = false;
  private kills = 0;
  private logMessage = '開拓目標：淨化「骸曜」· 依 WT 行動軸輪流出手！';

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
  private zoom = 1.05;
  private viewW = 1280;
  private viewH = 720;
  private lastPortrait = false;

  // Pointer drag & multi-touch pinch-to-zoom state
  private activePointers = new Map<number, { x: number; y: number }>();
  private dragging = false;
  private dragMoved = false;
  private gestureWasPinch = false;
  private lastPtrX = 0;
  private lastPtrY = 0;
  private lastPinchDist = 0;
  private lastPinchMidX = 0;
  private lastPinchMidY = 0;

  // Effects
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private projectiles: Projectile[] = [];
  private summonBeams: SummonBeam[] = [];
  private shakeTimer = 0;
  private shakeStrength = 0;
  private commanderCastTimer = -1;
  private commanderCastDuration = 0.62;
  private commanderSummonTimer = -1;
  private commanderSummonDuration = 0.78;
  private commanderHitTimer = -1;
  private commanderHitDuration = 0.55;
  private unitAnimTimers = new Map<string, UnitAnimTimer>();
  private clock = 0;
  private rafId = 0;
  private lastFrameTime = 0;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.canvas = canvas;
    this.onHudUpdate = onHudUpdate;
    this.renderer = new SpaceTacticsRenderer();

    this.measureView();
    this.loadStage();
    this.bindEvents();
    void this.initPixi();
    this.emitHud();
  }

  private async initPixi(): Promise<void> {
    await this.renderer.init(this.canvas, this.viewW, this.viewH);
    this.rendererReady = true;
    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
  }

  private measureView(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.viewW = Math.max(320, rect.width || window.innerWidth);
    this.viewH = Math.max(240, rect.height || window.innerHeight);
  }

  public loadStage(stageId: number = this.currentStage): void {
    this.currentStage = stageId === 2 ? 2 : 1;
    let tiles: Map<string, Tile>;
    let units: Unit[];
    if (this.currentStage === 2) {
      const cfg = buildStage2();
      this.stageName = cfg.name;
      this.mp = cfg.playerStartEn;
      this.enemyMp = cfg.enemyStartEn;
      tiles = cfg.tiles;
      units = cfg.units;
    } else {
      const stage = buildStage1();
      this.stageName = '星嵐浮嶼';
      this.mp = 60;
      this.enemyMp = 60;
      tiles = stage.tiles;
      units = stage.units;
    }

    this.tiles = tiles;
    this.units = units;
    this.sortedTiles = Array.from(this.tiles.values()).sort((a, b) => {
      if (a.r !== b.r) return a.r - b.r;
      if (a.q !== b.q) return a.q - b.q;
      return a.height - b.height;
    });

    if (this.rendererReady) {
      const overrides = this.sortedTiles
        .map((t) => t.spriteOverride)
        .filter((k): k is string => Boolean(k));
      this.renderer.resetIsland();
      if (overrides.length > 0) {
        void this.renderer.ensureExtraTilesLoaded(overrides);
      }
    }

    this.turn = 1;
    this.worldTime = 0;
    this.nextCycleTime = 100;
    this.timeIndex = 0;
    this.activeUnitId = null;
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
    for (const u of this.units) this.faceNearestEnemy(u);
    this.logMessage =
      this.currentStage === 2
        ? '第 2 關【星泉高地】：佔據高地與 2 座星能節點，先攻優勢！'
        : '開拓目標：淨化「骸曜」· 依 WT 行動軸輪流出手！';
    this.resetCamera();
    this.emitHud();
  }

  public selectStage(stageId: number): void {
    this.loadStage(stageId);
  }

  public startGame(stageId?: number): void {
    if (stageId !== undefined && stageId !== this.currentStage) {
      this.loadStage(stageId);
    }
    const overrides = this.sortedTiles
      .map((t) => t.spriteOverride)
      .filter((k): k is string => Boolean(k));
    if (this.rendererReady && overrides.length > 0) {
      void this.renderer.ensureExtraTilesLoaded(overrides);
    }
    sound.playBgm(STAGE_BGM[this.currentStage] ?? null);
    sound.preloadSfx('./assets/audio/sfx/main_smash.mp3');
    sound.turnPlayer();
    this.phase = 'player';
    this.advanceToNextActor();
  }

  public restartGame(stageId?: number): void {
    this.loadStage(stageId ?? this.currentStage);
    this.startGame();
  }

  public resetCamera(): void {
    const isPortrait = this.viewH > this.viewW;
    let minX = -320, maxX = 320, minY = -220, maxY = 220;
    if (this.sortedTiles.length > 0) {
      minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity;
      for (const t of this.sortedTiles) {
        const p = axialToWorld(t.q, t.r, t.height);
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      minX -= 70; maxX += 70; minY -= 85; maxY += 70;
    }
    const worldW = Math.max(260, maxX - minX);
    const worldH = Math.max(220, maxY - minY);
    const centerX = (minX + maxX) * 0.5;
    const centerY = (minY + maxY) * 0.5;

    if (isPortrait) {
      const usableH = Math.max(220, this.viewH - 270);
      const fitW = (this.viewW - 20) / worldW;
      const fitH = usableH / worldH;
      this.zoom = Math.max(0.32, Math.min(1.25, Math.min(fitW, fitH)));
      this.camX = -centerX;
      this.camY = -centerY - 14;
    } else {
      const isCompact = this.viewW <= 1024;
      const usableW = Math.max(320, this.viewW - (isCompact ? 132 : 150));
      const usableH = Math.max(200, this.viewH - (isCompact ? 120 : 165));
      const fitW = usableW / worldW;
      const fitH = usableH / worldH;
      this.zoom = Math.max(0.32, Math.min(1.28, Math.min(fitW, fitH)));
      this.camX = -centerX + (isCompact ? 34 : 26);
      this.camY = -centerY - 4;
    }
    this.lastPortrait = isPortrait;
  }

  public adjustZoom(delta: number): void {
    this.zoom = Math.max(0.42, Math.min(2.2, this.zoom + delta));
  }

  public toggleMute(): boolean {
    sound.setMuted(!sound.muted);
    this.emitHud();
    return sound.muted;
  }

  public attachSpineView(unitId: string, spineView: Container): void {
    this.spineViews.set(unitId, spineView);
  }

  public triggerCommandBeam(fromUnitId: string, toUnitId?: string): void {
    if (!this.rendererReady) return;
    const from = this.units.find((u) => u.uid === fromUnitId);
    if (!from) return;
    const to = toUnitId ? this.units.find((u) => u.uid === toUnitId) : this.getEnemyCommander();
    if (!to) return;
    const fElev = this.tiles.get(coordKey(from.q, from.r))?.height ?? 1;
    const tElev = this.tiles.get(coordKey(to.q, to.r))?.height ?? 1;
    this.renderer.playCommandBeam(from.q, from.r, fElev, to.q, to.r, tElev, toTokenElement(from.element));
  }

  private getTimeOfDay(): TimeOfDay {
    return TIME_ORDER[this.timeIndex % TIME_ORDER.length];
  }

  private getActiveUnit(): Unit | null {
    if (!this.activeUnitId) return null;
    return this.units.find((u) => u.uid === this.activeUnitId && u.hp > 0) ?? null;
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
      if (!t || !TERRAIN_META[t.terrain].passable || t.decor) continue;
      if (this.getUnitAt(nq, nr)) continue;
      res.push(coordKey(nq, nr));
    }
    return res;
  }

  private canPlayerSummon(): boolean {
    const active = this.getActiveUnit();
    const cmd = this.getPlayerCommander();
    if (!cmd || !active || active.uid !== cmd.uid) return false;
    if (this.phase !== 'player' || this.playerSummonedThisTurn) return false;
    if (this.countUnits('player') >= MAX_UNITS_PER_SIDE) return false;
    if (this.getOpenSummonTiles(cmd).length === 0) return false;
    return this.mp >= 22;
  }

  // ===== WT TIMELINE CORE (VANTAGE MASTER STYLE) =====

  /** Computes the next `count` turns along the WT timeline without mutating state */
  private computeTimelineForecast(count = 8): TimelineEntry[] {
    const alive = this.units.filter((u) => u.hp > 0);
    if (alive.length === 0) return [];

    const sim = alive.map((u) => ({
      uid: u.uid,
      name: u.name,
      faction: u.faction,
      element: u.element,
      spriteKey: u.spriteKey,
      wt: u.uid === this.activeUnitId ? 0 : u.wt,
      baseWt: u.baseWt,
      isCommander: u.isCommander,
    }));

    const out: TimelineEntry[] = [];
    for (let step = 0; step < count; step++) {
      sim.sort((a, b) => {
        if (a.wt !== b.wt) return a.wt - b.wt;
        if (a.faction !== b.faction) return a.faction === 'player' ? -1 : 1;
        return a.baseWt - b.baseWt;
      });
      const next = sim[0];
      const delta = next.wt;
      for (const s of sim) s.wt -= delta;

      out.push({
        uid: next.uid,
        name: next.name,
        faction: next.faction,
        element: next.element,
        spriteKey: next.spriteKey,
        wt: delta,
        isActive: step === 0 && next.uid === this.activeUnitId,
        isCommander: next.isCommander,
      });

      // After acting, simulate standard baseWt recovery
      next.wt = next.baseWt;
    }
    return out;
  }

  private calculateRecoveryWt(unit: Unit, didMove: boolean, didAct: boolean, didSummon: boolean): number {
    let mult = 0.6; // quick wait/pass
    if (didMove && didAct) mult = 1.0;
    else if (didMove || didAct) mult = 0.85;
    if (didSummon) mult += 0.35; // orbital warp casting recovery
    return Math.round(unit.baseWt * mult);
  }

  private applyWorldCycleTick(): void {
    this.turn++;
    this.timeIndex = (this.timeIndex + 1) % TIME_ORDER.length;

    let playerNodes = 0;
    let enemyNodes = 0;
    for (const t of this.tiles.values()) {
      if (t.terrain === 'shrine') {
        if (t.nodeOwner === 'player') playerNodes++;
        else if (t.nodeOwner === 'enemy') enemyNodes++;
      }
    }
    const pGain = 10 + playerNodes * 8;
    const eGain = 10 + enemyNodes * 8;
    this.mp += pGain;
    this.enemyMp += eGain;

    for (const u of this.units) {
      if (u.hp <= 0) continue;
      const t = this.tiles.get(coordKey(u.q, u.r));
      if (t?.terrain === 'shrine' && t.nodeOwner === u.faction && u.hp < u.maxHp) {
        const heal = 8;
        u.hp = Math.min(u.maxHp, u.hp + heal);
        const pos = axialToWorld(u.q, u.r, t.height);
        this.spawnFloatingText(pos.x, pos.y - 48, `+${heal}`, '#66e6a1', 0.85);
      }
    }
  }

  private advanceToNextActor(): void {
    this.checkVictoryOrDefeat();
    if (this.phase === 'victory' || this.phase === 'defeat') {
      this.emitHud();
      return;
    }

    const alive = this.units.filter((u) => u.hp > 0);
    if (alive.length === 0) return;

    alive.sort((a, b) => {
      if (a.wt !== b.wt) return a.wt - b.wt;
      if (a.faction !== b.faction) return a.faction === 'player' ? -1 : 1;
      return a.baseWt - b.baseWt;
    });

    const next = alive[0];
    const minWt = next.wt;
    if (minWt > 0) {
      for (const u of alive) u.wt = Math.max(0, u.wt - minWt);
      this.worldTime += minWt;
      while (this.worldTime >= this.nextCycleTime) {
        this.nextCycleTime += 100;
        this.applyWorldCycleTick();
      }
    }

    next.acted = false;
    next.moved = false;
    this.activeUnitId = next.uid;
    this.undoStack = [];
    this.playerSummonedThisTurn = false;

    if (next.faction === 'player') {
      this.phase = 'player';
      this.selectedUnitId = next.uid;
      this.actionMode = 'move';
      this.reachable = computeReachableTiles(next, this.tiles, this.units);
      this.computeTargets(next);
      this.logMessage = `輪到【${next.name}】(WT 0)${next.isCommander ? ' · 可「躍遷部署」' : ''}`;
      sound.select();
      this.emitHud();
    } else {
      this.phase = 'enemy';
      this.clearSelection();
      this.logMessage = `異變單位【${next.name}】行動中…`;
      this.emitHud();
      void this.runSingleEnemyTurn(next);
    }
  }

  private finishActivePlayerUnit(): void {
    const active = this.getActiveUnit();
    if (!active || active.faction !== 'player') return;
    const recovery = this.calculateRecoveryWt(
      active,
      active.moved,
      active.acted,
      this.playerSummonedThisTurn && Boolean(active.isCommander),
    );
    active.wt = recovery;
    active.acted = true;
    active.moved = true;
    const tile = this.tiles.get(coordKey(active.q, active.r));
    const pos = axialToWorld(active.q, active.r, tile?.height ?? 1);
    this.spawnFloatingText(pos.x, pos.y - 68, `WT +${recovery}`, '#7dd3fc', 0.85);
    this.clearSelection();
    this.advanceToNextActor();
  }

  // ===== PUBLIC UI ACTIONS =====

  public triggerAttackMode(): void {
    const u = this.getActiveUnit();
    if (!u || u.faction !== 'player' || u.acted || this.isAnimating) return;
    this.selectedUnitId = u.uid;
    this.actionMode = 'attack';
    this.computeTargets(u);
    sound.select();
    this.logMessage = '選擇紅色目標進行攻擊';
    this.emitHud();
  }

  /** Computes and sets a unit's facing (right +1 / left -1) toward the nearest enemy unit */
  private faceNearestEnemy(unit: Unit): void {
    const opponents = this.units.filter((u) => u.hp > 0 && u.faction !== unit.faction);
    if (opponents.length === 0) return;
    let nearest = opponents[0];
    let bestDist = hexDistance(unit, nearest);
    for (let i = 1; i < opponents.length; i++) {
      const d = hexDistance(unit, opponents[i]);
      if (d < bestDist) {
        bestDist = d;
        nearest = opponents[i];
      }
    }
    const uTile = this.tiles.get(coordKey(unit.q, unit.r));
    const nTile = this.tiles.get(coordKey(nearest.q, nearest.r));
    const uPos = axialToWorld(unit.q, unit.r, uTile?.height ?? 1);
    const nPos = axialToWorld(nearest.q, nearest.r, nTile?.height ?? 1);
    if (Math.abs(nPos.x - uPos.x) > 1) {
      unit.facing = nPos.x >= uPos.x ? 1 : -1;
    }
  }

  /** Freely flips the active player unit's facing direction (zero WT cost) */
  public toggleFacing(): void {
    const active = this.getActiveUnit();
    if (!active || active.faction !== 'player' || this.phase !== 'player' || this.isAnimating) return;
    active.facing = active.facing === 1 ? -1 : 1;
    sound.select();
    this.logMessage = `${active.name} 轉向：${active.facing === 1 ? '面向右方 →' : '← 面向左方'}`;
    this.emitHud();
  }

  public triggerHealMode(): void {
    const u = this.getActiveUnit();
    if (!u || !u.canHeal || u.acted || this.isAnimating) return;
    this.selectedUnitId = u.uid;
    this.actionMode = 'heal';
    this.computeTargets(u);
    sound.select();
    this.logMessage = '選擇綠色我方單位進行治療';
    this.emitHud();
  }

  public selectSummonTemplate(tpl: UnitTemplate): void {
    const active = this.getActiveUnit();
    const cmd = this.getPlayerCommander();
    if (!cmd || !active || active.uid !== cmd.uid || this.phase !== 'player' || this.playerSummonedThisTurn) return;
    if (this.countUnits('player') >= MAX_UNITS_PER_SIDE) {
      this.logMessage = `我方場上單位已達上限 (${MAX_UNITS_PER_SIDE})`;
      this.emitHud();
      return;
    }
    if ((tpl.summonCost ?? 99) > this.mp) return;
    const open = this.getOpenSummonTiles(cmd);
    if (open.length === 0) {
      this.logMessage = '指揮官周圍沒有空地可以部署';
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
    this.logMessage = `點擊指揮官周圍發光格部署【${tpl.name}】(起始 WT ${Math.round(tpl.baseWt * 0.78)})`;
    this.emitHud();
  }

  private pushUndoSnapshot(): void {
    const nodeOwners: Array<[string, 'player' | 'enemy' | null]> = [];
    for (const [k, t] of this.tiles.entries()) {
      if (t.terrain === 'shrine') nodeOwners.push([k, t.nodeOwner ?? null]);
    }
    this.undoStack.push({
      units: this.units.map((u) => ({
        ...u,
        visX: undefined,
        visY: undefined,
        animOffsetX: 0,
        animOffsetY: 0,
        hitFlash: 0,
        spawnScale: 1,
      })),
      nodeOwners,
      mp: this.mp,
      enemyMp: this.enemyMp,
      playerSummonedThisTurn: this.playerSummonedThisTurn,
      activeUnitId: this.activeUnitId,
      worldTime: this.worldTime,
      turn: this.turn,
      timeIndex: this.timeIndex,
      kills: this.kills,
      logMessage: this.logMessage,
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
    this.activeUnitId = snap.activeUnitId;
    this.worldTime = snap.worldTime;
    this.turn = snap.turn;
    this.timeIndex = snap.timeIndex;
    this.kills = snap.kills;

    const active = this.getActiveUnit();
    if (active) {
      this.selectedUnitId = active.uid;
      this.actionMode = active.moved ? 'attack' : 'move';
      this.reachable = active.moved ? new Map() : computeReachableTiles(active, this.tiles, this.units);
      this.computeTargets(active);
      this.summonTiles.clear();
      this.pendingSummonTemplate = null;
    } else {
      this.clearSelection();
    }
    sound.cancel();
    this.logMessage = `已還原上一步指令（可再還原 ${this.undoStack.length} 次）`;
    this.emitHud();
  }

  public waitSelectedUnit(): void {
    if (this.phase !== 'player' || this.isAnimating) return;
    const active = this.getActiveUnit();
    if (!active || active.faction !== 'player') return;
    this.checkNodeCapture(active);
    sound.select();
    this.finishActivePlayerUnit();
  }

  public cancelSelection(): void {
    if (this.isAnimating) return;
    const active = this.getActiveUnit();
    if (active && active.faction === 'player') {
      this.selectedUnitId = active.uid;
      this.actionMode = active.moved ? 'attack' : 'move';
      this.reachable = active.moved ? new Map() : computeReachableTiles(active, this.tiles, this.units);
      this.computeTargets(active);
      this.summonTiles.clear();
      this.pendingSummonTemplate = null;
      sound.cancel();
      this.emitHud();
      return;
    }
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
    this.waitSelectedUnit();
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
      remainingHp: Math.max(0, target.hp - dmg),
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
      remainingHp: Math.min(target.maxHp, target.hp + amount),
    };
  }

  private getActiveForecast(): CombatForecast | null {
    if (this.phase !== 'player' || !this.hoveredKey) return null;
    const active = this.getActiveUnit();
    if (!active || active.faction !== 'player' || active.acted) return null;
    const [q, r] = this.hoveredKey.split(',').map(Number);
    const target = this.getUnitAt(q, r);
    if (!target) return null;

    if (this.actionMode === 'heal' && this.healTargets.has(this.hoveredKey)) {
      return this.calculateHeal(active, target);
    }
    if (
      (this.actionMode === 'attack' || this.actionMode === 'move') &&
      target.faction === 'enemy' &&
      this.attackTargets.has(this.hoveredKey)
    ) {
      return this.calculateCombat(active, target);
    }
    return null;
  }

  // ===== INTERACTION =====

  private selectHex(key: string): void {
    if (this.phase !== 'player' || this.isAnimating) return;
    const [q, r] = key.split(',').map(Number);
    const clickedUnit = this.getUnitAt(q, r);
    const active = this.getActiveUnit();

    if (active && this.actionMode === 'summon' && this.pendingSummonTemplate) {
      if (this.summonTiles.has(key)) {
        void this.executeSummon(active, this.pendingSummonTemplate, q, r);
      } else {
        this.logMessage = `請點擊金黃色範圍部署【${this.pendingSummonTemplate.name}】（按「取消」可退出部署）`;
        sound.select();
        this.emitHud();
      }
      return;
    }
    if (active && this.actionMode === 'heal' && clickedUnit && this.healTargets.has(key)) {
      void this.executeHeal(active, clickedUnit);
      return;
    }
    if (
      active &&
      active.faction === 'player' &&
      !active.acted &&
      clickedUnit &&
      clickedUnit.faction === 'enemy' &&
      this.attackTargets.has(key)
    ) {
      void this.executeAttack(active, clickedUnit);
      return;
    }
    if (
      active &&
      active.faction === 'player' &&
      !active.moved &&
      this.actionMode === 'move' &&
      this.reachable.has(key) &&
      key !== coordKey(active.q, active.r)
    ) {
      void this.executeMove(active, key);
      return;
    }

    if (clickedUnit) {
      this.selectedUnitId = clickedUnit.uid;
      this.summonTiles.clear();
      this.pendingSummonTemplate = null;
      if (active && clickedUnit.uid === active.uid) {
        this.actionMode = active.moved ? 'attack' : 'move';
        this.reachable = active.moved ? new Map() : computeReachableTiles(active, this.tiles, this.units);
        this.computeTargets(active);
        this.logMessage = `目前行動：【${active.name}】(${ELEMENTS[active.element].label}) · WT 0`;
      } else {
        this.actionMode = 'idle';
        this.reachable.clear();
        this.attackTargets.clear();
        this.healTargets.clear();
        this.logMessage = `檢視【${clickedUnit.name}】· 剩餘 WT ${clickedUnit.wt}`;
      }
      sound.select();
      this.emitHud();
      return;
    }

    // Clicking empty tile returns focus to active unit
    if (active) {
      this.selectedUnitId = active.uid;
      this.actionMode = active.moved ? 'attack' : 'move';
      this.reachable = active.moved ? new Map() : computeReachableTiles(active, this.tiles, this.units);
      this.computeTargets(active);
      this.summonTiles.clear();
      this.pendingSummonTemplate = null;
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
      const steps = 11;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        unit.visX = p0.x + (p1.x - p0.x) * t;
        unit.visY =
          p0.y +
          (p1.y - p0.y) * t -
          (UNIT_ASSET_MANIFEST[unit.spriteKey]
            ? Math.abs(Math.sin(t * Math.PI * 2)) * 2.5
            : Math.sin(t * Math.PI) * 14);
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
      this.logMessage = `${unit.name} 移動完畢，可攻擊或「結束行動」`;
      this.emitHud();
    }
  }

  private async executeAttack(attacker: Unit, target: Unit): Promise<void> {
    if (attacker.faction === 'player') this.pushUndoSnapshot();
    this.isAnimating = true;
    const aTile = this.tiles.get(coordKey(attacker.q, attacker.r));
    const tTile = this.tiles.get(coordKey(target.q, target.r));
    const aPos = axialToWorld(attacker.q, attacker.r, aTile?.height ?? 1);
    const tPos = axialToWorld(target.q, target.r, tTile?.height ?? 1);
    attacker.facing = tPos.x >= aPos.x ? 1 : -1;

    const forecast = this.calculateCombat(attacker, target);
    const dist = hexDistance(attacker, target);
    const elColor = ELEMENTS[attacker.element].particle;

    if (attacker.spriteKey === 'player_commander') {
      if (dist <= 1) {
        this.unitAnimTimers.set(attacker.uid, { type: 'attack', timer: 0, duration: 0.62 });
      } else {
        this.commanderCastDuration = 0.66;
        this.commanderCastTimer = 0;
      }
    } else if (UNIT_ASSET_MANIFEST[attacker.spriteKey]?.skins.default?.sheets.attack) {
      this.unitAnimTimers.set(attacker.uid, { type: 'attack', timer: 0, duration: 0.54 });
    }

    if (dist > 1) {
      if (this.rendererReady && attacker.isCommander) {
        this.renderer.playCommandBeam(
          attacker.q, attacker.r, aTile?.height ?? 1,
          target.q, target.r, tTile?.height ?? 1,
          toTokenElement(attacker.element),
        );
      }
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
        element: attacker.element,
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
    if (target.spriteKey === 'player_commander') {
      this.commanderHitDuration = 0.55;
      this.commanderHitTimer = 0;
    }
    this.shakeTimer = forecast.relation === 'counter' ? 0.24 : 0.14;
    this.shakeStrength = forecast.relation === 'counter' ? 7 : 4;
    sound.attackForUnit(attacker.spriteKey, forecast.relation === 'counter');

    this.spawnBurst(tPos.x, tPos.y - 24, elColor, forecast.relation === 'counter' ? 20 : 12);
    const tag = forecast.relation === 'counter' ? ' 克制!' : forecast.relation === 'weak' ? ' 抵抗' : '';
    this.spawnFloatingText(
      tPos.x,
      tPos.y - 54,
      `-${forecast.amount}${tag}`,
      forecast.relation === 'counter' ? '#ffd166' : '#ff8a73',
      forecast.relation === 'counter' ? 1.25 : 1.0,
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

    if (target.hp <= 0) {
      this.spawnBurst(tPos.x, tPos.y - 18, '#fff2c2', 24);
      if (target.faction === 'enemy') {
        this.kills++;
        this.mp += 10;
        this.spawnFloatingText(tPos.x, tPos.y - 76, '+10 EN', '#7cc4fa', 0.92);
      }
      this.logMessage = `${attacker.name} 淨化了 ${target.name}！`;
    } else {
      this.logMessage = `${attacker.name} 對 ${target.name} 造成 ${forecast.amount} 傷害${tag}`;
    }

    await this.sleep(220);
    this.isAnimating = false;
    this.checkVictoryOrDefeat();
    if (this.phase === 'victory' || this.phase === 'defeat') {
      this.emitHud();
      return;
    }

    // In WT mode, attacking ends the unit's turn after a brief beat (player can still Undo before pressing End? Wait — to keep undo super friendly, let player press 結束行動 OR keep undo stack active!)
    if (attacker.faction === 'player') {
      this.reachable.clear();
      this.attackTargets.clear();
      this.healTargets.clear();
      this.actionMode = 'idle';
      this.logMessage += ' · 可按「還原」或「結束行動」';
      this.emitHud();
    }
  }

  private async executeHeal(healer: Unit, target: Unit): Promise<void> {
    if (healer.faction === 'player') this.pushUndoSnapshot();
    this.isAnimating = true;
    const tTile = this.tiles.get(coordKey(target.q, target.r));
    const hTile = this.tiles.get(coordKey(healer.q, healer.r));
    const hPos = axialToWorld(healer.q, healer.r, hTile?.height ?? 1);
    const tPos = axialToWorld(target.q, target.r, tTile?.height ?? 1);
    healer.facing = tPos.x >= hPos.x ? 1 : -1;
    if (UNIT_ASSET_MANIFEST[healer.spriteKey]?.skins.default?.sheets.attack) {
      this.unitAnimTimers.set(healer.uid, { type: 'attack', timer: 0, duration: 0.56 });
    }
    const amount = healer.healPower ?? 26;
    target.hp = Math.min(target.maxHp, target.hp + amount);
    sound.heal();
    this.spawnBurst(tPos.x, tPos.y - 18, '#66e6a1', 16);
    this.spawnFloatingText(tPos.x, tPos.y - 52, `+${amount} HP`, '#7cf5b5', 1.1);
    healer.acted = true;
    this.logMessage = `${healer.name} 修復了 ${target.name} (+${amount} HP) · 可按「結束行動」`;
    await this.sleep(260);
    this.isAnimating = false;
    this.reachable.clear();
    this.attackTargets.clear();
    this.healTargets.clear();
    this.actionMode = 'idle';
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
      this.commanderSummonDuration = 0.78;
      this.commanderSummonTimer = 0;
    }
    const beamColor = ELEMENTS[tpl.element].border;

    if (this.rendererReady) {
      const cElev = this.tiles.get(coordKey(commander.q, commander.r))?.height ?? 1;
      this.renderer.playCommandBeam(commander.q, commander.r, cElev, q, r, tTile?.height ?? 1, toTokenElement(tpl.element));
    }

    this.summonBeams.push({
      x: pos.x,
      y: pos.y,
      color: commander.faction === 'player' ? beamColor : '#ff5e57',
      life: 0.55,
      maxLife: 0.55,
    });
    sound.summon();
    this.spawnBurst(pos.x, pos.y - 22, beamColor, 26);

    const initWt = Math.round(tpl.baseWt * 0.78);
    const newUnit = createUnit(tpl, q, r, commander.faction === 'player' ? 1 : -1, initWt);
    newUnit.spawnScale = 0.05;
    this.units.push(newUnit);
    this.faceNearestEnemy(newUnit);

    this.spawnFloatingText(
      pos.x,
      pos.y - 60,
      commander.faction === 'player' ? `躍遷 WT ${initWt}` : `增援 WT ${initWt}`,
      commander.faction === 'player' ? '#9be7ff' : '#ff9f96',
      1.05,
    );

    this.checkNodeCapture(newUnit);
    this.logMessage = `${commander.name} 部署了【${tpl.name}】(起始 WT ${initWt})！`;
    await this.sleep(360);
    this.isAnimating = false;

    if (commander.faction === 'player') {
      this.summonTiles.clear();
      this.pendingSummonTemplate = null;
      if (!commander.moved) {
        this.selectedUnitId = commander.uid;
        this.actionMode = 'move';
        this.reachable = computeReachableTiles(commander, this.tiles, this.units);
        this.computeTargets(commander);
      } else {
        this.actionMode = 'idle';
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
      unit.faction === 'player' ? '喚醒節點！' : '節點受蝕',
      unit.faction === 'player' ? '#82f5e7' : '#ff9482',
      1.08,
    );
  }

  private checkVictoryOrDefeat(): void {
    const bossAlive = Boolean(this.getEnemyCommander());
    const commanderAlive = Boolean(this.getPlayerCommander());
    if (!bossAlive) {
      this.phase = 'victory';
      sound.pauseBgm();
      sound.victory();
      this.logMessage = '開拓成功！失控核心「骸曜」已被淨化！';
    } else if (!commanderAlive) {
      this.phase = 'defeat';
      sound.pauseBgm();
      sound.defeat();
      this.logMessage = '任務中斷：星拓指揮官「陸離」撤離。';
    }
  }

  // ===== SINGLE-UNIT ENEMY AI (WT TIMELINE) =====

  private pickEnemySummon(): UnitTemplate | null {
    const affordable = ENEMY_SUMMON_POOL.filter((t) => (t.summonCost ?? 99) <= this.enemyMp);
    if (affordable.length === 0) return null;

    const playerUnits = this.units.filter((u) => u.faction === 'player' && u.hp > 0);
    let best: UnitTemplate[] = [];
    let bestScore = -999;

    for (const cand of affordable) {
      let score = 0;
      for (const p of playerUnits) {
        const rel = getElementRelation(cand.element, p.element);
        if (rel.relation === 'counter') score += 28;
        else if (rel.relation === 'weak') score -= 12;
      }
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

  private async runSingleEnemyTurn(enemy: Unit): Promise<void> {
    await this.sleep(420);
    let didSummon = false;

    // Enemy Commander deploys a counter-element guardian on its turn when under cap & affordable
    if (enemy.isCommander && this.countUnits('enemy') < MAX_UNITS_PER_SIDE) {
      const openTiles = this.getOpenSummonTiles(enemy);
      const summonTpl = this.pickEnemySummon();
      if (openTiles.length > 0 && summonTpl) {
        openTiles.sort((a, b) => {
          const [aq, ar] = a.split(',').map(Number);
          const [bq, br] = b.split(',').map(Number);
          return hexDistance({ q: aq, r: ar }, { q: 0, r: 0 }) - hexDistance({ q: bq, r: br }, { q: 0, r: 0 });
        });
        const [sq, sr] = openTiles[0].split(',').map(Number);
        await this.executeSummon(enemy, summonTpl, sq, sr);
        didSummon = true;
        await this.sleep(220);
      }
    }

    const players = this.units.filter((u) => u.faction === 'player' && u.hp > 0);
    let didMove = false;
    let didAct = false;

    if (players.length > 0 && this.phase === 'enemy') {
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
          if (enemy.isCommander && this.turn <= 3) score -= Math.abs(mr - -3) * 18;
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
        didMove = true;
        await this.sleep(160);
      }
      if (bestTarget && bestTarget.hp > 0 && this.phase === 'enemy') {
        await this.executeAttack(enemy, bestTarget);
        didAct = true;
        await this.sleep(220);
      }
    }

    if (this.phase === 'enemy') {
      enemy.wt = this.calculateRecoveryWt(enemy, didMove, didAct, didSummon);
      this.advanceToNextActor();
    }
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
        gravity: 190,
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
      scale,
    });
  }

  // ===== INPUT & RESIZE =====

  private resize = (): void => {
    this.measureView();
    if (this.rendererReady) {
      this.renderer.resize(this.viewW, this.viewH);
    }
    const isPortrait = this.viewH > this.viewW;
    if (isPortrait !== this.lastPortrait) {
      this.resetCamera();
    }
  };

  private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.viewW / 2) / this.zoom - this.camX,
      y: (sy - this.viewH / 2) / this.zoom - this.camY,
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

  private getPinchMetrics(): { dist: number; midX: number; midY: number } | null {
    if (this.activePointers.size < 2) return null;
    const pts = Array.from(this.activePointers.values());
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    return {
      dist: Math.hypot(dx, dy),
      midX: (pts[0].x + pts[1].x) * 0.5,
      midY: (pts[0].y + pts[1].y) * 0.5,
    };
  }

  private clampCamera(): void {
    this.camX = Math.max(-360, Math.min(360, this.camX));
    this.camY = Math.max(-240, Math.min(240, this.camY));
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.canvas.setPointerCapture(e.pointerId);

    if (this.activePointers.size === 1) {
      this.dragging = true;
      this.dragMoved = false;
      this.gestureWasPinch = false;
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;
    } else if (this.activePointers.size === 2) {
      this.gestureWasPinch = true;
      this.dragMoved = true;
      const m = this.getPinchMetrics();
      if (m) {
        this.lastPinchDist = m.dist;
        this.lastPinchMidX = m.midX;
        this.lastPinchMidY = m.midY;
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger pinch-to-zoom + midpoint pan on mobile / trackpad
    if (this.activePointers.size >= 2) {
      const m = this.getPinchMetrics();
      if (m && this.lastPinchDist > 8) {
        const rect = this.canvas.getBoundingClientRect();
        const prevMidScreenX = this.lastPinchMidX - rect.left;
        const prevMidScreenY = this.lastPinchMidY - rect.top;
        const nextMidScreenX = m.midX - rect.left;
        const nextMidScreenY = m.midY - rect.top;

        // Keep the world point under the fingers anchored while zooming
        const worldAnchorX = (prevMidScreenX - this.viewW * 0.5) / this.zoom - this.camX;
        const worldAnchorY = (prevMidScreenY - this.viewH * 0.5) / this.zoom - this.camY;

        const scale = m.dist / this.lastPinchDist;
        this.zoom = Math.max(0.42, Math.min(2.2, this.zoom * scale));

        this.camX = (nextMidScreenX - this.viewW * 0.5) / this.zoom - worldAnchorX;
        this.camY = (nextMidScreenY - this.viewH * 0.5) / this.zoom - worldAnchorY;
        this.clampCamera();

        this.lastPinchDist = m.dist;
        this.lastPinchMidX = m.midX;
        this.lastPinchMidY = m.midY;
      }
      return;
    }

    if (this.dragging && !this.gestureWasPinch) {
      const dx = e.clientX - this.lastPtrX;
      const dy = e.clientY - this.lastPtrY;
      if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
      if (this.dragMoved) {
        this.camX += dx / this.zoom;
        this.camY += dy / this.zoom;
        this.clampCamera();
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
    const hadPointer = this.activePointers.has(e.pointerId);
    this.activePointers.delete(e.pointerId);
    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }

    if (this.activePointers.size === 1) {
      // Seamlessly continue panning with remaining finger after lifting one finger
      const remaining = Array.from(this.activePointers.values())[0];
      this.lastPtrX = remaining.x;
      this.lastPtrY = remaining.y;
      this.lastPinchDist = 0;
      return;
    }

    if (this.activePointers.size === 0) {
      const wasClick =
        hadPointer &&
        e.type === 'pointerup' &&
        !this.dragMoved &&
        !this.gestureWasPinch;
      this.dragging = false;
      this.gestureWasPinch = false;
      this.lastPinchDist = 0;
      if (wasClick && e.target === this.canvas) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        const tile = this.pickTileAtWorld(w.x, w.y);
        if (tile) this.selectHex(coordKey(tile.q, tile.r));
      }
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
    window.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.renderer.destroy();
  }

  // ===== MAIN LOOP =====

  private loop = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    this.clock += dt;

    this.update(dt);
    if (this.rendererReady) {
      const sx = this.shakeTimer > 0 ? (Math.random() - 0.5) * this.shakeStrength * 2 : 0;
      const sy = this.shakeTimer > 0 ? (Math.random() - 0.5) * this.shakeStrength * 2 : 0;
      this.renderer.render({
        sortedTiles: this.sortedTiles,
        units: this.units,
        selectedUnit: this.getSelectedUnit(),
        hoveredKey: this.hoveredKey,
        timeOfDay: this.getTimeOfDay(),
        phase: this.phase,
        clock: this.clock,
        camX: this.camX,
        camY: this.camY,
        zoom: this.zoom,
        shakeX: sx,
        shakeY: sy,
        actionMode: this.actionMode,
        reachable: new Set(this.reachable.keys()),
        attackTargets: this.attackTargets,
        healTargets: this.healTargets,
        summonTiles: this.summonTiles,
        particles: this.particles,
        floatingTexts: this.floatingTexts,
        projectiles: this.projectiles,
        summonBeams: this.summonBeams,
        commanderCastTimer: this.commanderCastTimer,
        commanderCastDuration: this.commanderCastDuration,
        commanderSummonTimer: this.commanderSummonTimer,
        commanderSummonDuration: this.commanderSummonDuration,
        commanderHitTimer: this.commanderHitTimer,
        commanderHitDuration: this.commanderHitDuration,
        unitAnimTimers: this.unitAnimTimers,
        activeUnitId: this.activeUnitId,
        spineViews: this.spineViews,
        showPlayerOverlays: this.phase === 'player',
      });
    }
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
    if (this.commanderSummonTimer >= 0) {
      this.commanderSummonTimer += dt;
      if (this.commanderSummonTimer >= this.commanderSummonDuration) {
        this.commanderSummonTimer = -1;
      }
    }
    if (this.commanderHitTimer >= 0) {
      this.commanderHitTimer += dt;
      if (this.commanderHitTimer >= this.commanderHitDuration) {
        this.commanderHitTimer = -1;
      }
    }
    for (const [uid, anim] of this.unitAnimTimers) {
      anim.timer += dt;
      if (anim.timer >= anim.duration) {
        this.unitAnimTimers.delete(uid);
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
          gravity: 0,
        });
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
    const active = this.getActiveUnit();
    const cmd = this.getPlayerCommander();

    return {
      stageId: this.currentStage,
      stageName: this.stageName,
      phase: this.phase,
      turn: this.turn,
      worldTime: this.worldTime,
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
      activeUnitId: active?.uid ?? null,
      activeUnitName: active?.name ?? null,
      timeline: this.computeTimelineForecast(8),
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
      muted: sound.muted,
    };
  }

  private emitHud(): void {
    this.onHudUpdate(this.getHudSnapshot());
  }
}
