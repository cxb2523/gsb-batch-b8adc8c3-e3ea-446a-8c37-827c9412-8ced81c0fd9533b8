use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct MoogModule {
    cutoff: f32,
    resonance: f32,

    // Input and output
    in1: f32,
    in2: f32,
    in3: f32,
    in4: f32,
    out1: f32,
    out2: f32,
    out3: f32,
    out4: f32,
}

#[wasm_bindgen]
impl MoogModule {
    pub fn new(cutoff: f32, resonance: f32) -> MoogModule {
        MoogModule {
            cutoff: Self::sanitize_cutoff(cutoff),
            resonance: Self::sanitize_resonance(resonance),
            in1: 0.0,
            in2: 0.0,
            in3: 0.0,
            in4: 0.0,
            out1: 0.0,
            out2: 0.0,
            out3: 0.0,
            out4: 0.0,
        }
    }

    /// Update the normalized cutoff frequency for all subsequent `process`
    /// calls. The filter's internal state is preserved so the change is
    /// applied to the next rendered block without recreating the node.
    pub fn set_cutoff(&mut self, cutoff: f32) {
        self.cutoff = Self::sanitize_cutoff(cutoff);
    }

    /// Update the resonance for all subsequent `process` calls, again
    /// preserving the running filter state.
    pub fn set_resonance(&mut self, resonance: f32) {
        self.resonance = Self::sanitize_resonance(resonance);
    }

    /// Reset every pole back to zero. Useful when the same node is rewired
    /// to a new source so no previous tail rings through the new signal.
    pub fn reset(&mut self) {
        self.in1 = 0.0;
        self.in2 = 0.0;
        self.in3 = 0.0;
        self.in4 = 0.0;
        self.out1 = 0.0;
        self.out2 = 0.0;
        self.out3 = 0.0;
        self.out4 = 0.0;
    }

    fn sanitize_cutoff(cutoff: f32) -> f32 {
        if cutoff.is_finite() {
            cutoff.clamp(0.0, 1.0)
        } else {
            0.0
        }
    }

    fn sanitize_resonance(resonance: f32) -> f32 {
        // The feedback term is clamped again inside `process_vec`, but
        // bounding the stored value keeps the state predictable and finite.
        if resonance.is_finite() {
            resonance.clamp(0.0, 10.0)
        } else {
            0.0
        }
    }

    pub fn process(&mut self, samples: &js_sys::Float32Array) -> js_sys::Float32Array {
        let samples_vec: Vec<f32> = samples.to_vec();
        let output = self.process_vec(samples_vec);
        js_sys::Float32Array::from(&output[..])
    }

    pub fn process_vec(&mut self, mut samples: Vec<f32>) -> Vec<f32> {
        let f = (self.cutoff * 1.16).clamp(0.0, 0.99);
        let input_factor = 0.35013 * (f * f) * (f * f);
        let fb = (self.resonance * (1.0 - 0.15 * f * f)).clamp(0.0, 0.95);

        // Loop over samples and apply moog filter
        for sample in samples.iter_mut() {
            // Guard against a non-finite input sample corrupting every pole
            // permanently: replace it with silence for this render step.
            let input = if sample.is_finite() { *sample } else { 0.0 };

            let mut base = input;
            base -= self.out4 * fb;
            base *= input_factor;

            // Pole 1
            self.out1 = base + 0.3 * self.in1 + (1.0 - f) * self.out1;
            self.in1 = base;

            // Pole 2
            self.out2 = self.out1 + 0.3 * self.in2 + (1.0 - f) * self.out2;
            self.in2 = self.out1;

            // Pole 3
            self.out3 = self.out2 + 0.3 * self.in3 + (1.0 - f) * self.out3;
            self.in3 = self.out2;

            // Pole 4
            self.out4 = self.out3 + 0.3 * self.in4 + (1.0 - f) * self.out4;
            self.in4 = self.out3;

            // Last line of defence: if rounding ever produced a non-finite
            // pole value, re-anchor the state instead of emitting NaN forever.
            if !self.out4.is_finite() {
                self.reset();
            }

            *sample = self.out4.clamp(-1.0, 1.0);
        }

        samples
    }
}
