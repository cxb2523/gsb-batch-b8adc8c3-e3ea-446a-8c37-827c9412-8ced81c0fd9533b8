// Lancer is a baseline-weight duelist whose forward tilt is its one
// exceptional long-range option. Its other moves are deliberately short,
// so it trades Reed's all-angle space control for a committed spear poke.
import { fromFloat, fromInt } from '../../../../sim/src/math/fixed.ts';
import { MoveId, type CharacterData, type MoveDef } from '../../../../sim/src/moves/types.ts';

const jab: MoveDef = {
  id: MoveId.JAB,
  name: 'Jab',
  windows: [
    { kind: 'startup', duration: 3, hitboxes: [] },
    {
      kind: 'active',
      duration: 2,
      hitboxes: [
        {
          id: 0,
          offsetX: fromFloat(8),
          offsetY: fromFloat(2),
          width: fromFloat(8),
          height: fromFloat(8),
          angleIdx: 80,
          damage: fromInt(3),
          baseKnockback: fromFloat(3.0),
          knockbackGrowth: fromFloat(0.35),
          priority: 1,
        },
      ],
    },
    { kind: 'endlag', duration: 9, hitboxes: [] },
  ],
};

const forwardTilt: MoveDef = {
  id: MoveId.FTILT,
  name: 'Forward Tilt',
  windows: [
    { kind: 'startup', duration: 8, hitboxes: [] },
    {
      kind: 'active',
      duration: 4,
      hitboxes: [
        {
          id: 0,
          offsetX: fromFloat(28),
          offsetY: fromFloat(3),
          width: fromFloat(20),
          height: fromFloat(8),
          angleIdx: 100,
          damage: fromInt(7),
          baseKnockback: fromFloat(7.0),
          knockbackGrowth: fromFloat(0.7),
          priority: 2,
        },
      ],
    },
    { kind: 'endlag', duration: 20, hitboxes: [] },
  ],
};

const upAir: MoveDef = {
  id: MoveId.UAIR,
  name: 'Up Air',
  windows: [
    { kind: 'startup', duration: 8, hitboxes: [] },
    {
      kind: 'active',
      duration: 4,
      hitboxes: [
        {
          id: 0,
          offsetX: fromFloat(0),
          offsetY: fromFloat(14),
          width: fromFloat(10),
          height: fromFloat(12),
          angleIdx: 256,
          damage: fromInt(6),
          baseKnockback: fromFloat(6.0),
          knockbackGrowth: fromFloat(0.6),
          priority: 2,
        },
      ],
    },
    { kind: 'endlag', duration: 16, hitboxes: [] },
  ],
};

const downAir: MoveDef = {
  id: MoveId.DAIR,
  name: 'Down Air',
  windows: [
    { kind: 'startup', duration: 10, hitboxes: [] },
    {
      kind: 'active',
      duration: 5,
      hitboxes: [
        {
          id: 0,
          offsetX: fromFloat(0),
          offsetY: fromFloat(-14),
          width: fromFloat(10),
          height: fromFloat(14),
          angleIdx: 768,
          damage: fromInt(8),
          baseKnockback: fromFloat(8.0),
          knockbackGrowth: fromFloat(0.75),
          priority: 3,
        },
      ],
    },
    { kind: 'endlag', duration: 20, hitboxes: [] },
  ],
};

// Special (BUTTON_SPECIAL, grounded or airborne). A full-commitment lunge:
// the spear's tip reaches past the forward tilt and hits harder, paid for
// with slow startup and a long recovery that a nearby opponent can punish.
const special: MoveDef = {
  id: MoveId.SPECIAL,
  name: 'Spear Lunge',
  windows: [
    { kind: 'startup', duration: 16, hitboxes: [] },
    {
      kind: 'active',
      duration: 6,
      hitboxes: [
        {
          id: 0,
          offsetX: fromFloat(34),
          offsetY: fromFloat(3),
          width: fromFloat(26),
          height: fromFloat(10),
          angleIdx: 100,
          damage: fromInt(10),
          baseKnockback: fromFloat(8.5),
          knockbackGrowth: fromFloat(0.8),
          priority: 3,
        },
      ],
    },
    { kind: 'endlag', duration: 30, hitboxes: [] },
  ],
};

export const LANCER_CHARACTER: CharacterData = {
  name: 'Lancer',
  blurb: 'duelist · long forward tilt',
  weight: fromFloat(100),
  hurtboxWidth: fromFloat(14),
  hurtboxHeight: fromFloat(32),
  moves: [jab, forwardTilt, upAir, downAir, special],
};
