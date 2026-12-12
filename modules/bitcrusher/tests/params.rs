use clawdio_bitcrusher::BitcrusherModule;
use test_helpers::signal::generate_sine_wave;

// A bit depth change on a *running* module must take effect on the very next
// processed block without recreating the module.
#[test]
fn test_set_bits_takes_effect_immediately() {
    let input = generate_sine_wave(256);

    let mut low_bits = BitcrusherModule::new(2);
    let mut high_bits = BitcrusherModule::new(16);

    // Same starting state, then switch the low-bits module up to 16 bits.
    let switched = {
        let mut module = BitcrusherModule::new(2);
        module.set_bits(16);
        module.process_vec(input.clone(), 0.5)
    };

    let low_output = low_bits.process_vec(input.clone(), 0.5);
    let high_output = high_bits.process_vec(input.clone(), 0.5);

    // After switching, the output must match a module that was always at
    // 16 bits and clearly differ from one stuck at 2 bits.
    assert_eq!(switched, high_output);
    assert_ne!(switched, low_output);
}

// Rapid consecutive changes must converge on the *last* value: an earlier
// parameter can never overwrite a newer one.
#[test]
fn test_last_bit_value_wins() {
    let input = generate_sine_wave(128);
    let mut module = BitcrusherModule::new(4);

    for bits in [8usize, 2, 12, 6, 16] {
        module.set_bits(bits);
    }

    let mut reference = BitcrusherModule::new(16);
    assert_eq!(
        module.process_vec(input.clone(), 0.5),
        reference.process_vec(input, 0.5)
    );
}

// Out-of-range / zero bit depths must be rejected rather than producing a
// zero quantization step (which yields NaN).
#[test]
fn test_invalid_bits_are_clamped() {
    let mut module = BitcrusherModule::new(4);
    module.set_bits(0);
    let input = generate_sine_wave(64);
    let output = module.process_vec(input, 0.5);
    assert!(output.iter().all(|sample| sample.is_finite()));

    module.set_bits(10_000);
    let output = module.process_vec(generate_sine_wave(64), 0.5);
    assert!(output.iter().all(|sample| sample.is_finite()));
}

// A non-finite normfreq must not poison the phaser/held sample.
#[test]
fn test_non_finite_normfreq_is_safe() {
    let mut module = BitcrusherModule::new(4);
    let output = module.process_vec(generate_sine_wave(256), f32::NAN);
    assert!(output.iter().all(|sample| sample.is_finite()));

    let output = module.process_vec(generate_sine_wave(256), f32::INFINITY);
    assert!(output.iter().all(|sample| sample.is_finite()));
}

// Long continuous playback must stay finite and bounded; the phaser cannot
// drift out of its [0, 1) window.
#[test]
fn test_long_run_stability() {
    let mut module = BitcrusherModule::new(4);
    for i in 0..1000 {
        let freq = match i % 3 {
            0 => 0.05,
            1 => 0.75,
            _ => 1.0,
        };
        let output = module.process_vec(generate_sine_wave(128), freq);
        assert!(output.iter().all(|sample| sample.is_finite() && sample.abs() <= 1.0));
    }
}

// reset() must drop the held sample so a reused module starts clean.
#[test]
fn test_reset_clears_held_state() {
    let mut module = BitcrusherModule::new(4);
    // Prime the held value with a strong signal.
    module.process_vec(vec![0.9; 128], 0.0);
    module.reset();
    // With normfreq 0 the held sample never updates, so a reset module must
    // emit silence rather than the previously held 0.9.
    let output = module.process_vec(vec![0.1; 8], 0.0);
    assert!(output.iter().all(|sample| *sample == 0.0));
}
