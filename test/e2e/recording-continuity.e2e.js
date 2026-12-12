// Recording continuity end-to-end: while a recording is active the view is resized,
// bodies are cleared, a scenario is switched and the WebGL renderer is rebuilt after
// a forced context loss. The recording must survive all of it and export a complete
// GIF (and video) covering the whole span.
//
// Run with `npm run test:e2e`. Uses Playwright's bundled Chromium when installed,
// otherwise the system Chrome (same fallback as app.e2e.js).
import assert from "node:assert/strict";
import { readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { chromium } from "playwright-core";
import { startServer } from "../../scripts/serve.js";

/** @typedef {import('playwright-core').Page} Page */
/** @typedef {import('playwright-core').Browser} Browser */

/** @type {{ url: string, close: () => Promise<void> }} */
let server;
/** @type {Browser} */
let browser;

async function launchBrowser() {
	try {
		return await chromium.launch();
	} catch {
		return chromium.launch({ channel: "chrome" });
	}
}

before(async () => {
	server = await startServer({ port: 0 });
	browser = await launchBrowser();
});

after(async () => {
	await browser?.close();
	await server?.close();
});

/**
 * Counts GIF frames and reads their delays without decoding pixels.
 *
 * @param {Buffer} bytes
 * @returns {{ frames: number, delayCs: number[] }}
 */
function gifInfo(bytes) {
	let p = 6; // skip "GIF89a"
	const u8 = () => bytes[p++];
	const u16 = () => u8() | (u8() << 8);
	const width = u16();
	const height = u16();
	const packed = u8();
	p += 2; // background index + aspect ratio
	p += 3 * (2 << (packed & 7)); // global color table
	/** @type {number[]} */
	const delayCs = [];
	/** @type {number | null} */
	let delay = null;
	const skipSubBlocks = () => {
		for (let size = u8(); size !== 0; size = u8()) p += size;
	};
	for (;;) {
		const introducer = u8();
		if (introducer === 0x3b) break;
		if (introducer === 0x21) {
			const label = u8();
			if (label === 0xf9) {
				u8(); // block size
				u8(); // packed
				delay = u16();
				u8(); // transparent index
				u8(); // terminator
			} else {
				skipSubBlocks();
			}
		} else if (introducer === 0x2c) {
			p += 4; // left, top
			u16(); // width
			u16(); // height
			u8(); // packed
			u8(); // LZW minimum code size
			skipSubBlocks();
			delayCs.push(delay ?? 10);
			delay = null;
		} else {
			throw new Error(`unexpected GIF block 0x${introducer.toString(16)}`);
		}
	}
	assert.ok(width > 0 && height > 0);
	return { frames: delayCs.length, delayCs };
}

describe("recording continuity", () => {
	it("follows resize, clear, scenario switch and a canvas rebuild into one export", async () => {
		const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
		const page = await context.newPage();
		/** @type {string[]} */
		const errors = [];
		page.on("pageerror", (error) => errors.push(error.message.slice(0, 300)));
		page.on("console", (message) => {
			if (message.type() === "error") errors.push(message.text().slice(0, 300));
		});

		await page.goto(server.url);
		await page.waitForFunction(
			() => /** @type {any} */ (window).nbody?.client.bodies.length > 0,
			null,
			{
				timeout: 15000,
			},
		);
		await page.waitForTimeout(1000);

		await page.keyboard.press("v");
		await page.locator("#rec-indicator").waitFor({ state: "visible", timeout: 5000 });

		// Window size change: the canvas backing store and the stage change, but the
		// recording's private capture canvas keeps its fixed size.
		await page.waitForTimeout(1000);
		await page.setViewportSize({ width: 1000, height: 700 });
		await page.waitForTimeout(500);

		// Clear every body, then switch to a different scenario.
		await page.evaluate(() => /** @type {any} */ (window).nbody.clear());
		await page.waitForFunction(
			() => /** @type {any} */ (window).nbody.client.bodies.length === 0,
			null,
			{
				timeout: 5000,
			},
		);
		await page.evaluate(() =>
			/** @type {any} */ (window).nbody.loadPreset("earth", { quiet: true }),
		);
		await page.waitForFunction(
			() => /** @type {any} */ (window).nbody.client.bodies.length === 3,
			null,
			{
				timeout: 5000,
			},
		);
		await page.waitForTimeout(1000);

		// Force a real WebGL context loss: the renderer (and its canvas node) is rebuilt.
		await page.evaluate(() => {
			const app = /** @type {any} */ (window).nbody;
			app.__lostRenderer = app.renderer;
			app.renderer.dispose();
		});
		await page.waitForFunction(
			() => {
				const app = /** @type {any} */ (window).nbody;
				return app.renderer !== app.__lostRenderer && !app.renderer.lost;
			},
			null,
			{ timeout: 10000 },
		);
		await page.waitForTimeout(800);

		// The recording and its indicator must still be alive and in sync.
		assert.equal(
			await page.evaluate(() => /** @type {any} */ (window).nbody.recorder.recording),
			true,
			"recording survives the canvas rebuild",
		);
		assert.ok(await page.locator("#rec-indicator").isVisible(), "REC indicator stays visible");

		// End on a motion-rich scenario, then stop with the indicator.
		await page.evaluate(() =>
			/** @type {any} */ (window).nbody.loadPreset("disk", { quiet: true }),
		);
		await page.waitForFunction(
			() => /** @type {any} */ (window).nbody.client.bodies.length > 50,
			null,
			{
				timeout: 8000,
			},
		);
		await page.waitForTimeout(1500);
		await page.locator("#rec-indicator").click();
		await page.locator("#recording").waitFor({ state: "visible", timeout: 15000 });
		await page.waitForTimeout(500);

		const result = await page.evaluate(() => {
			const info = document.getElementById("recording-info")?.textContent ?? "";
			const seconds = Number(info.match(/([\d.]+)\s*s recorded/)?.[1] ?? 0);
			/** @param {string} id */
			const link = (id) => /** @type {HTMLAnchorElement} */ (document.getElementById(id));
			return {
				seconds,
				gifHidden: link("recording-download-gif").hidden,
				gifHref: link("recording-download-gif").href,
				videoHidden: link("recording-download-video").hidden,
				videoHref: link("recording-download-video").href,
				info,
			};
		});
		assert.ok(result.seconds >= 5, `recording span too short: ${result.info}`);
		assert.equal(result.gifHidden, false, "GIF download entry is available");
		assert.equal(result.videoHidden, false, "video download entry is available");
		assert.match(result.gifHref, /^blob:/);
		assert.match(result.videoHref, /^blob:/);

		// Download the GIF through the real anchor and verify it is a complete GIF whose
		// frame count covers most of the recorded span at 10 fps.
		const gifPath = join(tmpdir(), "nbody-recording-continuity.gif");
		try {
			const [gifDownload] = await Promise.all([
				page.waitForEvent("download", { timeout: 20000 }),
				page.locator("#recording-download-gif").click(),
			]);
			await gifDownload.saveAs(gifPath);
			const gif = gifInfo(readFileSync(gifPath));
			assert.ok(
				gif.frames >= result.seconds * 10 * 0.7,
				`GIF has ${gif.frames} frames for ${result.seconds}s`,
			);
			assert.ok(
				gif.delayCs.every((d) => d >= 2),
				"every frame has a valid delay",
			);
		} finally {
			rmSync(gifPath, { force: true });
		}

		// The video download is a non-empty file.
		const videoPath = join(
			tmpdir(),
			"nbody-recording-continuity." + (result.videoHref.includes("mp4") ? "mp4" : "webm"),
		);
		try {
			const [videoDownload] = await Promise.all([
				page.waitForEvent("download", { timeout: 20000 }),
				page.locator("#recording-download-video").click(),
			]);
			await videoDownload.saveAs(videoPath);
			assert.ok(statSync(videoPath).size > 10_000, "video file is non-empty");
		} finally {
			rmSync(videoPath, { force: true });
		}

		assert.deepEqual(errors, [], `page errors: ${errors.join(" | ")}`);
		await context.close();
	});
});
