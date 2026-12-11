# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-GitHub-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <b>简体中文</b> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

探索下一代 Web 图形渲染管线的 3D FPS 游戏。完全基于 WebGPU 构建，舍弃向后兼容性以追求极致渲染性能与现代化着色器特性；包含三张完整关卡地图，无需下载，打开网页即可畅玩。

**游玩：** [cordon.chaxus.com](https://cordon.chaxus.com)

## 游戏

封锁线内，机器仍在执行最后一条命令。雨夜港口三条任务按顺序进行，每关出口通向下一关：

| 任务                        | 目标                                         |
| --------------------------- | -------------------------------------------- |
| **货场**（North Spur）      | 拿到闸门门禁卡，长按闸门面板充能             |
| **港务办公**（North Basin） | 关闭三个信标                                 |
| **9 号码头**（集装箱堆场）  | 切断两路供电、摧毁信号桅杆核心，按时逃到船上 |

五把武器：**TR-4** 突击步枪、**VX-9** 冲锋枪、**M87** 泵动霰弹枪、**P12** 手枪，以及带瞄准镜的 **KR-338** 栓动狙击。
弹药箱与医疗包在世界中有标记，用交互键拾取。另有每日挑战、挑战模式、八种语言与无障碍选项。

### 操作

|                  | 键鼠                            | 手柄                      | 触控                     |
| ---------------- | ------------------------------- | ------------------------- | ------------------------ |
| 移动 / 视角      | `W` `A` `S` `D` / 鼠标          | 摇杆                      | 左拇指 / 右拇指          |
| 开火 / 瞄准      | 左键 / 右键                     | RT / LT                   | `FIRE` / `AIM`           |
| 换弹             | `R`                             | `X`                       | `RLD`                    |
| 使用 / 拾取      | `E`（目标长按，拾取点按）       | `Y`                       | `USE`（进入范围后出现）  |
| 跳跃、冲刺、蹲下 | `Space`、`Shift`、`C` 或 `Ctrl` | A、L3、B                  | `JUMP`                   |
| 武器             | `1`–`5`、滚轮、`Q` 上一把       | 十字键 → 下一把，↓ 上一把 | 点按武器条               |
| 近战、射击模式   | `F` 或 `V`、`B`                 | RB 或 R3、十字键 ←        | 模式按钮（步枪、冲锋枪） |
| 榴弹发射器、EMP  | `G`、`T`                        | LB、十字键 ↑              | —                        |
| 暂停             | `Esc` 或 `P`                    | Start                     | `II`                     |

按键可在设置里重绑。设置还包括画质、视角灵敏度、视野、倒转 Y、辅助瞄准（默认关）、音量、电台语音、语言、地图、突变、
全屏与无障碍。手机建议横屏，竖屏也可玩。

## 语言

英语、简体中文、日本語、Español、Português、한국어、Deutsch、فارسی。

## 工程笔记与工具链

- **[WebGPU 实战指南：从架构原理、WGSL 工程化到 Cordon 浏览器 FPS 落地](https://chaxus.com/cn/notes/cordon/)** — 记录 Cordon 背后的管线架构、WGSL 工程化与性能复盘
- **[ranlexer](https://github.com/chaxus/ranlexer)**（[在线演练场](https://chaxus.github.io/ranlexer/)）— 支撑 Cordon 着色器静态校验与 W3C Table 15.4.1 结构体字节对齐反射的 `ranlexer/wgsl` 工具库
- 更多项目和文章见 **[chaxus.com](https://chaxus.com/cn/)**

## 许可

MIT — 见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。作者 [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon)。
