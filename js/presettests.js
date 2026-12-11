// js/presettests.js: the AI Test grades of the sample planes, shipped with the game so a player opening a sample
// sees its Waves / Duels grades at once instead of testing them all (feedback 2026-12). Keyed like Save.data.planeTests
// (planetest.js planeKey); a sample changed by even one part has another key and shows "-" again.
//
// Made by running the hangar's own AI test on each sample in Chrome with the real three.js (the test is seeded, so the
// same plane always gets the same result there). Only valid for test version `v`: when planetest.js TEST_VERSION goes
// up, these are ignored (the samples show "-" again) until they are made again; test/feedback.mjs fails until then.

export const PRESET_TESTS = {
  v: 12,
  tests: {
    'a10fc9fa': { wave: 11, waveGrade: 'C', share: 0.413, duelGrade: 'C' },   // Stock Fighter
    '1e73fcba': { wave: 5, waveGrade: 'D', share: 0.325, duelGrade: 'C' },   // Interceptor
    '61ec21a9': { wave: 15.3, waveGrade: 'B', share: 0.938, duelGrade: 'SS' },   // Gunship
    'c5cd2ee5': { wave: 14, waveGrade: 'B', share: 0.238, duelGrade: 'D' },   // Prop Trainer
    '8a1733c4': { wave: 13.3, waveGrade: 'B', share: 0.388, duelGrade: 'C' },   // Biplane
    '86055979': { wave: 15.3, waveGrade: 'B', share: 0.413, duelGrade: 'C' },   // Missile Boat
    '5993e391': { wave: 14.7, waveGrade: 'B', share: 0.863, duelGrade: 'S' },   // Flying Fortress
    '8867eb7a': { wave: 14.7, waveGrade: 'B', share: 0.688, duelGrade: 'A' },   // Strike Fighter
    'bf4764ea': { wave: 14, waveGrade: 'B', share: 0.475, duelGrade: 'B' },   // Long-Wing Scout
    'fcd9c4d3': { wave: 12.7, waveGrade: 'C', share: 0.313, duelGrade: 'C' },   // Delta Dart
    'a96391fc': { wave: 10, waveGrade: 'C', share: 0.65, duelGrade: 'A' },   // Railhawk
    'fea93ca2': { wave: 13.3, waveGrade: 'B', share: 0.45, duelGrade: 'B' },   // Razorback
    'fcf5ecbe': { wave: 13, waveGrade: 'B', share: 0.2, duelGrade: 'D' },   // Aerobat
    '52a950d5': { wave: 12.7, waveGrade: 'C', share: 0.575, duelGrade: 'B' },   // Lancer
    'd3d68f34': { wave: 10, waveGrade: 'C', share: 0.225, duelGrade: 'D' },   // Longbow
    'ffbecb70': { wave: 12.3, waveGrade: 'C', share: 0.425, duelGrade: 'C' },   // Swordfish
  },
};
