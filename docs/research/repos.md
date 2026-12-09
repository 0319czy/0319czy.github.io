# 0319czy GitHub 仓库盘点

- 采集时间：2026-12-09 01:00–01:20 (Asia/Shanghai)
- 采集方式（两段，如实记录）：**首次** `curl https://api.github.com/users/0319czy/repos` 返回 **HTTP 403 `API rate limit exceeded for 94.177.131.83`**（未认证 60 次额度用尽，`rate_limit` 显示 core `remaining: 0`，reset 01:15），转代理 `127.0.0.1:7890` 仍是同一出口 IP、同样 403。**回退方案**：`github.com` 仓库页 HTML（`react-app.embeddedData` 的 `sidebarAbout`）+ `commits/main.atom` + `raw.githubusercontent.com` 的 README + 仓库列表页的 `programmingLanguage` 字段，先完成了盘点。**01:15 额度重置后重试 API，`HTTP 200` 成功**，下列 `pushed_at`、star/fork、license、语言占比、仓库大小均以 API 为准（与 HTML 抓取结果一致，仅 `pushed_at` 比最后一次提交时间晚几秒到几分钟）。
- 结论速览：**公开仓库 5 个，其中 4 个有代码，1 个是空的个人主页仓库**；全部 **0 star / 0 fork / 无仓库描述 / 无 topics**。

## 总表

| # | 仓库 | 主语言（占比） | 最后推送 (UTC) | Star | Fork | 大小 | 一句话 | 展示价值 |
|---|---|---|---|---|---|---|---|---|
| 1 | [wheeltec-dp2-rl](https://github.com/0319czy/wheeltec-dp2-rl) | Python（89.0%） | 2026-11-24 | 0 | 0 | 24.7 MB | 两轮倒立摆：MuJoCo+PPO、板载固件与自研 RTOS、LQR、N10 雷达、VLA 仿真，含失败复现 | ★★★ 最佳 |
| 2 | [f22_hal_demos1](https://github.com/0319czy/f22_hal_demos1) | C（68.6%） | 2026-11-20 | 0 | 0 | 27.3 MB | 四轴飞行器悬停控制工程，三层串级 + 飞行黑匣子，有视频与日志 | ★★★ 最佳 |
| 3 | [study](https://github.com/0319czy/study) | HTML（88.1%） | 2026-12-07 | 0 | 0 | 37.6 MB | 1kni4r.top 学习实验室：6 个中文交互式教学站聚合在一个 Pages 站点 | ★★☆ 次级（教学向） |
| 4 | [robomaster-cboard-omni](https://github.com/0319czy/robomaster-cboard-omni) | C（61.7%） | 2026-11-19 | 0 | 0 | 1.9 MB | RoboMaster C 板四全向轮底盘：混控、速度环、100 Hz 记录 | ★★☆ 可作补充证据 |
| 5 | [0319czy](https://github.com/0319czy/0319czy) | — | 元数据 2026-12-08 | 0 | 0 | 0 KB | 个人主页仓库，**当前为空**（无提交、无 README） | ✗ 空 |

> 说明：`Last push` 取 API `pushed_at`；第 5 个仓库无提交，只能取 `pushed_at`（2026-12-08T16:27:29Z，可能只是元数据变更）。主语言取 API `language`，括号内为 `/languages` 接口的实际代码占比（Markdown/JSON 等未计入）。除 `wheeltec-dp2-rl` 是 MIT 外，其余 4 个均**无项目级许可证**；5 个都**没有 Description、没有 topics**。

## 逐个说明

### 1. wheeltec-dp2-rl —— 展示价值最高

- URL：<https://github.com/0319czy/wheeltec-dp2-rl>｜MIT｜描述字段为空
- 中文摘要：WHEELTEC B585 DP2 两轮倒立摆的完整控制/学习仓库，把 MuJoCo 仿真训练（PPO + 域随机化）、STM32 HAL 固件与自研轻量 RTOS（TIM7 节拍 / PendSV 切换）、LQR 建模、2D 雷达解析和 VLA 闭环实验放在一起，并保留训练日志、原始评估 JSON 与实机故障记录。
- README 中的硬指标：
  - 仿真：一阶无杆 60 s 强扰动 **20/20** 局完成；二阶带杆 60 s 无推扰 **20/20**、30 s 轻推扰 **32/32**、20 s 较难工况 9/24
  - C 推理与 Python 策略一致性：**14496 组**对比，最大误差 **3.35 PWM**
  - 实机（2026-11-22，100 Hz 缓存）：控制周期中位 **9.98 ms**，倾角 RMS **0.90°**，主频 **10.19 Hz** 持续振荡，单向漂移 **约 198 mm**，**未通过实机闭环验收**
  - VLA：12 指令仿真闭环 **73.7%（442/600）**，8 指令口径 **90.0%（360/400）**，推理 p50 **11.3 ms / p95 12.4 ms**；灰图消融 −4.9pp、语言消融 −53.3pp
  - 物理边界：单轮力矩上限 0.0402 N·m、车身 0.9 kg、重心 0.09 m → 稳态最大可支撑倾角约 **2.9°**
- 判断：**showcase-worthy**。它的说服力不在“成功”，而在指标、失败原因、复现路径都写清楚了，是和“只会写成功案例”的候选人最不一样的地方。

### 2. f22_hal_demos1 —— 展示价值高，有视频

- URL：<https://github.com/0319czy/f22_hal_demos1>｜无项目级许可证｜描述字段为空
- 中文摘要：2026 飞行巡航定点赛 V5.0 悬停组参赛工程，STM32F103RCT6 + HAL + PlatformIO 实现姿态/高度/位置三层串级控制，带串口遥测、双 4 KB Flash 黑匣子与主机侧回归测试。
- README 中的硬指标：
  - 悬停高度 **40–80 cm**（合规区间 20–100 cm），悬停时长 **≥5 s**，所需油门约 **80%**
  - 控制频率 **约 160 Hz（dt ≈ 6 ms）**，整机约 40 g 级
  - 日志：10 Hz × 双 4 KB 槽、掉电不丢；串口遥测 6 ms 一行、约 50 字段
  - 悬停油门学习值 800–830‰；某次飞行 2.4 s 376 mm/94% → 3.2 s 110 mm/99%，据此判定“推力不足”而非算法问题
- 判断：**showcase-worthy**。有 GIF/视频、有失败判读、有安全须知与已知限制，是“可复现的工程”而不是“作业提交”。

### 3. study —— 次级展示（教学/知识沉淀向）

- URL：<https://github.com/0319czy/study>｜已上线 <https://1kni4r.top/>｜描述字段为空
- 中文摘要：把 6 个中文交互式教学站（Linux 驱动、MCU、模拟电子、机器学习、ROS、RTOS）聚合到一个 GitHub Pages 站点，自定义域名 1kni4r.top，并解决 Vite 子路径 base、BrowserRouter basename 与深链 404 还原问题。
- README 中的硬指标：6 个子站；`vite build --base=/<slug>/` 统一子路径；`404.html` + sessionStorage 深链恢复；DNS 4 条 A/AAAA；证书有效期至 2027-02-25；仓库 382 个文件（104 个 HTML）。
- 判断：**次级 showcase**。适合证明“能长期维护、能部署上线、能写文档”，但对嵌入式岗位的含金量低于前两个；建议在站点里作为“学习路径”的证据，而不是主项目。

### 4. robomaster-cboard-omni —— 可作补充证据

- URL：<https://github.com/0319czy/robomaster-cboard-omni>｜无项目级许可证｜描述字段为空
- 中文摘要：RoboMaster C 型板（STM32F407IGH6）四全向轮底盘，支持前后/左右平移、双向自旋与“自旋时保持平移参考方向”，含 30 ms 平移预测补偿和 100 Hz 同步记录。
- README 中的硬指标：168 MHz 系统时钟；CAN1 @1 Mbps，4 × M3508/C620；轮径 150 mm；半长 150 mm / 半宽 160 mm（未精密标定）；100 Hz 记录验证为 **1000 帧 / 9.99 秒**；未补偿逆时针样本平移通道等效滞后 **约 35 ms**，补偿后顺时针方向误差 **约 −3.8°**。
- 判断：**可作补充证据，但不是主推**。原因：仓库只覆盖底盘（哨兵项目里的云台/自瞄/状态机不在其中），且 README 自述“真实地面轨迹仍未通过外部定位量化”“两段旋向不同，不能当严格 A/B 试验”。

### 5. 0319czy（个人主页仓库）—— 空

- URL：<https://github.com/0319czy/0319czy>
- 仓库页面显示 **“This repository is empty”**，`main`/`master` 均无 README，无提交。仓库列表的 “Updated” 为 2026-12-08T16:27:29Z，但没有任何代码。
- 影响：GitHub 个人主页现在**不会渲染任何 README**。`/home/czy/gh-profile-templates/README-final.md` 已写好但尚未发布（见 DEPLOY.md 的收尾步骤）。

## 共性观察（对建站有用）

1. **5 个仓库全都没有 Description、没有 Topics**，在 GitHub 列表里只有仓库名，卡片信息量为零 —— 建站时不能指望“GitHub 卡片自己会说话”，需要自己写摘要。
2. **0 star / 0 fork** 是正常的（个人项目、无推广），站点上不要放 star 徽章，会显得空。
3. 两个主推仓库的 README 都**主动写了失败与限制**；站点文案应延续这个口径（仿真 / 台架 / 实机分开说），不要为了好看把仿真结果写成实机验收。
4. 代码量分布：`f22_hal_demos1` 766 文件（C 127 + H 77）、`study` 382、`wheeltec-dp2-rl` 270（Python 36）、`robomaster-cboard-omni` 77。
5. **超电控制器、24 V 缓启动功率计没有公开仓库** —— 这两个是简历里最硬的电源项目，站点上只能用文字/指标展示，链接留空（不要硬编一个不存在的仓库地址）。
