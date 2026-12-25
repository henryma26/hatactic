import { Assets } from 'pixi.js';
import { Spine } from '@esotericsoftware/spine-pixi-v8';
import { SPACE_THEME_TOKENS } from './themeTokens';

export interface SpineEventCallbacks {
  onFootstep?: (unitId: string) => void;
  onHit?: (unitId: string) => void;
  onVfxSpawn?: (unitId: string) => void;
  onFadeOut?: (unitId: string) => void;
}

export interface SpineUnitSpec {
  unitId: string;
  skeletonUrl: string; // e.g. './spine/commander/commander.skel'
  atlasUrl: string;    // e.g. './spine/commander/commander.atlas'
  skinName?: string;   // defaults to 'skin_default'
  scale?: number;
}

const loadedAliases = new Set<string>();

/**
 * Loads a Spine 4.2+ skeletal unit via @esotericsoftware/spine-pixi-v8,
 * applies default mix duration, optional skin switching, and binds standard
 * combat event listeners (event_footstep, event_hit, event_vfx_spawn, event_fade_out).
 */
export async function loadSpineUnit(
  spec: SpineUnitSpec,
  callbacks: SpineEventCallbacks = {},
): Promise<Spine | null> {
  const skelAlias = `${spec.unitId}_skel`;
  const atlasAlias = `${spec.unitId}_atlas`;

  try {
    if (!loadedAliases.has(skelAlias)) {
      Assets.add({ alias: skelAlias, src: spec.skeletonUrl });
      loadedAliases.add(skelAlias);
    }
    if (!loadedAliases.has(atlasAlias)) {
      Assets.add({ alias: atlasAlias, src: spec.atlasUrl });
      loadedAliases.add(atlasAlias);
    }

    await Assets.load([skelAlias, atlasAlias]);

    const spine = Spine.from({
      skeleton: skelAlias,
      atlas: atlasAlias,
      scale: spec.scale ?? 1,
      autoUpdate: true,
    });

    spine.state.data.defaultMix = SPACE_THEME_TOKENS.spine.defaultMixDuration;
    setSpineSkin(spine, spec.skinName ?? 'skin_default');
    bindSpineEvents(spine, spec.unitId, callbacks);

    return spine;
  } catch {
    // Graceful fallback when .skel/.atlas files are not yet delivered for a unit
    return null;
  }
}

export function setSpineSkin(spine: Spine, skinName: string): void {
  const found = spine.skeleton.data.findSkin(skinName);
  if (found) {
    spine.skeleton.setSkin(found);
    spine.skeleton.setupPoseSlots();
  }
}

export function bindSpineEvents(
  spine: Spine,
  unitId: string,
  callbacks: SpineEventCallbacks,
): void {
  const { events } = SPACE_THEME_TOKENS.spine;
  spine.state.addListener({
    event: (_entry, event) => {
      const name = event.data.name;
      if (name === events.footstep) callbacks.onFootstep?.(unitId);
      else if (name === events.hit) callbacks.onHit?.(unitId);
      else if (name === events.vfxSpawn) callbacks.onVfxSpawn?.(unitId);
      else if (name === events.fadeOut) callbacks.onFadeOut?.(unitId);
    },
  });
}

export function playSpineAnimation(
  spine: Spine,
  animationName: 'idle' | 'walk' | 'attack' | 'cast' | 'hit' | 'victory' | 'defeat',
  loop = false,
): void {
  if (!spine.skeleton.data.findAnimation(animationName)) return;
  spine.state.setAnimation(0, animationName, loop);
}
