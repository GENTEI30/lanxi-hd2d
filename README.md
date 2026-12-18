# 歧路旅人：岚溪纪行 · HD-2D

基于《歧路旅人》世界观的 **HD-2D 可玩序章**（岚溪村 + 雾隐山径）：暖秋色调、移轴泛光后期、四方跑动像素角色、回合制「BP / 强化 / 弱点破防 / 首领真姿」战斗。零第三方依赖：原生 ES Modules + 自写 WebGL2 渲染器 + 程序化像素资产 + 原生 Node 测试。

> **在线试玩：<https://gentei30.github.io/lanxi-hd2d/>**（打开即玩，无需登录、无需安装任何环境）
>
> 也可以下载本仓库的 [`dist/lanxi-hd2d.html`](dist/lanxi-hd2d.html) 双击离线游玩（全部脚本、样式与 122 张图片已内联进单个 HTML，约 960 KB）。

![标题画面](public/_e2e/01-title.png)

| 岚溪村探索 | 回合制战斗 |
| --- | --- |
| ![岚溪村](public/_e2e/03-village-explore.png) | ![战斗](public/_e2e/07-battle-wisp.png) |
| 雾隐山径 · 横穿河流的石拱桥 | 圣火祭坛首领战（真姿阶段） |
| ![石桥](public/_e2e/11-wild-bridge.png) | ![首领战](public/_e2e/13-boss-battle.png) |

## 玩法流程

标题 → 开场旁白 → 岚溪村（与守火人岑伯交谈，接下「守火祠的委托」，药师阿蘅入队）→ 村南石坊出村 → 雾隐山径（渡口与阿芷对话，三人成队；两处宝箱）→ 跨过横穿山径的石拱桥 → 圣火祭坛首领「雾魇」战（破防 + 真姿形态）→ 尾声与结局。

- **探索**：`WASD` / 方向键移动，`E` / `空格` / `回车` 交互与确认，`Esc` / `Tab` 菜单（保存进度、操作说明、回到标题）。
- **战斗**：`↑↓ / W S` 选择指令，`←→ / A D` 调整强化（消耗 BP），`E` 确认，`X / Esc` 返回，`1–5` 快捷指令；`B` 防御，`F` 逃跑。
- **灰盒模式**：`G` 切换（或在控制台 `window.__game.setGraybox(true)`），用于评审地形高低差、碰撞与路径连通。

完整规则、数值表与操作说明见 **[docs/README.md](docs/README.md)**。

## 本机开发

环境：Node.js ≥ 20，任意支持 WebGL2 的 Chrome / Edge。**没有任何第三方包，无需 `npm install`。**

```bash
npm start            # 静态服务器 → http://127.0.0.1:4173/
npm test             # 52 项单元测试（node:test，纯逻辑，约 1 秒）
npm run validate     # 资产清单与 PNG 完整性校验
npm run e2e          # 无头 Chrome 实机全流程冒烟：61 项断言 + 18 张截图（约 2 分钟）
npm run build:single # 重新打包单文件版 → dist/lanxi-hd2d.html
npm run e2e:single   # 以 file:// 验证单文件版：23 项断言（约 35 秒）
npm run e2e:online   # 用无头 Chrome 验证线上 GitHub Pages 地址：15 项断言（约 25 秒）
npm run assets       # 重新生成全部像素资产（需带 Pillow 的 Python）
```

## 工程结构

| 路径 | 说明 |
| --- | --- |
| `index.html` · `src/` | 工程版入口：原生 ES Modules，共 28 个模块（`core/` 渲染与输入、`data/maps/` 两张地图数据、`world/` 网格与模型工厂/场景装配/特效、`game/` 状态机/战斗/存档/剧情、`ui/` HUD 与战斗界面、`audio/` WebAudio 程序化配乐） |
| `public/assets/` | 程序化生成的像素资产：`manifest.json` + 12 张精灵表 + 93 张贴图 + 17 块牌匾，共 122 张 PNG（348 KB） |
| `dist/lanxi-hd2d.html` | 单文件构建产物（GitHub Pages 发布的就是它） |
| `tools/` | `serve.mjs` 静态服务器、`build_single.mjs` 单文件打包器、`asset_pipeline/*.py` 像素资产生成管线、`validate_assets.mjs` 资产校验、`e2e/` 无头浏览器驱动与验证脚本 |
| `tests/` | 6 个 `node:test` 测试文件共 52 项：地图连通与高低差、战斗全规则、剧情目标流转、存档回退、网格/模型工厂/场景闭包、单文件打包自包含 |
| `docs/` | [README.md](docs/README.md) 总览与数值表 · [ARCHITECTURE.md](docs/ARCHITECTURE.md) 架构与扩展指南 · [GRAYBOX_TESTING.md](docs/GRAYBOX_TESTING.md) 灰盒与质量验证方法 |
| `public/_e2e/` | 实机冒烟、单文件版与线上 Pages 验证自动产出的截图 |

## 发布与构建

- **在线地址**由 GitHub Pages 提供：`gh-pages` 分支根目录的 `index.html` 即 `dist/lanxi-hd2d.html`（添加 `.nojekyll` 以跳过 Jekyll 处理），由 `https://gentei30.github.io/lanxi-hd2d/` 提供公开 HTTPS 访问。
- 修改 `src/` 或资产后：`npm run build:single && npm test`，再把 `dist/lanxi-hd2d.html` 同步到 `gh-pages` 分支根目录的 `index.html` 即可更新线上版本。

## 版权说明

《歧路旅人》(OCTOPATH TRAVELER) 世界观与名称归 Square Enix 所有。本工程为非商业同人学习作品，所有美术、音频、代码均为原创程序化生成。
