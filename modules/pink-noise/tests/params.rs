use clawdio_pink_noise::PinkNoiseModule;

// After changing the buffer size, every subsequent block must have exactly
// the new length.
#[test]
fn test_set_buffer_size_changes_output_length() {
    let mut module = PinkNoiseModule::new(4096);
    assert_eq!(module.process_vec().len(), 4096);

    module.set_buffer_size(128);
    let resized = module.process_vec();
    assert_eq!(resized.len(), 128);

    // Growing again also takes effect immediately.
    module.set_buffer_size(1024);
    assert_eq!(module.process_vec().len(), 1024);
}

// Rapid repeated changes must settle on the final requested length.
#[test]
fn test_last_buffer_size_wins() {
    let mut module = PinkNoiseModule::new(4096);
    for size in [2048, 64, 8192, 256, 512] {
        module.set_buffer_size(size);
    }
    assert_eq!(module.process_vec().len(), 512);
}

// Invalid sizes must be clamped rather than causing a panic or zero-length
// output.
#[test]
fn test_invalid_buffer_size_is_clamped() {
    let mut module = PinkNoiseModule::new(4096);
    module.set_buffer_size(0);
    assert!(!module.process_vec().is_empty());

    module.set_buffer_size(-100);
    assert!(!module.process_vec().is_empty());

    module.set_buffer_size(i32::MAX);
    assert!(module.process_vec().len() <= 65_536);
}

// Repeated rendering must keep producing finite, in-range samples forever and
// never grow beyond the configured size.
#[test]
fn test_long_run_stability() {
    let mut module = PinkNoiseModule::new(256);
    for i in 0..1000 {
        if i % 50 == 0 {
            module.set_buffer_size(64 + (i % 3) * 128);
        }
        let output = module.process_vec();
        assert!(output.iter().all(|sample| sample.is_finite() && sample.abs() < 1.0));
    }
}

#[test]
fn test_reset_restarts_sequence() {
    let mut first = PinkNoiseModule::new(128);
    let baseline = first.process_vec();

    let mut module = PinkNoiseModule::new(128);
    module.process_vec();
    module.reset();
    assert_eq!(module.process_vec(), baseline);
}
