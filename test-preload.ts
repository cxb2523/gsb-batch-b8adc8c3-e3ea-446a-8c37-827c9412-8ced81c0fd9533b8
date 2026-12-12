// Test preload: point the gamedir module at the fake OMORI install created by mapkit-node.test.ts *before*
// gamedir.ts resolves GAME_DIR at import time. bun test loads preloads before any test file.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ModEngine } from './src/mods/engine.ts';

const root = join(import.meta.dir, '.tmp-mapkit-node-test');
const gameDir = join(root, 'fake-omori');
const www = join(gameDir, 'www');
rmSync(root, { recursive: true, force: true });
mkdirSync(join(www, 'data'), { recursive: true });
mkdirSync(join(www, 'maps'), { recursive: true });
mkdirSync(join(www, 'js'), { recursive: true }); // isGameDir() requires both www/data and www/js
mkdirSync(join(www, 'img', 'tilesets'), { recursive: true });
mkdirSync(join(www, 'img', 'characters'), { recursive: true });
process.env.OMORI_DIR = gameDir;

const KEY = '0123456789abcdef0123456789abcdef';
writeFileSync(join(gameDir, 'Launch_OMORI.bat'), `OMORI.exe --${KEY}\n`);
const enc = new TextEncoder();
const engine = new ModEngine(() => KEY, () => {});
const writeGame = (rel: string, value: unknown) =>
    writeFileSync(join(www, rel), engine.encrypt(enc.encode(JSON.stringify(value))));

const layer = (name: string, w: number, h: number) => ({ type: 'tilelayer', name, width: w, height: h, data: new Array(w * h).fill(0), opacity: 1, visible: true, x: 0, y: 0 });
const baseTiled = { width: 8, height: 6, tilewidth: 32, tileheight: 32,
    tilesets: [{ firstgid: 1, source: 'Tile_Collisions_32x32.json' }, { firstgid: 25, source: 'A.json' }],
    layers: [layer('GROUND - I', 8, 6), layer('COLLISION', 8, 6)] };
const baseData = { width: 8, height: 6, displayName: 'base', note: '', bgm: { name: '', volume: 90, pitch: 100, pan: 0 }, tilesetId: 1, data: new Array(8 * 6 * 6).fill(0), events: [null] };
writeGame('data/MapInfos.KEL', [null, { id: 1, name: 'game one' }]);
writeGame('data/Map001.KEL', baseData);
writeGame('data/CommonEvents.KEL', new Array(11).fill(null));
writeGame('data/System.KEL', { encryptionKey: 'abcdef0123456789abcdef0123456789', switches: new Array(51).fill(null), variables: new Array(51).fill(null) });
writeGame('maps/map1.AUBREY', baseTiled);
writeGame('maps/Tile_Collisions_32x32.AUBREY', { tilecount: 24 });
writeGame('maps/A.AUBREY', { tilecount: 64 });
