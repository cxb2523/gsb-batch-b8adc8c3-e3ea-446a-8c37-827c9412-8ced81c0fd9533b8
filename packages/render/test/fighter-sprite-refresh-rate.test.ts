import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Container } from 'pixi.js';
import { PLACEHOLDER_ANIMATION, PLACEHOLDER_CHARACTER } from '@bash-fighter/content';
import { FighterStateId } from '@bash-fighter/sim';
import { EffectsLayer } from '../src/effects.ts';
import { FighterSprite, type FighterVisualState } from '../src/fighter-sprite.ts';

const IDLE_STATE: FighterVisualState = {
  facing: 1,
  hitstun: 0,
  shieldActive: false,
  shieldHealthFrac: 1,
  isDead: false,
  state: FighterStateId.IDLE,
  moveId: -1,
  moveFrame: 0,
  character: PLACEHOLDER_CHARACTER,
  anim: PLACEHOLDER_ANIMATION,
};

function idlePoseAtRefreshRate(fps: number): { scaleY: number; bob: number } {
  const sprite = new FighterSprite(0);
  sprite.draw(IDLE_STATE, 0);
  for (let frame = 0; frame < fps; frame++) {
    sprite.draw(IDLE_STATE, 1000 / fps);
  }
  const figure = sprite.root.children[0] as Container;
  return { scaleY: figure.scale.y, bob: figure.position.y };
}

function trailAlphaAfter(fps: number): number {
  const effects = new EffectsLayer();
  effects.trailFighter(0, 0, 0, true);
  effects.trailFighter(0, 20, 0, true);
  for (let frame = 0; frame < fps / 20; frame++) {
    effects.update(1000 / fps);
  }
  const trailLayer = effects.root.children[0] as Container;
  const trail = trailLayer.children[0];
  assert.ok(trail);
  return trail.alpha;
}

test('fighter idle pose phase matches after one second at 60Hz and 120Hz', () => {
  const at60Hz = idlePoseAtRefreshRate(60);
  const at120Hz = idlePoseAtRefreshRate(120);

  assert.ok(Math.abs(at60Hz.scaleY - at120Hz.scaleY) < 1e-12);
  assert.ok(Math.abs(at60Hz.bob - at120Hz.bob) < 1e-12);
});

test('launch trail fade matches after equal elapsed time at 60Hz and 120Hz', () => {
  const at60Hz = trailAlphaAfter(60);
  const at120Hz = trailAlphaAfter(120);

  assert.ok(Math.abs(at60Hz - at120Hz) < 1e-12);
});
