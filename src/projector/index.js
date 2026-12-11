// The projector: the picture going out, full screen on a display of its own, and nothing
// else. The desktop app hands this page each frame the hidden output page draws, as a
// texture shared on the GPU, and the page puts it on its canvas. It takes no input and
// shows no UI; the app passes keys pressed on it to the desk.
//
// Frames are put on the screen at the display's own pace, one each animation frame, not
// as they arrive. A look slower than 60 frames a second comes out of the output unevenly,
// often two frames close together; drawn as they came, the second would cover the first
// before the screen had shown it, and only half the frames would be seen.

// The most frames kept waiting for the screen. When one more comes, the oldest is
// dropped, so the picture never falls behind the output.
const MOST_WAITING = 2;
// How often the page tells the app how many frames a second it showed, in ms.
const RATE_MS = 1000;

// A triangle over the whole canvas, sampling the frame.
const SHADER = `
struct Out { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
  var p = array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3));
  var t = array<vec2f, 3>(vec2f(0, 1), vec2f(2, 1), vec2f(0, -1));
  return Out(vec4f(p[i], 0, 1), t[i]);
}
@group(0) @binding(0) var picture: texture_external;
@group(0) @binding(1) var blend: sampler;
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  return textureSampleBaseClampToEdge(picture, blend, uv);
}`;

// Draws a VideoFrame on `canvas` with WebGPU, which reads the shared texture where it is.
// Resolves to null where there is no WebGPU.
async function gpuDrawer(canvas) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });
  const module = device.createShaderModule({ code: SHADER });
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, externalTexture: {} },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    ],
  });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
  });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  return (frame) => {
    const bind = device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: device.importExternalTexture({ source: frame }) },
        { binding: 1, resource: sampler },
      ],
    });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };
}

// Draws a VideoFrame on `canvas` as a picture, where WebGPU cannot be had.
function flatDrawer(canvas) {
  const context = canvas.getContext('2d');
  return (frame) => context.drawImage(frame, 0, 0);
}

function start(desktop) {
  const canvas = document.getElementById('picture');
  let draw = null;
  gpuDrawer(canvas)
    .catch((error) => {
      console.warn(`pulsr projector: no WebGPU (${error.message}), so frames are drawn as pictures`);
      return null;
    })
    .then((made) => {
      draw = made ?? flatDrawer(canvas);
    });

  // Frames waiting for the screen, each with what tells the app it has been let go.
  const waiting = [];
  const letGo = ({ frame, done }) => {
    frame.close();
    done();
  };
  desktop.onFrame((frame) => new Promise((done) => {
    waiting.push({ frame, done });
    if (waiting.length > MOST_WAITING) letGo(waiting.shift());
  }));

  // One frame onto the screen each animation frame, and the rate counted as it goes.
  let shown = 0;
  let since = performance.now();
  let failed = false;
  function tick(now) {
    requestAnimationFrame(tick);
    const next = waiting.shift();
    if (next) {
      try {
        if (draw) {
          const { displayWidth: width, displayHeight: height } = next.frame;
          if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
          draw(next.frame);
          shown += 1;
        }
      } catch (error) {
        if (!failed) console.warn(`pulsr projector: a frame could not be drawn: ${error.message}`);
        failed = true;
      } finally {
        letGo(next);
      }
    }
    if (now - since >= RATE_MS) {
      desktop.presented((shown * 1000) / (now - since));
      shown = 0;
      since = now;
    }
  }
  requestAnimationFrame(tick);
}

// Outside the desktop app the page has nothing to show.
const desktop = window.pulsrDesktop;
if (desktop?.onFrame) start(desktop);
