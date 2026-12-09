# GitHub Pages 部署说明（PCB 点云主页）

目标：把 `/home/czy/pcb-cloud`（Vite 项目）发布到 **https://0319czy.github.io**，并让个人主页 README 指向它。
本文只写操作步骤，不含任何已执行的推送 —— 仓库由你（或负责建站的同事）自己建、自己推。

---

## 1. 仓库怎么建

1. 在 GitHub 新建仓库，名字**必须**是 `0319czy.github.io`（用户站点仓库，决定了域名就是 `https://0319czy.github.io/`，不带子路径）。
2. 可见性选 **Public**（Pages 对私有仓库需要 Pro/Team，公开仓库免费）。
3. 不要勾选 “Add a README file” —— 本地项目直接推上去即可，避免首推冲突。
4. 把 `/home/czy/pcb-cloud` 作为该仓库的根：

```bash
cd /home/czy/pcb-cloud
git init -b main            # 若已有 .git 则跳过
git add -A
git commit -m "feat: PCB point-cloud homepage"
git remote add origin https://github.com/0319czy/0319czy.github.io.git
git push -u origin main
```

> 用户站点仓库的默认域名就是根路径，`vite.config.js` 里 `base` 保持默认 `'/'`。
> 如果最终发布在普通仓库（如 `0319czy/pcb-cloud`）而不是 `0319czy.github.io`，则 `base` 必须改成 `'/pcb-cloud/'`，否则 JS/CSS 会 404；两种只能选一种。

## 2. 开启 Pages，来源选 GitHub Actions

1. 仓库 → **Settings** → 左侧 **Pages**。
2. **Build and deployment → Source** 选 **GitHub Actions**（不要选 “Deploy from a branch”）。
3. 选完后不需要填分支/目录；首次成功部署后，Pages 页面顶部会出现站点地址。
4. 环境保护（可选）：如果部署 job 停住不动，去 **Settings → Environments → github-pages** 检查是否有 required reviewers。

## 3. 工作流放哪、怎么生效

- 文件来源：`/home/czy/pcb-cloud-aux/deploy-pages.yml`
- 放置位置：仓库根目录 `.github/workflows/deploy-pages.yml`（目录不存在就新建）
- 生效方式：`git push` 到 `main` 即触发；也可以在 **Actions → Deploy to GitHub Pages → Run workflow** 手动触发。
- 工作流做的事：`checkout` → `setup-node@v4`（Node 20 + npm 缓存）→ `configure-pages` → `npm ci` → `npm run build` → 上传 `dist/` → `deploy-pages` 发布。
- 必需的 `permissions`：`contents: read`、`pages: write`、`id-token: write`（OIDC 部署令牌）。
- 并发：`group: pages`、`cancel-in-progress: false`，保证同一时间只有一条部署，且不会把正在发布的版本打断成半成品。

### 常见失败与处理

| 现象 | 原因 | 处理 |
|---|---|---|
| `npm ci` 报 “lock file not found” | 仓库里没有 `package-lock.json` | 本地跑 `npm install` 提交 lock 文件；或用 `npm install` 代替（不推荐，构建不可复现） |
| 构建成功但页面白屏、控制台 404 `/assets/...` | `base` 与站点路径不匹配 | 用户站点用 `'/'`；项目站点用 `'/<repo>/'` |
| `Get Pages site failed` / `Not Found` | Pages Source 还不是 “GitHub Actions” | 回到第 2 步设置；或给 `configure-pages` 加 `with: enablement: true`（需要 token 有 `pages: write` 且账号允许） |
| 部署卡在 “Waiting for deployment” | 环境有保护规则 | 检查 Environments → github-pages 的审批设置 |
| 404 直接刷新能开、点链接不能开 | 单页应用没有 404 兜底 | 加 `404.html` 或改用 hash 路由；本项目的点云站如果是单页，记得处理 |

## 4. 自定义域名（可选）

如果想像 `1kni4r.top` 那样绑域名：

1. 仓库 **Settings → Pages → Custom domain** 填域名，GitHub 会在仓库根生成 `CNAME`（也可以自己提交 `CNAME` 文件，内容一行域名）。
2. DNS：apex 域名加 4 条 A 记录到 `185.199.108.153` / `185.199.109.153` / `185.199.110.153` / `185.199.111.153`；`www` 用 CNAME 指向 `0319czy.github.io`。
3. 勾选 **Enforce HTTPS**，等证书签发（通常几分钟到几小时）。
4. 已有 `1kni4r.top` 是项目站点（`0319czy/study`）绑的域名，两者不冲突；但**同一个域名不能同时绑两个 Pages 站点**。

## 5. 让个人主页 README 指向新站

个人主页仓库 `0319czy/0319czy` 目前是**空的**（无提交、无 README，已核实），所以现在打开 `github.com/0319czy` 看不到任何介绍。补上之后，GitHub 会在个人主页顶部渲染这份 README。

1. 仓库**已经存在但是空的**（`github.com/0319czy/0319czy`，无提交）。不要重复新建，直接往这个空仓库推第一个提交即可：

```bash
git clone https://github.com/0319czy/0319czy.git
cd 0319czy
# 把 README-final.md 的内容写成 README.md（见下一步）
git add README.md
git commit -m "docs: add profile README"
git push -u origin main
```

   > 空仓库第一次 push 后 GitHub 会自动把 `main` 设为默认分支；如果本地 `git init` 的默认分支是 `master`，先 `git branch -M main` 再推。
2. 把 `/home/czy/gh-profile-templates/README-final.md` 的内容贴进 `README.md`。
   - 顺手改一处：文中写“当前公开的四个仓库”，实际有 5 个（第 5 个是空的个人主页仓库），可以改成“四个项目仓库”。
3. 在 README 顶部（标题与徽章下面）加一行站点入口，例如：

```markdown
<a href="https://0319czy.github.io/">
  <img alt="3D Portfolio" src="https://img.shields.io/badge/3D%20Portfolio-0319czy.github.io-D4621A?style=flat-square">
</a>
```

或者在“公开项目”一节前加：

```markdown
## ⬡ 交互式主页

用一块 PCB 开发板做导航：鼠标悬停到 MCU、电源、CAN 等器件上，看对应项目与指标。
👉 **https://0319czy.github.io/**
```

4. 提交推送：

```bash
git add README.md && git commit -m "docs: link 3D portfolio site" && git push
```

5. 验证：打开 <https://github.com/0319czy> 应能看到 README；点站徽章应跳到 `https://0319czy.github.io/`，且页面资源无 404。

## 6. 顺手建议（来自仓库盘点）

- 5 个仓库都**没有 Description 和 Topics**，GitHub 列表里只有仓库名。建议每个仓库加一行英文/中文描述 + 3–5 个 topics（`stm32`、`robomaster`、`mujoco`、`vla` 等），点进主页的人才知道每个仓库是什么。
- `f22_hal_demos1`、`robomaster-cboard-omni`、`study` 都没有 LICENSE，公开站点引用代码时注意；如果要当作品集，建议补 MIT。
- 部署完成后把 Actions 的绿色徽章加到 README（可选）：

```markdown
[![Deploy](https://github.com/0319czy/0319czy.github.io/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/0319czy/0319czy.github.io/actions/workflows/deploy-pages.yml)
```
