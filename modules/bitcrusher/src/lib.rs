use wasm_bindgen::prelude::*;

// Bit depth is clamped to this range. `step = 0.5^bits` underflows to zero
// (which would make every sample NaN) once bits gets large, and 32 bits is
// already well beyond the resolution of f32 audio anyway.
const MIN_BITS: usize = 1;
const MAX_BITS: usize = 32;

#[wasm_bindgen]
pub struct BitcrusherModule {
    bits: usize,
    phaser: f32,
    last: f32,
}

#[wasm_bindgen]
impl BitcrusherModule {
    pub fn new(bits: usize) -> BitcrusherModule {
        BitcrusherModule {
            bits: bits.clamp(MIN_BITS, MAX_BITS),
            phaser: 0.0,
            last: 0.0,
        }
    }

    /// Update the bit depth for all subsequent `process` calls.
    ///
    /// This mutates the existing module in place so the sample-and-hold
    /// state (`phaser`/`last`) is preserved: parameter changes take effect
    /// on the very next rendered block without recreating the node.
    pub fn set_bits(&mut self, bits: usize) {
        self.bits = bits.clamp(MIN_BITS, MAX_BITS);
    }

    /// Clear the sample-and-hold state so the module can be reused for a
    /// fresh audio stream without carrying over a held sample.
    pub fn reset(&mut self) {
        self.phaser = 0.0;
        self.last = 0.0;
    }

    pub fn process(
        &mut self,
        samples: &js_sys::Float32Array,
        normfreq: f32,
    ) -> js_sys::Float32Array {
        let samples_vec: Vec<f32> = samples.to_vec();

        let output = self.process_vec(samples_vec, normfreq);

        js_sys::Float32Array::from(&output[..])
    }

    pub fn process_vec(&mut self, samples: Vec<f32>, normfreq: f32) -> Vec<f32> {
        let mut output = samples;

        let step = 0.5_f32.powf(self.bits as f32);

        // A NaN/Infinite normfreq would poison the phaser and freeze or
        // explode the effect, so fall back to "hold" instead. The clamp also
        // guarantees the phaser can never drift out of [0, 1) over a run.
        let normfreq = if normfreq.is_finite() {
            normfreq.clamp(0.0, 1.0)
        } else {
            0.0
        };

        // Loop over samples and apply bitcrusher effect
        for sample in output.iter_mut() {
            self.phaser += normfreq;
            if self.phaser >= 1.0 {
                self.phaser -= 1.0;
                self.last = step * (*sample / step + 0.5).floor();
                // A non-finite input must not leave the module stuck emitting
                // NaN for the rest of the stream.
                if !self.last.is_finite() {
                    self.last = 0.0;
                }
            }
            *sample = self.last;
        }

        output
    }
}
