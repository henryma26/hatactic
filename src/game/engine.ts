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
import { sound } from './audio';
import { SpaceTacticsRenderer } from './pixiRenderer';
import { toTokenElement } from './themeTokens';

interface UndoSnapshot {
  units: Unit[];
  nodeOwners: Array<[string, 'player' | 'enemy' | null]>;
  mp: number;
  enemyMp: number;
  playerSummonedThisTurn: boolean;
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

  private phase: GamePhase = 'title';
  private turn = 1;
  private timeIndex = 0;
  private mp = 60;
  private enemyMp = 60;
  private playerSummonedThisTurn = false;
  private kills = 0;
  private logMessage = '開拓目標：淨化「骸曜」· 點擊「躍遷部署」召喚先遣英雄！';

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
  private shakeTimer = 0;
  private shakeStrength = 0;
  private commanderCastTimer = -1;
  private commanderCastDuration = 0.62;
  private commanderSummonTimer = -1;
  private commanderSummonDuration = 0.78;
  private commanderHitTimer = -1;
  private commanderHitDuration = 0.55;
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
    this.zoom = Math.max(0.46, Math.min(2.0, this.zoom + delta));
  }

  public toggleMute(): boolean {
    sound.muted = !sound.muted;
    this.emitHud();
    return sound.muted;
  }

  /** External hook to attach a loaded Spine 4.2 Container to a unit */
  public attachSpineView(unitId: string, spineView: Container): void {
    this.spineViews.set(unitId, spineView);
  }

  /** External hook for Spine event_vfx_spawn to trigger glowing PixiJS beam */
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
    this.logMessage = `點擊指揮官周圍發光格部署【${tpl.name}】`;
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

    if (sel && this.actionMode === 'summon' && this.pendingSummonTemplate && this.summonTiles.has(key)) {
      void this.executeSummon(sel, this.pendingSummonTemplate, q, r);
      return;
    }
    if (sel && this.actionMode === 'heal' && clickedUnit && this.healTargets.has(key)) {
      void this.executeHeal(sel, clickedUnit);
      return;
    }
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

    if (clickedUnit) {
      this.selectedUnitId = clickedUnit.uid;
      this.summonTiles.clear();
      this.pendingSummonTemplate = null;
      if (clickedUnit.faction === 'player' && !clickedUnit.acted) {
        this.actionMode = clickedUnit.moved ? 'attack' : 'move';
        this.reachable = clickedUnit.moved ? new Map() : computeReachableTiles(clickedUnit, this.tiles, this.units);
        this.computeTargets(clickedUnit);
        this.logMessage = `已選取【${clickedUnit.name}】(${ELEMENTS[clickedUnit.element].label})${clickedUnit.isCommander && !this.playerSummonedThisTurn ? ' · 可躍遷部署 1 名英雄' : ''}`;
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
      const steps = 11;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        unit.visX = p0.x + (p1.x - p0.x) * t;
        unit.visY =
          p0.y +
          (p1.y - p0.y) * t -
          (unit.spriteKey === 'player_commander' ? Math.abs(Math.sin(t * Math.PI * 2)) * 2.5 : Math.sin(t * Math.PI) * 14);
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
      this.logMessage = `${unit.name} 移動完畢${unit.isCommander && !this.playerSummonedThisTurn ? '，可躍遷部署或待機' : ''}`;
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

    if (attacker.spriteKey === 'player_commander') {
      this.commanderCastDuration = 0.56;
      this.commanderCastTimer = 0;
    }

    const forecast = this.calculateCombat(attacker, target);
    const dist = hexDistance(attacker, target);
    const elColor = ELEMENTS[attacker.element].particle;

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
    sound.hit(forecast.relation === 'counter');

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
    attacker.moved = true;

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
    this.logMessage = `${healer.name} 修復了 ${target.name} (+${amount} HP)`;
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

    const newUnit = createUnit(tpl, q, r, commander.faction === 'player' ? 1 : -1);
    newUnit.acted = true;
    newUnit.moved = true;
    newUnit.spawnScale = 0.05;
    this.units.push(newUnit);

    this.spawnFloatingText(
      pos.x,
      pos.y - 60,
      commander.faction === 'player' ? `躍遷 ${ELEMENTS[tpl.element].label}!` : `異變增援!`,
      commander.faction === 'player' ? '#9be7ff' : '#ff9f96',
      1.12,
    );

    this.checkNodeCapture(newUnit);
    this.logMessage = `${commander.name} 部署了【${tpl.name}】(${ELEMENTS[tpl.element].label})！`;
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
      sound.victory();
      this.logMessage = '開拓成功！失控核心「骸曜」已被淨化！';
    } else if (!commanderAlive) {
      this.phase = 'defeat';
      sound.defeat();
      this.logMessage = '任務中斷：星拓指揮官「陸離」撤離。';
    }
  }

  // ===== ENEMY AI =====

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

  private async runEnemyTurn(): Promise<void> {
    await this.sleep(580);
    let enemyNodes = 0;
    for (const t of this.tiles.values()) {
      if (t.terrain === 'shrine' && t.nodeOwner === 'enemy') enemyNodes++;
    }
    if (this.turn > 1) {
      this.enemyMp += 10 + enemyNodes * 8;
    }

    const boss = this.getEnemyCommander();
    if (boss && this.countUnits('enemy') < MAX_UNITS_PER_SIDE) {
      const openTiles = this.getOpenSummonTiles(boss);
      const summonTpl = this.pickEnemySummon();
      if (openTiles.length > 0 && summonTpl) {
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
      if (t.terrain === 'shrine' && t.nodeOwner === 'player') playerNodes++;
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
    this.logMessage = `第 ${this.turn} 回合（${TIME_META[this.getTimeOfDay()].label}）· 回復 +${mpGain} EN`;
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
      muted: sound.muted,
    };
  }

  private emitHud(): void {
    this.onHudUpdate(this.getHudSnapshot());
  }
}
