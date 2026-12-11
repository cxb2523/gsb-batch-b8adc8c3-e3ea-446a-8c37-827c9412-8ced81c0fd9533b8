import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APP_LOCALES } from './i18n/locale';
import { listLevelIds } from './engine/world/levels';
import { WEAPON_CATALOG } from './engine/systems/weapon/catalog';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const readRoot = (rel: string): string => readFileSync(join(rootDir, rel), 'utf8');

describe('SEO, GEO, and agent-discovery metadata', () => {
  it('index.html has valid JSON-LD graph matching locales and rich FAQ', () => {
    const html = readRoot('index.html');
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match?.[1]).toBeTruthy();

    const parsed = JSON.parse(match![1]!) as {
      '@graph': Array<Record<string, unknown>>;
    };
    const types = parsed['@graph'].map((node) => node['@type']);
    expect(types).toEqual(
      expect.arrayContaining(['Person', 'WebSite', 'VideoGame', 'SoftwareSourceCode', 'FAQPage']),
    );

    const game = parsed['@graph'].find((node) => node['@type'] === 'VideoGame');
    expect([...((game?.['inLanguage'] as string[]) ?? [])].sort()).toEqual([...APP_LOCALES].sort());

    const faq = parsed['@graph'].find((node) => node['@type'] === 'FAQPage');
    const questions = (faq?.['mainEntity'] as unknown[]) ?? [];
    expect(questions.length).toBeGreaterThanOrEqual(6);

    // Semantic fallback inside #shell for non-JS crawlers (visually hidden pre-boot, replaced by mountShell at runtime)
    expect(html).toMatch(
      /<div id="shell">[\s\S]*?<main class="sr-only">[\s\S]*?<h1>[\s\S]*?<\/main>/,
    );
    expect(html).toMatch(/\.sr-only\s*\{/);
    expect(html).toMatch(/background:\s*#0a0a0b/);
    // Discovery alternate links
    expect(html).toMatch(/rel="alternate"[^>]*href="\/llms\.txt"/);
    expect(html).toMatch(/rel="alternate"[^>]*href="\/llms-full\.txt"/);
    expect(html).toMatch(/rel="alternate"[^>]*href="\/meta\.json"/);
  });

  it('public/meta.json stays in exact parity with levels, weapons, and locales', () => {
    const meta = JSON.parse(readRoot('public/meta.json')) as {
      locales: string[];
      levels: Array<{ id: string }>;
      weapons: Array<{ id: string; slot: number; shortName: string; weaponClass: string }>;
      links: Record<string, string>;
    };

    expect([...meta.locales].sort()).toEqual([...APP_LOCALES].sort());
    expect(meta.levels.map((l) => l.id)).toEqual(listLevelIds());
    expect(meta.weapons).toEqual(
      WEAPON_CATALOG.map((w) => ({
        slot: w.slot,
        id: w.id,
        shortName: w.shortName,
        weaponClass: w.weaponClass,
      })),
    );
    expect(meta.links['llms']).toBe('https://cordon.chaxus.com/llms.txt');
    expect(meta.links['llmsFull']).toBe('https://cordon.chaxus.com/llms-full.txt');
  });

  it('llms.txt, llms-full.txt, robots.txt, sitemap.xml, _headers, and manifest are consistent', () => {
    const llms = readRoot('public/llms.txt');
    const llmsFull = readRoot('public/llms-full.txt');
    const robots = readRoot('public/robots.txt');
    const sitemap = readRoot('public/sitemap.xml');
    const headers = readRoot('public/_headers');
    const manifest = JSON.parse(readRoot('public/manifest.webmanifest')) as {
      name: string;
      screenshots?: unknown[];
    };

    expect(llms).toContain('https://cordon.chaxus.com/llms-full.txt');
    expect(llms).toContain('https://cordon.chaxus.com/meta.json');
    for (const id of listLevelIds()) {
      expect(llmsFull).toContain(`\`${id}\``);
    }
    for (const w of WEAPON_CATALOG) {
      expect(llmsFull).toContain(`\`${w.id}\``);
      expect(llmsFull).toContain(w.shortName);
    }

    expect(robots).toMatch(/User-agent:\s*\*\s*\nAllow:\s*\//);
    expect(robots).toContain('Sitemap: https://cordon.chaxus.com/sitemap.xml');
    expect(sitemap).toContain('<loc>https://cordon.chaxus.com/</loc>');
    expect(sitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);

    expect(headers).toContain('Link: </llms.txt>; rel="alternate"; type="text/plain"');
    expect(headers).toContain('/llms-full.txt');
    expect(headers).toContain('/meta.json');
    expect(headers).toContain('Access-Control-Allow-Origin: *');

    expect(manifest.name).toContain('Cordon');
    expect(Array.isArray(manifest.screenshots) && manifest.screenshots.length > 0).toBe(true);
  });
});
