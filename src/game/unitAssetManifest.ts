export interface UnitSheetSpec {
  /** Relative path under public/ so GitHub Pages subpath (/hatactic/) works seamlessly */
  url: string;
  /** Number of horizontal equal-width frames in the sprite sheet */
  frames: number;
  /** Optional display height override for this specific animation */
  height?: number;
}

export interface UnitSkinManifest {
  /** Portrait URL for Unit Card & Summon Modal */
  portrait: string;
  /** Base high-res standing sprite used as idle fallback */
  standee: string;
  /** Target rendered height in world px (default ~98–104 for human-sized heroes) */
  displayHeight: number;
  /** Vertical foot offset so boots rest cleanly on the hex center */
  footOffsetY?: number;
  /** Optional animation sprite sheets */
  sheets: {
    idle?: UnitSheetSpec;
    walk?: UnitSheetSpec;
    attack?: UnitSheetSpec;
    cast?: UnitSheetSpec;
    summon?: UnitSheetSpec;
    hit?: UnitSheetSpec;
    victory?: UnitSheetSpec;
    defeat?: UnitSheetSpec;
  };
}

export interface UnitAssetEntry {
  defaultSkin: string;
  skins: Record<string, UnitSkinManifest>;
}

/**
 * Central Unit & Skin Asset Registry.
 * To add a new hero or skin:
 *   1. Place PNG/JPG files in `public/assets/units/<spriteKey>/<skinId>/`
 *   2. Register an entry below — no renderer edits required!
 */
export const UNIT_ASSET_MANIFEST: Record<string, UnitAssetEntry> = {
  player_commander: {
    defaultSkin: 'default',
    skins: {
      default: {
        portrait: './assets/units/player_commander/default/hero.jpg',
        standee: './assets/units/player_commander/default/standee.png',
        displayHeight: 104,
        footOffsetY: 8,
        sheets: {
          // Disabled old 117x220 idle.png so the new crisp 184x450 HD standee.png is displayed at idle!
          walk: { url: './assets/units/player_commander/default/walk.png', frames: 4 },
          attack: { url: './assets/units/player_commander/default/attack.png', frames: 6, height: 108 },
          cast: { url: './assets/units/player_commander/default/cast.png', frames: 6, height: 108 },
          summon: { url: './assets/units/player_commander/default/summon.png', frames: 4, height: 112 },
          hit: { url: './assets/units/player_commander/default/hit.png', frames: 4 },
          victory: { url: './assets/units/player_commander/default/victory.png', frames: 2 },
          defeat: { url: './assets/units/player_commander/default/defeat.png', frames: 2, height: 88 },
        },
      },
    },
  },
  player_metal: {
    defaultSkin: 'default',
    skins: {
      default: {
        portrait: './assets/units/player_metal/default/hero.jpg',
        standee: './assets/units/player_metal/default/standee.png',
        displayHeight: 96,
        footOffsetY: 7,
        sheets: {
          walk: { url: './assets/units/player_metal/default/walk.png', frames: 4 },
          attack: { url: './assets/units/player_metal/default/attack.png', frames: 4, height: 100 },
        },
      },
    },
  },
  player_wood: {
    defaultSkin: 'default',
    skins: {
      default: {
        portrait: './assets/units/player_wood/default/hero.jpg',
        standee: './assets/units/player_wood/default/standee.png',
        displayHeight: 96,
        footOffsetY: 7,
        sheets: {
          walk: { url: './assets/units/player_wood/default/walk.png', frames: 4 },
          attack: { url: './assets/units/player_wood/default/attack.png', frames: 4, height: 98 },
        },
      },
    },
  },
  player_water: {
    defaultSkin: 'default',
    skins: {
      default: {
        portrait: './assets/units/player_water/default/hero.jpg',
        standee: './assets/units/player_water/default/standee.png',
        displayHeight: 96,
        footOffsetY: 7,
        sheets: {
          walk: { url: './assets/units/player_water/default/walk.png', frames: 4 },
          attack: { url: './assets/units/player_water/default/attack.png', frames: 4, height: 98 },
        },
      },
    },
  },
  player_fire: {
    defaultSkin: 'default',
    skins: {
      default: {
        portrait: './assets/units/player_fire/default/hero.jpg',
        standee: './assets/units/player_fire/default/standee.png',
        displayHeight: 96,
        footOffsetY: 7,
        sheets: {
          walk: { url: './assets/units/player_fire/default/walk.png', frames: 4 },
          attack: { url: './assets/units/player_fire/default/attack.png', frames: 4, height: 100 },
        },
      },
    },
  },
  player_earth: {
    defaultSkin: 'default',
    skins: {
      default: {
        portrait: './assets/units/player_earth/default/hero.jpg',
        standee: './assets/units/player_earth/default/standee.png',
        displayHeight: 102,
        footOffsetY: 8,
        sheets: {
          walk: { url: './assets/units/player_earth/default/walk.png', frames: 4 },
          attack: { url: './assets/units/player_earth/default/attack.png', frames: 4, height: 104 },
        },
      },
    },
  },
};

export function getUnitSkinManifest(spriteKey: string, skinId?: string): UnitSkinManifest | null {
  const entry = UNIT_ASSET_MANIFEST[spriteKey];
  if (!entry) return null;
  return entry.skins[skinId ?? entry.defaultSkin] ?? entry.skins[entry.defaultSkin] ?? null;
}

export function getUnitPortraitUrl(spriteKey: string, skinId?: string): string | null {
  return getUnitSkinManifest(spriteKey, skinId)?.portrait ?? null;
}
