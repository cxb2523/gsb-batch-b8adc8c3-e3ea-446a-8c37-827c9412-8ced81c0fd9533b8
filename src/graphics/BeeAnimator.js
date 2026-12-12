/**
 * BeeAnimator — grafo di stati. Lo sprite riproduce il clip; l'animator decide quale e quando.
 * Transitions, priority, lock (an attack that cannot be cut off), queue, exitTo.
 *
 * Invarianti:
 * - un lock vale finché il clip può davvero finire. Clip mancanti/senza frame o
 *   `loop: true` non possono finire, quindi non tengono mai un lock per sempre.
 * - `onComplete` scatta una sola volta per ingresso nello stato, dopo che lo
 *   sprite segnala `finished`. Le transizioni fatte dentro i callback non vengono
 *   sovrascritte dal resto dell'update.
 * - un dt non valido (NaN, Infinity, negativo) viene trattato come 0: la
 *   temporizzazione non può andare indietro né restare avvelenata.
 */

export const BEE_ANIMATOR_DEFAULTS = Object.freeze({
    priority: 0,
    lock: false,
    loop: true
});

/** Passo di simulazione accettabile: finito, non negativo. Tutto il resto vale 0. */
function sanitizeDt(dt) {
    const n = Number(dt);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

export class BeeAnimator {
    /**
     * @param {{ play?: Function, update?: Function, finished?: boolean, playable?: boolean }|null} [sprite]
     * @param {{ context?: () => any }} [options]
     */
    constructor(sprite = null, options = {}) {
        this.sprite = sprite || null;
        this.context = typeof options.context === 'function' ? options.context : null;

        this.#states = new Map();
        this.#edges = [];
        this.#current = null;
        this.#queued = null;
        this.#timeInState = 0;
        this.#initial = null;
    }

    #states;
    #edges;
    #current;
    #queued;
    #timeInState;
    #initial;

    get current() {
        return this.#current ? this.#current.name : null;
    }

    get locked() {
        return this.#holdingLock();
    }

    get queued() {
        return this.#queued;
    }

    get timeInState() {
        return this.#timeInState;
    }

    /**
     * @param {string} name
     * @param {{
     *   clip?: string,
     *   animation?: string,
     *   loop?: boolean,
     *   lock?: boolean,
     *   priority?: number,
     *   exitTo?: string|null,
     *   initial?: boolean,
     *   onEnter?: Function,
     *   onExit?: Function,
     *   onComplete?: Function
     * }} [spec]
     */
    add(name, spec = {}) {
        const id = String(name ?? '');
        if (!id) throw new Error('BeeAnimator.add: name required');

        this.#states.set(id, {
            name: id,
            clip: spec.clip || spec.animation || id,
            loop: spec.loop !== false,
            loopExplicit: spec.loop === true,
            lock: spec.lock === true,
            priority: Number.isFinite(Number(spec.priority)) ? Number(spec.priority) : BEE_ANIMATOR_DEFAULTS.priority,
            exitTo: spec.exitTo ? String(spec.exitTo) : null,
            onEnter: typeof spec.onEnter === 'function' ? spec.onEnter : null,
            onExit: typeof spec.onExit === 'function' ? spec.onExit : null,
            onComplete: typeof spec.onComplete === 'function' ? spec.onComplete : null
        });

        if (spec.initial === true || this.#initial === null) {
            this.#initial = id;
        }
        return this;
    }

    /**
     * @param {string|string[]} from  '*' = da qualsiasi stato
     * @param {string} to
     * @param {(ctx: any, animator: BeeAnimator) => boolean} predicate
     * @param {{ priority?: number }} [options]
     */
    when(from, to, predicate, options = {}) {
        if (typeof predicate !== 'function') {
            throw new Error('BeeAnimator.when: a predicate is required');
        }
        const dest = String(to ?? '');
        if (!dest) throw new Error('BeeAnimator.when: to required');

        const sources = from === '*'
            ? ['*']
            : (Array.isArray(from) ? from : [from]);

        const priority = Number.isFinite(Number(options.priority)) ? Number(options.priority) : 0;
        for (let i = 0; i < sources.length; i++) {
            const src = String(sources[i] ?? '');
            if (!src) continue;
            this.#edges.push({ from: src, to: dest, when: predicate, priority });
        }
        return this;
    }

    from(from) {
        const animator = this;
        return {
            to(to, predicate, options) {
                animator.when(from, to, predicate, options);
                return animator;
            }
        };
    }

    start(name) {
        const id = name || this.#initial;
        if (!id) return this;
        this.#enter(id, { force: true });
        return this;
    }

    play(name, options = {}) {
        return this.set(name, options);
    }

    set(name, options = {}) {
        const next = this.#states.get(String(name ?? ''));
        if (!next) return this;

        const cur = this.#current;
        if (cur && cur.name === next.name && !options.restart && !options.force) return this;

        if (this.#holdingLock() && !options.force) {
            if (next.priority <= cur.priority) {
                this.#queued = next.name;
                return this;
            }
        }

        this.#enter(next.name, options);
        return this;
    }

    update(dt, context) {
        const ctx = context !== undefined
            ? context
            : (this.context ? this.context() : null);

        // Un passo anomalo non deve né riavvolgere i timer né lasciarli a NaN/Infinity.
        const step = sanitizeDt(dt);
        this.#timeInState += step;

        if (this.sprite && typeof this.sprite.update === 'function') {
            this.sprite.update(step);
        }

        const cur = this.#current;
        if (!cur) return this;

        const done = this.#clipFinished();

        if (done && !cur.__completedFired) {
            cur.__completedFired = true;
            if (cur.onComplete) cur.onComplete(this, ctx);
            // Il callback può aver cambiato stato: non toccare più quello vecchio.
            if (this.#current !== cur) return this;
        }

        // Fine naturale (o lock morto): la coda vince su exitTo, poi le regole del grafo.
        if (this.#shouldLeave(cur, done)) {
            const next = this.#consumeQueued(cur) || cur.exitTo;
            if (next && next !== cur.name && this.#states.has(next)) {
                this.#enter(next);
                return this;
            }
        }

        const pick = this.#pick(ctx);
        if (pick && this.#current === cur) this.#enter(pick);
        return this;
    }

    /**
     * Il lock tiene solo se lo stato lo richiede, è vivo e il clip può ancora finire.
     * Un clip non riproducibile (mancante, senza frame) o in loop non sblocca mai:
     * in quel caso il lock nasce già morto, invece di intrappolare il personaggio.
     */
    #holdingLock() {
        const cur = this.#current;
        if (!cur || !cur.lock || cur.__lockDead) return false;
        if (cur.loop) return false;
        if (!this.#clipCanFinish(cur)) return false;
        return !this.#clipFinished();
    }

    #clipCanFinish(state) {
        const sprite = this.sprite;
        if (!sprite || typeof sprite.play !== 'function') return false;
        // Sprite compatibile che sa dire se il clip corrente è riproducibile.
        if ('playable' in sprite) return sprite.playable !== false;
        return true;
    }

    #clipFinished() {
        const sprite = this.sprite;
        if (!sprite || typeof sprite.play !== 'function') return false;
        // Un clip senza frame non finisce mai: non considerarlo "finito".
        if ('playable' in sprite && sprite.playable === false) return false;
        return sprite.finished === true;
    }

    #shouldLeave(state, done) {
        if (done) return state.lock || (!state.loop && state.exitTo);
        // Lock morto ma clip non finito (es. risorsa mancante): uscire comunque,
        // altrimenti lo stato resterebbe irreagibile per sempre.
        if (state.lock && state.__lockDead) return true;
        return false;
    }

    #consumeQueued(state) {
        const name = this.#queued;
        this.#queued = null;
        if (name && name !== state.name && this.#states.has(name)) return name;
        return null;
    }

    #pick(ctx) {
        const cur = this.#current;
        if (!cur) return null;

        let best = null;
        let bestPri = -Infinity;

        for (let i = 0; i < this.#edges.length; i++) {
            const edge = this.#edges[i];
            if (edge.from !== '*' && edge.from !== cur.name) continue;
            if (edge.to === cur.name) continue;
            if (!this.#states.has(edge.to)) continue;

            let ok = false;
            try {
                ok = !!edge.when(ctx, this);
            } catch {
                ok = false;
            }
            if (!ok) continue;

            const dest = this.#states.get(edge.to);
            const pri = edge.priority + dest.priority;
            if (pri > bestPri) {
                bestPri = pri;
                best = dest;
            }
        }

        if (!best) return null;

        if (this.#holdingLock() && bestPri <= cur.priority) {
            this.#queued = best.name;
            return null;
        }

        return best.name;
    }

    #enter(name, options = {}) {
        const next = this.#states.get(String(name));
        if (!next) return;

        const prev = this.#current;
        if (prev && prev.name === next.name && !options.restart && !options.force) return;

        if (prev && prev.onExit) prev.onExit(this, next);
        this.#current = next;
        next.__completedFired = false;
        next.__lockDead = false;
        this.#timeInState = 0;
        if (!options.keepQueue) this.#queued = null;

        if (this.sprite && typeof this.sprite.play === 'function') {
            const ok = this.sprite.play(next.clip, { restart: true, loop: next.loop });
            if (ok === false || !this.#clipCanFinish(next)) {
                next.__lockDead = true;
                if (next.lock) {
                    console.warn(`BeeAnimator: "${next.name}" is lock:true but its clip did not start or cannot finish — the lock is not applied.`);
                }
            }
        } else {
            next.__lockDead = true;
            if (next.lock) {
                console.warn(`BeeAnimator: state "${next.name}" has lock:true but no sprite is attached — the lock is not applied.`);
            }
        }

        // loop + lock non può mai sbloccarsi da solo: il lock sarebbe eterno.
        // Si avvisa solo del conflitto esplicito; il lock resta comunque disattivato.
        if (next.lock && next.loop && !next.__lockDead) {
            next.__lockDead = true;
            if (next.loopExplicit) {
                console.warn(`BeeAnimator: "${next.name}" combines lock:true with loop:true; a looping clip never finishes, so the lock is not applied.`);
            }
        }

        if (next.onEnter) next.onEnter(this, prev);
    }
}
