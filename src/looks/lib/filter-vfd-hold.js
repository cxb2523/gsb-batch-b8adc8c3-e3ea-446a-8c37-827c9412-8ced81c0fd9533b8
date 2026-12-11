// A small memory of a size set from outside, such as one texel for each column of a dot
// display, that remembers its last frame. Each frame `update({ previous, texel, fresh })`
// is drawn into one of two float textures while the other holds the last frame's result;
// then they swap. `previous` is a texture node to read whole texels from with `.load()`,
// `texel` the whole-number position of the texel being drawn (a vec2), and `fresh` 1 on
// the first frame after the size changed, when there is nothing to remember yet. Floats
// rather than half floats, so a value that creeps a little each frame is not lost to
// rounding.
import { FloatType, Node, NodeMaterial, NodeUpdateType, QuadMesh, RenderTarget, RendererUtils, Vector2 } from 'three/webgpu';
import { context, floor, passTexture, texture, uniform, uv } from 'three/tsl';


class HoldNode extends Node {
  static get type() {
    return 'HoldNode';
  }

  constructor(update) {
    super('vec4');
    this.update = update;
    const options = { depthBuffer: false, type: FloatType };
    // `writing` takes this frame's result; `kept` holds the last frame's.
    this.writing = new RenderTarget(1, 1, options);
    this.kept = new RenderTarget(1, 1, options);
    this.previous = texture(this.kept.texture);
    this.output = passTexture(this, this.writing.texture);
    this.size = uniform(new Vector2(1, 1));
    this.fresh = uniform(1);
    this.wanted = [1, 1];
    this.material = new NodeMaterial();
    this.material.name = 'Hold';
    // Its own quad and its own copy of the renderer's state: one of these may be drawn while
    // another is part-way through its own draw, when one filter's memory feeds the next's.
    this.quad = new QuadMesh(this.material);
    this.quad.name = 'Hold';
    this.saved = undefined;
    this.updateBeforeType = NodeUpdateType.FRAME;
  }

  // The size, in texels, from the next frame on.
  setSize(width, height) {
    this.wanted = [Math.max(1, width), Math.max(1, height)];
  }

  getTextureNode() {
    return this.output;
  }

  setup(builder) {
    this.material.contextNode = context(builder.getSharedContext());
    this.material.fragmentNode = this.update({ previous: this.previous, texel: floor(uv().mul(this.size)), fresh: this.fresh });
    this.material.needsUpdate = true;
    return this.output;
  }

  updateBefore({ renderer }) {
    const [w, h] = this.wanted;
    if (this.writing.width !== w || this.writing.height !== h) {
      this.writing.setSize(w, h);
      this.kept.setSize(w, h);
      this.size.value.set(w, h);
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

export const hold = (update) => new HoldNode(update);
