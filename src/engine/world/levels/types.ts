/**
 * Authorable level definition — mission layer (spawns, objectives, cine),
 * not the procedural set-dressing builders in props/.
 */

export type Vec3Tuple = readonly [number, number, number];
export type Vec2Tuple = readonly [number, number];

export type LevelRelayDef = {
  id: string;
  zone: string;
  /** World position for objective + relay mesh place(). */
  pos: Vec3Tuple;
  /** Yaw (radians) for place(). */
  yaw: number;
  /** Placement seed for procedural mesh variation. */
  seed: number;
  /** Which part to put (requires userData.setState: 'live' / 'cutting' / 'cut'). Not writing is relay 'relay_node'. */
  prop?: string;
};

/**
 * After all interaction points are completed and before evacuation, a period of guarding: stand within the radius meter around pos and accumulate seconds (if you leave, you will slowly retreat).
 * During this period, the enemy came up in waves. gate is the gate (part 'rail_gate') that is charged when guarding the point, and will be opened after the guard is full.
 */
export type LevelHoldDef = {
  pos: Vec3Tuple;
  radius: number;
  seconds: number;
  gate: { at: Vec2Tuple; yaw: number };
};

/**
 * The final signal mast (part 'signal_mast'): After all interaction points are completed, the shield is opened, and each of the three cores has coreHp blood.
 * When the searchlight scans the player, call the searchlight from near the mast; after all the cores are destroyed, the mast will fall down, and escapeSeconds must reach the evacuation point within seconds.
 */
export type LevelMastDef = {
  at: Vec2Tuple;
  yaw: number;
  coreHp: number;
  escapeSeconds: number;
};

export type LevelSpawnDef = {
  /** 'ground' (lurcher) or 'air' (spotter). */
  type: 'ground' | 'air';
  zone: string;
  pos: Vec3Tuple;
};

export type LevelZoneDef = {
  name: string;
  min: Vec2Tuple;
  max: Vec2Tuple;
};

export type LevelCineNode = {
  pos: number[];
  look: number[];
};

/** Timing / interaction knobs scoped to this map (overrides HUD defaults). */
export type LevelMissionDef = {
  introSeconds?: number;
  retryIntroSeconds?: number;
  interactRange?: number;
  interactFacing?: number;
  cutSeconds?: number;
  spawnFar?: number;
  boardSeconds?: number;
  boardMinAlive?: number;
  titleSpeed?: number;
  titleFov?: number;
};

/**
 * Terrain: walkable range (xz), the boundary between land and sea (x ≤ quayX is land, and beyond is sea), the height of the ground and sea,
 * And the rectangle covered by the pathfinding grid (slightly larger than the walkable range; the edges of the grid and outside the dock are all unwalkable).
 */
export type LevelTerrainDef = {
  min: Vec2Tuple;
  max: Vec2Tuple;
  quayX: number;
  groundY: number;
  seaY: number;
  nav: { min: Vec2Tuple; max: Vec2Tuple };
};

/** The build parameters of the part (props opts of the build function: seed, color, doors...). */
export type DistrictPieceOpts = Readonly<Record<string, string | number | boolean>>;

/** A part in the district is placed in the scene using the props placement tool in world/districts.ts. The coordinates at are xz and y is the base height. */
export type DistrictPiece =
  | {
      kind: 'place';
      name: string;
      at: Vec2Tuple;
      yaw?: number;
      y?: number;
      opts?: DistrictPieceOpts;
      /** When registering fence posts: subsequent fences passing through this area will no longer erect their own posts (for gate posts, they must be arranged in front of the fence). */
      post?: boolean;
    }
  | {
      kind: 'stack';
      at: Vec2Tuple;
      /** From bottom to top: [Size 20 / 40 ft, Color, Options]. */
      items: ReadonlyArray<readonly [20 | 40, string, DistrictPieceOpts?]>;
      yaw?: number;
      /** The amount of misalignment of the upper boxes (0 = neatly packed). */
      jitter?: number;
    }
  | { kind: 'stairs'; at: Vec2Tuple; yaw?: number; y?: number; seed?: number }
  | { kind: 'catwalk'; at: Vec2Tuple; yaw?: number; y?: number; seed?: number }
  | { kind: 'fence'; from: Vec2Tuple; to: Vec2Tuple; seed: number }
  /**
   * A spot light (warm color, same as the ceiling light of the shed). The renderer uses up to 16 lights (gpu/scene-draw.ts MAX_POINT_LIGHTS),
   * Take the first 16 lights according to the scene traversal order, and count them before adding lights.
   */
  | { kind: 'light'; at: Vec2Tuple; y: number; intensity?: number; distance?: number }
  /**
   * A painted line on the ground (either along x or along z), dashed when dash > 0: each segment is dash long and dash apart.
   * The marking lines of the Berth 4 yard are drawn in the ground map (world/berth4-ground.ts), which only covers x −40..30 and z −30..30. This is used for other areas.
   */
  | {
      kind: 'line';
      from: Vec2Tuple;
      to: Vec2Tuple;
      width: number;
      color: 'yellow' | 'white';
      dash?: number;
    }
  /** A steel column (supporting a walkway or the like) has only an appearance and no collision body. */
  | { kind: 'post'; at: Vec2Tuple; height: number }
  | LevelBuildingDef;

/** An opening in the wall: side is which wall, at is the offset of the center of the opening relative to the midpoint of the wall along the wall direction, width, from y0 to y1. */
export type BuildingOpening = {
  side: 'n' | 's' | 'e' | 'w';
  at: number;
  width: number;
  y0: number;
  y1: number;
  /** Window left unglazed (no glass, no collider): a broken panel the player can step or drop through. */
  open?: boolean;
};

/**
 * Building that can be walked in: rectangular exterior wall (lower section concrete, upper section profiled steel plate, same as warehouse shed), doors and windows, and roof.
 * When storeys > 1, each floor is STOREY_HEIGHT high, leaving a stairwell on the floor, and the stairs alternate layer by layer in two side-by-side passages.
 * The inside will be counted as indoor (rain, standing water, and reverberation are treated as indoor).
 */
export type LevelBuildingDef = {
  kind: 'building';
  at: Vec2Tuple;
  /** Exterior wall dimensions [x-direction, z-direction]. */
  size: Vec2Tuple;
  /** The floor height of a single-storey building; ignored when there are multiple floors, use storeys × STOREY_HEIGHT (world/building.ts). */
  height?: number;
  storeys?: number;
  openings: readonly BuildingOpening[];
};

/** Area: an area made up of part data. */
export type LevelDistrictDef = {
  id: string;
  pieces: readonly DistrictPiece[];
};

/**
 * Control your own lighting (such as evening, night). Items that are not written use the default: sunConfig and skyPalette of core/prelude.
 * The ambient light and view model fill light of render/index.ts, and the later exposure. Colors are linear RGB.
 */
export type LevelLightingDef = {
  sunDir?: Vec3Tuple;
  sunColor?: Vec3Tuple;
  sunIntensity?: number;
  zenith?: Vec3Tuple;
  horizon?: Vec3Tuple;
  horizonAway?: Vec3Tuple;
  fog?: Vec3Tuple;
  envIntensity?: number;
  viewFill?: number;
  exposure?: number;
  /** The multiplier of the sunset’s warm color in the sky (default 1): lower the level in evening and cloudy days to prevent the sky from always being orange. */
  skyWarmth?: number;
  /** Hue multiplier for clear sky parts (default [1, 1, 1]). */
  skyTint?: Vec3Tuple;
};

export type LevelDef = {
  id: string;
  /**
   * foundation outside the area. 'berth4': Add a shed to the dock shoreline (world/berth4-shed*.ts), and draw yard markings, puddles and ruts on the ground
   * (world/berth4-ground.ts, generated according to the data of levels/berth4-yard.ts);
   * 'quay': There is only the dock shoreline (kerbs, boarding ladders, fenders, bollards, crane tracks) shared by all levels, and the rest are all close to the area;
   * 'riverbank': The same shoreline is used as a riverbank, and the dock items (boarding ladders, bitts, fenders, crane tracks, cranes, freighters, response ships, and the port skyline in the background) are not placed.
   * The distant view is changed to the inland industrial area (world/inland-backdrop.ts).
   */
  base: 'berth4' | 'quay' | 'riverbank';
  /** Display / debug name. */
  title: string;
  terrain: LevelTerrainDef;
  playerStart: { pos: Vec3Tuple; yaw: number };
  /** Interaction points (relay, access card...), in any order, at least one. */
  relays: readonly LevelRelayDef[];
  hold?: LevelHoldDef;
  mast?: LevelMastDef;
  extraction: { pos: Vec3Tuple; radius: number };
  enemySpawns: readonly LevelSpawnDef[];
  zones: readonly LevelZoneDef[];
  cinematicPath: readonly LevelCineNode[];
  coverPoints: readonly Vec3Tuple[];
  vantage: {
    stairsFoot: Vec3Tuple;
    roof: Vec3Tuple;
  };
  /** The amplitude of random movement of each relay (m); if not specified, use the default value of run-variations. The level where the relay is in the house is set to 0 to avoid pushing into the wall. */
  relayJitterM?: number;
  /** Place a few ammunition boxes and medical kits in each game, and select the location from coverPoints (systems/pickups.ts); if not specified, use the default number. */
  pickups?: { ammo: number; med: number };
  /** Areas arranged according to data. */
  districts?: readonly LevelDistrictDef[];
  lighting?: LevelLightingDef;
  /** Optional mission timing; merged over HUD defaults at runtime. */
  mission?: LevelMissionDef;
};
