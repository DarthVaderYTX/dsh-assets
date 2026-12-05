# 01-development 开发：叙事与分镜

> 面板只读展示；本阶段通过对话与 agent 推进。

## 一句话目标

把 brief 落成「讲什么、分几镜、每镜干什么、多长」的可执行文档：脚本、分镜、结构先定，再谈生成。

## 进入本阶段前的前置检查

- `00-brief` 的 required 产出已登记，用 `node scripts/context.mjs --project <项目目录>` 核对。
- brief 里的平台、时长、画幅、门禁可随时查；本阶段所有文档与它对齐。
- 上一阶段产物：`brief`（或 `bible` / `concept`）的当前版本，核心主张已由用户确认。
- 参考资料：参考片、参考画面放 `refs/`；分镜表模板见 [shot-list.md](../../templates/shot-list.md)。
- 命名先定：镜号用 `S<场号>-<镜号>`，与 `03-production` 的素材文件夹一致。

## 先问什么

1. 结构走哪种？
   默认：`ugc-short` 3 秒钩子 + 3–8 镜；`ugc-long` 开场钩子 + 3–5 章 + 结论；`tvc` 单一主张 + 落版；`series` 季弧线 + 分集大纲 + 试播集；`film` 5–12 场、15–30 镜。
2. 目标时长怎么切？
   默认：`ugc-short` 15–90s，单镜 ≤5s；`ugc-long` 5–15min，每 30–60s 一个信息点；`tvc` 30/15/6s；`film` 2–5min 概念片。
3. 台词 / 旁白 / 字幕定稿到什么程度？
   默认：本阶段出可读文本、方向确认；逐字打磨留到 `04-post` 配音前。
4. 视觉方向：写实 / 插画 / 胶片 / 信息图？
   默认：写实电影感，锁定 1–3 个风格词；TVC 以产品准确优先。
5. `tvc`：创意路线给几条、由谁选？
   默认：agent 给 3 条（洞察 → 主张 → 故事 → 记忆点），用户选 1 条再写脚本。
6. `series` / `film`：试播集 / 概念片覆盖哪些段落？
   默认：`series` 试播集 + 一个高潮段落；`film` 完整三幕但压缩到 15–30 镜。

## 本阶段产出（按类型）

| 类型 | required 产出 | 可选产出 |
| --- | --- | --- |
| `ugc-short` | `script`（text）、`storyboard`（text） | `hooks`（text） |
| `ugc-long` | `research`、`outline`、`script`、`shot-plan`（均 text） | — |
| `tvc` | `strategy`（text）、`script`（text）、`storyboard`（collection） | `concepts`（text） |
| `series` | `season-arc`（text）、`episodes`（collection）、`scripts`（collection） | — |
| `film` | `script`（text）、`lookbook`（collection）、`storyboard`（collection）、`shot-list`（text） | — |

`ugc-short` 的 `hooks` / `script` / `storyboard` 与 `film` 的 `shot-list` 都引用分镜表模板；模板字段以 [shot-list.md](../../templates/shot-list.md) 为准。

## 产出怎么做

### text 类

1. 先结构后细节：`outline` / `season-arc` / `strategy` 定框架，`script` 一镜一行或一场一段。
2. 分镜 / 镜头表套模板：镜号、时长、景别/机位、运镜、画面、台词、声音、生成方式、状态，字段不留空。
3. 写作规则：每镜只做一件事；单镜 3–8s，超过 8s 拆镜；相邻镜头景别不重复；台词写最终文本。
4. `research`（ugc-long）每条结论带来源，区分事实 / 推测 / 观点；`strategy` / `concepts`（tvc）每条给洞察、主张、故事、记忆点。
5. 用户逐段确认后再登记；改动前先问版本策略（`update` 还是 `new`）。

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 01-development/script --mode new --note "脚本确认"
node scripts/artifact.mjs --project <项目目录> --artifact 01-development/storyboard --mode new --note "分镜通过"
node scripts/artifact.mjs --project <项目目录> --artifact 01-development/shot-list --mode new --note "镜头表确认"
```

### media 类

本阶段没有登记的 media 产出。视觉参考图、参考片放 `refs/`（只读、不登记）；正式的风格锚点在 `02-preproduction` 才登记为 `style`。

### collection 类

- `tvc` `storyboard`：每镜 1–2 张，按顺序命名；统一风格锚点；产品 Logo / 文字后期贴，不在图里生成。图像参数：比例 16:9（信息流 9:16）、模型 Seedream 4.7 / 5.0 Pro、步数 10–20，参考强度 0.3–0.5（保风格）/ 0.6–0.8（保构图），见 [image.md](../image.md)。
- `film` `lookbook`：每个场景 3–6 张，总计 20–40 张；标注参考点（光线 / 色彩 / 构图 / 材质），命名 `LOC-01-ref-01.png`。
- `film` `storyboard`：每镜 1 张，命名 `S01-01.png`，与 `shot-list` 镜号一一对应。
- `series` `episodes`：每集一个 md，写本集目标、冲突、转折、结尾钩子，并标与主线关系；`scripts` 放分集剧本，命名 `EP01.md`。
- 流程：文件先放 `<阶段>/<产出id>/`，筛掉废稿，再登记清单：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 01-development/storyboard --manifest --mode new --note "PPM1 故事板"
```

## 验收标准

- [ ] 分镜表时长合计与目标一致（±3s 或 ±5%）
- [ ] 每镜只做一件事，单镜 3–8s；没有「一个大全景讲完一段」
- [ ] 相邻镜头景别 / 机位不重复，轴线连贯
- [ ] 台词 / 字幕写最终文本，没有「待定」「TBD」
- [ ] `research` 每条结论有来源；`tvc` 有 3 条创意路线且用户选定 1 条
- [ ] collection 文件命名统一、无空文件，与镜号 / 集号对应
- [ ] required 文本产出已登记，模板字段齐全

## 常见失败与修复

| 现象 | 原因 | 修复 |
| --- | --- | --- |
| 分镜写成文学描写 | 把情绪当画面 | 改成可拍的具体动作与主体位置 |
| 时长超标 | 镜头多或单镜长 | 合并同信息镜头，单镜压到 3–5s |
| 镜头太碎 | 没按「一件事」切 | 每镜只保留一个动作或一个信息点 |
| 叙事不成立 | 主张不清 | 回 `00-brief` 改主张，不靠剪辑硬救 |
| collection 全收不筛 | 怕删 | 只登记入选稿，废稿移出目录 |
| 模板字段空 | 图省事 | 按模板逐项补齐，尤其「声音」「生成方式」 |

## 推进条件

- 必须齐全：`ugc-short` `script` + `storyboard`；`ugc-long` `research` + `outline` + `script` + `shot-plan`；`tvc` `strategy` + `script` + `storyboard`；`series` `season-arc` + `episodes` + `scripts`；`film` `script` + `lookbook` + `storyboard` + `shot-list`。
- 先 `node scripts/context.mjs --project <项目目录>` 对一遍 required，再推进：

```bash
node scripts/stage.mjs --project <项目目录> --next --note "脚本与分镜通过"
```

- 回退：文字改动用 `--mode update`；叙事方向变回 `00-brief`（`stage.mjs --goto 00-brief`）；视觉方向问题留到 `02-preproduction` 解决。

## 相关文件

- 分镜表模板：[shot-list.md](../../templates/shot-list.md)
- 类型工作流：[short-video.md](../workflows/short-video.md)、[ugc-long.md](../workflows/ugc-long.md)、[tvc.md](../workflows/tvc.md)、[series.md](../workflows/series.md)、[film.md](../workflows/film.md)
- 参考：[image.md](../image.md)、[video.md](../video.md)
- 外部生成与回填：[external-tools.md](../external-tools.md)
