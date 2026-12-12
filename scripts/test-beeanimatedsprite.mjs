import { BeeAnimatedSprite } from '../src/graphics/BeeAnimatedSprite.js';
import { BeeAnimator } from '../src/graphics/BeeAnimator.js';
import { BeeEntity } from '../src/core/BeeEntity.js';

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

const sheet = {
    frameWidth: 8,
    frameHeight: 8,
    drawFrame() {}
};

function makeSprite() {
    return new BeeAnimatedSprite(sheet, {
        animations: {
            idle: { frames: [0, 1, 2, 3, 4], fps: 10, loop: true },
            slash: { frames: [10, 11, 12], fps: 10, loop: false },
            empty: { frames: [], fps: 10, loop: true }
        }
    });
}

{
    const sprite = makeSprite();
    sprite.play('slash');
    for (let i = 0; i < 20; i++) sprite.update(0.1);
    assert(sprite.currentFrameIndex === 2, 'one-shot si ferma sull’ultimo frame');
    assert(sprite.finished === true, 'finished true');
    const idx = sprite.currentFrameIndex;
    sprite.update(1);
    assert(sprite.currentFrameIndex === idx && sprite.finished === true, 'one-shot finito non avanza');
}

{
    const sprite = makeSprite();
    sprite.play('idle');
    sprite.update(10);
    assert(sprite.currentFrameIndex === 1, `dt enorme: un frame per tick, ottenuto ${sprite.currentFrameIndex}`);
}

{
    const sprite = makeSprite();
    sprite.draw(null, 0, 0);
    sprite.play('empty');
    sprite.draw({
        save() { throw new Error('non deve arrivare a save se non ci sono frame'); },
        restore() {}
    }, 0, 0);
}

{
    const sprite = makeSprite();
    sprite.play('idle');
    const warns = [];
    const orig = console.warn;
    console.warn = (msg) => { warns.push(String(msg)); };
    let result;
    try {
        result = sprite.play('nope');
    } finally {
        console.warn = orig;
    }
    assert(result === false, 'play nome sbagliato ritorna false');
    assert(warns.some((m) => m.includes('nope')), 'play nome sbagliato avvisa');
    assert(sprite.clip === 'idle', 'clip invariato');
}

{
    const sprite = makeSprite();
    const actor = new BeeEntity(0, 0, 16, 16);
    actor.sprite = sprite;
    sprite.play('idle');
    actor.update(0.1, null, null);
    assert(sprite.currentFrameIndex === 1, 'senza animator BeeEntity ticka lo sprite');
}

{
    const sprite = new BeeAnimatedSprite(sheet, {
        animations: { poke: { frames: [0, 1, 2], fps: 10, loop: true } }
    });
    const animator = new BeeAnimator(sprite)
        .add('poke', { clip: 'poke', loop: false, initial: true })
        .start();
    for (let i = 0; i < 20; i++) animator.update(0.1, {});
    assert(sprite.finished === true, 'Animator passa loop:false allo sprite');
    assert(sprite.currentFrameIndex === 2, 'si ferma sull’ultimo anche se il clip sprite era loop');
}

{
    // playable distingue i clip che possono davvero avanzare da quelli vuoti/mancanti.
    const sprite = makeSprite();
    assert(sprite.playable === true, 'idle è riproducibile');
    assert(sprite.play('empty') === false, 'play sul clip vuoto ritorna false');
    assert(sprite.playable === false, 'il clip vuoto non è riproducibile');
    assert(sprite.finished === false, 'un clip vuoto non risulta finito');
    assert(sprite.play('idle') === true && sprite.playable === true, 'si torna a un clip valido');
    assert(sprite.play('nope') === false, 'clip mancante ritorna false');
    assert(sprite.clip === 'idle' && sprite.playable === true, 'play fallito non cambia clip');
}

{
    // Passi di tempo anomali: non riavvolgono, non mandano il timer a NaN/Infinity.
    const sprite = makeSprite();
    sprite.play('idle');
    sprite.update(0.15); // frame 1, timer 0.05
    const frame = sprite.currentFrameIndex;
    sprite.update(-5);
    assert(sprite.currentFrameIndex === frame, 'dt negativo non riavvolge i frame');
    assert(sprite.timer >= 0, 'timer resta non negativo');
    sprite.update(Infinity);
    assert(Number.isFinite(sprite.timer), 'Infinity non avvelena il timer');
    assert(sprite.currentFrameIndex <= frame + 1, 'dt infinito fa avanzare al massimo un frame');
    sprite.update(NaN);
    assert(Number.isFinite(sprite.timer), 'NaN non avvelena il timer');
    sprite.update(0);
    const frozen = sprite.currentFrameIndex;
    sprite.update(0);
    assert(sprite.currentFrameIndex === frozen, 'dt 0 congela il clip');
}

{
    // Un clip vuoto non avanza mai e non finisce, neanche con dt grandi ripetuti.
    const sprite = makeSprite();
    sprite.play('empty');
    for (let i = 0; i < 20; i++) sprite.update(1);
    assert(sprite.finished === false, 'clip vuoto non finisce mai');
    assert(sprite.currentFrameIndex === 0, 'clip vuoto resta sul frame 0');
}

console.log('BeeAnimatedSprite tests ok');
