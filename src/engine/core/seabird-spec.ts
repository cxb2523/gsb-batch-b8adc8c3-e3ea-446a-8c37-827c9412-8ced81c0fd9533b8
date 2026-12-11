/**
 * 海鸥几何与着色器共享的形状常数（world/seabirds.ts 与 gpu/custom-specs.ts 共用）。
 * 放在 core/ 下，遵守 gpu/ 不导入 world/ 的层级边界。
 */

/** 翼根和肘离身子中线多远（m）。 */
export const SEABIRD_ROOT = 0.07;
export const SEABIRD_ELBOW = 0.42;

/** 航线绕中心在 x 方向走 ±半径、z 方向 ±0.6 半径、上下 ±0.12 半径。 */
export const SEABIRD_PATH_SHAPE = { x: 1, z: 0.6, y: 0.12 } as const;

/** 拼在 gpu/wgsl/custom/seabirds.wgsl 前面的 WGSL 常数声明。 */
export const SEABIRD_WGSL = `const ROOT: f32 = ${SEABIRD_ROOT};
const ELBOW: f32 = ${SEABIRD_ELBOW};
const PATH: vec3f = vec3f(${SEABIRD_PATH_SHAPE.x}, ${SEABIRD_PATH_SHAPE.y}, ${SEABIRD_PATH_SHAPE.z});
`;
