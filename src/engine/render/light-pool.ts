/**
 * Ephemeral point-light pool (legacy render/index.ts had this; WebGPU port initially missed it):
 * - flash: muzzle flashes, grenades—one-shot lights that linearly dim by TTL;
 * - acquire: borrow a held light (explosion flash, enemy muzzle), release when done.
 * Lights stay in the scene; at intensity 0 extract.ts does not collect them (16 point-light cap).
 */

export type PoolLight = {
  position: { set(x: number, y: number, z: number): unknown };
  color: { set(color: number): unknown };
  distance: number;
  intensity: number;
};

type Slot = {
  light: PoolLight;
  busy: boolean;
  held: boolean;
  ttl: number;
  dur: number;
  peak: number;
};

export const createLightPool = (lights: readonly PoolLight[]) => {
  const slots: Slot[] = lights.map((light) => {
    light.intensity = 0;
    return { light, busy: false, held: false, ttl: 0, dur: 0, peak: 0 };
  });
  return {
    flash(
      pos: { x: number; y: number; z: number },
      color = 0xffc880,
      intensity = 30,
      distance = 10,
      duration = 0.06,
    ): void {
      // Prefer idle slots; if all busy, steal the dimmest non-held flash
      const slot =
        slots.find((s) => !s.busy) ?? slots.filter((s) => !s.held).sort((a, b) => a.ttl - b.ttl)[0];
      if (!slot) return;
      slot.light.position.set(pos.x, pos.y, pos.z);
      slot.light.color.set(color);
      slot.light.distance = distance;
      slot.light.intensity = intensity;
      Object.assign(slot, {
        busy: true,
        held: false,
        ttl: duration,
        dur: Math.max(duration, 1e-3),
        peak: intensity,
      });
    },
    acquire(): { light: PoolLight; release(): void } | null {
      const slot = slots.find((s) => !s.busy);
      if (!slot) return null;
      Object.assign(slot, { busy: true, held: true });
      slot.light.intensity = 0;
      return {
        light: slot.light,
        release(): void {
          Object.assign(slot, { busy: false, held: false });
          slot.light.intensity = 0;
        },
      };
    },
    update(dt: number): void {
      for (const s of slots) {
        if (!s.busy || s.held) continue;
        s.ttl -= dt;
        if (s.ttl <= 0) {
          s.busy = false;
          s.light.intensity = 0;
        } else {
          s.light.intensity = s.peak * (s.ttl / s.dur);
        }
      }
    },
  };
};
