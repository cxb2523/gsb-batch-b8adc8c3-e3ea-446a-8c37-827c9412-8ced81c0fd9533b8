## try it on the web here - https://pulsrviz.app/ or download a standalone version in [releases](https://github.com/1337raspberry/pulsrweb/releases)

### its just a silly lil visualiser but it looks very cool imo.

### i'm autistic as shit and i like when music syncs up with visuals. do whatever you want with this

#### below is the readme proper featuring a bunch of slop prose from the robot. I'll rewrite it all properly at some point so it doesn't sound so dreadful

# README:

pulsr turns whatever you are listening to into a ridge of lines that moves with the music, drawn in 3D in the browser. Share a tab's sound (Chrome or Edge on a computer), play your own music files, or listen through a sound input. Nothing leaves your computer: no server, no account, no analytics.

## Using it

- **P** opens the options. Pick a preset, or put a look together from a shape, line, tint, backdrop, filter and colours.
- **3D scenes** put the ridge in a world (a metal sea, hills, dunes, a tiled floor, the moon, a snare drum, a motocross track, the North Pole and a lava river), with things to drop into it. These can be graphically heavy
- **R** puts on a random look, and shift+R goes back one. "no 3D worlds" keeps random looks light; "even more random" lets anything go.
- **A** is auto mode. changes the look by itself, to a random one or to the bank's next slot.
- **The bank:** shift and a number key keep a look, and the number key itself puts it back.
- **M** taps the tempo when pulsr misses the beat.
- **copy look** gives a link to exactly what is on screen. you can paste this back into the text box and press enter, or share it etc

## Playing it live

The desktop app is the one to play a show from. It can hear everything the computer plays, or a mic or line in (I picks the input). Shift+F is clear screen, the picture and nothing else; X blacks out and Z freezes.

### Picture out (Syphon and Spout)

The desktop app can send its picture to other software, such as Resolume, VDMX, MadMapper or OBS: through Syphon on a Mac and through Spout on Windows. Output mode is in the View menu (on Windows, Alt shows the menu), in the options' control folder and in the corner of the opening page; shift+O, or cmd or ctrl + shift + O, switches to it and back. The app opens in it again next time. The picture is then drawn out of sight at a fixed size (1920x1080 unless changed) and offered as `pulsr` to any Syphon client or Spout receiver.

The desk takes the place of the window: a preview of what goes out, the sound, the look's settings, the bank, auto mode and MIDI and OSC, with the keys working as before. Its projector list shows the picture full screen on another display, for a show with no other software. Closing the desk closes pulsr, which opens on the desk again next time, with the look and the sound it had (files need picking again). "back to the single window" leaves output mode.

**No picture on a Windows laptop?** If the other software lists `pulsr` and shows nothing, the two are most likely on different graphics adapters. A laptop often has two, one built into the processor and a separate card, and Spout cannot pass the picture from one to the other. The installer asks Windows to run pulsr on the card (high performance), which is where VJ software usually runs. On a computer with two, the desk's output section says which one pulsr is on, and its "draw on" list moves it to the other; that restarts pulsr. Windows keeps the same choice for every program in Settings > System > Display > Graphics, where the other software can be set to match.

MIDI and OSC are in the options' control folder. MIDI pads on notes 36 to 51 put on the bank's slots, and anything else can be tied with learn. OSC listens on port 9000 unless changed; let pulsr through the firewall the first time it asks.

"control list" in the options shows every key, MIDI default, OSC address and setting, and each release comes with it as a PDF. It is here too:

<details>
<summary>The control list</summary>

**Keys**

| key | does |
| --- | --- |
| `1 to 9, 0` | the bank’s slots one to ten |
| `shift + 1 to 9, 0` | keeps the look in that slot |
| `left, right` | the bank’s previous and next slot (also [ and ]) |
| `up, down` | the previous and next choice in the list last picked in the options: the presets, until another is picked |
| `R` | a random look; with shift, back one |
| `A` | auto on and off |
| `T` | the next palette |
| `G` | the next colours |
| `V` | the camera back to the front |
| `X` | blackout |
| `Z` | freeze |
| `M` | tap the tempo; with shift, back to the beat in the music |
| `F` | full screen |
| `shift + F` | clear screen; esc leaves |
| `P` | the options |
| `Q` | pause on silence |
| `S` | start or stop listening |
| `I` | choose the sound input |
| `O` | open music files |
| `shift + O` | output mode with its control desk, and back: in the desktop app on a Mac or Windows (also cmd or ctrl + shift + O) |
| `B, N` | the previous and next file |
| `shift + left, right` | back and forward ten seconds in a file |
| `D` | diagnostics |

**MIDI**, before anything is tied

| from the controller | does |
| --- | --- |
| notes 36 to 51 | the bank’s slots 1 to 16, on any channel |
| program change 0 to 15 | the bank’s slots 1 to 16 |
| any other pad, key or button | whatever it is tied to with learn: an action, a slot, or a switch or list to step through |
| any knob or fader | the slider or list it is tied to with learn, moved through its whole range |

Learn ties a pad, a key or a button to any of: random look, back one look, next palette, next colours, next preset, previous preset, next slot, previous slot, reset view, blackout, freeze, auto on/off, clear screen, tap tempo, beat from the music; to a slot; or to any setting. It ties a knob or a fader to any slider or list.

**OSC**

| address | does |
| --- | --- |
| `/pulsr/roll` | a random look |
| `/pulsr/back` | back one look |
| `/pulsr/slot <n>` | the bank’s slot n |
| `/pulsr/slot/<n>` | the same, for a button that cannot send a number of its own |
| `/pulsr/slot/next` | the bank’s next slot |
| `/pulsr/slot/previous` | the bank’s previous slot |
| `/pulsr/save <n>` | keeps the look in slot n |
| `/pulsr/preset <name>` | a preset by name |
| `/pulsr/preset/next` | the next preset |
| `/pulsr/preset/previous` | the previous preset |
| `/pulsr/palette [<name>]` | a palette by name, or the next one |
| `/pulsr/colours [<name>]` | the palette’s colours by name, or the next |
| `/pulsr/view/reset` | the camera back to the front |
| `/pulsr/blackout [0 or 1]` | off or on; with nothing, the other of the two |
| `/pulsr/freeze [0 or 1]` | the same, for freeze |
| `/pulsr/auto [0 or 1]` | the same, for auto |
| `/pulsr/clear [0 or 1]` | the same, for clear screen |
| `/pulsr/tap` | a tap of the tempo: from the second, beats keep the taps’ pace |
| `/pulsr/tap/off` | back to the beat in the music |
| `/pulsr/set/<setting> <value>` | a setting to a value of its own, as listed below |
| `/pulsr/knob/<setting> <0 to 1>` | a setting to a point along its range or its list |
| `/pulsr/look <text>` | a whole look, as “copy look” writes it |

A button that sends 1 going down and 0 coming up works as it is: the 0 is ignored where an address only does something.

Numbers can be whole or decimal. Names are sent as text.

**Settings**, for `/pulsr/set` and `/pulsr/knob`

| setting | in the options | takes |
| --- | --- | --- |
| `preset` | visual preset | division, 3ddvd, 4am, bart, blip, bold, borealis, bside, camino, cathode, diorama, dmg, elevate, fizzy, flashy, floob, funnies, harmonics, heatgraph, helltube, highway, lido, lighthole, lightspeed, llama, magma, mirrorhole, moshtext, nosta, obi, og, openlate, p100, polygraph, pulse, redpill, runner, saver, snowday, spacecam, spacedots, struggler, sub, sumi, tower, tspin, ttyl, ttyworld, vlookup, walldots, woims, bathtime, bliss, dunes, hellscape, moon, motocross, northpole, snare, vapor |
| `palette` | palette | ayu, catppuccin, dracula, everforest, gotham, greyscale, gruvbox, kanagawa, nord, one-dark, rose-pine, solarized, tokyo-night |
| `colours` | colours | a name from the colours list of the palette that is on |
| `scene` | 3d scene | none, dunes, hellscape, highway, hills, moon, motocross, northpole, sea, snare, vapor |
| `shape` | shape | barrel, bounce, bundle, canyon, drum, flat, galaxy, hallway, joyride, marble, meander, mobius, plumbing, puddle, radar, rollup, sandwich, smallworld, totem, traces, twirl, vinyl, wormhole |
| `line` | line | area, bricks, chrome, clay, dashed, dots, drip, fairy, flames, glass, grid, neon, nib, papercut, ribbon, scope, sketch, skyline, solid, sparks, string, veils, wireframe, yarn, zap, dirt, dust, lava, mercury, petrol, sand, skin, snow, tiles, turf |
| `tint` | tint | none, borealis, chameleon, crest, embers, flashbulb, frets, glitter, haze, oilslick, onetwo, p7, prism, recede, redline, redshift, relief, series, sonar, swell, teletext, thermal, tidelines, wake |
| `backdrop` | backdrop | aurora, channels, cinders, cityglow, daydream, dusk, earthrise, eclipse, gasgiant, glyphfall, graticule, maze, moons, nebula, pipes, plain, retrosun, ricochet, smokies, spreadsheet, stargazer, studio, summer |
| `filter` | filter | none, bleed, bonfire, deepend, echo, foil, fringe, glowup, haze, solarise, spot, tiltshift, tubes, vignette, arcade, blueprint, bodycam, cctv, cel, flurry, fpv, holo, ledwall, mirage, nightsight, onebit, pixelart, plotarea, pocket, pressrun, ps1, scope, stacker, storm, super8, telly, thermal, tracking, vector, vfd, vhs, windowpane, xerox, braille, teletext, tty, typewriter, fluted, kaleido, mirror, mosh, vortex |
| `filter2` | second filter | none, bleed, bonfire, deepend, echo, foil, fringe, glowup, haze, solarise, spot, tiltshift, tubes, vignette, arcade, blueprint, bodycam, cctv, cel, flurry, fpv, holo, ledwall, mirage, nightsight, onebit, pixelart, plotarea, pocket, pressrun, ps1, scope, stacker, storm, super8, telly, thermal, tracking, vector, vfd, vhs, windowpane, xerox, braille, teletext, tty, typewriter, fluted, kaleido, mirror, mosh, vortex |
| `ducks` | ducks | 0 to 8 |
| `balls` | balls | 0 to 6 |
| `cubes` | cubes | 0 to 6 |
| `torus` | torus | 0 to 3 |
| `tubecube` | tubecube | 0 to 2 |
| `cones` | cones | 0 to 4 |
| `columns` | columns | 0 to 6 |
| `palms` | palms | 0 to 6 |
| `islands` | islands | 0 to 5 |
| `trees` | trees | 0 to 9 |
| `worms` | worms | 0 to 3 |
| `teapots` | teapots | 0 to 3 |
| `prisms` | prisms | 0 to 4 |
| `busts` | busts | 0 to 6 |
| `ships` | ships | 0 to 4 |
| `landers` | landers | 0 to 3 |
| `plectrums` | plectrums | 0 to 6 |
| `drumkey` | drumkey | 0 to 2 |
| `riders` | riders | 0 to 5 |
| `baubles` | baubles | 0 to 8 |
| `presents` | presents | 0 to 6 |
| `candycanes` | candycanes | 0 to 12 |
| `firs` | firs | 0 to 10 |
| `snowmen` | snowmen | 0 to 3 |
| `sleigh` | sleigh | 0 to 1 |
| `skulls` | skulls | 0 to 8 |
| `spires` | spires | 0 to 10 |
| `ribs` | ribs | 0 to 2 |
| `notes` | notes | 0 to 24 |
| `sparks` | sparks | 0 to 6 |
| `peak` | height | 0.05 to 1.5 |
| `speed` | speed | 2 to 80 |
| `rows` | depth | 10 to 240 |
| `gamma` | gamma | 1 to 8 |
| `floorCut` | floorCut | 0 to 0.9 |
| `gain` | gain | 0.5 to 3 |
| `attack` | attack | 0.05 to 1 |
| `decay` | decay | 0.05 to 1 |
| `rising` | rising | 0 or 1 |
| `flow` | flow | away, towards live |
| `pause` | pause on silence | 0 or 1 |
| `sync` | file sound sync | -300 to 300 |
| `lineWidth` | line width | 0.5 to 6 |
| `spread` | spread | 0 to 4 |
| `smooth` | smooth | 0 to 0.6 |
| `grain` | grain | 0 to 0.3 |
| `noise` | noise | 0 to 0.1 |
| `span` | span | 0.2 to 2 |
| `edgeTaper` | edgeTaper | 0 to 0.5 |
| `axisCurve` | axisCurve | 0.4 to 1.2 |
| `trench` | trench | 0 to 0.6 |
| `spacing` | spacing | 0.05 to 2 |
| `depthScale` | depthScale | 0.2 to 1.5 |
| `fadeCurve` | fadeCurve | 0 to 3 |
| `alpha` | alpha | 0.1 to 1 |
| `fov` | fov | 15 to 75 |
| `tilt` | tilt | 2 to 75 |
| `drift` | drift | 0 or 1 |
| `lensFocus` | focus height | 0 to 1 |
| `lensDepth` | focus depth | 0 to 0.5 |
| `lensAngle` | angle | -60 to 60 |
| `lensBlur` | blur | 0 to 2 |
| `lensRamp` | falloff | 0.05 to 1 |
| `lensSway` | sway | 0 to 1 |

</details>

## Run it locally

```
npm install
npm run dev
```

Then open http://localhost:8137/

## Desktop app

```
npm run desktop        # build the page and open it in the app
npm run desktop:dev    # open the app on the dev server (run `npm run dev` first)
npm run desktop:pack   # build an installer for this system into release/
```

The installers are not signed, so each system warns the first time: on a Mac, allow it under System Settings, Privacy & Security, "Open Anyway"; on Windows, "More info" and then "Run anyway". The Mac app needs Apple silicon (0.2.0 and earlier also ran on Intel Macs), and hearing the computer's sound on it needs macOS 14.2 or later. On Linux the command is `pulsrgui`.

The app never looks for updates by itself. Help, About pulsr has "Check for updates", which asks GitHub which the latest release is and, when it is newer, opens its page for the download.

## Tests

```
npm test
```

## See also

[pulsr](https://github.com/1337raspberry/pulsr), the original terminal program.

## Thanks

The liquid metal of the `mercury` and `petrol` lines and the filaments of the `plasma` backdrop follow two days of Adam Chernick's [Codevember 2026](https://github.com/acher249/codevember-2026) (MIT): Melt and Bolt.

The head of David on the `busts` is cut down from the scan of a plaster cast of it (KAS2232) that [SMK, the National Gallery of Denmark](https://open.smk.dk/), has placed in the public domain.

## Licence

MIT
