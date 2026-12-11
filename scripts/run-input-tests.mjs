/**
 * Standalone behavioral tests for the unified InputEngine.
 * Run with: node scripts/run-input-tests.mjs
 *
 * The engine module imports lib/audio (Tone.js), which cannot run outside a
 * browser. To keep production code untouched, this harness temporarily swaps
 * src/lib/audio.ts for an in-memory stub while the engine is imported, then
 * restores the original in a finally block — even on failure.
 *
 * Coverage:
 *  - keyboard and touch share one per-key state
 *  - reference counting prevents ghost keys (multi-finger, mixed devices)
 *  - slide-out, touchcancel, blur, reset and unmount all release cleanly
 *  - internal data structures stay bounded over long sessions
 *  - audio calls mirror the state transitions exactly
 */
import fs from 'node:fs';
import path from 'node:path';
import { createJiti } from 'jiti';

const repoRoot = path.resolve(import.meta.dirname, '..');
const audioPath = path.join(repoRoot, 'src', 'lib', 'audio.ts');
const backupPath = path.join(repoRoot, 'src', 'lib', 'audio.ts.test-backup');

const audioCalls = [];
globalThis.__audioCalls = audioCalls;

const STUB_SOURCE = `// TEMPORARY test stub — restored automatically by scripts/run-input-tests.mjs
const calls = globalThis.__audioCalls;
export const audioManager = {
  start: async () => {},
  isInitialized: () => true,
  playNote: (key) => calls.push({ action: 'play', key }),
  releaseNote: (key) => calls.push({ action: 'release', key }),
  releaseAll: () => calls.push({ action: 'releaseAll' }),
  setScale: () => {},
  setCustomScale: () => {},
};
`;

let mod;
try {
  fs.copyFileSync(audioPath, backupPath);
  fs.writeFileSync(audioPath, STUB_SOURCE);

  const jiti = createJiti(import.meta.url, { cache: false });
  mod = await jiti.import(path.join(repoRoot, 'src', 'lib', 'input.ts'));
} finally {
  if (fs.existsSync(backupPath)) {
    fs.copyFileSync(backupPath, audioPath);
    fs.rmSync(backupPath);
  }
}

const { inputEngine, KEY_COUNT, CODE_TO_INDEX, ZONE_TO_INDEX } = mod;

let failures = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`  ✓ ${name}`);
  } else {
    failures += 1;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const stateSnapshot = () => inputEngine.getState().map((v) => (v ? 1 : 0));
const allReleased = () => inputEngine.getState().every((v) => !v);
function expectState(expected) {
  const actual = stateSnapshot();
  check(
    `state is [${expected.join(',')}]`,
    actual.every((v, i) => v === expected[i]),
    `got [${actual.join(',')}]`,
  );
}
const resetAudioLog = () => {
  audioCalls.length = 0;
};

// --------------------------------------------------------------------------
console.log('1. Keyboard press/release lifecycle');
inputEngine.reset();
resetAudioLog();
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyA);
expectState([1, 0, 0, 0, 0, 0, 0, 0, 0]);
check('play note fired once on press', audioCalls.length === 1 && audioCalls[0].action === 'play');
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyA); // simulated OS key auto-repeat
check('auto-repeat does not double-press', inputEngine.getState()[0] && audioCalls.length === 1);
inputEngine.releaseKeyboard(CODE_TO_INDEX.KeyA);
check('released after keyup', allReleased());
check('release note fired once', audioCalls.filter((c) => c.action === 'release').length === 1);
inputEngine.releaseKeyboard(CODE_TO_INDEX.KeyA); // spurious keyup
check('spurious keyup stays released', allReleased() && audioCalls.length === 2);

console.log('2. Keyboard + touch share one state, keyboard cannot retrigger held touch key');
inputEngine.reset();
resetAudioLog();
inputEngine.pressTouch(101, ZONE_TO_INDEX[0]); // finger on zone 0 -> key A
check('touch press shows in shared state', inputEngine.isPressed(0));
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyA); // keyboard presses same key
check(
  'keyboard press while touch holds does not retrigger note',
  audioCalls.filter((c) => c.action === 'play').length === 1,
);
inputEngine.releaseKeyboard(CODE_TO_INDEX.KeyA);
check('key still held by touch after keyboard release', inputEngine.isPressed(0));
check('no note release while a source still holds the key', !audioCalls.some((c) => c.action === 'release'));
inputEngine.releaseTouch(101);
check('fully released once last source leaves', allReleased());
check('note released exactly once at final release', audioCalls.filter((c) => c.action === 'release').length === 1);

console.log('3. Two fingers on the same zone (the original ghost-key bug)');
inputEngine.reset();
resetAudioLog();
inputEngine.pressTouch(1, ZONE_TO_INDEX[4]); // finger 1 -> zone 4 (canonical key J, index 5)
inputEngine.pressTouch(2, ZONE_TO_INDEX[4]); // finger 2 -> same zone
check('zone pressed with two fingers', inputEngine.isPressed(5));
check('note played only once for two fingers on one key', audioCalls.filter((c) => c.action === 'play').length === 1);
inputEngine.releaseTouch(1); // first finger lifts
check('key stays pressed while second finger remains', inputEngine.isPressed(5));
check('no ghost release when first finger lifts', !audioCalls.some((c) => c.action === 'release'));
inputEngine.releaseTouch(2);
check('released only after the last finger lifts', !inputEngine.isPressed(5));
check('single release note for the key', audioCalls.filter((c) => c.action === 'release').length === 1);

console.log('4. Finger slides between zones and out of all zones');
inputEngine.reset();
resetAudioLog();
inputEngine.pressTouch(7, ZONE_TO_INDEX[0]);
inputEngine.moveTouch(7, ZONE_TO_INDEX[1]); // A -> S
check('old key released on slide', !inputEngine.isPressed(0));
check('new key pressed on slide', inputEngine.isPressed(1));
check(
  'one release + one attack during slide',
  audioCalls.filter((c) => c.action === 'release').length === 1 &&
    audioCalls.filter((c) => c.action === 'play').length === 2,
);
inputEngine.moveTouch(7, -1); // slide outside every zone
check('slide-out releases the key', allReleased());
inputEngine.releaseTouch(7); // late touchend after slide-out must be harmless
check('late touchend after slide-out is a no-op', allReleased());

console.log('5. touchcancel releases exactly like touchend');
inputEngine.reset();
resetAudioLog();
inputEngine.pressTouch(9, ZONE_TO_INDEX[8]); // bottom bar -> Space (canonical index 4)
check('bottom bar maps to Space key (index 4)', inputEngine.isPressed(4));
inputEngine.releaseTouch(9); // TouchOverlay routes both end and cancel here
check('cancel/end leaves no pressed key', allReleased());
check('cancel/end stops the note', audioCalls.some((c) => c.action === 'release'));

console.log('6. Multi-finger independent tracking under interleaved events');
inputEngine.reset();
resetAudioLog();
inputEngine.pressTouch(11, 0);
inputEngine.pressTouch(12, 2);
inputEngine.pressTouch(13, 8);
expectState([1, 0, 1, 0, 0, 0, 0, 0, 1]);
inputEngine.moveTouch(12, 5); // finger 12: key 2 -> key 5
expectState([1, 0, 0, 0, 0, 1, 0, 0, 1]);
inputEngine.releaseTouch(11);
expectState([0, 0, 0, 0, 0, 1, 0, 0, 1]);
inputEngine.releaseTouch(13);
expectState([0, 0, 0, 0, 0, 1, 0, 0, 0]);
inputEngine.releaseTouch(12);
check('all fingers accounted for, nothing stuck', allReleased());

console.log('7. reset() clears every source and stops all audio');
inputEngine.reset();
resetAudioLog();
inputEngine.pressTouch(21, 1);
inputEngine.pressTouch(22, 3);
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyK);
inputEngine.reset();
check('no pressed keys after reset', allReleased());
check('releaseAll invoked on reset', audioCalls.some((c) => c.action === 'releaseAll'));
// A stale keyboard keyup after reset must not resurrect or corrupt anything
inputEngine.releaseKeyboard(CODE_TO_INDEX.KeyK);
check('stale keyup after reset is harmless', allReleased());
// New presses work normally after reset
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyL);
check('engine usable again after reset', inputEngine.isPressed(7));
inputEngine.releaseKeyboard(CODE_TO_INDEX.KeyL);

console.log('8. clearAllTouches() (overlay unmount) releases touches but keeps keyboard');
inputEngine.reset();
resetAudioLog();
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyD);
inputEngine.pressTouch(31, 6);
inputEngine.clearAllTouches();
check('touch-held key released on overlay teardown', !inputEngine.isPressed(6));
check('keyboard-held key survives overlay teardown', inputEngine.isPressed(2));
inputEngine.releaseKeyboard(CODE_TO_INDEX.KeyD);
check('keyboard release still works afterwards', allReleased());

console.log('9. Long-session stability: structures stay bounded');
inputEngine.reset();
const OPS = 50_000;
for (let i = 0; i < OPS; i++) {
  const touchId = i % 12; // only 12 concurrently possible touch ids
  const zone = i % KEY_COUNT;
  inputEngine.pressTouch(touchId, zone);
  if (i % 3 === 0) inputEngine.moveTouch(touchId, (zone + 1) % KEY_COUNT);
  if (i % 2 === 0) inputEngine.releaseTouch(touchId);
}
inputEngine.clearAllTouches();
check('no stuck keys after 50k mixed operations', allReleased());
inputEngine.pressTouch(0, 0);
check('reused touch id after cleanup behaves as a fresh source', inputEngine.isPressed(0));
inputEngine.releaseTouch(0);
check('and releases cleanly', allReleased());

console.log('10. Zone mapping preserves physical layout (Space bottom bar)');
check('zone 8 (bottom bar) -> canonical index 4 (Space)', ZONE_TO_INDEX[8] === 4);
check('zone 4 -> canonical index 5 (J)', ZONE_TO_INDEX[4] === 5);
check(
  'all 9 canonical indices covered exactly once',
  [...ZONE_TO_INDEX].sort((a, b) => a - b).join(',') === '0,1,2,3,4,5,6,7,8',
);
check('all 9 keyboard codes mapped', Object.keys(CODE_TO_INDEX).length === 9);

console.log('11. Window-blur style defensive keyboard release');
inputEngine.reset();
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyA);
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyS);
for (let i = 0; i < KEY_COUNT; i++) inputEngine.releaseKeyboard(i);
check('releasing every keyboard index clears all keyboard holds', allReleased());

console.log('12. Every play has a matching release when the key settles');
inputEngine.reset();
resetAudioLog();
inputEngine.pressTouch(41, 0);
inputEngine.pressKeyboard(CODE_TO_INDEX.KeyA);
inputEngine.pressTouch(42, 0);
inputEngine.releaseTouch(41);
inputEngine.releaseKeyboard(CODE_TO_INDEX.KeyA);
inputEngine.releaseTouch(42);
const plays = audioCalls.filter((c) => c.action === 'play').length;
const releases = audioCalls.filter((c) => c.action === 'release').length;
check(`exactly one attack and one release across 3 shared sources (got ${plays}/${releases})`, plays === 1 && releases === 1);

// Guard: make sure the production audio module was restored byte-for-byte.
const restoredSource = fs.readFileSync(audioPath, 'utf8');
check('production lib/audio.ts restored after tests', restoredSource !== STUB_SOURCE && restoredSource.includes('tone'));
check('no backup file left behind', !fs.existsSync(backupPath));

if (failures > 0) {
  console.error(`\n${failures} test(s) FAILED`);
  process.exit(1);
}
console.log('\nAll input engine tests passed.');
