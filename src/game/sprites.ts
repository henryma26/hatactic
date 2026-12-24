/**
 * Upgraded 20x20 HD Pixel Art sprite sheet generator.
 * Stronger silhouettes, brighter rim-lit armor/robes, oversized weapons,
 * and clear human vs. beast/demon/mech visual separation.
 */

interface SpriteDef {
  rows: string[];
  palette: Record<string, string>;
}

const OUTLINE = '#0c1118';

const SPRITES: Record<string, SpriteDef> = {
  // === PLAYER: 星拓指揮官・陸離 (Based on user reference: silver hair, navy/gold/cyan coat, ivory vest, baton) ===
  player_commander: {
    rows: [
      '........oHHHHoo.........',
      '.......oHWWWWWHo........',
      '......oHWWLLWWWHo.......',
      '......oHLLWWLLWHo.......',
      '.......oLSSSSSLo........',
      '.......oSSeSSeSo........',
      '........oSSSSSo.........',
      '......oGGNNcNNGGo.......',
      '....oPPoGNgWWgNNoo......',
      '...oPPoGNgWBBWgNNNo.....',
      '...oNoGNNgWBBWgNNcNo....',
      '..oKo.oNNgWWWWgNNKo.....',
      '.oco..oNNgBBBBgNNNo.ogo.',
      '......oNcgWWWWgNcNooCWo.',
      '.....oNcgNW..WNgcNo.ogo.',
      '.....oNgNNo..oNNgNo..o..',
      '....oNgNNo....oNNgNo....',
      '....oNgNo.oDDoo.oNgNo...',
      '....oGGo..oDDDo..oGGo...',
      '.....oo...oD.Do...oo....',
      '..........oB.Bo.........',
      '.........oBc.cBo........',
      '.........oBB.BBo........',
      '.........ooo.ooo........'
    ],
    palette: {
      o: OUTLINE,
      H: '#9aa8b8',
      W: '#f4f7fb',
      L: '#cbd5e1',
      S: '#f4c9a8',
      e: '#334155',
      N: '#1e2e4a',
      P: '#64748b',
      G: '#b88c3a',
      g: '#ecc56a',
      B: '#6e492e',
      c: '#38e8ff',
      C: '#a5f3fc',
      K: '#1f2937',
      D: '#1e293b'
    }
  },

  // === PLAYER: 金・玄甲劍姬 (Gleaming Platinum Blade Knight) ===
  player_metal: {
    rows: [
      '................o...',
      '...............oWo..',
      '..............oWLo..',
      '.............oWLo...',
      '......oooo..oWLo....',
      '.....oLLLLooWLo.....',
      '....oLWWWWLWLo......',
      '....oLSSSSWLo.......',
      '....oLSeSSeLo.......',
      '.....oSSSSoo........',
      '....ooMMMGGMoo......',
      '...oMMWWMMWWMMo.....',
      '...oMMWWGGWWMMo.....',
      '....oMMMMMMMMo......',
      '.....oMM..MMo.......',
      '.....oLL..LLo.......',
      '....oBBB..BBBo......',
      '....oooo..oooo......',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      W: '#ffffff',
      L: '#dbeafe',
      M: '#94a3b8',
      G: '#f5c96b',
      S: '#f7d0b2',
      e: '#1e3a5f',
      B: '#334155'
    }
  },

  // === PLAYER: 木・青嵐箭靈 (Emerald Ranger + Bright Recurve Bow) ===
  player_wood: {
    rows: [
      '......oooooo........',
      '.....oGGGGGGoo..o...',
      '....oGLLLLLLGGo.oBo.',
      '....oGSSSSSSGGo..oWo',
      '....oGSeSSeSGo...oWo',
      '.....oSSSSSSo....oWo',
      '....ooTTTTTToo...oWo',
      '...oTTLLTTLLTTo..oWo',
      '..oTTGGTTTTGGTT..oWo',
      '..oTTTTTTTTTTTo..oWo',
      '...oTTTGGGGTTTo.oBo.',
      '....oTTTTTTTT...o...',
      '.....oLL..LLo.......',
      '.....oGG..GGo.......',
      '....oBBB..BBBo......',
      '....oBBB..BBBo......',
      '....oooo..oooo......',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      G: '#1f8a54',
      L: '#86efac',
      T: '#2ea869',
      S: '#f6d0b1',
      e: '#14532d',
      B: '#a16207',
      W: '#f0fdf4'
    }
  },

  // === PLAYER: 水・瀾汐術士 (Cyan Mystic Mage + Glowing Water Orb Staff) ===
  player_water: {
    rows: [
      '...............oCo..',
      '......oooo....oCWC..',
      '.....oAAAAoo..oCCCo.',
      '....oABBBBBAo..oGo..',
      '....oASSSSSA...oGo..',
      '....oASeSSeA...oGo..',
      '.....oSSSSo....oGo..',
      '....ooBBBBoo...oGo..',
      '...oBBWWWWBBoo.oGo..',
      '...oBBAAAABBBo.oGo..',
      '...oBBWWWWBBBo.oGo..',
      '...oBBBBBBBBBo.oGo..',
      '...oBWWBBWWBBo.oGo..',
      '...oBBBBBBBBBo..o...',
      '....oBB..BBo........',
      '....oBB..BBo........',
      '....ooo..ooo........',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      B: '#0284c7',
      A: '#38bdf8',
      W: '#e0f2fe',
      S: '#f5d2b8',
      e: '#0c4a6e',
      C: '#67e8f9',
      G: '#eab308'
    }
  },

  // === PLAYER: 火・赤霄槍衛 (Blazing Crimson Lancer + Flaming Halberd) ===
  player_fire: {
    rows: [
      '..............oYo...',
      '.............oFFYo..',
      '......ooo...oFFFY...',
      '.....oRRRo...oFFo...',
      '....oRYYYRoo..oGo...',
      '....oRSSSSR...oGo...',
      '....oRSeSSe...oGo...',
      '.....oRRRRo...oGo...',
      '...ooRRRRRRoo.oGo...',
      '..oRRGGYYGGRR.oGo...',
      '..oRRRRRRRRR..oGo...',
      '...oRYYYYYYR..oGo...',
      '....oRR..RRo..oGo...',
      '....oFF..FFo...o....',
      '...oBBB..BBBo.......',
      '...oBBB..BBBo.......',
      '...oooo..oooo.......',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      R: '#dc2626',
      F: '#fb923c',
      Y: '#fde047',
      G: '#f59e0b',
      S: '#f6cca5',
      e: '#450a0a',
      B: '#44281d'
    }
  },

  // === PLAYER: 土・岩岳巨盾 (Amber Citadel Guardian + Huge Tower Shield) ===
  player_earth: {
    rows: [
      '.....oooooo.........',
      '....oDDDDDDo...ooo..',
      '...oDYYYYYYDo.oYYYo.',
      '...oDSSSSSSDo.oGGYo.',
      '...oDSeSSeSDo.oGGYo.',
      '..ooDDDDDDDDoooGGYo.',
      '.oOODDDDDDDDoYYYYYo.',
      '.oOODYYYYYYDoYYYYYo.',
      '.oOODDDDDDDDoGGDGGYo',
      '.oOODDDDDDDDoGGDGGYo',
      '.oOODDDDDDDDoYYYYYo.',
      '..ooDDDDDDDDoooGGYo.',
      '...oDDD..DDDo.oGGYo.',
      '...oDDD..DDDo..ooo..',
      '...oBBB..BBBo.......',
      '...oBBB..BBBo.......',
      '...oooo..oooo.......',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      D: '#b45309',
      O: '#d97706',
      Y: '#fcd34d',
      G: '#92400e',
      S: '#f2c9a0',
      e: '#451a03',
      B: '#573b26'
    }
  },

  // === ENEMY: 異界魔將・骸曜 (Horned Crimson-Obsidian Demon Warlord) ===
  enemy_boss: {
    rows: [
      '..oo..........oo....',
      '.oRRo..oooo..oRRo...',
      '.oRYRoDDDDDDoRYRo...',
      '..oPPRRRRRRRPPo.....',
      '...oDDREEREDDo......',
      '...oDDRRRRRRDo......',
      '..ooDDDDDDDDDoo.....',
      '.oDDPPPPPPPPPDDoo...',
      'oRDDPPRRRRRPPDDDRo..',
      'oRDDPPRYYYRPPDDDRo..',
      'oRDDPPPPPPPPPDDDRo..',
      '.oDDDDDRRRDDDDDDo...',
      '..oDDPP...PPDDo.....',
      '..oDDD.....DDDo.....',
      '..oRRRo...oRRRo.....',
      '..oYYYo...oYYYo.....',
      '..oooo.....oooo.....',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      P: '#581c4f',
      D: '#2a1829',
      R: '#ff4d4f',
      Y: '#ffd166',
      E: '#fff066'
    }
  },

  // === ENEMY: 金・機甲刃犬 (Chrome Razor Hound with Red Visor) ===
  enemy_metal: {
    rows: [
      '....................',
      '....................',
      '.............ooo....',
      '....ooo.....oMMMo...',
      '...oWWMo...oMLLMMo..',
      '..oWMMMLooMMMMMMMMo.',
      '...oMMMMMMMLMMERRRo.',
      '...oMMMMMMMMMMMMMMo.',
      '..oMMMLLWWWWWLLMMMo.',
      '..oMMMLMMMMMMMLMMMo.',
      '..oMMM..MMMMM..MMMo.',
      '..oMMo..oMMMo..oMMo.',
      '..oWWo..oWWWo..oWWo.',
      '..ooo...oooo...oooo.',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      M: '#94a3b8',
      L: '#cbd5e1',
      W: '#f8fafc',
      E: '#ff2a4b',
      R: '#ff7070'
    }
  },

  // === ENEMY: 木・蝕森妖狼 (Feral Jade-Toxic Wolf) ===
  enemy_wood: {
    rows: [
      '....................',
      '.....oo...oo........',
      '....oLLo.oLLo.......',
      '...oGGGGoGGGGo......',
      '...oGGEGEGEGGo......',
      '..oGLLLLLLLLGGo.....',
      '.oGGGGGGGGGGGGGoo...',
      '.oGLLGGGGGGGGGGGLo..',
      'oGGGGGGGGGGGGGGGLLo.',
      'oGG.GGGGGGGGGG..GGo.',
      '.o..oGG..oGGoo..oo..',
      '....oGG..oGGo.......',
      '....oLL..oLLo.......',
      '....ooo..oooo.......',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      G: '#15803d',
      L: '#4ade80',
      E: '#fef08a'
    }
  },

  // === ENEMY: 水・深淵魅魔 (Abyssal Electric-Blue Siren) ===
  enemy_water: {
    rows: [
      '...oo...oo...oo.....',
      '..oCCo.oCCo.oCCo....',
      '...oCCSSSSSSCCo.....',
      '...oCSSEESSSCCo.....',
      '...oCCSSSSSSCCo.....',
      '..ooCCCCCCCCCCoo....',
      '.oBBCCCCCCCCCCBBo...',
      '.oBBCCWWWWWWCCBBo...',
      '..oBCCCCCCCCCCBo....',
      '...oCCCCCCCCCCo.....',
      '...oBCCCCCCCCBo.....',
      '..oBBCC....CCBBo....',
      '.oBBWWo....oWWBBo...',
      '..oooo......oooo....',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      C: '#0ea5e9',
      B: '#0369a1',
      W: '#bae6fd',
      S: '#e9d5ff',
      E: '#ff4da6'
    }
  },

  // === ENEMY: 火・熔核機兵 (Obsidian-Lava Core Mech) ===
  enemy_fire: {
    rows: [
      '....ooooooooo.......',
      '...oDDDDDDDDDo......',
      '..oDDFYYYYYFDDo.....',
      '..oDDFYEFFYFDDo.....',
      '.ooDDDDDDDDDDDoo....',
      'oFFDDDDDDDDDDDFFo...',
      'oFFDDYYYYYYYDDFFo...',
      'oDDDDYFFFFFYDDDDoo..',
      '.oDDDYFYYFFYDDDDo...',
      '.oDDDDYYYYYDDDDDo...',
      '..oDDD.....DDDDo....',
      '..oFFo.....oFFo.....',
      '..oYYo.....oYYo.....',
      '..oooo.....oooo.....',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      D: '#3f3033',
      F: '#ff5722',
      Y: '#ffd54f',
      E: '#ffffff'
    }
  },

  // === ENEMY: 土・瘴石巨獸 (Toxic-Horned Stone Behemoth) ===
  enemy_earth: {
    rows: [
      '...oo......oo.......',
      '..oYYooooooYYo......',
      '.oDDDDDDDDDDDDo.....',
      '.oDDYYYYYYYYDDo.....',
      'oDDDDEEEEEEDDDDo....',
      'oDDDDDDDDDDDDDDoo...',
      'oDDLLDDDDDDDDLLDo...',
      'oDDDDYYYYYYYYDDDo...',
      'oDDDDDDDDDDDDDDDo...',
      '.oDDDDDDDDDDDDDo....',
      '.oDDD..DDD..DDDo....',
      '.oDD...oDD...DDo....',
      '.oYY...oYY...YYo....',
      '.ooo...ooo...ooo....',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
    palette: {
      o: OUTLINE,
      D: '#785a3a',
      L: '#b08968',
      Y: '#fde047',
      E: '#a3e635'
    }
  }
};

const spriteCache = new Map<string, HTMLCanvasElement>();

export function getUnitSprite(key: string): HTMLCanvasElement {
  const existing = spriteCache.get(key);
  if (existing) return existing;

  const def = SPRITES[key] ?? SPRITES.player_commander;
  const h = def.rows.length;
  const w = def.rows[0].length;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  for (let y = 0; y < h; y++) {
    const row = def.rows[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === '.' || !ch) continue;
      const color = def.palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  spriteCache.set(key, canvas);
  return canvas;
}
