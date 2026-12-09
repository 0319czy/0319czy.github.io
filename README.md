# 陈子煜 · 嵌入式作品集（PCB 点云主页）

把一个开发板的 PCB 渲染成 **可交互的 3D 点云**，十个板载部件各对应一段项目/能力介绍，用于嵌入式硬件 + 电源 + 控制固件方向的作品展示。

站点：<https://0319czy.github.io>

## 它是什么

- 一块「虚拟开发板」由 `src/data/board.js` 生成的走线/焊盘/丝印点云构成，约 10 个部件可悬停、点击、爆炸展开。
- 每个部件（`mcu / power / capbank / jetson / can / usb / swd / imu / xtal / leds`）对应 `src/data/content.json` 里的一段真实项目内容，标题先用点云字渲染，再落到侧边详情面板。
- 另附「简历模式」：一键切换成纯文本可滚动简历，方便打印或投递。

## 技术栈

- Vite 6 + 原生 ES Module，无框架
- three.js 点云（自定义 `points.vert/frag.glsl`，粒子密度与亮度可调）
- 纯静态产物：`npm run build` → `dist/`，可直接部署到 GitHub Pages

## 本地运行

```bash
npm ci
npm run dev        # http://127.0.0.1:4173
npm run build      # 产物在 dist/
```

辅助脚本：

| 命令 | 作用 |
|---|---|
| `npm run count-points` | 统计各部件点云数量 |
| `npm run capture` | 无头浏览器截图（需本机 Chrome） |
| `npm run verify:interactions` | 交互冒烟测试 |
| `npm run verify:smoothness` | 抓帧测平滑度 |

## 验证证据

- 交互与视觉阶段报告：`docs/phase1-report.md`、`docs/phase2-report.md`
- 平滑度采样：`docs/phase2b-smoothness.txt`（279 帧，中位 16.70 ms / 59.9 fps）
- 桌面与移动端截图：`docs/phase2-overview.png`、`docs/phase2-mobile.png`、`docs/phase2b-explode-*.png`

## 目录

```text
.
├── index.html
├── vite.config.js
├── src/
│   ├── main.js / pointCloud.js / camera.js / interaction.js / overlay.js
│   ├── titleLayer.js / palette.js / content.js / styles.css
│   ├── data/{board.js,content.json}
│   └── shaders/{points.vert.glsl,points.frag.glsl}
├── scripts/            # 计数、截图、交互/平滑度验证
├── docs/               # 阶段报告与截图
├── docs/research/      # 内容调研：GitHub 仓库盘点、文案来源与冲突记录
└── .github/workflows/deploy-pages.yml
```

## 部署

推送 `main` 后由 GitHub Actions 自动构建并发布到 Pages（`.github/workflows/deploy-pages.yml`）。
仓库名必须是 `0319czy.github.io`，`vite.config.js` 中 `base` 保持 `'/'`；详细步骤见 `docs/research/DEPLOY.md`。

## 说明

- 图中的元器件亮灭、分区与文案均为**示意性表达**，不对应某一块量产板卡的实测数据。
- 个人项目，未附许可证；如需复用代码请先联系。
