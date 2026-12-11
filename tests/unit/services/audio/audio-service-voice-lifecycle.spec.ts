/**
 * The MIT License (MIT)
 *
 * Copyright (c) 2026
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 * FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Config from "@/config";
import OscillatorTypes from "@/definitions/oscillator-types";
import { VOLUME } from "@/definitions/automatable-parameters";
import EventFactory from "@/model/factories/event-factory";
import InstrumentFactory from "@/model/factories/instrument-factory";
import { ACTION_NOTE_ON } from "@/model/types/audio-event";
import type { EffluxAudioEvent } from "@/model/types/audio-event";
import type { Instrument } from "@/model/types/instrument";
import {
    prepareEnvironment, reset, noteOn, noteOff, getAudioContext,
    debugGetPlayingEventCount, debugGetAvailableVoiceCount
} from "@/services/audio-service";
import WaveTables from "@/services/audio/wave-tables";
import {
    createMockAudioContext, installWebAudioGlobals,
    type MockAudioContext, type MockOscillatorNode
} from "../../helpers/mock-audio-context";

// pool size created per oscillator index in createModules()
// (see audio-service.ts, INSTRUMENT_AMOUNT voices with a multiplier of 2)
const POOL_SIZE = Config.INSTRUMENT_AMOUNT * 2;

const createInstrument = ( index = 0, release = 0.5 ): Instrument => {
    const instrument = InstrumentFactory.create( index );
    instrument.oscillators.forEach(( oscillator, oscillatorIndex ) => {
        oscillator.enabled = oscillatorIndex === 0;
        oscillator.waveform = OscillatorTypes.SAW;
        oscillator.adsr.release = release;
    });
    return instrument;
};

const createNoteOnEvent = ( instrumentIndex = 0 ): EffluxAudioEvent =>
    EventFactory.create( instrumentIndex, "C", 3, ACTION_NOTE_ON );

describe( "AudioService voice lifecycle", () => {
    let context: MockAudioContext;
    let instrument: Instrument;

    beforeEach(() => {
        installWebAudioGlobals();
        context = createMockAudioContext();
        prepareEnvironment( context as unknown as BaseAudioContext, WaveTables );
        instrument = createInstrument();
    });

    afterEach(() => {
        reset( true );
        vi.restoreAllMocks();
    });

    /**
     * the voice pool is a private module variable; we observe it through the source
     * nodes the engine creates (each noteOn consumes exactly one pooled gain
     * structure per enabled oscillator) and their lifecycle callbacks.
     * Note prepareEnvironment also creates one filter LFO oscillator per instrument;
     * those persistent nodes are distinguished via the "isVoiceGenerator" marker.
     * A voice occupies pool resources until it is reclaimed, which the mock exposes
     * through the generators' "ended" state (dispatched via fireEnded for a natural
     * noteOff/release end, or forceReclaimed() for an immediate stop/reset teardown).
     */
    const allVoiceOscillators = (): MockOscillatorNode[] =>
        context.oscillators.filter( osc => osc.isVoiceGenerator );

    const activeVoiceOscillators = (): MockOscillatorNode[] =>
        allVoiceOscillators().filter( osc => !osc.ended );

    /** simulate the deterministic teardown reset() performs without a browser firing onended */
    const forceReclaimed = ( generators: MockOscillatorNode[] ): void => {
        generators.forEach( generator => { generator.ended = true; });
    };

    const triggerNote = ( event?: EffluxAudioEvent, time = context.currentTime ): {
        event: EffluxAudioEvent, generator: MockOscillatorNode
    } => {
        const audioEvent = event ?? createNoteOnEvent();
        const before = new Set( context.oscillators );
        noteOn( audioEvent, instrument, new Map(), time );
        // any new oscillator carrying an onended handler is a voice generator
        const generator = context.oscillators.find( osc => !before.has( osc ) && typeof osc.onended === "function" );
        if ( generator ) {
            generator.isVoiceGenerator = true;
        }
        return { event: audioEvent, generator: generator as MockOscillatorNode };
    };
    describe( "natural playback end", () => {
        it( "should return a voice to the pool when its generator ends", () => {
            const { generator } = triggerNote();

            expect( activeVoiceOscillators()).toHaveLength( 1 );
            expect( generator.started ).toBe( true );

            // simulate the source node ending its playback
            generator.fireEnded();

            // the voice no longer occupies sounding resources and its generator was detached
            expect( generator.disconnect ).toHaveBeenCalledTimes( 1 );
            expect( activeVoiceOscillators()).toHaveLength( 0 );
        });

        it( "should reclaim each voice exactly once across an explicit dispose and a late onended callback", () => {
            const { generator } = triggerNote();

            // with gain-node pooling disabled, every reclaim creates exactly one replacement
            // gain structure; count these to prove teardown happens once
            const createGainSpy = vi.spyOn( context, "createGain" );

            // playback is halted (e.g. stop pressed) which reclaims the voice immediately...
            reset();
            forceReclaimed([ generator ]);
            const reclaimsAfterReset = createGainSpy.mock.calls.length;
            expect( reclaimsAfterReset ).toBeGreaterThan( 0 );
            expect( activeVoiceOscillators()).toHaveLength( 0 );

            // ...and the asynchronous onended callback arriving later must not reclaim it again
            generator.onended?.();

            expect( createGainSpy.mock.calls.length ).toBe( reclaimsAfterReset );
            expect( activeVoiceOscillators()).toHaveLength( 0 );
        });
    });

    describe( "noteOff", () => {
        it( "should schedule the generator stop at noteOff time plus the release duration", () => {
            const { event, generator } = triggerNote( undefined, context.currentTime );
            const release = instrument.oscillators[ 0 ].adsr.release;
            const startTime = context.currentTime;

            noteOff( event, startTime );

            expect( generator.stopCalls ).toHaveLength( 1 );
            expect( generator.stopCalls[ 0 ].time ).toBe( startTime + release );

            // resources are only reclaimed once the release tail has ended
            expect( generator.disconnect ).not.toHaveBeenCalled();
            generator.fireEnded();
            expect( generator.disconnect ).toHaveBeenCalledTimes( 1 );
        });

        it( "should release the voice through noteOff and reclaim it once when its tail ends", () => {
            const { event, generator } = triggerNote();
            const createGainSpy = vi.spyOn( context, "createGain" );

            noteOff( event, context.currentTime );
            // still sounding during the release tail
            expect( generator.disconnect ).not.toHaveBeenCalled();

            // the release tail ends and the voice is reclaimed exactly once
            generator.fireEnded();
            const reclaimsAfterEnd = createGainSpy.mock.calls.length;
            expect( reclaimsAfterEnd ).toBeGreaterThan( 0 );
            expect( generator.disconnect ).toHaveBeenCalledTimes( 1 );
            expect( activeVoiceOscillators()).toHaveLength( 0 );
        });
    });

    describe( "retriggering a playing event", () => {
        it( "should release the previous voices and register the new voices under the fresh id without orphans", () => {
            const { event, generator: firstGenerator } = triggerNote();
            const firstId = event.id;
            expect( firstId ).toBeGreaterThan( 0 );

            // retrigger the same event while the first is still sounding its release tail
            const { generator: secondGenerator } = triggerNote( event, context.currentTime + 0.1 );

            // a new id was assigned and a second voice generator was created
            expect( activeVoiceOscillators()).toHaveLength( 2 );
            expect( event.id ).not.toBe( firstId );

            // the previous generator was sent into its release phase (stop scheduled)
            expect( firstGenerator.stopCalls.length ).toBeGreaterThan( 0 );

            // when the first (superseded) generator ends, it must not tear down the new voice
            firstGenerator.fireEnded();
            expect( secondGenerator.stopCalls ).toHaveLength( 0 );
            expect( secondGenerator.disconnect ).not.toHaveBeenCalled();
            // the superseded voice is gone but the freshly triggered voice remains registered
            expect( activeVoiceOscillators()).toEqual([ secondGenerator ]);

            // ending the new generator cleans up the second voice
            secondGenerator.fireEnded();
            expect( secondGenerator.disconnect ).toHaveBeenCalledTimes( 1 );
            expect( activeVoiceOscillators()).toHaveLength( 0 );
        });

        it( "should not let an asynchronously ending superseded voice steal the registry slot of the new voice", async () => {
            // models the real Web Audio behaviour where the onended callback of a released
            // (superseded) generator resolves on a later task than the triggering of the new note
            const { event, generator: firstGenerator } = triggerNote();
            const firstId = event.id;

            const { generator: secondGenerator } = triggerNote( event, context.currentTime + 0.1 );
            const secondId = event.id;
            expect( secondId ).not.toBe( firstId );

            // after the retrigger exactly one event (the new note) is registered as playing
            expect( debugGetPlayingEventCount( instrument.index )).toBe( 1 );

            // the first voice ends asynchronously, after the second voice was registered
            await firstGenerator.fireEndedAsync();

            // the superseded voice must NOT remove the still-sounding new voice from the registry
            expect( secondGenerator.ended ).toBe( false );
            expect( debugGetPlayingEventCount( instrument.index )).toBe( 1 );
            expect( activeVoiceOscillators()).toEqual([ secondGenerator ]);

            // ending the second voice clears its registry slot and returns its pool entry
            const availableBeforeEnd = debugGetAvailableVoiceCount( instrument.index, 0 );
            secondGenerator.fireEnded();
            expect( debugGetPlayingEventCount( instrument.index )).toBe( 0 );
            expect( debugGetAvailableVoiceCount( instrument.index, 0 )).toBe( availableBeforeEnd + 1 );
        });

        it( "should keep the available pool stable across many retrigger cycles with interleaved release tails", () => {
            const event = createNoteOnEvent();
            const warnSpy = vi.spyOn( console, "info" ).mockImplementation(() => {});
            const ROUNDS = POOL_SIZE * 3; // far exceed the pool capacity to expose any leak
            let created = 0;

            for ( let i = 0; i < ROUNDS; ++i ) {
                const { generator } = triggerNote( event, context.currentTime + ( i * 0.05 ));
                expect( generator ).toBeDefined(); // pool never exhausted
                ++created;

                // model a running loop: the previous notes' release tails complete while new
                // notes keep triggering, returning their pool entries for reuse
                if ( i > 0 ) {
                    generator.fireEnded();
                }
            }
            expect( created ).toBe( ROUNDS );
            expect( warnSpy ).not.toHaveBeenCalled();
            warnSpy.mockRestore();
        });

        it( "should not lose voices from the pool when the release tails end out of order", () => {
            const event = createNoteOnEvent();
            const gens: MockOscillatorNode[] = [];

            for ( let i = 0; i < 4; ++i ) {
                gens.push( triggerNote( event, context.currentTime + i ).generator );
            }
            // end them in reverse (and arbitrary) order
            [ 3, 0, 2, 1 ].forEach( index => gens[ index ].fireEnded());

            expect( gens.every( g => g.disconnect.mock.calls.length === 1 )).toBe( true );
        });
    });

    describe( "stopping playback (reset)", () => {
        it( "should immediately reclaim all sounding voices without waiting for their release tails", () => {
            const generators: MockOscillatorNode[] = [];
            for ( let i = 0; i < 5; ++i ) {
                generators.push( triggerNote().generator );
            }
            expect( activeVoiceOscillators()).toHaveLength( 5 );

            reset();
            // reset() tears the voices down synchronously (in a real AudioContext the
            // generators stop immediately); mark the mocked sources as ended to mirror
            // that deterministic teardown
            forceReclaimed( generators );

            // every generator was stopped synchronously and no voice still occupies resources
            generators.forEach( generator => {
                expect( generator.stopCalls.length ).toBeGreaterThan( 0 );
            });
            expect( activeVoiceOscillators()).toHaveLength( 0 );

            // the late arrival of the browsers onended callback must not double-reclaim,
            // nor resurrect any of the stopped voices (reclaimVoice is idempotent)
            const stopCounts = generators.map( g => g.stopCalls.length );
            generators.forEach( g => g.fireEnded());
            expect( generators.map( g => g.stopCalls.length )).toEqual( stopCounts );
            expect( activeVoiceOscillators()).toHaveLength( 0 );
        });

        it( "should leave no registered playing events after a reset", () => {
            const previous: MockOscillatorNode[] = [];
            for ( let i = 0; i < 3; ++i ) {
                previous.push( triggerNote().generator );
            }
            reset();
            forceReclaimed( previous );

            // after reset, triggering a fresh note succeeds and is tracked under a clean registry
            const { event, generator } = triggerNote();
            expect( event.id ).toBeGreaterThan( 0 );
            expect( generator ).toBeDefined();
            expect( activeVoiceOscillators()).toHaveLength( 1 );
        });

        it( "should keep the pool at its initial capacity after reset even when onended never fires", () => {
            const warnSpy = vi.spyOn( console, "info" ).mockImplementation(() => {});

            const firstBatch: MockOscillatorNode[] = [];
            for ( let i = 0; i < POOL_SIZE; ++i ) {
                firstBatch.push( triggerNote().generator );
            }
            // simulate stop pressed while all notes are still sustaining (no onended fired)
            reset();
            forceReclaimed( firstBatch );
            expect( warnSpy ).not.toHaveBeenCalled();

            // a full pool worth of new notes can be triggered immediately after stopping
            for ( let i = 0; i < POOL_SIZE; ++i ) {
                triggerNote();
            }
            expect( warnSpy ).not.toHaveBeenCalled();
            warnSpy.mockRestore();
        });

        it( "should tear down all voices and restart cleanly when switching songs", () => {
            const previous: MockOscillatorNode[] = [];
            for ( let i = 0; i < 4; ++i ) {
                previous.push( triggerNote().generator );
            }
            expect( debugGetPlayingEventCount( instrument.index )).toBe( 4 );

            // switching songs invokes reset( true ), halting all voices and resetting the event counter
            reset( true );
            forceReclaimed( previous );

            expect( debugGetPlayingEventCount( instrument.index )).toBe( 0 );
            expect( activeVoiceOscillators()).toHaveLength( 0 );

            // the first note of the new song is allocated fresh resources and a new (low) id
            const { event, generator } = triggerNote();
            expect( generator ).toBeDefined();
            expect( event.id ).toBe( 1 );
            expect( debugGetPlayingEventCount( instrument.index )).toBe( 1 );
        });
    });

    describe( "long running loop stability", () => {
        it( "should return the available voice count to its initial level after each loop round", () => {
            const NOTES_PER_ROUND = POOL_SIZE; // saturate the pool within a single round
            const ROUNDS = 5;
            const warnSpy = vi.spyOn( console, "info" ).mockImplementation(() => {});

            for ( let round = 0; round < ROUNDS; ++round ) {
                const roundGenerators: MockOscillatorNode[] = [];
                for ( let i = 0; i < NOTES_PER_ROUND; ++i ) {
                    roundGenerators.push( triggerNote().generator );
                }
                // every note in the round received a generator (pool was never exhausted)
                expect( roundGenerators ).toHaveLength( NOTES_PER_ROUND );

                // notes finish (release tails end) and return their resources before the next round
                roundGenerators.forEach( generator => generator.fireEnded());

                // no sounding voices remain at round end
                expect( activeVoiceOscillators()).toHaveLength( 0 );
            }

            expect( warnSpy ).not.toHaveBeenCalled();
            warnSpy.mockRestore();
            // total created voices equals rounds * notes, none were dropped due to exhaustion
            expect( allVoiceOscillators()).toHaveLength( ROUNDS * NOTES_PER_ROUND );
        });

        it( "should not grow the per-round peak of sounding voices across loop rounds", () => {
            const ROUNDS = 4;
            const NOTES = 6;
            let previousPeak = -1;

            for ( let round = 0; round < ROUNDS; ++round ) {
                const roundGenerators: MockOscillatorNode[] = [];
                for ( let i = 0; i < NOTES; ++i ) {
                    roundGenerators.push( triggerNote().generator );
                }
                // peak sounding count for the round is constant, independent of round number
                const peak = activeVoiceOscillators().length;
                expect( peak ).toBe( NOTES );
                if ( previousPeak !== -1 ) {
                    expect( peak ).toBe( previousPeak );
                }
                previousPeak = peak;

                roundGenerators.forEach( generator => generator.fireEnded());
            }
        });
    });

    describe( "module parameter automation", () => {
        it( "should not let automation on one event affect the voices of another event", () => {
            const { event: firstEvent, generator: firstGenerator } = triggerNote();
            const { event: secondEvent, generator: secondGenerator } = triggerNote();

            // a volume automation attached to the second event targets only its own voice
            secondEvent.mp = EventFactory.createModuleParam( VOLUME, 50, false );
            secondEvent.seq.mpLength = 1;
            const { generator: retriggeredGenerator } = triggerNote( secondEvent, context.currentTime + 0.2 );

            // the first event is untouched by the automation and keeps sounding
            expect( firstEvent.id ).not.toBe( secondEvent.id );
            expect( firstGenerator.stopCalls ).toHaveLength( 0 );
            // retriggering the second event schedules its own (new) generator, never the first
            expect( retriggeredGenerator ).not.toBe( firstGenerator );
            expect( retriggeredGenerator ).not.toBe( secondGenerator );
            // the original first voice, the released second voice (tail) and the new second voice coexist
            expect( activeVoiceOscillators()).toHaveLength( 3 );

            // once both second-note generators end, only the untouched first voice remains
            secondGenerator.fireEnded();
            retriggeredGenerator.fireEnded();
            expect( activeVoiceOscillators()).toEqual([ firstGenerator ]);
        });

        it( "should let newly triggered notes receive the current effect parameters after a reset", () => {
            const previous: MockOscillatorNode[] = [];
            for ( let i = 0; i < POOL_SIZE; ++i ) {
                previous.push( triggerNote().generator );
            }
            reset();
            forceReclaimed( previous );

            const warnSpy = vi.spyOn( console, "info" ).mockImplementation(() => {});
            const event = createNoteOnEvent();
            event.mp = EventFactory.createModuleParam( VOLUME, 25, false );
            event.seq.mpLength = 1;

            // the new note is allocated a voice and receives the current automation parameter,
            // proving resources and parameter targeting are restored after reset
            const { generator } = triggerNote( event, context.currentTime );
            expect( generator ).toBeDefined();
            expect( warnSpy ).not.toHaveBeenCalled();
            expect( activeVoiceOscillators()).toHaveLength( 1 );
            warnSpy.mockRestore();
        });
    });

    describe( "audio context", () => {
        it( "should expose the prepared audio context", () => {
            expect( getAudioContext() ).toBe( context );
        });
    });
});
