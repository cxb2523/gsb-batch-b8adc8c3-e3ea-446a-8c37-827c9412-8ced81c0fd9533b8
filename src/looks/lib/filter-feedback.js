// A picture that remembers its last frame. Each frame `update({ previous, uv, fresh })` is
// drawn into one of two textures while the other holds the previous frame's result; then
// they swap. `previous` is a texture node that can be sampled anywhere (to zoom, twist or
// smear what was there), `uv` runs 0 to 1 from the top left over the remembered picture,
// and `fresh` is 1 on the first frame after the size changed, when there is nothing to
// remember yet. Modelled on three's AfterImageNode, which is the same idea with one fixed
// update.
import { HalfFloatType, Node, NodeMaterial, NodeUpdateType, QuadMesh, RenderTarget, RendererUtils, Vector2 } from 'three/webgpu';
import { context, passTexture, texture, uniform, uv } from 'three/tsl';

const drawn = /*@__PURE__*/ new Vector2();

// Counts the times every memory has been told to start again.
let forgotten = 0;

// Has every memory start again with its next frame, as if nothing had been drawn before:
// for a chain of filters that was drawn ahead of time over another picture.
export function forgetAll() {
  forgotten += 1;
}

class FeedbackNode extends Node {
  static get type() {
    return 'FeedbackNode';
  }

  constructor(update, scale) {
    super('vec4');
    this.update = update;
    this.scale = scale;
    const options = { depthBuffer: false, type: HalfFloatType };
    // `writing` takes this frame's result; `kept` holds the last frame's.
    this.writing = new RenderTarget(1, 1, options);
    this.kept = new RenderTarget(1, 1, options);
    this.previous = texture(this.kept.texture);
    this.output = passTexture(this, this.writing.texture);
    this.fresh = uniform(1);
    this.material = new NodeMaterial();
    this.material.name = 'Feedback';
    // Its own quad and its own copy of the renderer's state: one of these may be drawn while
    // another is part-way through its own draw, when one filter's memory feeds the next's.
    this.quad = new QuadMesh(this.material);
    this.quad.name = 'Feedback';
    this.saved = undefined;
    this.forgotten = forgotten;
    this.updateBeforeType = NodeUpdateType.FRAME;
  }

  getTextureNode() {
    return this.output;
  }

  setup(builder) {
    this.material.contextNode = context(builder.getSharedContext());
    this.material.fragmentNode = this.update({ previous: this.previous, uv: uv(), fresh: this.fresh });
    this.material.needsUpdate = true;
    return this.output;
  }

  updateBefore({ renderer }) {
    renderer.getDrawingBufferSize(drawn);
    const w = Math.max(1, Math.floor(drawn.x * this.scale));
    const h = Math.max(1, Math.floor(drawn.y * this.scale));
    if (this.writing.width !== w || this.writing.height !== h) {
      this.writing.setSize(w, h);
      this.kept.setSize(w, h);
      this.fresh.value = 1;
    }
    if (this.forgotten !== forgotten) {
      this.forgotten = forgotten;
      this.fresh.value = 1;
    }
    this.saved = RendererUtils.resetRendererState(renderer, this.saved);
    this.previous.value = this.kept.texture;
    this.output.value = this.writing.texture;
    renderer.setRenderTarget(this.writing);
    this.quad.render(renderer);
    RendererUtils.restoreRendererState(renderer, this.saved);
    // What was just written is the next frame's memory; `output` still points at it.
    [this.writing, this.kept] = [this.kept, this.writing];
    this.fresh.value = 0;
  }

  dispose() {
    this.writing.dispose();
    this.kept.dispose();
    this.material.dispose();
    super.dispose();
  }
}

// `scale` sizes the memory against the canvas: 0.5 keeps a quarter of the pixels, which
// suits soft trails and halves the cost.
export const feedback = (update, { scale = 1 } = {}) => new FeedbackNode(update, scale);
