// Portal builds only (injected by vite.config.itch.ts). Some portals
// (e.g. Smaz Games) serve games under a CSP without 'unsafe-eval', and
// pixi.js v8 generates shader/uniform code with new Function() by default,
// so the renderer fails to init there. This module swaps in pixi's
// eval-free code paths. It must load before the renderer is created.
import 'pixi.js/unsafe-eval';
