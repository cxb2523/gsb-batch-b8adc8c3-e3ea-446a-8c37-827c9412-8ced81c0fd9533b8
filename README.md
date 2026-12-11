# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-GitHub-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <b>English</b> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

A 3D FPS exploring the next-generation Web graphics pipeline. Built purely on WebGPU, dropping legacy compatibility for raw rendering performance and modern shader capabilities — three complete levels, zero downloads, instant browser play.

**Play:** [cordon.chaxus.com](https://cordon.chaxus.com)

## The game

Inside the cordon, the machines still follow the last order they were given. Three missions in a rainy harbour, played
in order; each exit leads to the next:

| Mission                          | Objective                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------- |
| **Railyard** (North Spur)        | Take the gate keycard, then hold the gate panel while it charges                 |
| **Harbour Office** (North Basin) | Shut down three beacons                                                          |
| **Pier 9** (container yard)      | Cut two power feeds, destroy the signal mast's cores, escape to the boat in time |

Five weapons: **TR-4** assault rifle, **VX-9** submachine gun, **M87** pump shotgun, **P12** sidearm, and **KR-338**
bolt-action sniper with a scope. Ammo boxes and medkits are marked in the world and taken with the use key. A daily
run, challenges, eight languages, and accessibility options are included.

### Controls

|                       | Keyboard and mouse                         | Gamepad              | Touch                         |
| --------------------- | ------------------------------------------ | -------------------- | ----------------------------- |
| Move / look           | `W` `A` `S` `D` / mouse                    | sticks               | left thumb / right thumb      |
| Fire / aim            | left / right button                        | RT / LT              | `FIRE` / `AIM`                |
| Reload                | `R`                                        | `X`                  | `RLD`                         |
| Use / take            | `E` (hold for objectives, tap for pickups) | `Y`                  | `USE` (appears when in reach) |
| Jump, sprint, crouch  | `Space`, `Shift`, `C` or `Ctrl`            | A, L3, B             | `JUMP`                        |
| Weapons               | `1`–`5`, wheel, `Q` last                   | D-pad → next, ↓ last | tap the weapon strip          |
| Melee, fire mode      | `F` or `V`, `B`                            | RB or R3, D-pad ←    | mode button (rifle, SMG)      |
| Grenade launcher, EMP | `G`, `T`                                   | LB, D-pad ↑          | —                             |
| Pause                 | `Esc` or `P`                               | Start                | `II`                          |

Keys can be rebound in Settings. Settings also cover graphics quality, look sensitivity, field of view, invert Y, aim
assist (off by default), volume, radio voice, language, map, mutations, fullscreen, and accessibility. Phones play best
in landscape; portrait works too.

## Languages

English, 简体中文, 日本語, Español, Português, 한국어, Deutsch, and فارسی.

## Engineering notes & tooling

- **[WebGPU in Practice: Architecture, WGSL Engineering, and Shipping the Cordon Browser FPS](https://chaxus.com/notes/cordon/)** — architecture trade-offs, render passes, WGSL engineering, and frame-time profiling behind Cordon
- **[ranlexer](https://github.com/chaxus/ranlexer)** ([Live Playground](https://chaxus.github.io/ranlexer/)) — zero-dependency `ranlexer/wgsl` parser, W3C Table 15.4.1 struct layout reflector, and static linter powering Cordon's shader checks
- More projects and essays at **[chaxus.com](https://chaxus.com/)**

## License

MIT — see [LICENSE](LICENSE) and [NOTICE](NOTICE). By [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
