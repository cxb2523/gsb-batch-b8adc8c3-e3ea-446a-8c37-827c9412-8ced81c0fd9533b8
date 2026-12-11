# 2026-11-28 全项目体检与三阶段优化（Bug 修复、构架边界、GPU/CPU/构建瘦身）

## 1. 背景

仓库已完成 WebGPU-only 迁移、GPURenderBundle、存储缓冲合批、静态阴影缓存、离散 LOD 与 `shader-f16` 等阶段性优化，但在全仓深度体检中仍发现几类明显短板：

- **运行时隐藏 Bug**：音频 3D 空间化路由条件写反（`systems/audio.ts`）、中继器循环音句柄写错对象导致循环音泄露与断开音效失效、敌人速度字段未初始化导致 `NaN` 调制；玩家死亡落地状态位写反（`systems/player.ts`）；启动 `Promise.allSettled` 吞掉异常导致 `showBootError` 不生效（`src/main.ts`）；室内盒只传第 1 个导致多室内区域湿地 SSR 渗漏。
- **层级边界与显存释放**：`gpu/custom-specs.ts` 反向导入 `world/seabirds.ts`、`props/kit.ts` 与 `props/builders-rail.ts` 反向导入 `systems/weapon/model-kit.ts`、`systems/input.ts` 导入 `systems/audio.ts` 常量；`gpu/` 各缓存 `dispose()` 遗漏销毁几何体、骨骼、实例、自定义 uniform 缓冲与烘焙临时贴图。
- **构建产物与启动期**：入口加载了未使用的 Tailwind CSS v4 与 24 个 `.woff2`（含西里尔/越南/中文无用子集）；Service Worker `PRECACHE` 塞进 82 个文件（含 50+ 个未用到的图标 chunk）；`loadBakeCache()` 与渲染模块串行加载；`baker` 每张材质单独提交 4 次 `queue.submit()`。
- **GPU 渲染与后处理**：天空最先画（`depthCompare: 'always'`）浪费全屏片元且地平线以下仍跑 21–42 次云层采样；阴影 PCF 用手动 `textureLoad + step` 16 tap 而非硬件 2×2 双线性 `textureSampleCompareLevel`；`localLum` 9×9（81 tap，`rgba16float`）过重；整帧拆分 4–6 次 `queue.submit()`；质量档 `msaa` / `volSteps` / `motionBlur` / `bloom` / `planar` 未完整接通 GPU。
- **CPU 热路径与几何内存**：反射预处理每帧额外跑 1–2 次完整 `extractScene()`；动态特效插入会右移静态世界项 `slot` 导致 `worldBundle` 重建；`merge()` 与混合静态合并调用 `.toNonIndexed()` 导致 3–6× 顶点膨胀；港口/河岸远景合在单一大包围球里无法视锥剔除；粒子、系船缆、`Skeleton.update()`、`physics.lineOfSight` 存在每帧临时分配；登船倒计时期间 `setObjective()` 频繁触发 `offsetWidth` 同步回流。

## 2. 思考与评估

按风险从低到高、收益可验证的原则分三批推进，不牺牲画质（画质旋钮只走质量档）：

1. **第一批（正确性 + 边界 + 构建瘦身）**：先修音频/物理/启动 Bug 和 GPU 资源释放，再清理反向依赖并加守卫测试，最后移除 Tailwind、裁剪字体与 SW 预缓存并并行启动加载。
   - 否决方案：删掉 `three-oracle` 依赖 → **不删**。它是 `devDependency`（不进生产包），10 个 `math/*.parity.test.ts` 与 `three/constants.parity.test.ts` 依赖它与真 `three@0.180.0` 对拍。
2. **第二批（GPU 着色器、Pass 调度与质量档接通）**：天空后置 Early-Z、硬件对比采样 PCF、可分离 `localLum`（9+9 `r16float`）、AO `rg8unorm`、整帧单次 `queue.submit()`、多室内盒下发与质量档接通。
   - 保持画质不变：所有 guards.test.ts 锁定的亮度/对比度/曝光/云投影参数不动；硬件 2×2 PCF 搭配 12/8 tap Vogel 盘在保持半影平滑度的同时大幅减少纹理抓取。
3. **第三批（CPU 热路径、Bundle 稳定性与索引几何）**：静态不透明项优先连续分配 `slot` 保住 `worldBundle` 命中；反射只收集可见 `owner` id；`merge()` 与 `boxGeometry` 保留索引缓冲；远景按方位/象限拆分支持视锥剔除；粒子/刚体/系船缆/物理 LOS 零分配改造；登船倒计时静默更新免回流。
   - 否决方案：跳过 `hand-model.ts` 索引化 → 通过适配 `mirrorX` 索引翻转，既保住了左手绕向正确，又消除了手部与枪械模型的非索引膨胀。

## 3. 做法

按 5 个语义提交依次落地在分支 `perf/audit-optimizations`：

- **`bb52e21` — Bug 修复**：
  - `src/engine/systems/audio.ts`：修正 `playOneShot` 空间化判断（`Boolean(ke) && pe.bus === 'world'`）、修复 `relay_hum` 句柄存到 `RelayHum.h`、初始化 `TrackState.speed = 0`，并在 `audio.test.ts` 补充 3 条回归单测。
  - `src/engine/systems/player.ts`：修正死亡态 `wasOnGround = Boolean(hit && hit.onGround)`。
  - `src/main.ts`：改用 `.catch((err) => chrome.showBootError(err))`。
- **`d544cfb` — 层级边界与显存释放**：
  - 抽出 `src/engine/core/seabird-spec.ts` 断开 `gpu/ → world/` 反向依赖；`systems/input.ts` 内置输入常量与 `audio.ts` 解耦；在 `guards.test.ts` 新增 `gpu/` 层级守卫测试。
  - 补齐 `geometry-cache.ts`（含 `extra` 字节统计）、`scene-draw.ts`、`baker.ts`、`renderer.ts` 的 `dispose()` 显存与定时器清理。
- **`f0ea68e` — 构建瘦身、启动并行与烘焙合批**：
  - 移除 `tailwindcss` / `@tailwindcss/vite`；裁剪 `src/fonts.css` 至拉丁子集并合并 `Big Shoulders Display` 变量字体规则（`.woff2` 24 → 8）；`vite.config.ts` 的 SW `PRECACHE` 改为沿入口静态导入闭包收集（82 → 14 文件）。
  - `src/engine/boot.ts` 并行 `loadBakeCache()` 与渲染模块加载；`core/bake-cache.ts` 按过期模块 URL 前缀精准清理避免多图切换误删并在启动后清空内存缓存；`gpu/textures.ts` 与 `gpu/baker.ts` 将 3 条 mip 链合并进同一次 `queue.submit()` 并缓存 mip bind group。
- **`dea21fd` — GPU 着色器、后处理与单次提交**：
  - 天空：`sky/common.wgsl` 地平线以下跳过云层；`sky.ts` 改 `depthCompare: 'less-equal'` 与 3 槽位零分配更新；`scene-draw.ts` 增加 `betweenOpaqueAndBlended` 回调将天空置于不透明之后、半透明之前。
  - 场景与水面：`scene/lighting.wgsl` 改硬件 `textureSampleCompareLevel`（近级 12 tap / 远级 8 tap）；`scene/draw.wgsl` 阴影评估移到 `discard` 之后并背光门控、三平面轴权重 > 0.005 门控；`water/apron.wgsl` 复用 `d1.r` 去重采样、`maskAt` 边界早退；`water/water-light.wgsl` 点光距离/背面早退。
  - 后处理与帧调度：新增 `post/local-lum-h.wgsl` 与 `post/local-lum.wgsl` 组成可分离 9+9 模糊（`r16float`），`aoA`/`aoB` 降为 `rg8unorm`；`post/vol.wgsl` 循环外提正交阴影矩阵、接入多室内盒与 `volSteps`；`post/composite.wgsl` 接入多室内盒防室内湿地 SSR 渗漏并在开启平面反射时跳过重复地面 SSR；`post/grade.wgsl` 预乘 `SL_AGX_INSET` 且 `tBlurAt` 按 `uAds` 门控；`post.ts` 增加参数脏检测、静止相机跳过 `motion`、关闭 bloom 跳过 `up`/`streak`；`renderer.ts` 将阴影 + 双反射 + mip + 主场景 + 视图模型 + 后处理合并为 **1 次 `queue.submit()`**，无动态阴影且命中静态缓存时跳过 16 MB 拷贝，去掉 MSAA 颜色附件未用的 `TEXTURE_BINDING`；`render/index.ts` 将质量档参数与全部 `interiorBoxes` 接通 GPU。
- **`b89fc41` — CPU 热路径、RenderBundle 稳定性与索引几何**：
  - `render/extract.ts` 新增 `collectVisibleOwners()` 并在 `render/index.ts` 反射预处理复用按槽位 `Set`，省去每反射帧 1–2 次完整 `extractScene()`。
  - `gpu/scene-draw.ts` 改为先给静态不透明世界项连续分配 `slot`（保障 `worldBundle` 不被动态物体增减打断）、按帧缓存 `computeStaticShadowSig`、`writeNormalMatrix` 单位阵快路径（顺带修了一处包围球世界 y 变换 `e[0]*lx` → `e[1]*lx`）。
  - 新建 `src/engine/core/geometry-merge.ts` 保留索引几何并断开 `props/ → systems/` 依赖（`guards.test.ts` 新增守卫）；`props/kit.ts` `boxGeometry` 改为索引网格；`core/prelude.ts` 混合合并改为补顺序索引而非 `.toNonIndexed()`，静态合并区块加 `matrixAutoUpdate = false`；`math/stubs.ts` `Skeleton.update()` 复用模块级 scratch `Matrix4`。
  - `systems/particles/{store,layer,rigid}.ts` 零分配改造与刚体脏标记；`world/mooring.ts` 预计算 `RING` 三角表并零分配更新；`world/harbour-skyline.ts`（5 方位分批）与 `world/inland-backdrop.ts`（4 象限分批）支持视锥剔除；`physics/index.ts` `lineOfSight()` 零分配首次命中早退；`lurcher.ts` / `combat.ts` 复用预计算射线结果；`hud/index.ts` / `game.ts` 登船倒计时静默更新免 `offsetWidth` 回流。

## 4. 问题与解决

- **`src/engine/systems/weapon/hand-model.ts` 与 `spike-diag.test.ts`**：`merge()` 保留索引后，左手镜像 `mirrorX()` 原先按非索引每 3 顶点交换绕向，导致左手三角形朝向检测跌到 0.603。修正 `mirrorX()` 在存在 `geo.index` 时直接翻转索引对，同步让 `spike-diag.test.ts` 支持索引几何遍历后全部 5 项通过。
- **`src/engine/gpu/scene-draw.ts`**：重写 `prepare()` 时核对 diff 发现原始包围球世界坐标 y 分量误用了 `e[0] * lx`（正确应为列主序第 1 行 `e[1] * lx`），已一并修正。
- **`src/engine/systems/audio.test.ts`**：测试假 `AudioContext` 补 `createWaveShaper()` 桩，测试改用 `bus: 'world'` 的 `shell_bounce` 与真实 `GameEvents.GameState` / `ObjectiveDone` 触发中继器循环音生命周期。
- **云端 Linux VM 无硬件 GPU 的 WGSL 验证**：本地 `/usr/bin/google-chrome` 跑完整 E2E `?shadercheck=1` 时，SwiftShader 在加载完整场景 + 62 个着色器下触发 `Device was destroyed`。改用拦截 `/src/main.ts` 仅加载 `allShaderSources()` 的方式驱动真实 Chromium Tint 逐一编译全部 62 个 WGSL 模块，确认 0 报错。

## 5. 验证

在云端 Linux VM（Node 22、pnpm 11.6、无硬件 GPU）实测结果：

- **类型检查**：`pnpm typecheck` 通过（0 错误）。
- **格式化检查**：`pnpm fmt:check` 通过。
- **单元测试（含 `three-oracle` 对拍与层级守卫）**：`pnpm test` — **81/81 测试文件、474/474 用例全部通过**（含新增音频、层级守卫、`collectVisibleOwners`、`worldBundle` 槽位稳定性测试）。
- **WGSL 着色器编译（真实 Chromium Tint）**：逐一编译 `allShaderSources(false)` 全部 **62 个着色器模块**，**0 编译错误**（`vol.wgsl` 等 `f16` 变体人工核对类型转换完备）。
- **生产构建与包体变化**：`pnpm build` 通过（6.92 s）：
  - 入口 JS：`~94 kB` → **`62.05 kB`**（gzip `14.19 kB`）
  - 字体 `.woff2` 数量：`24` → **`8`**
  - Service Worker `PRECACHE` 文件数：`82` → **`14`**，`dist/sw.js` 仅 `2.91 kB`
  - `dist/` 总大小：`1.8 MB`
- **未在当前环境验证的项**：
  - 完整 Playwright E2E（依赖无头环境完整渲染，`ci.yml` 将在 PR 上执行）；
  - 真机硬件 GPU 的 `pnpm bench` 交替跑分（无头云端 VM 仅 SwiftShader 软件渲染，无法测出真实的 GPU p50/p95 与 120 FPS 收益）。

## 6. 遗留

- 在带真实硬件 GPU 的开发机（Mac / 桌面显卡）上运行 `pnpm bench --uncapped --dpr 1` 和 `--dpr 2`，与 `main` 基线交替跑分补录 GPU p50/p95 及单次 `queue.submit()` 实测数据。
- `shader-f16` 变体着色器在支持 `shader-f16` 的真机 GPU 上随 `?shadercheck=1` 自动复验一次。
- 后续仍可推进的架构项见 `docs/architecture.md`（拆分超大文件 `game.ts` / `hud/index.ts`、`GameContext` 收敛、Worker / OffscreenCanvas 渲染）。
