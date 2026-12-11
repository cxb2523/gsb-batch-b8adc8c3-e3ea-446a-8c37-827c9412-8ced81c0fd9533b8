// What the finished picture can be put through, in the order the options list them. The
// first is the default.
import none from './none.js';
import glowup from './glowup.js';
import windowpane from './windowpane.js';
import typewriter from './typewriter.js';
import tty from './tty.js';
import braille from './braille.js';
import telly from './telly.js';
import kaleido from './kaleido.js';
import vortex from './vortex.js';
import echo from './echo.js';
import fluted from './fluted.js';
import onebit from './onebit.js';
import pocket from './pocket.js';
import ledwall from './ledwall.js';
import pressrun from './pressrun.js';
import fringe from './fringe.js';
import tracking from './tracking.js';
import tubes from './tubes.js';
import vignette from './vignette.js';
import mirror from './mirror.js';
import plotarea from './plotarea.js';
import teletext from './teletext.js';
import vhs from './vhs.js';
import stacker from './stacker.js';
import bonfire from './bonfire.js';
import mosh from './mosh.js';
import thermal from './thermal.js';
import arcade from './arcade.js';
import vector from './vector.js';
import scope from './scope.js';
import vfd from './vfd.js';
import holo from './holo.js';
import nightsight from './nightsight.js';
import bodycam from './bodycam.js';
import cctv from './cctv.js';
import cel from './cel.js';
import fpv from './fpv.js';
import super8 from './super8.js';
import tiltshift from './tiltshift.js';
import haze from './haze.js';
import flurry from './flurry.js';
import storm from './storm.js';
import deepend from './deepend.js';
import foil from './foil.js';
import mirage from './mirage.js';
import solarise from './solarise.js';
import xerox from './xerox.js';
import spot from './spot.js';
import blueprint from './blueprint.js';
// Slitscan, cracked and ripple are not offered: each entry is kept in its file but out of
// the list, so it cannot be chosen or rolled.
// import slitscan from './slitscan.js';
// import cracked from './cracked.js';
// import ripple from './ripple.js';
import bleed from './bleed.js';
import ps1 from './ps1.js';
import pixelart from './pixelart.js';

// The filters in the kinds the options set them out in. A modifier changes the picture's
// light and colour and leaves it where it is; an overlay shows it as some screen, camera or
// print would, or puts weather, water or glass over it; a text filter writes it out in characters;
// and a distortion bends or folds it.
export const KINDS = [
  { label: 'modifiers', entries: [bleed, bonfire, deepend, echo, foil, fringe, glowup, haze, solarise, spot, tiltshift, tubes, vignette] },
  { label: 'overlays', entries: [arcade, blueprint, bodycam, cctv, cel, /* cracked, */ flurry, fpv, holo, ledwall, mirage, nightsight, onebit, pixelart, plotarea, pocket, pressrun, ps1, /* ripple, */ scope, /* slitscan, */ stacker, storm, super8, telly, thermal, tracking, vector, vfd, vhs, windowpane, xerox] },
  { label: 'text', entries: [braille, teletext, tty, typewriter] },
  { label: 'distort', entries: [fluted, kaleido, mirror, mosh, vortex] },
];

// Every filter: none, which is the default, then each kind's.
export default [none, ...KINDS.flatMap((kind) => kind.entries)];
