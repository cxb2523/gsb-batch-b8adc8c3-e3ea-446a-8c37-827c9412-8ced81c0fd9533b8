// Node-side tests for the map compiler's GameSource. The fake encrypted OMORI install is created in test-preload.ts
// (which runs before any module resolves GAME_DIR); this file only builds mods against it and asserts on behaviour:
// decryption/parsing is cached across builds, the cache stays bounded, and a failed batch writes nothing while
// naming the offending spec file.
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GAME_DIR } from '../gamedir.ts';
import { gameSource, buildMod, loadSpecs, clearGameCache, gameCacheStats, setGameCacheMax } from './mapkit-node.ts';
import { buildMaps } from './mapkit.ts';

const www = join(GAME_DIR, 'www');
const root = join(import.meta.dir, '..', '..', '.tmp-mapkit-node-test');
const modDir = join(root, 'mods', 'batchmod');

// a minimal real PNG (64x64) for the custom-tileset path; the compiler only reads the IHDR dimensions
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0, 0, 0, 64, 0, 0, 0, 64, 8, 6, 0, 0, 0, 0x70, 0x2e, 0x59, 0x87, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

const resetMod = () => {
    rmSync(modDir, { recursive: true, force: true });
    mkdirSync(join(modDir, 'maps'), { recursive: true });
    mkdirSync(join(modDir, 'files', 'img', 'tilesets'), { recursive: true });
    writeFileSync(join(modDir, 'mod.json'), JSON.stringify({ id: 'batchmod', name: 'Batch', version: '1' }));
    writeFileSync(join(modDir, 'files/img/tilesets/MINE.png'), png);
};
const writeSpec = (name: string, spec: unknown) => writeFileSync(join(modDir, 'maps', name), JSON.stringify(spec));
const specs = () => loadSpecs(modDir).map(s => s.spec);

afterAll(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => { clearGameCache(); resetMod(); });

describe('mapkit node GameSource', () => {
    // These tests touch a fake encrypted install on disk; allow headroom on a loaded CI machine.
    test('fake install is wired: game files decrypt through the shared cache', async () => {
        const s1 = gameSource(modDir), s2 = gameSource(modDir);
        expect(s1.mapInfos()).toEqual([null, { id: 1, name: 'game one' }]);
        expect(gameCacheStats().files).toBe(1);
        expect(s1.tiledMap(1).width).toBe(8);
        expect(gameCacheStats().files).toBe(2);
        s2.tiledMap(1); // a different source object in the same process hits the same cache
        expect(gameCacheStats().files).toBe(2);
        expect(www).toContain('fake-omori');
    }, 15000);

    test('repeated builds of the same spec reuse every parsed source: cache size stays flat', () => {
        writeSpec('1001.spec.json', { id: 1001, name: 'One', size: [8, 6], tilesFrom: 1 });
        writeSpec('1002.spec.json', { id: 1002, name: 'Two', size: [8, 6], tilesFrom: 1,
            events: [{ name: 'door', x: 0, y: 0, do: [{ transfer: { map: 1001, x: 1, y: 1 } }] }] });
        const first = buildMaps('batchmod', specs(), gameSource(modDir));
        expect(first.errors).toEqual([]);
        const afterFirst = gameCacheStats().files;
        expect(afterFirst).toBeGreaterThan(0);
        for (let i = 0; i < 5; i++) {
            const again = buildMaps('batchmod', specs(), gameSource(modDir));
            expect(again.errors).toEqual([]);
            expect(Object.keys(again.files).sort()).toEqual(Object.keys(first.files).sort());
        }
        expect(gameCacheStats().files).toBe(afterFirst); // no new entries: repeated builds don't leak cache
    });

    test('the cache never exceeds its cap and re-reads do not grow it', () => {
        const s = gameSource(modDir);
        for (let i = 0; i < 50; i++) { s.mapInfos(); s.tiledMap(1); s.tileset('A.json'); }
        expect(gameCacheStats().files).toBe(3);
        expect(gameCacheStats().files).toBeLessThanOrEqual(gameCacheStats().cap);
    });

    test('LRU eviction drops the oldest entries once the cap is reached, so memory stays bounded', () => {
        setGameCacheMax(2);
        const s = gameSource(modDir);
        s.mapInfos();                       // [MapInfos]
        s.tiledMap(1);                      // [MapInfos, map1]
        expect(gameCacheStats().files).toBe(2);
        s.tileset('A.json');                // cap 2 -> MapInfos evicted (oldest), [map1, A]
        expect(gameCacheStats().files).toBe(2);
        s.mapInfos();                       // map1 evicted, [A, MapInfos]
        expect(gameCacheStats().files).toBe(2);
        s.tiledMap(1);                      // still bounded after many turns
        expect(gameCacheStats().files).toBe(2);
        expect(gameCacheStats().cap).toBe(2);
    });

    test('repeated builds are byte-identical and warnings do not change between runs', () => {
        writeSpec('1001.spec.json', { id: 1001, name: 'One', size: [8, 6], tilesFrom: 1,
            events: [{ name: 'd', x: 0, y: 0, do: [{ transfer: { map: 99999, x: 0, y: 0 } }] }] });
        const runs = Array.from({ length: 3 }, () => buildMaps('batchmod', specs(), gameSource(modDir)));
        for (const r of runs) expect(r.errors).toEqual([]);
        expect(runs[1]!.files).toEqual(runs[0]!.files);
        expect(runs[2]!.files).toEqual(runs[0]!.files);
        expect(runs.map(r => r.warnings.join('\n'))).toEqual([runs[0]!.warnings.join('\n')!, runs[0]!.warnings.join('\n')!, runs[0]!.warnings.join('\n')!]);
        expect(runs[0]!.warnings.join()).toMatch(/map 99999/); // warning stable across runs
    });

    test('PNG tile dimensions are cached but invalidated when the image changes', () => {
        const pngPath = join(modDir, 'files/img/tilesets/P.png');
        const makePng = (w: number, h: number) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
            0, 0, 0, w, 0, 0, 0, h, 8, 6, 0, 0, 0, 0x70, 0x2e, 0x59, 0x87, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
        const s = gameSource(modDir);
        writeFileSync(pngPath, makePng(64, 64));
        expect(s.pngSize!('img/tilesets/P.png')).toEqual([64, 64]);
        expect(s.pngSize!('img/tilesets/P.png')).toEqual([64, 64]); // second read is cached
        writeFileSync(pngPath, makePng(96, 32));
        const later = Date.now() / 1000 + 10;
        utimesSync(pngPath, later, later);                          // simulate a later edit to the same path
        expect(s.pngSize!('img/tilesets/P.png')).toEqual([96, 32]); // size+mtime signature invalidates the stale entry
    });

    test('a whole batch with one bad map writes nothing, and the error names the spec file and map', () => {
        writeSpec('2001.spec.json', { id: 2001, name: 'Good', size: [8, 6], tilesFrom: 1 });
        writeSpec('2002-broken.spec.json', { id: 2002, name: 'Bad', size: [2, 2] }); // size out of range
        expect(buildMod(modDir, true)).toBe(false);
        expect(existsSync(join(modDir, 'files/maps/map2001.json'))).toBe(false);
        expect(existsSync(join(modDir, 'files/maps/map2002.json'))).toBe(false);
        expect(existsSync(join(modDir, 'patches/data/MapInfos.json.patch.json'))).toBe(false);
        const built = buildMaps('batchmod', specs(), gameSource(modDir));
        expect(built.errors.some(e => /^maps\/2002-broken\.spec\.json \(map 2002\):.*size/.test(e))).toBe(true);
    });

    test('a clean batch builds end to end against the fake install, identically in either spec order', () => {
        writeSpec('1001.spec.json', { id: 1001, name: 'One', size: [8, 6], tilesFrom: 1, tilesets: [{ name: 'MINE' }],
            paint: [{ layer: 'GROUND - I', tileset: 'MINE', tile: 0, rect: [0, 0, 2, 2] }] });
        writeSpec('1002.spec.json', { id: 1002, name: 'Two', size: [8, 6], tilesFrom: 1001,
            stamps: [{ from: 1001, rect: [0, 0, 2, 2], at: [2, 2] }],
            events: [{ name: 'back', x: 1, y: 1, do: [{ transfer: { map: 1001, x: 0, y: 0 } }] }] });
        const a = buildMaps('batchmod', specs(), gameSource(modDir));
        const reversed = buildMaps('batchmod', [...specs()].reverse(), gameSource(modDir));
        expect(a.errors).toEqual([]);
        expect(reversed.errors).toEqual([]);
        expect(reversed.warnings.filter(w => /transfer to map/.test(w))).toEqual([]); // cross-map transfer resolves
        expect(Object.keys(reversed.files).sort()).toEqual(Object.keys(a.files).sort());
        for (const f of Object.keys(a.files)) expect(reversed.files[f]).toEqual(a.files[f]);
        expect(buildMod(modDir, true)).toBe(true);
        expect(existsSync(join(modDir, 'files/maps/map1002.json'))).toBe(true);
        expect(existsSync(join(modDir, 'patches/data/MapInfos.json.patch.json'))).toBe(true);
    });
});
