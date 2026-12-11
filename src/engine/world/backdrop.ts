/**
 * The entrance to the vision: build a port vision according to the level (world/level-kit.ts), and only a part of the display scene (?show=backdrop) according to the name.
 * Ground, sea, rain in world/ground-setup.ts.
 */
import type { GameContext } from '../context';
import { atKey } from '../core/prelude';
import { log } from '../core/log';
import { levelBackdrop, levelCrane } from './level';
import { resolveLevelDef } from './levels';

const createBackdrop = async function createBackdrop(ctx: GameContext) {
  const levelDef = resolveLevelDef(ctx.params);
  return levelBackdrop(ctx, { riverbank: levelDef.base === 'riverbank' ? levelDef.terrain : null });
};
const showcaseBackdrop = function showcaseBackdrop(ctx: { params?: { bshow?: string } }) {
  const onlyName = ((): null | string => {
      if (ctx.params?.bshow && levelCrane.includes(ctx.params.bshow)) {
        return ctx.params.bshow;
      }
      return null;
    })(),
    backdrop = levelBackdrop(ctx, { only: onlyName, showcase: true });
  log.info(`[backdrop] ${JSON.stringify(backdrop.stats)}`);
  const shots = {
    crane: { cam: [-4, 1.7, 26], target: [33, 24, -7] },
    ship: { cam: [24, 1.7, -2], target: [38, 9, -24] },
    boat: { cam: [17.5, 1.7, 9.5], target: [22, 0.9, 13] },
    sky: { cam: [-32, 1.7, 6], target: [30, 9, 0] },
  };
  const shot =
    (() => {
      if (typeof onlyName === 'string') {
        return atKey(shots, onlyName);
      }
      return undefined;
    })() ?? shots.crane;
  return {
    ...shot,
    update: (dt: number): void => {
      backdrop.update(dt);
    },
  };
};
const backdropModule = {};

export { createBackdrop, showcaseBackdrop, backdropModule };
