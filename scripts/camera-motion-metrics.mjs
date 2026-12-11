// Measures how much the in-match camera moves during a real 20-bot Timed
// Brawl on every stage: pan speed (screen px/s), zoom rate (|d ln scale|/s)
// and "jerks" (frames panning faster than 1000 px/s). Uses the real
// computeCamera + population-aware framing floor the renderer uses, at the
// desktop canvas size production draws (1080x720). Deterministic.
//
// The measurement itself lives in packages/render/src/camera-motion.ts so
// packages/render/test/camera-motion.test.ts can guard the same numbers in
// CI (#135); this script just runs it and prints the table.
//
// Run: node --experimental-strip-types scripts/camera-motion-metrics.mjs [seconds]
import { measureCameraMotion, formatCameraMotionTable } from '../packages/render/src/camera-motion.ts';
import { assignServerCharacters } from './lib/bot-character-assignment.mjs';

const SECONDS = parseInt(process.argv[2] || '60', 10);

console.log(formatCameraMotionTable(measureCameraMotion({ seconds: SECONDS, seedBase: 9100, assignCharacters: assignServerCharacters })));
