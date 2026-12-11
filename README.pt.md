# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-GitHub-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.es.md">Español</a> |
  <b>Português</b> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

O cordão foi levantado.\
Lá dentro, as máquinas ainda cumprem a última ordem.\
Chuva. Um pátio ferroviário. Um cartão de acesso.\
Três balizas. Duas linhas de energia.\
Um barco que não vai esperar.

Três missões, cinco armas, de graça. Abra a página e você já está dentro.

**Jogar:** [cordon.chaxus.com](https://cordon.chaxus.com)

## O jogo

Dentro do cordão, as máquinas ainda seguem a última ordem que receberam. Três missões num porto à chuva, em ordem; cada
saída leva à seguinte:

| Missão                                | Objetivo                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| **Pátio ferroviário** (North Spur)    | Pegue o cartão do portão e segure o painel enquanto carrega                     |
| **Escritório do porto** (North Basin) | Desative três beacons                                                           |
| **Pier 9** (pátio de contentores)     | Corte duas alimentações, destrua os núcleos do mastro e chegue ao barco a tempo |

Cinco armas: rifle de assalto **TR-4**, submetralhadora **VX-9**, espingarda de bomba **M87**, pistola **P12** e
atirador de ferrolho **KR-338** com mira. Caixas de munição e kits médicos estão marcados no mundo e recolhem-se com a
tecla de uso. Inclui partida diária, desafios, oito idiomas e opções de acessibilidade.

### Controlos

|                         | Teclado e rato                               | Comando             | Toque                      |
| ----------------------- | -------------------------------------------- | ------------------- | -------------------------- |
| Mover / olhar           | `W` `A` `S` `D` / rato                       | sticks              | polegar esq. / dir.        |
| Disparar / apontar      | botão esq. / dir.                            | RT / LT             | `FIRE` / `AIM`             |
| Recarregar              | `R`                                          | `X`                 | `RLD`                      |
| Usar / apanhar          | `E` (segurar em objetivos; toque em objetos) | `Y`                 | `USE` (aparece ao alcance) |
| Saltar, sprint, agachar | `Space`, `Shift`, `C` ou `Ctrl`              | A, L3, B            | `JUMP`                     |
| Armas                   | `1`–`5`, roda, `Q` anterior                  | D-pad → seguinte, ↓ | toque na faixa de armas    |
| Corpo a corpo, modo     | `F` ou `V`, `B`                              | RB ou R3, D-pad ←   | botão de modo (rifle, SMG) |
| Lança-granadas, EMP     | `G`, `T`                                     | LB, D-pad ↑         | —                          |
| Pausa                   | `Esc` ou `P`                                 | Start               | `II`                       |

As teclas podem ser remapeadas nas Definições. Também há qualidade gráfica, sensibilidade, campo de visão, inverter Y,
ajuda à mira (desligada por predefinição), volume, voz de rádio, idioma, mapa, mutações, ecrã inteiro e acessibilidade.
No telemóvel funciona melhor em horizontal; o vertical também serve.

## Idiomas

English, 简体中文, 日本語, Español, Português, 한국어, Deutsch e فارسی.

## Notas de engenharia e ferramentas

- **[WebGPU in Practice: Architecture, WGSL Engineering, and Shipping the Cordon Browser FPS](https://chaxus.com/notes/cordon/)** — arquitetura, engenharia WGSL e perfilamento de desempenho por trás do Cordon
- **[ranlexer](https://github.com/chaxus/ranlexer)** ([Playground](https://chaxus.github.io/ranlexer/)) — parser `ranlexer/wgsl`, refletor de alinhamento W3C Table 15.4.1 e linter estático usado no Cordon
- Mais projetos e artigos em **[chaxus.com](https://chaxus.com/)**

## Licença

MIT — ver [LICENSE](LICENSE) e [NOTICE](NOTICE). Por [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
