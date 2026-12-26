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
  FUTURE_STAGE_TILES,
  mapTerrainToTextureKey,
  type IslandBackdropKey,
} from './assetManifest';
import {
  UNIT_ASSET_MANIFEST,
  type UnitSkinManifest,
} from './unitAssetManifest';

export type UnitAnimType = 'attack' | 'cast' | 'summon' | 'hit';

export interface UnitAnimTimer {
  type: UnitAnimType;
  timer: number;
  duration: number;
}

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
  unitAnimTimers: Map<string, UnitAnimTimer>;
  activeUnitId: string | null;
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

interface UnitViewCache {
  holder: Container;
  baseGfx: Graphics;
  orbsGfx: Graphics | null;
  spr: Sprite;
  barGfx: Graphics;
  elLabel: Text;
  crownText: Text | null;
  counterText: Text;
  activeArrowGfx: Graphics;
  lastHpRatio: number;
  lastBarY: number;
  lastRingState: string;
  lastCounterStr: string;
  lastArrowFaction: string;
  lastSpineRef: Container | null;
}

export class SpaceTacticsRenderer {
  public app!: Application;
  public canvas!: HTMLCanvasElement;

  private bgLayer = new Container();
  private worldContainer = new Container();
  private islandBaseLayer = new Container();
  private islandLayer = new Container();
  private propLayer = new Container();
  private unitLayer = new Container();
  private fxLayer = new Container();
  private tintOverlay = new Graphics();

  private viewW = 1280;
  private viewH = 720;

  // Dynamic Graphics/Sprite pools
  private staticIslandBuilt = false;
  private hasTileTextures = false;
  private tileSprites = new Map<string, Sprite>();
  private tileHighlightGfx = new Graphics();
  private tileAnimGfx = new Graphics();
  private nodeGlowGfx = new Graphics();
  private fxGfx = new Graphics();
  private moteGfx = new Graphics();
  private ambientStarsGfx = new Graphics();
  private bgSprite: Sprite | null = null;
  private bgW = 0;
  private bgH = 0;
  private lastTintKey = '';
  private stars: StarData[] = [];
  private motes: AmbientMote[] = [];

  // Textures cache
  private pixelTextures = new Map<string, Texture>();
  private manifestTextures = new Map<string, Texture>();
  private renderOptions: RenderOptions = { useTileSprites: true, islandBaseKey: 'stage01' };
  private unitPacks = new Map<
    string,
    {
      manifest: UnitSkinManifest;
      standee: Texture | null;
      idle: Texture[];
      walk: Texture[];
      attack: Texture[];
      cast: Texture[];
      summon: Texture[];
      hit: Texture[];
      victory: Texture[];
      defeat: Texture[];
    }
  >();

  // Zero-GC reusable unit view caches
  private unitCaches = new Map<string, UnitViewCache>();
  private floatNodes: Text[] = [];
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
      resolution: Math.min(window.devicePixelRatio || 1, 1.75),
      autoDensity: true,
      backgroundColor: SPACE_THEME_TOKENS.palette.voidTop,
      preference: 'webgl',
    });

    this.unitLayer.sortableChildren = true;
    this.nodeGlowGfx.blendMode = 'add';

    this.worldContainer.addChild(
      this.islandBaseLayer,
      this.islandLayer,
      this.tileAnimGfx,
      this.nodeGlowGfx,
      this.tileHighlightGfx,
      this.propLayer,
      this.unitLayer,
      this.fxGfx,
      this.moteGfx,
      this.fxLayer,
    );

    this.app.stage.addChild(this.bgLayer, this.worldContainer, this.tintOverlay);

    this.initStarsAndMotes();

    // AWAIT both unit manifest sprites and Texture-First map PNGs BEFORE first frame renders!
    await Promise.all([
      this.loadUnitManifestTextures(),
      this.preloadManifestTextures(),
    ]);

    this.buildSpaceBackdrop(this.viewW, this.viewH);
  }

  public setRenderOptions(opts: RenderOptions): void {
    this.renderOptions = { ...this.renderOptions, ...opts };
    this.staticIslandBuilt = false;
  }

  public resetIsland(): void {
    this.staticIslandBuilt = false;
  }

  /** Lazily loads FUTURE_STAGE_TILES textures referenced by Stage 02+ tiles */
  public async ensureExtraTilesLoaded(keys: string[]): Promise<void> {
    const missing = [...new Set(keys)].filter(
      (k) => k in FUTURE_STAGE_TILES && !this.manifestTextures.has(`tile:${k}`),
    );
    if (missing.length === 0) return;
    await Promise.all(
      missing.map(async (k) => {
        try {
          const url = FUTURE_STAGE_TILES[k as keyof typeof FUTURE_STAGE_TILES];
          const tex = await Assets.load<Texture>(url);
          this.manifestTextures.set(`tile:${k}`, tex);
        } catch {
          // Fallback to base tile texture if missing
        }
      }),
    );
    this.staticIslandBuilt = false;
  }

  /** Preloads PNG assets from ASSET_MANIFEST; missing files gracefully fall back to procedural rendering. */
  private async preloadManifestTextures(): Promise<void> {
    const entries: Array<[string, string]> = [
      ['bg:space', ASSET_MANIFEST.background.spaceSkyCore],
      ...Object.entries(ASSET_MANIFEST.tiles).map(([k, v]): [string, string] => [`tile:${k}`, v]),
      ...Object.entries(ASSET_MANIFEST.islandBackdrop).map(([k, v]): [string, string] => [`island:${k}`, v]),
    ];

    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url, { method: 'HEAD' });
          if (!res.ok) return;
          const tex = await Assets.load<Texture>(url);
          this.manifestTextures.set(key, tex);
        } catch {
          // Asset not yet supplied; procedural fallback remains active
        }
      }),
    );

    this.hasTileTextures = Array.from(this.manifestTextures.keys()).some((k) => k.startsWith('tile:'));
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

  /** Preloads every registered unit's default skin from public/assets/units/ */
  private async loadUnitManifestTextures(): Promise<void> {
    const entries = Object.entries(UNIT_ASSET_MANIFEST);
    await Promise.all(
      entries.map(async ([spriteKey, entry]) => {
        const skin = entry.skins[entry.defaultSkin];
        if (!skin) return;
        const pack = {
          manifest: skin,
          standee: null as Texture | null,
          idle: [] as Texture[],
          walk: [] as Texture[],
          attack: [] as Texture[],
          cast: [] as Texture[],
          summon: [] as Texture[],
          hit: [] as Texture[],
          victory: [] as Texture[],
          defeat: [] as Texture[],
        };
        const tasks: Array<Promise<void>> = [];
        tasks.push(
          Assets.load<Texture>(skin.standee)
            .then((t) => {
              pack.standee = t;
            })
            .catch(() => {}),
        );
        for (const actionKey of [
          'idle',
          'walk',
          'attack',
          'cast',
          'summon',
          'hit',
          'victory',
          'defeat',
        ] as const) {
          const spec = skin.sheets[actionKey];
          if (!spec) continue;
          tasks.push(
            Assets.load<Texture>(spec.url)
              .then((t) => {
                pack[actionKey] = this.sliceSheet(t, spec.frames);
              })
              .catch(() => {}),
          );
        }
        await Promise.all(tasks);
        this.unitPacks.set(spriteKey, pack);
      }),
    );
  }

  private initStarsAndMotes(): void {
    this.stars = [];
    let seed = 42;
    const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 90; i++) {
      this.stars.push({
        x: rand(),
        y: rand() * 0.84,
        r: rand() < 0.16 ? 1.8 : 1.0,
        phase: rand() * Math.PI * 2,
        color: rand() < 0.28 ? 0x7dd3fc : rand() < 0.55 ? 0xe9d5ff : 0xf8fafc,
      });
    }

    this.motes = [];
    for (let i = 0; i < 28; i++) {
      this.motes.push({
        x: (rand() - 0.5) * 860,
        y: (rand() - 0.5) * 480,
        vx: (rand() - 0.5) * 12,
        vy: -7 - rand() * 10,
        size: rand() > 0.6 ? 2.4 : 1.6,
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
    this.lastTintKey = '';
    this.buildSpaceBackdrop(this.viewW, this.viewH);
  }

  /** Deep space nebula backdrop: uses Texture-First PNG when provided, else lightweight procedural fallback */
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

    const nebulae = [
      { x: w * 0.16, y: h * 0.2, r: Math.max(w, h) * 0.34, color: p.nebulaViolet, a: 0.45 },
      { x: w * 0.84, y: h * 0.22, r: Math.max(w, h) * 0.28, color: 0x0ea5e9, a: 0.22 },
      { x: w * 0.48, y: h * 0.54, r: Math.max(w, h) * 0.4, color: 0x1e3a8a, a: 0.3 },
    ];
    for (const n of nebulae) {
      const g = new Graphics().circle(n.x, n.y, n.r).fill({ color: n.color, alpha: n.a });
      g.filters = [new BlurFilter({ strength: 38, quality: 1 })];
      this.bgLayer.addChild(g);
    }

    this.ambientStarsGfx = new Graphics();
    this.bgLayer.addChild(this.ambientStarsGfx);
  }

  /** Builds the floating space island using Texture-First PNGs when available, with seamless procedural fallback */
  private buildIslandGeometry(tiles: Tile[]): void {
    this.islandBaseLayer.removeChildren();
    this.islandLayer.removeChildren();
    this.tileSprites.clear();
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
    const usePngs = useTileSprites && this.hasTileTextures;

    // Clean soft elliptical island shadow underneath (no expensive BlurFilter needed on mobile)
    const islandShadow = new Graphics()
      .ellipse(0, 146, 326, 78)
      .fill({ color: 0x040812, alpha: 0.52 })
      .ellipse(0, 144, 342, 86)
      .fill({ color: 0x0ea5e9, alpha: 0.08 });
    this.islandLayer.addChild(islandShadow);

    for (const tile of tiles) {
      const pos = axialToWorld(tile.q, tile.r, tile.height);
      const verts = getHexVertices(pos.x, pos.y);
      const flatPts: number[] = [];
      for (const v of verts) flatPts.push(v.x, v.y);

      if (usePngs) {
        const key = tile.spriteOverride ?? mapTerrainToTextureKey(tile.terrain, tile.nodeOwner);
        const tex =
          this.manifestTextures.get(`tile:${key}`) ??
          this.manifestTextures.get(`tile:${mapTerrainToTextureKey(tile.terrain, tile.nodeOwner)}`) ??
          this.manifestTextures.get('tile:stone');
        if (tex) {
          const spr = new Sprite(tex);
          const anchorY =
            key === 'crystal_violet'
              ? 0.67
              : key === 'star_node'
                ? 0.62
                : key === 'crystal_cyan' || key === 'relic_altar' || key === 'demonic_spires'
                  ? 0.61
                  : key === 'amber_crystals' || key === 'biolum_fungi' || key === 'alien_roots'
                    ? 0.58
                    : key === 'pad_gold' || key === 'pad_cyan' || key === 'power_reactor' || key === 'warp_pad'
                      ? 0.53
                      : 0.51;
          spr.anchor.set(0.5, anchorY);
          spr.position.set(pos.x, pos.y + 4);
          spr.width = 84;
          spr.scale.y = spr.scale.x;
          this.islandLayer.addChild(spr);
          this.tileSprites.set(coordKey(tile.q, tile.r), spr);
          continue;
        }
      }

      const baseDepth = (tile.height + 1.35) * HEIGHT_STEP + 20;
      const cliff = new Graphics()
        .poly([verts[0].x, verts[0].y, verts[1].x, verts[1].y, verts[1].x, verts[1].y + baseDepth, verts[0].x, verts[0].y + baseDepth])
        .fill(p.tileCliffDark)
        .poly([verts[1].x, verts[1].y, verts[2].x, verts[2].y, verts[2].x, verts[2].y + baseDepth, verts[1].x, verts[1].y + baseDepth])
        .fill(p.tileCliffMid)
        .poly([verts[2].x, verts[2].y, verts[3].x, verts[3].y, verts[3].x, verts[3].y + baseDepth, verts[2].x, verts[2].y + baseDepth])
        .fill(p.tileCliffMid);
      this.islandLayer.addChild(cliff);

      const hi = tile.decorSeed % 2 === 0;
      const topColor =
        tile.terrain === 'grass' ? (hi ? p.grassMossHi : p.grassMoss)
        : tile.terrain === 'bridge' ? (hi ? p.bridgeDeckHi : p.bridgeDeck)
        : tile.terrain === 'water' ? (hi ? p.waterHi : p.waterTop)
        : tile.terrain === 'shrine' ? p.shrineTop
        : tile.terrain === 'cliff' ? p.cliffTop
        : hi ? p.tileBaseHi : p.tileBase;

      const top = new Graphics()
        .poly(flatPts)
        .fill(topColor)
        .stroke({ width: 1.4, color: p.tileEdge, alpha: 0.72 });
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

    // 1. Subtle parallax on Texture-First space backdrop + lightweight twinkling stars
    if (this.bgSprite) {
      this.bgSprite.position.set(
        this.viewW * 0.5 + state.camX * 0.08,
        this.viewH * 0.5 + state.camY * 0.06,
      );
    }
    this.ambientStarsGfx.clear();
    for (const st of this.stars) {
      const a = 0.28 + 0.65 * (0.5 + 0.5 * Math.sin(clock * 2.0 + st.phase));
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
    this.nodeGlowGfx.clear();
    this.tileHighlightGfx.clear();

    const pulse = 0.5 + 0.5 * Math.sin(clock * 3.8);
    const rangePulse = 0.2 + 0.11 * Math.sin(clock * 4.4);

    if (!this.hasTileTextures) {
      this.propLayer.removeChildren();
    }

    const drawTacticalHex = (
      cx: number,
      cy: number,
      fillCol: number,
      fillAlpha: number,
      rimCol: number,
      rimAlpha: number,
      showDot = false,
    ) => {
      // Slightly inset so neighboring highlights never collide into messy double borders
      const insetVerts = getHexVertices(cx, cy, HEX_RADIUS_X - 4.2, HEX_RADIUS_Y - 2.5);
      const pts: number[] = [];
      for (const v of insetVerts) pts.push(v.x, v.y);
      this.tileHighlightGfx
        .poly(pts)
        .fill({ color: fillCol, alpha: fillAlpha })
        // Dark contrast backing makes borders crisp even over bright cyan crystals & pads
        .stroke({ width: 3.4, color: 0x050b16, alpha: 0.52 })
        .poly(pts)
        .stroke({ width: 1.8, color: rimCol, alpha: rimAlpha });
      if (showDot) {
        this.tileHighlightGfx
          .circle(cx, cy, 2.6)
          .fill({ color: rimCol, alpha: 0.72 })
          .stroke({ width: 1.2, color: 0x050b16, alpha: 0.5 });
      }
    };

    const dimUnreachable =
      state.showPlayerOverlays &&
      state.actionMode === 'move' &&
      state.reachable.size > 0;
    const selectedKey = state.selectedUnit
      ? coordKey(state.selectedUnit.q, state.selectedUnit.r)
      : null;

    for (const tile of state.sortedTiles) {
      const key = coordKey(tile.q, tile.r);
      const pos = axialToWorld(tile.q, tile.r, tile.height);

      if (tile.terrain === 'water' && !this.hasTileTextures) {
        const wave = Math.sin(clock * 2.5 + tile.q * 0.9) * 3.5;
        this.tileAnimGfx
          .rect(pos.x - 16 + wave, pos.y - 4, 15, 2)
          .rect(pos.x + 2 - wave, pos.y + 4, 12, 2)
          .fill({ color: 0x7dd3fc, alpha: 0.45 });
      }

      const tileSpr = this.tileSprites.get(key);
      let isLit = true;

      if (state.summonTiles.has(key)) {
        drawTacticalHex(pos.x, pos.y, 0xd97706, rangePulse + 0.14, 0xfef08a, 0.94, true);
      } else if (state.actionMode === 'heal' && state.healTargets.has(key)) {
        drawTacticalHex(pos.x, pos.y, 0x16a34a, rangePulse + 0.12, 0x86efac, 0.92, true);
      } else if ((state.actionMode === 'attack' || state.actionMode === 'move') && state.attackTargets.has(key)) {
        drawTacticalHex(pos.x, pos.y, 0xe11d48, rangePulse + 0.16, 0xfda4af, 0.96, false);
      } else if (state.actionMode === 'move' && state.reachable.has(key)) {
        drawTacticalHex(pos.x, pos.y, 0x0284c7, 0.22 + 0.08 * Math.sin(clock * 3.6), 0xbae6fd, 0.9, true);
      } else if (dimUnreachable && key !== selectedKey) {
        isLit = false;
      }

      if (tile.terrain === 'shrine') {
        const nodeGlow =
          tile.nodeOwner === 'player'
            ? 0x22c55e // Player: vivid green
            : tile.nodeOwner === 'enemy'
              ? 0xef4444 // Enemy: vivid red
              : 0xfacc15; // Uncaptured: vivid yellow
        const nodeCore =
          tile.nodeOwner === 'player'
            ? 0xa7f3d0
            : tile.nodeOwner === 'enemy'
              ? 0xfecaca
              : 0xfef9c3;

        const breath = 0.5 + 0.5 * Math.sin(clock * 3.4 + tile.decorSeed * 0.35);
        const dimMul = isLit ? 1 : 0.78;
        const g = this.nodeGlowGfx;

        // 1. Wide soft hexagonal ground halo + glowing hex rim (fits tile shape, NO hard circle ring)
        const outerHex = getHexVertices(pos.x, pos.y, HEX_RADIUS_X + 6, HEX_RADIUS_Y + 4);
        const oPts: number[] = [];
        for (const v of outerHex) oPts.push(v.x, v.y);
        const rimHex = getHexVertices(pos.x, pos.y, HEX_RADIUS_X - 1.5, HEX_RADIUS_Y - 1.0);
        const rPts: number[] = [];
        for (const v of rimHex) rPts.push(v.x, v.y);
        g.poly(oPts)
          .fill({ color: nodeGlow, alpha: (0.16 + breath * 0.14) * dimMul })
          .poly(rPts)
          .fill({ color: nodeGlow, alpha: (0.2 + breath * 0.16) * dimMul })
          .stroke({ width: 5.5, color: nodeGlow, alpha: (0.34 + breath * 0.24) * dimMul })
          .poly(rPts)
          .stroke({ width: 2.2, color: nodeCore, alpha: (0.68 + breath * 0.3) * dimMul });

        // 2. Intense additive central star pool
        g.ellipse(pos.x, pos.y - 2, 26 + breath * 5, 13 + breath * 2.5)
          .fill({ color: nodeGlow, alpha: (0.36 + breath * 0.2) * dimMul })
          .ellipse(pos.x, pos.y - 2, 13 + breath * 2.5, 6.5 + breath * 1.2)
          .fill({ color: nodeCore, alpha: (0.58 + breath * 0.28) * dimMul })
          .ellipse(pos.x, pos.y - 2, 5.5 + breath * 1, 2.8 + breath * 0.5)
          .fill({ color: 0xffffff, alpha: (0.75 + breath * 0.22) * dimMul });

        // 3. Tall, bright multi-layered rising light beacon
        const beamH = 82 + breath * 22;
        g.poly([pos.x - 20, pos.y - 2, pos.x + 20, pos.y - 2, pos.x + 9, pos.y - beamH, pos.x - 9, pos.y - beamH])
          .fill({ color: nodeGlow, alpha: (0.2 + breath * 0.12) * dimMul })
          .poly([pos.x - 10, pos.y - 2, pos.x + 10, pos.y - 2, pos.x + 4, pos.y - beamH * 0.94, pos.x - 4, pos.y - beamH * 0.94])
          .fill({ color: nodeGlow, alpha: (0.32 + breath * 0.16) * dimMul })
          .poly([pos.x - 4, pos.y - 2, pos.x + 4, pos.y - 2, pos.x + 1.2, pos.y - beamH * 0.88, pos.x - 1.2, pos.y - beamH * 0.88])
          .fill({ color: 0xffffff, alpha: (0.48 + breath * 0.24) * dimMul });

        // 4. Floating bobbing diamond crystal sigil above pedestal
        const sigY = pos.y - 38 - breath * 7;
        g.circle(pos.x, sigY, 13 + breath * 4)
          .fill({ color: nodeGlow, alpha: (0.28 + breath * 0.18) * dimMul })
          .poly([pos.x, sigY - 9, pos.x + 5.5, sigY, pos.x, sigY + 9, pos.x - 5.5, sigY])
          .fill({ color: nodeCore, alpha: (0.85 + breath * 0.15) * dimMul })
          .poly([pos.x, sigY - 4.5, pos.x + 2.6, sigY, pos.x, sigY + 4.5, pos.x - 2.6, sigY])
          .fill({ color: 0xffffff, alpha: 0.95 * dimMul });

        // 5. Four rising energy sparks inside the beacon
        for (let i = 0; i < 4; i++) {
          const phase = (clock * 0.62 + tile.decorSeed * 0.17 + i * 0.25) % 1;
          const sy = pos.y - 4 - phase * 76;
          const sx = pos.x + Math.sin(clock * 3.1 + i * 1.9 + tile.decorSeed) * 10;
          const sa = Math.sin(phase * Math.PI) * 0.95 * dimMul;
          g.circle(sx, sy, 3.0)
            .fill({ color: nodeGlow, alpha: sa * 0.72 })
            .circle(sx, sy, 1.3)
            .fill({ color: 0xffffff, alpha: sa });
        }
      }

      if (tileSpr) {
        let targetTint = isLit ? 0xffffff : 0x3f495e;
        if (tile.terrain === 'shrine') {
          if (tile.nodeOwner === 'player') {
            targetTint = isLit ? 0x7dffa8 : 0x3e9162; // Player owned: vivid green
          } else if (tile.nodeOwner === 'enemy') {
            targetTint = isLit ? 0xff8787 : 0x914242; // Enemy owned: vivid red
          } else {
            targetTint = isLit ? 0xffe875 : 0x998434; // Uncaptured: vivid yellow
          }
        }
        if (tileSpr.tint !== targetTint) tileSpr.tint = targetTint;
      }

      if (state.hoveredKey === key && state.showPlayerOverlays) {
        const inner = getHexVertices(pos.x, pos.y, HEX_RADIUS_X - 2.6, HEX_RADIUS_Y - 1.6);
        const iPts: number[] = [];
        for (const v of inner) iPts.push(v.x, v.y);
        this.tileHighlightGfx
          .poly(iPts)
          .stroke({ width: 4.0, color: 0x050b16, alpha: 0.5 })
          .poly(iPts)
          .stroke({ width: 2.2, color: 0xfef08a, alpha: 0.98 });
      }
    }

    // 4. Units (zero per-frame object allocation!)
    this.syncUnitsCached(state);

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

    this.syncFloatingTexts(state.floatingTexts);

    // 6. Ambient drifting stardust motes
    this.moteGfx.clear();
    for (const m of this.motes) {
      m.x += m.vx * 0.016;
      m.y += m.vy * 0.016;
      if (m.y < -260) m.y = 260;
      if (m.x > 440) m.x = -440;
      if (m.x < -440) m.x = 440;
      const a = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(clock * 2.4 + m.phase));
      this.moteGfx.circle(m.x, m.y, m.size).fill({ color: m.color, alpha: a });
    }

    // 7. Time-of-day atmospheric glaze (redrawn only when timeOfDay changes)
    if (this.lastTintKey !== state.timeOfDay) {
      this.lastTintKey = state.timeOfDay;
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
    }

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
      if (node.text !== ft.text) node.text = ft.text;
      if (node.style.fill !== ft.color) node.style.fill = ft.color;
      node.alpha = Math.max(0, Math.min(1, (ft.life / ft.maxLife) * 1.3));
      node.position.set(ft.x, ft.y);
    }
  }

  private createUnitCache(u: Unit): UnitViewCache {
    const holder = new Container();
    const baseGfx = new Graphics();
    const orbsGfx = u.spriteKey === 'player_commander' ? new Graphics() : null;
    const spr = new Sprite(Texture.EMPTY);
    spr.anchor.set(0.5, 1);
    const barGfx = new Graphics();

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

    const crownText = u.isCommander
      ? new Text({
          text: u.faction === 'player' ? '👑 主將' : '☠ 目標',
          style: {
            fontFamily: '"Noto Sans TC", sans-serif',
            fontSize: 11,
            fontWeight: '900',
            fill: u.faction === 'player' ? 0xfef08a : 0xfda4af,
            stroke: { color: 0x091124, width: 3 },
          },
        })
      : null;
    if (crownText) crownText.anchor.set(0.5, 1);

    const counterText = new Text({
      text: '',
      style: {
        fontFamily: '"Noto Sans TC", sans-serif',
        fontSize: 11,
        fontWeight: '900',
        fill: 0xfef08a,
        stroke: { color: 0x091124, width: 3 },
      },
    });
    counterText.anchor.set(0.5, 1);
    counterText.visible = false;

    const activeArrowGfx = new Graphics();
    activeArrowGfx.visible = false;

    holder.addChild(baseGfx);
    if (orbsGfx) holder.addChild(orbsGfx);
    holder.addChild(spr, barGfx, elLabel);
    if (crownText) holder.addChild(crownText);
    holder.addChild(counterText, activeArrowGfx);

    this.unitLayer.addChild(holder);

    const cache: UnitViewCache = {
      holder,
      baseGfx,
      orbsGfx,
      spr,
      barGfx,
      elLabel,
      crownText,
      counterText,
      activeArrowGfx,
      lastHpRatio: -1,
      lastBarY: 0,
      lastRingState: '',
      lastCounterStr: '',
      lastArrowFaction: '',
      lastSpineRef: null,
    };
    this.unitCaches.set(u.uid, cache);
    return cache;
  }

  /** Zero-allocation cached unit sync — locks mobile & desktop WebGL at silky 60 FPS! */
  private syncUnitsCached(state: RenderFrameState): void {
    const aliveIds = new Set(state.units.filter((u) => u.hp > 0).map((u) => u.uid));
    for (const [id, cache] of this.unitCaches) {
      if (!aliveIds.has(id)) {
        this.unitLayer.removeChild(cache.holder);
        cache.holder.destroy({ children: true });
        this.unitCaches.delete(id);
      }
    }

    const tileMap = new Map<string, Tile>();
    for (const t of state.sortedTiles) tileMap.set(coordKey(t.q, t.r), t);

    for (const u of state.units) {
      if (u.hp <= 0) continue;
      const cache = this.unitCaches.get(u.uid) ?? this.createUnitCache(u);
      const { holder, baseGfx, orbsGfx, spr, barGfx, elLabel, crownText, counterText } = cache;

      const tile = tileMap.get(coordKey(u.q, u.r));
      const basePos =
        u.visX !== undefined && u.visY !== undefined
          ? { x: u.visX, y: u.visY }
          : axialToWorld(u.q, u.r, tile?.height ?? 1);

      holder.position.set(basePos.x + u.animOffsetX, basePos.y + u.animOffsetY);
      holder.zIndex = u.visX !== undefined ? 9999 : u.r * 100 + u.q + 10;

      const elTok = SPACE_THEME_TOKENS.elements[toTokenElement(u.element)];
      const isSelected = state.selectedUnit?.uid === u.uid;
      const ringKey = `${isSelected ? 1 : 0}_${u.isCommander ? 1 : 0}_${u.element}`;
      if (cache.lastRingState !== ringKey) {
        cache.lastRingState = ringKey;
        baseGfx.clear();
        baseGfx
          .ellipse(0, 3, 20, 9)
          .fill({ color: 0x020617, alpha: 0.54 })
          .ellipse(0, 1, u.isCommander ? 24 : 20, u.isCommander ? 11.5 : 9.5)
          .fill({ color: elTok.primary, alpha: 0.18 })
          .stroke({ width: u.isCommander ? 2.8 : 2.2, color: elTok.primary, alpha: 0.95 });
        if (u.isCommander) {
          baseGfx.ellipse(0, 1, 29, 14).stroke({
            width: 1.6,
            color: u.faction === 'player' ? 0xfef08a : 0xfb7185,
            alpha: 0.78,
          });
        }
        if (isSelected) {
          baseGfx.ellipse(0, 1, 27, 13).stroke({ width: 3, color: 0xfef08a, alpha: 1 });
        }
      }

      // Orbiting 5 Five Elements orbs for Commander 陸離
      const isRefCommander = u.spriteKey === 'player_commander';
      if (orbsGfx) {
        if (!u.acted) {
          orbsGfx.visible = true;
          orbsGfx.clear();
          const orbColors = [0xfacc15, 0x22c55e, 0x38bdf8, 0xf97316, 0xc084fc];
          const orbAngles = [-2.68, -2.12, -1.57, -1.02, -0.46];
          for (let i = 0; i < 5; i++) {
            const ang = orbAngles[i] + Math.sin(state.clock * 1.6 + i * 0.9) * 0.06;
            const ox = Math.cos(ang) * 44;
            const oy = -68 + Math.sin(ang) * 32 + Math.sin(state.clock * 3.1 + i * 1.2) * 2.0;
            orbsGfx
              .circle(ox, oy, 5.6)
              .fill({ color: orbColors[i], alpha: 0.28 })
              .circle(ox, oy, 2.8)
              .fill({ color: orbColors[i], alpha: 0.95 })
              .circle(ox - 0.7, oy - 0.7, 1.0)
              .fill({ color: 0xffffff, alpha: 1 });
          }
        } else {
          orbsGfx.visible = false;
        }
      }

      const bob = u.acted ? 0 : Math.sin(state.clock * 4.2 + u.bobPhase) * 1.6;
      let barAnchorY = -58;

      const spineView = state.spineViews.get(u.uid) ?? null;
      if (spineView) {
        spr.visible = false;
        if (cache.lastSpineRef !== spineView) {
          if (cache.lastSpineRef) holder.removeChild(cache.lastSpineRef);
          holder.addChildAt(spineView, orbsGfx ? 2 : 1);
          cache.lastSpineRef = spineView;
        }
        spineView.scale.x = Math.abs(spineView.scale.x) * u.facing;
        spineView.position.set(0, bob);
        barAnchorY = -102;
      } else if (UNIT_ASSET_MANIFEST[u.spriteKey]) {
        // NEVER flash the old crude pixel sprite for any unit registered in UNIT_ASSET_MANIFEST!
        const pack = this.unitPacks.get(u.spriteKey);
        if (pack) {
          let tex: Texture | null = pack.standee;
          let sh = pack.manifest.displayHeight * u.spawnScale;
          let extraBob = 0;
          const anim = state.unitAnimTimers.get(u.uid);

          if (state.phase === 'victory' && pack.victory.length > 0) {
            tex = pack.victory[Math.floor(state.clock * 2.2) % pack.victory.length];
            sh = (pack.manifest.sheets.victory?.height ?? pack.manifest.displayHeight) * u.spawnScale;
          } else if (state.phase === 'defeat' && pack.defeat.length > 0) {
            tex = pack.defeat[Math.min(pack.defeat.length - 1, Math.floor(state.clock * 1.4))];
            sh = (pack.manifest.sheets.defeat?.height ?? pack.manifest.displayHeight) * u.spawnScale;
          } else if (
            (isRefCommander && state.commanderHitTimer >= 0 && pack.hit.length > 0) ||
            (anim?.type === 'hit' && pack.hit.length > 0)
          ) {
            const p =
              anim?.type === 'hit'
                ? Math.min(0.999, anim.timer / anim.duration)
                : Math.min(0.999, state.commanderHitTimer / state.commanderHitDuration);
            tex = pack.hit[Math.floor(p * pack.hit.length)];
            sh = (pack.manifest.sheets.hit?.height ?? pack.manifest.displayHeight) * u.spawnScale;
          } else if (
            (isRefCommander && state.commanderSummonTimer >= 0 && pack.summon.length > 0) ||
            (anim?.type === 'summon' && pack.summon.length > 0)
          ) {
            const p =
              anim?.type === 'summon'
                ? Math.min(0.999, anim.timer / anim.duration)
                : Math.min(0.999, state.commanderSummonTimer / state.commanderSummonDuration);
            tex = pack.summon[Math.floor(p * pack.summon.length)];
            sh = (pack.manifest.sheets.summon?.height ?? pack.manifest.displayHeight) * u.spawnScale;
          } else if (anim?.type === 'attack' && pack.attack.length > 0) {
            const p = Math.min(0.999, anim.timer / anim.duration);
            tex = pack.attack[Math.floor(p * pack.attack.length)];
            sh = (pack.manifest.sheets.attack?.height ?? pack.manifest.displayHeight) * u.spawnScale;
          } else if (
            (isRefCommander && state.commanderCastTimer >= 0 && pack.cast.length > 0) ||
            (anim?.type === 'cast' && pack.cast.length > 0)
          ) {
            const p =
              anim?.type === 'cast'
                ? Math.min(0.999, anim.timer / anim.duration)
                : Math.min(0.999, state.commanderCastTimer / state.commanderCastDuration);
            tex = pack.cast[Math.floor(p * pack.cast.length)];
            sh = (pack.manifest.sheets.cast?.height ?? pack.manifest.displayHeight) * u.spawnScale;
          } else if (u.visX !== undefined && pack.walk.length > 0) {
            tex = pack.walk[Math.floor(state.clock * 9.5) % pack.walk.length];
            sh = (pack.manifest.sheets.walk?.height ?? pack.manifest.displayHeight) * u.spawnScale;
          } else if (pack.idle.length > 0) {
            tex = pack.idle[Math.floor(state.clock * 2.6) % pack.idle.length];
            extraBob = Math.sin(state.clock * 2.4 + u.bobPhase) * 1.2;
          } else {
            extraBob = u.acted ? 0 : Math.sin(state.clock * 2.4 + u.bobPhase) * 1.3;
          }

          if (tex) {
            spr.visible = true;
            if (spr.texture !== tex) spr.texture = tex;
            spr.height = sh;
            spr.width = sh * (tex.width / tex.height);
            spr.position.set(0, (pack.manifest.footOffsetY ?? 7) + extraBob);
            spr.scale.x = Math.abs(spr.scale.x) * u.facing;
            // Always keep HD heroes 100% solid opaque; show acted state via cool tint instead of ghostly transparency!
            spr.alpha = 1;
            spr.tint =
              u.hitFlash > 0
                ? 0xffbbbb
                : u.acted && u.faction === 'player' && state.phase === 'player'
                  ? 0xd6e0ea
                  : 0xffffff;
            barAnchorY = -sh - 2;
          } else {
            spr.visible = false;
          }
        } else {
          spr.visible = false;
        }
      } else {
        const tex = this.getPixelTexture(u.spriteKey);
        const scale = (u.isCommander ? 2.85 : 2.55) * u.spawnScale;
        spr.visible = true;
        if (spr.texture !== tex) spr.texture = tex;
        spr.width = tex.width * scale;
        spr.height = tex.height * scale;
        spr.position.set(0, 6 + bob);
        spr.scale.x = Math.abs(spr.scale.x) * u.facing;
        spr.alpha = u.acted && u.faction === 'player' ? 0.7 : 1;
        spr.tint = u.hitFlash > 0 ? 0xffbbbb : 0xffffff;
        barAnchorY = -tex.height * scale - 4;
      }

      const ratio = Math.max(0, Math.min(1, u.hp / u.maxHp));
      const barW = 42;
      const barH = 6;
      const bx = -barW / 2 + 6;
      const by = Math.round(barAnchorY);

      if (Math.abs(cache.lastHpRatio - ratio) > 0.001 || cache.lastBarY !== by) {
        cache.lastHpRatio = ratio;
        cache.lastBarY = by;
        barGfx.clear();
        barGfx
          .rect(bx - 1, by - 1, barW + 2, barH + 2)
          .fill(SPACE_THEME_TOKENS.palette.hpTrack)
          .rect(bx, by, barW * ratio, barH)
          .fill(u.faction === 'player' ? SPACE_THEME_TOKENS.palette.hpFill : SPACE_THEME_TOKENS.palette.hpEnemy)
          .circle(bx - 9, by + 3, 9.5)
          .fill(0x091124)
          .circle(bx - 9, by + 3, 8)
          .fill(elTok.primary);
        elLabel.position.set(bx - 9, by + 3.2);
        if (crownText) crownText.position.set(0, by - 4);
      }

      let cStr = '';
      let cColor = 0xfef08a;
      if (state.selectedUnit && state.selectedUnit.faction === 'player' && u.faction === 'enemy' && state.showPlayerOverlays) {
        const rel = getElementRelation(state.selectedUnit.element, u.element);
        if (rel.relation === 'counter') {
          cStr = '▲ 克!';
          cColor = 0xfef08a;
        } else if (rel.relation === 'weak') {
          cStr = '▼ 危';
          cColor = 0x94a3b8;
        }
      }
      if (cache.lastCounterStr !== cStr) {
        cache.lastCounterStr = cStr;
        if (cStr) {
          counterText.visible = true;
          counterText.text = cStr;
          counterText.style.fill = cColor;
        } else {
          counterText.visible = false;
        }
      }
      if (counterText.visible) {
        const iy = by - (u.isCommander ? 20 : 8) + Math.sin(state.clock * 6) * 1.8;
        counterText.position.set(0, iy);
      }

      const isActiveActor =
        state.activeUnitId === u.uid &&
        state.phase !== 'victory' &&
        state.phase !== 'defeat';
      const { activeArrowGfx } = cache;
      if (isActiveActor) {
        if (cache.lastArrowFaction !== u.faction) {
          cache.lastArrowFaction = u.faction;
          const isPlayer = u.faction === 'player';
          const cyanCol = isPlayer ? 0x38bdf8 : 0xf43f5e;
          const brightCol = isPlayer ? 0x7dd3fc : 0xfda4af;
          const midCol = isPlayer ? 0xfde047 : 0xfb923c;
          const beamCol = isPlayer ? 0x5eead4 : 0xf43f5e;

          const drawChevron = (cy: number, halfW: number, depth: number, thick: number, fillCol: number, strokeCol: number) => {
            activeArrowGfx
              .poly([
                -halfW, cy - depth,
                0, cy,
                halfW, cy - depth,
                halfW - thick * 0.72, cy - depth - thick * 0.58,
                0, cy - thick * 1.15,
                -(halfW - thick * 0.72), cy - depth - thick * 0.58,
              ])
              .fill({ color: fillCol, alpha: 0.94 })
              .stroke({ color: strokeCol, width: 1.4, alpha: 0.98 });
          };

          activeArrowGfx.clear();
          // Translucent holographic downward projection cone
          activeArrowGfx
            .poly([-15, -30, 15, -30, 9, 8, -9, 8])
            .fill({ color: beamCol, alpha: 0.14 })
            .poly([-12, -26, 12, -26, 6, 6, -6, 6])
            .fill({ color: brightCol, alpha: 0.12 });

          // Soft ambient glow behind the triple chevrons
          activeArrowGfx.ellipse(0, -14, 18, 17).fill({ color: cyanCol, alpha: 0.18 });

          // Top chevron (cyan / rose)
          drawChevron(-18, 12, 11, 4.6, cyanCol, 0xe0f2fe);
          // Middle chevron (gold / amber accent!)
          drawChevron(-9, 13.5, 11.5, 4.8, midCol, 0xfef9c3);
          // Bottom leading chevron (bright glowing tip)
          drawChevron(1, 15, 12.5, 5.2, brightCol, 0xffffff);
        }
        activeArrowGfx.visible = true;
        const bounce = Math.sin(state.clock * 5.8) * 4.2;
        const topOffset =
          (u.isCommander ? 30 : 16) + (counterText.visible ? 16 : 0);
        activeArrowGfx.position.set(0, by - topOffset + bounce);
        activeArrowGfx.alpha = 0.88 + 0.12 * Math.sin(state.clock * 7.5);
        const pulseScale = 0.96 + Math.sin(state.clock * 5.8) * 0.06;
        activeArrowGfx.scale.set(pulseScale);
        holder.zIndex = Math.max(holder.zIndex, u.r * 100 + u.q + 15);
      } else {
        activeArrowGfx.visible = false;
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
    beam.filters = [new BlurFilter({ strength: 4, quality: 1 })];
    this.fxLayer.addChild(beam);
    this.activeBeams.push({ g: beam, alpha: 1 });
  }

  public destroy(): void {
    this.app?.destroy(false);
  }
}
