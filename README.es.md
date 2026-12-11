# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-GitHub-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.ja.md">日本語</a> |
  <b>Español</b> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

Levantaron el cordón.\
Dentro, las máquinas siguen cumpliendo su última orden.\
Lluvia. Un patio ferroviario. Una tarjeta de acceso.\
Tres balizas. Dos líneas de energía.\
Un barco que no va a esperar.

Tres misiones, cinco armas, gratis. Abre la página y ya estás dentro.

**Jugar:** [cordon.chaxus.com](https://cordon.chaxus.com)

## El juego

Dentro del cordón, las máquinas siguen la última orden que recibieron. Tres misiones en un puerto bajo la lluvia, en
orden; cada salida lleva a la siguiente:

| Misión                               | Objetivo                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------- |
| **Patio ferroviario** (North Spur)   | Consigue la tarjeta del portón y mantén pulsado el panel mientras carga             |
| **Oficina del puerto** (North Basin) | Apaga tres balizas                                                                  |
| **Pier 9** (patio de contenedores)   | Corta dos alimentaciones, destruye los núcleos del mástil y llega al barco a tiempo |

Cinco armas: rifle de asalto **TR-4**, subfusil **VX-9**, escopeta de bombeo **M87**, pistola **P12** y francotirador
de cerrojo **KR-338** con mira. Cajas de munición y botiquines están marcados en el mundo y se recogen con la tecla de
uso. Incluye partida diaria, desafíos, ocho idiomas y opciones de accesibilidad.

### Controles

|                           | Teclado y ratón                               | Mando                | Táctil                     |
| ------------------------- | --------------------------------------------- | -------------------- | -------------------------- |
| Mover / mirar             | `W` `A` `S` `D` / ratón                       | sticks               | pulgar izq. / der.         |
| Disparar / apuntar        | botón izq. / der.                             | RT / LT              | `FIRE` / `AIM`             |
| Recargar                  | `R`                                           | `X`                  | `RLD`                      |
| Usar / recoger            | `E` (mantener en objetivos; toque en objetos) | `Y`                  | `USE` (aparece al alcance) |
| Saltar, sprint, agacharse | `Space`, `Shift`, `C` o `Ctrl`                | A, L3, B             | `JUMP`                     |
| Armas                     | `1`–`5`, rueda, `Q` anterior                  | D-pad → siguiente, ↓ | toca la franja de armas    |
| Cuerpo a cuerpo, modo     | `F` o `V`, `B`                                | RB o R3, D-pad ←     | botón de modo (rifle, SMG) |
| Lanzagranadas, EMP        | `G`, `T`                                      | LB, D-pad ↑          | —                          |
| Pausa                     | `Esc` o `P`                                   | Start                | `II`                       |

Las teclas se pueden reasignar en Ajustes. También hay calidad gráfica, sensibilidad, campo de visión, invertir Y,
asistencia al apuntar (desactivada por defecto), volumen, voz de radio, idioma, mapa, mutaciones, pantalla completa y
accesibilidad. En el móvil va mejor en horizontal; el vertical también funciona.

## Idiomas

English, 简体中文, 日本語, Español, Português, 한국어, Deutsch y فارسی.

## Notas de ingeniería y herramientas

- **[WebGPU in Practice: Architecture, WGSL Engineering, and Shipping the Cordon Browser FPS](https://chaxus.com/notes/cordon/)** — arquitectura, ingeniería WGSL y perfilado de rendimiento detrás de Cordon
- **[ranlexer](https://github.com/chaxus/ranlexer)** ([Playground](https://chaxus.github.io/ranlexer/)) — analizador `ranlexer/wgsl`, reflector de alineación W3C Table 15.4.1 y linter estático usado en Cordon
- Más proyectos y artículos en **[chaxus.com](https://chaxus.com/)**

## Licencia

MIT — ver [LICENSE](LICENSE) y [NOTICE](NOTICE). Por [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
