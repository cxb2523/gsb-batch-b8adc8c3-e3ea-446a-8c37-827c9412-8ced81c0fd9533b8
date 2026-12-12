use clawdio_moog::MoogModule;
use test_helpers::signal::generate_sine_wave;

// A cutoff/resonance change on a running filter must affect the next block.
#[test]
fn test_setters_take_effect_immediately() {
    let input = generate_sine_wave(512);

    // Both modules start identical and process identical pre-history so they
    // carry the exact same internal pole state.
    let mut switched = MoogModule::new(0.05, 0.5);
    let mut unchanged = MoogModule::new(0.05, 0.5);
    switched.process_vec(generate_sine_wave(256));
    unchanged.process_vec(generate_sine_wave(256));

    // Only the running module changes parameters mid-stream.
    switched.set_cutoff(0.9);
    switched.set_resonance(4.0);

    let switched_output = switched.process_vec(input.clone());
    let unchanged_output = unchanged.process_vec(input);

    assert!(switched_output.iter().all(|sample| sample.is_finite()));
    // The new timbre must actually differ from the stale settings.
    assert_ne!(switched_output, unchanged_output);
}

// Rapid successive parameter changes must settle on the final values.
#[test]
fn test_last_values_win() {
    let mut module = MoogModule::new(0.1, 1.0);
    for (cutoff, resonance) in [
        (0.9f32, 9.0f32),
        (0.02, 0.2),
        (0.5, 5.0),
        (0.75, 3.5),
    ] {
        module.set_cutoff(cutoff);
        module.set_resonance(resonance);
    }

    let mut reference = MoogModule::new(0.75, 3.5);
    let input = generate_sine_wave(256);
    assert_eq!(
        module.process_vec(input.clone()),
        reference.process_vec(input)
    );
}

// Invalid (NaN/Infinity/out-of-range) parameters must never destabilize the
// filter or produce non-finite output.
#[test]
fn test_invalid_params_are_sanitized() {
    let mut module = MoogModule::new(0.5, 1.0);
    module.set_cutoff(f32::NAN);
    module.set_resonance(f32::INFINITY);
    let output = module.process_vec(generate_sine_wave(256));
    assert!(output.iter().all(|sample| sample.is_finite()));

    module.set_cutoff(50.0);
    module.set_resonance(-50.0);
    let output = module.process_vec(generate_sine_wave(256));
    assert!(output.iter().all(|sample| sample.is_finite() && sample.abs() <= 1.0));
}

// A non-finite input sample must not permanently poison the pole state.
#[test]
fn test_non_finite_input_is_contained() {
    let mut module = MoogModule::new(0.7, 3.0);
    let mut poisoned = generate_sine_wave(128);
    poisoned[64] = f32::NAN;
    poisoned[65] = f32::INFINITY;
    let output = module.process_vec(poisoned);
    assert!(output.iter().all(|sample| sample.is_finite()));

    // Subsequent clean input must render normally (no lingering NaN).
    let output = module.process_vec(generate_sine_wave(256));
    assert!(output.iter().all(|sample| sample.is_finite()));
}

// Hammer parameter changes over a long stream to guarantee no divergence.
#[test]
fn test_long_run_stability_with_churn() {
    let mut module = MoogModule::new(0.5, 2.0);
    for i in 0..500 {
        let cutoff = 0.05 + (i as f32 * 0.0017) % 0.9;
        let resonance = (i as f32 * 0.13) % 9.0;
        module.set_cutoff(cutoff);
        module.set_resonance(resonance);
        let output = module.process_vec(generate_sine_wave(128));
        assert!(output.iter().all(|sample| sample.is_finite() && sample.abs() <= 1.0));
    }
}

#[test]
fn test_reset_zeroes_state() {
    let mut module = MoogModule::new(0.7, 3.0);
    module.process_vec(generate_sine_wave(256));
    module.reset();
    let mut fresh = MoogModule::new(0.7, 3.0);

    // After reset, identical input must produce identical output to a brand
    // new module with the same parameters.
    let input = generate_sine_wave(128);
    assert_eq!(module.process_vec(input.clone()), fresh.process_vec(input));
}
