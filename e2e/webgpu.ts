import { expect, type LaunchOptions, type Page } from '@playwright/test';

const BASE_WEBGPU_ARGS = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] as const;

const SWIFTSHADER_WEBGPU_ARGS = [
  '--enable-features=Vulkan,WebGPU',
  '--enable-unsafe-swiftshader',
  '--use-vulkan=swiftshader',
  '--use-angle=swiftshader',
  '--disable-vulkan-surface',
] as const;

/**
 * Full Chromium (channel: 'chromium') + SwiftShader Vulkan is required for
 * WebGPU in headless CI (Playwright's default headless_shell does not expose a
 * usable adapter).
 *
 * Only force SwiftShader in CI (or when WEBGPU_SWIFTSHADER=1 is set); forcing
 * `--use-vulkan=swiftshader` / `--use-angle=swiftshader` locally would override
 * a real hardware GPU and slow down or break local runs.
 */
const useSwiftShader = Boolean(process.env['CI'] || process.env['WEBGPU_SWIFTSHADER']);

export const WEBGPU_CHROME_ARGS: readonly string[] = useSwiftShader
  ? [...BASE_WEBGPU_ARGS, ...SWIFTSHADER_WEBGPU_ARGS]
  : [...BASE_WEBGPU_ARGS];

export const webGpuLaunchOptions: LaunchOptions = {
  args: [...WEBGPU_CHROME_ARGS],
};

const throwIfFatal = async (page: Page, phase: string): Promise<void> => {
  const fatal = await page
    .locator('#fatal')
    .isVisible()
    .catch(() => false);
  if (fatal) {
    const text = (await page.locator('#fatal').textContent())?.trim() ?? '';
    throw new Error(`GPU fatal during ${phase}: ${text || '(empty #fatal)'}`);
  }
};

/** Wait for `#boot.done`, failing fast if the GPU fatal banner appears instead. */
export const waitUntilBooted = async (page: Page, timeout = 120_000): Promise<void> => {
  await expect
    .poll(
      async () => {
        await throwIfFatal(page, 'boot');
        const boot = page.locator('#boot');
        const cls = (await boot.getAttribute('class')) ?? '';
        return /\b(?:done|is-done)\b/.test(cls);
      },
      { timeout },
    )
    .toBe(true);
};

/** Deploy then skip the cinematic intro so software-GPU CI reaches `playing` quickly. */
export const deployAndPlay = async (page: Page, query = ''): Promise<void> => {
  await page.goto(`/?q=test&noaudio=1${query}`, { waitUntil: 'domcontentloaded' });
  await waitUntilBooted(page);
  const deploy = page.locator('[data-act="deploy"]');
  await expect(deploy).toBeVisible({ timeout: 30_000 });
  await deploy.click();
  await page.evaluate(() => {
    (
      globalThis as typeof globalThis & {
        __skipIntro?: () => void;
      }
    ).__skipIntro?.();
  });
  await expect
    .poll(
      async () => {
        await throwIfFatal(page, 'deploy');
        return page.evaluate(() => {
          const stats = (
            globalThis as typeof globalThis & {
              __stats?: () => { state?: string };
            }
          ).__stats?.();
          return stats?.state ?? '';
        });
      },
      { timeout: 30_000 },
    )
    .toBe('playing');
};
