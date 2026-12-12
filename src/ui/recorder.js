import { GifEncoder } from "./gif.js";

/** GIF frames per second (higher makes much bigger files). */
const GIF_FPS = 10;
const GIF_FRAME_MS = 1000 / GIF_FPS;
const GIF_MAX_WIDTH = 480;
/** GIF stops growing after this long or this many bytes; the video keeps going. */
const GIF_MAX_SECONDS = 30;
const GIF_MAX_BYTES = 20 * 1024 * 1024;
/**
 * Maximum missed GIF slots encoded by one non-final `captureFrame()` call. One frame
 * per call keeps a single sampling call inside the interactive budget even when a
 * hitch left slots due; the grid backlog is drained over the following frames (at
 * 60 fps the drain rate far exceeds the 10 Hz slot rate), and `stop()` fills the tail.
 */
const GIF_CATCH_UP_PER_CALL = 1;
/** The video capture canvas is capped to this size (frames scale to fit). */
const VIDEO_MAX_WIDTH = 1920;
const VIDEO_MAX_HEIGHT = 1080;
const VIDEO_FPS = 30;
const VIDEO_FRAME_MS = 1000 / VIDEO_FPS;
const VIDEO_BITS_PER_SECOND = 8_000_000;
/** How often MediaRecorder hands over its chunks (a failed recording keeps what it had). */
const MEDIA_TIMESLICE_MS = 1000;
/**
 * Let the auto-capture stream sample the final composite and the encoder drain before
 * `MediaRecorder.stop()`, so the video's duration reaches the actual stop moment
 * instead of losing its last fraction of a second.
 */
const VIDEO_STOP_SETTLE_MS = 150;
/** A misbehaving recorder must not leave `stop()` waiting forever. */
const STOP_TIMEOUT_MS = 3000;
/** Recording stops automatically after this long. */
export const MAX_RECORDING_SECONDS = 120;
const VIDEO_TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
/** @type {[number, number, number]} */
const DEFAULT_BACKGROUND = [13, 15, 20];

/**
 * @typedef {object} Recording
 * @property {Blob | null} video WebM or MP4, when MediaRecorder is supported.
 * @property {Blob | null} gif
 * @property {number} seconds
 * @property {boolean} gifTruncated The GIF stopped early to stay a reasonable size.
 */

/**
 * Everything a single recording owns. The two private canvases are never in the DOM:
 * the video stream and the GIF both sample them, so replacing or resizing the page
 * canvas (scenario switch, clear, window resize, lost-context rebuild) never touches
 * the recording's own source.
 *
 * @typedef {object} Run
 * @property {HTMLCanvasElement} source The page canvas currently being followed.
 * @property {number} startedAt `performance.now()` at start.
 * @property {HTMLCanvasElement} videoCanvas Fixed-size canvas the video stream records.
 * @property {HTMLCanvasElement} gifCanvas Fixed-size canvas the GIF frames come from.
 * @property {CanvasRenderingContext2D | null} videoCtx
 * @property {CanvasRenderingContext2D | null} gifCtx
 * @property {string} backgroundCss Fill for letterbox bars after an aspect change.
 * @property {GifEncoder} gif
 * @property {MediaRecorder | null} media
 * @property {MediaStream | null} stream
 * @property {string} mimeType
 * @property {Blob[]} chunks This run's video chunks.
 * @property {number} lastVideoAt Last time the video composite was drawn.
 * @property {number} gifNextSlot Index k of the next GIF slot at `startedAt + k*FRAME`.
 * @property {boolean} gifTruncated
 * @property {Blob | null} gifBlob
 */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {number} width
 * @param {number} height
 * @returns {HTMLCanvasElement}
 */
function sizeCanvas(canvas, width, height) {
	canvas.width = Math.max(1, Math.round(width));
	canvas.height = Math.max(1, Math.round(height));
	return canvas;
}

/** @param {number} c */
function toByte(c) {
	const n = Math.round(Number(c) || 0);
	return Math.min(255, Math.max(0, n));
}

/**
 * Draws the source over the whole target, letterboxing when their aspects differ so a
 * window resize never changes the stream's frame size or stretches the scene.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLCanvasElement} target
 * @param {HTMLCanvasElement} source
 * @param {string} backgroundCss
 */
function drawFitted(ctx, target, source, backgroundCss) {
	const sw = Number(source.width);
	const sh = Number(source.height);
	if (!(sw > 0 && sh > 0)) return; // nothing drawn yet
	const tw = target.width;
	const th = target.height;
	const scale = Math.min(tw / sw, th / sh);
	const dw = Math.max(1, Math.round(sw * scale));
	const dh = Math.max(1, Math.round(sh * scale));
	const dx = Math.floor((tw - dw) / 2);
	const dy = Math.floor((th - dh) / 2);
	if (dx > 0 || dy > 0 || dw < tw || dh < th) {
		ctx.fillStyle = backgroundCss;
		ctx.fillRect(0, 0, tw, th);
	}
	ctx.drawImage(source, dx, dy, dw, dh);
}

/**
 * Creates a MediaRecorder, trying the preferred type and then the browser default.
 *
 * @param {MediaStream} stream
 * @param {string} type
 * @returns {MediaRecorder | null} Null if the browser refuses the stream entirely.
 */
function createMediaRecorder(stream, type) {
	try {
		return new MediaRecorder(stream, {
			mimeType: type,
			videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
		});
	} catch {
		try {
			return new MediaRecorder(stream);
		} catch {
			return null;
		}
	}
}

/**
 * Resolves once MediaRecorder has stopped (its `stop` or `error` event, a failed
 * `stop()` call, or the safety timeout), so a stuck recorder can never block the
 * result dialog.
 *
 * @param {MediaRecorder} media
 * @returns {Promise<void>}
 */
function waitForMediaStop(media) {
	return new Promise((resolve) => {
		let settled = false;
		/** @param {Event} [_event] */
		const done = (_event) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve();
		};
		const timer = setTimeout(() => done(), STOP_TIMEOUT_MS);
		media.addEventListener("stop", () => done(), { once: true });
		media.addEventListener("error", () => done(), { once: true });
		try {
			media.stop();
		} catch {
			done();
		}
	});
}

/**
 * Releases the canvases and stream a finished recording no longer needs. The video
 * and GIF bytes already live in Blobs and are unaffected.
 *
 * @param {Run} run
 */
function releaseRun(run) {
	try {
		run.videoCanvas.width = 0;
		run.videoCanvas.height = 0;
		run.gifCanvas.width = 0;
		run.gifCanvas.height = 0;
	} catch {
		// Detached/fake canvases may refuse resizing; the run is dropped either way.
	}
	run.chunks = [];
	run.media = null;
	try {
		for (const track of run.stream?.getTracks() ?? []) track.stop();
	} catch {
		// The stream may already have ended; nothing to release.
	}
	run.stream = null;
}

/**
 * Records the simulation canvas as a video (MediaRecorder) and, in parallel, as an
 * animated GIF sampled on a fixed 10 Hz grid.
 *
 * Both encoders sample private, fixed-size canvases rather than the on-page canvas
 * directly. When the renderer is rebuilt (WebGL context loss) or the window resizes,
 * {@link Recorder#setSource} (or the source passed to {@link Recorder#captureFrame})
 * points the recording at the new canvas; frames captured so far, the GIF encoder and
 * the video stream all carry on without interruption. Encoded GIF bytes are streamed
 * and only the compressed output is retained, so memory stays bounded by the time and
 * byte caps rather than by the number of frames.
 */
export class Recorder {
	/** @type {Run | null} */
	#run = null;
	/** @type {Promise<Recording | null> | null} The in-flight (or most recent) stop result. */
	#stopPromise = null;
	/**
	 * Called when the recording stops by itself (a MediaRecorder error). The app uses
	 * it to finish the recording and keep its REC indicator in sync.
	 *
	 * @type {(() => void) | null}
	 */
	onAutoStop = null;

	/** The best supported video MIME type, or null without MediaRecorder support. */
	static videoType() {
		if (typeof MediaRecorder === "undefined") return null;
		return VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
	}

	get recording() {
		return this.#run !== null;
	}

	/** Seconds since recording started (0 when not recording). */
	get seconds() {
		const run = this.#run;
		return run ? Math.max(0, performance.now() - run.startedAt) / 1000 : 0;
	}

	/**
	 * Points the recording at another canvas, keeping every frame captured so far and
	 * the running video stream. A renderer rebuilt after a lost context is picked up
	 * this way instead of recording the detached old canvas.
	 *
	 * @param {HTMLCanvasElement} canvas
	 */
	setSource(canvas) {
		const run = this.#run;
		if (run && canvas && canvas !== run.source) run.source = canvas;
	}

	/**
	 * Starts a recording. A no-op while one is active.
	 *
	 * @param {HTMLCanvasElement} canvas
	 * @param {[number, number, number]} [background] RGB of empty space (exact in the GIF palette).
	 */
	start(canvas, background = DEFAULT_BACKGROUND) {
		if (this.#run) return;
		const now = performance.now();
		const startedAt = now;
		const sourceWidth = Math.max(1, Number(canvas.width) || 1);
		const sourceHeight = Math.max(1, Number(canvas.height) || 1);
		const rgb = /** @type {[number, number, number]} */ ([
			toByte(background?.[0]),
			toByte(background?.[1]),
			toByte(background?.[2]),
		]);

		const videoScale = Math.min(
			1,
			VIDEO_MAX_WIDTH / sourceWidth,
			VIDEO_MAX_HEIGHT / sourceHeight,
		);
		const videoCanvas = sizeCanvas(
			document.createElement("canvas"),
			sourceWidth * videoScale,
			sourceHeight * videoScale,
		);

		const gifScale = Math.min(1, GIF_MAX_WIDTH / sourceWidth);
		const gifCanvas = sizeCanvas(
			document.createElement("canvas"),
			sourceWidth * gifScale,
			sourceHeight * gifScale,
		);

		const run = /** @type {Run} */ ({
			source: canvas,
			startedAt,
			videoCanvas,
			gifCanvas,
			videoCtx: videoCanvas.getContext("2d"),
			gifCtx: gifCanvas.getContext("2d", { willReadFrequently: true }),
			backgroundCss: `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`,
			gif: new GifEncoder(gifCanvas.width, gifCanvas.height, {
				delayMs: GIF_FRAME_MS,
				background: rgb,
			}),
			media: null,
			stream: null,
			mimeType: "",
			chunks: [],
			lastVideoAt: startedAt,
			gifNextSlot: 0,
			gifTruncated: false,
			gifBlob: null,
		});

		this.#startVideo(run);
		this.#run = run;

		// Paint the composite once right away so the auto-capture stream has content
		// from its first sampled frames (and a stop in the same tick has a frame).
		this.#drawVideo(run);
		this.#captureGif(run, now, true);
	}

	/**
	 * Sets up the video capture stream and recorder, if the browser supports it. The
	 * stream samples the private capture canvas at a fixed cadence, so its frame
	 * timestamps span the whole run and it survives source swaps and canvas resizes.
	 * The frame loop repaints that canvas at {@link VIDEO_FPS} (gated in
	 * {@link Recorder#captureFrame}); under a slow frame rate the sampler simply keeps
	 * capturing the latest composite.
	 *
	 * @param {Run} run
	 */
	#startVideo(run) {
		const type = Recorder.videoType();
		const canvas = run.videoCanvas;
		if (!type || typeof canvas.captureStream !== "function") return;

		/** @type {MediaStream} */
		let stream;
		try {
			stream = canvas.captureStream(VIDEO_FPS);
		} catch {
			return;
		}

		const media = createMediaRecorder(stream, type);
		if (!media) {
			try {
				for (const old of stream.getTracks()) old.stop();
			} catch {
				// Already ended.
			}
			return;
		}
		media.addEventListener("dataavailable", (event) => {
			// Push into this run's own chunks, even if another recording has started
			// before this recorder's last chunk arrives.
			if (event.data.size > 0) run.chunks.push(event.data);
		});
		media.addEventListener("error", () => {
			// A recorder that gives up must not leave the app showing REC forever.
			if (this.#run === run) this.#autoStop();
		});
		try {
			media.start(MEDIA_TIMESLICE_MS);
		} catch {
			try {
				for (const old of stream.getTracks()) old.stop();
			} catch {
				// Already ended.
			}
			return;
		}
		run.media = media;
		run.stream = stream;
		run.mimeType = media.mimeType || type;
	}

	/** Tells the app its recording ended without a user-visible stop. */
	#autoStop() {
		try {
			this.onAutoStop?.();
		} catch {
			// A UI callback must not break the recorder.
		}
	}

	/**
	 * Call once per rendered frame, after drawing. Draws the video composite at its
	 * fixed cadence and fills the due GIF slots on the fixed sampling grid.
	 *
	 * @param {number} now `performance.now()` (the rAF timestamp clock).
	 * @param {HTMLCanvasElement} [source] The frame's live page canvas; when it differs
	 *   from the run's source (a rebuild happened without an explicit setSource), the
	 *   recording follows it automatically.
	 */
	captureFrame(now, source) {
		const run = this.#run;
		if (!run) return;
		if (source && source !== run.source) run.source = source;

		if (run.media && now - run.lastVideoAt >= VIDEO_FRAME_MS) {
			run.lastVideoAt = now;
			this.#drawVideo(run);
		}
		this.#captureGif(run, now, false);
	}

	/**
	 * Draws the current source into the video capture canvas.
	 *
	 * @param {Run} run
	 */
	#drawVideo(run) {
		const ctx = run.videoCtx;
		if (!ctx) return;
		drawFitted(ctx, run.videoCanvas, run.source, run.backgroundCss);
	}

	/**
	 * Adds the GIF slots due at `now`. Slots are grid-aligned at
	 * `startedAt + k * GIF_FRAME_MS`, so the emitted frames' total delay covers the
	 * recording's duration even when rendered frames were late: missed slots reuse the
	 * latest pixels as holding frames. During a normal frame at most
	 * {@link GIF_CATCH_UP_PER_CALL} slots are encoded; at stop all remaining slots are
	 * filled so the tail is covered too.
	 *
	 * @param {Run} run
	 * @param {number} now
	 * @param {boolean} final
	 */
	#captureGif(run, now, final) {
		if (run.gifTruncated) return;
		const ctx = run.gifCtx;
		const gif = run.gif;
		if (!ctx) return;

		const elapsed = now - run.startedAt;
		const dueCount = Math.floor(elapsed / GIF_FRAME_MS) + 1 - run.gifNextSlot;
		if (dueCount <= 0) return;

		// Time/byte caps are checked per slot before encoding.
		const slotSeconds = (run.gifNextSlot * GIF_FRAME_MS) / 1000;
		if (slotSeconds > GIF_MAX_SECONDS || gif.byteLength > GIF_MAX_BYTES) {
			run.gifTruncated = true;
			return;
		}

		drawFitted(ctx, run.gifCanvas, run.source, run.backgroundCss);
		/** @type {Uint8ClampedArray | Uint8Array} */
		let frame;
		try {
			frame = ctx.getImageData(0, 0, run.gifCanvas.width, run.gifCanvas.height).data;
		} catch {
			return;
		}

		const wanted = final ? dueCount : Math.min(dueCount, GIF_CATCH_UP_PER_CALL);
		let added = 0;
		for (let i = 0; i < wanted; i++) {
			const nextSlotSeconds = ((run.gifNextSlot + added) * GIF_FRAME_MS) / 1000;
			if (nextSlotSeconds > GIF_MAX_SECONDS || gif.byteLength > GIF_MAX_BYTES) {
				run.gifTruncated = true;
				break;
			}
			try {
				gif.addFrame(frame);
			} catch {
				// Encoder failure must not kill the frame loop or the video; finish what we have.
				run.gifTruncated = true;
				break;
			}
			added++;
		}
		run.gifNextSlot += added;

		// A long stall's backlog is drained over later frames; if the cap limited this
		// call and the recording is already past the GIF time limit, stop growing now.
		if (!final && dueCount > added && elapsed / 1000 > GIF_MAX_SECONDS) {
			run.gifTruncated = true;
		}
	}

	/**
	 * Ends the recording. It counts as stopped straight away (so `recording` is false
	 * and a second call returns the same in-flight result), though the video may take a
	 * moment to finish. Repeated calls never start a second finalization.
	 *
	 * @returns {Promise<Recording | null>} Resolves to the recording, or null if nothing
	 *   was recording and no stop is in flight.
	 */
	stop() {
		const run = this.#run;
		if (!run) return this.#stopPromise ?? Promise.resolve(null);

		const now = performance.now();
		const seconds = Math.max(0, now - run.startedAt) / 1000;

		// Repaint the composite one last time and fill the GIF's tail slots, so both
		// cover up to the stop. The auto-capture video stream picks the final paint up
		// on its next sample; #finishRun gives it a short settle before stopping.
		this.#drawVideo(run);
		this.#captureGif(run, now, true);
		if (run.gif.frameCount > 0) {
			try {
				run.gifBlob = new Blob([/** @type {BlobPart} */ (run.gif.finish())], {
					type: "image/gif",
				});
			} catch {
				run.gifBlob = null;
			}
		}
		const gifTruncated = run.gifTruncated;

		// Detach synchronously: every later captureFrame/stop sees no active run.
		this.#run = null;

		const work = this.#finishRun(run, seconds, gifTruncated);
		this.#stopPromise = work;
		const clear = () => {
			if (this.#stopPromise === work) this.#stopPromise = null;
		};
		work.then(clear, clear);
		return work;
	}

	/**
	 * Waits for MediaRecorder's final chunk, assembles the Blobs and releases the run.
	 * Only called once per recording, so repeated stop requests can't produce two
	 * files.
	 *
	 * @param {Run} run
	 * @param {number} seconds
	 * @param {boolean} gifTruncated
	 * @returns {Promise<Recording>}
	 */
	async #finishRun(run, seconds, gifTruncated) {
		const media = run.media;
		/** @type {Blob | null} */
		let video = null;
		if (media) {
			// Let the capture stream take a couple of final samples of the last composite
			// paint before the recorder is stopped, so the video covers the stop instant.
			if (media.state !== "inactive") {
				await new Promise((resolve) => setTimeout(resolve, VIDEO_STOP_SETTLE_MS));
				await waitForMediaStop(media);
			}
			if (run.chunks.length > 0) {
				try {
					const blob = new Blob(run.chunks, {
						type: run.mimeType || media.mimeType || "video/webm",
					});
					if (blob.size > 0) video = blob;
				} catch {
					video = null;
				}
			}
		}
		const gif = run.gifBlob && run.gifBlob.size > 0 ? run.gifBlob : null;
		releaseRun(run);
		return { video, gif, seconds, gifTruncated };
	}
}
