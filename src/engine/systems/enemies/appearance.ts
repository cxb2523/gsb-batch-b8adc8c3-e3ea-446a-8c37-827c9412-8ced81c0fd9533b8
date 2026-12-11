import type { Material } from 'three';

type ColorMaterial = Material & { color?: { setRGB(r: number, g: number, b: number): unknown } };

/** Glow strip: white baseline (vertex color as-is); elites tint purple. */
export function setGlowTint(mat: Material, elite: boolean): void {
  const color = (mat as ColorMaterial).color;
  if (elite) {
    color?.setRGB(0.85, 0.25, 1.6);
  } else {
    color?.setRGB(1, 1, 1);
  }
}

/** Eye color: state color normally; elites keep brightness but shift purple for long-range ID. */
export function setLensColor(
  mat: { color: { setRGB(r: number, g: number, b: number): unknown } },
  rgb: readonly number[],
  boost: number,
  elite: boolean,
): void {
  const r = (rgb[0] ?? 0) * boost;
  const g = (rgb[1] ?? 0) * boost;
  const b = (rgb[2] ?? 0) * boost;
  if (!elite) {
    mat.color.setRGB(r, g, b);
    return;
  }
  const bright = Math.max(r, g, b, 3);
  mat.color.setRGB(bright * 0.7, bright * 0.08, bright);
}
