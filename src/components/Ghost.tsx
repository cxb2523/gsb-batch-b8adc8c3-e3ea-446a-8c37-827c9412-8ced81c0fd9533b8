import { useEffect, useRef, useState } from "react";
import cx from "classnames";
import Alien from "../images/alien.png";
import {
  type RecordingSegment,
  recordingDurationMs,
  valueAt,
} from "../game/recording";

type Props = {
  /** The best run's tape for the flight currently being played. */
  segment: RecordingSegment | null;
  /** New identity for every flight; changing it restarts the replay clock at zero. */
  flightKey: string | number;
  /** Only animate while the live game is actually flying. */
  active: boolean;
  windowHeight: number;
};

export const Ghost = ({
  segment,
  flightKey,
  active,
  windowHeight,
}: Props) => {
  const [up, setUp] = useState(false);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    // Every (re)start parks the ghost at the neutral start pose and clears any
    // time offset left over from a previous flight.
    setUp(false);
    startRef.current = null;
    if (!active || !segment || segment.length === 0) return;

    const duration = recordingDurationMs(segment);
    let raf = 0;
    startRef.current = performance.now();
    const tick = () => {
      const elapsed = performance.now() - (startRef.current ?? 0);
      // Past the end of the tape: hold the final state and stop scheduling,
      // rather than looping, jittering or burning frames on a finished replay.
      if (elapsed >= duration) {
        setUp(valueAt(segment, duration));
        return;
      }
      setUp(valueAt(segment, elapsed));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [segment, flightKey, active]);

  if (!active || !segment || segment.length === 0) return null;

  const transform = up
    ? `translateY(${windowHeight * -1}px)`
    : `translateY(${windowHeight * 2}px)`;

  return (
    <div
      aria-hidden
      className="fixed left-1/4 top-1/2 -mt-8 w-16 h-16 ease-in will-change-transform pointer-events-none opacity-40"
      style={{
        transform,
        transitionDuration: "2000ms",
        transitionProperty: "transform",
        filter: "hue-rotate(120deg) saturate(2)",
      }}
    >
      <div className={cx("duration-0 transition-transform")}>
        <img src={Alien} alt="" />
      </div>
    </div>
  );
};
