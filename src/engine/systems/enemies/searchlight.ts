/**
 * Spotter's searchlight: The one next to the camera, the one below the cloud, is lit to the ground (with a light source placed there).
 * There's only one: there's only a few light sources, the closest to the player Specifically.
 *
 * Following the speed, how much light drops and how far the light is empty) all follow the current values, and 9c reset it with co-location contrasts when redoing spotters.
 */
import { Vector3 } from '../../three/binds';

export interface PooledLight {
  light?: {
    color: { setRGB(r: number, g: number, b: number): void };
    distance: number;
    position: Vector3;
    intensity: number;
  };
}
interface Spotter {
  type: string;
  alive: boolean;
  pos: Vector3;
  sensor: Vector3;
  yaw: number;
  gy: number;
  gimbalPitch: number;
}

/** Lights: warm white; how big the light is (m, range of light sources); brightness on objects and on space.*/
const COLOR = [1, 0.9, 0.75] as const;
const SPOT_REACH = 9;
const BRIGHT = { onSurface: 26, intoAir: 7.8 } as const;
/** How far can the light go (m); how close can the camera be to the spatter (m); how often can the light be retrieved (s); and how slow the light is to follow (/s).*/
const BEAM_RANGE = 14;
const NEAR_CAMERA = 60;
const AIM_EVERY = 0.1;
const FOLLOW = { spot: 12, brightness: 8 } as const;
/** Light spots are placed a little (m) in front of the things that are sighted, with no face on their face (the source of light on its face will explode the small piece).*/
const STANDOFF = 0.6;
/** How far is it going to be?*/
const AIR_SPOT = 8;

export const createSearchlight = (deps: {
  borrow: () => PooledLight | null;
  camera: () => Vector3 | null;
  list: () => readonly Spotter[];
  raycast: (origin: Vector3, dir: Vector3, dist: number) => { dist: number } | null;
}) => {
  let lamp: Required<PooledLight>['light'] | null = null,
    asked = false,
    aimT = 0,
    level = 0;
  const spot = new Vector3(),
    dir = new Vector3();

  /** The closest to the camera is the living Spotter.*/
  const nearest = () => {
    const cam = deps.camera();
    let best: Spotter | null = null,
      bestD = NEAR_CAMERA * NEAR_CAMERA;
    for (const e of deps.list()) {
      if (e.type !== 'spotter' || !e.alive) continue;
      const d = cam ? e.pos.distanceToSquared(cam) : 0;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  };

  return {
    update(dt: number) {
      if (!asked) {
        asked = true;
        // Lights can't be borrowed (return to Null) or test double (no light, even Workshops): No light
        try {
          lamp = deps.borrow()?.light ?? null;
        } catch {
          lamp = null;
        }
        if (lamp) {
          lamp.color.setRGB(...COLOR);
          lamp.distance = SPOT_REACH;
        }
      }
      if (!lamp) return;
      const s = nearest();
      let want = 0;
      if (s) {
        if ((aimT -= dt) <= 0) {
          aimT = AIM_EVERY;
          // The Including Lights are heading towards the Cloud Plateau: the plane's wing is on the other side and the Cloud Plateau is down. Down!
          const yaw = s.yaw + s.gy,
            cp = Math.cos(s.gimbalPitch);
          dir.set(Math.sin(yaw) * cp, -Math.sin(s.gimbalPitch), Math.cos(yaw) * cp).normalize();
          const hit = deps.raycast(s.sensor, dir, BEAM_RANGE);
          spot.copy(s.sensor).addScaledVector(dir, (hit ? hit.dist : AIR_SPOT) - STANDOFF);
          level = hit ? BRIGHT.onSurface : BRIGHT.intoAir;
        }
        want = level;
        lamp.position.lerp(spot, 1 - Math.exp(-FOLLOW.spot * dt));
      }
      lamp.intensity += (want - lamp.intensity) * (1 - Math.exp(-FOLLOW.brightness * dt));
    },
    clear() {
      if (lamp) lamp.intensity = 0;
    },
  };
};
