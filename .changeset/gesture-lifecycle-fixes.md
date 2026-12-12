---
"@canvas-tile-engine/core": patch
---

Close the gesture lifecycle and keep camera gestures from fighting programmatic animations.

- User gestures now interrupt in-flight camera animations: a drag cancels a running move animation and a wheel/pinch/keyboard zoom cancels a running zoom animation, so the view can no longer keep sliding after the gesture ends. The interruption is channel-scoped, so a zoom does not cancel an unrelated move. `GestureProcessor` accepts an optional `GestureProcessorHooks` argument renderers use to wire this.
- A pinch that closes to a near-zero finger distance holds the scale instead of snapping to the minimum, and reopening resumes from a clean baseline. Both ends of the pinch distance ratio are now guarded against degenerate scale factors.
- Cancellation and full touch release reset the pinch distance and midpoint, so a later touch can never inherit the previous gesture's distance or center.
- A two-finger contact with zoom disabled no longer enters pinch mode, suppresses a later tap, or ends an in-flight single-finger drag.
