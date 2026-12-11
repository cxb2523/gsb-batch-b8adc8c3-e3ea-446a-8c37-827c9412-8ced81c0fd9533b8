// Recording a take: the picture and the sound of one of the visitor's files, from its
// first moment to its last, for posting as a video. The recorder is armed first; the next
// file that sets off from its start is recorded, and the take ends with it.
//
// The picture is encoded frame by frame as it is drawn, each frame stamped with its place
// on a steady timeline, and the sound is the file itself, decoded and laid in from its
// start. The result is a plain mp4 with its index at the front, the kind video sites and
// phones take whole.

import * as mediabunny from 'mediabunny';

const plainName = (text) =>
  text
    .replace(/\.[^./\\]{1,5}$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase();

// A take's file name without its ending: the sound's name, the look's, and when it was
// made, so takes of one sound sort together and never overwrite each other.
export function takeName(sound, look, when = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}`;
  return [plainName(sound) || 'sound', plainName(look) || 'look', stamp].join('_');
}

// The frame a moment `seconds` into the take falls on, at `fps` frames a second.
export const frameAt = (seconds, fps) => Math.max(0, Math.round(seconds * fps));

// What a take is made as: H.264 and AAC in mp4 where the browser can encode them, else
// VP9 and Opus in WebM. Resolves to { video, audio, ending, type, format }, or null.
export async function pickFormat(media, { width, height, fps, bitrate }) {
  const pairs = [
    { video: 'avc', audio: 'aac', ending: 'mp4', type: 'video/mp4', format: () => new media.Mp4OutputFormat({ fastStart: 'in-memory' }) },
    { video: 'vp9', audio: 'opus', ending: 'webm', type: 'video/webm', format: () => new media.WebMOutputFormat() },
  ];
  for (const pair of pairs) {
    const [video, audio] = await Promise.all([
      media.canEncodeVideo(pair.video, { width, height, bitrate, frameRate: fps }),
      media.canEncodeAudio(pair.audio, { numberOfChannels: 2, sampleRate: SAMPLE_RATE }),
    ]);
    if (video && audio) return pair;
  }
  return null;
}

const SAMPLE_RATE = 48000;
// Frames copied and waiting for the encoder, which can lag while it gets going. Past this
// many, about half a second's worth, a frame is passed over: the one before it is shown
// for longer, and the timeline stays steady.
const MOST_WAITING = 30;
// A frame's copy of the canvas, stamped in seconds. A frame copied when it is drawn keeps
// what was drawn however long the encoder takes to get to it.
const copyOf = (media, canvas, timestamp, duration) =>
  new media.VideoSample(new VideoFrame(canvas, { timestamp: Math.round(timestamp * 1e6), duration: Math.round(duration * 1e6) }));

// The file's sound, decoded at the rate the take is encoded at.
async function decodeFile(file) {
  const bytes = await file.arrayBuffer();
  return new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(bytes);
}

// `canvas` is what is drawn; `frame(seconds)` is to be called each time it has been drawn,
// in the same task, while the canvas still holds the picture.
// `lag()` is how many seconds the picture is held back behind the sound it shows, so the
// take starts when the file's first moment is seen. `describe()` gives { look, text } for
// the take: the look's name and the look itself, as "copy look" writes it. `save(take)`
// keeps a finished take, { blob, name, ending, text }, and resolves to where it went.
// `onState(state, detail)` hears 'off', 'armed', 'recording', 'saving' and 'saved' or
// 'failed' (detail: where, or why). `clock()` is the time in seconds, as `frame` is given it.
export function createRecorder({
  canvas,
  lag = () => 0,
  describe,
  save,
  onState = () => {},
  log = () => {},
  fps = 60,
  bitrate = 24e6,
  media = mediabunny,
  decode = decodeFile,
  clock = () => performance.now() / 1000,
}) {
  let state = 'off';
  // What takes are made as, found when armed.
  let kind = null;
  // An output made and started while armed, so that a take starts the moment its file
  // does; and the take under way, with its output, its sources and when its first frame
  // is due.
  let spare = null;
  let take = null;

  const tell = (next, detail) => {
    state = next;
    onState(next, detail);
  };

  const encoding = () => ({ codec: kind.video, bitrate, keyFrameInterval: 2 });
  const size = () => `${canvas.width}x${canvas.height}`;

  // A few frames encoded and thrown away, so that the encoder is ready by the time a take
  // starts: the first one after the app opens can take a fifth of a second to get going.
  async function warmUp() {
    const output = new media.Output({ format: kind.format(), target: new media.BufferTarget() });
    const video = new media.VideoSampleSource(encoding());
    output.addVideoTrack(video, { frameRate: fps });
    try {
      await output.start();
      for (let n = 0; n < 3; n++) {
        const sample = copyOf(media, canvas, n / fps, 1 / fps);
        await video.add(sample);
        sample.close();
      }
      await output.finalize();
    } catch (error) {
      output.cancel().catch(() => {});
      log(`encoder warm-up: ${error.message}`);
    }
  }

  // An output for a take, started straight away: frames go in once it has.
  function prepare() {
    const output = new media.Output({ format: kind.format(), target: new media.BufferTarget() });
    const video = new media.VideoSampleSource(encoding());
    const audio = new media.AudioBufferSource({ codec: kind.audio, bitrate: 256e3 });
    output.addVideoTrack(video, { frameRate: fps });
    output.addAudioTrack(audio);
    const made = { kind, output, video, audio, size: size(), started: false, failed: null, last: -1, waiting: 0, added: [], ending: null };
    made.starting = output.start().then(
      () => { made.started = true; },
      (error) => { made.failed = error; },
    );
    return made;
  }

  function dropSpare() {
    if (spare) spare.output.cancel().catch(() => {});
    spare = null;
  }

  async function arm() {
    if (state === 'recording' || state === 'saving') return;
    kind = typeof VideoEncoder === 'undefined' ? null : await pickFormat(media, { width: canvas.width, height: canvas.height, fps, bitrate });
    if (!kind) {
      tell('failed', 'this browser cannot encode video');
      return;
    }
    tell('armed');
    await warmUp();
    if (state === 'armed' && !spare) spare = prepare();
  }

  // Off again: an armed recorder disarms, and a take under way is thrown away.
  function cancel() {
    if (state === 'armed') {
      dropSpare();
      tell('off');
    }
    if (state !== 'recording') return;
    const dropping = take;
    take = null;
    clearTimeout(dropping.ending);
    dropping.output.cancel().catch(() => {});
    tell('off');
  }

  // Starts a take now, at the moment its file sets off, on the output made ready while
  // armed where the picture is still the size it was made for.
  function begin({ name, file }) {
    let made = spare;
    spare = null;
    if (!made || made.size !== size()) {
      if (made) made.output.cancel().catch(() => {});
      made = prepare();
    }
    // The first frame is due as the file's first moment is shown.
    made.from = clock() + Math.max(lag(), 0);
    made.name = name;
    made.sound = decode(file);
    made.sound.catch(() => {});
    take = made;
    tell('recording');
    made.starting.then(() => {
      if (!made.failed || take !== made) return;
      take = null;
      log(`take not started: ${made.failed.message}`);
      tell('failed', made.failed.message);
    });
  }

  // Called each time the canvas has been drawn: the picture goes into the take at its
  // place on the timeline. A frame drawn twice into one place goes in once.
  function frame(now = clock()) {
    const made = take;
    if (!made || !made.started || made.closing || now < made.from) return;
    if (made.waiting >= MOST_WAITING) return;
    const at = frameAt(now - made.from, fps);
    if (at <= made.last) return;
    // The first frame also covers any moments before it, so the take starts at its
    // file's start whenever the first picture got in.
    const first = made.last < 0;
    made.last = at;
    made.waiting += 1;
    const sample = first ? copyOf(media, canvas, 0, (at + 1) / fps) : copyOf(media, canvas, at / fps, 1 / fps);
    const added = made.video.add(sample).finally(() => {
      sample.close();
      made.waiting -= 1;
    });
    added.catch(() => {});
    made.added.push(added);
  }

  async function finish(made) {
    made.closing = true;
    tell('saving');
    try {
      await Promise.all(made.added);
      const sound = await made.sound;
      await made.audio.add(sound);
      await made.output.finalize();
      const { look, text } = describe();
      const blob = new Blob([made.output.target.buffer], { type: made.kind.type });
      const where = await save({ blob, name: takeName(made.name, look), ending: made.kind.ending, text });
      log(`take saved: ${where}, ${made.last + 1} frames, ${Math.round(blob.size / 1024)} kB`);
      tell('saved', where);
    } catch (error) {
      made.output.cancel().catch(() => {});
      log(`take not saved: ${error.message}`);
      tell('failed', error.message);
    } finally {
      if (take === made) take = null;
    }
  }

  // From the file player: { event: 'start' | 'end', name, file }.
  function heard({ event, name, file }) {
    if (event === 'start' && (state === 'armed' || state === 'recording')) {
      // A file set off again from its start, by going back to it, starts the take over.
      if (state === 'recording') cancel();
      begin({ name, file });
      return true;
    }
    if (event === 'end' && state === 'recording' && take) {
      // Ended as the file's last moment is shown, the picture's lag after its sound.
      const made = take;
      made.ending = setTimeout(() => {
        if (take === made) finish(made);
      }, Math.max(lag(), 0) * 1000);
      return true;
    }
    return false;
  }

  return {
    arm,
    cancel,
    heard,
    frame,
    get state() {
      return state;
    },
  };
}
