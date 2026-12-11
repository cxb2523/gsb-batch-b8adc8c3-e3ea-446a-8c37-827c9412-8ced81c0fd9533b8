// The layout of a bank of scopes, four of them for bands of the sound and the last for the
// whole of it, shared by
// the `channels` backdrop, which draws the bank's frame, and the `traces` line, which draws
// a trace in each channel. Both read it from here so the traces keep to their lanes.
//
// Across the screen the bank is five channels and then one more bar: each channel starts
// with a coloured bar, then a dark lane with the trace running up it, its label standing
// up beside the next bar. Every share across is of a channel's width.

// The channels, left to right: what each is labelled and the frequencies it listens to,
// in hertz. The analyser hears from 50 Hz to 16 kHz, and the last channel hears all of it.
export const BANDS = [
  { label: 'SUB BASS', from: 50, to: 128 },
  { label: 'BASS', from: 128, to: 271 },
  { label: 'MIDRANGE', from: 271, to: 1497 },
  { label: 'TREBLE', from: 1497, to: 16000 },
  { label: 'COMPOSITE', from: 50, to: 16000 },
];

// The bar's width, at the left of its channel.
export const BAR = 0.27;
// Where a trace rests in silence, and how far towards the bar its peaks may push it.
export const REST = 0.78;
export const REACH = 0.46;
// The label's middle, and the numbers' middle, under it.
export const LABEL_AT = 0.905;
export const NUMBER_AT = 0.885;
// How many channels' widths the bank spans across the screen: five, and the last bar.
export const ACROSS = BANDS.length + BAR;

// Down the screen, as shares of its height from the top: the hairline every label stands
// on, and the low numbers' middle.
export const HAIRLINE = 0.288;
export const LOW_NUMBERS = 0.926;
