import { expect, test } from '@playwright/test';
import { deployAndPlay, waitUntilBooted } from './webgpu';

// Gameplay regressions: hold polarity, pool indices, projectile trails.
// WebGPU launchOptions are configured globally in playwright.config.ts.

type Win = typeof globalThis & {
  __G: {
    scene: { traverse(fn: (o: Record<string, unknown>) => void): void };
    input: { gamepad: boolean; move: { y: number } };
    enemies: { debug: { bolts: Array<Record<string, unknown>> } };
  };
};

test.describe('gameplay regressions', () => {
  test('a standard gamepad drives movement', async ({ page }) => {
    await page.addInitScript(() => {
      const buttons = Array.from({ length: 17 }, () => ({
        pressed: false,
        touched: false,
        value: 0,
      }));
      const pad = {
        id: 'test',
        index: 0,
        connected: true,
        mapping: 'standard',
        timestamp: 0,
        axes: [0, -1, 0, 0],
        buttons,
      };
      Object.defineProperty(navigator, 'getGamepads', {
        value: () => [pad, null, null, null],
        configurable: true,
      });
    });
    await deployAndPlay(page);
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const input = (globalThis as Win).__G.input;
            return { gamepad: input.gamepad, forward: input.move.y };
          }),
        { timeout: 20_000 },
      )
      .toEqual({ gamepad: true, forward: 1 });
  });

  test('the sea is a horizontal plane at sea level', async ({ page }) => {
    await deployAndPlay(page);
    const box = await page.evaluate(() => {
      let sea: Record<string, unknown> | null = null;
      (globalThis as Win).__G.scene.traverse((o) => {
        if (o['name'] === 'sea') sea = o;
      });
      const pos = (
        sea as unknown as { geometry: { attributes: { position: { array: Float32Array } } } }
      ).geometry.attributes.position.array;
      let minY = Infinity;
      let maxY = -Infinity;
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < pos.length; i += 3) {
        minX = Math.min(minX, pos[i] ?? 0);
        maxX = Math.max(maxX, pos[i] ?? 0);
        minY = Math.min(minY, pos[i + 1] ?? 0);
        maxY = Math.max(maxY, pos[i + 1] ?? 0);
      }
      return { minX, maxX, minY, spanY: maxY - minY };
    });
    // Flat at sea level (waves are in the shader), from under the quay shore line to near the far clip plane
    expect(box.spanY).toBeLessThan(1e-3);
    expect(box.minY).toBeCloseTo(-1.6, 3);
    expect(box.minX).toBeLessThan(30);
    expect(box.maxX).toBeGreaterThan(800);
  });

  test('every live enemy bolt is drawn from instance 0', async ({ page }) => {
    await deployAndPlay(page);
    const result = await page.evaluate(async () => {
      const G = (globalThis as Win).__G;
      let mesh: { count: number; instanceMatrix: { array: Float32Array } } | null = null;
      G.scene.traverse((o) => {
        const mat = o['material'] as { name?: string } | undefined;
        if (o['isInstancedMesh'] && mat?.name === 'emissive') mesh = o as never;
      });
      const bolts = G.enemies.debug.bolts as Array<{
        active: boolean;
        life: number;
        len: number;
        pos: { set(x: number, y: number, z: number): void };
        dir: { set(x: number, y: number, z: number): void };
        from: { copy(v: unknown): void };
      }>;
      const bolt = bolts.find((b) => !b.active);
      if (!bolt || !mesh) return null;
      bolt.active = true;
      bolt.life = 1.3;
      bolt.len = 0;
      // High up, pointing up: nothing to hit within two frames
      bolt.pos.set(0, 40, 0);
      bolt.dir.set(0, 1, 0);
      bolt.from.copy(bolt.pos);
      await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => requestAnimationFrame(r));
      const m = mesh as { count: number; instanceMatrix: { array: Float32Array } };
      return {
        count: m.count,
        x: m.instanceMatrix.array[12],
        y: m.instanceMatrix.array[13],
        z: m.instanceMatrix.array[14],
      };
    });
    expect(result).not.toBeNull();
    expect(result!.count).toBeGreaterThan(0);
    // Instance 0 is this bolt (legacy code parked instance 0 at world origin)
    expect(result!.x).toBeCloseTo(0, 3);
    expect(result!.y).toBeGreaterThan(39);
    expect(result!.z).toBeCloseTo(0, 3);
  });
});

test('every shader compiles without errors', async ({ page }) => {
  // Renderer awaits shadercheck before the frame loop; boot only finishes after.
  test.setTimeout(240_000);
  await page.goto('/?q=test&noaudio=1&shadercheck=1', { waitUntil: 'domcontentloaded' });
  await waitUntilBooted(page, 180_000);
  const result = await page.evaluate(() => {
    const s = (
      globalThis as typeof globalThis & { __stats?: () => Record<string, unknown> }
    ).__stats?.();
    return (
      (s?.['shaderCheck'] as { done: boolean; modules: number; errors: string[] } | undefined) ??
      null
    );
  });
  expect(result, 'shaderCheck missing from __stats').not.toBeNull();
  expect(result!.done, JSON.stringify(result)).toBe(true);
  expect(result!.errors, result!.errors.join('\n')).toEqual([]);
  // Every shader listed in shader-sources.ts compiled
  expect(result!.modules).toBeGreaterThanOrEqual(59);
});

test('a lost GPU device shows the reload banner and freezes the game', async ({ page }) => {
  await deployAndPlay(page);
  type G = {
    __G: {
      game: { state: string };
      time: { frame: number };
      render: { gpu: { device: GPUDevice } };
    };
  };
  // Destroy device without dispose(): renderer treats it as unexpected loss (same path as driver reset / GPU drop)
  await page.evaluate(() => (globalThis as typeof globalThis & G).__G.render.gpu.device.destroy());
  await expect(page.locator('#fatal')).toBeVisible();
  const frameAt = () => page.evaluate(() => (globalThis as typeof globalThis & G).__G.time.frame);
  const first = await frameAt();
  await page.waitForTimeout(1000);
  expect(await frameAt()).toBe(first);
  expect(await page.evaluate(() => (globalThis as typeof globalThis & G).__G.game.state)).toBe(
    'paused',
  );
  // Banner covers the screen and blocks the pause menu: clicking center ("resume" area) must not unpause
  await page.mouse.click(640, 360);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(await frameAt()).toBe(first);
  expect(await page.evaluate(() => (globalThis as typeof globalThis & G).__G.game.state)).toBe(
    'paused',
  );
});
