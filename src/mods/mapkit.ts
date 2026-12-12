// Map & event authoring kit: compiles small declarative specs (maps/<id>.spec.json in a mod) into the files the
// game actually reads, so nobody needs RPG Maker or Tiled:
//   files/maps/map<ID>.json        Tiled tile layers (what you see + the COLLISION layer)
//   files/data/Map<ID>.json        RPG Maker map properties + events
//   files/languages/en/<mod>_map<ID>.yml   dialogue for every {say} command
//   patches/data/MapInfos.json.patch.json  registers the new map ids
// Pure functions over a GameSource, so they are unit-testable and run in Bun or the browser.
//
// A build is one whole batch: every spec in the mod is resolved together, so any map can stamp from, base on,
// paint with tilesets declared by, or transfer to any other map in the same batch regardless of file order.
// Nothing is returned as written output when any map has an error, and every diagnostic names its spec file.

export interface GameSource {
    tiledMap(id: number): any;                     // maps/map<id>.json
    mapData(id: number): any;                      // data/Map<ID>.json
    mapInfos(): any[];                             // data/MapInfos.json
    tileset(source: string): any | null;           // maps/<source>
    commonEventCount(): number;
    systemCounts(): { switches: number; variables: number } | null;
    assetExists(rel: string): boolean;             // e.g. "img/characters/FA_KEL.png"
    pngSize?(rel: string): [number, number] | null; // size of a PNG shipped by the mod being built
}

export type Cond = { switch?: number | number[]; notSwitch?: number | number[]; variable?: [number, '==' | '>=' | '<=' | '>' | '<' | '!=', number]; self?: string; notSelf?: string; item?: number };
export type Cmd =
    | { say: string | string[] }
    | { switch: number; to?: boolean }
    | { variable: number; op?: 'set' | 'add' | 'sub'; value: number }
    | { self: string; to?: boolean }
    | { gold: number }
    | { item: number; count?: number }
    | { transfer: { map: number; x: number; y: number; dir?: 2 | 4 | 6 | 8 } }
    | { wait: number }
    | { se: string | { name: string; volume?: number; pitch?: number } }
    | { bgm: string | { name: string; volume?: number; pitch?: number } }
    | { common: number }
    | { plugin: string }
    | { script: string | string[] }
    | { comment: string }
    | { fade: 'out' | 'in' }
    | { erase: true }
    | { if: Cond | string; then: Cmd[]; else?: Cmd[] };

export interface PageSpec {
    if?: Cond;
    sprite?: string | { name: string; index?: number; dir?: 2 | 4 | 6 | 8; pattern?: 0 | 1 | 2 };
    trigger?: 'action' | 'touch' | 'event-touch' | 'auto' | 'parallel';
    priority?: 'below' | 'same' | 'above';
    through?: boolean; walkAnime?: boolean; stepAnime?: boolean; directionFix?: boolean;
    do?: Cmd[];
}
export interface EventSpec extends PageSpec { name: string; x: number; y: number; note?: string; pages?: PageSpec[] }
export interface Stamp { from: number; rect: [number, number, number, number]; at: [number, number] }
export interface PaintSpec { layer: string; tileset: string; tile?: number; rect?: [number, number, number, number]; at?: [number, number]; tiles?: (number | null)[][] }
export interface MapSpec {
    id: number; name?: string; size?: [number, number];
    base?: number;                 // start from this existing map (same id = edit that map in place, keeping its events)
    removeEvents?: number[];       // with base: event ids to delete
    tilesets?: { name: string }[]; // PNGs at files/img/tilesets/<name>.png become usable tilesets
    paint?: PaintSpec[];           // place tiles from a tileset (the game's, another batch map's, or yours) on a named layer
    tilesFrom?: number;            // map whose tilesets/layers to use (default 13); may be another map in this batch
    stamps?: Stamp[];              // rectangles copied from a map; "from" may be another map in this batch
    blocked?: string[];            // rows: '#' blocked, '.' open, anything else untouched
    bgm?: string | { name: string; volume?: number; pitch?: number };
    note?: string;
    events?: EventSpec[];
    /** Source label (usually maps/<file>.spec.json), set by the loader so diagnostics name the exact file. */
    source?: string;
}

export interface Built { files: Record<string, string>; infos: { id: number; name: string }[]; errors: string[]; warnings: string[] }

const DIRS = [2, 4, 6, 8];
const TRIGGERS = { action: 0, touch: 1, 'event-touch': 2, auto: 3, parallel: 4 } as const;
const PRIORITY = { below: 0, same: 1, above: 2 } as const;
const OPS = { '==': 0, '>=': 1, '<=': 2, '>': 3, '<': 4, '!=': 5 } as const;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const audio = (a: string | { name: string; volume?: number; pitch?: number }) => typeof a === 'string' ? { name: a, volume: 90, pitch: 100, pan: 0 } : { name: a.name, volume: a.volume ?? 90, pitch: a.pitch ?? 100, pan: 0 };

// ------------------------------------------------------------------ tiled map
export const collisionGid = (map: any): number => {
    const ts = (map.tilesets as any[]).find(t => /Tile_Collisions/i.test(t.source ?? ''));
    return ts ? ts.firstgid : 0;
};
const isCollisionLayer = (l: any) => /^collision$/i.test(l.name);

function localRef(map: any, gid: number): { source: string; local: number } | null {
    const sets = [...map.tilesets].sort((a: any, b: any) => b.firstgid - a.firstgid);
    const ts = sets.find((t: any) => gid >= t.firstgid);
    return ts ? { source: ts.source, local: gid - ts.firstgid } : null;
}

export function newTiledMap(base: any, w: number, h: number): any {
    const m = clone(base);
    m.width = w; m.height = h;
    m.layers = (m.layers as any[]).map(l => l.type === 'tilelayer'
        ? { ...l, width: w, height: h, data: new Array(w * h).fill(0) }
        : { ...l, objects: [] });
    return m;
}

/** Reads a tiled map (game or batch-built), memoized so a source used by many maps is parsed once. */
export interface MapResolver {
    tiledMap(id: number): any;
    mapData(id: number): any;
    tileset(source: string): any | null;
    commonEventCount(): number;
}

function ensureTileset(dst: any, source: string, resolver: MapResolver): number {
    const have = (dst.tilesets as any[]).find(t => t.source === source);
    if (have) return have.firstgid;
    const def = resolver.tileset(source);
    const next = Math.max(1, ...(dst.tilesets as any[]).map(t => t.firstgid + (resolver.tileset(t.source)?.tilecount ?? 1024)));
    dst.tilesets.push({ firstgid: next, source });
    if (!def) throw new Error(`tileset ${source} not found in the game or this mod`);
    return next;
}

function stamp(dst: any, s: Stamp, resolver: MapResolver, fail: (m: string) => void) {
    let from: any;
    try { from = resolver.tiledMap(s.from); } catch (e) { fail(`stamp: cannot read map ${s.from}: ${(e as Error).message}`); return; }
    const [rx, ry, rw, rh] = s.rect, [ax, ay] = s.at;
    if (rx < 0 || ry < 0 || rx + rw > from.width || ry + rh > from.height) { fail(`stamp: rect ${s.rect} is outside map ${s.from} (${from.width}x${from.height})`); return; }
    if (ax < 0 || ay < 0 || ax + rw > dst.width || ay + rh > dst.height) { fail(`stamp: ${rw}x${rh} at ${s.at} does not fit the ${dst.width}x${dst.height} map`); return; }
    const dstCol = collisionGid(dst), srcCol = collisionGid(from);
    for (const sl of from.layers as any[]) {
        if (sl.type !== 'tilelayer') continue;
        const dl = (dst.layers as any[]).find(l => l.type === 'tilelayer' && l.name === sl.name);
        if (!dl) continue;
        for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
            const gid = sl.data[(ry + y) * from.width + rx + x] as number;
            const di = (ay + y) * dst.width + ax + x;
            if (isCollisionLayer(sl)) { dl.data[di] = gid ? dstCol + (gid - srcCol) : 0; continue; }
            if (!gid) continue;
            const ref = localRef(from, gid);
            if (!ref) continue;
            dl.data[di] = ensureTileset(dst, ref.source, resolver) + ref.local;
        }
    }
}

function applyBlocked(dst: any, rows: string[], fail: (m: string) => void) {
    const col = (dst.layers as any[]).find(isCollisionLayer);
    const gid = collisionGid(dst);
    if (!col || !gid) { fail('blocked: the base map has no COLLISION layer / collision tileset'); return; }
    if (rows.length > dst.height) fail(`blocked: ${rows.length} rows but the map is ${dst.height} tall`);
    rows.forEach((row, y) => {
        if ([...row].length > dst.width) fail(`blocked: row ${y} is ${[...row].length} wide but the map is ${dst.width}`);
        [...row].forEach((ch, x) => { if (x < dst.width && y < dst.height) { if (ch === '#') col.data[y * dst.width + x] = gid; else if (ch === '.') col.data[y * dst.width + x] = 0; } });
    });
}

// ------------------------------------------------------------------ events
class Ctx {
    messages: string[] = [];
    constructor(public file: string, public warn: (m: string) => void, public err: (m: string) => void, public src: MapResolver, public mapIds: Set<number>) {}
    say(text: string) { this.messages.push(text); return `${this.file}.message_${this.messages.length - 1}`; }
}
type Command = { code: number; indent: number; parameters: unknown[] };

function cond(c: Cond | string, ctx: Ctx): unknown[] {
    if (typeof c === 'string') return [12, c];
    const one = (v: number | number[] | undefined) => (Array.isArray(v) ? v[0] : v);
    if (c.switch !== undefined) return [0, one(c.switch), 0];
    if (c.notSwitch !== undefined) return [0, one(c.notSwitch), 1];
    if (c.variable) return [1, c.variable[0], 0, c.variable[2], OPS[c.variable[1]] ?? 0];
    if (c.self) return [2, c.self, 0];
    if (c.notSelf) return [2, c.notSelf, 1];
    if (c.item !== undefined) return [8, c.item];
    ctx.err('empty condition in {if}'); return [12, 'true'];
}

function compile(cmds: Cmd[] | undefined, indent: number, ctx: Ctx, out: Command[]) {
    const push = (code: number, ...parameters: unknown[]) => out.push({ code, indent, parameters });
    for (const c of cmds ?? []) {
        const k = c as any;
        if ('say' in k) for (const t of ([] as string[]).concat(k.say)) push(356, `ShowMessage ${ctx.say(t)}`);
        else if ('if' in k) {
            push(111, ...cond(k.if, ctx));
            compile(k.then, indent + 1, ctx, out);
            if (k.else?.length) { push(411); compile(k.else, indent + 1, ctx, out); }
            push(412);
        }
        else if ('transfer' in k) {
            const t = k.transfer;
            if (!ctx.mapIds.has(t.map)) ctx.warn(`transfer to map ${t.map}, which is neither a game map nor built by this mod`);
            push(201, 0, t.map, t.x, t.y, t.dir ?? 2, 0);
        }
        else if ('switch' in k) push(121, k.switch, k.switch, k.to === false ? 1 : 0);
        else if ('variable' in k) push(122, k.variable, k.variable, k.op === 'add' ? 1 : k.op === 'sub' ? 2 : 0, 0, k.value);
        else if ('self' in k) push(123, k.self, k.to === false ? 1 : 0);
        else if ('gold' in k) push(125, k.gold < 0 ? 1 : 0, 0, Math.abs(k.gold));
        else if ('item' in k) { const n = k.count ?? 1; push(126, k.item, n < 0 ? 1 : 0, 0, Math.abs(n)); }
        else if ('wait' in k) push(230, k.wait);
        else if ('se' in k) push(250, audio(k.se), 0);
        else if ('bgm' in k) push(241, audio(k.bgm));
        else if ('common' in k) { if (k.common < 1 || k.common > ctx.src.commonEventCount()) ctx.warn(`common event ${k.common} does not exist`); push(117, k.common); }
        else if ('plugin' in k) push(356, k.plugin);
        else if ('script' in k) ([] as string[]).concat(k.script).forEach((line, i) => push(i ? 655 : 355, line));
        else if ('comment' in k) push(108, k.comment);
        else if ('fade' in k) push(k.fade === 'out' ? 221 : 222);
        else if ('erase' in k) push(214);
        else ctx.err(`unknown command ${JSON.stringify(c)}`);
    }
}

function pageCond(c: Cond | undefined, ctx: Ctx, sys: ReturnType<GameSource['systemCounts']>) {
    const o = { actorId: 1, actorValid: false, itemId: 1, itemValid: false, selfSwitchCh: 'A', selfSwitchValid: false, switch1Id: 1, switch1Valid: false, switch2Id: 1, switch2Valid: false, variableId: 1, variableValid: false, variableValue: 0 };
    if (!c) return o;
    const sw = (v: number | number[] | undefined) => ([] as number[]).concat(v ?? []);
    const on = sw(c.switch);
    if (on[0] !== undefined) { o.switch1Id = on[0]; o.switch1Valid = true; }
    if (on[1] !== undefined) { o.switch2Id = on[1]; o.switch2Valid = true; }
    if (c.notSwitch !== undefined) ctx.err('page "if" cannot use notSwitch (RPG Maker pages only test "ON"); use an {if} command inside the page instead');
    if (c.variable) { if (c.variable[1] !== '>=') ctx.err('page "if" variable conditions only support ">=" (RPG Maker limitation)'); o.variableId = c.variable[0]; o.variableValid = true; o.variableValue = c.variable[2]; }
    if (c.self) { o.selfSwitchCh = c.self; o.selfSwitchValid = true; }
    if (c.item !== undefined) { o.itemId = c.item; o.itemValid = true; }
    if (sys) for (const s of on) if (s < 1 || s > sys.switches) ctx.warn(`switch ${s} is outside the game's ${sys.switches} switches`);
    return o;
}

function pageOf(p: PageSpec, ev: EventSpec, ctx: Ctx, sys: ReturnType<GameSource['systemCounts']>, src: GameSource) {
    const sprite = p.sprite ?? ev.sprite;
    const sp = typeof sprite === 'string' ? { name: sprite } : sprite;
    if (sp?.name && !src.assetExists(`img/characters/${sp.name}.png`)) ctx.warn(`sprite "${sp.name}" not found in the game or this mod (img/characters/${sp.name}.png)`);
    const list: Command[] = [];
    compile(p.do, 0, ctx, list);
    list.push({ code: 0, indent: 0, parameters: [] });
    const trig = p.trigger ?? ev.trigger ?? 'action';
    return {
        conditions: pageCond(p.if, ctx, sys),
        directionFix: p.directionFix ?? false,
        image: { tileId: 0, characterName: sp?.name ?? '', direction: sp?.dir ?? 2, pattern: sp?.pattern ?? 1, characterIndex: sp?.index ?? 0 },
        list, moveFrequency: 3,
        moveRoute: { list: [{ code: 0, parameters: [] }], repeat: true, skippable: false, wait: false },
        moveSpeed: 3, moveType: 0,
        priorityType: PRIORITY[p.priority ?? ev.priority ?? (sp?.name ? 'same' : 'below')],
        stepAnime: p.stepAnime ?? false, through: p.through ?? ev.through ?? false,
        trigger: TRIGGERS[trig], walkAnime: p.walkAnime ?? true,
    };
}

const yamlStr = (s: string) => JSON.stringify(s);

// ------------------------------------------------------------------ build
export function validateSpec(spec: MapSpec, fail: (m: string) => void) {
    if (!Number.isInteger(spec.id) || spec.id < 1) fail('id must be a positive integer');
    if (spec.base === undefined && !spec.name) fail('name is required');
    if (spec.base === undefined && !spec.size) fail('size is required (or set "base" to start from an existing map)');
    if (spec.size && (!Array.isArray(spec.size) || spec.size.length !== 2 || spec.size.some(n => !Number.isInteger(n) || n < 5 || n > 300))) fail('size must be [width, height], each 5..300');
}

/** Tiled tileset description for a PNG in the mod: 32px tiles laid out in columns. */
export function tilesetJson(name: string, imageW: number, imageH: number) {
    const columns = Math.floor(imageW / 32), rows = Math.floor(imageH / 32);
    return { columns, image: `../img/tilesets/${name}.png`, imageheight: imageH, imagewidth: imageW, margin: 0, name, spacing: 0, tilecount: columns * rows, tileheight: 32, tiles: {}, tilewidth: 32, type: 'tileset' };
}

function paint(dst: any, p: PaintSpec, resolver: MapResolver, fail: (m: string) => void) {
    const layer = (dst.layers as any[]).find(l => l.type === 'tilelayer' && l.name === p.layer);
    if (!layer) { fail(`paint: no layer "${p.layer}" (layers: ${(dst.layers as any[]).filter(l => l.type === 'tilelayer').map(l => l.name).join(', ')})`); return; }
    if (isCollisionLayer(layer)) { fail('paint: use "blocked" for collision, not paint'); return; }
    const source = p.tileset.endsWith('.json') ? p.tileset : `${p.tileset}.json`;
    const def = resolver.tileset(source);
    if (!def) { fail(`paint: tileset "${p.tileset}" is not a game tileset or one of this mod's "tilesets"`); return; }
    const first = ensureTileset(dst, source, resolver);
    const put = (x: number, y: number, local: number | null | undefined) => {
        if (local === null || local === undefined || local < 0) return;
        if (local >= def.tilecount) { fail(`paint: tile ${local} is outside ${p.tileset} (it has ${def.tilecount})`); return; }
        if (x < 0 || y < 0 || x >= dst.width || y >= dst.height) { fail(`paint: (${x},${y}) is outside the ${dst.width}x${dst.height} map`); return; }
        layer.data[y * dst.width + x] = first + local;
    };
    if (p.tiles) { const [ax, ay] = p.at ?? [0, 0]; p.tiles.forEach((row, dy) => row.forEach((t, dx) => put(ax + dx, ay + dy, t))); }
    else if (p.tile !== undefined) {
        const [rx, ry, rw, rh] = p.rect ?? [...(p.at ?? [0, 0]), 1, 1];
        for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) put(x, y, p.tile);
    } else fail('paint: give either "tile" (+ rect/at) or "tiles" (a grid of local tile ids, null = leave empty)');
}

interface BuiltMap { tiled: any; data: any; messages: string[]; file: string; editing: boolean; name?: string }

/**
 * Holds the whole batch while it is being built. Per-spec results are memoized (each spec, and each game map it
 * pulls in, is resolved at most once no matter how many other specs reference it) and resolution is demand-driven,
 * so the result is independent of the order specs appear in.
 */
class Batch implements MapResolver {
    /** every id a transfer may legally point at: game maps plus every map this batch defines (even invalid ones) */
    readonly mapIds: Set<number>;
    private readonly byId = new Map<number, MapSpec>();
    /** tilesets declared anywhere in the mod: visible to stamp/paint in every map of the batch */
    private readonly custom = new Map<string, any>();
    private readonly memo = new Map<number, BuiltMap | null>();
    private readonly inProgress = new Set<number>();
    // Game reads are memoized per batch too: a source map used by stamps/tilesFrom in many specs is decrypted
    // and parsed once, not once per referencing spec.
    private readonly gameTiled = new Map<number, any>();
    private readonly gameData = new Map<number, any>();
    private readonly gameTilesets = new Map<string, any | null>();
    readonly sys: ReturnType<GameSource['systemCounts']>;

    constructor(
        private readonly modId: string,
        private readonly specs: MapSpec[],
        private readonly game: GameSource,
        private readonly gameInfos: any[],
        private readonly errors: string[],
        private readonly warnings: string[],
    ) {
        this.sys = game.systemCounts();
        this.mapIds = new Set<number>(gameInfos.filter(Boolean).map((i: any) => i.id));
        for (const s of specs) {
            this.mapIds.add(s.id);
            if (!this.byId.has(s.id)) this.byId.set(s.id, s); // duplicates are reported by buildMaps and abort the build
        }
    }

    private tag(spec: MapSpec) { return spec.source ? `${spec.source} (map ${spec.id})` : `map ${spec.id}`; }
    private fail(spec: MapSpec, m: string) { this.errors.push(`${this.tag(spec)}: ${m}`); }
    private warn(spec: MapSpec, m: string) { this.warnings.push(`${this.tag(spec)}: ${m}`); }

    // ----------------------------------------------------- batch-wide pre-pass
    /** Registers every custom tileset in the batch up front, so a map can paint with tilesets declared by any other map. */
    registerTilesets(): Set<number> {
        const ok = new Set<number>();
        const validNames = new Set<string>();
        for (const spec of this.specs) {
            let good = true;
            for (const t of spec.tilesets ?? []) {
                const key = `${t.name}.json`;
                if (validNames.has(key)) continue; // same name -> same PNG -> identical definition, dedupe silently
                const dims = this.game.pngSize?.(`img/tilesets/${t.name}.png`);
                if (!dims) { this.fail(spec, `tileset "${t.name}": put the image at files/img/tilesets/${t.name}.png in this mod`); good = false; continue; }
                if (dims[0] < 32 || dims[1] < 32) { this.fail(spec, `tileset "${t.name}": image is ${dims[0]}x${dims[1]}; tiles are 32x32`); good = false; continue; }
                this.custom.set(key, tilesetJson(t.name, dims[0], dims[1]));
                validNames.add(key);
            }
            if (good) ok.add(spec.id);
        }
        return ok;
    }

    // ----------------------------------------------------- MapResolver
    tiledMap(id: number): any {
        const spec = this.byId.get(id);
        if (spec && spec.base !== id) {
            const built = this.require(id);
            if (!built) throw new Error(`map ${id} failed to build`);
            return built.tiled; // a batch map (or a batch spec cloning one)
        }
        if (!this.gameTiled.has(id)) this.gameTiled.set(id, this.game.tiledMap(id));
        return this.gameTiled.get(id);                               // game map, or an in-place edit of itself
    }

    mapData(id: number): any {
        const spec = this.byId.get(id);
        if (spec && spec.base !== id) {
            const built = this.require(id);
            if (!built) throw new Error(`map ${id} failed to build`);
            return built.data;
        }
        if (!this.gameData.has(id)) this.gameData.set(id, this.game.mapData(id));
        return this.gameData.get(id);
    }

    tileset(source: string): any | null {
        const custom = this.custom.get(source);
        if (custom) return custom;
        if (!this.gameTilesets.has(source)) this.gameTilesets.set(source, this.game.tileset(source));
        return this.gameTilesets.get(source);
    }

    commonEventCount(): number { return this.game.commonEventCount(); }

    // ----------------------------------------------------- per-spec builds (memoized, cycle-safe)
    /** Builds one spec, pulling dependencies on demand. Returns null when the spec has any error. */
    require(id: number): BuiltMap | null {
        if (this.memo.has(id)) return this.memo.get(id)!;
        const spec = this.byId.get(id)!;
        if (this.inProgress.has(id)) throw new Error(`map ${id} references itself through stamps/base/tilesFrom`);
        this.inProgress.add(id);
        let built: BuiltMap | null;
        try { built = this.buildOne(spec); }
        finally { this.inProgress.delete(id); }
        // A cycle means the dependency never produced a result; remember the failure so dependents get one
        // "depends on a map that failed to build" error instead of repeating the cycle report.
        this.memo.set(id, built);
        return built;
    }

    private buildOne(spec: MapSpec): BuiltMap | null {
        const err = (m: string) => this.fail(spec, m);
        const warn = (m: string) => this.warn(spec, m);
        const before = this.errors.length;

        validateSpec(spec, err);
        if (this.errors.length > before) return null;

        const existing = this.gameInfos[spec.id];
        const editing = spec.base !== undefined && spec.base === spec.id;
        if (existing && !editing) { err(`id ${spec.id} is already used by the game ("${existing.name}"); pick a free id (${Math.max(1000, this.gameInfos.length)}+ is safe), or set "base": ${spec.id} to edit that map`); return null; }
        if (editing && !existing) { err(`"base": ${spec.id} but the game has no map ${spec.id}`); return null; }
        if (editing) warn(`replaces the game's map ${spec.id} ("${existing.name}") as a whole file; another mod that also replaces it will conflict`);

        const from = spec.base ?? spec.tilesFrom ?? 13;
        let base: any, baseData: any;
        try { base = this.tiledMap(from); baseData = this.mapData(from); }
        catch (e) { err(`${spec.base !== undefined ? 'base' : 'tilesFrom'} ${from}: ${(e as Error).message}`); return null; }

        const tiled = spec.base !== undefined ? clone(base) : newTiledMap(base, spec.size![0], spec.size![1]);
        if (spec.base !== undefined && spec.size && (spec.size[0] !== tiled.width || spec.size[1] !== tiled.height)) warn(`size ${spec.size} ignored: a "base" map keeps its own size (${tiled.width}x${tiled.height})`);
        const w = tiled.width as number, h = tiled.height as number;
        for (const s of spec.stamps ?? []) stamp(tiled, s, this, err);
        for (const p of spec.paint ?? []) paint(tiled, p, this, err);
        if (spec.blocked) applyBlocked(tiled, spec.blocked, err);

        const file = `${this.modId}_map${spec.id}`;
        const ctx = new Ctx(file, warn, err, this, this.mapIds);
        const events: any[] = spec.base !== undefined ? clone(baseData.events) : [null];
        for (const rid of spec.removeEvents ?? []) { if (events[rid]) events[rid] = null; else warn(`removeEvents: the map has no event ${rid}`); }
        (spec.events ?? []).forEach(ev => {
            if (ev.x < 0 || ev.y < 0 || ev.x >= w || ev.y >= h) err(`event "${ev.name}" at (${ev.x},${ev.y}) is outside the ${w}x${h} map`);
            const pages = (ev.pages?.length ? ev.pages : [ev]).map(p => pageOf(p, ev, ctx, this.sys, this.game));
            const blockedHere = (tiled.layers as any[]).find(isCollisionLayer)?.data[ev.y * w + ev.x];
            const reach = pages.some(p => p.trigger === 1 || p.trigger === 2) && !pages.every(p => p.through);
            if (blockedHere && reach) warn(`event "${ev.name}" at (${ev.x},${ev.y}) is on a blocked tile, so the player can never step on it (use "map show" to find an open tile)`);
            events.push({ id: events.length, name: ev.name, note: ev.note ?? '', pages, x: ev.x, y: ev.y });
        });

        const data = clone(baseData);
        data.width = w; data.height = h; data.events = events;
        if (spec.base === undefined) { data.displayName = spec.name; data.note = spec.note ?? ''; data.data = new Array(w * h * 6).fill(0); }
        else { if (spec.name) data.displayName = spec.name; if (spec.note !== undefined) data.note = spec.note; }
        if (spec.bgm) { data.bgm = audio(spec.bgm); data.autoplayBgm = true; }

        if (this.errors.length > before) return null;
        return { tiled, data, messages: ctx.messages, file, editing, name: spec.name };
    }

    // ----------------------------------------------------- output assembly
    /** Builds every spec and assembles the output. Called once; the memo makes the traversal order irrelevant. */
    assemble(tilesetOk: Set<number>): Built {
        const files: Record<string, string> = {};
        const infos: { id: number; name: string }[] = [];

        // Custom tileset files come from the batch-wide pre-pass, so every map sees the same definitions.
        for (const [key, def] of [...this.custom.entries()].sort(([a], [b]) => a.localeCompare(b))) {
            files[`files/maps/${key}`] = JSON.stringify(def);
        }

        const results: BuiltMap[] = [];
        for (const spec of this.specs) {
            // A spec whose tileset declarations failed never produces map files; its errors were recorded already.
            if (!tilesetOk.has(spec.id)) continue;
            let built: BuiltMap | null;
            try { built = this.require(spec.id); }
            catch (e) { this.fail(spec, (e as Error).message); built = null; }
            if (!built) continue;
            results.push(built);
        }
        if (this.errors.length) return { files: {}, infos: [], errors: this.errors, warnings: this.warnings };

        // Deterministic file set regardless of spec order: sort every emitted path.
        const out: Record<string, string> = { ...files };
        for (const b of results) {
            const id = Number(b.file.match(/map(\d+)$/)![1]);
            out[`files/maps/map${id}.json`] = JSON.stringify(b.tiled);
            out[`files/data/Map${String(id).padStart(3, '0')}.json`] = JSON.stringify(b.data);
            if (b.messages.length) out[`files/languages/en/${b.file}.yml`] = b.messages.map((t, i) => `message_${i}:\n  text: ${yamlStr(t)}\n`).join('\n');
            if (!b.editing) infos.push({ id, name: b.name! });
        }
        const patch = this.mapInfosPatch(infos);
        if (patch) out['patches/data/MapInfos.json.patch.json'] = patch;
        return { files: out, infos: [...infos].sort((a, b) => a.id - b.id), errors: this.errors, warnings: this.warnings };
    }

    /**
     * Registers new map ids without ever disturbing existing entries:
     *  - an id inside the current array only fills an empty (null) slot, and tests the slot is empty first;
     *  - an id past the end is appended at the live end of the array (never at a numeric index, which would splice
     *    and shift entries added by earlier patches). Gaps are filled with explicit nulls first.
     * Ids are processed in ascending order so repeated builds emit byte-identical patches.
     */
    private mapInfosPatch(infos: { id: number; name: string }[]): string | null {
        if (!infos.length) return null;
        const ops: unknown[] = [];
        let len = this.gameInfos.length;
        for (const i of [...infos].sort((a, b) => a.id - b.id)) {
            const value = { id: i.id, expanded: false, name: i.name, order: i.id, parentId: 0, scrollX: 0, scrollY: 0, type: 'Name', line: '-' };
            if (i.id < len) {
                ops.push({ op: 'test', path: `/${i.id}`, value: null }, { op: 'replace', path: `/${i.id}`, value });
            } else {
                while (len < i.id) { ops.push({ op: 'add', path: '/-', value: null }); len++; }
                ops.push({ op: 'add', path: '/-', value }); len++;
            }
        }
        return JSON.stringify(ops, null, 2);
    }
}

export function buildMaps(modId: string, specs: MapSpec[], src: GameSource): Built {
    const errors: string[] = [], warnings: string[] = [];
    const game = src.mapInfos();

    // Structural duplicates are rejected up front so the id -> spec lookup below is unambiguous.
    const seenIds = new Set<number>();
    for (const s of specs) {
        if (seenIds.has(s.id)) errors.push(`${s.source ? `${s.source} (map ${s.id})` : `map ${s.id}`}: duplicate id in this mod`);
        seenIds.add(s.id);
    }

    const batch = new Batch(modId, specs, src, game, errors, warnings);
    const tilesetOk = batch.registerTilesets();
    if (errors.length) return { files: {}, infos: [], errors, warnings };
    return batch.assemble(tilesetOk);
}

// ------------------------------------------------------------------ preview
/** ASCII picture of a Tiled map: '#' blocked, '.' open and drawn, ' ' open and empty, letters for events. */
export function previewMap(tiled: any, events: { x: number; y: number; name: string }[] = []): string {
    const w = tiled.width as number, h = tiled.height as number;
    const col = (tiled.layers as any[]).find(isCollisionLayer);
    const drawn = (tiled.layers as any[]).filter(l => l.type === 'tilelayer' && !isCollisionLayer(l));
    const grid: string[][] = [];
    for (let y = 0; y < h; y++) {
        const row: string[] = [];
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            row.push(col?.data[i] ? '#' : drawn.some(l => l.data[i]) ? '.' : ' ');
        }
        grid.push(row);
    }
    const legend: string[] = [];
    events.forEach((e, n) => {
        const ch = n < 26 ? String.fromCharCode(65 + n) : '*';
        if (grid[e.y]?.[e.x] !== undefined) grid[e.y]![e.x] = ch;
        legend.push(`${ch} ${e.name} (${e.x},${e.y})${col?.data[e.y * w + e.x] ? '  [on a blocked tile]' : ''}`);
    });
    const ruler = '    ' + Array.from({ length: w }, (_, x) => (x % 10 === 0 ? String((x / 10) % 10) : ' ')).join('');
    const ones = '    ' + Array.from({ length: w }, (_, x) => String(x % 10)).join('');
    const lines = grid.map((r, y) => `${String(y).padStart(3)} ${r.join('')}`);
    return [`${w}x${h}   # blocked  . open+drawn  (space) open+empty`, ruler, ones, ...lines, ...(legend.length ? ['', ...legend] : [])].join('\n');
}
