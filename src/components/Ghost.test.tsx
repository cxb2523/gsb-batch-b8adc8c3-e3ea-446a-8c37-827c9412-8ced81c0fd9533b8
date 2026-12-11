import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { Ghost } from "./Ghost";
import type { RecordingSegment } from "../game/recording";

// Controllable rAF: callbacks run on demand against a mocked clock, so replay
// timing can be asserted deterministically without real frames.
const installRaf = () => {
  let now = 0;
  const queue = new Map<number, FrameRequestCallback>();
  let nextId = 1;

  vi.stubGlobal("performance", {
    ...performance,
    now: () => now,
  });
  vi.stubGlobal(
    "requestAnimationFrame",
    (cb: FrameRequestCallback) => {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    },
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    queue.delete(id);
  });

  return {
    advance(ms: number) {
      act(() => {
        now += ms;
        const callbacks = [...queue.values()];
        queue.clear();
        for (const cb of callbacks) cb(now);
      });
    },
  };
};

describe("Ghost", () => {
  let clock: ReturnType<typeof installRaf>;

  beforeEach(() => {
    clock = installRaf();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders nothing when there is no segment, an empty tape, or it is inactive", () => {
    const { container, rerender } = render(
      <Ghost segment={null} flightKey={1} active windowHeight={800} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <Ghost segment={[]} flightKey={1} active windowHeight={800} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <Ghost
        segment={[[0, true]]}
        flightKey={1}
        active={false}
        windowHeight={800}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("replays edges against a clock that starts at zero on activation", () => {
    const segment: RecordingSegment = [
      [0, false],
      [100, true],
    ];
    const { container } = render(
      <Ghost
        segment={segment}
        flightKey={"run:1"}
        active
        windowHeight={800}
      />,
    );
    const ghost = container.firstElementChild as HTMLElement;

    clock.advance(50);
    expect(ghost.style.transform).toContain("translateY(1600px)");

    clock.advance(100);
    expect(ghost.style.transform).toContain("translateY(-800px)");
  });

  it("restarts from the beginning when the flight key changes", () => {
    const segment: RecordingSegment = [
      [0, false],
      [100, true],
    ];
    const { container, rerender } = render(
      <Ghost segment={segment} flightKey={"a"} active windowHeight={800} />,
    );
    const ghost = () => container.firstElementChild as HTMLElement;

    clock.advance(150);
    expect(ghost().style.transform).toContain("translateY(-800px)");

    // New flight: the clock resets and the replay parks at the start pose.
    rerender(
      <Ghost segment={segment} flightKey={"b"} active windowHeight={800} />,
    );
    expect(ghost().style.transform).toContain("translateY(1600px)");

    clock.advance(50);
    expect(ghost().style.transform).toContain("translateY(1600px)");

    clock.advance(100);
    expect(ghost().style.transform).toContain("translateY(-800px)");
  });

  it("holds the final state past the end of the tape without throwing", () => {
    const segment: RecordingSegment = [
      [0, false],
      [100, true],
    ];
    const { container } = render(
      <Ghost segment={segment} flightKey={1} active windowHeight={800} />,
    );
    const ghost = container.firstElementChild as HTMLElement;

    clock.advance(200);
    expect(ghost.style.transform).toContain("translateY(-800px)");

    // No frames are scheduled past the end, and advancing time keeps the
    // parked final pose rather than jittering back to the start.
    clock.advance(10_000);
    expect(ghost.style.transform).toContain("translateY(-800px)");
  });

  it("hides cleanly when deactivated mid-flight and can restart afterwards", () => {
    const segment: RecordingSegment = [
      [0, false],
      [100, true],
    ];
    const { container, rerender } = render(
      <Ghost segment={segment} flightKey={1} active windowHeight={800} />,
    );
    expect(container).not.toBeEmptyDOMElement();

    rerender(
      <Ghost
        segment={segment}
        flightKey={1}
        active={false}
        windowHeight={800}
      />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <Ghost segment={segment} flightKey={2} active windowHeight={800} />,
    );
    const ghost = container.firstElementChild as HTMLElement;
    clock.advance(50);
    expect(ghost.style.transform).toContain("translateY(1600px)");
  });
});
