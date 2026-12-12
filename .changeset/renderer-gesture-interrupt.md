---
"@canvas-tile-engine/renderer-canvas": patch
"@canvas-tile-engine/renderer-webgl": patch
"@canvas-tile-engine/renderer-skia": patch
---

Wire pointer, touch and keyboard gestures into the camera-animation interrupt hook so an active user gesture always stops a competing `goCenter`/`goScale`/`fitBounds` animation before it writes the camera, channel by channel.
