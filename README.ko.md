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
  <b>한국어</b> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

봉쇄선이 쳐졌다.\
안쪽의 기계들은 아직 마지막 명령을 따르고 있다.\
비. 철도 야드. 출입 카드 한 장.\
비컨 세 개, 전원 두 개.\
기다려 주지 않는 배 한 척.

미션 세 개, 무기 다섯 종, 무료. 페이지를 열면, 이미 안에 있다.

**플레이:** [cordon.chaxus.com](https://cordon.chaxus.com)

## 게임

봉쇄선 안에서 기계들은 마지막으로 받은 명령을 계속 따릅니다. 비 오는 항구의 미션 세 개를 순서대로 진행하며, 각
출구가 다음으로 이어집니다.

| 미션                           | 목표                                                               |
| ------------------------------ | ------------------------------------------------------------------ |
| **철도 야드**（North Spur）    | 게이트 키카드를 얻고, 게이트 패널을 길게 눌러 충전                 |
| **항만 사무실**（North Basin） | 비콘 세 개를 끄기                                                  |
| **Pier 9**（컨테이너 야드）    | 전원 두 줄을 끊고 신호 마스트 코어를 파괴한 뒤, 제시간에 배로 탈출 |

무기 다섯 정: **TR-4** 돌격소총, **VX-9** 기관단총, **M87** 펌프 샷건, **P12** 권총, 스코프가 달린 **KR-338**
볼트액션 저격총. 탄약 상자와 의료 키트는 월드에 표시되며 사용 키로 줍습니다. 데일리 런, 챌린지, 여덟 가지 언어,
접근성 옵션이 포함됩니다.

### 조작

|                  | 키보드와 마우스                   | 게임패드             | 터치                        |
| ---------------- | --------------------------------- | -------------------- | --------------------------- |
| 이동 / 시점      | `W` `A` `S` `D` / 마우스          | 스틱                 | 왼쪽 엄지 / 오른쪽 엄지     |
| 사격 / 조준      | 왼쪽 / 오른쪽 버튼                | RT / LT              | `FIRE` / `AIM`              |
| 재장전           | `R`                               | `X`                  | `RLD`                       |
| 사용 / 줍기      | `E`（목표 길게, 픽업 짧게）       | `Y`                  | `USE`（범위 안에 나타나면） |
| 점프, 질주, 앉기 | `Space`, `Shift`, `C` 또는 `Ctrl` | A, L3, B             | `JUMP`                      |
| 무기             | `1`–`5`, 휠, `Q` 이전             | D-pad → 다음, ↓ 이전 | 무기 바를 탭                |
| 근접, 사격 모드  | `F` 또는 `V`, `B`                 | RB 또는 R3, D-pad ←  | 모드 버튼（소총, SMG）      |
| 유탄 발사기, EMP | `G`, `T`                          | LB, D-pad ↑          | —                           |
| 일시정지         | `Esc` 또는 `P`                    | Start                | `II`                        |

키는 설정에서 다시 지정할 수 있습니다. 그래픽 품질, 시점 감도, 시야, Y 반전, 조준 보조（기본 끔）, 볼륨, 무전 음성,
언어, 맵, 변이, 전체 화면, 접근성도 여기에 있습니다. 휴대폰은 가로가 더 낫고, 세로도 가능합니다.

## 언어

English, 简体中文, 日本語, Español, Português, 한국어, Deutsch, فارسی.

## 엔지니어링 노트 및 툴체인

- **[WebGPU in Practice: Architecture, WGSL Engineering, and Shipping the Cordon Browser FPS](https://chaxus.com/notes/cordon/)** — Cordon의 렌더 파이프라인, WGSL 엔지니어링, 프레임 타임 프로파일링 정리
- **[ranlexer](https://github.com/chaxus/ranlexer)** ([온라인 Playground](https://chaxus.github.io/ranlexer/)) — Cordon 셰이더 정적 검사와 W3C Table 15.4.1 구조체 정렬 리플렉션을 담당하는 `ranlexer/wgsl`
- 더 많은 프로젝트와 글: **[chaxus.com](https://chaxus.com/)**

## 라이선스

MIT — [LICENSE](LICENSE)와 [NOTICE](NOTICE)를 보세요. 제작 [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
