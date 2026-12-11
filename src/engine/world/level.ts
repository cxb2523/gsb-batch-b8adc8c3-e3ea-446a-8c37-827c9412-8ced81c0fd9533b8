/**
 * Playable yard level factory + thin re-exports of the procedural kit.
 */
import type { Material, MeshStandardMaterial } from '../three/binds';
import { Group, Mesh, MeshBasicMaterial, Object3D, Vector3 } from '../three/binds';
import type { GameContext } from '../context';
import { createStage } from './stage';
import { buildQuay } from './quay';
import { buildLabelAtlas } from './label-atlas';
import { SHED, buildShed } from './berth4-shed';
import { readDefined, setCastReceiveShadow } from '../core/prelude';
import { jitterRelays, runVariations } from '../core/run-variations';
import { buildDistrict } from './districts';
import { SIGNAL_MAST_CORES, SIGNAL_MAST_HEAD } from '../props/builders-mast';
import { resolveLevelDef, type LevelDef } from './levels';

import { log } from '../core/log';

interface LevelMats {
  names?: readonly string[];
  get(name: string, opts?: object): Material;
  emissive(color?: number, intensity?: number): Material;
  decal(name: string): { material: Material; aspect: number };
  label(text: string, opts?: object): { material: Material; aspect: number };
}
interface LevelHost {
  scene: { add(obj: Object3D): void };
  mats: LevelMats;
  physics?: {
    nav?: { isWalkable(x: number, z: number): boolean };
    addBox?: (min: unknown, max: unknown, opts?: object) => unknown;
  };
}

const isLevelMesh = function isLevelMesh(obj: Object3D): obj is Mesh {
  return (obj as Mesh).isMesh;
};
const isStandardMat = function isStandardMat(mat: Material): mat is MeshStandardMaterial {
  return (mat as MeshStandardMaterial).isMeshStandardMaterial;
};

/**
 * The side length (m) of the merged static scene blocks, allowing frustum culling to skip invisible blocks. 24 m from A/B alternating runs (4 rounds, after expansion of north side yard):
 * - Compared with non-blocking: yard 59→71, shedE 64→92, quay 80→132 fps, 70→65 in the yard channel;
 * - 32 m is slightly better in the old area, but drops to 56 in the yard passage.
 * `?cells=` can temporarily change this value for measurement (0 = no blocking).
 */
const STATIC_MERGE_CELL = 24;

export const createLevel = async function createLevel(raw: GameContext) {
  const ctx = raw as unknown as LevelHost;
  const levelDef: LevelDef = resolveLevelDef(raw.params);
  const levelRoot = new Group();
  levelRoot.name = 'level';
  levelRoot.userData['levelId'] = levelDef.id;
  ctx.scene.add(levelRoot);
  const kit = createStage(raw);
  // 'berth4' has one more warehouse at its base (the storage yard is in the area data); the other levels are only the dock shoreline (LevelDef.base)
  const berth4 = levelDef.base === 'berth4';
  const shedLighting = berth4 ? buildShed(raw, kit) : null;
  buildQuay(raw, kit, levelDef.base !== 'riverbank');
  const districtInteriors = (levelDef.districts ?? []).flatMap((district) =>
    buildDistrict(kit, district),
  );
  if (levelDef.relays.length < 1) {
    throw new Error(`[level] ${levelDef.id} needs at least one objective`);
  }
  const relayMeshes = levelDef.relays.map((relay) =>
    kit.place(
      relay.prop ?? 'relay_node',
      relay.pos[0],
      relay.pos[2],
      relay.yaw,
      { seed: relay.seed },
      relay.pos[1],
    ),
  );
  // The gate that is charged when guarding the point: Like the interaction point, the static part is merged into the scene, and the active part remains under the dynamic root.
  const holdGate = levelDef.hold
    ? kit.place(
        'rail_gate',
        levelDef.hold.gate.at[0],
        levelDef.hold.gate.at[1],
        levelDef.hold.gate.yaw,
      )
    : null;
  // The final signal mast: the same as the gate, the active parts (guard plate, core, searchlight) remain under the dynamic root
  const mastDef = levelDef.mast,
    mastProp = mastDef ? kit.place('signal_mast', mastDef.at[0], mastDef.at[1], mastDef.yaw) : null;
  kit.staticRoot.updateMatrixWorld(true);
  const noMergeObjects: Object3D[] = [];
  kit.staticRoot.traverse((object): void => {
    if (
      object.userData['noMerge'] &&
      !(object.parent && levelHasNoMergeAncestor(object.parent, kit.staticRoot))
    ) {
      noMergeObjects.push(object);
    }
  });
  for (const noMergeObject of noMergeObjects) {
    kit.dynRoot.attach(noMergeObject);
  }
  const staticMaterials = new Set<Material>();
  kit.staticRoot.traverse((object): void => {
    if (isLevelMesh(object) && !Array.isArray(object.material)) {
      staticMaterials.add(object.material);
    }
  });
  const vertexColorSwaps = new Map<Material, Material>();
  for (const material of staticMaterials) {
    if (
      isStandardMat(material) &&
      !material.vertexColors &&
      !material.transparent &&
      material.name &&
      (ctx.mats.names ?? []).includes(material.name)
    ) {
      try {
        const materialOptions = (() => {
          if (material.userData['interior']) {
            return { interior: true };
          }
          return {};
        })();
        if (ctx.mats.get(material.name, materialOptions) !== material) {
          continue;
        }
        const vertexColorMaterial = ctx.mats.get(material.name, {
          ...materialOptions,
          vertexColors: true,
        });
        if (vertexColorMaterial !== material && staticMaterials.has(vertexColorMaterial)) {
          vertexColorSwaps.set(material, vertexColorMaterial);
        }
      } catch (error) {
        log.errorOnce('level: vertex-color material swap', error);
      }
    }
  }
  kit.staticRoot.traverse((object): void => {
    if (!isLevelMesh(object) || Array.isArray(object.material)) {
      return;
    }
    const swappedMaterial = vertexColorSwaps.get(object.material);
    if (swappedMaterial) {
      object.material = swappedMaterial;
    }
    const castShadow =
      !object.material.transparent && !(object.material as MeshBasicMaterial).isMeshBasicMaterial;
    object.castShadow = castShadow;
    object.receiveShadow = !(object.material as MeshBasicMaterial).isMeshBasicMaterial;
  });
  let labelAtlas = { count: 0, update(_a: number | null = null): void {} };
  try {
    labelAtlas = buildLabelAtlas(kit.staticRoot);
  } catch (error: unknown) {
    log.error('[level] label atlas failed', error);
  }
  const mergedRoot = setCastReceiveShadow(kit.staticRoot, {
    cellSize: raw.params?.['cells'] === undefined ? STATIC_MERGE_CELL : +raw.params['cells'],
  });
  mergedRoot.name = 'level-merged';
  levelRoot.add(mergedRoot);
  levelRoot.add(kit.dynRoot);
  for (const relayMesh of holdGate ? [...relayMeshes, holdGate] : relayMeshes) {
    for (let childIndex = relayMesh.children.length - 1; childIndex >= 0; childIndex -= 1) {
      const child = relayMesh.children[childIndex];
      if (child) {
        relayMesh.remove(child);
      }
    }
    kit.dynRoot.add(relayMesh);
  }
  let triangleCount = 0;
  mergedRoot.traverse((object): void => {
    if (isLevelMesh(object)) {
      const geometry = object.geometry;
      const position = geometry.getAttribute('position');
      triangleCount += (geometry.index ? geometry.index.count : position ? position.count : 0) / 3;
    }
  });
  const playerStart = {
      pos: new Vector3(...levelDef.playerStart.pos),
      yaw: levelDef.playerStart.yaw,
    },
    // Labels come from i18n via game.refreshMarkers (ui.relayLabel).
    objectives = levelDef.relays.map((relay, i) => ({
      id: relay.id,
      zone: relay.zone,
      pos: new Vector3(...relay.pos),
      object: readDefined(relayMeshes[i]),
    }));
  // Same-map layout variation: nudge relays in xz (seeded via ctx.rng / ?relayJitter=).
  try {
    const rng = raw.rng;
    if (typeof rng === 'function') {
      jitterRelays(
        objectives,
        () => rng(),
        levelDef.relayJitterM ?? runVariations.layout.relayJitterM,
      );
    }
  } catch (err: unknown) {
    log.error('[level] relay jitter failed', err);
  }
  const enemySpawns = levelDef.enemySpawns.map((spawn) => ({
      pos: new Vector3(...spawn.pos),
      zone: spawn.zone,
      type: spawn.type,
    })),
    zones = levelDef.zones.map((z) => ({
      name: z.name,
      min: [...z.min] as number[],
      max: [...z.max] as number[],
    })),
    // The first one is the warehouse (Berth 4): indoor probes and post-processed indoor dust only recognize the first one (render/index.ts, gpu/post.ts).
    // For levels without warehouse sheds, the first one is the first building in the area data.
    interiorBoxes = [
      ...(berth4
        ? [
            {
              min: new Vector3(SHED.x0, 0, SHED.z0),
              max: new Vector3(SHED.x1, SHED.ridge, SHED.z1),
              // The eaves of the double-slope roof are high; rainwater drips from the outer edge of the box gutter (see berth4-shed.ts for the gutter: the outer edge of the front plate is 0.36 m away from the wall, and the upper edge is 0.14 m below the eaves)
              eave: SHED.eave,
              drip: { out: 0.36, y: SHED.eave - 0.14 },
            },
          ]
        : []),
      ...districtInteriors.map((box) => ({
        min: new Vector3(...box.min),
        max: new Vector3(...box.max),
      })),
    ],
    cinematicPath = levelDef.cinematicPath.map((node) => ({
      pos: [...node.pos],
      look: [...node.look],
    })),
    coverPoints = levelDef.coverPoints.map((p) => new Vector3(...p)),
    navMesh = readDefined(ctx.physics).nav,
    snapToWalkable = (point: { x: number; y: number; z: number }): void => {
      if (
        !(!navMesh || !navMesh.isWalkable || point.y > 0.2 || navMesh.isWalkable(point.x, point.z))
      ) {
        for (const searchRadius of [0.5, 1, 1.5, 2]) {
          for (let directionIndex = 0; directionIndex < 8; directionIndex += 1) {
            const candidateX = point.x + Math.cos(directionIndex * 0.7854) * searchRadius,
              candidateZ = point.z + Math.sin(directionIndex * 0.7854) * searchRadius;
            if (navMesh.isWalkable(candidateX, candidateZ)) {
              point.x = candidateX;
              point.z = candidateZ;
              return;
            }
          }
        }
      }
    };
  coverPoints.forEach(snapToWalkable);
  enemySpawns.forEach((spawn): void => {
    if (spawn.type === 'ground') {
      snapToWalkable(spawn.pos);
    }
  });
  let updateErrorLogged = false;
  return {
    root: levelRoot,
    id: levelDef.id,
    title: levelDef.title,
    def: levelDef,
    mission: levelDef.mission ? { ...levelDef.mission } : undefined,
    playerStart: playerStart,
    objectives: objectives,
    hold:
      levelDef.hold && holdGate
        ? {
            pos: new Vector3(...levelDef.hold.pos),
            radius: levelDef.hold.radius,
            seconds: levelDef.hold.seconds,
            gate: holdGate,
          }
        : null,
    mast:
      mastDef && mastProp
        ? (() => {
            const base = new Vector3(mastDef.at[0], 0, mastDef.at[1]),
              up = new Vector3(0, 1, 0),
              toWorld = (local: readonly [number, number, number]): Vector3 =>
                new Vector3(...local).applyAxisAngle(up, mastDef.yaw).add(base);
            return {
              prop: mastProp,
              pos: base,
              cores: SIGNAL_MAST_CORES.map(toWorld),
              head: toWorld(SIGNAL_MAST_HEAD),
              coreHp: mastDef.coreHp,
              escapeSeconds: mastDef.escapeSeconds,
            };
          })()
        : null,
    extraction: {
      pos: new Vector3(...levelDef.extraction.pos),
      radius: levelDef.extraction.radius,
    },
    enemySpawns: enemySpawns,
    zones: zones,
    interiorBoxes: interiorBoxes,
    cinematicPath: cinematicPath,
    coverPoints: coverPoints,
    skylights: shedLighting?.skylights ?? [],
    shedLights: shedLighting?.lights ?? [],
    vantage: {
      stairsFoot: new Vector3(...levelDef.vantage.stairsFoot),
      roof: new Vector3(...levelDef.vantage.roof),
    },
    stats: {
      labelsAtlased: labelAtlas.count,
      containers: kit.placed.filter((prop): boolean => prop.name.startsWith('container')).length,
      props: kit.placed.length,
      tris: Math.round(triangleCount),
      meshes: mergedRoot.children.length + levelCountMeshes(kit.dynRoot),
    },
    placed: kit.placed,
    groundSurfaceAt(x: number, z: number): 'concrete' | 'metal' {
      return ((): 'concrete' | 'metal' => {
        if (kit.isMetal(x, z)) {
          return 'metal';
        }
        return 'concrete';
      })();
    },
    update(deltaSeconds: number): void {
      shedLighting?.update(deltaSeconds);
      labelAtlas.update(deltaSeconds);
      for (let updaterIndex = 0; updaterIndex < kit.updaters.length; updaterIndex += 1) {
        try {
          const updateProp = kit.updaters[updaterIndex];
          if (updateProp) {
            updateProp(deltaSeconds);
          }
        } catch (error: unknown) {
          if (!updateErrorLogged) {
            updateErrorLogged = true;
            log.error('[level] prop update threw', error);
          }
        }
      }
    },
  };
};
export function levelHasNoMergeAncestor(node: Object3D | null, stopAt: Object3D): boolean {
  for (; node && node !== stopAt;) {
    if (node.userData['noMerge']) {
      return true;
    }
    node = node.parent;
  }
  return false;
}
export function levelCountMeshes(root: Object3D): number {
  let meshCount = 0;
  return (
    root.traverse((object): void => {
      if (isLevelMesh(object)) {
        meshCount += 1;
      }
    }),
    meshCount
  );
}
export const showcaseLevel = async function showcaseLevel(context: GameContext) {
  const level = await createLevel(context);
  const start = level.playerStart?.pos;
  return {
    cam: start ? [start.x, 1.7, start.z] : [-32, 1.7, 6],
    target: [0, 2.4, 6.4],
    update: (deltaSeconds: number): void => {
      level.update(deltaSeconds);
    },
  };
};
export const levelModule = {};

export { levelBackdrop, levelCrane } from './level-kit';
