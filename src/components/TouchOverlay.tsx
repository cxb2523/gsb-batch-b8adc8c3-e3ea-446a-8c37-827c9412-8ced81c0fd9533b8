import { useEffect, useRef } from 'react';
import { inputEngine, KEY_COUNT, ZONE_TO_INDEX } from '../lib/input';
import { useInputState } from '../hooks/useInput';

/**
 * Touch surface for the 9 key zones.
 *
 * This component owns NO pressed state of its own: every touchstart / move /
 * end / cancel is translated into engine calls, and the visual highlight is
 * rendered straight from the engine's unified state (shared with the keyboard
 * and the game logic). Therefore touch and keyboard can never disagree, and a
 * zone cannot remain highlighted after its last finger (or key) is released.
 *
 * Performance notes:
 *  - Zone geometry is measured once per touch-event batch (and invalidated on
 *    resize/orientation change), never once per finger, so multi-finger slides
 *    don't trigger repeated forced layouts.
 *  - React state only changes on actual press/release transitions emitted by
 *    the engine; touchmove events while staying inside the same zone perform
 *    zero React work.
 */
function TouchOverlay() {
  const pressedZones = useInputState();
  const overlayRef = useRef<HTMLDivElement>(null);
  const zoneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rectCacheRef = useRef<DOMRect[] | null>(null);

  const getZoneIndexFromCoordinates = (x: number, y: number): number => {
    if (!rectCacheRef.current) {
      rectCacheRef.current = zoneRefs.current
        .filter((node): node is HTMLDivElement => node !== null)
        .map((node) => node.getBoundingClientRect());
    }
    const rects = rectCacheRef.current;
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return i;
      }
    }
    return -1;
  };

  const invalidateGeometry = () => {
    rectCacheRef.current = null;
  };

  useEffect(() => {
    const overlayNode = overlayRef.current;
    if (!overlayNode) return;

    const handleTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      for (const touch of Array.from(e.changedTouches)) {
        const zoneIndex = getZoneIndexFromCoordinates(touch.clientX, touch.clientY);
        if (zoneIndex !== -1) {
          // The engine dedupes a touch point that already owns this key.
          inputEngine.pressTouch(touch.identifier, ZONE_TO_INDEX[zoneIndex]);
        }
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      for (const touch of Array.from(e.changedTouches)) {
        const zoneIndex = getZoneIndexFromCoordinates(touch.clientX, touch.clientY);
        // Sliding outside every zone releases; sliding between zones swaps the
        // held key atomically inside the engine.
        inputEngine.moveTouch(
          touch.identifier,
          zoneIndex === -1 ? -1 : ZONE_TO_INDEX[zoneIndex],
        );
      }
    };

    const handleTouchEndOrCancel = (e: TouchEvent) => {
      e.preventDefault();
      // Both touchend (finger lifted) and touchcancel (system interruption,
      // notification, gesture theft) release the touch's key exactly once.
      for (const touch of Array.from(e.changedTouches)) {
        inputEngine.releaseTouch(touch.identifier);
      }
    };

    overlayNode.addEventListener('touchstart', handleTouchStart, { passive: false });
    overlayNode.addEventListener('touchmove', handleTouchMove, { passive: false });
    overlayNode.addEventListener('touchend', handleTouchEndOrCancel, { passive: false });
    overlayNode.addEventListener('touchcancel', handleTouchEndOrCancel, { passive: false });
    window.addEventListener('resize', invalidateGeometry);
    window.addEventListener('orientationchange', invalidateGeometry);

    return () => {
      overlayNode.removeEventListener('touchstart', handleTouchStart);
      overlayNode.removeEventListener('touchmove', handleTouchMove);
      overlayNode.removeEventListener('touchend', handleTouchEndOrCancel);
      overlayNode.removeEventListener('touchcancel', handleTouchEndOrCancel);
      window.removeEventListener('resize', invalidateGeometry);
      window.removeEventListener('orientationchange', invalidateGeometry);

      // If the overlay disappears (screen change, level switch, restart) while
      // fingers are down, the DOM will never deliver their touchend events.
      // Drop every touch source so no key can stay stuck down.
      inputEngine.clearAllTouches();
      rectCacheRef.current = null;
    };
  }, []);

  return (
    <div
      ref={overlayRef}
      className="absolute inset-0 z-10 flex flex-col"
      style={{ touchAction: 'none' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="grow flex">
        {Array.from({ length: KEY_COUNT - 1 }).map((_, i) => (
          <div
            key={i}
            ref={(el) => {
              zoneRefs.current[i] = el;
            }}
            className={`flex-1 h-full border-r border-white/10 ${
              pressedZones[ZONE_TO_INDEX[i]] ? 'bg-white/30' : 'bg-transparent'
            } transition-colors duration-20`}
          />
        ))}
      </div>
      <div
        ref={(el) => {
          zoneRefs.current[KEY_COUNT - 1] = el;
        }}
        className={`h-1/5 border-t border-white/10 ${
          pressedZones[ZONE_TO_INDEX[KEY_COUNT - 1]] ? 'bg-white/30' : 'bg-transparent'
        } transition-colors duration-20`}
      />
    </div>
  );
}

export default TouchOverlay;
