export class BeeAnimatedSprite {
    constructor(spriteSheet, config = {}) {
        this.sheet = spriteSheet;
        this.animations = config.animations || {};
        this.currentAnimName = config.animation || Object.keys(this.animations)[0];

        this.currentFrameIndex = 0;
        this.timer = 0;
        this.flipX = false;
        this.#finished = false;
        this.#loopOverride = null;
    }

    #finished;
    #loopOverride;

    get finished() {
        return this.#finished;
    }

    get clip() {
        return this.currentAnimName;
    }

    /**
     * The current clip can actually advance frames. `false` means there is no
     * clip selected, it is missing, or it declares no frames: nothing can ever
     * become `finished`, so an animator must not wait on it while holding a lock.
     */
    get playable() {
        const anim = this.animations[this.currentAnimName];
        return !!(anim && Array.isArray(anim.frames) && anim.frames.length > 0);
    }

    play(name, options = {}) {
        if (!this.animations[name]) {
            console.warn(`BeeAnimatedSprite: clip "${name}" does not exist.`);
            return false;
        }

        if (this.currentAnimName === name && !options.restart) {
            // Even a re-select reports truth: an empty clip cannot play.
            return this.#hasFrames(name);
        }

        this.currentAnimName = name;
        this.currentFrameIndex = 0;
        this.timer = 0;
        this.#finished = false;
        if (typeof options.loop === 'boolean') {
            this.#loopOverride = options.loop;
        } else {
            this.#loopOverride = null;
        }

        if (!this.#hasFrames(name)) {
            // The clip is selected (draw/update no-op on it) but can never finish:
            // report false so an animator releases any lock instead of waiting forever.
            console.warn(`BeeAnimatedSprite: clip "${name}" has no frames and cannot play.`);
            return false;
        }
        return true;
    }

    #hasFrames(name) {
        const anim = this.animations[name];
        return !!(anim && Array.isArray(anim.frames) && anim.frames.length > 0);
    }

    /**
     * @param {number} dt simulation time (scaled). While paused it is 0: the clip stops.
     * Non-finite or negative steps are invalid and are treated as 0 so a bad frame
     * can never rewind the timer or poison it into NaN/Infinity.
     */
    update(dt) {
        const anim = this.animations[this.currentAnimName];
        if (!anim || !anim.frames || anim.frames.length === 0) return this;

        const step = Number.isFinite(Number(dt)) && dt > 0 ? Number(dt) : 0;
        if (step === 0) return this;

        const fps = (typeof anim.fps === 'number' && anim.fps > 0) ? anim.fps : 8;
        const frameDuration = 1 / fps;
        const maxCatchUp = frameDuration * 4;
        this.timer += Math.min(step, maxCatchUp);

        if (this.timer >= frameDuration) {
            this.timer -= frameDuration;
            const looping = this.#loopOverride ?? anim.loop;
            if (looping) {
                this.currentFrameIndex = (this.currentFrameIndex + 1) % anim.frames.length;
                this.#finished = false;
            } else if (this.currentFrameIndex < anim.frames.length - 1) {
                this.currentFrameIndex += 1;
            } else {
                this.#finished = true;
                this.timer = 0;
            }
        }

        return this;
    }

    draw(ctx, x, y, options = {}) {
        if (!ctx) return;
        const anim = this.animations[this.currentAnimName];
        if (!anim || !anim.frames || anim.frames.length === 0) return;
        const frameToDraw = anim.frames[this.currentFrameIndex];
        if (frameToDraw === undefined) return;

        const width = options.width || this.sheet.frameWidth;
        const height = options.height || this.sheet.frameHeight;

        ctx.save();
        try {
            if (this.flipX) {
                ctx.translate(x + width, y);
                ctx.scale(-1, 1);
                this.sheet.drawFrame(ctx, frameToDraw, 0, 0, width, height);
            } else {
                this.sheet.drawFrame(ctx, frameToDraw, x, y, width, height);
            }
        } finally {
            ctx.restore();
        }
    }
}
