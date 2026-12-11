import { expect, test, type Page } from '@playwright/test';
import { waitUntilBooted } from './webgpu';

const FATAL_PAGE =
  /ChunkLoadError|Loading chunk \d+ failed|Failed to fetch dynamically imported module/i;

// Runtime is WebGPU-only: full Chromium + WebGPU launchOptions live in playwright.config.ts.

const attachCollectors = (page: Page): { pageErrors: string[] } => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => {
    pageErrors.push(String(error));
  });
  return { pageErrors };
};

const settleFrames = async (page: Page, frames = 8): Promise<void> => {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i += 1) {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    }
  }, frames);
};

const hardPageHits = (errors: readonly string[]): string[] =>
  errors.filter((text) => FATAL_PAGE.test(text));

/** The boot subtitle stays fixed; readiness is `#boot.done` (and `__stats` for probes). */
const waitUntilReady = async (page: Page): Promise<void> => {
  await waitUntilBooted(page);
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const stats = (globalThis as typeof globalThis & { __stats?: unknown }).__stats;
          return typeof stats === 'function';
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
};

test.describe('playable smoke', () => {
  test('reaches Ready', async ({ page }) => {
    test.setTimeout(180_000);
    const { pageErrors } = attachCollectors(page);
    await page.goto('/?q=test&noaudio=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#app')).toBeAttached();
    await waitUntilReady(page);
    await page.locator('#view').click({ force: true });
    await settleFrames(page);
    await expect(page.locator('canvas').first()).toBeAttached();
    expect(hardPageHits(pageErrors), pageErrors.join('\n')).toEqual([]);
  });

  test('Deploy does not auto-fire for ~500ms without LMB', async ({ page }) => {
    test.setTimeout(180_000);
    const { pageErrors } = attachCollectors(page);
    // Soft-GL: use test quality so intro→playing can finish inside the probe window.
    // Visual presets stay cinematic in production; this only speeds the CI smoke path.
    await page.goto('/?q=test&noaudio=1', { waitUntil: 'domcontentloaded' });
    await waitUntilReady(page);
    const deploy = page.locator('[data-act="deploy"]');
    await expect(deploy).toBeVisible({ timeout: 30_000 });
    await deploy.click();
    // Deploy must leave sticky LMB cleared; skip cinematic intro so soft-GL reaches
    // `playing` without waiting minutes for 3.5s of capped game-time.
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const stats = (
              globalThis as typeof globalThis & {
                __stats?: () => { state?: string };
              }
            ).__stats?.();
            return stats?.state ?? '';
          }),
        { timeout: 30_000 },
      )
      .toMatch(/^(intro|playing)$/);
    await page.evaluate(() => {
      (
        globalThis as typeof globalThis & {
          __skipIntro?: () => void;
        }
      ).__skipIntro?.();
    });
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const stats = (
              globalThis as typeof globalThis & {
                __stats?: () => { state?: string };
              }
            ).__stats?.();
            return stats?.state ?? '';
          }),
        { timeout: 30_000 },
      )
      .toBe('playing');
    const before = await page.evaluate(() => {
      const stats = (
        globalThis as typeof globalThis & {
          __stats?: () => { shots?: number; ammo?: number | null };
        }
      ).__stats?.();
      return { shots: stats?.shots ?? 0, ammo: stats?.ammo ?? null };
    });
    await page.waitForTimeout(500);
    await settleFrames(page, 12);
    const after = await page.evaluate(() => {
      const stats = (
        globalThis as typeof globalThis & {
          __stats?: () => { shots?: number; ammo?: number | null };
        }
      ).__stats?.();
      return { shots: stats?.shots ?? 0, ammo: stats?.ammo ?? null };
    });
    expect(after.shots, 'shots must stay at 0 without LMB after Deploy').toBe(before.shots);
    expect(after.shots).toBe(0);
    if (before.ammo !== null && after.ammo !== null) {
      expect(after.ammo, 'ammo must not drop without LMB after Deploy').toBe(before.ammo);
    }
    expect(hardPageHits(pageErrors), pageErrors.join('\n')).toEqual([]);
  });
});
