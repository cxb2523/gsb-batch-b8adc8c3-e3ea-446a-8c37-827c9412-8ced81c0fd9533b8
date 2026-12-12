import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Recorder } from "../src/ui/recorder.js";

/** GIF delays are stored in centiseconds; 10 fps is 10 cs. */
const GIF_DELAY_CS = 10;
/** Matches the recorder's own time cap. */
const GIF_MAX_SECONDS = 30;

/**
 * Minimal GIF block parser: counts frames and reads each frame's delay. The pixel
 * payload is skipped.
 *
 * @param {ArrayBuffer | Uint8Array} input
 */
function decodeGifFrames(input) {
	const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
	let p = 6; // "GIF89a"
	const u8 = () => bytes[p++];
	const u16 = () => u8() | (u8() << 8);
	const width = u16();
	const height = u16();
	const packed = u8();
	p += 2; // background index + aspect ratio
	p += 3 * (2 << (packed & 7)); // global color table
	/** @type {{ delayCs: number }[]} */
	const frames = [];
	/** @type {number | null} */
	let delayCs = null;
	const skipSubBlocks = () => {
		for (let size = u8(); size !== 0; size = u8()) p += size;
	};
	for (;;) {
		const introducer = u8();
		if (introducer === 0x3b) break;
		if (introducer === 0x21) {
			const label = u8();
			if (label === 0xf9) {
				assert.equal(u8(), 4, "graphic control extension length");
				u8(); // packed
				delayCs = u16();
				u8(); // transparent index
				assert.equal(u8(), 0, "extension terminator");
			} else {
				skipSubBlocks();
			}
		} else if (introducer === 0x2c) {
			p += 4; // left, top
			const w = u16();
			const h = u16();
			assert.ok(w > 0 && h > 0);
			u8(); // packed image descriptor
			u8(); // LZW minimum code size
			skipSubBlocks();
			frames.push({ delayCs: /** @type {number} */ (delayCs ?? GIF_DELAY_CS) });
			delayCs = null;
		} else {
			throw new Error(`unknown GIF block 0x${introducer.toString(16)} at ${p}`);
		}
	}
	assert.equal(p, bytes.length, "nothing after the trailer");
	return { width, height, frames };
}

/** Records the source canvases drawn into this context. */
class FakeContext {
	/** @type {HTMLCanvasElement[]} */
	draws = [];
	fillRects = 0;
	/** @param {string} kind */
	constructor(kind) {
		this.kind = kind;
		/** @type {string} */
		this.fillStyle = "";
	}
	/**
	 * @param {CanvasImageSource} source
	 * @param {...number} _geometry
	 */
	drawImage(source, ..._geometry) {
		this.draws.push(/** @type {HTMLCanvasElement} */ (source));
	}
	fillRect() {
		this.fillRects++;
	}
	/**
	 * @param {number} _x
	 * @param {number} _y
	 * @param {number} w
	 * @param {number} h
	 */
	getImageData(_x, _y, w, h) {
		// One flat color per capture; the real encoder turns it into valid GIF bytes.
		return { data: new Uint8ClampedArray(w * h * 4).fill(40) };
	}
}

class FakeCanvas {
	/** @type {FakeContext | null} */
	#context = null;
	/**
	 * @param {number} [width]
	 * @param {number} [height]
	 */
	constructor(width = 1, height = 1) {
		this.width = width;
		this.height = height;
	}
	/**
	 * @param {string} _type
	 * @param {object} [_options]
	 * @returns {FakeContext}
	 */
	getContext(_type, _options) {
		this.#context ??= new FakeContext(_type);
		return this.#context;
	}
	/** @returns {FakeContext | null} */
	ctx() {
		return this.#context;
	}
	/** @returns {FakeStream} */
	captureStream() {
		return new FakeStream();
	}
}

class FakeTrack {
	frames = 0;
	requestFrame() {
		this.frames++;
	}
	stop() {}
}

class FakeStream {
	#track = new FakeTrack();
	getVideoTracks() {
		return [this.#track];
	}
	getTracks() {
		return [this.#track];
	}
}

/** MediaRecorder stand-in: emits a chunk and stop when stopped, like the browser. */
class FakeMediaRecorder extends EventTarget {
	/** @type {'inactive' | 'recording'} */
	state = "inactive";
	mimeType = "video/webm";
	/**
	 * @param {MediaStream} _stream
	 * @param {object} [_options]
	 */
	constructor(_stream, _options) {
		super();
	}
	/** @param {string} _type */
	static isTypeSupported(_type) {
		return typeof _type === "string";
	}
	/** @param {number} [_timeslice] */
	start(_timeslice = 0) {
		this.state = "recording";
	}
	stop() {
		this.state = "inactive";
		const data = new Blob([new Uint8Array(4321)]);
		const dataEvent = new Event("dataavailable");
		Object.defineProperty(dataEvent, "data", { value: data });
		this.dispatchEvent(dataEvent);
		this.dispatchEvent(new Event("stop"));
	}
}

/**
 * Installs just enough browser surface for the recorder with a controllable clock.
 *
 * @param {{ mediaRecorder?: unknown }} [options]
 */
function installFakes({ mediaRecorder = FakeMediaRecorder } = {}) {
	const g = /** @type {any} */ (globalThis);
	const clock = { now: 0 };
	/** @type {FakeCanvas[]} */
	const created = [];
	const previous = {
		document: g.document,
		MediaRecorder: g.MediaRecorder,
		performanceDescriptor: Object.getOwnPropertyDescriptor(g, "performance"),
	};
	g.document = {
		createElement: () => {
			const canvas = new FakeCanvas();
			created.push(canvas);
			return canvas;
		},
	};
	g.MediaRecorder = mediaRecorder;
	Object.defineProperty(g, "performance", {
		configurable: true,
		value: { now: () => clock.now },
	});
	return {
		clock,
		created,
		restore() {
			g.document = previous.document;
			g.MediaRecorder = previous.MediaRecorder;
			if (previous.performanceDescriptor) {
				Object.defineProperty(g, "performance", previous.performanceDescriptor);
			} else {
				delete g.performance;
			}
			if (previous.document === undefined) delete g.document;
			if (previous.MediaRecorder === undefined) delete g.MediaRecorder;
		},
	};
}

/** @param {number} width @param {number} height */
const canvasOf = (width, height) => /** @type {any} */ (new FakeCanvas(width, height));

describe("Recorder", () => {
	/** @type {{ restore: () => void, clock: { now: number }, created: FakeCanvas[] }} */
	let fakes;
	/** @type {Recorder} */
	let recorder;

	beforeEach(() => {
		fakes = installFakes();
		recorder = new Recorder();
	});
	afterEach(() => {
		fakes.restore();
	});

	it("follows a rebuilt canvas into the private capture canvases without ending the run", async () => {
		const first = canvasOf(320, 200);
		const second = canvasOf(320, 200);
		recorder.start(first, [0, 0, 0]);
		assert.equal(recorder.recording, true);

		fakes.clock.now = 100;
		recorder.captureFrame(100);
		recorder.setSource(second);
		fakes.clock.now = 200;
		recorder.captureFrame(200, second);
		fakes.clock.now = 400;
		recorder.captureFrame(400, second);

		// start() creates the video composite canvas first and the GIF canvas second.
		const [videoCanvas, gifCanvas] = fakes.created;
		const gifDraws = /** @type {FakeContext} */ (gifCanvas.ctx()).draws;
		const videoDraws = /** @type {FakeContext} */ (videoCanvas.ctx()).draws;
		assert.ok(gifDraws.includes(second), "GIF samples the rebuilt canvas");
		assert.ok(videoDraws.includes(second), "video stream samples the rebuilt canvas");
		const lastOldGifDraw = gifDraws.lastIndexOf(first);
		const firstNewGifDraw = gifDraws.indexOf(second);
		assert.ok(lastOldGifDraw >= 0 && firstNewGifDraw >= 0);
		assert.ok(
			lastOldGifDraw < firstNewGifDraw,
			"the old detached canvas stops being sampled after the swap",
		);
		assert.equal(recorder.recording, true, "the swap does not end the recording");
		// The source canvases are WebGL canvases in the app; the recorder never asks
		// them for a 2D context (which would return null once WebGL owns them).
		assert.equal(first.ctx(), null, "source canvas is never given a 2D context");
		assert.equal(second.ctx(), null, "rebuilt source canvas is never given a 2D context");

		fakes.clock.now = 600;
		const result = await recorder.stop();
		assert.ok(result?.gif, "GIF keeps frames captured before and after the swap");
		const decoded = decodeGifFrames(await result.gif.arrayBuffer());
		assert.ok(
			decoded.frames.length >= 3,
			`expected several GIF frames, got ${decoded.frames.length}`,
		);
		assert.ok(result?.video, "the single video stream survived the swap");
	});

	it("samples the GIF on a fixed 10 fps grid and records video in parallel", async () => {
		const canvas = canvasOf(200, 100);
		recorder.start(canvas, [0, 0, 0]);
		for (let t = 0; t <= 1000; t += 16) {
			fakes.clock.now = t;
			recorder.captureFrame(t);
		}
		fakes.clock.now = 1000;
		const result = await recorder.stop();
		assert.ok(result?.gif);
		assert.ok(result?.video, "video produced");
		assert.ok(result.video.size > 0, "video is not empty");
		const decoded = decodeGifFrames(await result.gif.arrayBuffer());
		// Slot 0 at start plus slots at 100..1000 ms: 11 frames (allow boundary slack).
		assert.ok(decoded.frames.length >= 10, `${decoded.frames.length} GIF frames`);
		assert.ok(decoded.frames.length <= 12, `${decoded.frames.length} GIF frames`);
		for (const frame of decoded.frames) assert.equal(frame.delayCs, GIF_DELAY_CS);
	});

	it("covers the whole recording when rendered frames are sparse", async () => {
		const seconds = 5;
		const canvas = canvasOf(200, 100);
		recorder.start(canvas, [0, 0, 0]);
		// One rendered frame a second (heavy scene / throttled tab): the grid catch-up
		// at stop fills the missed slots with holding frames.
		for (let t = 1000; t <= seconds * 1000; t += 1000) {
			fakes.clock.now = t;
			recorder.captureFrame(t);
		}
		fakes.clock.now = seconds * 1000;
		const result = await recorder.stop();
		assert.ok(result?.gif);
		const decoded = decodeGifFrames(await result.gif.arrayBuffer());
		const coveredMs = decoded.frames.reduce((sum, f) => sum + f.delayCs * 10, 0);
		assert.ok(
			coveredMs >= seconds * 1000 * 0.9,
			`GIF covers ${coveredMs} ms of ${seconds * 1000} ms`,
		);
	});

	it("stops the GIF growing past its time limit while the video continues", async () => {
		const canvas = canvasOf(64, 48);
		recorder.start(canvas, [0, 0, 0]);
		for (let t = 0; t <= GIF_MAX_SECONDS * 1000 + 10_000; t += 100) {
			fakes.clock.now = t;
			recorder.captureFrame(t);
		}
		fakes.clock.now = 50_000; // the video keeps going past the GIF limit
		recorder.captureFrame(50_000);
		const result = await recorder.stop();
		assert.ok(result?.gif);
		assert.equal(result?.gifTruncated, true);
		const decoded = decodeGifFrames(await result.gif.arrayBuffer());
		const coveredMs = decoded.frames.reduce((sum, f) => sum + f.delayCs * 10, 0);
		assert.ok(coveredMs <= GIF_MAX_SECONDS * 1000 + 100, `GIF covers ${coveredMs} ms`);
		assert.ok(coveredMs >= GIF_MAX_SECONDS * 1000 * 0.9, `GIF covers ${coveredMs} ms`);
		assert.ok(result?.video, "video keeps recording past the GIF limit");
	});

	it("returns the same in-flight result however many times stop is called", async () => {
		const canvas = canvasOf(200, 100);
		recorder.start(canvas, [0, 0, 0]);
		fakes.clock.now = 120_000;
		const first = recorder.stop();
		const second = recorder.stop();
		const third = recorder.stop();
		assert.equal(second, first, "a repeated stop hands back the same result");
		assert.equal(third, first);
		assert.equal(recorder.recording, false);
		const results = await Promise.all([first, second, third]);
		for (const result of results) assert.equal(result, results[0], "one recording, one result");
	});

	it("ignores start() while a recording is active", () => {
		const first = canvasOf(100, 100);
		const second = canvasOf(200, 200);
		recorder.start(first, [0, 0, 0]);
		recorder.start(second, [0, 0, 0]);
		assert.equal(recorder.recording, true);
		assert.equal(fakes.created[0].width, 100, "the first run's canvas sizes are kept");
	});

	it("still returns the GIF when the browser refuses MediaRecorder", async () => {
		fakes.restore();
		/** @type {any} */
		const Refusing = class extends EventTarget {
			static isTypeSupported() {
				return false;
			}
		};
		fakes = installFakes({ mediaRecorder: Refusing });
		recorder = new Recorder();
		const canvas = canvasOf(200, 100);
		recorder.start(canvas, [0, 0, 0]);
		fakes.clock.now = 500;
		recorder.captureFrame(500);
		const result = await recorder.stop();
		assert.equal(result?.video, null, "no MediaRecorder support means no video");
		assert.ok(result?.gif, "the GIF is still produced");
		assert.ok(result.gif.size > 0);
		const decoded = decodeGifFrames(await result.gif.arrayBuffer());
		assert.ok(decoded.frames.length >= 2);
	});

	it("returns null from stop() when nothing was recording", async () => {
		const result = await recorder.stop();
		assert.equal(result, null);
	});
});
