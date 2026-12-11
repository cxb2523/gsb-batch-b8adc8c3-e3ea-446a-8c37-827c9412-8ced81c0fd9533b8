// Loop art entry point. Every motif is a cel-shaded pixel sprite (painters in
// SpriteArt.js, SpriteMore.js and SpriteExtra.js; frame renderer and settings
// wiring in SpriteRender.js). Animation is a pure function of an angle that
// completes whole turns per cycle, so frame(0) === frame(duration) and nothing
// is born or dies at the seam.
import { SPRITE_MOTIF_GROUPS, SPRITE_MOTIF_KEYS, isSpriteMotif } from './SpriteArt.js?v=4';
import './SpriteMore.js?v=3';
import './SpriteExtra.js?v=1';
import { createSpriteModel, drawSpriteFrame } from './SpriteRender.js?v=3';

const TAU = Math.PI * 2;

// Ease-in-out with zero derivative at both cycle boundaries, so the angle at the
// last exported frame sits almost exactly on TAU (== 0) and the wrap is smooth.
export const ease = (t) => t - Math.sin(t * TAU) / TAU;

export { SPRITE_MOTIF_KEYS, isSpriteMotif };

export const LOOP_MOTIF_GROUPS = SPRITE_MOTIF_GROUPS;

// A null-prototype, frozen registry: recipe-supplied motif names can never
// resolve to inherited Object.prototype members or mutate the lookup table.
export const LOOP_MOTIFS = Object.freeze(
    Object.assign(Object.create(null), ...LOOP_MOTIF_GROUPS.map((group) => group.motifs))
);

export const DEFAULT_MOTIF = 'fxBubble';

// Each formation selects a sprite motif; the motif selector can still override
// it, and the secondary formation picks the satellite sprite of hybrid recipes.
export const FORMATION_MOTIFS = {
    burst: {
        radial: 'fxBlast', cone: 'fxFlame', axes: 'fxStar', spiral: 'fxVortex',
        collapse: 'fxVoid', eruption: 'fxGeyser', twin: 'fxPulse', spokes: 'fxSun',
        meteor: 'fxMeteor', fissure: 'fxBolt', cascade: 'fxWave', orbitBreak: 'fxShockwave',
        crescent: 'fxCrescent', ricochet: 'fxShuriken', beam: 'fxBeam', scatter: 'fxBomb'
    },
    barrier: {
        orbit: 'fxRing', polygon: 'fxShield', broken: 'fxRune', satellites: 'fxBubbles',
        braid: 'fxCore', diamondField: 'fxGem', shell: 'fxBubble', compass: 'fxPentagram',
        wall: 'fxCrystals', cage: 'fxLantern', prism: 'fxFrost', gates: 'fxPortal',
        swarm: 'fxTesla', hourglass: 'fxHourglass', cells: 'fxGear', arcArray: 'fxWing'
    },
    aura: {
        halo: 'fxHealCross', fountain: 'fxDrop', spiral: 'fxGalaxy', petals: 'fxLotus',
        rain: 'fxStorm', constellation: 'fxMoon', helix: 'fxTornado', tide: 'fxSlime',
        mist: 'fxGhost', pillars: 'fxIcicles', orbitLanes: 'fxPlanet', wavefront: 'fxWind',
        leafVortex: 'fxButterfly', pulseGrid: 'fxHeart', comets: 'fxEye', swarm: 'fxSpore'
    }
};

const motifOrDefault = (motif) => (Object.hasOwn(LOOP_MOTIFS, motif) ? motif : DEFAULT_MOTIF);

const secondaryMotifOf = (recipe, motif) => {
    if (!recipe.hybrid) return null;
    const candidate = FORMATION_MOTIFS[recipe.family]?.[recipe.secondaryFormation];
    if (candidate && candidate !== motif && Object.hasOwn(LOOP_MOTIFS, candidate)) return candidate;
    // Fall back to a deterministic different motif.
    const keys = Object.keys(LOOP_MOTIFS);
    return keys[((recipe.seed >>> 0) + keys.indexOf(motif) + 7) % keys.length];
};

export const createLoopArtModel = (recipe) => {
    const motif = motifOrDefault(recipe.motif);
    const sprite = createSpriteModel(recipe, motif, { secondaryMotif: secondaryMotifOf(recipe, motif) });
    // The sprite's loose particles are what the UI reports as particles.
    return { recipe, sprite, motes: sprite.particles };
};

// Temporal styles reshape the loop angle; each mapping is periodic with zero
// slope at the cycle boundary, so the wrap stays seamless.
const STAIRS = 4;
const temporalFrame = (style, phase) => {
    const t = ease(phase);
    switch (style) {
        case 'staggered':
            return { angle: (t - Math.sin(t * TAU * STAIRS) / (TAU * STAIRS)) * TAU };
        case 'double-pulse':
            return { angle: t * TAU * 2 };
        case 'slow-build': {
            const angle = ease(t) * TAU;
            return { angle, glowBoost: 0.78 + 0.4 * (0.5 - 0.5 * Math.cos(angle)) };
        }
        case 'echo':
            return { angle: t * TAU, echo: 0.55 };
        default:
            return { angle: t * TAU };
    }
};

export const drawLoopArt = (context, model, time) => {
    const { recipe } = model;
    const phase = ((time / recipe.duration) % 1 + 1) % 1;
    const { angle, echo = 0, glowBoost = 1 } = temporalFrame(recipe.temporalStyle, phase);
    drawSpriteFrame(context, model.sprite, angle, { echo, glowBoost });
    context.globalAlpha = 1;
};
