// js/aiprompt.js: "Build with AI". A prompt the player copies into a chat AI (ChatGPT, Claude, ...): it explains the
// grid, the parts and the rules a plane has to pass, and asks for the plane as a plain parts list ("c0,0,0;w1,0,0;..."),
// which the share box loads directly (share.js partsListToPlane). Idea from the Final Project peer feedback (2026-12).
//
// Every number is read from parts.js and the example is computed from the real Stock Fighter, so the prompt can
// never disagree with the game after a balance change.

import { PARTS, PLACEABLE, BOUNDS, LIMITS, computeStats } from './parts.js';
import { DEFAULT_BLUEPRINT } from './blueprint.js';
import { LETTER, partsToText } from './share.js';

const r2 = v => Math.round(v * 100) / 100;

// one line per part: letter, name, load, mass and what it adds, then the in-game description
function partLine(type) {
  const d = PARTS[type];
  const bits = [`load ${d.load}`, `mass ${d.mass}`];
  if (d.thrust) bits.push(`thrust ${d.thrust}`);
  if (d.area) bits.push(`wing area ${d.area}`);
  if (d.budget) bits.push(`gives the ${d.budget} load budget`);
  return `${LETTER[type]} = ${d.name} (${bits.join(', ')}). ${d.desc}`;
}

export function aiPrompt() {
  const budget = PARTS.core.budget;
  const ex = computeStats(DEFAULT_BLUEPRINT.parts);
  const [lo, hi] = LIMITS.stableBand;
  return [
    'You are designing a plane for Skybreak Protocol, a browser air-combat game where every plane is built from',
    'blocks on a grid and flies the way it is built. Design the plane I describe at the very end, and answer with',
    'a parts list the game can load.',
    '',
    'GRID',
    '- Each part fills one cube cell at whole-number coordinates x,y,z.',
    '- x = right (+) / left (-). y = up (+) / down (-). z = back (+) / front (-). The nose points toward -z.',
    `- Allowed cells: x from ${BOUNDS.x[0]} to ${BOUNDS.x[1]}, y from ${BOUNDS.y[0]} to ${BOUNDS.y[1]}, z from ${BOUNDS.z[0]} to ${BOUNDS.z[1]}.`,
    '- Every part must touch another part face to face (touching only at an edge or a corner does not count),',
    '  and every part must link back to the Core through those face contacts.',
    '- Two parts can never share a cell.',
    '',
    'PARTS (the letter is what you write in the list)',
    ...['core', ...PLACEABLE].map(partLine),
    '',
    'RULES THE PLANE MUST PASS (the game will not let it take off otherwise)',
    '1. Exactly one Core (c). Put it at 0,0,0.',
    `2. The load of all parts added together is at most ${budget}.`,
    `3. At least one engine (${LETTER.prop} or ${LETTER.jet}), at least ${LIMITS.minWings} wings (${LETTER.wing}), and at least one weapon (${LETTER.cannon}, ${LETTER.railgun}, ${LETTER.pylon} or ${LETTER.blade}).`,
    `4. Thrust-to-weight: total thrust / total mass must be at least ${LIMITS.minTWR}.`,
    `5. Wing loading: total mass / total wing area must be at most ${LIMITS.maxWingLoading}.`,
    '',
    'WHAT MAKES IT FLY WELL (not required, but the game warns about these)',
    `- Balance front to back. The center of mass (the mass-weighted average z of all parts) should sit ${lo} to ${hi}`,
    '  cells in front of the center of lift (the average z of the wings): center of lift z minus center of mass z',
    `  should be between ${lo} and ${hi}. Too much weight at the back makes the nose keep rising; too much at the front`,
    '  makes it keep dropping. The heaviest parts move the center of mass the most.',
    '- Make it mirror-symmetric: for every part at x, put the same part at -x. A plane heavier on one side drifts.',
    '- More thrust per mass = faster. More wing area per mass = tighter turns. Heavy parts far out on the wings',
    '  roll slowly. A bigger plane is easier for enemies to hit.',
    '',
    `EXAMPLE: the Stock Fighter (load ${ex.load}, mass ${ex.mass}, thrust ${ex.thrust}, thrust/weight ${r2(ex.twr)},`,
    `wing loading ${r2(ex.wingLoading)}, center of mass z ${r2(ex.cg.z)}, center of lift z ${r2(ex.col.z)})`,
    partsToText(DEFAULT_BLUEPRINT.parts),
    '',
    'HOW TO ANSWER',
    '- First check the design against every rule above and show the totals: load, mass, thrust, thrust/weight,',
    '  wing loading, center of mass z and center of lift z.',
    '- Then give the plane as ONE line inside a code block: each part as its letter followed by x,y,z, parts',
    '  separated by semicolons, no spaces, the same format as the example. Nothing else inside the code block.',
    '- I will paste that line into the game (Hangar > Share / import plane > Load a shared plane). If the game',
    '  reports a problem I will paste its message back to you: fix the design and give the whole line again.',
    '',
    'THE PLANE I WANT:',
    '',
  ].join('\n');
}
