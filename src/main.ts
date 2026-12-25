import './style.css';
import { TacticsEngine } from './game/engine';
import { ELEMENTS, TERRAIN_META, TIME_META } from './game/elements';
import { getUnitSprite } from './game/sprites';
import { GamePhase, HudSnapshot } from './game/types';
import { getUnitPortraitUrl } from './game/unitAssetManifest';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const titleOverlay = document.getElementById('title-overlay')!;
const titleHeroImg = document.getElementById('title-hero-img') as HTMLImageElement;
titleHeroImg.src = getUnitPortraitUrl('player_commander') ?? '';
const hud = document.getElementById('hud')!;
const btnStart = document.getElementById('btn-start')!;
const btnStage1 = document.getElementById('btn-stage-1') as HTMLButtonElement;
const btnStage2 = document.getElementById('btn-stage-2') as HTMLButtonElement;
const btnNextStage = document.getElementById('btn-next-stage') as HTMLButtonElement;
const hudStageLabel = document.getElementById('hud-stage-label')!;

// Top bar
const hudTurn = document.getElementById('hud-turn')!;
const hudPhase = document.getElementById('hud-phase')!;
const hudPhaseBadge = document.getElementById('hud-phase-badge')!;
const hudTimeIcon = document.getElementById('hud-time-icon')!;
const hudTime = document.getElementById('hud-time')!;
const hudMp = document.getElementById('hud-mp')!;
const hudEnemyMp = document.getElementById('hud-enemy-mp')!;
const hudPlayerUnits = document.getElementById('hud-player-units')!;
const hudEnemyUnits = document.getElementById('hud-enemy-units')!;
const hudNodes = document.getElementById('hud-nodes')!;
const timelineItems = document.getElementById('timeline-items')!;

const btnElements = document.getElementById('btn-elements')!;
const elementPopover = document.getElementById('element-popover')!;
const btnCloseElements = document.getElementById('btn-close-elements')!;
const btnSound = document.getElementById('btn-sound')!;
const btnZoomIn = document.getElementById('btn-zoom-in')!;
const btnZoomOut = document.getElementById('btn-zoom-out')!;
const btnResetCam = document.getElementById('btn-reset-cam')!;

// Overlays
const phaseBanner = document.getElementById('phase-banner')!;
const phaseBannerText = document.getElementById('phase-banner-text')!;
const forecastBox = document.getElementById('forecast-box')!;
const forecastTitle = document.getElementById('forecast-title')!;
const forecastDmg = document.getElementById('forecast-dmg')!;
const forecastBadge = document.getElementById('forecast-badge')!;
const forecastMeta = document.getElementById('forecast-meta')!;
const tileInfo = document.getElementById('tile-info')!;
const tileName = document.getElementById('tile-name')!;
const tileHeight = document.getElementById('tile-height')!;
const tileDef = document.getElementById('tile-def')!;
const combatLog = document.getElementById('combat-log')!;

// Unit Card
const unitCard = document.getElementById('unit-card')!;
const unitPortrait = document.getElementById('unit-portrait') as HTMLCanvasElement;
const unitPortraitImg = document.getElementById('unit-portrait-img') as HTMLImageElement;
const portraitCtx = unitPortrait.getContext('2d')!;
const ucElement = document.getElementById('uc-element')!;
const ucName = document.getElementById('uc-name')!;
const ucFaction = document.getElementById('uc-faction')!;
const ucArchetype = document.getElementById('uc-archetype')!;
const ucHpFill = document.getElementById('uc-hp-fill')!;
const ucHpText = document.getElementById('uc-hp-text')!;
const ucAtk = document.getElementById('uc-atk')!;
const ucDef = document.getElementById('uc-def')!;
const ucMov = document.getElementById('uc-mov')!;
const ucRng = document.getElementById('uc-rng')!;
const ucSkill = document.getElementById('uc-skill')!;

// Actions
const unitActions = document.getElementById('unit-actions')!;
const btnActAttack = document.getElementById('btn-act-attack') as HTMLButtonElement;
const btnActHeal = document.getElementById('btn-act-heal') as HTMLButtonElement;
const btnActFacing = document.getElementById('btn-act-facing') as HTMLButtonElement;
const btnActWait = document.getElementById('btn-act-wait') as HTMLButtonElement;
const btnActCancel = document.getElementById('btn-act-cancel') as HTMLButtonElement;
const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
const btnQuickSummon = document.getElementById('btn-quick-summon') as HTMLButtonElement;
const btnEndTurn = document.getElementById('btn-end-turn') as HTMLButtonElement;

// Modals
const summonModal = document.getElementById('summon-modal')!;
const btnCloseSummon = document.getElementById('btn-close-summon')!;
const summonList = document.getElementById('summon-list')!;
const resultModal = document.getElementById('result-modal')!;
const resultTag = document.getElementById('result-tag')!;
const resultTitle = document.getElementById('result-title')!;
const resultDesc = document.getElementById('result-desc')!;
const resTurns = document.getElementById('res-turns')!;
const resAlive = document.getElementById('res-alive')!;
const resKills = document.getElementById('res-kills')!;
const btnRestart = document.getElementById('btn-restart')!;

let lastPhase: GamePhase = 'title';
let bannerTimeout: number | undefined;

function showPhaseBanner(text: string, isEnemy: boolean): void {
  phaseBanner.classList.remove('hidden', 'enemy');
  if (isEnemy) phaseBanner.classList.add('enemy');
  phaseBannerText.textContent = text;
  void phaseBanner.offsetWidth;
  phaseBanner.style.animation = 'none';
  void phaseBanner.offsetWidth;
  phaseBanner.style.animation = '';
  clearTimeout(bannerTimeout);
  bannerTimeout = window.setTimeout(() => {
    phaseBanner.classList.add('hidden');
  }, 1150);
}

function renderHud(s: HudSnapshot): void {
  if (s.phase !== lastPhase) {
    if (s.phase === 'player' && lastPhase !== 'title') {
      showPhaseBanner(`第 ${s.turn} 回合 · 我方回合`, false);
    } else if (s.phase === 'enemy') {
      showPhaseBanner('敵軍回合', true);
    }
    lastPhase = s.phase;
  }

  if (s.phase === 'title') {
    titleOverlay.classList.remove('hidden');
    hud.classList.add('hidden');
    resultModal.classList.add('hidden');
    return;
  }

  titleOverlay.classList.add('hidden');
  hud.classList.remove('hidden');

  hudTurn.textContent = String(s.turn);
  hudPhase.textContent =
    s.phase === 'enemy'
      ? '異變行動'
      : s.phase === 'victory'
        ? '開拓成功'
        : s.phase === 'defeat'
          ? '任務中斷'
          : s.activeUnitName
            ? `行動：${s.activeUnitName.split('・').pop()}`
            : '我方行動';
  hudPhaseBadge.classList.toggle('enemy-turn', s.phase === 'enemy');

  // Populate WT Action Timeline Bar
  timelineItems.innerHTML = '';
  for (const item of s.timeline) {
    const el = ELEMENTS[item.element];
    const chip = document.createElement('div');
    chip.className = 'tl-chip' + (item.faction === 'enemy' ? ' enemy' : '') + (item.isActive ? ' active' : '');
    const shortName = item.name.includes('・') ? item.name.split('・')[1] : item.name;
    chip.innerHTML = `
      <span class="tl-el" style="background:${el.border}">${el.label}</span>
      <span class="tl-name">${shortName}</span>
      <span class="tl-wt">${item.isActive ? 'NOW' : `+${item.wt}`}</span>
    `;
    timelineItems.appendChild(chip);
  }

  const tMeta = TIME_META[s.timeOfDay];
  hudTimeIcon.textContent = tMeta.icon;
  hudTime.textContent = tMeta.label;
  hudMp.textContent = String(s.mp);
  hudEnemyMp.textContent = String(s.enemyMp);
  hudPlayerUnits.textContent = `${s.playerUnits}/${s.maxUnitsPerSide}`;
  hudEnemyUnits.textContent = `${s.enemyUnits}/${s.maxUnitsPerSide}`;
  hudNodes.textContent = `${s.playerNodes} / ${s.totalNodes}`;
  btnSound.textContent = s.muted ? '🔇' : '🔊';
  combatLog.textContent = s.logMessage;

  if (s.hoveredTile) {
    const meta = TERRAIN_META[s.hoveredTile.terrain];
    tileInfo.classList.remove('hidden');
    tileName.textContent = meta.name;
    tileHeight.textContent = `高 ${s.hoveredTile.height}`;
    const defPct = Math.round(meta.defBonus * 100);
    tileDef.textContent = defPct >= 0 ? `防 +${defPct}%` : `防 ${defPct}%`;
  } else {
    tileInfo.classList.add('hidden');
  }

  if (s.forecast) {
    forecastBox.classList.remove('hidden');
    if (s.forecast.kind === 'heal') {
      forecastTitle.textContent = '治療預測';
      forecastDmg.textContent = `+${s.forecast.amount}`;
      forecastDmg.classList.add('heal');
      forecastBadge.textContent = '星泉修復';
      forecastBadge.classList.remove('weak');
      forecastMeta.textContent = `目標回復後 ${s.forecast.remainingHp} HP`;
    } else {
      forecastTitle.textContent = '攻擊預測';
      forecastDmg.textContent = `-${s.forecast.amount}`;
      forecastDmg.classList.remove('heal');
      if (s.forecast.relation === 'counter') {
        forecastBadge.textContent = '克制 +35%';
        forecastBadge.classList.remove('weak');
      } else if (s.forecast.relation === 'weak') {
        forecastBadge.textContent = '被剋 -25%';
        forecastBadge.classList.add('weak');
      } else {
        forecastBadge.textContent = '無剋制';
        forecastBadge.classList.add('weak');
      }
      const hTxt = s.forecast.heightBonus > 0 ? '高地優勢 · ' : s.forecast.heightBonus < 0 ? '仰攻劣勢 · ' : '';
      forecastMeta.textContent = `${hTxt}目標剩餘 ${s.forecast.remainingHp} HP`;
    }
  } else {
    forecastBox.classList.add('hidden');
  }

  const u = s.selectedUnit;
  if (u) {
    unitCard.classList.remove('hidden');
    const el = ELEMENTS[u.element];
    ucElement.textContent = el.label;
    ucElement.style.color = el.color;
    ucElement.style.background = el.bg;
    ucElement.style.borderColor = el.border;

    ucName.textContent = u.name;
    ucFaction.textContent = u.faction === 'player' ? '我方' : '敵軍';
    ucFaction.classList.toggle('enemy', u.faction === 'enemy');
    ucArchetype.textContent = `${u.archetype} · WT ${u.wt}/${u.baseWt} · ${u.facing === 1 ? '朝右 →' : '← 朝左'}`;

    const pct = Math.max(0, Math.min(100, (u.hp / u.maxHp) * 100));
    ucHpFill.style.width = `${pct}%`;
    ucHpFill.classList.toggle('enemy', u.faction === 'enemy');
    ucHpText.textContent = `${u.hp} / ${u.maxHp}`;

    ucAtk.textContent = String(u.atk);
    ucDef.textContent = String(u.def);
    ucMov.textContent = String(u.move);
    ucRng.textContent = u.rangeMin === u.rangeMax ? String(u.rangeMax) : `${u.rangeMin}-${u.rangeMax}`;
    ucSkill.textContent = u.skillLabel;

    const portUrl = getUnitPortraitUrl(u.spriteKey);
    if (portUrl) {
      if (unitPortraitImg.getAttribute('src') !== portUrl) {
        unitPortraitImg.src = portUrl;
      }
      unitPortraitImg.classList.remove('hidden');
      unitPortrait.classList.add('hidden');
    } else {
      unitPortraitImg.classList.add('hidden');
      unitPortrait.classList.remove('hidden');
      portraitCtx.clearRect(0, 0, 48, 48);
      portraitCtx.imageSmoothingEnabled = false;
      const spr = getUnitSprite(u.spriteKey);
      portraitCtx.drawImage(spr, 2, 2, 44, 44);
    }
  } else {
    unitCard.classList.add('hidden');
  }

  const isActivePlayer = Boolean(s.activeUnitId && s.phase === 'player' && s.selectedUnit?.uid === s.activeUnitId);
  if (isActivePlayer && u) {
    unitActions.classList.remove('hidden');
    btnActAttack.disabled = u.acted;
    btnActAttack.classList.toggle('active', !u.acted && s.actionMode === 'attack');
    btnActHeal.classList.toggle('hidden', !u.canHeal);
    btnActHeal.disabled = u.acted;
    btnActHeal.classList.toggle('active', !u.acted && s.actionMode === 'heal');
    btnActFacing.disabled = false;
  } else {
    unitActions.classList.add('hidden');
  }

  btnUndo.disabled = s.undoCount === 0 || s.phase !== 'player';
  btnUndo.textContent = s.undoCount > 0 ? `↩ 還原 (${s.undoCount})` : '↩ 還原';
  btnQuickSummon.disabled = !s.canSummonNow;
  btnEndTurn.disabled = s.phase !== 'player';

  // Populate Summon Modal with HD portraits (or pixel fallback) + counter pills + WT speed
  summonList.innerHTML = '';
  for (const tpl of s.summonTemplates) {
    const cost = tpl.summonCost ?? 22;
    const el = ELEMENTS[tpl.element];
    const countersEl = ELEMENTS[el.counters];
    const btn = document.createElement('button');
    btn.className = 'summon-item';
    btn.disabled = s.mp < cost || !s.canSummonNow;

    const left = document.createElement('div');
    left.className = 'summon-item-left';

    const tplPortUrl = getUnitPortraitUrl(tpl.spriteKey);
    if (tplPortUrl) {
      const pImg = document.createElement('img');
      pImg.src = tplPortUrl;
      pImg.alt = tpl.name;
      pImg.className = 'summon-portrait';
      pImg.style.objectFit = 'cover';
      pImg.style.imageRendering = 'auto';
      left.appendChild(pImg);
    } else {
      const pCanvas = document.createElement('canvas');
      pCanvas.width = 40;
      pCanvas.height = 40;
      pCanvas.className = 'summon-portrait';
      const pctx = pCanvas.getContext('2d')!;
      pctx.imageSmoothingEnabled = false;
      pctx.drawImage(getUnitSprite(tpl.spriteKey), 2, 2, 36, 36);
      left.appendChild(pCanvas);
    }

    const info = document.createElement('div');
    info.className = 'summon-info';
    info.innerHTML = `
      <strong>
        <span style="color:${el.color}">[${el.label}]</span> ${tpl.name}
        <span class="counter-pill">克${countersEl.label}</span>
      </strong>
      <span>血 ${tpl.maxHp} · 攻 ${tpl.atk} · 防 ${tpl.def} · 移 ${tpl.move} · WT ${tpl.baseWt}</span>
    `;

    left.appendChild(info);

    const costDiv = document.createElement('div');
    costDiv.className = 'summon-cost';
    costDiv.textContent = `${cost} EN`;

    btn.appendChild(left);
    btn.appendChild(costDiv);
    btn.addEventListener('click', () => {
      summonModal.classList.add('hidden');
      engine.selectSummonTemplate(tpl);
    });
    summonList.appendChild(btn);
  }

  hudStageLabel.textContent = `第 ${s.stageId} 關`;
  btnStage1.classList.toggle('active', s.stageId === 1);
  btnStage2.classList.toggle('active', s.stageId === 2);

  if (s.phase === 'victory' || s.phase === 'defeat') {
    resultModal.classList.remove('hidden');
    const isWin = s.phase === 'victory';
    resultTag.textContent = isWin ? 'SECTOR CLEARED' : 'SIGNAL LOST';
    resultTag.classList.toggle('defeat', !isWin);
    resultTitle.textContent = isWin ? '成功淨化「骸曜」！' : '指揮官「陸離」暫時撤離';
    resultDesc.textContent = isWin
      ? `${s.stageName}的失控核心已恢復平靜，新航道與星能節點正式啟動！`
      : '異變守衛突破了登陸防線。調整先遣英雄的五行編隊再戰！';
    resTurns.textContent = String(s.turn);
    resAlive.textContent = String(s.alivePlayers);
    resKills.textContent = String(s.kills);
    btnNextStage.classList.toggle('hidden', !(isWin && s.stageId === 1));
  } else {
    resultModal.classList.add('hidden');
    btnNextStage.classList.add('hidden');
  }
}

const engine = new TacticsEngine(canvas, renderHud);

btnStage1.addEventListener('click', () => engine.selectStage(1));
btnStage2.addEventListener('click', () => engine.selectStage(2));
btnStart.addEventListener('click', () => engine.startGame());
btnNextStage.addEventListener('click', () => engine.restartGame(2));
btnRestart.addEventListener('click', () => engine.restartGame());
btnEndTurn.addEventListener('click', () => engine.endPlayerTurn());
btnUndo.addEventListener('click', () => engine.undoLastAction());
btnActAttack.addEventListener('click', () => engine.triggerAttackMode());
btnActHeal.addEventListener('click', () => engine.triggerHealMode());
btnActFacing.addEventListener('click', () => engine.toggleFacing());
btnQuickSummon.addEventListener('click', () => summonModal.classList.remove('hidden'));
btnCloseSummon.addEventListener('click', () => summonModal.classList.add('hidden'));
btnActWait.addEventListener('click', () => engine.waitSelectedUnit());
btnActCancel.addEventListener('click', () => engine.cancelSelection());

btnElements.addEventListener('click', () => elementPopover.classList.toggle('hidden'));
btnCloseElements.addEventListener('click', () => elementPopover.classList.add('hidden'));
btnSound.addEventListener('click', () => engine.toggleMute());
btnZoomIn.addEventListener('click', () => engine.adjustZoom(0.14));
btnZoomOut.addEventListener('click', () => engine.adjustZoom(-0.14));
btnResetCam.addEventListener('click', () => engine.resetCamera());

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    engine.undoLastAction();
  } else if (e.key.toLowerCase() === 'f') {
    engine.toggleFacing();
  }
});
