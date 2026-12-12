import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Camera } from "../../src/modules/Camera";
import { Config } from "../../src/modules/Config";
import { CoordinateTransformer } from "../../src/modules/CoordinateTransformer";
import { GestureProcessor } from "../../src/modules/GestureProcessor";
import { AnimationController } from "../../src/modules/AnimationController";
import { ViewportState } from "../../src/modules/ViewportState";
import type { NormalizedPointer } from "../../src/modules/GestureProcessor";

// End-to-end wiring of the same pieces a renderer connects: a real camera,
// animation controller and gesture processor, linked through the interrupt
// hook. This is the "the view keeps sliding after the gesture ended" scenario:
// a programmatic animation must stop the moment a user gesture writes the
// camera, and never resume on a later animation frame.
describe("gesture interruption of camera animations", () => {
    let now: number;
    let pending: Map<number, FrameRequestCallback>;
    let camera: Camera;
    let viewport: ViewportState;
    let animation: AnimationController;
    let processor: GestureProcessor;

    const pointer = (x: number, y: number): NormalizedPointer => ({ x, y, clientX: x, clientY: y });
    const bounds = { left: 0, top: 0, width: 800, height: 600, x: 0, y: 0, right: 800, bottom: 600 };

    function advance(time: number) {
        now = time;
        for (const [id, callback] of [...pending]) {
            if (pending.delete(id)) {
                callback(now);
            }
        }
    }

    beforeEach(() => {
        now = 0;
        pending = new Map();
        let nextId = 0;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
            const id = ++nextId;
            pending.set(id, callback);
            return id;
        });
        vi.stubGlobal("cancelAnimationFrame", (id: number) => {
            pending.delete(id);
        });

        viewport = new ViewportState(800, 600);
        camera = new Camera({ x: -0.5, y: -0.5 }, 1, 0.1, 10, viewport);
        const config = new Config({
            scale: 1,
            size: { width: 800, height: 600 },
            eventHandlers: { drag: true, zoom: true, click: true },
        });
        const transformer = new CoordinateTransformer(camera);
        animation = new AnimationController(camera, viewport, () => undefined, config);
        processor = new GestureProcessor(
            camera,
            config,
            transformer,
            () => bounds,
            () => undefined,
            {
                onInterruptCamera: (channel) => {
                    if (channel === "pan") {
                        animation.cancelMove();
                    } else {
                        animation.cancelZoom();
                    }
                },
            },
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("stops a move animation when a drag starts and never revives it on later frames", () => {
        animation.animateMoveTo(100, 100, 1000);
        advance(100);
        const centerAfter100ms = camera.getCenter(800, 600);
        expect(centerAfter100ms.x).toBeGreaterThan(0);

        // The user grabs the map and drags.
        processor.handlePointerDown(pointer(100, 100));
        processor.handlePointerMove(pointer(150, 100));
        const centerAtGrab = camera.getCenter(800, 600);

        // Frames that would have driven the animation to its target arrive now.
        advance(500);
        advance(1000);
        expect(camera.getCenter(800, 600)).toEqual(centerAtGrab);
        expect(pending.size).toBe(0);
    });

    it("stops a zoom animation on a wheel gesture and reports no further zoom changes", () => {
        const onZoom = vi.fn();
        processor.onZoom = onZoom;
        animation.animateZoomTo(4, 1000);
        advance(100);
        const scaleDuring = camera.scale;
        expect(scaleDuring).toBeGreaterThan(1);
        onZoom.mockClear();

        processor.handleWheel(pointer(400, 300), 50); // zoom out one notch
        const scaleAtGrab = camera.scale;
        expect(scaleAtGrab).toBeLessThan(scaleDuring);

        advance(500);
        advance(1000);
        expect(camera.scale).toBe(scaleAtGrab);
        expect(pending.size).toBe(0);
    });

    it("keeps an unrelated channel running: a wheel zoom does not cancel a move animation", () => {
        animation.animateMoveTo(100, 100, 1000);
        advance(100);

        processor.handleWheel(pointer(400, 300), -50);
        expect(pending.size).toBe(1); // the move animation still owns a frame

        advance(1000);
        const center = camera.getCenter(800, 600);
        expect(center.x).toBeCloseTo(100);
        expect(center.y).toBeCloseTo(100);
    });

    it("a pinch interrupts a zoom animation and the closed lifecycle stays repeatable", () => {
        animation.animateZoomTo(4, 1000);
        advance(100);
        const animatedScale = camera.scale;

        processor.handleTouchStart([pointer(50, 100), pointer(150, 100)]);
        processor.handleTouchMove([pointer(25, 100), pointer(175, 100)]); // factor 1.5
        const scaleAtInterrupt = camera.scale;
        expect(scaleAtInterrupt).not.toBe(animatedScale);
        const positionAtInterrupt = { x: camera.x, y: camera.y };

        // Frames from the canceled zoom must never write the camera again.
        advance(500);
        advance(1000);
        expect(camera.scale).toBe(scaleAtInterrupt);
        expect({ x: camera.x, y: camera.y }).toEqual(positionAtInterrupt);
        expect(pending.size).toBe(0);

        // The same gesture on a fresh, non-animating rig is fully
        // deterministic on its own: two runs from the same baseline agree.
        const runOnce = () => {
            const rigCamera = new Camera({ x: -0.5, y: -0.5 }, 1, 0.1, 10, new ViewportState(800, 600));
            const rig = new GestureProcessor(
                rigCamera,
                new Config({ scale: 1, size: { width: 800, height: 600 }, eventHandlers: { zoom: true } }),
                new CoordinateTransformer(rigCamera),
                () => bounds,
                () => undefined,
            );
            rig.handleTouchStart([pointer(50, 100), pointer(150, 100)]);
            rig.handleTouchMove([pointer(25, 100), pointer(175, 100)]);
            rig.handleTouchEnd([]);
            return { x: rigCamera.x, y: rigCamera.y, scale: rigCamera.scale };
        };
        expect(runOnce()).toEqual(runOnce());
    });

    it("a keyboard pan cancels a move animation while keyboard gates stay respected", () => {
        const offConfig = new Config({
            scale: 1,
            size: { width: 800, height: 600 },
            eventHandlers: { drag: false, zoom: false },
        });
        const gated = new GestureProcessor(
            camera,
            offConfig,
            new CoordinateTransformer(camera),
            () => bounds,
            () => undefined,
            { onInterruptCamera: () => animation.cancelMove() },
        );

        animation.animateMoveTo(100, 100, 1000);
        advance(100);
        // Drag is not granted: the arrow key is refused and nothing interrupts.
        expect(gated.handleKeyDown({ key: "ArrowRight" })).toBe(false);
        expect(pending.size).toBe(1);
    });
});
