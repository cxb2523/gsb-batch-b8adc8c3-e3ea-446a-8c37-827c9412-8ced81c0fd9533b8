import { BeeAnimatedSprite } from '../src/graphics/BeeAnimatedSprite.js';
import { BeeAnimator } from '../src/graphics/BeeAnimator.js';

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

const sheet = {
    frameWidth: 8,
    frameHeight: 8,
    drawFrame() {}
};

const sprite = new BeeAnimatedSprite(sheet, {
    animations: {
        idle: { frames: [0, 1], fps: 10, loop: true },
        run: { frames: [2, 3], fps: 10, loop: true },
        attack: { frames: [4, 5], fps: 10, loop: false }
    }
});

const ctx = { moving: false, attack: false };
const animator = new BeeAnimator(sprite)
    .add('idle', { clip: 'idle', initial: true })
    .add('run', { clip: 'run', priority: 1 })
    .add('attack', {
        clip: 'attack',
        loop: false,
        lock: true,
        priority: 10,
        exitTo: 'idle',
        onEnter: () => { ctx.attack = false; }
    })
    .when('idle', 'run', (c) => c.moving)
    .when('run', 'idle', (c) => !c.moving)
    .when('*', 'attack', (c) => c.attack)
    .start();

assert(animator.current === 'idle', 'start idle');
assert(sprite.clip === 'idle', 'sprite idle');

ctx.moving = true;
animator.update(0.05, ctx);
assert(animator.current === 'run', 'idle → run');

ctx.attack = true;
animator.update(0.05, ctx);
assert(animator.current === 'attack', 'run → attack');
assert(animator.locked === true, 'attack locked');
assert(ctx.attack === false, 'onEnter consumed attack');

ctx.moving = true;
animator.update(0.05, ctx);
assert(animator.current === 'attack', 'lock holds run');

for (let i = 0; i < 12; i++) {
    animator.update(0.1, ctx);
}
assert(animator.current === 'idle' || animator.current === 'run', 'exit after clip ' + animator.current);
assert(animator.locked === false, 'unlocked');

ctx.moving = true;
animator.update(0.05, ctx);
assert(animator.current === 'run', 'back to run');

animator.set('attack');
assert(animator.current === 'attack', 'manual set');
animator.set('run');
assert(animator.current === 'attack' && animator.queued === 'run', 'low priority queued');
animator.set('run', { force: true });
assert(animator.current === 'run', 'force breaks lock');

{
    const hurtSprite = new BeeAnimatedSprite(sheet, {
        animations: {
            attack: { frames: [4, 5, 6, 7], fps: 10, loop: false },
            hurt: { frames: [0, 1], fps: 10, loop: false }
        }
    });
    const hurtCtx = { stun: false };
    const hurtAnim = new BeeAnimator(hurtSprite)
        .add('attack', { clip: 'attack', loop: false, lock: true, initial: true })
        .add('hurt', { clip: 'hurt', lock: true, priority: 10 })
        .when('*', 'hurt', (c) => c.stun, { priority: 10 })
        .start();
    assert(hurtAnim.current === 'attack' && hurtAnim.locked === true, 'lock attivo');
    hurtCtx.stun = true;
    hurtAnim.update(0.05, hurtCtx);
    assert(hurtAnim.current === 'hurt', 'when priority 10 interrompe il lock');
}

{
    const edgeSprite = new BeeAnimatedSprite(sheet, {
        animations: {
            attack: { frames: [4, 5, 6, 7], fps: 10, loop: false },
            hurt: { frames: [0, 1], fps: 10, loop: false }
        }
    });
    const edgeCtx = { stun: false };
    const edgeAnim = new BeeAnimator(edgeSprite)
        .add('attack', { clip: 'attack', loop: false, lock: true, priority: 10, initial: true })
        .add('hurt', { clip: 'hurt', priority: 0 })
        .when('*', 'hurt', (c) => c.stun, { priority: 100 })
        .start();
    assert(edgeAnim.current === 'attack' && edgeAnim.locked === true, 'lock 10 attivo');
    edgeCtx.stun = true;
    edgeAnim.update(0.05, edgeCtx);
    assert(edgeAnim.current === 'hurt', 'when score 100+0 interrompe lock 10 nello stesso update');
}

{
    let completeCalls = 0;
    const doneSprite = {
        finished: true,
        play() { return true; },
        update() {}
    };
    const once = new BeeAnimator(doneSprite)
        .add('slash', { clip: 'slash', loop: false, onComplete: () => { completeCalls += 1; } })
        .start();
    for (let i = 0; i < 5; i++) once.update(0.1, {});
    assert(completeCalls === 1, `onComplete one-shot, ottenuto ${completeCalls}`);
}

{
    const warns = [];
    const orig = console.warn;
    console.warn = (msg) => { warns.push(String(msg)); };
    let orphan;
    try {
        orphan = new BeeAnimator(null)
            .add('stuck', { lock: true, initial: true })
            .add('idle', {})
            .when('*', 'idle', () => true)
            .start();
        assert(orphan.locked === false, 'senza sprite il lock non tiene');
        orphan.update(0.1, {});
        orphan.update(0.1, {});
    } finally {
        console.warn = orig;
    }
    assert(
        warns.some((m) => m.includes('lock:true') && m.includes('sprite')),
        'lock senza sprite avvisa'
    );
    assert(warns.length === 1, 'warning una volta sola');
    assert(orphan.current === 'idle', 'when esce dallo stato senza clip');
}

{
    const warns = [];
    const orig = console.warn;
    console.warn = (msg) => { warns.push(String(msg)); };
    let broken;
    try {
        const brokenSprite = new BeeAnimatedSprite(sheet, {
            animations: {
                idle: { frames: [0, 1], fps: 10, loop: true }
            }
        });
        broken = new BeeAnimator(brokenSprite)
            .add('missing', { clip: 'nope', lock: true, initial: true })
            .add('idle', { clip: 'idle' })
            .when('*', 'idle', () => true)
            .start();
        assert(broken.locked === false, 'play false non lascia lock eterno');
        broken.update(0.05, {});
    } finally {
        console.warn = orig;
    }
    assert(warns.some((m) => m.includes('clip') || m.includes('nope')), 'play fallito avvisa');
    assert(broken.current === 'idle', 'when esce dopo play false');
}

{
    // Un clip senza frame non può finire: niente lock eterno, lo stato resta reagibile.
    const warns = [];
    const orig = console.warn;
    console.warn = (msg) => { warns.push(String(msg)); };
    try {
        const emptySprite = new BeeAnimatedSprite(sheet, {
            animations: {
                swing: { frames: [], fps: 10, loop: false },
                idle: { frames: [0, 1], fps: 10, loop: true }
            }
        });
        assert(emptySprite.play('swing') === false, 'play di un clip vuoto ritorna false');
        assert(emptySprite.playable === false, 'playable è false per il clip vuoto');
        const anim = new BeeAnimator(emptySprite)
            .add('swing', { clip: 'swing', loop: false, lock: true, exitTo: 'idle', initial: true })
            .add('idle', { clip: 'idle' })
            .start();
        assert(anim.locked === false, 'lock non applicato su clip senza frame');
        for (let i = 0; i < 10; i++) anim.update(0.1, {});
        assert(anim.current === 'idle', 'esce dallo stato con clip vuoto: ' + anim.current);
        assert(anim.locked === false, 'resta sbloccato');
    } finally {
        console.warn = orig;
    }
    assert(warns.some((m) => m.includes('lock')), 'avvisa che il lock non è applicato');
}

{
    // loop:true + lock:true non può mai sbloccarsi: il lock nasce morto.
    const warns = [];
    const orig = console.warn;
    console.warn = (msg) => { warns.push(String(msg)); };
    try {
        const loopSprite = new BeeAnimatedSprite(sheet, {
            animations: {
                spin: { frames: [0, 1], fps: 10, loop: true },
                idle: { frames: [2, 3], fps: 10, loop: true }
            }
        });
        const anim = new BeeAnimator(loopSprite)
            .add('spin', { clip: 'spin', loop: true, lock: true, initial: true })
            .add('idle', { clip: 'idle' })
            .when('*', 'idle', () => true)
            .start();
        assert(anim.locked === false, 'loop+lock non tiene un lock eterno');
        anim.update(0.1, {});
        assert(anim.current === 'idle', 'lo stato loop+lock è interrompibile');
    } finally {
        console.warn = orig;
    }
    assert(warns.some((m) => m.includes('loop')), 'avvisa del conflitto loop+lock esplicito');
}

{
    // loop omesso (default true) + lock: niente warning, ma il lock resta comunque sicuro.
    const warns = [];
    const orig = console.warn;
    console.warn = (msg) => { warns.push(String(msg)); };
    try {
        const implicitSprite = new BeeAnimatedSprite(sheet, {
            animations: {
                guard: { frames: [0, 1], fps: 10 },
                idle: { frames: [2, 3], fps: 10, loop: true }
            }
        });
        const anim = new BeeAnimator(implicitSprite)
            .add('guard', { clip: 'guard', lock: true, initial: true })
            .add('idle', { clip: 'idle' })
            .when('*', 'idle', () => true)
            .start();
        assert(anim.locked === false, 'lock di default su clip in loop non tiene');
        anim.update(0.1, {});
        assert(anim.current === 'idle', 'stato con lock su loop di default interrompibile');
    } finally {
        console.warn = orig;
    }
    assert(warns.length === 0, 'nessun warning per il loop di default: ' + warns.length);
}

{
    // onComplete può cambiare stato: il resto dell'update non deve ripristinare quello vecchio.
    let hits = 0;
    const reentrantSprite = {
        finished: false,
        play() { this.finished = false; return true; },
        update() {}
    };
    const anim = new BeeAnimator(reentrantSprite)
        .add('attack', {
            clip: 'attack', loop: false, lock: true, exitTo: 'idle', initial: true,
            onComplete: (a) => { hits += 1; a.set('hurt', { force: true }); }
        })
        .add('hurt', { clip: 'hurt', priority: 20 })
        .add('idle', { clip: 'idle' })
        .start();
    reentrantSprite.finished = true;
    anim.update(0.1, {});
    assert(anim.current === 'hurt', 'la transizione in onComplete resta valida: ' + anim.current);
    assert(hits === 1, 'onComplete una sola volta: ' + hits);
    anim.update(0.1, {});
    anim.update(0.1, {});
    assert(hits === 1, 'onComplete non si ripete nei frame successivi');
}

{
    // Passi di tempo anomali non riavvolgono né avvelenano i timer.
    const dtSprite = new BeeAnimatedSprite(sheet, {
        animations: { idle: { frames: [0, 1, 2, 3], fps: 10, loop: true } }
    });
    const anim = new BeeAnimator(dtSprite).add('idle', { clip: 'idle', initial: true }).start();
    anim.update(Infinity, {});
    assert(Number.isFinite(anim.timeInState), 'Infinity non entra in timeInState');
    anim.update(NaN, {});
    assert(Number.isFinite(anim.timeInState) && anim.timeInState === 0, 'NaN vale 0');
    anim.update(-3, {});
    assert(anim.timeInState === 0, 'dt negativo non riavvolge');
    anim.update(0.1, {});
    assert(anim.timeInState === 0.1, 'timer riprende normalmente');
    assert(dtSprite.timer >= 0 && Number.isFinite(dtSprite.timer), 'timer sprite sano');
}

{
    // One-shot bloccato senza exitTo: la coda viene comunque rispettata a clip finito.
    const qSprite = new BeeAnimatedSprite(sheet, {
        animations: {
            attack: { frames: [4, 5], fps: 10, loop: false },
            run: { frames: [2, 3], fps: 10, loop: true }
        }
    });
    const anim = new BeeAnimator(qSprite)
        .add('attack', { clip: 'attack', loop: false, lock: true, priority: 10, initial: true })
        .add('run', { clip: 'run', priority: 1 })
        .start();
    anim.set('run');
    assert(anim.queued === 'run', 'run accodato durante il lock');
    for (let i = 0; i < 10; i++) anim.update(0.1, {});
    assert(anim.current === 'run', 'la coda viene eseguita a fine clip: ' + anim.current);
    assert(anim.queued === null, 'coda consumata una volta');
}

{
    // Migliaia di alternanze rapide non accumulano stato: code e completation restano monotone.
    const stressSprite = new BeeAnimatedSprite(sheet, {
        animations: {
            a: { frames: [0, 1], fps: 10, loop: false },
            b: { frames: [2, 3], fps: 10, loop: true }
        }
    });
    const anim = new BeeAnimator(stressSprite)
        .add('a', { clip: 'a', loop: false, lock: true, priority: 10, exitTo: 'b', initial: true })
        .add('b', { clip: 'b' })
        .start();
    for (let i = 0; i < 50000; i++) {
        anim.set('a');
        anim.update(0.1, {});
    }
    assert(anim.queued === null || typeof anim.queued === 'string', 'coda sempre un singolo slot');
    assert(Number.isFinite(anim.timeInState), 'timeInState resta finito');
    assert(anim.current === 'a' || anim.current === 'b', 'animator ancora funzionante');
}

console.log('BeeAnimator tests ok');
