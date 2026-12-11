/**
 * Sea surface and quay apron specs (authored in world/sea.ts, world/apron.ts). Shared lighting (water-light.wgsl)
 * follows three r180 order: direct (sun + point lights, split diffuse/specular) → IBL (multi-scatter).
 */

import type { CustomSpec } from './custom';
import waterLightWgsl from './wgsl/water/water-light.wgsl?raw';
import seaWgsl from './wgsl/water/sea.wgsl?raw';
import apronWgsl from './wgsl/water/apron.wgsl?raw';

/** Shared by both: direct lighting terms, IBL, shadows. */
const WATER_LIGHT = waterLightWgsl;

/** world/sea.ts buildSea: sea surface (water/sea.wgsl; direct + IBL use WATER_LIGHT above). */
export const sea: CustomSpec = {
  key: 'sea',
  uniforms: [
    ['uRain', 'f32'],
    ['uSwell', 'f32'],
    ['uReflOn', 'f32'],
    ['uReflLod', 'f32'],
    ['uHorizon', 'vec3'],
    ['uHorizonAway', 'vec3'],
    ['uBreakwater', 'vec4'],
    ['uGate', 'vec4'],
    ['uLevel', 'vec4'],
    ['uHull', 'vec4'],
    ['uGrid', 'vec4x2'],
    ['uLayers', 'vec4x2'],
    ['uScroll', 'vec4x3'],
    ['uHullW', 'vec4x4'],
    ['uWaveA', 'vec4x14'],
    ['uWaveB', 'vec4x14'],
    ['uReflMatrix', 'mat4'],
  ],
  textures: ['uDetail', 'uDetailN', 'uRefl'],
  attributes: [],
  code: WATER_LIGHT + seaWgsl,
};

/** world/apron.ts buildApron: quay apron ground (water/apron.wgsl; lighting uses WATER_LIGHT above). */
export const apron: CustomSpec = {
  key: 'apron',
  uniforms: [
    ['uTime', 'f32'],
    ['uRain', 'f32'],
    ['uWetG', 'f32'],
    ['uReflOn', 'f32'],
    ['uReflLod', 'f32'],
    ['uApronX', 'f32'],
    ['uBay', 'f32'],
    ['uWater', 'vec4'],
    ['uMaskRect', 'vec4'],
    ['uMarkRect', 'vec4'],
    ['uReflMatrix', 'mat4'],
  ],
  textures: ['uMask', 'uMarks', 'uDetail', 'uDetailN', 'uRefl', 'uOcc'],
  attributes: [],
  code: WATER_LIGHT + apronWgsl,
};
