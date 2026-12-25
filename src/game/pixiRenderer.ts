import {
  Application,
  Assets,
  BlurFilter,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';
import type {
  FloatingText,
  Particle,
  Projectile,
  SummonBeam,
  Tile,
  TimeOfDay,
  Unit,
} from './types';
import { ELEMENTS, getElementRelation } from './elements';
import { axialToWorld, coordKey, getHexVertices, HEIGHT_STEP, HEX_RADIUS_X, HEX_RADIUS_Y } from './hex';
import { getUnitSprite } from './sprites';
import { SPACE_THEME_TOKENS, toTokenElement, type ElementType } from './themeTokens';
import {
  ASSET_MANIFEST,
  mapTerrainToTextureKey,
  type IslandBackdropKey,
} from './assetManifest';
import commanderStandeeUrl from '../assets/commander_standee.png';
import commanderWalkUrl from '../assets/commander_walk_sheet.png';
import commanderCastUrl from '../assets/commander_cast_sheet.png';
import commanderIdleUrl from '../assets/commander_idle_sheet.png';
import commanderHitUrl from '../assets/commander_hit_sheet.png';
import commanderSummonUrl from '../assets/commander_summon_sheet.png';
import commanderVictoryUrl from '../assets/commander_victory_sheet.png';
import commanderDefeatUrl from '../assets/commander_defeat_sheet.png';

export interface RenderOptions {
  /** Optional pre-baked floating island backdrop rendered beneath hex sprites */
  islandBaseKey?: IslandBackdropKey;
  /** When true (default), renders PNG tile textures if available in public/assets/tiles/ */
  useTileSprites?: boolean;
}

export interface RenderFrameState {
  sortedTiles: Tile[];
  units: Unit[];
  selectedUnit: Unit | null;
  hoveredKey: string | null;
  timeOfDay: TimeOfDay;
  phase: string;
  clock: number;
  camX: number;
  camY: number;
  zoom: number;
  shakeX: number;
  shakeY: number;
  actionMode: string;
  reachable: Set<string>;
  attackTargets: Set<string>;
  healTargets: Set<string>;
  summonTiles: Set<string>;
  particles: Particle[];
  floatingTexts: FloatingText[];
  projectiles: Projectile[];
  summonBeams: SummonBeam[];
  commanderCastTimer: number;
  commanderCastDuration: number;
  commanderSummonTimer: number;
  commanderSummonDuration: number;
  commanderHitTimer: number;
  commanderHitDuration: number;
  spineViews: Map<string, Container>;
  showPlayerOverlays: boolean;
}

interface StarData {
  x: number;
  y: number;
  r: number;
  phase: number;
  color: number;
}

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  color: number;
}

export class SpaceTacticsRenderer {
  public app!: Application;
  public canvas!: HTMLCanvasElement;

  private bgLayer = new Container();
  private worldContainer = new Container();
  private islandBaseLayer = new Container();
  private islandLayer = new Container();
  private propLayer = new Container();
  private highlightLayer = new Container();
  private unitLayer = new Container();
  private fxLayer = new Container();
  private moteLayer = new Container();
  private tintOverlay = new Graphics();

  private viewW = 1280;
  private viewH = 720;

  // Dynamic Graphics/Sprite pools
  private staticIslandBuilt = false;
  private tileHighlightGfx = new Graphics();
  private tileAnimGfx = new Graphics();
  private fxGfx = new Graphics();
  private moteGfx = new Graphics();
  private ambientStarsGfx = new Graphics();
  private planetRingGlow = new Graphics();
  private bgSprite: Sprite | null = null;
  private bgW = 0;
  private bgH = 0;
  private stars: StarData[] = [];
  private motes: AmbientMote[] = [];

  // Textures cache
  private pixelTextures = new Map<string, Texture>();
  private manifestTextures = new Map<string, Texture>();
  private renderOptions: RenderOptions = { useTileSprites: true, islandBaseKey: 'stage01' };
  private standeeTex: Texture | null = null;
  private walkFrames: Texture[] = [];
  private castFrames: Texture[] = [];
  private idleFrames: Texture[] = [];
  private hitFrames: Texture[] = [];
  private summonFrames: Texture[] = [];
  private victoryFrames: Texture[] = [];
  private defeatFrames: Texture[] = [];

  // Reusable active unit containers
  private unitNodes = new Map<string, Container>();
  private activeBeams: Array<{ g: Graphics; alpha: number }> = [];

  public async init(canvas: HTMLCanvasElement, width: number, height: number): Promise<void> {
    this.canvas = canvas;
    this.viewW = Math.max(320, width);
    this.viewH = Math.max(240, height);

    this.app = new Application();
    await this.app.init({
      canvas,
      width: this.viewW,
      height: this.viewH,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      backgroundColor: SPACE_THEME_TOKENS.palette.voidTop,
      preference: 'webgl',
    });

    this.unitLayer.sortableChildren = true;

    this.worldContainer.addChild(
      this.islandBaseLayer,
      this.islandLayer,
      this.tileAnimGfx,
      this.tileHighlightGfx,
      this.propLayer,
      this.unitLayer,
      this.fxGfx,
      this.moteGfx,
      this.fxLayer,
    );

    this.app.stage.addChild(this.bgLayer, this.worldContainer, this.tintOverlay);

    this.initStarsAndMotes();
    this.buildSpaceBackdrop(this.viewW, this.viewH);

    // Preload real commander art assets & optional Texture-First assets (never blocks startup)
    void this.loadCommanderTextures();
    void this.preloadManifestTextures();
  }

  public setRenderOptions(opts: RenderOptions): void {
    this.renderOptions = { ...this.renderOptions, ...opts };
    this.staticIslandBuilt = false;
  }

  /** Preloads PNG assets from ASSET_MANIFEST; missing files gracefully fall back to procedural rendering. */
  private async preloadManifestTextures(): Promise<void> {
    const entries: Array<[string, string]> = [
      ['bg:space', ASSET_MANIFEST.background.spaceSkyCore],
      ...Object.entries(ASSET_MANIFEST.tiles).map(([k, v]): [string, string] => [`tile:${k}`, v]),
      ...Object.entries(ASSET_MANIFEST.islandBackdrop).map(([k, v]): [string, string] => [`island:${k}`, v]),
    ];

    let loadedAny = false;
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url, { method: 'HEAD' });
          if (!res.ok) return;
          const tex = await Assets.load<Texture>(url);
          this.manifestTextures.set(key, tex);
          loadedAny = true;
        } catch {
          // Asset not yet supplied; procedural fallback remains active
        }
      }),
    );

    if (loadedAny) {
      if (this.manifestTextures.has('bg:space')) {
        this.bgW = 0; // force backdrop rebuild with real PNG
        this.buildSpaceBackdrop(this.viewW, this.viewH);
      }
      this.staticIslandBuilt = false;
    }
  }

  private sliceSheet(tex: Texture, count: number): Texture[] {
    const fw = tex.width / count;
    const arr: Texture[] = [];
    for (let i = 0; i < count; i++) {
      arr.push(
        new Texture({
          source: tex.source,
          frame: new Rectangle(i * fw, 0, fw, tex.height),
        }),
      );
    }
    return arr;
  }

  private async loadCommanderTextures(): Promise<void> {
    try {
      const [standee, walk, cast, idle, hit, summon, victory, defeat] = await Promise.all([
        Assets.load<Texture>(commanderStandeeUrl),
        Assets.load<Texture>(commanderWalkUrl),
        Assets.load<Texture>(commanderCastUrl),
        Assets.load<Texture>(commanderIdleUrl),
        Assets.load<Texture>(commanderHitUrl),
        Assets.load<Texture>(commanderSummonUrl),
        Assets.load<Texture>(commanderVictoryUrl),
        Assets.load<Texture>(commanderDefeatUrl),
      ]);
      this.standeeTex = standee;
      this.walkFrames = this.sliceSheet(walk, 4);
      this.castFrames = this.sliceSheet(cast, 4);
      this.idleFrames = this.sliceSheet(idle, 4);
      this.hitFrames = this.sliceSheet(hit, 4);
      this.summonFrames = this.sliceSheet(summon, 4);
      this.victoryFrames = this.sliceSheet(victory, 2);
      this.defeatFrames = this.sliceSheet(defeat, 2);
    } catch {
      // Fallback gracefully to pixel sprite if images fail
    }
  }

  private initStarsAndMotes(): void {
    this.stars = [];
    let seed = 42;
    const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 160; i++) {
      this.stars.push({
        x: rand(),
        y: rand() * 0.84,
        r: rand() < 0.14 ? 2.0 : rand() < 0.45 ? 1.3 : 0.8,
        phase: rand() * Math.PI * 2,
        color: rand() < 0.28 ? 0x7dd3fc : rand() < 0.55 ? 0xe9d5ff : 0xf8fafc,
      });
    }

    this.motes = [];
    for (let i = 0; i < 44; i++) {
      this.motes.push({
        x: (rand() - 0.5) * 900,
        y: (rand() - 0.5) * 520,
        vx: (rand() - 0.5) * 14,
        vy: -8 - rand() * 12,
        size: rand() > 0.6 ? 2.6 : 1.7,
        phase: rand() * Math.PI * 2,
        color: rand() > 0.45 ? 0x5eead4 : rand() > 0.5 ? 0xfef08a : 0x38bdf8,
      });
    }
  }

  public resize(width: number, height: number): void {
    this.viewW = Math.max(320, width);
    this.viewH = Math.max(240, height);
    this.app.renderer.resize(this.viewW, this.viewH);
    this.canvas.style.width = `${this.viewW}px`;
    this.canvas.style.height = `${this.viewH}px`;
    this.buildSpaceBackdrop(this.viewW, this.viewH);
  }

  /** Deep space nebula backdrop: uses Texture-First PNG when provided, else rich procedural fallback */
  private buildSpaceBackdrop(w: number, h: number): void {
    if (this.bgW === w && this.bgH === h) return;
    this.bgW = w;
    this.bgH = h;
    this.bgLayer.removeChildren();
    this.bgSprite = null;

    const bgTex = this.manifestTextures.get('bg:space');
    if (bgTex) {
      const sprite = new Sprite(bgTex);
      sprite.anchor.set(0.5);
      const scale = Math.max(w / bgTex.width, h / bgTex.height) * 1.06;
      sprite.scale.set(scale);
      sprite.position.set(w * 0.5, h * 0.5);
      this.bgSprite = sprite;
      this.bgLayer.addChild(sprite);
      this.ambientStarsGfx = new Graphics();
      this.bgLayer.addChild(this.ambientStarsGfx);
      return;
    }

    const p = SPACE_THEME_TOKENS.palette;
    const sky = new Graphics();
    sky.rect(0, 0, w, h).fill(p.voidTop);
    sky.rect(0, h * 0.22, w, h * 0.78).fill({ color: p.voidMid, alpha: 0.42 });
    this.bgLayer.addChild(sky);

    // Rich cosmic nebula clouds (violet, cyan, deep sapphire)
    const nebulae = [
      { x: w * 0.16, y: h * 0.2, r: Math.max(w, h) * 0.36, color: p.nebulaViolet, a: 0.52 },
      { x: w * 0.84, y: h * 0.22, r: Math.max(w, h) * 0.3, color: 0x0ea5e9, a: 0.26 },
      { x: w * 0.48, y: h * 0.52, r: Math.max(w, h) * 0.42, color: 0x1e3a8a, a: 0.34 },
      { x: w * 0.28, y: h * 0.68, r: Math.max(w, h) * 0.28, color: 0x2e1065, a: 0.34 },
      { x: w * 0.78, y: h * 0.72, r: Math.max(w, h) * 0.26, color: 0x0f766e, a: 0.2 },
    ];
    for (const n of nebulae) {
      const g = new Graphics().circle(n.x, n.y, n.r).fill({ color: n.color, alpha: n.a });
      g.filters = [new BlurFilter({ strength: 52, quality: 2 })];
      this.bgLayer.addChild(g);
    }

    // Upper-right glowing shattered ringed core / golden sunburst planet
    const cx = w * 0.85;
    const cy = h * 0.19;
    const sunHalo = new Graphics()
      .circle(cx, cy, 74)
      .fill({ color: 0x38bdf8, alpha: 0.2 });
    sunHalo.filters = [new BlurFilter({ strength: 22, quality: 2 })];
    this.bgLayer.addChild(sunHalo);

    const coreBody = new Graphics()
      .circle(cx, cy, 34)
      .fill({ color: 0x1e293b, alpha: 0.92 })
      .circle(cx - 5, cy - 5, 22)
      .fill({ color: 0x334155, alpha: 0.7 })
      .circle(cx + 8, cy - 6, 10)
      .fill({ color: p.coreBurst, alpha: 0.95 })
      .circle(cx + 8, cy - 6, 4.5)
      .fill({ color: 0xffffff, alpha: 1 });
    this.bgLayer.addChild(coreBody);

    const coreRings = new Graphics()
      .ellipse(cx, cy, 74, 15)
      .stroke({ width: 3, color: 0x7dd3fc, alpha: 0.42 })
      .ellipse(cx, cy, 58, 11)
      .stroke({ width: 1.5, color: 0xfef08a, alpha: 0.5 });
    coreRings.rotation = -0.26;
    coreRings.pivot.set(cx, cy);
    coreRings.position.set(cx, cy);
    this.bgLayer.addChild(coreRings);

    // Subtle distant asteroids floating around the island
    const rocks = new Graphics();
    const rockSpecs = [
      { x: w * 0.11, y: h * 0.46, r: 10 },
      { x: w * 0.92, y: h * 0.36, r: 12 },
      { x: w * 0.87, y: h * 0.58, r: 7 },
      { x: w * 0.18, y: h * 0.34, r: 6 },
    ];
    for (const rk of rockSpecs) {
      rocks
        .poly([
          rk.x - rk.r, rk.y,
          rk.x - rk.r * 0.4, rk.y - rk.r * 0.8,
          rk.x + rk.r * 0.7, rk.y - rk.r * 0.5,
          rk.x + rk.r, rk.y + rk.r * 0.3,
          rk.x + rk.r * 0.2, rk.y + rk.r * 0.8,
          rk.x - rk.r * 0.6, rk.y + rk.r * 0.6,
        ])
        .fill({ color: 0x283548, alpha: 0.75 })
        .stroke({ width: 1, color: 0x7dd3fc, alpha: 0.25 });
    }
    this.bgLayer.addChild(rocks);

    // Giant curved ringed planet rising along the bottom horizon
    const px = w * 0.48;
    const py = h * 1.18;
    const prx = Math.max(w * 0.82, 520);
    const pry = Math.max(h * 0.34, 240);

    const planetGlow = new Graphics()
      .ellipse(px, py, prx + 22, pry + 18)
      .fill({ color: 0x38bdf8, alpha: 0.24 });
    planetGlow.filters = [new BlurFilter({ strength: 28, quality: 2 })];
    this.bgLayer.addChild(planetGlow);

    const planet = new Graphics()
      .ellipse(px, py, prx, pry)
      .fill({ color: 0x0f2e59, alpha: 0.94 })
      .ellipse(px, py + 12, prx * 0.98, pry * 0.95)
      .fill({ color: 0x0a1c38, alpha: 0.75 })
      .ellipse(px, py, prx, pry)
      .stroke({ width: 3.2, color: p.rimIce, alpha: 0.68 });
    this.bgLayer.addChild(planet);

    // Faint curved planetary ring arc on bottom right
    this.planetRingGlow = new Graphics()
      .ellipse(px + w * 0.14, py - 24, prx * 1.18, pry * 0.62)
      .stroke({ width: 4, color: 0x7dd3fc, alpha: 0.22 })
      .ellipse(px + w * 0.14, py - 20, prx * 1.1, pry * 0.56)
      .stroke({ width: 2, color: 0xe9d5ff, alpha: 0.18 });
    this.bgLayer.addChild(this.planetRingGlow);

    // Twinkling starfield layer
    this.ambientStarsGfx = new Graphics();
    this.bgLayer.addChild(this.ambientStarsGfx);
  }

  /** Builds the floating space island using Texture-First PNGs when available, with seamless procedural fallback */
  private buildIslandGeometry(tiles: Tile[]): void {
    this.islandBaseLayer.removeChildren();
    this.islandLayer.removeChildren();
    const p = SPACE_THEME_TOKENS.palette;

    if (this.renderOptions.islandBaseKey) {
      const baseTex = this.manifestTextures.get(`island:${this.renderOptions.islandBaseKey}`);
      if (baseTex) {
        const baseSprite = new Sprite(baseTex);
        baseSprite.anchor.set(0.5);
        baseSprite.width = 680;
        baseSprite.scale.y = baseSprite.scale.x;
        baseSprite.position.set(0, 18);
        this.islandBaseLayer.addChild(baseSprite);
      }
    }

    const useTileSprites = this.renderOptions.useTileSprites ?? true;
    const hasAnyTileTex =
      useTileSprites &&
      Array.from(this.manifestTextures.keys()).some((k) => k.startsWith('tile:'));

    // Soft cyan energy glow underneath the floating island
    const islandGlow = new Graphics()
      .ellipse(0, 142, 330, 82)
      .fill({ color: 0x0ea5e9, alpha: 0.18 });
    islandGlow.filters = [new BlurFilter({ strength: 30, quality: 2 })];
    this.islandLayer.addChild(islandGlow);

    const islandShadow = new Graphics()
      .ellipse(0, 146, 315, 76)
      .fill({ color: 0x040812, alpha: 0.55 });
    this.islandLayer.addChild(islandShadow);

    for (const tile of tiles) {
      const pos = axialToWorld(tile.q, tile.r, tile.height);
      if (hasAnyTileTex) {
        const key = mapTerrainToTextureKey(tile.terrain, tile.nodeOwner);
        const tex = this.manifestTextures.get(`tile:${key}`) ?? this.manifestTextures.get('tile:stone');
        if (tex) {
          const spr = new Sprite(tex);
          const anchorY =
            key === 'crystal_violet'
              ? 0.67
              : key === 'crystal_cyan'
                ? 0.61
                : key === 'pad_gold' || key === 'pad_cyan'
                  ? 0.53
                  : 0.51;
          spr.anchor.set(0.5, anchorY);
          spr.position.set(pos.x, pos.y + 4);
          spr.width = 88;
          spr.scale.y = spr.scale.x;
          this.islandLayer.addChild(spr);
          continue;
        }
      }
      const verts = getHexVertices(pos.x, pos.y);
      const baseDepth = (tile.height + 1.35) * HEIGHT_STEP + 20;

      const cliff = new Graphics();
      // Right cliff face (darker)
      cliff
        .poly([
          verts[0].x, verts[0].y,
          verts[1].x, verts[1].y,
          verts[1].x, verts[1].y + baseDepth,
          verts[0].x, verts[0].y + baseDepth,
        ])
        .fill(p.tileCliffDark);

      // Left/front cliff faces (mid dark slate)
      cliff
        .poly([
          verts[1].x, verts[1].y,
          verts[2].x, verts[2].y,
          verts[2].x, verts[2].y + baseDepth,
          verts[1].x, verts[1].y + baseDepth,
        ])
        .fill(p.tileCliffMid);
      cliff
        .poly([
          verts[2].x, verts[2].y,
          verts[3].x, verts[3].y,
          verts[3].x, verts[3].y + baseDepth,
          verts[2].x, verts[2].y + baseDepth,
        ])
        .fill(p.tileCliffMid);

      // Glowing cyan energy vein / vertical rim light along front edge seams
      const seamAlpha = tile.terrain === 'bridge' || tile.terrain === 'shrine' ? 0.45 : 0.18;
      cliff
        .moveTo(verts[1].x, verts[1].y)
        .lineTo(verts[1].x, verts[1].y + baseDepth)
        .stroke({ width: 1.1, color: p.rimCyan, alpha: seamAlpha });

      // Subtle strata rock lines
      for (let d = 12; d < baseDepth; d += 14) {
        cliff
          .moveTo(verts[2].x, verts[2].y + d)
          .lineTo(verts[1].x, verts[1].y + d)
          .lineTo(verts[0].x, verts[0].y + d)
          .stroke({ width: 1, color: 0x050a14, alpha: 0.4 });
      }
      this.islandLayer.addChild(cliff);

      // Top face fill color
      const hi = tile.decorSeed % 2 === 0;
      let topColor: number = p.tileBase;
      if (tile.terrain === 'grass') topColor = hi ? p.grassMossHi : p.grassMoss;
      else if (tile.terrain === 'forest') topColor = hi ? 0x254d47 : 0x1e403d;
      else if (tile.terrain === 'bridge') topColor = hi ? p.bridgeDeckHi : p.bridgeDeck;
      else if (tile.terrain === 'stone') topColor = hi ? p.tileBaseHi : p.tileBase;
      else if (tile.terrain === 'shrine') topColor = p.shrineTop;
      else if (tile.terrain === 'water') topColor = hi ? p.waterHi : p.waterTop;
      else if (tile.terrain === 'cliff') topColor = p.cliffTop;

      const flatPts: number[] = [];
      for (const v of verts) flatPts.push(v.x, v.y);

      const top = new Graphics()
        .poly(flatPts)
        .fill(topColor)
        .stroke({
          width: 1.4,
          color: tile.terrain === 'bridge' ? p.rimIce : p.tileEdge,
          alpha: tile.terrain === 'bridge' ? 0.85 : 0.72,
        });

      // Glowing sci-fi circuit lines on alloy stone & bridge decks
      if (tile.terrain === 'stone' || tile.terrain === 'bridge') {
        top
          .moveTo(pos.x - 18, pos.y - 3)
          .lineTo(pos.x + 18, pos.y - 3)
          .moveTo(pos.x - 11, pos.y + 6)
          .lineTo(pos.x + 13, pos.y + 6)
          .stroke({ width: 1, color: p.rimIce, alpha: tile.terrain === 'bridge' ? 0.36 : 0.18 });
      }

      this.islandLayer.addChild(top);
    }
    this.staticIslandBuilt = true;
  }

  private getPixelTexture(spriteKey: string): Texture {
    const existing = this.pixelTextures.get(spriteKey);
    if (existing) return existing;
    const canvas = getUnitSprite(spriteKey);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'nearest';
    this.pixelTextures.set(spriteKey, tex);
    return tex;
  }

  public render(state: RenderFrameState): void {
    if (!this.staticIslandBuilt) {
      this.buildIslandGeometry(state.sortedTiles);
    }

    const { clock } = state;

    // 1. Subtle parallax on Texture-First space backdrop + twinkling stars
    if (this.bgSprite) {
      this.bgSprite.position.set(
        this.viewW * 0.5 + state.camX * 0.08,
        this.viewH * 0.5 + state.camY * 0.06,
      );
    }
    this.ambientStarsGfx.clear();
    for (const st of this.stars) {
      const a = 0.25 + 0.72 * (0.5 + 0.5 * Math.sin(clock * 2.2 + st.phase));
      this.ambientStarsGfx
        .circle(st.x * this.viewW, st.y * this.viewH, st.r)
        .fill({ color: st.color, alpha: a });
    }

    // 2. Apply camera transform & screen shake
    this.worldContainer.position.set(this.viewW * 0.5 + state.shakeX, this.viewH * 0.5 + state.shakeY);
    this.worldContainer.scale.set(state.zoom, state.zoom);
    this.worldContainer.pivot.set(-state.camX, -state.camY);

    // 3. Animated river shimmer, Star-Energy Nodes & tactical highlights
    this.tileAnimGfx.clear();
    this.tileHighlightGfx.clear();
    this.propLayer.removeChildren();

    const pulse = 0.5 + 0.5 * Math.sin(clock * 3.8);
    const rangePulse = 0.2 + 0.12 * Math.sin(clock * 4.6);

    for (const tile of state.sortedTiles) {
      const key = coordKey(tile.q, tile.r);
      const pos = axialToWorld(tile.q, tile.r, tile.height);
      const verts = getHexVertices(pos.x, pos.y);

      if (tile.terrain === 'water') {
        const wave = Math.sin(clock * 2.5 + tile.q * 0.9) * 3.5;
        this.tileAnimGfx
          .rect(pos.x - 16 + wave, pos.y - 4, 15, 2)
          .rect(pos.x + 2 - wave, pos.y + 4, 12, 2)
          .fill({ color: 0x7dd3fc, alpha: 0.45 });
      }

      if (tile.terrain === 'shrine') {
        const nodeColor =
          tile.nodeOwner === 'player'
            ? 0x5eead4
            : tile.nodeOwner === 'enemy'
              ? 0xf43f5e
              : 0xfacc15;
        this.tileAnimGfx
          .ellipse(pos.x, pos.y, 24, 12)
          .fill({ color: nodeColor, alpha: 0.16 + pulse * 0.14 })
          .stroke({ width: 2.6, color: nodeColor, alpha: 0.55 + pulse * 0.42 });
      }

      // Tactical highlight overlay
      const flatPts: number[] = [];
      for (const v of verts) flatPts.push(v.x, v.y);

      if (state.summonTiles.has(key)) {
        this.tileHighlightGfx
          .poly(flatPts)
          .fill({ color: 0xfbbf24, alpha: rangePulse + 0.14 })
          .stroke({ width: 2.4, color: 0xfef08a, alpha: 0.92 });
      } else if (state.actionMode === 'heal' && state.healTargets.has(key)) {
        this.tileHighlightGfx
          .poly(flatPts)
          .fill({ color: 0x22c55e, alpha: rangePulse + 0.14 })
          .stroke({ width: 2.2, color: 0x86efac, alpha: 0.92 });
      } else if ((state.actionMode === 'attack' || state.actionMode === 'move') && state.attackTargets.has(key)) {
        this.tileHighlightGfx
          .poly(flatPts)
          .fill({ color: 0xf43f5e, alpha: rangePulse + 0.15 })
          .stroke({ width: 2.4, color: 0xfda4af, alpha: 0.95 });
      } else if (state.actionMode === 'move' && state.reachable.has(key)) {
        this.tileHighlightGfx
          .poly(flatPts)
          .fill({ color: 0x38bdf8, alpha: rangePulse })
          .stroke({ width: 2.0, color: 0x7dd3fc, alpha: 0.85 });
      }

      if (state.hoveredKey === key && state.showPlayerOverlays) {
        const inner = getHexVertices(pos.x, pos.y, HEX_RADIUS_X - 2, HEX_RADIUS_Y - 1);
        const iPts: number[] = [];
        for (const v of inner) iPts.push(v.x, v.y);
        this.tileHighlightGfx
          .poly(iPts)
          .stroke({ width: 2.6, color: 0xfef08a, alpha: 0.95 });
      }

      if (tile.prop && !this.manifestTextures.has('tile:stone')) {
        this.drawProp(tile, pos.x, pos.y, clock);
      }
    }

    // 4. Units
    this.syncUnitsInternal(state);

    // 5. FX: summon beams, projectiles, particles, floating combat text
    this.fxGfx.clear();

    for (const beam of state.summonBeams) {
      const alpha = Math.max(0, beam.life / beam.maxLife);
      const w = 18 + (1 - alpha) * 28;
      const col = parseInt(beam.color.replace('#', ''), 16) || 0x38bdf8;
      this.fxGfx
        .rect(beam.x - w / 2, beam.y - 220, w, 224)
        .fill({ color: col, alpha: alpha * 0.55 })
        .ellipse(beam.x, beam.y + 2, 18 + (1 - alpha) * 24, 9 + (1 - alpha) * 12)
        .stroke({ width: 3, color: 0xffffff, alpha: alpha * 0.85 });
    }

    for (const pr of state.projectiles) {
      const col = parseInt(pr.color.replace('#', ''), 16) || 0x7dd3fc;
      this.fxGfx
        .circle(pr.x, pr.y, 7)
        .fill({ color: col, alpha: 0.95 })
        .circle(pr.x, pr.y, 3.2)
        .fill({ color: 0xffffff, alpha: 1 });
    }

    for (const pt of state.particles) {
      const col = parseInt(pt.color.replace('#', ''), 16) || 0x5eead4;
      const a = Math.max(0, pt.life / pt.maxLife);
      this.fxGfx
        .rect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size)
        .fill({ color: col, alpha: a });
    }

    // Floating combat numbers (using lightweight PixiJS Text added to fxGfx parent? Reuse Text nodes cleanly)
    this.syncFloatingTexts(state.floatingTexts);

    // 6. Ambient drifting stardust motes
    this.moteGfx.clear();
    for (const m of this.motes) {
      m.x += m.vx * 0.016;
      m.y += m.vy * 0.016;
      if (m.y < -280) m.y = 280;
      if (m.x > 460) m.x = -460;
      if (m.x < -460) m.x = 460;
      const a = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(clock * 2.5 + m.phase));
      this.moteGfx.circle(m.x, m.y, m.size).fill({ color: m.color, alpha: a });
    }

    // 7. Subtle time-of-day atmospheric glaze
    this.tintOverlay.clear();
    const tintColor =
      state.timeOfDay === 'dusk'
        ? { c: 0x6d28d9, a: 0.07 }
        : state.timeOfDay === 'night'
          ? { c: 0x020617, a: 0.2 }
          : state.timeOfDay === 'dawn'
            ? { c: 0x2dd4bf, a: 0.04 }
            : { c: 0x38bdf8, a: 0.015 };
    this.tintOverlay.rect(0, 0, this.viewW, this.viewH).fill({ color: tintColor.c, alpha: tintColor.a });

    // Update any active command beams
    for (let i = this.activeBeams.length - 1; i >= 0; i--) {
      const b = this.activeBeams[i];
      b.alpha -= 0.045;
      b.g.alpha = Math.max(0, b.alpha);
      if (b.alpha <= 0) {
        this.fxLayer.removeChild(b.g);
        b.g.destroy();
        this.activeBeams.splice(i, 1);
      }
    }
  }

  private drawProp(tile: Tile, x: number, y: number, clock: number): void {
    const g = new Graphics();
    const p = SPACE_THEME_TOKENS.palette;

    switch (tile.prop) {
      case 'crystal': {
        const fy = Math.sin(clock * 2.6 + tile.q) * 3;
        g.circle(x, y - 22 + fy, 20).fill({ color: p.crystalCyan, alpha: 0.22 });
        g.poly([x, y - 40 + fy, x + 10, y - 22 + fy, x, y - 6 + fy, x - 10, y - 22 + fy])
          .fill({ color: p.crystalCyan, alpha: 0.94 })
          .stroke({ width: 1.4, color: 0xe0f2fe, alpha: 0.8 });
        g.poly([x, y - 34 + fy, x + 4, y - 22 + fy, x, y - 12 + fy, x - 4, y - 22 + fy])
          .fill({ color: 0xe0f2fe, alpha: 0.85 });
        break;
      }
      case 'tree': {
        const px = x + 18;
        const py = y - 6;
        const isViolet = tile.decorSeed % 3 === 0;
        const c1 = isViolet ? 0x6d28d9 : 0x0e7490;
        const c2 = isViolet ? p.crystalViolet : p.crystalCyan;
        const c3 = isViolet ? 0xe9d5ff : 0xa5f3fc;
        g.rect(px - 2, py - 9, 4, 10).fill(0x1e293b);
        g.poly([px, py - 28, px + 9, py - 12, px, py - 7, px - 9, py - 12]).fill({ color: c1, alpha: 0.92 });
        g.poly([px, py - 25, px + 6, py - 13, px, py - 9, px - 6, py - 13]).fill({ color: c2, alpha: 0.95 });
        g.circle(px, py - 24, 2).fill({ color: c3, alpha: 0.9 });
        break;
      }
      case 'bamboo': {
        const px = x - 19;
        const py = y - 4;
        const sway = Math.sin(clock * 2 + tile.decorSeed) * 1.4;
        g.rect(px, py - 22, 2.5, 22).fill(0x0d9488);
        g.rect(px + 6, py - 17, 2.5, 17).fill(0x14b8a6);
        g.ellipse(px + 1 + sway, py - 23, 6, 3).fill(0x5eead4);
        g.ellipse(px + 7 + sway, py - 18, 5, 2.5).fill(0x99f6e4);
        break;
      }
      case 'pillar': {
        g.rect(x - 20, y - 24, 9, 22).fill(0x334155);
        g.rect(x - 22, y - 27, 13, 4).fill(0x64748b);
        g.rect(x - 16, y - 21, 2, 16).fill({ color: p.rimCyan, alpha: 0.55 });
        break;
      }
      case 'lantern': {
        const px = x + 22;
        const py = y - 2;
        const glow = 0.25 + 0.14 * Math.sin(clock * 4 + tile.q);
        g.circle(px, py - 14, 15).fill({ color: p.coreBurst, alpha: glow });
        g.rect(px - 1.5, py - 12, 3, 12).fill(0x475569);
        g.rect(px - 3, py - 17, 6, 5).fill(0xfef08a);
        break;
      }
      case 'banner': {
        const wave = Math.sin(clock * 4) * 2;
        g.rect(x + 18, y - 30, 3, 30).fill(0x334155);
        g.poly([x + 21, y - 28, x + 34 + wave, y - 24, x + 32 + wave, y - 14, x + 21, y - 16])
          .fill(0xe11d48);
        g.circle(x + 25, y - 21, 2.5).fill(0xfacc15);
        break;
      }
      case 'rock': {
        g.poly([x - 20, y - 1, x - 16, y - 7, x - 10, y - 5, x - 12, y]).fill(0x475569);
        break;
      }
    }

    this.propLayer.addChild(g);
  }

  private floatNodes: Text[] = [];
  private syncFloatingTexts(items: FloatingText[]): void {
    while (this.floatNodes.length > items.length) {
      const t = this.floatNodes.pop()!;
      this.fxLayer.removeChild(t);
      t.destroy();
    }
    for (let i = 0; i < items.length; i++) {
      const ft = items[i];
      let node = this.floatNodes[i];
      if (!node) {
        node = new Text({
          text: ft.text,
          style: {
            fontFamily: '"Silkscreen", "Noto Sans TC", sans-serif',
            fontSize: 15,
            fontWeight: '900',
            fill: ft.color,
            stroke: { color: 0x091124, width: 4 },
          },
        });
        node.anchor.set(0.5, 0.5);
        this.fxLayer.addChild(node);
        this.floatNodes.push(node);
      }
      node.text = ft.text;
      node.style.fill = ft.color;
      node.style.fontSize = Math.round(14 * ft.scale);
      node.alpha = Math.max(0, Math.min(1, (ft.life / ft.maxLife) * 1.3));
      node.position.set(ft.x, ft.y);
    }
  }

  private syncUnitsInternal(state: RenderFrameState): void {
    const aliveIds = new Set(state.units.filter((u) => u.hp > 0).map((u) => u.uid));
    for (const [id, node] of this.unitNodes) {
      if (!aliveIds.has(id)) {
        this.unitLayer.removeChild(node);
        node.destroy({ children: true });
        this.unitNodes.delete(id);
      }
    }

    const tileMap = new Map<string, Tile>();
    for (const t of state.sortedTiles) tileMap.set(coordKey(t.q, t.r), t);

    for (const u of state.units) {
      if (u.hp <= 0) continue;
      let holder = this.unitNodes.get(u.uid);
      if (!holder) {
        holder = new Container();
        this.unitLayer.addChild(holder);
        this.unitNodes.set(u.uid, holder);
      }
      holder.removeChildren();

      const tile = tileMap.get(coordKey(u.q, u.r));
      const basePos =
        u.visX !== undefined && u.visY !== undefined
          ? { x: u.visX, y: u.visY }
          : axialToWorld(u.q, u.r, tile?.height ?? 1);

      const x = basePos.x + u.animOffsetX;
      const y = basePos.y + u.animOffsetY;
      const bob = u.acted ? 0 : Math.sin(state.clock * 4.2 + u.bobPhase) * 1.8;
      holder.position.set(x, y);
      holder.zIndex = u.visX !== undefined ? 9999 : u.r * 100 + u.q + 10;

      const elTok = SPACE_THEME_TOKENS.elements[toTokenElement(u.element)];
      const isSelected = state.selectedUnit?.uid === u.uid;

      // Ground shadow + glowing Five Elements pedestal ring
      const baseGfx = new Graphics()
        .ellipse(0, 3, 20, 9)
        .fill({ color: 0x020617, alpha: 0.56 })
        .ellipse(0, 1, u.isCommander ? 24 : 20, u.isCommander ? 11.5 : 9.5)
        .fill({ color: elTok.primary, alpha: 0.18 })
        .stroke({ width: u.isCommander ? 2.8 : 2.2, color: elTok.primary, alpha: 0.95 });

      if (u.isCommander) {
        baseGfx
          .ellipse(0, 1, 29, 14)
          .stroke({
            width: 1.6,
            color: u.faction === 'player' ? 0xfef08a : 0xfb7185,
            alpha: 0.65 + 0.3 * Math.sin(state.clock * 3.5),
          });
      }
      if (isSelected) {
        baseGfx.ellipse(0, 1, 27, 13).stroke({ width: 3, color: 0xfef08a, alpha: 1 });
      }
      holder.addChild(baseGfx);

      // Orbiting 5 Five Elements orbs for Commander 陸離
      const isRefCommander = u.spriteKey === 'player_commander';
      if (isRefCommander && !u.acted) {
        const orbColors = [0xfacc15, 0x22c55e, 0x38bdf8, 0xf97316, 0xc084fc];
        const orbAngles = [-2.68, -2.12, -1.57, -1.02, -0.46];
        const orbs = new Graphics();
        for (let i = 0; i < 5; i++) {
          const ang = orbAngles[i] + Math.sin(state.clock * 1.6 + i * 0.9) * 0.06;
          const ox = Math.cos(ang) * 44;
          const oy = -68 + Math.sin(ang) * 32 + Math.sin(state.clock * 3.1 + i * 1.2) * 2.0;
          orbs
            .circle(ox, oy, 6.2)
            .fill({ color: orbColors[i], alpha: 0.28 })
            .circle(ox, oy, 3.0)
            .fill({ color: orbColors[i], alpha: 0.95 })
            .circle(ox - 0.8, oy - 0.8, 1.1)
            .fill({ color: 0xffffff, alpha: 1 });
        }
        holder.addChild(orbs);
      }

      // Character visual: Spine 4.2 -> Commander 7-state sheets -> crisp pixel texture
      let barAnchorY = -58;
      const spineView = state.spineViews.get(u.uid);
      if (spineView) {
        spineView.scale.x = Math.abs(spineView.scale.x) * u.facing;
        spineView.position.set(0, bob);
        holder.addChild(spineView);
        barAnchorY = -102;
      } else if (isRefCommander && (this.idleFrames.length > 0 || this.standeeTex)) {
        let tex: Texture | null = this.standeeTex;
        let sh = 104 * u.spawnScale;
        let extraBob = 0;

        if (state.phase === 'victory' && this.victoryFrames.length === 2) {
          tex = this.victoryFrames[Math.floor(state.clock * 2.2) % 2];
        } else if (state.phase === 'defeat' && this.defeatFrames.length === 2) {
          tex = this.defeatFrames[Math.min(1, Math.floor(state.clock * 1.4))];
          sh = 88 * u.spawnScale;
        } else if (state.commanderHitTimer >= 0 && this.hitFrames.length === 4) {
          const p = Math.min(0.999, state.commanderHitTimer / state.commanderHitDuration);
          tex = this.hitFrames[Math.floor(p * 4)];
        } else if (state.commanderSummonTimer >= 0 && this.summonFrames.length === 4) {
          const p = Math.min(0.999, state.commanderSummonTimer / state.commanderSummonDuration);
          tex = this.summonFrames[Math.floor(p * 4)];
          sh = 112 * u.spawnScale; // slightly taller so overhead rune circle gleams cleanly
        } else if (state.commanderCastTimer >= 0 && this.castFrames.length === 4) {
          const p = Math.min(0.999, state.commanderCastTimer / state.commanderCastDuration);
          tex = this.castFrames[Math.floor(p * 4)];
        } else if (u.visX !== undefined && this.walkFrames.length === 4) {
          tex = this.walkFrames[Math.floor(state.clock * 9.5) % 4];
        } else if (this.idleFrames.length === 4) {
          tex = this.idleFrames[Math.floor(state.clock * 2.6) % 4];
          extraBob = Math.sin(state.clock * 2.4) * 1.2;
        }

        if (tex) {
          const spr = new Sprite(tex);
          spr.height = sh;
          spr.width = sh * (tex.width / tex.height);
          spr.anchor.set(0.5, 1);
          spr.position.set(0, 8 + extraBob);
          spr.scale.x = Math.abs(spr.scale.x) * u.facing;
          if (u.acted && u.faction === 'player' && state.phase === 'player') spr.alpha = 0.78;
          if (u.hitFlash > 0) spr.tint = 0xffdddd;
          holder.addChild(spr);
          barAnchorY = -sh - 2;
        }
      } else {
        const tex = this.getPixelTexture(u.spriteKey);
        const spr = new Sprite(tex);
        const scale = (u.isCommander ? 2.85 : 2.55) * u.spawnScale;
        spr.width = tex.width * scale;
        spr.height = tex.height * scale;
        spr.anchor.set(0.5, 1);
        spr.position.set(0, 6 + bob);
        spr.scale.x = Math.abs(spr.scale.x) * u.facing;
        if (u.acted && u.faction === 'player') spr.alpha = 0.68;
        if (u.hitFlash > 0) spr.tint = 0xffffff;
        holder.addChild(spr);
        barAnchorY = -tex.height * scale - 4;
      }

      // HP Bar + Element Emblem Circle
      const barW = 42;
      const barH = 6;
      const bx = -barW / 2 + 6;
      const by = barAnchorY;
      const ratio = Math.max(0, Math.min(1, u.hp / u.maxHp));

      const bar = new Graphics()
        .rect(bx - 1, by - 1, barW + 2, barH + 2)
        .fill(SPACE_THEME_TOKENS.palette.hpTrack)
        .rect(bx, by, barW * ratio, barH)
        .fill(u.faction === 'player' ? SPACE_THEME_TOKENS.palette.hpFill : SPACE_THEME_TOKENS.palette.hpEnemy)
        .circle(bx - 9, by + 3, 9.5)
        .fill(0x091124)
        .circle(bx - 9, by + 3, 8)
        .fill(elTok.primary);
      holder.addChild(bar);

      const elLabel = new Text({
        text: ELEMENTS[u.element].label,
        style: {
          fontFamily: '"Noto Sans TC", sans-serif',
          fontSize: 10,
          fontWeight: '900',
          fill: 0x091124,
        },
      });
      elLabel.anchor.set(0.5, 0.5);
      elLabel.position.set(bx - 9, by + 3.2);
      holder.addChild(elLabel);

      // Commander crown / target label
      if (u.isCommander) {
        const crown = new Text({
          text: u.faction === 'player' ? '👑 主將' : '☠ 目標',
          style: {
            fontFamily: '"Noto Sans TC", sans-serif',
            fontSize: 11,
            fontWeight: '900',
            fill: u.faction === 'player' ? 0xfef08a : 0xfda4af,
            stroke: { color: 0x091124, width: 3 },
          },
        });
        crown.anchor.set(0.5, 1);
        crown.position.set(0, by - 4);
        holder.addChild(crown);
      }

      // Live Five Elements Counter indicator above enemies when a player unit is selected
      if (state.selectedUnit && state.selectedUnit.faction === 'player' && u.faction === 'enemy' && state.showPlayerOverlays) {
        const rel = getElementRelation(state.selectedUnit.element, u.element);
        if (rel.relation === 'counter' || rel.relation === 'weak') {
          const iy = by - (u.isCommander ? 20 : 8) + Math.sin(state.clock * 6) * 2;
          const badge = new Text({
            text: rel.relation === 'counter' ? '▲ 克!' : '▼ 危',
            style: {
              fontFamily: '"Noto Sans TC", sans-serif',
              fontSize: 11,
              fontWeight: '900',
              fill: rel.relation === 'counter' ? 0xfef08a : 0x94a3b8,
              stroke: { color: 0x091124, width: 3 },
            },
          });
          badge.anchor.set(0.5, 1);
          badge.position.set(0, iy);
          holder.addChild(badge);
        }
      }
    }
  }

  /** PixiJS glowing command beam FX (called on attack/cast or Spine event_vfx_spawn) */
  public playCommandBeam(
    fromQ: number,
    fromR: number,
    fromElev: number,
    toQ: number,
    toR: number,
    toElev: number,
    element: ElementType,
  ): void {
    const start = axialToWorld(fromQ, fromR, fromElev);
    const end = axialToWorld(toQ, toR, toElev);
    const color = SPACE_THEME_TOKENS.elements[element].glow;
    const beam = new Graphics()
      .moveTo(start.x, start.y - 36)
      .lineTo(end.x, end.y - 28)
      .stroke({ width: 6, color, alpha: 0.95 })
      .moveTo(start.x, start.y - 36)
      .lineTo(end.x, end.y - 28)
      .stroke({ width: 2.4, color: 0xffffff, alpha: 1 });
    beam.filters = [new BlurFilter({ strength: 5 })];
    this.fxLayer.addChild(beam);
    this.activeBeams.push({ g: beam, alpha: 1 });
  }

  public destroy(): void {
    this.app?.destroy(false);
  }
}
