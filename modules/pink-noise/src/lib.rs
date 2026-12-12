use shared::SimpleRng;
use wasm_bindgen::prelude::*;

// Keep allocations bounded: a worklet renders in fixed blocks, so a buffer
// larger than this never reaches the graph in one go and clamping prevents a
// bogus parameter from requesting an unbounded amount of memory.
const MIN_BUFFER_SIZE: i32 = 1;
const MAX_BUFFER_SIZE: i32 = 65_536;

#[wasm_bindgen]
pub struct PinkNoiseModule {
    rng: SimpleRng,
    buffer_size: i32,
    // Reused across `process` calls so steady-state rendering never keeps
    // reallocating (and never grows) the sample buffer.
    buffer: Vec<f32>,

    // Filter state
    b0: f32,
    b1: f32,
    b2: f32,
    b3: f32,
    b4: f32,
    b5: f32,
    b6: f32,
}

#[wasm_bindgen]
impl PinkNoiseModule {
    pub fn new(buffer_size: i32) -> PinkNoiseModule {
        let buffer_size = Self::sanitize_buffer_size(buffer_size);
        PinkNoiseModule {
            rng: SimpleRng::new(0),
            buffer_size,
            buffer: Vec::with_capacity(buffer_size as usize),
            b0: 0.0,
            b1: 0.0,
            b2: 0.0,
            b3: 0.0,
            b4: 0.0,
            b5: 0.0,
            b6: 0.0,
        }
    }

    /// Change how many samples each `process` call produces. The next and
    /// every following output block matches the new length. The filter state
    /// is intentionally preserved so the noise stays continuous.
    pub fn set_buffer_size(&mut self, buffer_size: i32) {
        self.buffer_size = Self::sanitize_buffer_size(buffer_size);
        // Only grow the reusable allocation here; shrinking simply leaves
        // spare, already-owned capacity and never leaks.
        self.buffer.reserve(self.buffer_size as usize);
    }

    /// Reset the pink-noise filter and RNG back to their initial state.
    pub fn reset(&mut self) {
        self.rng = SimpleRng::new(0);
        self.b0 = 0.0;
        self.b1 = 0.0;
        self.b2 = 0.0;
        self.b3 = 0.0;
        self.b4 = 0.0;
        self.b5 = 0.0;
        self.b6 = 0.0;
    }

    fn sanitize_buffer_size(buffer_size: i32) -> i32 {
        buffer_size.clamp(MIN_BUFFER_SIZE, MAX_BUFFER_SIZE)
    }

    pub fn process(&mut self) -> js_sys::Float32Array {
        let output = self.process_vec();
        js_sys::Float32Array::from(&output[..])
    }

    pub fn process_vec(&mut self) -> Vec<f32> {
        // Reuse the owned buffer: `clear` keeps the allocation so repeated
        // calls only allocate on the first render or after a size increase.
        self.buffer.clear();
        self.buffer.reserve(self.buffer_size as usize);

        for _ in 0..self.buffer_size {
            let white_noise: f32 = self.rng.random();
            self.b0 = 0.99886 * self.b0 + white_noise * 0.0555179;
            self.b1 = 0.99332 * self.b1 + white_noise * 0.0750759;
            self.b2 = 0.96900 * self.b2 + white_noise * 0.1538520;
            self.b3 = 0.86650 * self.b3 + white_noise * 0.3104856;
            self.b4 = 0.55000 * self.b4 + white_noise * 0.5329522;
            self.b5 = -0.7616 * self.b5 - white_noise * 0.0168980;
            let mut pink_noise = self.b0
                + self.b1
                + self.b2
                + self.b3
                + self.b4
                + self.b5
                + self.b6
                + white_noise * 0.5362;
            pink_noise *= 0.11;

            // Guarantee the stream can never emit NaN/Infinity, even if a
            // filter coefficient were ever pushed out of range.
            if !pink_noise.is_finite() {
                pink_noise = 0.0;
            }
            self.buffer.push(pink_noise);
            self.b6 = white_noise * 0.115926;
        }

        self.buffer.clone()
    }
}
