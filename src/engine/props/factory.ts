/**
 * Prop factory (ctx.props): Create props by name. If the name is not modeled, give it a placeholder block according to the physics size table.
 * There is also a way to place the props display page (?showcase=props).
 */
import { log } from '../core/log';
import type { GameContext } from '../context';
import { Group, Mesh, Object3D } from '../three/binds';
import { propSizes, physicsXg } from '../physics';
import { asModule, matsOf, propRowExists, propSpec, type PropOpts } from './runtime';
import { box, collider } from './kit';

/** The location of the prop module in the engine registry (fill in create / showcase in registry.ts). */
export const propsModule = {};

export const createProps = (ctx: GameContext) => ({
  names: (): string[] => Object.keys(propSizes),
  build(name: string, opts: PropOpts = {}): Object3D {
    const make = asModule(physicsXg)[name];
    if (typeof make === 'function') {
      try {
        const made = (make as (c: GameContext, o: PropOpts) => unknown)(ctx, opts);
        if (made instanceof Object3D) {
          made.userData['prop'] = name;
          return made;
        }
      } catch (error: unknown) {
        log.error(`[props] building ${name} failed; using its size box instead`, error);
      }
    }
    if (!propRowExists(name)) {
      log.warn(`[props] ${name} is not in the size table`);
    }
    // Placeholder: the shape in the dimension table, with the bottom on the ground
    const [w, h, d, mat, surface] = propSpec(name),
      group = new Group(),
      mesh = new Mesh(box(w, h, d, Infinity).translate(0, h / 2, 0), matsOf(ctx).get(mat));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData['size'] = [w, h, d];
    group.userData['colliders'] = [collider([-w / 2, 0, -d / 2], [w / 2, h, d / 2], surface)];
    group.userData['prop'] = name;
    return group;
  },
});

/**
 * Prop display page: All props (or those listed with ?names=) are arranged in rows, with a maximum length of 30 m in a row, 1.25 m between props, and 2 m between rows;
 * Return to the camera's position and direction: Stand behind the last row, slightly higher, and look toward the center of the piece. The door of the container is half open, and you can see into the box.
 */
export const showcaseProps = (ctx: GameContext) => {
  const names = ctx.params?.['names']?.split(',') ?? Object.keys(propSizes),
    ROW = 30,
    GAP = 1.25,
    ROW_GAP = 2,
    props = ctx.props as unknown as { build(name: string, opts: PropOpts): Object3D } | undefined;
  let x = 0,
    z = 0,
    depth = 0,
    widest = 0;
  for (const name of names) {
    const obj = props?.build(name, { seed: 11, doors: name.startsWith('container') ? 0.5 : 0 });
    if (!obj) {
      continue;
    }
    const size = (obj.userData['size'] as number[] | undefined) ?? propSpec(name),
      w = size[0] ?? 1,
      d = size[2] ?? 1;
    if (x > 0 && x + w > ROW) {
      x = 0;
      z += depth + ROW_GAP;
      depth = 0;
    }
    obj.position.set(x + w / 2, 0, z);
    ctx.scene?.add(obj);
    x += w + GAP;
    depth = Math.max(depth, d);
    widest = Math.max(widest, x - GAP);
  }
  const cx = widest / 2,
    cz = (z + depth) / 2;
  return { cam: [cx, 3.5, z + depth + 8], target: [cx, 0.8, cz] };
};
