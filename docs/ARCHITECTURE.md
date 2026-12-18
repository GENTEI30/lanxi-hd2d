# 架构说明 · ARCHITECTURE

本文档描述《歧路旅人：岚溪纪行》的分层、数据流、渲染管线与扩展方式。目标是让后来者（或下一个迭代的自己）能在不读完全部源码的前提下：改地图、加建筑、加敌人、调节平衡、替换渲染参数。

---

## 1. 设计原则

1. **零第三方依赖、零构建步骤**：浏览器直接执行原生 ES Modules；Node 只用于静态服务器、资产管线与测试。新增内容不需要 `npm install`，也不引入任何框架。
2. **纯逻辑与表现分离**：`battle.js`、`story.js`、`data/maps/*`、`helpers.js` 不触碰 DOM / WebGL，可直接在 Node 里单测；`renderer.js`、`scene.js`、`ui/*` 只负责表现。
3. **数据驱动**：地图（地形格子、石阶、桥、建筑、道具、NPC、交互物、触发器、出生点）全部是 `src/data/maps/*.js` 里的数据；文本与数值集中在 `story.js`。
4. **模型是可复用工厂**：建筑、道具、桥不是预先烘焙的模型文件，而是往 `MeshBuilder` 写面的函数，按地图数据摆放——同一座房子可以摆到任何地图、任意基座高度、任意旋转。
5. **资产程序化生成**：像素图由 `tools/asset_pipeline/*.py` 用 Pillow 从零绘制，清单 `manifest.json` 驱动加载。
6. **可测性内建**：`window.__game` 暴露调试接口；渲染器支持灰盒（graybox）着色；e2e 不依赖任何 TCP 端口。

依赖方向（无环）：

```
main.js
  ├─ core/*        (gl, shaders, renderer, input, math, text)      不知道游戏内容
  ├─ assets.js
  ├─ data/maps/*   (helpers ← village / wild)                      纯数据
  ├─ world/*       (mesh, models/*, scene, forest, actors, effects) 依赖 core/math、data/maps/helpers
  ├─ game/*        (story, battle, save, world, game)               仅 game.js 依赖 ui / world / 音频
  ├─ ui/*          (ui, battle_view)                                依赖 story、battle 只读
  └─ audio/audio.js
```

---

## 2. 启动与主循环（`src/main.js`）

1. `createGL(canvas)` 取得 WebGL2；失败则在启动幕显示原因。
2. `new Assets(gl)` → `assets.load('./assets/')` 读取 `manifest.json`，并行加载贴图 / 精灵表，并 `ensureMarkers(assets)` 生成运行时标记（`!` / `♥` / 石灯）。
3. `new Renderer(gl, canvas, assets)`；`resize()` 监听窗口尺寸，DPR 上限 1.75。
4. `Input`、`GameAudio`、`UI`、`World(assets, renderer)`、`Game({ui, audio, world, renderer, input})`。
5. `game.boot()`：预载村庄并显示标题；音频在首次按键 / 点击时解锁（浏览器自动播放策略）。
6. `requestAnimationFrame` 主循环：`dt = clamp(Δ, 0, 0.05)` → `game.update(dt, time, input)` → 重置动态批次 → `game.render(time, dt, batches)` → `input.endFrame()` → `audio.update()`。
7. `window.__game = { game, world, renderer, assets, audio, ui, input, gl, batches, battleView, ready:true, setGraybox, toggleGraybox, time, frames }`。所有自动化与灰盒校验都通过它完成。

---

## 3. 坐标与单位约定

| 量 | 值 / 约定 |
| --- | --- |
| 格宽 `TILE` | 2 世界单位；世界坐标 `wx = tileX × 2`，`wz = tileZ × 2` |
| 朝向 | `+x` 向东（右），`+z` 向南（朝向镜头），`-z` 向北（屏幕上方 / 远处）；摄像机在主角南侧上方俯视 |
| 台地层高 `STEP_H` | 0.9 世界单位；格子高度 `h` 为整数层级（0=低地，1=台地，2=上院，3=望山丘），世界高度 `y = h × STEP_H` |
| 可跨越高差 `MAX_STEP` | 0.51：普通格之间只允许同级移动；石阶格高度取 `lowH + 0.5`、桥面为桥面高度，从而恰好衔接一级台阶 |
| `groundYAt(map, wx, wz)` | 石阶按坡向（`dir: N/S/E/W`）线性插值 `(lowH + p) × STEP_H`；桥面为 `h × STEP_H + arch × sin(π·u)`（`u` 沿桥轴 0→1）；其余为 `h × STEP_H` |
| 建筑基座 `baseY` | 以「层级」为单位（`buildBuilding` 内部乘 `STEP_H`）；`x, z` 是建筑足迹中心 |
| 模型局部坐标 | 正面朝 `+z`；`mb.rotateY(a)` 右手系：`(x, 0, z) → (x·cos a + z·sin a, 0, −x·sin a + z·cos a)` |
| 贴片宽高 | `CHAR_W = 1.5` 世界单位（角色）；`FEET_MARGIN = 0.065` 让脚底略入地避免悬浮 |

---

## 4. 地图数据模型（`src/data/maps/`）

### 4.1 `helpers.js` —— 地形工具与规则

- `createMap(def)` 生成地图对象：`heights: Float32Array(W·H)`、`surfaces: string[]`、`stairs` + `stairIndex`、`bridges`、`waterBodies`、`colliders`、`props`、`trees`、`buildings`、`npcs`、`interactables`、`triggers`、`spawns`、`encounterCells`、`leafLitter`。
- 写格子：`setTile(map, x, z, h, surface)`、`fillRect(map, x0, z0, x1, z1, h, surface)`。
- 石阶：`addStairsRect(map, x0, z0, x1, z1, dir, fromH, style)`——`dir` 是**上坡方向**（`'N'` 表示北高南低），`fromH` 是低侧层级，石阶格登记高度 `fromH + 0.5`。
- 水体：地图定义 `waterBodies: [{ id, level, flow:[fx,fz], speed, deep, shallow, foam, glint, cells:[[x,z]…] }]`，`finalizeWaterBodies(map)` 生成 `cellSet` 供 O(1) 查询；`waterBodyForCell` / `isBridgeCell` / `isStairCell`。
- 通行规则：`isFloor`（非 `water / cliff / void`）→ `canStep(map, x0,z0, x1,z1)`（四邻、均可行走、高差 ≤ `0.51`）→ `floodFill` → `unreachableTiles(map, startTx, startTz)`（单测与构建期校验用）。
- 站立判定：`canStandAt(map, wx, wz, radius=0.34)` = 地形可站 + 未被 `colliders`（圆 / 矩形，含角色半径）阻挡；`blockedByCollider` 单独检测碰撞体。
- 遭遇区：`collectEncounterCells(map)` 收集全部 `tallgrass` 格写入 `map.encounterCells` / `encounterSet`（场景装配调用一次）。
- 几何：`worldToTile`、`tileCenter`、`groundYAt`。

### 4.2 地图定义字段

```js
createMap({
  id, name, subtitle, chapterLabel,
  width, height,                 // 格数
  music: 'village' | 'wild',     // 配乐轨
  ambient: { leaves, fireflies, mist, tint },   // 飘叶种类 / 萤火数量 / 雾密度 / 调色预设 warm|cool
  groundTheme: { base, rim, path, stone, plaza, field, sand, tallgrass }, // 贴图键或键数组（按 hash 选）
})
```

地图对象上最终挂载：

| 字段 | 说明 |
| --- | --- |
| `buildings[]` | `{ id, type, name, footprint:[x0,z0,x1,z1], x, z, baseY, rot?, sign?, ... }`；`type` 对应 `models/buildings.js` 的 `BUILDERS` |
| `props[]` | `{ type, x, z, ...参数 }`；`type` 对应 `models/props.js` 的 `PROPS` |
| `bridges[]` | `{ id, kind:'stone'\|'wood', axis:'x'\|'z', arch, tiles:{x0,x1,z0,z1}, ... }` |
| `trees[]` | `{ kind, x, z, scale, collider }`（kind 为 `tree_*` 贴图键后缀：`maple_red`、`ginkgo`、`pine`、`bamboo` …） |
| `colliders[]` | `{ type:'circle', x, z, r }` 或 `{ type:'rect', x0, z0, x1, z1 }` |
| `npcs[]` | `{ id, name, x, z, facing, dialogue, marker?, range? }`；`dialogue` 是 `getDialogue` 的 id |
| `interactables[]` | `{ id, type, x, z, range, label }`；非 chest 的交互物查 `getDialogue('obj_' + id)` |
| `triggers[]` | `{ id, type:'exit'\|'boss', rect:[x0,z0,x1,z1], targetMap?, targetSpawn? }` |
| `spawns{}` | `{ default, fromWild, fromVillage, checkpoint }` → `{ x, z, facing }` |
| `rimForest` | 边界林带（`wild`）：`{ seed, cellChance, kinds, exclude, scale }` |
| `leafLitter[]` | 落花/落叶堆：`{ x, z, r, kind:'red'\|'gold'\|'pink'\|'autumn' }` |
| `riverDecor` | 河道礁石与芦苇数量：`wild` 用 `{ rocks, reeds, seed }` |

### 4.3 两张地图要点

- **岚溪村** `village.js`（44×36，1050 个可站立格，高度含 0 / 0.5 / 1 / 1.5 / 2 / 2.5 / 3）：南低北高，主轴折线攀升；6 组石阶以上共 10 格石阶；东侧溪涧（x=23 纵贯）+ 月沼；溪上木桥把东西台地连成环；共 8 座建筑（守火祠、茶肆「歇云居」、铁匠铺、百草庐、望山亭、三座民居），6 位村民。
- **雾隐山径** `wild.js`（56×44，1653 个可站立格，高度 0 / 0.5 / 1 / 1.5 / 2）：一条自西向东横穿全图的河流（`riverCenterAt(x)` / `riverHalfWidthAt(x)` 定义弯曲与宽度，共 144 个河格、x 覆盖 4..51），只在 x=26..28、z=20..25 的**石拱桥**（`arch: 0.62`）处可以过河；南岸山径 → 三岔口（西上小丘宝箱 / 东往河湾渡口与栈桥）→ 石牌坊 → 石桥 → 北岸台地 → 之字山径 → 祭坛高台（h=2）上的圣火祭坛与首领前庭；高草区 7 片共 151 格。

> 未连通区域会被单测 `tests/maps.test.js` 直接拦截（`unreachableTiles` 必须为空）。改动地形后先跑 `npm test`。

### 4.4 新增内容的检查清单

- **加一块地形**：在 `buildXxxMap` 里 `fillRect` / `setTile`；高一层需配 `addStairsRect` 或桥，否则不可达。四周建议留崖壁（`cliff`）或边界林带。
- **加 NPC**：`map.npcs.push({ id, name, x, z, facing, dialogue: 'xxx' })`，在 `story.js` 的 `getDialogue` 增加 `case 'xxx'`。
- **加交互物**：`map.interactables.push({ id, type, x, z, range, label })` + `getDialogue` 的 `case 'obj_<id>'` +（若为实体）在 `colliders` 加阻挡。
- **加宝箱**：`props` 里放 `P('chest', x, z, { id: 'chest_xxx' })`、`interactables` 加同样 id 的记录、`story.js` 的 `CHESTS` 加奖励；若含 `charm: true`，`KEY_ITEMS.mist_charm` 必须存在（`openChest` 会读取它的 `name`）。
- **加出口**：`triggers` 加 `{ id, type:'exit', rect, targetMap, targetSpawn }`，并在目标地图 `spawns` 定义同名出生点。

---

## 5. 场景装配（`src/world/scene.js` → `buildScene(map, assets)`）

`World.load()` 读入地图数据后调用 `buildScene(map, assets)`，再把返回的 `scene` 交给 `renderer.setScene(scene)`。装配步骤：

1. **地表与高差**：逐格生成顶面（按 `groundTheme` 选贴图，`hash2` 做稳定拼花）；高差边界生成台地侧壁 / 崖壁；越界处生成山体。
2. **水面**：每个水体生成一个网格（`id, pos, uv, shore, idx, count, uniforms, level`）：每格 4 个顶点、6 个索引，`shore` 为逐顶点岸线距离系数（0 远岸、1 贴岸），供着色器做深浅过渡与泡沫；只从真实水面格生成河道礁石与芦苇，并避开桥面。
3. **石阶**：按 `stairs` 生成踏步盒体（每级一个台阶）。
4. **桥**：`buildBridge(mb, fx, map, b)` → `buildStoneBridge` / `buildWoodBridge`，桥面两端落在岸上，`arch` 与 `groundYAt` 的公式一致。
5. **建筑**：`map.buildings` 逐个 `buildBuilding(mb, fx, b)`。
6. **道具**：`map.props` 逐个 `buildProp(mb, fx, p, env)`；`env` 提供 `at(x,y,z)`（把局部坐标随道具 `rot` 变换到世界）、`texKey`（动态牌匾文字）、`size`。
7. **树与边界林**：`map.trees` + `generateRimForest(map)` 生成 `scene.trees`（`{ kind, x, z, scale, collider, y, placed }`），是否落在可站立/可站立+格内由装配阶段判定（`placed`），入地高度由 `groundYAt` 计算。
8. **特效清单 `fx`**：`{ lights, glows, flames, smokes, falls, items, decals, motes }`，由模型工厂通过 `common.js` 的 `addLight / addGlow / addFlame / addSmoke / addItem / addDecal` 累积；`motes` 来自 `leafLitter`（飘叶半径、速率、顶层高度）。
9. 返回 `{ map, fx, meshes, water, trees, ambient, stats: { verts, buckets, trees, lights, items, decals } }`。

`meshes` 每项 `{ tex, positions, normals, uvs, colors, count }`（`Float32Array`），`count` 为顶点数，`colors` 为 RGBA（rgb 染色、a 自发光系数）。场景装配是确定性的：同一地图重复构建得到完全相同的 `stats`（单测有断言）。

---

## 6. 模型工厂与 `MeshBuilder`（`src/world/mesh.js`、`src/world/models/`）

### 6.1 MeshBuilder

- 变换栈：`push() / pop() / moveTo(x,y,z) / rotateY(a) / translate(x,y,z)`；`tp / tn` 把局部点 / 法线变换到世界。
- 图元：`vert`、`tri`、`quad`（自动 UV = 边长 × `uvScale`）、`quadUV`（显式 UV 或 `uvRect`）、`box`、`cylinder`、`cone`；`merge(other)` 合并另一构建器。
- **按贴图分桶**（`Map<texKey, bucket>`）；`finalize()` 输出 `meshes`。顶点色 `colOf(tint)`：传 `[r,g,b]` 时自发光为 0，传 `[r,g,b,a]` 时第 4 分量为自发光系数（>1 的 RGB 可提亮）。
- `box(tex, x0,y0,z0, x1,y1,z1, o)` 的面规则：默认生成前/后/右/左/顶 5 面（`noTop` 去顶，`bottom: true` 加底，`noFront/noBack/noLeft/noRight` 去面）；每一面 `o.front / back / left / right / top` 可以是：
  - `true` → 仅开启该面，沿用主贴图 `tex`（**不是**贴图键）；
  - `'some_tex'` → 该面改用此贴图；
  - `{ tex, tint, uvScale, em, uvRect }` → 逐面覆盖。
  - 另有 `o.tint / o.em / o.uvScale`（全局）与 `o.topTint / o.bottomTint / ...`（按面染色）。`o.noBottom` 等 `no<Face>` 关闭对应面。
- 通用构件（同文件导出）：`chineseRoof(mb, o)`（四坡/攒尖/悬山凹曲屋顶+翼角起翘+正脊脊饰）、`gableEnd`、`rock`、`railRun`。

### 6.2 模型工厂

| 工厂 | 位置 | 说明 |
| --- | --- | --- |
| `buildBuilding(mb, fx, b)` | `models/buildings.js` | 按 `b.type` 派发到 `BUILDERS`：`shrine / house / herbHut / pavilion / teaHouse / smithy / altar` 等。内部 `mb.push(); mb.moveTo(b.x, baseY, b.z); mb.rotateY(rot); 工厂(ctx); mb.pop();`；`ctx = { mb, fx, w, d, b, baseY, at(x,y,z) }`，`at` 把局部坐标换算到世界（放灯 / 粒子用）。 |
| `buildProp(mb, fx, p, env)` | `models/props.js` | 按 `p.type` 派发到 `PROPS`：`gate / ruin_gate / ruin_pillar / stone_lantern / chest / pier / pier_sign / signpost / boulder / basket / herb_rack / prayer_flags / lotus / reeds / reeds_b / waterfall / well / notice_board / market_stall / tea_table / bench / flower_pot / brazier / hay_bale / crates / barrel / fence / bamboo_fence / railing / dock / laundry / anvil / weapon_rack / banner_pole / offering_rope / pond_rock / stream_rock …`；`buildProp` 返回 `false` 表示类型未注册（**地图里用到的每个 `prop.type` 都必须有工厂**，否则会出现有碰撞体却没有外观的隐形障碍——单测逐个类型拦截）。 |
| `buildBridge(mb, fx, map, b)` | `models/bridges.js` | `kind === 'stone'` → 三孔石拱桥（望柱、栏板、桥头灯）；否则木桥（桥板、栏杆、桥墩）。`deckBase = getHeight(map, r.x0, r.z0) × STEP_H`，桥面按 `sin(π·u)` 拱起（与 `groundYAt` 一致）。 |
| 通用件 | `models/common.js` | 贴图键表 `T`、`addLight / addGlow / addFlame / addSmoke / addItem / addDecal`、`plaque`（文字牌匾）、`windowOnWall`、`doorOnWall`、`paperLantern`、`lanternAt`、`bannerCloth`、`fireBowl`、`stoneLantern`、`post`、`redColumn`；灯光色常量 `WARM_LIGHT / FIRE_LIGHT / SACRED_LIGHT / FORGE_LIGHT / SPIRIT_LIGHT`。 |

**新增一座建筑的流程**：在 `models/buildings.js` 写 `export function buildXxx(ctx) { const { mb, fx, w, d, baseY, b, at } = ctx; … }` → 注册进 `BUILDERS` → 在地图 `buildings` 里加 `{ id, type:'xxx', footprint:[x0,z0,x1,z1], x, z, baseY, sign }`。单测会遍历两张地图的全部建筑逐一构建，校验顶点数、坐标有限性、贴图键是否都在清单内。

---

## 7. 渲染管线（`src/core/`）

### 7.1 帧结构（`Renderer.render(time, dt, batches, lightLevels)`）

1. 更新相机（`_applyCamera`：`camGoal = target + (0, lift, −lead)`，俯角 0.6 rad，fov 30°，距离 26；`setCameraTarget` / `setFocusOverride`）。
2. 灯光挑选：按与焦点距离取最近 12 盏（`uLights[12]`、`uLightCol[12]`、`uLightCount`），强度随 `Effects` 的闪烁系数变化。
3. 场景直绘（`scene.meshes`，按桶 VBO 一次绑定）：`lit` 着色器（日光 + 天光/地光 + 点光 + 雾；顶点色 rgb 染色、a 自发光）。
4. `cutout`：角色、树木、粒子贴片（Alpha 裁切、写深度）。
5. `water`：每个水体。
6. `decal`：动态批次（阴影、落叶、薄雾，预乘 Alpha）。
7. `add`：动态批次（辉光、火焰、萤火，加色）。
8. 后处理（离屏 2× 超采样 → 合成到画布）：`bright`（阈值/膝点提取）→ `blur`（可分离高斯，两次）→ `copy` → `blurX / blurY`（移轴）→ `composite`（曝光、对比、饱和、分离色调 lift/gain、阴影/高光染色、暗角、颗粒、泛光叠加、移轴模糊混合、淡入淡出 `fade`、白闪 `flash`）。

`renderer.stats = { draws, items, batches, lights, tris }` 每帧刷新（e2e 用它确认场景真的在画）。

### 7.2 着色器（`src/core/shaders.js`，GLSL ES 3.00）

| 程序 | 用途 |
| --- | --- |
| `lit` | 地面 / 建筑 / 道具 / 桥：平行光 + 半球环境光 + 12 点光 + 距离雾；`uGraybox` 打开时输出灰模（漫反射转灰阶 + 轻微高光） |
| `water` | 水面：双流动噪声扰动法线、深浅渐变（`deep/shallow`）、岸线泡沫（`foam` + `shore`）、高光闪烁（`glint`）、点光反射；灰盒模式下同样退化为灰阶 |
| `cutout` | 角色 / 树 / 粒子：Alpha 裁切、受 `spriteLight` 与环境雾影响；可染色 |
| `quad` | 预乘 / 加色四边形贴片（阴影、落叶、雾、辉光、火焰） |
| `bright / blur / copy / composite` | 后处理链 |

`Renderer` 预设 `PRESETS.warm`（村庄：暖秋黄昏）与 `PRESETS.cool`（山径：冷雾清晨），每个预设约 30 个字段（`sunDir, sunColor, skyAmb, groundAmb, fogColor, fogDensity, tint, spriteLight, waterTint, exposure, contrast, saturation, bloomStrength, bloomThreshold, bloomKnee, vignette, grain, tiltAmount, tiltFocus, tiltBand, lift, gain, shadowTint, highlightTint, clear …`）。`setPreset(name, overrides)` 可现场覆盖任意字段调色；`graybox` 是独立于预设的开关（`setGraybox / toggleGraybox`），它把整个画面切到灰模以便检查形体、高差与遮挡关系，而不是只靠美术光影「糊」过去。

### 7.3 动态层（`src/world/effects.js`、`src/world/actors.js`）

- `QuadBatch(capacity)`：按贴图分组的动态四边形（每顶点 pos3 + uv2 + col4 = 9 floats），每帧 `reset()`；`batches = { cutout: QuadBatch, decal, add }`。
- `Effects(scene, assets)`：每帧 `update(dt, time, focus, cutout, decal, add)` 输出火焰/辉光/烟/瀑布/飘叶/萤火/薄雾，并回填 `lightLevels`（供灯光闪烁）；列表来自场景 `fx` 与 `motes`。
- `actors.js`：`drawFrame / drawActor(cutout, assets, sheet, facing, frame, x, gy, z, worldW, col)` 绘制 48×48 角色贴片（行序 down / left / right / up）；`drawShadow(decal, …)`；`drawMarker(cutout, key, x, headY, z, time, size, phase)` 绘制头顶标记（`_marker_exclaim`、`_marker_heart`、`_marker_stone`）；`animFrame(time, fps, frames, offset)`；`facingToward(x0, z0, x1, z1)` 自动朝向。

---

## 8. 游戏流程与状态（`src/game/game.js`、`world.js`）

### 8.1 `Game.mode`

`boot → title → explore ⇄ dialogue → battle → cutscene / ending → title`；`busy` 表示转场 / 演出锁定（此时忽略移动与交互输入，`fadeV` 控制黑幕）。

- **探索帧 `_exploreFrame`**：`world.update(dt, input, locked, party)` 移动主角与跟随者；更新交互目标 `_target = world.findTarget(flags, presentNpcs)`；处理 `confirm` 交互、`menu` 暂停；累计 `playtime`、每 25 秒自动存档；踩到触发器时：`exit` → `changeMap(targetMap, targetSpawn)`；`boss` → 若未击败且未交战中，播过场并开战。
- **对话**：`playDialogue(dlg, ctx, after)` → `ui.startDialogue(dlg)`；每句的 `act` 在显示到该句时执行一次；结束后（`ui` 关闭对话框后 `game.afterDialogue()`）恢复探索 / 继续演出 / 进结局。`story.js` 的对话脚本通过传入的 `game`（`setFlag / addItem / addKeyItem / addMember / saveGame / toast / audio / triggerEnding`）改状态。
- **遇敌**：在 `explore` 时若主角所在格属于 `encounterCells`，`encMeter` 累积，满则按 `ENCOUNTERS[mapId]` 权重随机抽取敌人组开战；离开高草或战斗结束后有冷却。
- **战斗**：`startBattle(ids, {boss})` → `new Battle(this.state, ids, {boss})` → `battleView.start(battle)`；`BattleView` 把键位转换为 `battle.act({cmd, skill?, item?, target?, boost?})` 并消费 `battle.events` 播动画 / 飘字 / 音效；结算面板确认后回调 `onBattleFinish(phase)`：
  - `victory`（普通）：回探索并提示奖励；首领：置 `bossDefeated`，播 `ending` 对话 → `triggerEnding()`；
  - `escaped`：回探索；
  - `defeat`：切回村庄 `checkpoint` 出生点，全队满体力，提示「在守火祠前醒来」。
- **结局**：`openEndingScreen()` 置 `endingSeen`、`ui.showEnding(state)`（统计、三人面板、制作字幕）；确认后回标题。
- **输入路由**：`game.update` 按 `mode` 分发到 `_titleFrame / _exploreFrame / _battleFrame / _cutsceneFrame` 等；`BattleView.update(input)` 独立处理战斗菜单（root / skill / item / target 四层状态机，数字键 1~5 直选指令，←→ 或 Q/Shift 调强化）。

### 8.2 `World`（`src/game/world.js`）

- `load(id, spawnKey, {snap})`：`buildXxxMap()` → `buildScene(map, assets)` → `renderer.setScene(scene)`、`renderer.setPreset(ambient.tint)`、`effects = new Effects(scene, assets)`；放置玩家与相机；`resetFollowers(party)`。
- `placePlayer(x, z, facing, snap)`：用 `canStandAt` 校验落点（调试传送 / 出生点）。
- `update`：八向输入归一化后按轴分步移动（`_moveAxis` 用 `canStandAt` 滑动碰撞，沿墙不卡死）；`groundYAt` 给玩家与跟随者贴地；跟随者沿主角轨迹延迟跟随（`_updateFollowers`）。
- `findTarget(flags, presentNpcs)`：在 `range` 内取最近的 NPC / 交互物（已用交互物 `used_<id>` 与已开宝箱 `chest_<id>` 跳过）。
- `triggersAt()`、`playerTile()`、`isEncounterCell()`、`drawActors(...)` 收集本帧要画的角色 / 阴影 / 标记。

### 8.3 剧情状态（`src/game/story.js`）

- 旗标（`state.flags`）：`talkedElder`、`liuTea`、`qinTip`、`shenLore`、`marketGift`、`enteredWild`、`zhiJoined`、`chest_chest_hill`、`chest_chest_grove`、`bossDefeated`、`endingSeen` 等。
- `objectiveFor(state)` 只读旗标返回 `{ title, text }`；`getDialogue(id, game)` 同时接受 `Game` 实例（读 `game.state`）或裸状态对象（`{ flags, party }`），方便单测。
- 数据表：`CHARACTERS`（含 `base` 与 `growth`，`statsFor(id, lv)` 按级计算并取整）、`ITEMS`、`KEY_ITEMS`、`ENEMIES`（含 `phases` / `extraSkills` / `aiPattern`）、`ENCOUNTERS`、`CHESTS`、`ENDING_CREDITS`、`ELEMENTS`。
- 常量：`MAX_BP = 5`、`MAX_BOOST = 3`、`MAX_LV = 12`、`expToNext(lv) = 30 + (lv − 1) × 26`。

### 8.4 战斗核心（`src/game/battle.js`）

- 构造：`new Battle(state, enemyIds, { boss?, seed?, canFlee? })`；读取 `state.party / chars / inventory / gold`，构造双方战斗单位（速度决定 `order`，带 ±6% 乱数）。`phase: ongoing → awaiting → victory / defeat / escaped`；`awaiting` 时 `current` 为等待指令的我方角色。
- 回合：`beginRound` 按速度排序；`_advance` 推进到下一个行动者（敌方自动 `_enemyAct`：首领按 `aiPattern` 循环、雾狼概率先「嚎叫」加攻、雾灵循环「雾触」、目标随机；破防者跳过行动并回满护盾）。
- 玩家指令 `act(action)`：`attack`（`1 + boost` 段，每段 `_hit`，每点强化多 1 段）、`skill`（校验技力 / 目标；`kind: attack / heal / sp / buff`；伤害与回复按 `1 + 0.18×boost` / `1 + 0.35×boost`）、`item`（扣库存并写回 `state.inventory`）、`defend`（`guarding` 使本回合受伤 ×0.5）、`flee`（非首领 68% 成功）。
- `_hit`：伤害 `= 攻 × 倍率(×1+0.18·boost) × 100/(100+防×1.15) × 浮动(0.93~1.07) × 1.15(弱点) × 1.3(破防中) × 0.5(防御)`；弱属性命中削 1 盾；护盾归零 → `broken` + `break` 事件。
- `_checkPhases`：在玩家行动结算后检查首领 `hp / maxHp ≤ phases[phaseIndex].at` → 切换到下一形态（`phaseIndex++`、改名 `雾魇·真姿`、替换 `weak / shield / atk / def / spd / curSkills`、清空 `tried`、发 `phase` 事件）。
- `_settle`：`victory` 累加金币与经验、按 `expToNext` 连续升级（升级回满体力/技力，生成 `rewards.levelUps`）、未升级者写回战后余量体力；`escaped` / `defeat` 给 0 奖励（`defeat` 时把存档中角色体力/技力回满）；结果写回 `state`，可在单测中直接断言。
- 事件流 `battle.events`（每次 `act` 开头清空）：`round / hit(amount, weak, broke, broken, hp, shield) / break / heal / sp / status / guard / skill / enemyTurn / enemySkill / skip / recover / phase / down / item / flee / end`。`BattleView` 与 e2e 都消费它。

### 8.5 存档（`src/game/save.js`）

- 键 `lanxi_save_v1`；`saveState(state)` 写入 `{ ...state, savedAt }`；`loadState()` 校验为对象且含 `party`，否则 `null`；`hasSave()` 仅反映持久化存储。
- `storage()` 用一次 `setItem/removeItem` 探测可用性；不可用或写入抛错（配额）时退化为模块级 `memory`，`saveState` 返回 `{ ok:true, memory:true }`。
- 读档后由 `Game.normalizeState` 修补缺失字段并夹取体力 / 技力 / 等级范围。

---

## 9. 界面与音频

- `ui/ui.js`：HUD（章节/地图名、当前目标卡、队伍栏含体力/技力条、叶币、小地图、底部按键提示）、对话（打字机、说话人徽标、`▼` 提示、逐句 `act`）、提示条 `toast(text, kind)`（`info / scroll / loot / party / key / danger / chest`）、暂停菜单（角色卡、行囊、重要之物、继续/保存/操作说明/返回标题）、结局画面。地图切换时 `banner` 横幅。
- `ui/battle_view.js`：敌方卡牌（名字、体力条、护盾点、弱点槽：已试出显示属性字、未试出显示 `?`）、我方卡牌（体力/技力/BP 圆点）、指令面板、技能/道具列表与说明、目标选择高亮、行动预览、战斗日志、结算面板（经验/金币/升级）。`lastResult` 供自动化读取，`start(battle)` 会清空上一场结果。
- `audio/audio.js`：`GameAudio` 用 WebAudio 实时合成 6 条曲子（`title / village / wild / battle / boss / ending`：五声音阶拨弦旋律 + 低音 + 和声垫）与 30 余种音效（`confirm / text / cancel / open / save / encounter / hit / slash / fire / water / wind / ice / nature / heal / buff / break / enemyHit / victory / defeat / transition / chest / levelup …`）。无任何音频文件。

---

## 10. 资产管线

- `tools/asset_pipeline/`：
  - `pixlib.py`：像素画布、调色、描边、抖动、噪声、写入 PNG 的公共库。
  - `hero_sprites.py`：`generated/hero_idle.png`（4×4，48×48，四向）与 `generated/hero_run.png`（6×4，48×48，四向跑步）。
  - `npc_sprites.py`：7 张 NPC 贴图（4×4，48×48，四向）。
  - `enemy_sprites.py`：`enemy_wisp` / `enemy_wolf`（64×64）与 `enemy_boss`（96×96）。
  - `nature_sprites.py`：`tree_*` / `bush_*` / `grass_*` 等。
  - `textures.py`：地表、台地侧壁、崖壁、屋顶、墙体、水面、粒子，以及 17 张中文招牌 / 幡旗（文字由运行时像素字体绘制或烘焙进图）。
- `tools/run_assets.mjs`：按 `MODULES` 顺序调用 Python（自动探测带 Pillow 的解释器，可用 `PYTHON=` 指定），每个脚本生成图片并合并写入 `public/assets/manifest.json`；`--list` 列出模块，`node tools/run_assets.mjs hero npc` 只跑指定模块。
- `tools/validate_assets.mjs`：校验清单字段、文件存在性、PNG 可读、尺寸与空文件告警。
- `tools/build_single.mjs`：单文件打包器——把 `src/` 的 28 个 ES Modules 转成「模块定义表 + `__require` 运行时」的经典脚本，内联 `style.css` 与全部资产（data URL）到 `dist/lanxi-hd2d.html`。`Assets.load()` 在存在 `window.__ASSET_BUNDLE__` 时跳过 `fetch`，`Assets.url(key)` 给 DOM 背景图提供实际地址；`tools/e2e/verify-single.mjs` 以 `file://` 驱动无头 Chrome 验证（`cdp.init({net:false})` 不启用 Fetch 拦截）。
- 运行时 `Assets`：`load()` 读清单并加载贴图 / 精灵表；`texKey(key, text, opts)` 在需要时把中文招牌绘制成纹理并登记（场景里 `dyn:` 前缀的贴图键即来自这里）；`ensureLeafCarpet(kind)` 生成落花地毯贴图（`Assets` 支持则用，不支持时返回 `null`，装配自动跳过）。

---

## 11. 扩展指南（常见改动落点速查）

| 想改什么 | 改哪里 | 验证 |
| --- | --- | --- |
| 地形 / 高低差 / 河流 / 桥 / 高草 | `src/data/maps/village.js`、`wild.js` | `npm test`（连通性、河流、桥高、遭遇区）；`npm run e2e` 截图 |
| 新建筑 / 新道具外观 | `src/world/models/buildings.js` / `props.js`，注册进 `BUILDERS` / `PROPS` | `npm test`（模型工厂与场景贴图闭包） |
| 新角色 / 技能 / 敌人 / 首领阶段 | `src/game/story.js` 的 `CHARACTERS / ENEMIES / ENCOUNTERS`；新敌人加精灵表并入 manifest | `npm test`（数值表自洽 + 战斗规则）；模拟或 e2e |
| 新对话 / 新任务步骤 | `getDialogue` 加 `case`；`objectiveFor` 加分支；`onEnd/act` 里用 `game.*` | `tests/story.test.js` 补一条 |
| 新宝箱 / 新关键道具 | `CHESTS` + `KEY_ITEMS`（`charm` 宝箱需要 `KEY_ITEMS.mist_charm`） | `tests/story.test.js`「宝箱与道具表完整」 |
| 调整画面风格 | `src/core/renderer.js` 的 `PRESETS`、`src/core/shaders.js` | `npm run e2e` 看 `public/_e2e/` 截图 |
| 新特效 / 光照 | `src/world/effects.js`、`models/common.js` 的 `add*`、`shaders.js` | 灰盒 + 正常模式 各截一张 |
| 新配乐 / 音效 | `src/audio/audio.js` 的 `TRACKS` / `play()` | 实机试听，注意浏览器需先有按键/点击才发声 |

---

## 12. 调试接口（`window.__game`）

| 接口 | 作用 |
| --- | --- |
| `setGraybox(bool)` / `toggleGraybox()` | 切换渲染器灰盒着色（`uGraybox`） |
| `game.debugTeleport(x, z, facing)` | 传送主角（校验落点是否可站立，返回布尔） |
| `game.debugStartBattle(ids, boss?)` | 直接开战（`['wisp']`、`['boss']` 等） |
| `game.debugGrant()` | 调试补给：三人入队并升到 Lv.4、金币 +300、回春药草 3、提神草 2 |
| `game.debugState()` | 状态快照（mode / busy / map / player / party / gold / inventory / flags / objective / target / battle / graybox / fade …） |
| `battleView.lastResult` / `battleView.resultShown` | 最近一场战斗结算与面板是否在显示 |
| `renderer.stats` | 本帧绘制统计 `{ draws, items, batches, lights, tris }` |
| `renderer.setPreset(name, overrides)` | 运行时切预设 / 覆写调色字段 |

---

## 13. 已知取舍

- 存档为单槽位；读档入口在标题「继续旅程」而非暂停菜单。
- 遇敌只由高草触发，`encMeter` 为纯距离累计。
- 敌方 AI 为固定循环 + 少量概率分支，追求「可读、可预测、可被破防打断」，而非强对抗。
- `lit` 着色器的点光固定上限 12 盏（最近优先），新增灯光多时远景灯会被剔除。
- 水面每格 4 顶点、顶点着色器展开，不支持任意形状碰撞体以外的水下地形起伏。
