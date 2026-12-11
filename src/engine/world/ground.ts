/**
 * Ground module entry; assembly lives in world/ground-setup.ts.
 */
import { buildGround, groundShowcase } from './ground-setup';
import type { GameContext } from '../context';

const createGround = (ctx: GameContext) => buildGround(ctx);
const showcaseGround = (ctx: GameContext) => groundShowcase(ctx);
const groundModule = {};

export { createGround, showcaseGround, groundModule };
