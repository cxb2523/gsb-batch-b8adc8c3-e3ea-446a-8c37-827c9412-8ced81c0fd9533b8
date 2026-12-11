# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-GitHub-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <b>Deutsch</b> |
  <a href="README.fa.md">فارسی</a>
</p>

Die Absperrung steht.\
Drinnen führen die Maschinen noch ihren letzten Befehl aus.\
Regen. Ein Bahnhofsgelände. Eine Schlüsselkarte.\
Drei Baken. Zwei Stromleitungen.\
Ein Boot, das nicht warten wird.

Drei Missionen, fünf Waffen, kostenlos. Seite öffnen, und du bist drin.

**Spielen:** [cordon.chaxus.com](https://cordon.chaxus.com)

## Das Spiel

Innerhalb des Absperrungsrings folgen die Maschinen weiterhin dem letzten Befehl. Drei Missionen in einem regnerischen
Hafen, der Reihe nach; jeder Ausgang führt zur nächsten:

| Mission                          | Ziel                                                                             |
| -------------------------------- | -------------------------------------------------------------------------------- |
| **Bahnhofsgelände** (North Spur) | Hol die Gate-Keycard und halte das Gate-Panel, bis es geladen ist                |
| **Hafenamt** (North Basin)       | Schalte drei Beacon ab                                                           |
| **Pier 9** (Containerhof)        | Kappe zwei Stromzufuhren, zerstöre die Mast-Kerne, entkomme rechtzeitig zum Boot |

Fünf Waffen: Sturmgewehr **TR-4**, Maschinenpistole **VX-9**, Pumpgun **M87**, Pistole **P12** und Repetier-Scharfschützengewehr
**KR-338** mit Zielfernrohr. Munitionskisten und Medkits sind in der Welt markiert und werden mit der Benutzen-Taste
aufgenommen. Täglicher Lauf, Herausforderungen, acht Sprachen und Barrierefreiheitsoptionen gehören dazu.

### Steuerung

|                          | Tastatur und Maus                           | Gamepad             | Touch                           |
| ------------------------ | ------------------------------------------- | ------------------- | ------------------------------- |
| Bewegen / Blick          | `W` `A` `S` `D` / Maus                      | Sticks              | linker Daumen / rechter         |
| Schießen / Zielen        | linke / rechte Taste                        | RT / LT             | `FIRE` / `AIM`                  |
| Nachladen                | `R`                                         | `X`                 | `RLD`                           |
| Benutzen / Aufnehmen     | `E` (halten bei Zielen, tippen bei Pickups) | `Y`                 | `USE` (erscheint in Reichweite) |
| Springen, Sprint, Ducken | `Space`, `Shift`, `C` oder `Ctrl`           | A, L3, B            | `JUMP`                          |
| Waffen                   | `1`–`5`, Rad, `Q` letzte                    | D-Pad → nächste, ↓  | Waffenleiste tippen             |
| Nahkampf, Feuermodus     | `F` oder `V`, `B`                           | RB oder R3, D-Pad ← | Modus-Taste (Gewehr, SMG)       |
| Granatwerfer, EMP        | `G`, `T`                                    | LB, D-Pad ↑         | —                               |
| Pause                    | `Esc` oder `P`                              | Start               | `II`                            |

Tasten lassen sich in den Einstellungen neu belegen. Dort gibt es auch Grafikqualität, Empfindlichkeit, Sichtfeld,
Y umkehren, Zielhilfe (standardmäßig aus), Lautstärke, Funkstimme, Sprache, Karte, Mutationen, Vollbild und
Barrierefreiheit. Auf dem Handy am besten quer; Hochformat geht auch.

## Sprachen

English, 简体中文, 日本語, Español, Português, 한국어, Deutsch und فارسی.

## Engineering-Notizen & Tooling

- **[WebGPU in Practice: Architecture, WGSL Engineering, and Shipping the Cordon Browser FPS](https://chaxus.com/notes/cordon/)** — Architektur, WGSL-Engineering und Frame-Time-Profiling hinter Cordon
- **[ranlexer](https://github.com/chaxus/ranlexer)** ([Live-Playground](https://chaxus.github.io/ranlexer/)) — `ranlexer/wgsl`-Parser, W3C Table 15.4.1 Struct-Layout-Reflektor und statischer Linter für Cordons Shader
- Weitere Projekte und Artikel auf **[chaxus.com](https://chaxus.com/)**

## Lizenz

MIT — siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Von [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
