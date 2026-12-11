# ADR 0014: The encoded frame shows the whole calibration square

Status: accepted (2026-09-25); supersedes the canvas-window decision of ADR 0008; amended for
frames the size of their crop (2026-12-03)

## Context

ADR 0008 mapped each lens frame onto the info record's sensor window: 5312 of 5376 sensor
pixels at offset 0 on the X5, so a frame pixel `u` was taken to sit at canvas `u * 5312`
rather than `u * 5376`, and the calibration's principal point landed 17 frame pixels (at 2880) right of and below where the whole square would put it. The evidence was that the
frames are lit to their edges, which a whole square with a 100-degree image circle of radius
2664 would not be.

Two defects were visible at the seams on the X5 recordings: a small vertical offset between
the lenses at the side seams, and a strip of the scene missing (and doubled on the opposite
side) where the seam ring crosses the nadir and zenith. Both are the signature of a constant
shift of each lens image in its own image plane, which the facing of the back lens turns into
opposite shifts in the world.

## Decision

The frame shows the whole calibration square: frame pixel `u` sits at canvas `u * side`, with
the square chosen by the principal point as before. The info record's window crop is parsed
and reported but not applied to the mapping.

## Evidence

The fisheye image circle, the rim where the black corners of a frame begin, is a property of
the lens, not of the scene, and its centre is the optical axis. `imageCircleOf` in
`tools/integration/src/browser/imageCircle.ts` fits it to the corners of a decoded frame,
walking each ray inwards from the black corner and trimming outliers; the render test in
`realRecordings.test.ts` keeps the measurement as a regression check of the core's canvas
window. Distance from the fitted centre to where the principal point lands under each reading,
in frame pixels:

| Frame                     | Whole square | Sensor window at offset 0 |
| ------------------------- | ------------ | ------------------------- |
| office 5.7K, lens 0, 20 s | 4.7          | 27.8                      |
| office 5.7K, lens 1, 20 s | 18.5         | 40.4                      |
| office LRV, lens 0        | 3.2          | 4.7                       |
| office LRV, lens 1        | 2.7          | 8.6                       |
| sailing 8K, lens 1, 20 s  | 12.0         | 29.2                      |
| sailing 8K, lens 0, 150 s | 16.0         | 23.4                      |

Twelve measurements over three recordings and several times all favour the whole square. The
lit-to-the-edge observation of ADR 0008 is explained by the measured image circle: its
radius is about 2780 canvas pixels, beyond the 2688 half side, so only the corners are black.
Side by side renders of the office frame confirm it: with the whole square the doubled arm at
the right seam, the broken plank lines and the half-missing blanket fringe at the nadir line
up, while the parallax ghost of the door handle a metre away stays, as it must.

## What stays open

Settled by ADR 0023: the scale below was the angle the legacy radius spans, measured against
Insta360 Studio's stitch, not the window.

The whole square and a 5312 window centred in it put the principal point at the same place
and differ only by a 1.2 % scale. At the seam that is about two degrees of relative shift, not
half a degree: a scale error `s` moves each lens's content by `s * r / (dr/dtheta)`, about
1.57 radians per unit of scale at the rim of these lenses, and the two lenses move in opposite
directions. The image circle cannot tell the two readings apart and the seam registration on
these recordings is dominated by parallax. The whole square is the reading with fewer assumptions and is kept until a
recording whose window record differs from the X5's, or an Insta360 Studio export, decides it.
The semantics of the window record for other cameras and modes remain unknown.

## Alternatives considered

- A centred 5312 window: same centre, 1.2 % smaller scale, and it contradicts the record's
  explicit zero offsets as much as ignoring them does.
- Keeping the window and correcting the offsets only when they are zero: a rule fitted to one
  camera's record.

## On the X6 (2026-09-30)

The X6's window record reads 7744 x 7744 cropped to 7680 x 7680 at offset 0, the X5's pattern
at a larger sensor, and its 3840-pixel lens frames show 7744-pixel calibration squares. On one
recording (ADR 0031) the fitted image circle's centre lies nearer the whole square's prediction
than the sensor window's in all four measurements (two lenses, Chromium and WebKit): 11 to 51
frame pixels against 30 to 68. The whole square stays. The offsets reach 1.3 % of the frame's
width in Chromium, above the X5's 0.75 %, and Chromium and WebKit disagree more than on the X5:
the frames were measured as recorded, 10-bit HLG, whose rim the detector's thresholds were not
set for.

The same circles put the lens's rim at least 101.6 degrees from its axis through the v6 profile
at the measured radial scale (ADR 0023): the 100-degree field edge holds on the X6.

## On the ONE X2 (2026-12-03)

The ONE X2's window record reads 3040 x 3040 cropped to 2880 x 2880 at offset 0, and its 5.7K lens
frames are 2880 pixels: the crop itself, unscaled, where every other camera seen encodes its frames
smaller than its crop. Read as the whole square scaled down, each lens's picture was drawn about
5.6 % too large, and far content met some 7 degrees apart at the seam.

This is the recording whose window record differs from the X5's that the section above waited
for, and it decides what the record's zero offsets mean: a crop centred in each lens's own square,
`(side - crop) / 2` on every side, as telemetry-parser and insv-odometry read them. That takes up
the centred window the alternatives above set aside. telemetry-parser applies it on every camera
whose aspect matches, the X5 and the X6 included, and adds non-zero offsets to the centring.

Here it applies only where the frame is exactly the crop's size and the record states the crop
against a sensor as wide as the calibration square, at offset 0. That limit is deliberate, and it
is the rule fitted to one camera's record that the alternatives warn against: on the X5 and the X6
a centred crop differs from the whole square only by a scale, which their measured numbers already
carry. ADR 0023's 96 degrees were measured on the X5 with its 1.2 % crop unapplied, and the X6's
radial scale of 1.008 matches its crop's ratio, 7744 to 7680. Applying the crop on those cameras
changes every recording's picture and means measuring those scales again, so it waits (ROADMAP).
Of the recordings checked, the X5's committed ones and the local ones of every other camera
(ADR 0031), only the ONE X2's frames are their crop's size.

Evidence, on the one recording (ADR 0031). A scratch measurement draws each lens alone with the
seam on the panorama's middle row and block-matches the two across 38 frames; the turn rate
separates timing from geometry. The offset across the seam is decomposed by its azimuth around the
seam ring into a constant (scale), a first harmonic (a tilt between the lenses) and a second (an
elliptical error); the constant along the seam is a twist about the lens axis. Offsets are in
degrees; across the seam, positive where lens 1 draws far content farther from lens 0's axis than
lens 0 does, each lens's picture too small.

| Reading of the crop                                            | Ring matched | Across: constant, 1st, 2nd           | Twist |
| -------------------------------------------------------------- | ------------ | ------------------------------------ | ----- |
| Both squares cropped around the canvas's centre, 102.5 degrees | half         | −2.4 to +1.9 on the half, elliptical | 0.5   |
| The same, 5 % taller and 104.5 degrees                         | half         | flat on the half                     | 0.4   |
| Each square around its own centre, 96 degrees (this amendment) | whole        | +1.7, 1.6, 0.1                       | 0.1   |
| The same through `offset_v3`'s Mei model                       | whole        | −0.4, 2.2, 0.2                       | 0.1   |

Cropped around the canvas's centre, each lens's principal point lies 80 pixels off; the seam's
elliptical error and twist came from that, and a hand-set stretch and lens angle hid them on the
half of the ring that could be measured. Read per lens, nothing is hand set. The legacy radius at
the shared 96 degrees leaves +1.7, about a percent of radius: this lens wants about 97 degrees, as
ADR 0023 found the X5's office recording (also 5.7K) to want, where the same measurement leaves
about +2 at 96. The Mei model needs no factor at all.

The image circle check of this ADR cannot weigh the ONE X2: walking in from its corners it stops
sometimes at the faint ring around the lens image and sometimes at the image itself, and its
fitted circles leave 16 to 31 pixels root-mean-square, against 3 to 4 on the X5.

What stays open on the ONE X2:

- The scale offset of about 1.7 degrees at the shared angle, with the crop on every camera
  (ROADMAP).
- A tilt between the lenses of about 1.6 degrees, the first harmonic above. About 1.4 of it
  follows the calibration's yaw: read in the other sense, or turned a quarter turn per lens for
  lenses mounted at 0 and 180 degrees rather than the X5's 90, it falls to about 0.9, and to 0.8
  with no yaw and pitch at all (ADR 0025 measured the reading on lenses mounted at 90 degrees only).
  One recording cannot tell those readings apart.
- Modes below 5.7K, whose frames would be smaller than the crop: they are read as the whole square,
  and none has been seen.
