# 灰盒与测试指南 · GRAYBOX_TESTING

HD-2D 的暖光、泛光、移轴与雾很容易把**形体和空间关系上的问题**藏起来：屋檐挡住牌匾、石坊挡在镜头与主角之间、河心「长」出一根石柱、宝箱有一圈隐形碰撞体……这些问题在精修后的画面里不显眼，却会让玩家迷路或卡住。

本工程把「灰盒」当作与正式渲染**同一条渲染管线里的一个开关**，并配合 49 项纯逻辑单测与 61 项实机 e2e 断言，形成三层质量网。

---

## 1. 三层质量网

| 层 | 工具 | 耗时 | 覆盖 |
| --- | --- | --- | --- |
| 逻辑单测 | `npm test`（`node --test tests/*.test.js`） | < 1s | 地图连通/高差/河流、战斗全规则、剧情旗标与对话幂等、存档与回退、网格/模型/道具工厂/贴图闭包/资产清单 |
| 资产校验 | `npm run validate` | < 1s | 清单字段、122 个 PNG 存在且非空、尺寸规格（主角 48×48 四方等）、空文件告警 |
| 实机 e2e | `npm run e2e`（`tools/e2e/cdp-smoke.mjs`） | ~2 分钟 | 真实 Chrome 中从标题一路通关：渲染、输入、对话、战斗、开箱、转场、首领两阶段、结局、存档；18 张截图；运行期 0 错误 |

改动的推荐顺序：改代码/数据 → `npm test`（秒级拦截数据与规则回归）→ `npm run validate`（若动资产）→ `npm run e2e`（确认真实渲染与操作链路）→ 打开 `public/_e2e/` 逐张看图（灰盒图与正常图对照）。

---

## 2. 灰盒模式（Graybox）

### 2.1 开关

```js
window.__game.setGraybox(true)      // 开
window.__game.setGraybox(false)     // 关
window.__game.toggleGraybox()       // 切换，返回新状态
```

渲染器原生支持（`Renderer.setGraybox / toggleGraybox`），逐帧把 `uGraybox` 传给各着色器。e2e 脚本在开场后自动开一次、截图 `04-graybox.png`，再关掉继续正常通关。

### 2.2 灰盒下画面变成什么

| 层 | 灰盒行为（`src/core/shaders.js`） |
| --- | --- |
| `lit`（地表 / 建筑 / 道具 / 桥） | 忽略贴图像素与材质染色，按**法线朝向**贴不同明度的灰阶（顶面最亮、背/侧面更暗），并以 **2 世界单位（一格）× 0.9（一层台地）** 为单元绘制世界空间棋盘格；保留日光 + 点光照明（亮度 = `0.55 + 0.65·N·L + 点光×0.5`）与距离雾。台阶高差、台地侧壁、屋顶坡度、桥拱形状因此一目了然，棋盘格同时给出尺度参照。 |
| `water` | 替换为蓝色棋盘格平面（按 1 世界单位分块），不再做流动噪声与高光；岸线、河宽、桥下水面是否连续一眼可辨。 |
| `cutout`（角色 / 树 / 粒子贴片） | Alpha 裁切保留（`< 0.5` 丢弃），颜色替换为统一的暖粉色剪影，受距离雾影响；角色站位、NPC 与主角的相对位置、树冠遮挡范围变成纯剪影判断。 |
| `quad` 动态层 | **加色层（辉光、火焰、萤火）全部丢弃**；预乘层（阴影、落叶、雾）中偏亮的着色贴片丢弃，只保留阴影。于是不会出现「灯光把暗处照得像有路」的错觉。 |
| 后处理 | 曝光 / 移轴 / 泛光参数不变，但输入已是低饱和灰阶与蓝色水面，画面不会靠暖金与霓虹把问题盖过去。 |

### 2.3 灰盒评审清单

每次改地图、模型或镜头，开灰盒后按这张表走一遍（e2e 截图可对照）：

- [ ] **连通**：每条看得见的路都能走到尽头；石阶处高差过渡连续，没有需要「跳」的半格；桥上不卡脚。→ 单测 `unreachableTiles === []` 兜底。
- [ ] **高低错落**：台地侧壁不悬空、不陷入地面；桥拱在河道上方连续拱起，桥头与两岸路面平齐。
- [ ] **水面**：河流从西到东不断流；桥下仍有水；无河心石柱 / 桥下穿出礁石。
- [ ] **遮挡**：镜头在主角南侧上方 26 单位、俯角约 34°。主角出生点与主要路口前方不应有高大物件（石坊、大树、大屋顶）挡在镜头与主角之间。
- [ ] **可读的标识**：牌匾、路牌、渡口牌不能被檐口、树冠或幡旗遮住；文字面朝向镜头一侧。
- [ ] **交互可达**：每个 NPC、宝箱、交互物都在可站立位置附近，且在 `range` 内能站人（碰撞体不能大到把自己围死）。
- [ ] **无隐形障碍**：所有带碰撞体的道具都必须有可见外观（见 §5 的真实案例）。
- [ ] **贴图闭包**：场景 / 模型里出现的每个贴图键都在 `manifest.json` 中（单测与运行期双保险）。

### 2.4 灰盒在本工程中实际抓到的 6 个问题

| 现象（灰盒/截图审查发现） | 根因 | 修复 |
| --- | --- | --- |
| 开场画面里石坊屋顶与两棵大树挡住主角与半个村子 | 默认出生点 (36, 61) 在村口石坊 (36, 66.4) 北侧近处，正好落在镜头与石坊之间 | 出生点改到打谷场 (36, 47)；`fromWild` (36, 47.6)；`checkpoint` 改到守火祠前 (19, 26.2) |
| 守火祠匾额「守火祠」被屋檐遮住、俯视下只看到檐口 | 匾额挂在檐口内侧、倾角偏大 | `plaque(...)` 前移到檐口外缘 `D2 + 1.15`，高度降到 `colY1 - 0.56`，倾角 0.14 |
| 山径石桥旁、河心位置「长」出一根石柱和崖壁 | 河道是曲线，基础填充 `fillRect(..., 3, 'cliff')` 在河湾凹处残留了高度 3 的崖壁格 | 雕刻河道前先 `fillRect(map, 4, 20, 51, 25, 0, 'grass')` 铺低河带 |
| 河心礁石尖穿出石拱桥桥面 | 河道礁石从 `river.cells` 随机取格，包含了桥面覆盖的格子 | 只在 `surface === 'water'` 的真实水面格中放礁石；补测试「河带内唯一可站立格必须是桥面」 |
| 打谷场的长凳、花盆（以及溪边一种芦苇）有碰撞体却看不见 | 地图数据里用了 `bench / flower_pot / reeds_b`，但 `models/props.js` 没有对应工厂，`buildProp` 静默返回 `false` | 补 `B.bench`、`B.flower_pot` 工厂与 `B.reeds_b = B.reeds` 别名；新增单测：地图用到的每个 `prop.type` 都必须已注册且能产出网格/贴片 |
| 打开缠藤宝箱时控制台报错、奖励弹不出来 | `openChest` 读 `KEY_ITEMS.mist_charm.name`，但关键道具表里只有 `lantern` | `KEY_ITEMS` 补 `mist_charm`；单测校验宝箱奖励引用的道具/关键道具均已定义；e2e 真正传送去开两个宝箱 |

> 这些问题单靠阅读代码很难发现——它们不是「逻辑错误」，而是**数据与表现之间的空洞**。灰盒 + 截图审查 + 覆盖数据闭包的测试，就是用来逼出这类空洞的。

---

## 3. 单元测试（`tests/`，49 项）

```
tests/
├─ maps.test.js    10 项  地图与地形规则
├─ battle.test.js  19 项  回合制战斗
├─ story.test.js    8 项  剧情 / 目标 / 对话 / 宝箱表
├─ save.test.js     4 项  存档与回退
└─ world.test.js    8 项  网格 / 模型与道具工厂 / 场景装配 / 资产清单
```

要点（全部为纯逻辑，不触碰 DOM / WebGL）：

- **maps**：村庄 3 个出生点出发 `unreachableTiles` 均为空；高度层级含 0/1/2/3 且石阶 ≥ 6 组；镜像错配率 > 15%（「不完全对称」）；雾隐山径默认出生点出发全部可站立格可达、祭坛高台（h=2）可达；河流 `river.cells` 横跨 x∈[4,51]、只含 `water`（桥下为 `bridge`）；**河带内唯一可站立的是石桥桥面**且东西边界不可通行；桥心高度 = 基础 + 拱高、桥下保留水面格、N 向石阶北高南低；高草 151 格均为可站立 `tallgrass`、村内 0 格；世界坐标站立判定（出生点/桥面可站、河心不可站）；NPC/交互物/道具/触发器数据自洽、进出村出生点互指。
- **battle**：构建与 `hp≤0 → 1`；普攻 1 段 + 弱点削 1 盾 + 回合结束 BP+1；强化 2 点 = 3 段命中、盾 6→3、BP 3−2=1 且当回合不回复；BP 上限 5、强化封顶 3 与持有量；破防（最后 1 盾击碎、后续段 `broken:true` 且伤害更高）；破防跳过下一次行动、恢复满护盾、直接进入下一回合；回复技数值与 SP 消耗；技力不足 / 未知技能不消耗回合；强化回复量 ×(1+0.35×2) > 未强化；群体回复覆盖全员；道具回血扣库存、库存不足 / 关键道具拒绝；防御后同种子对比「正好约一半」且新回合清除姿态；逃跑成功 / 失败 / 首领禁止；胜利升级（25+12→Lv.2 余 7 经验、回满、`levelUps`）与未升级（只加经验、保留残血）；败北后 `defeat` 且角色回满写档；首领真姿（草不削盾 → 剑打到 50% → 换弱点/盾 5/攻 31/四技能/清空试探 → 水属性削盾到 4）；真姿不二次触发、回复技目标倒下回落自身；数值表自洽（成长、遭遇权重和 100、首领阶段字段、AI 下标范围）。
- **story**：`objectiveFor` 五段推进与缺字段容错；开场 4 句旁白；岑伯首访发灯笼 + 药草×2 + 阿蘅入队 + 自动存档 + toast，重复对话不再发奖；`getDialogue` 对「Game 实例 / 裸状态 / 空对象 / null」一致；柳婶 / 老秦 / 沈夫子 / 阿芷 / 阿蘅的一次性脚本与入队；两张地图每个非宝箱交互物都有专属对话（不等于占位 `……`）；货摊首访赠药草；守火祠与圣火祭坛文本随 `bossDefeated` 变化；结局对话触发 `triggerEnding`；**宝箱奖励引用的道具 / 关键道具均已定义**（含 `KEY_ITEMS.mist_charm`）。
- **save**：无 `localStorage` 时内存回退（`{ok:true, memory:true}`、快照隔离、`clearSave`）；localStorage 存在时写入 `lanxi_save_v1`、覆盖、清除、探测键不残留；损坏 JSON / 非对象 / 缺 `party` 一律返回 `null` 不抛错；配额抛错时回退内存并保留本次进度。
- **world**：`MeshBuilder.box` 分桶、顶点数 30（5 面）/ 36（含底）、属性长度（位置/法线 ×3、uv ×2、颜色 ×4）；`top:true` / `front:true` 回归（不得出现 `tex === 'true'` 的桶）、字符串与对象面覆盖（染色 + 自发光系数）；`moveTo / push-pop / rotateY(90°)(局部 (2,0,0)→世界 (0,0,−2)) / merge`；**建筑工厂**遍历两张地图全部建筑（顶点数、贴图键、坐标/UV 有限、落在基座之上）；**桥工厂**石桥与木桥（桥体范围、高出桥端、灯火、贴图键）；**道具工厂**遍历所有 `prop.type`（未注册即失败、`bench/flower_pot/reeds_b` 回归、贴片引用贴图闭包）；`buildScene` 两张地图（顶点/光源/水面数量、水面索引-顶点-岸线长度关系、全部真实贴图键 ⊂ 清单、`stats.verts` 等于各桶之和、重复装配 `stats` 完全一致、粒子/灯光/树实例字段合法）；资产清单（所有引用文件存在且非空、12 张精灵表规格、主角 `hero_run` 48×48 6×4 四向、敌人 64/64/96、招牌文案含关键地名）。

新增测试的写法：直接 `import` 纯模块，用 `mkState()` 构造存档状态、`new Battle(state, ids, { seed })` 固定随机种子，断言 `b.events / b.log / b.rewards / state`；地图类断言用 `helpers.js` 的 `unreachableTiles / floodFill / groundYAt / canStandAt`。不引入任何测试框架依赖（`node:test` + `node:assert/strict`）。

---

## 4. 实机 e2e（`tools/e2e/`）

### 4.1 驱动原理（为什么不需要端口）

- `cdp.mjs` 用 `child_process.spawn` 启动无头 Chrome / Edge，参数含 `--remote-debugging-pipe`：CDP 消息以 JSON + `\0` 经子进程 **fd 3（写）/ fd 4（读）** 传输，**不监听任何 TCP 端口**——在回环网络受限的环境里也能运行。
- 页面里应用的 URL 是 `http://lanxi.local/...`；`Fetch.enable` 在 Request 阶段拦截后由 Node **直接读工程目录**（先查根目录、再查 `public/`），用 `Fetch.fulfillRequest` 回填正确的 MIME 与 body，404 也自行应答。于是 ES Modules、`fetch('assets/manifest.json')`、图片、CSS 全部照常工作，无需另起 `tools/serve.mjs`。
- 浏览器级会话（`Target.createTarget` + `Target.attachToTarget(flatten:true)`）下发 `Emulation.setDeviceMetricsOverride`、`Page.navigate`、`Runtime.evaluate`、`Input.dispatchKeyEvent`、`Page.captureScreenshot`。
- 默认 GPU 参数 `--use-angle=d3d11 --ignore-gpu-blocklist --enable-webgl --enable-gpu-rasterization`（本机 Intel UHD + ANGLE D3D11：**1280×720 约 121 fps**）；`--software` 切 SwiftShader（约 7 fps，仅作无 GPU 兜底）。
- 错误收集：`Runtime.exceptionThrown`、`console.error`、含 `缺少贴图 / shader / WebGL / GL_INVALID` 的警告、`Log.entryAdded` 的错误，任一出现即计入 `errors` 并让最终断言失败。

### 4.2 冒烟脚本流程（`cdp-smoke.mjs`，61 项断言）

| 阶段 | 真实操作 | 关键断言 | 截图 |
| --- | --- | --- | --- |
| title | 打开页面，等 `__game.ready` | `mode==='title'`、渲染帧在跑 | `01-title.png` |
| new-game / intro | 按 `E` 新游戏，连按 `E` 读完开场旁白 | 进入村庄探索、队伍仅 `luo`、`talkedElder` 未置位 | `02-intro-dialogue.png` `03-village-explore.png` |
| graybox | `setGraybox(true)` → 截图 → 关闭 | 开关生效 | `04-graybox.png` |
| elder | 传送到岑伯身旁，按 `E` 对话，连按 `E` 读完 | `talkedElder`、`heng` 入队、`herb_tea===2`、目标变为「离开岚溪村」 | `05-elder-dialogue.png` `06-elder-done.png` |
| battle-wisp | `debugStartBattle(['wisp'])`；按 `→` 加强化；按 `2` 进技能列表、`E` 选「回春药」、`E` 选目标；连按 `E` 打完；`E` 确认结算 | 敌方名「雾灵」、`boost=1`、日志出现「回春药」、`victory` / `defeat` 结算、金币增加、回到探索 | `07-battle-wisp.png` `08-battle-result.png` |
| to-wild | 传到村南石坊出口，走向触发区 | 过场切图到 `wild`、`enteredWild`、队伍 2 人跟随 | `09-wild-arrival.png` |
| zhi | 传到渡口阿芷旁，`E` 对话读完 | `zhiJoined`、三人队 | `10-zhi-dialogue.png` |
| chest-hill / chest-grove | 分别传到小丘宝箱与东侧林间宝箱旁，`E` 开箱并读完提示 | 旗标 `chest_*`、金币 +120 / +160、提神草 +1、回春药草 +2、`keyItems.mist_charm`、`stats.chests` 1→2、已开宝箱不再被识别为目标 | `10b-chest-hill.png` `10c-chest-grove.png` |
| bridge | 传到跨河石桥中段 | （观景与截图） | `11-wild-bridge.png` |
| boss | `debugGrant()`（三人 Lv.4 打底）→ 步入祭坛前庭触发过场 → 连按 `E` 过开场白 → 纯攻击连按 `E` 打完 | 敌方「雾魇 HP620」→ 日志出现破防、敌名变为「雾魇·真姿」、`victory`、`bossDefeated` | `12-boss-intro.png` `13-boss-battle.png` `14-boss-result.png` |
| ending | 结算后 `E` → 尾声对话连按 `E` → 结局画面截图 → `E` 回标题 | `bossDefeated`、`endingSeen`、回到 `title`、`localStorage['lanxi_save_v1']` 存在 | `15-ending.png` `16-title-after.png` |
| 收尾 | 汇总 `errors` / 警告 | 运行期 0 错误、无缺失贴图 / WebGL 警告 | — |

运行：`npm run e2e`（即 `node tools/e2e/cdp-smoke.mjs`），可选参数 `--width= --height= --out= --software`。脚本失败时会打印当前 `stage`、状态快照与已收集的错误并留在最后一张截图。

### 4.3 截图审查法

脚本只证明「流程走得通、数字对得上」；画面是否好看、遮挡是否合理，仍要逐张看图（项目开发中每轮 e2e 后都会用图像查看器过一遍 `public/_e2e/`）：

- 正常图（03 / 05 / 07 / 09 / 11 / 13 / 15）看：调色是否统一、文字是否可读、HUD 是否压住关键信息、战斗面板层级是否清楚。
- 灰盒图（04）看：台阶是否连续、建筑是否悬空、桥与河的关系、树是否把路堵死。
- 失败截图（`_fail.png`）只会在脚本异常时产生，用于定位问题时刻。

---

## 5. 新增功能时的检查模板

```bash
# 1. 纯逻辑回归（秒级）
npm test
# 2. 动了资产才需要
npm run assets && npm run validate
# 3. 全流程实机 + 截图
npm run e2e
# 4. 看图：public/_e2e/*.png（含 04-graybox.png）与 public/_e2e/_fail.png（如有）
```

写新断言时的经验：

- **能用逻辑单测验证的，不要只靠 e2e**：伤害数值、旗标流转、连通性都放 `tests/`；e2e 专注「真实浏览器里键盘能操作、渲染能出图、状态能从 UI 改到存档」。
- **e2e 断言读状态而不是读像素**：统一走 `S()`（`game.debugState()` + 战斗快照 + `renderer.stats`）与少量直接求值（宝箱金币 / 关键道具），避免脆弱的 DOM 文本匹配。
- **e2e 遇到 `debugTeleport` 不能只看返回值**：落点要避开碰撞体并落在 `interactable.range` 内；`tpTo(cands, facing)` 会依次尝试候选坐标。
- **修了数据空洞就补一条「闭包测试」**：如 `KEY_ITEMS` 覆盖宝箱引用、`PROPS` 覆盖地图道具类型、场景贴图键 ⊂ 清单——让同类问题以后在 `npm test` 就失败。
- **平衡性用固定种子模拟验证**：`new Battle(state, ids, { seed })` 可复现；改数值后先模拟 60 场首领战（纯攻击 / 策略两种打法）再决定 `debugGrant()` 的等级与 e2e 打法。
