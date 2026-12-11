# Workbench controls

## Explore a recording

Choose a source, then inspect waveform, selected-frame spectrum and spectrogram together. Change FFT size and window to compare time/frequency tradeoffs. The window dropdown offers six types: Hann, Hamming, Blackman, rectangular, triangular, and Bartlett. The resample-target dropdown converts the recording to a canonical rate (8–48 kHz) before analysis; waveform, frame spectrum and spectrogram are all rebuilt from that same resampled frame dataset, and repeated toggles reuse a bounded per-recording rate cache. Adjust dB floor for contrast, switch palettes, and compare linear with logarithmic frequency display.

Every parameter change is generation-tracked: a stale build that finishes after a newer request is discarded, synchronous bursts collapse to the last parameter set, and all three plots are painted from one committed snapshot in a single animation frame. Switching recordings releases the previous source's caches and the spectrogram raster cache; empty, one-sample and silent recordings render a consistent surface instead of a blank or misaligned plot.

The frame slider and spectrogram click select a frame. Waveform wheel navigation zooms around the pointer; dragging pans the visible range. Reset restores the complete recording. Playback and microphone controls show their current state.

Export JSON for the full numerical analysis, CSV for scalar frame descriptors, WAV for sample interchange and PNG for a view image. Files remain local to the browser; no application server receives recordings.

The demo accepts recordings up to 20 MB and 30 seconds. Short selections and larger hops keep analysis responsive within its frame and matrix limits.
