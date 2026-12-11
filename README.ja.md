# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-GitHub-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <b>日本語</b> |
  <a href="README.es.md">Español</a> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

封鎖線が張られた。\
中の機械は、最後の命令をまだ実行している。\
雨。貨物ヤード。キーカード一枚。\
ビーコン三つ、電源二系統。\
待ってはくれない、一艘のボート。

3 つのミッション、5 つの武器、無料。ページを開けば、もう中にいる。

**プレイ：** [cordon.chaxus.com](https://cordon.chaxus.com)

## ゲーム

封鎖線の内側では、機械は最後に受けた命令に従い続けます。雨の港で 3 つのミッションを順番に進め、各出口が次へつながります。

| ミッション                    | 目標                                                                |
| ----------------------------- | ------------------------------------------------------------------- |
| **貨物ヤード**（North Spur）  | ゲートのキーカードを取り、ゲートパネルを長押しして充電する          |
| **港湾事務所**（North Basin） | ビーコンを 3 つ停止する                                             |
| **Pier 9**（コンテナヤード）  | 電源を 2 系統切断し、信号マストのコアを破壊して、時間内に船へ逃げる |

武器は 5 丁：**TR-4** アサルトライフル、**VX-9** サブマシンガン、**M87** ポンプショットガン、**P12** サイドアーム、
スコープ付き **KR-338** ボルトアクション狙撃銃。弾薬箱と医療キットはワールドに表示され、使用キーで取得します。
デイリーラン、チャレンジ、8 言語、アクセシビリティ設定もあります。

### 操作

|                                | キーボード／マウス                  | ゲームパッド         | タッチ                        |
| ------------------------------ | ----------------------------------- | -------------------- | ----------------------------- |
| 移動／視点                     | `W` `A` `S` `D`／マウス             | スティック           | 左親指／右親指                |
| 射撃／照準                     | 左／右ボタン                        | RT／LT               | `FIRE`／`AIM`                 |
| リロード                       | `R`                                 | `X`                  | `RLD`                         |
| 使用／取得                     | `E`（目標は長押し、拾得はタップ）   | `Y`                  | `USE`（範囲内で表示）         |
| ジャンプ、スプリント、しゃがみ | `Space`、`Shift`、`C` または `Ctrl` | A、L3、B             | `JUMP`                        |
| 武器                           | `1`–`5`、ホイール、`Q` 前の武器     | 十字 → 次、↓ 前      | 武器ストリップをタップ        |
| 近接、射撃モード               | `F` または `V`、`B`                 | RB または R3、十字 ← | モードボタン（ライフル、SMG） |
| グレネードランチャー、EMP      | `G`、`T`                            | LB、十字 ↑           | —                             |
| 一時停止                       | `Esc` または `P`                    | Start                | `II`                          |

キーは設定で再割り当てできます。画質、視点感度、視野、Y 反転、エイムアシスト（既定オフ）、音量、無線ボイス、言語、
マップ、ミューテーション、フルスクリーン、アクセシビリティもここです。スマホは横向きがおすすめです（縦向きも可）。

## 言語

英語、简体中文、日本語、Español、Português、한국어、Deutsch、فارسی。

## 技術解説とツールチェーン

- **[WebGPU in Practice: Architecture, WGSL Engineering, and Shipping the Cordon Browser FPS](https://chaxus.com/notes/cordon/)** — Cordon のレンダリングパイプライン、WGSL エンジニアリング、フレーム時間計測の解説
- **[ranlexer](https://github.com/chaxus/ranlexer)**（[オンライン Playground](https://chaxus.github.io/ranlexer/)）— Cordon のシェーダー静的解析と W3C Table 15.4.1 構造体アライメント反射を支える `ranlexer/wgsl`
- その他のプロジェクトと記事は **[chaxus.com](https://chaxus.com/)**

## ライセンス

MIT — [LICENSE](LICENSE) と [NOTICE](NOTICE) を参照。作者 [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon)。
