import {
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  DoubleSide,
  SRGBColorSpace,
  CanvasTexture,
} from '../three/binds';
import {
  stencilRgba,
  distressCanvas,
  STENCIL_PALETTE,
  makeCanvas,
  measureStencilText,
  mulberry32,
  hashString,
  STENCIL_FONT_DISPLAY,
  drawStencilText,
  STENCIL_FONT_SANS,
  traceBlobPath,
} from './stencil';
import { readDefined, atKey } from '../core/prelude';

import { log } from '../core/log';

type RandFn = () => number;
type Rgb = readonly number[];
type DecalDraw = (
  ctx2d: CanvasRenderingContext2D,
  width: number,
  height: number,
  rand: RandFn,
) => void;
type IconDraw = (ctx2d: CanvasRenderingContext2D, size: number, fill: string) => void;
interface DecalOpts {
  rough?: number;
  metal?: number;
  opacity?: number;
  doubleSide?: boolean;
  bleed?: Rgb;
  text?: boolean;
}
interface BakedDecal {
  material: MeshStandardMaterial;
  aspect: number;
  texture?: CanvasTexture;
}
type Vec4 = readonly [number, number, number, number];
interface SurfaceDef {
  set: string;
  tint: number;
  color: number;
  rough: number;
  metal: number;
  wet: Vec4;
  macro: Vec4;
  nrm: number;
  alphaCut?: boolean;
  side?: number;
  transparent?: boolean;
}

const tracePath = function tracePath(
  ctx2d: CanvasRenderingContext2D,
  points: ReadonlyArray<readonly number[]>,
): void {
  points.forEach((point, index): void => {
    const x = point[0] ?? 0;
    const y = point[1] ?? 0;
    if (index) {
      ctx2d.lineTo(x, y);
    } else {
      ctx2d.moveTo(x, y);
    }
  });
};

const createDecals = function createDecals(_ctx: unknown, layers: number = 4) {
  const cache = new Map<string, BakedDecal>(),
    redrawers: (() => void)[] = [];
  let bytes = 0;
  const makeDecalFromCanvas = function makeDecalFromCanvas(
    canvas: HTMLCanvasElement,
    opts: DecalOpts = {},
  ) {
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = layers;
    texture.generateMipmaps = true;
    texture.minFilter = LinearMipmapLinearFilter;
    bytes += canvas.width * canvas.height * 4 * 1.34;
    const material = new MeshStandardMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      roughness: opts.rough !== undefined ? opts.rough : 0.7,
      metalness: opts.metal || 0,
      opacity: opts.opacity !== undefined ? opts.opacity : 1,
    });
    return (
      (material.name = 'decal'),
      opts.doubleSide && (material.side = DoubleSide),
      { material: material, aspect: canvas.width / canvas.height, texture: texture }
    );
  };
  const bakeDecal = function bakeDecal(
    id: string,
    width: number,
    height: number,
    draw: DecalDraw,
    opts: DecalOpts = {},
  ) {
    const canvas = makeCanvas(width, height),
      ctx2d = canvas.getContext('2d'),
      paint = (): void => {
        readDefined(ctx2d).setTransform(1, 0, 0, 1, 0, 0);
        readDefined(ctx2d).clearRect(0, 0, width, height);
        readDefined(ctx2d).globalAlpha = 1;
        readDefined(ctx2d).globalCompositeOperation = 'source-over';
        if (opts.bleed) {
          readDefined(ctx2d).fillStyle = stencilRgba(opts.bleed, 0.012);
          readDefined(ctx2d).fillRect(0, 0, width, height);
        }
        draw(readDefined(ctx2d), width, height, mulberry32(hashString(id) + 17));
      };
    paint();
    const decal = makeDecalFromCanvas(canvas, opts);
    return (
      opts.text &&
        redrawers.push((): void => {
          paint();
          decal.texture.needsUpdate = true;
        }),
      decal
    );
  };
  const drawWarningTriangle = function drawWarningTriangle(
    ctx2d: CanvasRenderingContext2D,
    width: number,
    height: number,
    fill: string,
  ): void {
    ctx2d.lineJoin = 'round';
    ctx2d.beginPath();
    ctx2d.moveTo(width / 2, height * 0.12);
    ctx2d.lineTo(width * 0.9, height * 0.84);
    ctx2d.lineTo(width * 0.1, height * 0.84);
    ctx2d.closePath();
    ctx2d.lineWidth = width * 0.11;
    ctx2d.strokeStyle = stencilRgba(STENCIL_PALETTE.black);
    ctx2d.stroke();
    ctx2d.fillStyle = fill;
    ctx2d.fill();
    ctx2d.lineWidth = width * 0.035;
    ctx2d.strokeStyle = stencilRgba(STENCIL_PALETTE.black);
    ctx2d.stroke();
  };
  const drawHazardPlate = function drawHazardPlate(
    ctx2d: CanvasRenderingContext2D,
    width: number,
    height: number,
    color: Rgb,
    icon: IconDraw,
    title: string,
    sub: string,
    iconFill: Rgb | null = null,
  ): void {
    ctx2d.fillStyle = ctx2d.strokeStyle = stencilRgba(color);
    const badge = height;
    ctx2d.save();
    ctx2d.translate(badge * 0.5, badge * 0.5);
    icon(ctx2d, badge * 0.38, stencilRgba(iconFill ?? color));
    ctx2d.restore();
    drawStencilText(ctx2d, title, badge * 1, height * 0.6, height * 0.42, stencilRgba(color), {
      weight: 900,
      bridges: false,
      maxW: width - badge * 1.05,
      spacing: height * 0.012,
    });
    ctx2d.fillStyle = stencilRgba(iconFill ?? color);
    ctx2d.fillRect(badge * 1, height * 0.67, width - badge * 1.12, height * 0.022);
    drawStencilText(ctx2d, sub, badge * 1, height * 0.84, height * 0.115, stencilRgba(color), {
      font: 'sans',
      weight: 600,
      spacing: height * 0.035,
      maxW: width - badge * 1.1,
    });
  };
  const decalBakers = {
      hazard_flammable: () =>
        bakeDecal(
          'hazard_flammable',
          256,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            ctx2d.save();
            ctx2d.translate(width / 2, height / 2);
            ctx2d.rotate(Math.PI / 4);
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.red);
            ctx2d.fillRect(-86, -86, 172, 172);
            ctx2d.strokeStyle = stencilRgba(STENCIL_PALETTE.white);
            ctx2d.lineWidth = 5;
            ctx2d.strokeRect(-76, -76, 152, 152);
            ctx2d.restore();
            ctx2d.save();
            ctx2d.translate(width / 2, height / 2 - 8);
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.white);
            ctx2d.beginPath();
            ctx2d.moveTo(2, -64);
            ctx2d.bezierCurveTo(34, -28, 40, 6, 24, 28);
            ctx2d.bezierCurveTo(12, 44, -12, 44, -24, 28);
            ctx2d.bezierCurveTo(-40, 6, -20, -12, -15, -34);
            ctx2d.bezierCurveTo(-6, -28, 0, -44, 2, -64);
            ctx2d.fill();
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.red);
            ctx2d.beginPath();
            ctx2d.moveTo(1, -10);
            ctx2d.bezierCurveTo(15, 6, 15, 24, 0, 31);
            ctx2d.bezierCurveTo(-15, 24, -13, 8, 1, -10);
            ctx2d.fill();
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.white);
            ctx2d.fillRect(-34, 50, 68, 6);
            ctx2d.restore();
            drawStencilText(
              ctx2d,
              '3',
              width / 2,
              height * 0.9,
              34,
              stencilRgba(STENCIL_PALETTE.white),
              {
                align: 'center',
                weight: 900,
                bridges: false,
              },
            );
            distressCanvas(ctx2d, width, height, 0.3, rand);
          },
          { bleed: STENCIL_PALETTE.red, text: true },
        ),
      hazard_voltage: () =>
        bakeDecal(
          'hazard_voltage',
          256,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            drawWarningTriangle(ctx2d, width, height, stencilRgba(STENCIL_PALETTE.yellow));
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.black);
            ctx2d.save();
            ctx2d.translate(width / 2, height * 0.56);
            ctx2d.beginPath();
            tracePath(ctx2d, [
              [12, -58],
              [-24, 4],
              [-3, 4],
              [-16, 50],
              [26, -14],
              [5, -14],
              [22, -58],
            ]);
            ctx2d.closePath();
            ctx2d.fill();
            ctx2d.restore();
            distressCanvas(ctx2d, width, height, 0.3, rand);
          },
          { bleed: STENCIL_PALETTE.yellow },
        ),
      hazard_general: () =>
        bakeDecal(
          'hazard_general',
          256,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            drawWarningTriangle(ctx2d, width, height, stencilRgba(STENCIL_PALETTE.yellow));
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.black);
            ctx2d.beginPath();
            ctx2d.moveTo(width / 2 - 13, height * 0.34);
            ctx2d.lineTo(width / 2 + 13, height * 0.34);
            ctx2d.lineTo(width / 2 + 7, height * 0.62);
            ctx2d.lineTo(width / 2 - 7, height * 0.62);
            ctx2d.closePath();
            ctx2d.fill();
            ctx2d.beginPath();
            ctx2d.arc(width / 2, height * 0.715, 11, 0, 7);
            ctx2d.fill();
            distressCanvas(ctx2d, width, height, 0.3, rand);
          },
          { bleed: STENCIL_PALETTE.yellow },
        ),
      arrow: () =>
        bakeDecal(
          'arrow',
          384,
          192,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.white);
            ctx2d.beginPath();
            tracePath(ctx2d, [
              [20, 68],
              [226, 68],
              [226, 22],
              [364, 96],
              [226, 170],
              [226, 124],
              [20, 124],
            ]);
            ctx2d.closePath();
            ctx2d.fill();
            ctx2d.globalCompositeOperation = 'destination-out';
            ctx2d.fillRect(118, 0, 9, height);
            ctx2d.fillRect(232, 0, 7, height);
            ctx2d.globalCompositeOperation = 'source-over';
            distressCanvas(ctx2d, width, height, 0.5, rand);
          },
          { bleed: STENCIL_PALETTE.white },
        ),
      no_entry: () =>
        bakeDecal(
          'no_entry',
          256,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.white);
            ctx2d.beginPath();
            ctx2d.arc(128, 128, 112, 0, 7);
            ctx2d.fill();
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.red);
            ctx2d.beginPath();
            ctx2d.arc(128, 128, 102, 0, 7);
            ctx2d.fill();
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.white);
            ctx2d.fillRect(52, 106, 152, 44);
            distressCanvas(ctx2d, width, height, 0.3, rand);
          },
          { bleed: STENCIL_PALETTE.red },
        ),
      logo_a: () =>
        bakeDecal(
          'logo_a',
          640,
          192,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            drawHazardPlate(
              ctx2d,
              width,
              height,
              STENCIL_PALETTE.white,
              (iconCtx: CanvasRenderingContext2D, size: number, _fill: string): void => {
                iconCtx.lineWidth = size * 0.13;
                iconCtx.beginPath();
                iconCtx.arc(0, 0, size * 0.92, 0.25 * Math.PI, 1.75 * Math.PI);
                iconCtx.stroke();
                iconCtx.beginPath();
                iconCtx.moveTo(0, -size * 1.08);
                iconCtx.lineTo(size * 0.26, 0);
                iconCtx.lineTo(0, size * 0.62);
                iconCtx.lineTo(-size * 0.26, 0);
                iconCtx.closePath();
                iconCtx.fill();
                iconCtx.beginPath();
                iconCtx.moveTo(size * 0.5, 0);
                iconCtx.lineTo(size * 1.12, -size * 0.1);
                iconCtx.lineTo(size * 1.12, size * 0.1);
                iconCtx.closePath();
                iconCtx.fill();
              },
              'NORDKAP LINE',
              'ARCTIC  \xB7  ATLANTIC  \xB7  FEEDER',
            );
            distressCanvas(ctx2d, width, height, 0.35, rand);
          },
          { bleed: STENCIL_PALETTE.white, text: true },
        ),
      logo_b: () =>
        bakeDecal(
          'logo_b',
          640,
          192,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            drawHazardPlate(
              ctx2d,
              width,
              height,
              STENCIL_PALETTE.white,
              (iconCtx: CanvasRenderingContext2D, size: number, fill: string): void => {
                iconCtx.fillStyle = fill;
                for (let i = 0; i < 2; i += 1) {
                  const waveY = -size * 0.35 + i * size * 0.55,
                    thickness = size * (0.3 - i * 0.06);
                  iconCtx.beginPath();
                  iconCtx.moveTo(-size * 1.05, waveY - size * 0.25);
                  iconCtx.quadraticCurveTo(-size * 0.3, waveY - size * 0.2, 0, waveY + size * 0.35);
                  iconCtx.quadraticCurveTo(
                    size * 0.3,
                    waveY - size * 0.2,
                    size * 1.05,
                    waveY - size * 0.25,
                  );
                  iconCtx.quadraticCurveTo(
                    size * 0.35,
                    waveY + thickness * 0.2,
                    0,
                    waveY + size * 0.35 + thickness,
                  );
                  iconCtx.quadraticCurveTo(
                    -size * 0.35,
                    waveY + thickness * 0.2,
                    -size * 1.05,
                    waveY - size * 0.25,
                  );
                  iconCtx.fill();
                }
              },
              'TERN OCEANIC',
              'CONTAINER SERVICES',
              STENCIL_PALETTE.orange,
            );
            distressCanvas(ctx2d, width, height, 0.35, rand);
          },
          { bleed: STENCIL_PALETTE.white, text: true },
        ),
      logo_c: () =>
        bakeDecal(
          'logo_c',
          640,
          192,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            drawHazardPlate(
              ctx2d,
              width,
              height,
              STENCIL_PALETTE.navy,
              (iconCtx: CanvasRenderingContext2D, size: number, _fill: string): void => {
                iconCtx.beginPath();
                iconCtx.arc(0, size * 0.25, size * 0.55, Math.PI, 0);
                iconCtx.closePath();
                iconCtx.fill();
                iconCtx.lineWidth = size * 0.1;
                iconCtx.lineCap = 'butt';
                for (let i = 0; i < 7; i += 1) {
                  const angle = Math.PI + ((i + 0.5) / 7) * Math.PI;
                  iconCtx.beginPath();
                  iconCtx.moveTo(
                    Math.cos(angle) * size * 0.7,
                    size * 0.25 + Math.sin(angle) * size * 0.7,
                  );
                  iconCtx.lineTo(
                    Math.cos(angle) * size * 1.05,
                    size * 0.25 + Math.sin(angle) * size * 1.05,
                  );
                  iconCtx.stroke();
                }
                iconCtx.fillRect(-size * 1.05, size * 0.42, size * 2.1, size * 0.13);
                iconCtx.fillRect(-size * 0.8, size * 0.68, size * 1.6, size * 0.1);
              },
              'AUREL PACIFIC',
              'DEEP SEA  \xB7  REEFER  \xB7  BULK',
            );
            distressCanvas(ctx2d, width, height, 0.35, rand);
          },
          { bleed: STENCIL_PALETTE.navy, text: true },
        ),
      logo_d: () =>
        bakeDecal(
          'logo_d',
          640,
          192,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            drawHazardPlate(
              ctx2d,
              width,
              height,
              STENCIL_PALETTE.white,
              (iconCtx: CanvasRenderingContext2D, size: number, fill: string): void => {
                iconCtx.fillRect(-size, -size, size * 0.5, size * 2);
                iconCtx.fillRect(size * 0.5, -size, size * 0.5, size * 2);
                iconCtx.fillRect(-size, -size * 0.2, size * 2, size * 0.4);
                iconCtx.fillStyle = fill;
                iconCtx.fillRect(-size * 0.32, -size, size * 0.64, size * 0.5);
                iconCtx.fillRect(-size * 0.32, size * 0.5, size * 0.64, size * 0.5);
              },
              'HOLMGARD',
              'INTERMODAL  FREIGHT',
              STENCIL_PALETTE.yellow,
            );
            distressCanvas(ctx2d, width, height, 0.35, rand);
          },
          { bleed: STENCIL_PALETTE.white, text: true },
        ),
      berth4: () =>
        bakeDecal(
          'berth4',
          640,
          224,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            ctx2d.strokeStyle = stencilRgba(STENCIL_PALETTE.yellow);
            ctx2d.lineWidth = 12;
            ctx2d.strokeRect(14, 14, width - 28, height - 28);
            ctx2d.globalCompositeOperation = 'destination-out';
            for (const gapX of [width * 0.25, width * 0.75]) {
              ctx2d.fillRect(gapX - 6, 0, 12, height);
            }
            ctx2d.globalCompositeOperation = 'source-over';
            drawStencilText(
              ctx2d,
              'PIER 9',
              width / 2,
              height * 0.76,
              height * 0.66,
              stencilRgba(STENCIL_PALETTE.yellow),
              {
                align: 'center',
                weight: 900,
                maxW: width - 80,
              },
            );
            distressCanvas(ctx2d, width, height, 0.55, rand);
          },
          { bleed: STENCIL_PALETTE.yellow, text: true },
        ),
      caution_stripes: () =>
        bakeDecal(
          'caution_stripes',
          512,
          128,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.black);
            ctx2d.fillRect(0, 8, width, height - 16);
            ctx2d.save();
            ctx2d.beginPath();
            ctx2d.rect(0, 8, width, height - 16);
            ctx2d.clip();
            ctx2d.fillStyle = stencilRgba(STENCIL_PALETTE.yellow);
            for (let stripeX = -height; stripeX < width + height; stripeX += 64) {
              ctx2d.beginPath();
              ctx2d.moveTo(stripeX, height);
              ctx2d.lineTo(stripeX + 32, height);
              ctx2d.lineTo(stripeX + 32 + height, 0);
              ctx2d.lineTo(stripeX + height, 0);
              ctx2d.closePath();
              ctx2d.fill();
            }
            ctx2d.restore();
            distressCanvas(ctx2d, width, height, 0.5, rand);
          },
          { bleed: STENCIL_PALETTE.black },
        ),
      grime_streak: () =>
        bakeDecal(
          'grime_streak',
          128,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            for (let i = 0; i < 46; i += 1) {
              const x = width * (0.12 + 0.76 * (rand() * 0.5 + rand() * 0.5)),
                len = height * (0.25 + rand() * 0.7),
                streakW = 1.5 + rand() * rand() * 12,
                alpha = 0.05 + rand() * 0.16,
                grad = ctx2d.createLinearGradient(0, 0, 0, len);
              grad.addColorStop(0, `rgba(26,23,19,${alpha})`);
              grad.addColorStop(0.15, `rgba(26,23,19,${alpha * 1.3})`);
              grad.addColorStop(1, 'rgba(26,23,19,0)');
              ctx2d.fillStyle = grad;
              ctx2d.fillRect(x - streakW / 2 + (rand() - 0.5) * 2, 0, streakW, len);
            }
          },
          { rough: 0.85, bleed: [26, 23, 19] },
        ),
      rust_run: () =>
        bakeDecal(
          'rust_run',
          128,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            for (let i = 0; i < 40; i += 1) {
              const x = width * (0.2 + 0.6 * (rand() * 0.5 + rand() * 0.5)),
                len = height * (0.2 + rand() * 0.75),
                streakW = 1.2 + rand() * rand() * 9,
                alpha = 0.08 + rand() * 0.22,
                rgb = ((): '118,52,18' | '150,78,26' => {
                  if (rand() < 0.5) {
                    return '118,52,18';
                  }
                  return '150,78,26';
                })(),
                grad = ctx2d.createLinearGradient(0, 8, 0, len);
              grad.addColorStop(0, `rgba(${rgb},${alpha * 1.4})`);
              grad.addColorStop(0.3, `rgba(${rgb},${alpha})`);
              grad.addColorStop(1, `rgba(${rgb},0)`);
              ctx2d.fillStyle = grad;
              ctx2d.fillRect(x - streakW / 2, 8, streakW, len);
            }
            for (let i = 0; i < 9; i += 1) {
              ctx2d.fillStyle = `rgba(${((): '70,30,14' | '104,44,16' => {
                if (rand() < 0.5) {
                  return '70,30,14';
                }
                return '104,44,16';
              })()},${0.5 + rand() * 0.4})`;
              traceBlobPath(
                ctx2d,
                width * (0.3 + rand() * 0.4),
                6 + rand() * 12,
                3 + rand() * 8,
                rand,
                0.5,
                7,
              );
              ctx2d.fill();
            }
          },
          { rough: 0.9, bleed: [118, 52, 18] },
        ),
      oil_stain: () =>
        bakeDecal(
          'oil_stain',
          256,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            for (let i = 0; i < 26; i += 1) {
              const angle = rand() * 7,
                dist = rand() ** 1.5 * width * 0.26,
                cx = width / 2 + Math.cos(angle) * dist,
                cy = height / 2 + Math.sin(angle) * dist * 0.8,
                radius = width * (0.06 + rand() * 0.16),
                grad = ctx2d.createRadialGradient(cx, cy, radius * 0.2, cx, cy, radius);
              grad.addColorStop(0, `rgba(10,10,11,${0.35 + rand() * 0.3})`);
              grad.addColorStop(0.75, 'rgba(12,11,10,0.22)');
              grad.addColorStop(1, 'rgba(12,11,10,0)');
              ctx2d.fillStyle = grad;
              ctx2d.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
            }
            for (let i = 0; i < 30; i += 1) {
              ctx2d.fillStyle = `rgba(10,10,11,${0.3 + rand() * 0.4})`;
              const angle = rand() * 7,
                dist = width * (0.25 + rand() * 0.2);
              ctx2d.beginPath();
              ctx2d.arc(
                width / 2 + Math.cos(angle) * dist,
                height / 2 + Math.sin(angle) * dist,
                1 + rand() * 4,
                0,
                7,
              );
              ctx2d.fill();
            }
          },
          { rough: 0.12, bleed: [10, 10, 11] },
        ),
      leak_stain: () =>
        bakeDecal(
          'leak_stain',
          192,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            for (let i = 0; i < 18; i += 1) {
              const x = width * (0.3 + rand() * 0.4),
                y = height * (0.12 + rand() * 0.2),
                radius = width * (0.1 + rand() * 0.2),
                grad = ctx2d.createRadialGradient(x, y, radius * 0.5, x, y, radius);
              grad.addColorStop(0, 'rgba(150,146,130,0.0)');
              grad.addColorStop(0.8, `rgba(168,162,140,${0.18 + rand() * 0.2})`);
              grad.addColorStop(1, 'rgba(168,162,140,0)');
              ctx2d.fillStyle = grad;
              ctx2d.fillRect(x - radius, y - radius, radius * 2, radius * 2);
            }
            for (let i = 0; i < 22; i += 1) {
              const x = width * (0.25 + 0.5 * rand()),
                len = height * (0.3 + rand() * 0.6),
                streakW = 2 + rand() * 9,
                alpha = 0.08 + rand() * 0.16,
                rgb = ((): '160,154,132' | '60,66,52' => {
                  if (rand() < 0.6) {
                    return '160,154,132';
                  }
                  return '60,66,52';
                })(),
                grad = ctx2d.createLinearGradient(0, height * 0.2, 0, height * 0.2 + len);
              grad.addColorStop(0, `rgba(${rgb},${alpha})`);
              grad.addColorStop(1, `rgba(${rgb},0)`);
              ctx2d.fillStyle = grad;
              ctx2d.fillRect(x, height * 0.2, streakW, len);
            }
          },
          { rough: 0.8, bleed: [160, 154, 132] },
        ),
      bullet_metal: () =>
        bakeDecal(
          'bullet_metal',
          128,
          128,
          (
            ctx2d: CanvasRenderingContext2D,
            _width: number,
            _height: number,
            rand: RandFn,
          ): void => {
            ctx2d.fillStyle = 'rgba(96,52,40,0.9)';
            traceBlobPath(ctx2d, 64, 64, 30, rand, 0.4, 11);
            ctx2d.fill();
            ctx2d.fillStyle = 'rgba(150,152,156,0.95)';
            traceBlobPath(ctx2d, 64, 64, 22, rand, 0.3, 12);
            ctx2d.fill();
            ctx2d.strokeStyle = 'rgba(205,207,210,0.9)';
            ctx2d.lineWidth = 1;
            for (let i = 0; i < 14; i += 1) {
              const angle = rand() * 7;
              ctx2d.beginPath();
              ctx2d.moveTo(64 + Math.cos(angle) * 9, 64 + Math.sin(angle) * 9);
              ctx2d.lineTo(
                64 + Math.cos(angle) * (16 + rand() * 10),
                64 + Math.sin(angle) * (16 + rand() * 10),
              );
              ctx2d.stroke();
            }
            const grad = ctx2d.createRadialGradient(64, 64, 2, 64, 64, 12);
            grad.addColorStop(0, 'rgba(4,4,5,1)');
            grad.addColorStop(0.75, 'rgba(10,10,12,1)');
            grad.addColorStop(1, 'rgba(70,72,76,0.9)');
            ctx2d.fillStyle = grad;
            traceBlobPath(ctx2d, 64, 64, 12, rand, 0.15, 12);
            ctx2d.fill();
            ctx2d.strokeStyle = 'rgba(230,232,235,0.85)';
            ctx2d.lineWidth = 1.5;
            ctx2d.beginPath();
            ctx2d.arc(64, 64, 12.5, 3.6, 5.6);
            ctx2d.stroke();
          },
          { rough: 0.4, metal: 0.8, bleed: [96, 52, 40] },
        ),
      bullet_concrete: () =>
        bakeDecal(
          'bullet_concrete',
          128,
          128,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            const halo = ctx2d.createRadialGradient(64, 64, 20, 64, 64, 60);
            halo.addColorStop(0, 'rgba(176,172,162,0.5)');
            halo.addColorStop(1, 'rgba(176,172,162,0)');
            ctx2d.fillStyle = halo;
            ctx2d.fillRect(0, 0, width, height);
            ctx2d.fillStyle = 'rgba(168,164,154,0.95)';
            traceBlobPath(ctx2d, 64, 64, 32, rand, 0.35, 13);
            ctx2d.fill();
            ctx2d.fillStyle = 'rgba(120,116,108,0.95)';
            traceBlobPath(ctx2d, 65, 66, 20, rand, 0.35, 11);
            ctx2d.fill();
            ctx2d.strokeStyle = 'rgba(40,38,36,0.8)';
            ctx2d.lineWidth = 1;
            for (let i = 0; i < 6; i += 1) {
              let angle = rand() * 7,
                x = 64 + Math.cos(angle) * 14,
                y = 64 + Math.sin(angle) * 14;
              ctx2d.beginPath();
              ctx2d.moveTo(x, y);
              for (let j = 0; j < 5; j += 1) {
                angle += (rand() - 0.5) * 0.9;
                x += Math.cos(angle) * 8;
                y += Math.sin(angle) * 8;
                ctx2d.lineTo(x, y);
              }
              ctx2d.stroke();
            }
            const holeGrad = ctx2d.createRadialGradient(64, 64, 1, 64, 64, 11);
            holeGrad.addColorStop(0, 'rgba(18,17,16,1)');
            holeGrad.addColorStop(1, 'rgba(60,58,54,0.95)');
            ctx2d.fillStyle = holeGrad;
            traceBlobPath(ctx2d, 64, 64, 10, rand, 0.3, 9);
            ctx2d.fill();
            for (let i = 0; i < 40; i += 1) {
              ctx2d.fillStyle = `rgba(${((): '90,86,80' | '190,186,176' => {
                if (rand() < 0.5) {
                  return '90,86,80';
                }
                return '190,186,176';
              })()},0.8)`;
              const angle = rand() * 7,
                dist = 10 + rand() * 24;
              ctx2d.fillRect(
                64 + Math.cos(angle) * dist,
                64 + Math.sin(angle) * dist,
                1 + rand() * 2,
                1 + rand() * 2,
              );
            }
          },
          { rough: 0.95, bleed: [168, 164, 154] },
        ),
      scorch: () =>
        bakeDecal(
          'scorch',
          256,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            for (let i = 0; i < 40; i += 1) {
              const angle = rand() * 7,
                dist = rand() ** 1.2 * width * 0.3,
                cx = width / 2 + Math.cos(angle) * dist,
                cy = height / 2 + Math.sin(angle) * dist,
                radius = width * (0.07 + rand() * 0.15) * (1.2 - dist / (width * 0.4)),
                grad = ctx2d.createRadialGradient(cx, cy, 0, cx, cy, Math.max(4, radius));
              grad.addColorStop(0, `rgba(8,7,6,${0.3 + rand() * 0.3})`);
              grad.addColorStop(1, 'rgba(8,7,6,0)');
              ctx2d.fillStyle = grad;
              ctx2d.fillRect(0, 0, width, height);
            }
            ctx2d.strokeStyle = 'rgba(8,7,6,0.25)';
            for (let i = 0; i < 50; i += 1) {
              const angle = rand() * 7,
                innerR = width * 0.1,
                outerR = width * (0.25 + rand() * 0.22);
              ctx2d.lineWidth = 1 + rand() * 3;
              ctx2d.beginPath();
              ctx2d.moveTo(
                width / 2 + Math.cos(angle) * innerR,
                height / 2 + Math.sin(angle) * innerR,
              );
              ctx2d.lineTo(
                width / 2 + Math.cos(angle) * outerR,
                height / 2 + Math.sin(angle) * outerR,
              );
              ctx2d.stroke();
            }
          },
          { rough: 0.95, bleed: [8, 7, 6] },
        ),
      crack: () =>
        bakeDecal(
          'crack',
          256,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            ctx2d.lineCap = 'round';
            ctx2d.lineJoin = 'round';
            const drawCrack = (
              x: number,
              y: number,
              angle: number,
              length: number,
              lineW: number,
              depth: number,
            ): void => {
              ctx2d.strokeStyle = `rgba(20,19,18,${0.6 + 0.35 * Math.min(1, lineW / 2.5)})`;
              ctx2d.lineWidth = lineW;
              ctx2d.beginPath();
              ctx2d.moveTo(x, y);
              const steps = Math.floor(length / 9);
              for (let i = 0; i < steps; i += 1) {
                angle += (rand() - 0.5) * 0.8;
                x += Math.cos(angle) * 9;
                y += Math.sin(angle) * 9;
                ctx2d.lineTo(x, y);
                if (depth > 0 && rand() < 0.22) {
                  ctx2d.stroke();
                  drawCrack(
                    x,
                    y,
                    angle +
                      ((): 1 | -1 => {
                        if (rand() < 0.5) {
                          return 1;
                        }
                        return -1;
                      })() *
                        (0.5 + rand() * 0.7),
                    length * (0.3 + rand() * 0.3),
                    lineW * 0.6,
                    depth - 1,
                  );
                  ctx2d.strokeStyle = `rgba(20,19,18,${0.6 + 0.35 * Math.min(1, lineW / 2.5)})`;
                  ctx2d.lineWidth = lineW;
                  ctx2d.beginPath();
                  ctx2d.moveTo(x, y);
                }
              }
              ctx2d.stroke();
            };
            drawCrack(width * 0.5, height * 0.5, rand() * 7, width * 0.42, 2.6, 3);
            drawCrack(width * 0.5, height * 0.5, rand() * 7 + 2, width * 0.4, 2.2, 3);
            drawCrack(width * 0.5, height * 0.5, rand() * 7 + 4, width * 0.36, 1.8, 2);
          },
          { rough: 0.95, bleed: [20, 19, 18] },
        ),
      graffiti_tag: () =>
        bakeDecal(
          'graffiti_tag',
          384,
          256,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            ctx2d.lineCap = 'round';
            ctx2d.lineJoin = 'round';
            const strokeCurve = (
                points: ReadonlyArray<readonly number[]>,
                lineW: number,
                color: string,
              ): void => {
                const start = points[0] ?? [];
                ctx2d.strokeStyle = color;
                ctx2d.lineWidth = lineW;
                ctx2d.beginPath();
                ctx2d.moveTo(start[0] ?? 0, start[1] ?? 0);
                for (let i = 1; i < points.length - 1; i += 2) {
                  const mid = points[i] ?? [];
                  const end = points[i + 1] ?? [];
                  ctx2d.quadraticCurveTo(mid[0] ?? 0, mid[1] ?? 0, end[0] ?? 0, end[1] ?? 0);
                }
                ctx2d.stroke();
              },
              paint = 'rgba(206,214,208,0.92)',
              letters = [
                [
                  [40, 60],
                  [36, 130],
                  [48, 200],
                  [70, 150],
                  [44, 128],
                  [80, 110],
                  [104, 70],
                ],
                [
                  [104, 70],
                  [76, 140],
                  [108, 190],
                  [150, 200],
                  [150, 110],
                  [140, 60],
                  [112, 84],
                ],
                [
                  [168, 196],
                  [172, 120],
                  [186, 62],
                  [200, 110],
                  [226, 92],
                  [214, 150],
                  [236, 196],
                ],
                [
                  [250, 76],
                  [300, 60],
                  [318, 66],
                  [282, 110],
                  [262, 178],
                  [300, 200],
                  [334, 176],
                ],
              ];
            for (const letter of letters) {
              strokeCurve(letter, 12, 'rgba(206,214,208,0.25)');
              strokeCurve(letter, 7, paint);
            }
            strokeCurve(
              [
                [30, 222],
                [180, 236],
                [352, 206],
              ],
              5,
              paint,
            );
            strokeCurve(
              [
                [330, 40],
                [344, 30],
                [356, 44],
              ],
              5,
              paint,
            );
            for (let i = 0; i < 7; i += 1) {
              const x = 50 + rand() * 290,
                y = 150 + rand() * 50,
                len = 12 + rand() * 46,
                grad = ctx2d.createLinearGradient(0, y, 0, y + len);
              grad.addColorStop(0, paint);
              grad.addColorStop(1, 'rgba(206,214,208,0)');
              ctx2d.fillStyle = grad;
              ctx2d.fillRect(x, y, 2 + rand() * 2, len);
            }
            for (let i = 0; i < 260; i += 1) {
              ctx2d.fillStyle = `rgba(206,214,208,${rand() * 0.5})`;
              ctx2d.fillRect(30 + rand() * 330, 40 + rand() * 190, 1.2, 1.2);
            }
            distressCanvas(ctx2d, width, height, 0.25, rand);
          },
          { rough: 0.6, bleed: [206, 214, 208] },
        ),
      csc_plate: () =>
        bakeDecal(
          'csc_plate',
          288,
          200,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            const grad = ctx2d.createLinearGradient(0, 0, width, height);
            grad.addColorStop(0, 'rgb(150,152,150)');
            grad.addColorStop(0.5, 'rgb(176,178,176)');
            grad.addColorStop(1, 'rgb(138,140,138)');
            ctx2d.fillStyle = grad;
            ctx2d.beginPath();
            if (ctx2d.roundRect) {
              ctx2d.roundRect(3, 3, width - 6, height - 6, 8);
            } else {
              ctx2d.rect(3, 3, width - 6, height - 6);
            }
            ctx2d.fill();
            ctx2d.strokeStyle = 'rgba(40,42,44,0.8)';
            ctx2d.lineWidth = 2;
            ctx2d.strokeRect(11, 11, width - 22, height - 22);
            for (const [boltX, boltY] of [
              [20, 20],
              [width - 20, 20],
              [20, height - 20],
              [width - 20, height - 20],
            ]) {
              ctx2d.fillStyle = 'rgb(96,98,98)';
              ctx2d.beginPath();
              ctx2d.arc(readDefined(boltX), readDefined(boltY), 5, 0, 7);
              ctx2d.fill();
              ctx2d.fillStyle = 'rgba(230,232,232,0.7)';
              ctx2d.beginPath();
              ctx2d.arc(readDefined(boltX) - 1.2, readDefined(boltY) - 1.2, 2, 0, 7);
              ctx2d.fill();
            }
            const ink = 'rgba(28,30,32,0.92)';
            drawStencilText(ctx2d, 'SAFETY APPROVAL PLATE', width / 2, 46, 19, ink, {
              font: 'sans',
              weight: 600,
              align: 'center',
              spacing: 1.5,
              maxW: width - 60,
            });
            [
              'APPROVAL REF   SL/PA-4207/19',
              'DATE MANUFACTURED   03/2019',
              'IDENT NO   SLTU 402719 6',
              'MAX GROSS   30 480 KG',
              'STACKING LOAD   192 000 KG',
              'RACKING TEST   150 KN',
              'NEXT EXAM   09/2027',
            ].forEach((line: string, row: number): void => {
              drawStencilText(ctx2d, line, 30, 70 + row * 16.5, 11, ink, {
                font: 'mono',
                weight: 500,
                spacing: 0,
                maxW: width - 60,
              });
              ctx2d.fillStyle = 'rgba(28,30,32,0.35)';
              ctx2d.fillRect(30, 73 + row * 16.5, width - 60, 1);
            });
            ctx2d.fillStyle = 'rgba(60,40,24,0.25)';
            for (let i = 0; i < 30; i += 1) {
              traceBlobPath(ctx2d, rand() * width, rand() * height, 2 + rand() * 9, rand, 0.5, 7);
              ctx2d.fill();
            }
          },
          { rough: 0.45, metal: 0.75, text: true },
        ),
      numbers_0_9: () =>
        bakeDecal(
          'numbers_0_9',
          640,
          128,
          (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
            for (let digit = 0; digit < 10; digit += 1) {
              drawStencilText(
                ctx2d,
                String(digit),
                digit * 64 + 32,
                height * 0.86,
                height * 0.92,
                stencilRgba(STENCIL_PALETTE.white),
                {
                  align: 'center',
                  weight: 900,
                  maxW: 54,
                },
              );
            }
            distressCanvas(ctx2d, width, height, 0.3, rand);
          },
          { bleed: STENCIL_PALETTE.white, text: true },
        ),
    },
    decalNames = Object.keys(decalBakers),
    warned = new Set();
  const getDecal = function getDecal(name: string): BakedDecal {
    let decal = cache.get(`d:${name}`);
    if (decal) {
      return decal;
    }
    const bake = atKey(decalBakers, name);
    if (!bake) {
      if (!warned.has(name)) {
        warned.add(name);
        log.warn(`[mats] unknown decal "${name}"`);
      }
      decal = getDecal('grime_streak');
    } else {
      const baked = bake();
      decal = { material: baked.material, aspect: baked.aspect };
      decal.material.name = `decal_${name}`;
    }
    return (cache.set(`d:${name}`, decal), decal);
  };
  const getNumberDecal = function getNumberDecal(digit: number) {
    const key = `n:${digit}`;
    let decal = cache.get(key);
    if (decal) {
      return decal;
    }
    const sheetMat = getDecal('numbers_0_9').material,
      source = sheetMat.map;
    if (!source) {
      throw new Error('[mats] numbers decal missing map');
    }
    const map = source.clone();
    map.repeat.set(0.1, 1);
    map.offset.set((Math.abs(digit | 0) % 10) / 10, 0);
    map.needsUpdate = true;
    const material = sheetMat.clone();
    return (
      (material.map = map),
      redrawers.push((): void => {
        map.needsUpdate = true;
      }),
      (decal = { material: material, aspect: 0.5 }),
      cache.set(key, decal),
      decal
    );
  };
  const getLabel = function getLabel(
    raw: unknown,
    opts: { color?: string; font?: string; distress?: number } = {},
  ) {
    const text =
      (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean'
        ? String(raw)
        : raw === undefined
          ? ''
          : ''
      ).toUpperCase() || ' ';
    const colorName = ((): string => {
      if (opts.color && atKey(STENCIL_PALETTE, opts.color)) {
        return opts.color;
      }
      return 'white';
    })();
    const swatch = atKey(STENCIL_PALETTE, colorName) ?? STENCIL_PALETTE.white;
    const font = opts.font === 'sans' ? 'sans' : 'stencil',
      distress = opts.distress !== undefined ? opts.distress : 0.35,
      key = `l:${text}|${colorName}|${font}|${distress}`;
    let decal = cache.get(key);
    if (decal) {
      return decal;
    }
    const baseH = 128,
      fontPx = 100,
      measureCtx = makeCanvas(4, 4).getContext('2d');
    if (!measureCtx) {
      throw new Error('canvas 2d unavailable');
    }
    const fontFamily = font === 'sans' ? STENCIL_FONT_SANS : STENCIL_FONT_DISPLAY,
      weight = font === 'sans' ? 600 : 700,
      spacing = fontPx * 0.06,
      textW = measureStencilText(measureCtx, text, fontPx, fontFamily, weight, spacing),
      scale = Math.min(1, 2e3 / (textW + 32)),
      canvasW = Math.max(48, Math.ceil((textW + 32) * scale)),
      canvasH = Math.ceil(baseH * scale),
      baked = bakeDecal(
        key,
        canvasW,
        canvasH,
        (ctx2d: CanvasRenderingContext2D, width: number, height: number, rand: RandFn): void => {
          ctx2d.save();
          ctx2d.scale(scale, scale);
          drawStencilText(ctx2d, text, 16, baseH * 0.84, fontPx, stencilRgba(swatch), {
            font: font,
            weight: weight,
            spacing: spacing,
            fitW: textW,
          });
          ctx2d.restore();
          distressCanvas(ctx2d, width, height, distress, rand);
        },
        { bleed: swatch, text: true, rough: 0.65 },
      );
    return (
      (decal = { material: baked.material, aspect: baked.aspect }),
      (decal.material.name = 'label'),
      cache.set(key, decal),
      decal
    );
  };
  try {
    if (typeof document < 'u' && document.fonts && document.fonts.load) {
      let redrawTimer: ReturnType<typeof setTimeout> | undefined;
      const redrawAll: () => void = (): void => {
        redrawTimer = undefined;
        for (const redraw of redrawers) {
          try {
            redraw();
          } catch (error) {
            log.errorOnce('decals: redraw', error);
          }
        }
      };
      for (const font of [
        '700 20px "Big Shoulders Display"',
        '900 20px "Big Shoulders Display"',
        '600 20px "Barlow Condensed"',
        '500 20px "IBM Plex Mono"',
      ]) {
        document.fonts.load(font).then(
          (faces: FontFace[]): undefined => {
            if (faces && faces.length && redrawTimer === undefined) {
              redrawTimer = setTimeout((): void => {
                redrawAll();
              }, 120);
            }
            return undefined;
          },
          (): void => {},
        );
      }
    }
  } catch (error) {
    log.errorOnce('decals: schedule redraw', error);
  }
  return {
    decal: getDecal,
    label: getLabel,
    number: getNumberDecal,
    names: decalNames,
    bytes: (): number => bytes,
  };
};
const decalsStamp = {
    asphalt: { surface: 'asphalt', size: 1, tile: 2, bump: 1.6, hero: true },
    concrete: { surface: 'concrete', size: 1, tile: 3, bump: 2.5, hero: true },
    brick: { surface: 'brick', size: 0.5, tile: 1.8, bump: 6, hero: true },
    epoxy: { surface: 'epoxy', size: 0.5, tile: 4, bump: 3 },
    paint: { surface: 'paint', size: 1, tile: 2.5, bump: 2.5, p: [0.5], hero: true },
    // Painted plaster / concrete walls: the paint surface with almost no chipping (no primer / rust / bare steel)
    paint_wall: { surface: 'paint', size: 1, tile: 2.5, bump: 1.2, p: [0.04], hero: true },
    hull: { surface: 'hull', size: 0.5, tile: 4, bump: 12 },
    galv: { surface: 'galv', size: 0.5, tile: 1, bump: 0.8 },
    metal: { surface: 'metal', size: 0.5, tile: 1, bump: 0.5, p: [1] },
    brushed: { surface: 'brushed', size: 0.5, tile: 0.5, bump: 0.4 },
    rust: { surface: 'rust', size: 0.5, tile: 1.2, bump: 3 },
    diamond: { surface: 'diamond', size: 0.5, tile: 0.5, bump: 2 },
    corrugated: {
      surface: 'corrugated',
      size: 0.5,
      tile: [0.762, 2.286],
      bump: 19,
    },
    chainlink: { surface: 'chainlink', size: 0.5, tile: 0.5, bump: 5 },
    hazard: { surface: 'hazard', size: 0.5, tile: 1, bump: 2.5 },
    gunmetal: {
      surface: 'gunmetal',
      size: 0.5,
      tile: 0.25,
      bump: 0.3,
      p: [0.6],
    },
    anodized: {
      surface: 'gunmetal',
      size: 0.5,
      tile: 0.25,
      bump: 0.25,
      p: [0.2],
      seed: 11,
    },
    polymer: { surface: 'polymer', size: 0.25, tile: 0.1, bump: 0.4 },
    carbon: { surface: 'carbon', size: 0.25, tile: 0.05, bump: 0.5 },
    fabric: { surface: 'fabric', size: 0.25, tile: 0.05, bump: 0.4 },
    armor: { surface: 'armor', size: 0.5, tile: 0.5, bump: 0.8 },
    wood: { surface: 'wood', size: 0.5, tile: 1.2, bump: 2.6 },
    plastic: { surface: 'plastic', size: 0.5, tile: 1, bump: 1 },
    tarp: { surface: 'tarp', size: 0.5, tile: 1.5, bump: 20 },
    cardboard: { surface: 'cardboard', size: 0.5, tile: 1, bump: 0.8 },
    rope: { surface: 'rope', size: 0.25, tile: 0.1, bump: 4 },
    tire: { surface: 'tire', size: 0.5, tile: [0.5, 0.3], bump: 7 },
    glass: { surface: 'glass', size: 0.5, tile: 1.5, bump: 1.5, p: [0.3] },
    glass_dirty: {
      surface: 'glass',
      size: 0.5,
      tile: 1.5,
      bump: 1.5,
      p: [1],
      seed: 40,
    },
    water: { surface: 'water', size: 0.25, tile: 4, bump: 30 },
  },
  decalsCA = [0.42, 0.38, 0.5, 0] as const,
  decalsKc = [0.05, 0.62, 0.65, 0.7] as const,
  decalsAa = [0, 0.7, 0.55, 0.5] as const,
  decalsUA = [0.3, 0.6, 0.55, 0] as const,
  decalsI1 = [0.08, 0.62, 0.6, 0.5] as const,
  decalsU3 = [0.4, 0.5, 0.6, 0] as const,
  decalsS1 = [0, 1, 0, 0] as const,
  decalsO1 = [0.22, 0.12, 0.35, 0.35] as const,
  decalsHA = [0.14, 0.1, 0.8, 0.2] as const,
  decalsR1 = [0.07, 0.06, 3, 0] as const,
  decalsA1 = [0, 0, 1, 0] as const,
  decalsNt = (set: string, overrides: Partial<SurfaceDef> = {}): SurfaceDef => ({
    set: set,
    tint: 0,
    color: 16_777_215,
    rough: 1,
    metal: 1,
    wet: decalsCA,
    macro: decalsHA,
    nrm: 1,
    ...overrides,
  }),
  decalsXa = (color: number) =>
    decalsNt('paint', {
      tint: 1,
      color: color,
      wet: decalsKc,
      macro: [0.2, 0.16, 0.4, 0.45],
    }),
  decalsL1 = {
    asphalt: decalsNt('asphalt', { wet: [0.45, 0.3, 0.5, 0], macro: decalsO1 }),
    concrete: decalsNt('concrete', { macro: decalsO1 }),
    concrete_dirty: decalsNt('concrete', {
      color: 13_616_822,
      macro: [0.3, 0.15, 0.35, 0.9],
    }),
    // Painted walls read as one coat of paint: the paint surface and little macro / grime variation (the concrete
    // surface's baked stains looked like camouflage on whole walls)
    concrete_painted: decalsNt('paint_wall', {
      tint: 1,
      color: 9_343_638,
      rough: 0.9,
      wet: [0.15, 0.55, 0.6, 0.3],
      macro: [0.05, 0.06, 0.35, 0.08],
    }),
    brick: decalsNt('brick'),
    floor_epoxy: decalsNt('epoxy', {
      wet: [0.04, 0.75, 0.4, 0],
      macro: [0.12, 0.2, 0.45, 0.25],
    }),
    paint_red: decalsXa(8_200_729),
    paint_blue: decalsXa(2_047_846),
    paint_green: decalsXa(2_906_692),
    paint_yellow: decalsXa(12_159_516),
    paint_orange: decalsXa(11_751_962),
    paint_white: decalsXa(12_172_214),
    paint_grey: decalsXa(5_922_920),
    paint_teal: decalsXa(2_055_523),
    steel_galv: decalsNt('galv', { wet: decalsAa }),
    steel_dark: decalsNt('metal', {
      tint: 1,
      color: 4_014_406,
      rough: 1.15,
      wet: decalsAa,
    }),
    steel_worn: decalsNt('metal', {
      tint: 1,
      color: 9_080_466,
      rough: 0.9,
      wet: decalsAa,
    }),
    steel_bare: decalsNt('brushed', {
      tint: 1,
      color: 11_843_771,
      wet: decalsAa,
      macro: decalsR1,
    }),
    steel_rust: decalsNt('rust', { wet: decalsUA }),
    diamond_plate: decalsNt('diamond', { wet: decalsAa }),
    corrugated_roof: decalsNt('corrugated', { wet: decalsAa }),
    chainlink: decalsNt('chainlink', {
      tint: 3,
      alphaCut: true,
      side: 2,
      wet: decalsS1,
      macro: decalsA1,
    }),
    aluminium: decalsNt('brushed', {
      tint: 1,
      color: 12_896_459,
      rough: 1.15,
      wet: decalsAa,
      macro: decalsR1,
    }),
    brass: decalsNt('brushed', {
      tint: 1,
      color: 12_753_477,
      rough: 0.9,
      wet: decalsAa,
      macro: [0.1, 0.08, 20, 0],
    }),
    hazard_stripes: decalsNt('hazard', { wet: decalsKc }),
    gunmetal: decalsNt('gunmetal', {
      tint: 1,
      color: 2_764_081,
      wet: [0, 0.75, 0.6, 0.5],
      macro: [0.08, 0.06, 6, 0],
    }),
    anodized_black: decalsNt('anodized', {
      tint: 1,
      color: 1_184_790,
      rough: 0.72,
      metal: 0.9,
      wet: [0, 0.75, 0.6, 0.5],
      macro: [0.06, 0.05, 6, 0],
    }),
    polymer_black: decalsNt('polymer', {
      tint: 1,
      color: 1_513_498,
      wet: [0, 0.7, 0.6, 0.5],
      macro: [0.06, 0.06, 6, 0],
    }),
    polymer_tan: decalsNt('polymer', {
      tint: 1,
      color: 7_299_144,
      wet: [0, 0.7, 0.6, 0.5],
      macro: [0.06, 0.06, 6, 0],
    }),
    rubber: decalsNt('polymer', {
      tint: 1,
      color: 1_052_688,
      rough: 1.4,
      wet: [0.05, 0.6, 0.6, 0.4],
      macro: [0.06, 0.06, 6, 0],
    }),
    carbon: decalsNt('carbon', {
      wet: [0, 0.8, 0.6, 0.5],
      macro: [0.05, 0.05, 6, 0],
    }),
    glove_fabric: decalsNt('fabric', {
      tint: 1,
      color: 3_421_234,
      rough: 0.92,
      metal: 0,
      wet: [0.3, 0.7, 0.6, 0],
      macro: [0.08, 0.04, 8, 0],
    }),
    armor_white: decalsNt('armor', {
      tint: 1,
      color: 11_449_528,
      wet: decalsKc,
      macro: [0.08, 0.08, 2.5, 0.15],
    }),
    armor_orange: decalsNt('armor', {
      tint: 1,
      color: 12_670_234,
      wet: decalsKc,
      macro: [0.08, 0.08, 2.5, 0.15],
    }),
    wood_pallet: decalsNt('wood', { wet: decalsU3, macro: [0.2, 0.1, 0.9, 0.4] }),
    wood_dark: decalsNt('wood', {
      color: 9_074_794,
      wet: decalsU3,
      macro: [0.2, 0.1, 0.9, 0.4],
    }),
    plastic_blue: decalsNt('plastic', { tint: 1, color: 1_920_134, wet: decalsI1 }),
    plastic_red: decalsNt('plastic', { tint: 1, color: 9_314_074, wet: decalsI1 }),
    plastic_grey: decalsNt('plastic', { tint: 1, color: 4_935_508, wet: decalsI1 }),
    tarp: decalsNt('tarp', {
      tint: 1,
      color: 3_885_626,
      wet: decalsI1,
      macro: [0.1, 0.1, 1.2, 0.2],
    }),
    cardboard: decalsNt('cardboard', { wet: [0.4, 0.75, 0.6, 0] }),
    rope: decalsNt('rope', { macro: decalsR1 }),
    tire: decalsNt('tire', { wet: [0.1, 0.6, 0.6, 0.3], macro: decalsR1 }),
    glass: decalsNt('glass', { tint: 3, transparent: true, wet: decalsS1, macro: decalsA1 }),
    glass_dirty: decalsNt('glass_dirty', {
      tint: 3,
      transparent: true,
      wet: decalsS1,
      macro: decalsA1,
    }),
    /** Painted hull plate: white base, all color from vertex colors (one merged mesh per boat). */
    hull_plate: decalsXa(16_777_215),
    /** Container corrugated steel: white base, color from vertex colors. */
    container_steel: decalsNt('corrugated', { tint: 1, color: 16_777_215, wet: decalsAa }),
    water_dark: decalsNt('water', { wet: decalsS1, macro: decalsA1 }),
  },
  decalsFA = decalsNt('metal', { tint: 1, color: 8_027_520, wet: decalsAa });
export {
  createDecals,
  decalsNt,
  decalsXa,
  decalsA1,
  decalsAa,
  decalsStamp,
  decalsCA,
  decalsFA,
  decalsHA,
  decalsI1,
  decalsKc,
  decalsL1,
  decalsO1,
  decalsR1,
  decalsS1,
  decalsU3,
  decalsUA,
};
