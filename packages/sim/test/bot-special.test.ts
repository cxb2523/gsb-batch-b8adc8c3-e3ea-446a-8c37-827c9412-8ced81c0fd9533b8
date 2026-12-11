// Bots and the Special (issue #84): they throw it now and then in place of
// an attack they had already decided on, as a single press, and it stays a
// minority of their moves so bots gain variety rather than strength.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { BUTTON_SPECIAL } from '../src/types.ts';
import { MoveId } from '../src/moves/types.ts';
import { BotController, BotDifficulty, deriveBotSeed } from '../src/ai/bot.ts';
import { ALL_CHARACTERS } from '../../content/src/characters.ts';

const SEED = 8484;
const TICKS = 3600;

describe('BotController and the Special', () => {
  const characters = ALL_CHARACTERS.map(({ character }) => character);
  const n = characters.length;
  const sim = new Sim(SEED, n, characters, undefined, { winCondition: 'stocks', startingStocks: 9, arenaShrink: false });
  const bots = characters.map((_, i) => new BotController(i, BotDifficulty.MEDIUM, deriveBotSeed(SEED, i)));
  let specials = 0;
  let attacks = 0;
  let heldSpecialTwice = 0;
  const prevSpecial = new Array<boolean>(n).fill(false);
  const prevMove = new Array<string>(n).fill('');
  for (let t = 0; t < TICKS; t++) {
    const inputs = bots.map((b) => b.nextInput(sim));
    inputs.forEach((input, i) => {
      const pressed = (input.buttons & BUTTON_SPECIAL) !== 0;
      if (pressed && prevSpecial[i]) heldSpecialTwice++;
      prevSpecial[i] = pressed;
    });
    sim.advance(inputs);
    for (let i = 0; i < n; i++) {
      const f = sim.getFighter(i);
      const key = `${f.moveId}:${f.moveFrame}`;
      if (f.moveId >= 0 && f.moveFrame === 0 && key !== prevMove[i]) {
        if (f.moveId === MoveId.SPECIAL) specials++;
        else attacks++;
      }
      prevMove[i] = key;
    }
  }

  it('bots throw specials', () => {
    assert.ok(specials > 0, 'no bot threw a special in a minute of an 8-bot brawl');
  });
  it('specials stay a small share of bot moves', () => {
    const share = specials / (specials + attacks);
    assert.ok(share < 0.25, `specials were ${(share * 100).toFixed(1)}% of bot moves (${specials}/${specials + attacks})`);
  });
  it('a bot presses special for one tick at a time, never holds it', () => {
    assert.equal(heldSpecialTwice, 0);
  });
});
