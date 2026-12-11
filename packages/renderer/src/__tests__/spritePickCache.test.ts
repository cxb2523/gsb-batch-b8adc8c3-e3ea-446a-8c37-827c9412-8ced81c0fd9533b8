import { afterEach, describe, expect, it, vi } from 'vitest'
import { RenderSystem } from '../webglRenderSystem'
import { SpriteLayer } from '../spriteLayer'
import { releasePickSource } from '../spritePick'
import { createRecordingCanvas, installHeadlessCanvasDOM } from '../testing/recordingGL'

afterEach(() => vi.restoreAllMocks())

type FakeCanvas = HTMLCanvasElement & {
  /** Alpha plane the scratch-canvas mock serves on the next read. */
  alpha: Uint8Array
  /** How often the pixels were read back (getImageData). */
  reads: number
  repaint(opaque: (x: number, y: number) => boolean): void
  resize(w: number, h: number, opaque: (x: number, y: number) => boolean): void
}

/** A canvas-like pick source with mutable pixels and a read counter. */
function fakeCanvas(w: number, h: number, opaque: (x: number, y: number) => boolean): FakeCanvas {
  const c = {
    width: w,
    height: h,
    alpha: new Uint8Array(w * h),
    reads: 0,
    repaint(next: (x: number, y: number) => boolean) {
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) c.alpha[y * c.width + x] = next(x, y) ? 255 : 0
    },
    resize(nw: number, nh: number, next: (x: number, y: number) => boolean) {
      c.width = nw
      c.height = nh
      c.alpha = new Uint8Array(nw * nh)
      c.repaint(next)
    },
  } as unknown as FakeCanvas
  c.repaint(opaque)
  return c
}

/** Make readAtlasMask's scratch canvas serve the pixels of whatever fake canvas was drawn into it. */
function mockScratchCanvas(): void {
  const createElement = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    const el = createElement(tag)
    if (tag === 'canvas')
      Object.defineProperty(el, 'getContext', {
        configurable: true,
        value: () => {
          let drawn: FakeCanvas | null = null
          return {
            drawImage(s: FakeCanvas) {
              drawn = s
            },
            getImageData: () => {
              const s = drawn!
              s.reads++
              const px = new Uint8ClampedArray(s.width * s.height * 4)
              for (let i = 0; i < s.alpha.length; i++) px[i * 4 + 3] = s.alpha[i]
              return { data: px }
            },
          }
        },
      })
    return el
  })
}

describe('pick mask caching', () => {
  it('re-reads a repainted image atlas once after markAtlasDirty, then reuses the mask', () => {
    mockScratchCanvas()
    const img = fakeCanvas(16, 16, (x) => x < 8) // left half opaque
    const l = new SpriteLayer({ image: img, pickAlpha: 10, anchorX: 0, anchorY: 0 })
    l.add(0, 0, 16, 16)
    expect(l.pickIndex(4, 8)).toBe(0)
    expect(l.pickIndex(12, 8)).toBe(-1)
    expect(img.reads).toBe(1)
    l.pickIndex(4, 8)
    l.pickIndex(12, 8)
    expect(img.reads).toBe(1) // stable: repeated picks reuse the cached mask

    img.repaint((x) => x >= 8) // opaque moves to the right half
    l.markAtlasDirty()
    expect(l.pickIndex(4, 8)).toBe(-1)
    expect(l.pickIndex(12, 8)).toBe(0)
    expect(img.reads).toBe(2) // exactly one re-read after the repaint
    l.pickIndex(4, 8)
    l.pickIndex(12, 8)
    expect(img.reads).toBe(2)
  })

  it('shares one mask between layers and invalidates every layer of a shared atlas at once', () => {
    mockScratchCanvas()
    const img = fakeCanvas(16, 16, (x) => x < 8)
    const a = new SpriteLayer({ image: img, pickAlpha: 10, anchorX: 0, anchorY: 0 })
    const b = new SpriteLayer({ image: img, pickAlpha: 10, anchorX: 0, anchorY: 0 })
    a.add(0, 0, 16, 16)
    b.add(100, 0, 16, 16)
    expect(a.pickIndex(4, 8)).toBe(0)
    expect(b.pickIndex(104, 8)).toBe(0)
    expect(img.reads).toBe(1) // one read serves both layers

    img.repaint((x) => x >= 8)
    a.markAtlasDirty() // repainted through one layer ...
    expect(a.pickIndex(4, 8)).toBe(-1)
    expect(b.pickIndex(104, 8)).toBe(-1) // ... the other layer sees it too
    expect(b.pickIndex(112, 8)).toBe(0)
    expect(img.reads).toBe(2)
  })

  it('follows an in-place resize of the source canvas', () => {
    mockScratchCanvas()
    const img = fakeCanvas(16, 16, (x) => x < 8)
    const l = new SpriteLayer({ image: img, pickAlpha: 10, anchorX: 0, anchorY: 0 })
    l.add(0, 0, 16, 16)
    expect(l.pickIndex(12, 8)).toBe(-1)
    expect(img.reads).toBe(1)
    img.resize(32, 16, (x) => x >= 24) // same object, new size, opaque strip on the right
    expect(l.pickIndex(12, 8)).toBe(0) // u 0.75 of 32px -> texel 24: opaque now
    expect(l.pickIndex(4, 8)).toBe(-1)
    expect(img.reads).toBe(2)
  })

  it('follows a swap to an image of a different size', () => {
    mockScratchCanvas()
    const small = fakeCanvas(16, 16, (x) => x < 8)
    const big = fakeCanvas(32, 32, (x) => x >= 24)
    const l = new SpriteLayer({ image: small, pickAlpha: 10, anchorX: 0, anchorY: 0 })
    l.add(0, 0, 16, 16)
    expect(l.pickIndex(4, 8)).toBe(0)
    expect(l.pickIndex(12, 8)).toBe(-1)
    l.image = big
    expect(l.pickIndex(12, 8)).toBe(0) // u 0.75 of 32 -> texel 24
    expect(l.pickIndex(4, 8)).toBe(-1)
  })

  it('invalidateHitMasks and releasePickSource each force a single re-read', () => {
    mockScratchCanvas()
    const img = fakeCanvas(16, 16, (x) => x < 8)
    const l = new SpriteLayer({ image: img, pickAlpha: 10, anchorX: 0, anchorY: 0 })
    l.add(0, 0, 16, 16)
    l.pickIndex(4, 8)
    expect(img.reads).toBe(1)
    l.invalidateHitMasks()
    l.pickIndex(4, 8)
    expect(img.reads).toBe(2)
    releasePickSource(img)
    l.pickIndex(4, 8)
    expect(img.reads).toBe(3)
    l.pickIndex(4, 8)
    expect(img.reads).toBe(3)
  })

  it('a dynamic canvas repaint reaches picking through the render system; unregister releases the mask', () => {
    const uninstall = installHeadlessCanvasDOM()
    try {
      const canvas = createRecordingCanvas(100, 100)
      const rs = new RenderSystem(canvas, new Map())
      mockScratchCanvas()
      const dyn = fakeCanvas(16, 16, (x) => x < 8)
      rs.registerDynamicCanvas('map', dyn)
      const l = new SpriteLayer({ dynamicSrc: 'map', pickAlpha: 10, anchorX: 0, anchorY: 0 })
      rs.addSpriteLayer(l)
      l.add(0, 0, 16, 16)
      expect(l.pickIndex(4, 8)).toBe(0)
      expect(l.pickIndex(12, 8)).toBe(-1)
      expect(dyn.reads).toBe(1)

      dyn.repaint((x) => x >= 8)
      rs.markDynamicCanvasDirty('map')
      expect(l.pickIndex(4, 8)).toBe(-1)
      expect(l.pickIndex(12, 8)).toBe(0)
      expect(dyn.reads).toBe(2) // one re-read after the repaint, then cached again
      l.pickIndex(4, 8)
      expect(dyn.reads).toBe(2)

      rs.unregisterDynamicCanvas('map') // mask released with the canvas
      rs.registerDynamicCanvas('map', dyn)
      l.pickIndex(12, 8)
      expect(dyn.reads).toBe(3)
      rs.dispose()
    } finally {
      uninstall()
    }
  })
})
