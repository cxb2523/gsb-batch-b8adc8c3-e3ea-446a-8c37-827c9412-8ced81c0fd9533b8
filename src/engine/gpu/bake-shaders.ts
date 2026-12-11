/**
 * WGSL procedural PBR bake shaders (fullscreen triangle + per-surface surf()).
 * UV convention: vUv = fragCoord.xy * uTexel (no Y flip).
 */

import vsWgsl from './wgsl/bake/vs.wgsl?raw';
import preludeWgsl from './wgsl/bake/prelude.wgsl?raw';
import epilogueWgsl from './wgsl/bake/epilogue.wgsl?raw';
import n3Wgsl from './wgsl/bake/n3.wgsl?raw';
import normalWgsl from './wgsl/bake/normal.wesl?static';
import copyWgsl from './wgsl/bake/copy.wesl?static';
import asphaltWgsl from './wgsl/bake/asphalt.wgsl?raw';
import concreteWgsl from './wgsl/bake/concrete.wgsl?raw';
import brickWgsl from './wgsl/bake/brick.wgsl?raw';
import epoxyWgsl from './wgsl/bake/epoxy.wgsl?raw';
import paintWgsl from './wgsl/bake/paint.wgsl?raw';
import hazardWgsl from './wgsl/bake/hazard.wgsl?raw';
import hullWgsl from './wgsl/bake/hull.wgsl?raw';
import galvWgsl from './wgsl/bake/galv.wgsl?raw';
import metalWgsl from './wgsl/bake/metal.wgsl?raw';
import brushedWgsl from './wgsl/bake/brushed.wgsl?raw';
import rustWgsl from './wgsl/bake/rust.wgsl?raw';
import diamondWgsl from './wgsl/bake/diamond.wgsl?raw';
import corrugatedWgsl from './wgsl/bake/corrugated.wgsl?raw';
import chainlinkWgsl from './wgsl/bake/chainlink.wgsl?raw';
import gunmetalWgsl from './wgsl/bake/gunmetal.wgsl?raw';
import polymerWgsl from './wgsl/bake/polymer.wgsl?raw';
import carbonWgsl from './wgsl/bake/carbon.wgsl?raw';
import fabricWgsl from './wgsl/bake/fabric.wgsl?raw';
import armorWgsl from './wgsl/bake/armor.wgsl?raw';
import woodWgsl from './wgsl/bake/wood.wgsl?raw';
import plasticWgsl from './wgsl/bake/plastic.wgsl?raw';
import tarpWgsl from './wgsl/bake/tarp.wgsl?raw';
import cardboardWgsl from './wgsl/bake/cardboard.wgsl?raw';
import ropeWgsl from './wgsl/bake/rope.wgsl?raw';
import tireWgsl from './wgsl/bake/tire.wgsl?raw';
import glassWgsl from './wgsl/bake/glass.wgsl?raw';
import waterWgsl from './wgsl/bake/water.wgsl?raw';

/** Fullscreen triangle vertex stage. */
const BAKE_VS = vsWgsl;

/** Bake prelude: uniforms, MRT outs, noise / wear helpers. */
const BAKE_PRELUDE = preludeWgsl;

/** Bake epilogue: fs_main returning three MRT outputs. */
const BAKE_EPILOGUE = epilogueWgsl;

/** N3: shared coating aging snippet for paint / hazard; uses locals chip / stain / run / shade / baseR. */
const BAKE_N3 = n3Wgsl;

/** Per-surface surf(uv) bodies. */
const BAKE_SURF: Readonly<Record<string, string>> = {
  asphalt: asphaltWgsl,
  concrete: concreteWgsl,
  brick: brickWgsl,
  epoxy: epoxyWgsl,
  paint: BAKE_N3 + paintWgsl,
  hazard: BAKE_N3 + hazardWgsl,
  hull: hullWgsl,
  galv: galvWgsl,
  metal: metalWgsl,
  brushed: brushedWgsl,
  rust: rustWgsl,
  diamond: diamondWgsl,
  corrugated: corrugatedWgsl,
  chainlink: chainlinkWgsl,
  gunmetal: gunmetalWgsl,
  polymer: polymerWgsl,
  carbon: carbonWgsl,
  fabric: fabricWgsl,
  armor: armorWgsl,
  wood: woodWgsl,
  plastic: plasticWgsl,
  tarp: tarpWgsl,
  cardboard: cardboardWgsl,
  rope: ropeWgsl,
  tire: tireWgsl,
  glass: glassWgsl,
  water: waterWgsl,
};

/** 27 bakeable surface names, same order as showcase.ts. */
export const BAKE_SURFACES: readonly string[] = Object.freeze(Object.keys(BAKE_SURF));

/** Full WGSL bake module for a surface (vs_main + fs_main, 3 MRT outputs); unknown surface throws. */
export const bakeSurfaceShader = (surface: string): string => {
  if (!Object.hasOwn(BAKE_SURF, surface)) {
    throw new Error(`[bake] unknown surface "${surface}"`);
  }
  return BAKE_VS + BAKE_PRELUDE + BAKE_SURF[surface] + BAKE_EPILOGUE;
};

// Shared bindings for normal and copy passes (bake/blit_header.wgsl):
// binding 0 uniform buffer 16 bytes: offset 0 uK(vec2f), 8 uTexel(f32), 12 uSq(f32);
// binding 1 source texture; binding 2 sampler must be nearest + repeat (GL scratch NearestFilter / RepeatWrapping).
// Both passes derive vUv from fragCoord via uTexel; copy pass must set uTexel = 1 / size.

/** Packed-height Sobel → tangent-space normal. */
export const BAKE_NORMAL_SHADER: string = normalWgsl;

/** Blit copy; when uSq > 0.5, square-restore sqrt-encoded albedo. */
export const BAKE_COPY_SHADER: string = copyWgsl;
