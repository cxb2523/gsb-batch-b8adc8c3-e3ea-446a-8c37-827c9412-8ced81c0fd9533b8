import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const engineSources = import.meta.glob('./**/*.ts', {
  eager: true,
  import: 'default',
  query: '?raw',
}) as Record<string, string>;

const engineDir = dirname(fileURLToPath(import.meta.url));
const readCss = (rel: string): string => readFileSync(join(engineDir, rel), 'utf8');

const sourceEntries = Object.entries(engineSources).filter(([path]) => !path.endsWith('.test.ts'));

const read = (rel: string): string => {
  const src = engineSources[rel];
  expect(src, `missing ${rel}`).toBeTypeOf('string');
  return src as string;
};

const exists = (rel: string): boolean => Object.hasOwn(engineSources, rel);

describe('geometry/material guards', () => {
  it('does not read BufferGeometry attributes named levelRng', () => {
    const hits = sourceEntries
      .filter(
        ([, src]) => src.includes("attributes['levelRng']") || src.includes('attributes.levelRng'),
      )
      .map(([path]) => path);
    expect(hits).toEqual([]);
  });

  it('bakes texture sets from stamp.surface (not levelRampProfile)', () => {
    const materials = read('./materials/index.ts');
    expect(materials).toMatch(/surface\?:\s*string/);
    expect(materials).toMatch(/stamp\.surface/);
    expect(materials).not.toMatch(/stamp\.levelRampProfile/);
  });
});

describe('input polarity / viewmodel guards', () => {
  it('weapon update routes fire/ADS/sprint through intent helpers (no !fire / !ads holds)', () => {
    const weapon = read('./systems/weapon/create.ts');
    expect(weapon).toMatch(/from '\.\/intent'/);
    expect(weapon).toMatch(/\bwantFire\b/);
    expect(weapon).toMatch(/\bwantAds\b/);
    expect(weapon).toMatch(/\bwantSprintPose\b/);
    expect(weapon).toMatch(/\bshouldResetIdleInspect\b/);
    // Ban inverted hold polarity that caused auto-fire / auto-ADS.
    expect(weapon).not.toMatch(/!\s*be\.fire\b/);
    expect(weapon).not.toMatch(/!\s*be\.ads\b/);
    expect(weapon).not.toMatch(/!\s*we\.sprinting\b/);
  });

  it('intent module documents positive-hold convention', () => {
    const intent = read('./systems/weapon/intent.ts');
    expect(intent).toMatch(/Never write `!fire`/);
    expect(intent).toMatch(/export const wantFire/);
  });

  it('world/ never imports systems/ (systems may import world/, not the reverse)', () => {
    const offenders = Object.entries(engineSources)
      .filter(([path]) => path.startsWith('./world/') && !path.endsWith('.test.ts'))
      .filter(([, src]) => /from '(\.\.\/)+systems\//.test(src))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('gpu/ never imports world/, props/, or systems/ (only reads RenderList)', () => {
    const offenders = sourceEntries
      .filter(([path]) => path.startsWith('./gpu/'))
      .filter(([, src]) => /from\s+['"](?:\.\.\/)+(?:world|props|systems)(?:\/|['"])/.test(src))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('run variations + telegraph readability route through run-variations table', () => {
    const run = read('./core/run-variations.ts');
    expect(run).toMatch(/export const resolveRunVariations/);
    expect(run).toMatch(/export const jitterRelays/);
    expect(run).toMatch(/coneTeleGain/);
    expect(run).toMatch(/pressure/);

    const boot = read('./boot.ts');
    expect(boot).toMatch(/__runVariations/);
    expect(boot).toMatch(/resolveRunVariations/);
    expect(boot).toMatch(/syncEnemyTelegraphFromRun/);

    const spotter = read('./systems/enemies/spotter.ts');
    const lurcher = read('./systems/enemies/lurcher.ts');
    expect(spotter).toMatch(/coneGainForFlare/);
    expect(spotter).toMatch(/runVariations\.telegraph/);
    expect(lurcher).toMatch(/runVariations\.telegraph/);
    expect(lurcher).not.toMatch(/esT = 0\.28/);

    const game = read('./systems/game.ts');
    expect(game).toMatch(/runVariations\.pressure/);
    expect(game).toMatch(/spawnPatrols/);

    const level = read('./world/level.ts');
    expect(level).toMatch(/jitterRelays/);
  });

  it('gunfeel / hit feedback routes through handfeel table (no buried fire recoil literals)', () => {
    const feel = read('./systems/handfeel.ts');
    expect(feel).toMatch(/export const defaultHandfeel/);
    expect(feel).toMatch(/export const patchHandfeel/);
    expect(feel).toMatch(/firePitchImpulse/);
    expect(feel).toMatch(/targetSpreadCone/);
    expect(feel).toMatch(/hitMarkerProfile/);

    const weapon = read('./systems/weapon/create.ts');
    expect(weapon).toMatch(/from '\.\.\/handfeel'/);
    expect(weapon).toMatch(/\bfirePitchImpulse\b/);
    expect(weapon).toMatch(/\btargetSpreadCone\b/);
    expect(weapon).toMatch(/handfeel\.weapon/);
    // Legacy buried pitch kick should not return.
    expect(weapon).not.toMatch(/addRecoil\(0\.0068/);

    const combat = read('./systems/combat.ts');
    expect(combat).toMatch(/handfeel\.combat\.weakMultiplier/);
    expect(combat).not.toMatch(/return 2\.2/);

    const hud = read('./systems/hud/index.ts');
    expect(hud).toMatch(/hitMarkerProfile/);
    expect(hud).toMatch(/resolveHitMarkerKind/);

    const boot = read('./boot.ts');
    expect(boot).toMatch(/__handfeel/);
    expect(boot).toMatch(/__patchHandfeel/);
  });

  it('render is WebGPU-only (legacy WebGL deleted); probes capability', () => {
    const render = read('./render/index.ts');
    expect(render).toMatch(/createGpuRenderer/);
    expect(render).toMatch(/probeGraphicsBackend/);
    expect(render).not.toMatch(/new WebGLRenderer\s*\(/);
    expect(render).not.toMatch(/new WebGPURenderer\s*\(/);
    expect(exists('./render/legacy-webgl-render.ts')).toBe(false);
    const backend = read('./render/backend.ts');
    expect(backend).toMatch(/WEBGPU_BLOCKER_INVENTORY/);
    expect(backend).toMatch(/phase-6-webgpu-polish/);
    expect(backend).toMatch(/readyForRendererFlip/);
    const gpu = read('./gpu/renderer.ts');
    expect(gpu).toMatch(/createGpuRenderer/);
    expect(gpu).toMatch(/createPost/);
    // Draw game-built scene graph, not stub worlds
    // Renderer consumes per-frame FrameInput; scene graph → data in render/index.ts
    expect(gpu).toMatch(/FrameInput/);
    expect(gpu).not.toMatch(/extractScene|traverse\(/);
    expect(read('./render/index.ts')).toMatch(/extractScene\(/);
    // Geometry/textures go as ids + packed payloads; gpu/ never reads or clears scene needsUpdate
    for (const f of [
      './gpu/renderer.ts',
      './gpu/scene-draw.ts',
      './gpu/geometry-cache.ts',
      './gpu/textures.ts',
    ])
      expect(read(f)).not.toMatch(/needsUpdate|TextureLike|GeometryLike/);
    expect(gpu).not.toMatch(/buildGpuWorldFromLevel/);
    expect(gpu).toMatch(/shadowMap|CASCADE/);
    expect(gpu).toMatch(/encodeViewmodel/);
    // Shader sources live under gpu/wgsl/ (not .ts strings, loaded from files)
    const shaders = readCss('./gpu/wgsl/scene/draw.wgsl');
    expect(shaders).toMatch(/vs_skinned/);
    expect(shaders).toMatch(/vs_instanced/);
    expect(shaders).toMatch(/fs_telegraph/);
    const cone = read('./materials/telegraph-cone.ts');
    expect(cone).toMatch(/createTelegraphConeMaterial/);
    const enemies = read('./systems/enemies/create.ts');
    expect(enemies).toMatch(/createTelegraphConeMaterial/);
    expect(enemies).not.toMatch(/new ShaderMaterial\s*\(/);
  });

  it('keeps dark-area readability floors (IBL + exposure + tonemap)', () => {
    // Post look constants live in the WebGPU post path
    expect(read('./render/index.ts')).toMatch(/ENV_INTENSITY_OUTDOORS\s*=\s*2\.4/);
    expect(read('./gpu/render-list.ts')).toMatch(/ENV_INTENSITY_INDOORS\s*=\s*1\.25/);
    const post = read('./gpu/post.ts');
    expect(post).toMatch(/minExposure:\s*0\.82/);
    expect(post).toMatch(/aoStrength:\s*0\.8/);
    expect(post).toMatch(/volAmbient:\s*0\.28/);
    expect(readCss('./gpu/wgsl/post/grade.wgsl')).toMatch(/LOOK_POWER\s*=\s*1\.1/);
  });

  it('keeps cinematic high/ultra quality knobs (selling point); opts elsewhere', () => {
    const prelude = read('./core/prelude.ts');
    expect(prelude).toMatch(/name:\s*'high'[\s\S]*?shadow:\s*4_096/);
    expect(prelude).toMatch(/name:\s*'high'[\s\S]*?volSteps:\s*24/);
    expect(prelude).toMatch(/name:\s*'high'[\s\S]*?planar:\s*0\.5/);
    expect(prelude).toMatch(/name:\s*'high'[\s\S]*?rain:\s*1/);
    expect(prelude).toMatch(/name:\s*'ultra'[\s\S]*?planar:\s*1/);
    // Planar reflections reuse previous frame when camera barely moves (world/mirror.ts)
    expect(read('./world/mirror.ts')).toMatch(/REUSE_FRAMES/);
    // Rain streak count follows quality.rain; distant streaks culled early (world/rain.ts, rain-streaks.wgsl)
    expect(readCss('./gpu/wgsl/custom/rain-streaks.wgsl')).toMatch(/farDrop/);
    expect(read('./world/rain.ts')).toMatch(/Math\.round\(9e3 \* density\)/);
    const bank = read('./systems/fx-synth/bank.ts');
    expect(bank).toMatch(/rifle_shot:\s*\{[^]*?boot:\s*1/);
    expect(bank).toMatch(/step_concrete:\s*\{[^]*?boot:\s*1/);
    const water = bank.match(/step_water:\s*\{[\s\S]*?\n\s*\},/);
    const dry = bank.match(/rifle_dry:\s*\{[\s\S]*?\n\s*\},/);
    const metal = bank.match(/step_metal:\s*\{[\s\S]*?\n\s*\},/);
    expect(water?.[0] ?? '').not.toMatch(/boot:\s*1/);
    expect(dry?.[0] ?? '').not.toMatch(/boot:\s*1/);
    expect(metal?.[0] ?? '').not.toMatch(/boot:\s*1/);
  });

  it('procedural diamond shader has no JS Math.SQRT1_2 leak', () => {
    const diamond = readCss('./gpu/wgsl/bake/diamond.wgsl');
    expect(diamond).not.toMatch(/SQRT1_2/);
    expect(diamond).toMatch(/0\.7071067811865476/);
  });

  it('weapon markings are drawn as atlas text and carry no real maker or model names', () => {
    const markings = read('./systems/weapon/markings.ts');
    expect(markings).toMatch(/text\(/);
    expect(markings).not.toMatch(/fxGenStepConcrete:\s*\[/);
    // Look-alikes of real guns (AK, MP5, 870, Glock, AWM) must not print their trademarks
    expect(markings).not.toMatch(
      /KALASHNIKOV|IZHMASH|HECKLER|REMINGTON|GLOCK|ACCURACY INT|\bAK-?47\b|\bAWM\b/i,
    );
  });

  it('muzzle flash jets are gated on flash intensity only (not residual heat)', () => {
    const create = read('./systems/weapon/create.ts');
    expect(create).toMatch(/handsRoot\.visible\s*=/);
    expect(create).toMatch(/flashInt\.value > 0/);
    // Heat must not keep the jet mesh lit between shots.
    expect(create).not.toMatch(
      /handsRoot\.visible[\s\S]{0,200}flashHeat\.value[\s\S]{0,80}> 0\.02/,
    );
  });

  it('freezes combat sim outside playing/intro (no post-mission AI fire)', () => {
    const boot = read('./boot.ts');
    const game = read('./systems/game.ts');
    expect(boot).toMatch(/gameState === 'playing' \|\| gameState === 'intro'/);
    expect(boot).not.toMatch(/gameState !== 'title' &&\s*gameState !== 'paused'/);
    expect(game).toMatch(/finishExtraction[\s\S]*?enemies[\s\S]*?clear/);
  });

  it('boarding hold gates extraction before hard-clear debrief', () => {
    const game = read('./systems/game.ts');
    const missionFlow = read('./systems/mission-flow.ts');
    expect(missionFlow).toMatch(/boardSeconds:\s*4\.2/);
    expect(game).toMatch(/boarding/);
    expect(game).toMatch(/boardT/);
    expect(game).toMatch(/ui\.radioBoard|radioBoard/);
    expect(game).toMatch(/finishExtraction/);
    expect(game).toMatch(/deadTakeaway|debriefTakeaway/);
  });

  it('engage lenses run hotter than patrol for dark-yard readability', () => {
    const lurcher = read('./systems/enemies/lurcher.ts');
    const spotter = read('./systems/enemies/spotter.ts');
    expect(spotter).toMatch(/LENS_ENGAGE_RGB\s*=\s*\[26,\s*7,\s*1\.35\]/);
    expect(spotter).toMatch(/LENS_PATROL_RGB\s*=\s*\[11,\s*5\.5,\s*1\.15\]/);
    expect(lurcher).toMatch(/LENS_ENGAGE_RGB\s*=\s*\[26,\s*7,\s*1\.35\]/);
    expect(lurcher).toMatch(/LENS_PATROL_RGB\s*=\s*\[11,\s*5\.5,\s*1\.15\]/);
  });

  it('sky cloud UVs blend to spherical map overhead (no meridian streak)', () => {
    const sky = readCss('./gpu/wgsl/sky/common.wesl');
    expect(sky).toMatch(/cuvSphere/);
    expect(sky).toMatch(/mix\(cuvPlanar,\s*cuvSphere/);
  });

  it('documents shadow policy as pending WGSL (legacy WebGL deleted)', () => {
    expect(exists('./render/legacy-webgl-render.ts')).toBe(false);
    const backend = read('./render/backend.ts');
    expect(backend).toMatch(/legacy-webgl[\s\S]*?status:\s*'done'/);
    const gpu = read('./gpu/renderer.ts');
    expect(gpu).toMatch(/post\.encode/);
  });

  it('language is switched only from Settings (no floating corner switch)', () => {
    const hud = read('./systems/hud/menus.ts');
    expect(hud).toMatch(/row-lang/);
    expect(hud).toMatch(/r-select[^>]*data-act="locale"/);
    expect(hud).toMatch(/r-option/);
    expect(hud).toMatch(/APP_LOCALES|LOCALES/);
    expect(read('./systems/hud/ranui.ts')).toMatch(/ranui\/select/);
    expect(readCss('./styles/game.css')).not.toMatch(/bb-lang/);
    expect(readFileSync(join(engineDir, '../shell/boot-shell.ts'), 'utf8')).not.toMatch(
      /mountLocaleSwitch/,
    );
  });

  it('weapon maker stamp does not carry the original draft name', () => {
    // Stenciled factory names in markings.ts
    const markings = read('./systems/weapon/markings.ts');
    expect(markings).not.toMatch(/LONGSHORE|PAC-9/);
  });

  it('gpu draws the game scene graph: viewmodel layer, skinned, instanced, telegraph', () => {
    const collect = read('./render/extract.ts');
    expect(collect).toMatch(/VIEWMODEL_LAYER_BIT/);
    expect(collect).toMatch(/TELEGRAPH_SPEC = 'telegraph'/);
    expect(collect).toMatch(/isSkinnedMesh/);
    expect(collect).toMatch(/isInstancedMesh/);
    const cone = read('./materials/telegraph-cone.ts');
    expect(cone).toMatch(/userData\['gpuSpec'\] = 'telegraph'/);
    // World modules no longer use stub branches under WebGPU
    for (const f of ['./world/level.ts', './world/backdrop.ts', './world/ground.ts']) {
      expect(read(f)).not.toMatch(/kind === 'webgpu'|createLevelGpu|gpuStandIn/);
    }
    expect(exists('./world/level-gpu.ts')).toBe(false);
    expect(exists('./gpu/world.ts')).toBe(false);
  });

  it('glove_fabric is a dielectric fabric (metal: 0)', () => {
    const decals = read('./materials/decals.ts');
    expect(decals).toMatch(/glove_fabric:\s*decalsNt\(\s*'fabric'[\s\S]*?metal:\s*0[\s\S]*?\},/);
  });

  it('setGameplay clears inputs on both edges (no sticky Deploy fire)', () => {
    const input = read('./systems/input.ts');
    expect(input).toMatch(/setGameplay\s*\([^)]*\)\s*:\s*void\s*\{[\s\S]*?clearAllInputs\(\)/);
  });

  it('player sprint/jump route through player-intent (no !input.fire at call site)', () => {
    const player = read('./systems/player.ts');
    expect(player).toMatch(/from '\.\/player-intent'/);
    expect(player).toMatch(/\bcanAttemptSprint\b/);
    expect(player).toMatch(/\bnextJumpBuffer\b/);
    expect(player).not.toMatch(/!\s*input\.fire\b/);
  });

  it('__stats exposes shots + ammo for Deploy-no-autofire probes', () => {
    const boot = read('./boot.ts');
    expect(boot).toMatch(/shots:\s*\(\(\)\s*=>/);
    expect(boot).toMatch(/ammo:\s*weaponAmmo/);
    expect(boot).toMatch(/combatStats\['shots'\]/);
  });

  it('weapon domain is split (create / showcase / enemy-models) with a thin barrel', () => {
    const index = read('./systems/weapon/index.ts');
    expect(index).toMatch(/from '\.\/create'/);
    expect(index).toMatch(/from '\.\/showcase'/);
    expect(exists('./systems/weapon/actors.ts')).toBe(false);
    expect(index).not.toMatch(/async function createWeapon/);
    expect(index).not.toMatch(/function createSpotterAi/);
  });

  it('game pause/interact route through game-intent', () => {
    const game = read('./systems/game.ts');
    expect(game).toMatch(/from '\.\/game-intent'/);
    expect(game).toMatch(/\bwantPause\b/);
    expect(game).toMatch(/\bwantResume\b/);
    expect(game).toMatch(/\bwantInteract\b/);
  });

  it('prop builders: new kits registered from builders.ts', () => {
    const barrel = read('./props/builders.ts');
    expect(barrel).not.toMatch(/builders-structures/);
    // Props register by category under props/portable, structures, machines via builders.ts imports
    for (const mod of [
      'portable/drums',
      'portable/wood',
      'portable/yard',
      'structures/barriers',
      'structures/lights',
      'structures/access',
      'structures/buildings',
      'structures/containers',
      'machines/vehicles',
      'machines/equipment',
      'builders-pickups',
    ]) {
      expect(barrel).toContain(`./${mod}`);
    }
  });

  it('fire spread uses fireSpreadOffset intent helper', () => {
    const create = read('./systems/weapon/create.ts');
    expect(create).toMatch(/\bfireSpreadOffset\b/);
  });

  it('level playable factory is split from procedural kit', () => {
    const level = read('./world/level.ts');
    expect(level).toMatch(/from '\.\/level-kit'/);
    expect(level).toMatch(/\bcreateLevel\b/);
    expect(level).not.toMatch(/const buildQuayCranes\b/);
    const kit = read('./world/level-kit.ts');
    expect(kit).toMatch(/\bbuildQuayCranes\b/);
    expect(kit).toMatch(/\blevelBackdrop\b/);
  });

  it('level mission layer is data-driven (berth4 LevelDef)', () => {
    const level = read('./world/level.ts');
    expect(level).toMatch(/from '\.\/levels'/);
    expect(level).toMatch(/resolveLevelDef/);
    const def = read('./world/levels/berth4.ts');
    expect(def).toMatch(/id: 'berth4'/);
    expect(def).toMatch(/feed_a/);
    expect(def).toMatch(/enemySpawns/);
    expect(def).toMatch(/boardSeconds:\s*4\.2/);
    const game = read('./systems/game.ts');
    expect(game).toMatch(/mergeMissionFlow/);
    expect(game).toMatch(/missionFlow\(\)/);
  });

  it('reload gate routes through canStartReload intent helper', () => {
    const create = read('./systems/weapon/create.ts');
    expect(create).toMatch(/\bcanStartReload\b/);
    const intent = read('./systems/weapon/intent.ts');
    expect(intent).toMatch(/export const canStartReload/);
  });

  it('fx visual runtime is split from procedural synth bank', () => {
    const fx = read('./systems/fx.ts');
    expect(fx).toMatch(/\bcreateFx\b/);
    expect(fx).not.toMatch(/fx-synth/);
    // Audio pulls from synth module directly, not through FX module
    expect(read('./systems/audio.ts')).toMatch(/from '\.\/fx-synth'/);
    expect(fx).not.toMatch(/const fxGenRifleShot\b/);
    expect(fx).not.toMatch(/const fxSoundBank\b/);
    const synth = read('./systems/fx-synth.ts');
    expect(synth).toMatch(/\bfxSoundBank\b/);
    expect(synth).toMatch(/\bfxGenRifleShot\b/);
  });

  it('audio onGameEvent() registers via GameEvents (no raw event string literals)', () => {
    const audio = read('./systems/audio.ts');
    expect(audio).toMatch(/from '\.\.\/core\/events'/);
    expect(audio).toMatch(/onGameEvent\(GameEvents\.WeaponFire/);
    expect(audio).not.toMatch(/onGameEvent\(\s*['"]weapon:fire['"]/);
  });

  it('canonical GameEvents catalog covers every emit/on string literal', () => {
    const catalog = read('./core/events.ts');
    const names = [...catalog.matchAll(/:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(20);

    const unknown: string[] = [];
    for (const [path, src] of sourceEntries) {
      if (path.includes('core/events.ts')) {
        continue;
      }
      for (const match of src.matchAll(/\.(?:emit|on|off)\(\s*['"]([^'"]+)['"]/g)) {
        const lit = match[1] ?? '';
        if (!names.includes(lit)) {
          unknown.push(`${path} → ${lit}`);
        }
      }
    }
    expect(unknown).toEqual([]);
  });

  it('materials/ does not import from render/ or gpu/', () => {
    const violations = sourceEntries
      .filter(([path]) => path.startsWith('./materials/'))
      .filter(([, src]) => /from\s+['"]\.\.\/(?:render|gpu)(?:\/|['"])/.test(src))
      .map(([path]) => path);
    expect(violations).toEqual([]);
  });

  it('props/ never imports from systems/', () => {
    const violations = sourceEntries
      .filter(([path]) => path.startsWith('./props/'))
      .filter(([, src]) => /from\s+['"](?:\.\.\/)+systems(?:\/|['"])/.test(src))
      .map(([path]) => path);
    expect(violations).toEqual([]);
  });

  it('bench GPU probe reads adapterInfo from render.stats() (not WebGL getContext)', () => {
    const boot = read('./boot.ts');
    const gpuRenderer = read('./gpu/renderer.ts');
    expect(boot).toMatch(/adapterInfo/);
    expect(boot).not.toMatch(/getContext\s*\(/);
    expect(boot).not.toMatch(/WEBGL_debug_renderer_info/);
    // gpu.stats() must expose adapterInfo at the top level so render.stats() spreads it.
    expect(gpuRenderer).toMatch(/stats:\s*\(\)\s*=>\s*\{[\s\S]*?adapterInfo/);
  });
});
