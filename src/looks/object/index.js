// The things a scene can have in it, in the order the options list them. Each is a
// setting of its own name: how many of it there are, from none up to its `most`. One that
// is `weightless` has no body in the scene's world, which need not be moved on for it; an
// entry's `chance` is how often a random look has it, where that is not as often as not.
// What a build gives may have `leaving()`, which says whether any of it is still on its
// way out once its count is none: its `frame` is called until that is over.
import ducks from './ducks.js';
import balls from './balls.js';
import cubes from './cubes.js';
import torus from './torus.js';
import tubecube from './tubecube.js';
import cones from './cones.js';
import columns from './columns.js';
import palms from './palms.js';
import islands from './islands.js';
import trees from './trees.js';
import worms from './worms.js';
import teapots from './teapots.js';
import prisms from './prisms.js';
import busts from './busts.js';
import ships from './ships.js';
import landers from './landers.js';
// import sticks from './sticks.js';
import plectrums from './plectrums.js';
import drumkey from './drumkey.js';
import riders from './riders.js';
import baubles from './baubles.js';
import presents from './presents.js';
import candycanes from './candycanes.js';
import firs from './firs.js';
import snowmen from './snowmen.js';
import sleigh from './sleigh.js';
import skulls from './skulls.js';
import spires from './spires.js';
import ribs from './ribs.js';
import notes from './notes.js';
import sparks from './sparks.js';

export default [ducks, balls, cubes, torus, tubecube, cones, columns, palms, islands, trees, worms, teapots, prisms, busts, ships, landers, /* sticks, */ plectrums, drumkey, riders, baubles, presents, candycanes, firs, snowmen, sleigh, skulls, spires, ribs, notes, sparks];
