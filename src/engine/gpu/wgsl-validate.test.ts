import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintWgsl, reflectWgsl } from 'ranlexer/wgsl';
import { beforeAll, describe, expect, it } from 'vitest';
import { link } from 'wesl';
import { initialize, validate } from 'wgslender';
import { BAKE_COPY_SHADER, BAKE_NORMAL_SHADER } from './bake-shaders';
import { FROXEL_INJECT_SHADER, FROXEL_SCATTER_SHADER, FROXEL_U_FLOATS } from './froxel';
import { POST_PASSES, postShader } from './post-shaders';
import { SCENE_DRAW_SHADER, SCENE_SHADOW_SHADER } from './scene-shaders';
import { allShaderSources } from './shader-sources';
import { PREFILTER_SHADER, SKY_ENV_SHADER, SKY_SHADER } from './sky-shaders';
import froxelReflected from './wgsl/post/froxel-inject.wesl?reflect';
import skyDomeReflected from './wgsl/sky/dome.wesl?reflect';

const wgslRoot = fileURLToPath(new URL('./wgsl', import.meta.url));

const walkShaderFiles = (dir: string): string[] => {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkShaderFiles(full));
    else if (entry.name.endsWith('.wgsl') || entry.name.endsWith('.wesl')) out.push(full);
  }
  return out.sort();
};

describe('WGSL static compilation, linting & layout reflection', () => {
  beforeAll(async () => {
    await initialize();
  });

  it('validates every assembled f32 shader with zero errors (wgslender)', () => {
    const shaders = allShaderSources(false);
    expect(shaders.length).toBeGreaterThan(20);
    const failures: string[] = [];
    for (const { label, code } of shaders) {
      const res = validate(code);
      if (!res.valid) {
        const msgs = res.diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => `  L${d.line}:${d.column} ${d.message}`)
          .join('\n');
        failures.push(`[${label}] (${res.errorCount} errors)\n${msgs}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('validates every assembled f16 shader with zero errors (wgslender)', () => {
    const shaders = allShaderSources(true);
    const failures: string[] = [];
    for (const { label, code } of shaders) {
      const res = validate(code);
      if (!res.valid) {
        const msgs = res.diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => `  L${d.line}:${d.column} ${d.message}`)
          .join('\n');
        failures.push(`[${label}] (${res.errorCount} errors)\n${msgs}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('passes ranlexer/wgsl static lint (smoothstep, shadowing, duplicate bindings) on all WGSL/WESL sources', () => {
    const violations: string[] = [];
    for (const file of walkShaderFiles(wgslRoot)) {
      const rel = path.relative(wgslRoot, file);
      const src = fs.readFileSync(file, 'utf8');
      for (const diag of lintWgsl(src)) {
        violations.push(`${rel}:${diag.line}:${diag.column} [${diag.rule}] ${diag.message}`);
      }
    }
    for (const { label, code } of allShaderSources(false)) {
      for (const diag of lintWgsl(code)) {
        violations.push(`${label}:${diag.line}:${diag.column} [${diag.rule}] ${diag.message}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('locks CPU/GPU uniform struct byte layouts via ranlexer/wgsl reflection', () => {
    const froxel = reflectWgsl(FROXEL_INJECT_SHADER);
    expect(froxel.structs['FroxelU']?.size).toBe(FROXEL_U_FLOATS * 4);
    expect(froxel.structs['FroxelU']?.align).toBe(16);
    expect(froxel.bindings.length).toBe(5);
    expect(froxel.entryPoints).toContainEqual({
      stage: 'compute',
      name: 'cs_inject',
      workgroupSize: [8, 8, 1],
    });

    // Verify wesl-plugin `?reflect` extension produces the same layout metadata
    expect(froxelReflected.structs['FroxelU']?.size).toBe(FROXEL_U_FLOATS * 4);
    expect(froxelReflected.bindings.length).toBe(5);

    const sky = reflectWgsl(SKY_SHADER);
    expect(sky.structs['Sky']?.size).toBe(192);
    expect(sky.bindings.length).toBe(3);
    expect(sky.entryPoints.map((e) => `${e.stage}:${e.name}`)).toEqual([
      'vertex:vs_main',
      'fragment:fs_main',
    ]);
    expect(skyDomeReflected.structs['Sky']?.size).toBe(192);

    const skyEnv = reflectWgsl(SKY_ENV_SHADER);
    expect(skyEnv.structs['Sky']?.size).toBe(192);
    expect(reflectWgsl(PREFILTER_SHADER).entryPoints.map((e) => e.name)).toContain('fs_main');
    expect(reflectWgsl(FROXEL_SCATTER_SHADER).entryPoints.map((e) => e.name)).toContain(
      'cs_scatter',
    );

    // Scene uniforms & storage contracts (matches scene-draw.ts FRAME_BYTES=1024, OBJECT_BYTES=256)
    const sceneDraw = reflectWgsl(SCENE_DRAW_SHADER);
    expect(sceneDraw.structs['Frame']?.size).toBe(1024);
    expect(sceneDraw.structs['Obj']?.size).toBe(256);

    const sceneShadow = reflectWgsl(SCENE_SHADOW_SHADER);
    expect(sceneShadow.structs['ShadowFrame']?.size).toBe(64);
    expect(sceneShadow.structs['Obj']?.size).toBe(256);

    // Post uniform contracts (matches post.ts U_FLOATS = 176 floats = 704 bytes, per-pass P = 32 bytes)
    const postGrade = reflectWgsl(postShader(POST_PASSES.grade, false));
    expect(postGrade.structs['U']?.size).toBe(704);
    expect(postGrade.structs['P']?.size).toBe(32);

    // Bake blit uniform contract (matches bake-shaders.ts 16-byte BlitUniforms)
    expect(reflectWgsl(BAKE_NORMAL_SHADER).structs['BlitUniforms']?.size).toBe(16);
    expect(reflectWgsl(BAKE_COPY_SHADER).structs['BlitUniforms']?.size).toBe(16);
  });

  it('links WESL modules at build time with DCE and produces valid WGSL', async () => {
    expect(FROXEL_INJECT_SHADER).not.toMatch(/^\s*import\s+/m);
    expect(FROXEL_INJECT_SHADER).toContain('fn horizonColorP');
    expect(FROXEL_INJECT_SHADER).toContain('fn skyToSunP');

    const linked = await link({
      rootModuleName: 'main',
      weslSrc: {
        'main.wesl': `
          import package::util::usedHelper;
          @compute @workgroup_size(1)
          fn main() {
            let v = usedHelper(1.0);
            _ = v;
          }
        `,
        'util.wesl': `
          fn usedHelper(x: f32) -> f32 { return x * 2.0; }
          fn unusedDeadHelper(x: f32) -> f32 { return x * 999.0; }
        `,
      },
    });
    const code = linked.dest;
    expect(code).toContain('fn usedHelper');
    expect(code).not.toContain('unusedDeadHelper');
    const res = validate(code);
    expect(res.valid).toBe(true);
  });
});
