/**
 * Engine module registries — run after domain modules load.
 * Bags live on their domain module; assignModule wiring lives only here.
 */
import { assignModule } from './core/prelude';
import { createRender, renderModule } from './render';
import { createRenderShowcase } from './render/showcase';
import { createMaterials, showcaseMaterials, materialsModule } from './materials';
import { propSizes, registerPropPhysics } from './physics';
import { createProps, showcaseProps, propsModule } from './props';
import { createLevel, showcaseLevel, levelModule } from './world/level';
import { createBackdrop, showcaseBackdrop, backdropModule } from './world/backdrop';
import { createGround, showcaseGround, groundModule } from './world/ground';
import { createFx, showcaseFx, fxModule } from './systems/fx';
import { createWeapon, showcaseWeapon, weaponModule } from './systems/weapon';
import { createEnemies, enemyTune, showcaseEnemies, enemiesModule } from './systems/enemies';
assignModule(renderModule, { create: () => createRender, showcase: () => createRenderShowcase });
assignModule(materialsModule, {
  create: () => createMaterials,
  showcase: () => showcaseMaterials,
});
assignModule(propsModule, {
  PROP_SIZES: () => propSizes,
  create: () => createProps,
  register: () => registerPropPhysics,
  showcase: () => showcaseProps,
});
assignModule(levelModule, { create: () => createLevel, showcase: () => showcaseLevel });
assignModule(backdropModule, { create: () => createBackdrop, showcase: () => showcaseBackdrop });
assignModule(groundModule, { create: () => createGround, showcase: () => showcaseGround });
assignModule(fxModule, { create: () => createFx, showcase: () => showcaseFx });
assignModule(weaponModule, { create: () => createWeapon, showcase: () => showcaseWeapon });
assignModule(enemiesModule, {
  TUNE: () => enemyTune,
  create: () => createEnemies,
  showcase: () => showcaseEnemies,
});
