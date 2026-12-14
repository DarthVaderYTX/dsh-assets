---
name: ai-creator
description: 多模态 AI 内容创作助手：图片、音频、视频三类，从一句想法到可用作品。提供提示词模板、模型与参数速查、专业工作流（含电影从剧本到成片），并内置即梦探索数据采集器，把原图、提示词、模型、比例、参考图按每图一文件夹存档，供参考与复用。
whenToUse: 用户想用 AI 生成图片、配音/音乐/音效或视频，需要提示词与参数建议；或需要从创意到成片的专业流程、参考作品数据时。
---

# AI 内容创作

把「我想要一张…」「帮我做个视频」变成可执行的创作：**先定 brief，再选模型与参数，然后生成、筛选、迭代，最后按交付规范整理**。三类内容共用同一套方法，差异在参考文件里。

```text
用户想法 → 澄清 brief → 选类型与工作流 → 写提示词/分镜 → 生成 → 筛选迭代 → 交付
```

## 一、三类入口

| 类型 | 适合 | 入口文件 | 数据采集 |
| --- | --- | --- | --- |
| 图片 image | 插画、海报、产品图、封面、分镜关键帧、系列图 | [references/image.md](references/image.md) | ✅ `scripts/collect-images.mjs` |
| 音频 audio | 背景音乐、配音、音效、播客片头 | [references/audio.md](references/audio.md) | 规划中（先手工整理 brief） |
| 视频 video | 短视频、广告片、影视分镜、电影片段 | [references/video.md](references/video.md) | 规划中（可从探索页扩展） |

用户没有说类型时，按用途判断：需要「可看的成品画面」→ 图片；需要「声音」→ 音频；需要「运动/叙事」→ 视频。一个需求同时要多类（如短片 = 视频 + 配音 + 音乐），拆成子任务分别做，最后在剪辑里合成。

## 二、项目创建与推进（重要）

这个 skill 以「项目」为单位工作：先建项目、再逐阶段推进，每个产出都有版本。

在 DSH 里这个 skill 随「AI 创作」插件分发：左侧栏面板**只做只读展示**（项目阶段、产出与版本、预览、最近变更），创作通过对话与本文件的脚本完成。面板选中的项目会写入 `$DSH_HOME/ai-creator/active-project.json`，`context.mjs` 会优先读取它。面板与脚本读写同一套 `project.json` 与 `data/`。

### 0. 先读项目上下文（每个创作任务开始前）

先运行 `node scripts/context.mjs`（机器可读加 `--json`）。它按优先级解析当前项目：对话中明确的项目 → 环境变量 `AI_CREATOR_PROJECT` → 面板当前项目指针 → 项目目录里唯一/最近的项目，并输出当前阶段、产出清单与完成度、模板路径、下一步建议。

- **主动引导**：用户没有明确目标时，按输出的「下一步建议」先给 2–3 个选项并说明推荐理由，不要空等；同一会话不要重复问同样的引导问题。
- **全局设置**：项目目录、参考数据目录、缩略图与分页等可在 DSH 面板「配置中心」修改（保存到 `$DSH_HOME/ai-creator/settings.json`，同名环境变量优先）；`context.mjs`、`verify-data.mjs`、`collect-images.mjs` 都读取它。
- **用户意图优先**：用户有明确目的（"先给我一张海报""先写 6 条钩子"）时直接执行，不强行按阶段顺序；产出登记到对应阶段的产出 id 上。
- **推进要确认**：required 产出齐全后提示"可以推进到下一阶段"，用户确认后再运行 `stage.mjs --next`。
- 每个阶段怎么问、怎么验收见 `references/stage-guides/<阶段>.md`（如 [01-development](references/stage-guides/01-development.md)）；类型差异见 `references/workflows/`。

> 删除项目目录是不可逆操作：只有用户明确要求、并完成二次确认后才能执行（面板右键提供删除入口）；不要为了"重新开始"擅自删除已有项目。

### 1. 先问清楚

用户要创建项目时，先问三个问题（已有的不重复问）：

1. **项目类型**：UGC 短视频 / UGC 长视频 / TVC / 电视剧 / 电影（以后新增类型按同一结构扩展）。
2. **项目位置**：放在哪个目录（给出绝对路径或确认默认目录）。
3. **项目名**：用于标题与文件命名。

### 2. 创建项目

```bash
node scripts/new-project.mjs --type <ugc-short|ugc-long|tvc|series|film> --path <目录> --name "项目名"
```

跨平台：脚本只依赖 Node 18+，Windows / macOS / Linux 通用；拼接成片的 `assemble.mjs` 另需 ffmpeg（可用 `FFMPEG_PATH` 指定）。环境不确定时先跑 `node scripts/doctor.mjs`。

自动创建：

```text
<项目>/
├── project.json      # 类型、当前阶段、产出登记、版本历史
├── README.md         # 阶段表、版本规则、推进顺序
├── CHANGELOG.md      # 每次产出的变更记录
├── 00-brief/         # 立项与 brief
├── 01-development/   # 脚本/分镜/视觉
├── 02-preproduction/ # 角色/场景/资产
├── 03-production/    # 关键帧/镜头/音频
├── 04-post/          # 剪辑/声音/字幕/封面
├── 05-review/        # 审核与 QC
├── 06-delivery/      # 交付
└── refs/             # 参考资料（可用数据采集器补充）
```

### 3. 按阶段推进

从 `00-brief` 开始，一次只推进一个阶段：

1. 说明本阶段要产出什么、用什么模型/参数。
2. 生成 AI 产出并落盘（版本化，见下）。
3. 与用户确认：通过 → 进入下一阶段；不通过 → 修改或重生成。
4. 用脚本推进阶段，不手改 `project.json`：

```bash
node scripts/stage.mjs --project .                        # 当前阶段、产出数、下一阶段
node scripts/stage.mjs --project . --next --note "brief 通过"
node scripts/stage.mjs --project . --goto 03-production --note "回退补镜头"
```

当前阶段没有登记产出时 `--next` 会拒绝，确认要跳才加 `--force`；推进/回退自动写 `project.json` 与 `CHANGELOG.md`。

5. 进入后期时，用 `scripts/assemble.mjs` 按 EDL 自动拼接，不手剪：

```bash
node scripts/assemble.mjs --project .            # 读 edl.json → 06-delivery/master.mp4
node scripts/assemble.mjs --project . --dry-run  # 只看 ffmpeg 命令
```

### 4. 版本规则（必须执行）

同一阶段同一产出允许多个版本，文件名统一为：

```text
<产出>.v<major>.r<revision>.<ext>
例如 script.v1.r1.md → script.v1.r2.md → script.v2.r1.md
```

**每次要修改产出前，必须先问用户**：

> 这次是对当前版本 `vX.rY` 的更新（生成 `r+1`），还是生成新版本（`vX+1.r1`）？

确认后用脚本执行，脚本**不会覆盖**任何已有文件：

```bash
# 首次创建（v1.r1）
node scripts/artifact.mjs --project . --artifact 01-development/script --mode new

# 同一版本更新（v1.r1 → v1.r2）
node scripts/artifact.mjs --project . --artifact 01-development/script --mode update --note "按意见改结尾"

# 新版本（v2.r1）
node scripts/artifact.mjs --project . --artifact 01-development/script --mode new --note "改叙事方向"

# 查看当前产出
node scripts/artifact.mjs --project . --list
```

外部工具生成的文件、目录型产出也走同一套版本登记：

```bash
# 登记外部生成的文件（图片/视频/音频/文本）
node scripts/artifact.mjs --project . --artifact 03-production/keyframes --from ./frame-01.png --mode new

# 目录型产出（如 shots/、characters/）登记清单版本
node scripts/artifact.mjs --project . --artifact 03-production/shots --manifest --mode new
```

需要外部工具生成时，先用 `handoff.mjs` 出交接包（提示词、参数、期望文件名、登记命令）：

```bash
node scripts/handoff.mjs --project . --artifact 03-production/keyframes
```

接口与版权约定见 [references/external-tools.md](references/external-tools.md)。

面板里直接编辑文本产出并保存时也遵循同一规则：会生成新的 `r+1` 或 `v+1` 版本文件，不覆盖当前版本；若该版本已被更新，面板会提示刷新后重试。

判断建议（仍以用户确认为准）：

- 错别字、参数微调、局部措辞 → 更新当前版本（`update`）。
- 结构、方向、核心创意变化，或客户要求「再给一版」→ 新版本（`new`）。

不带 `--mode` 时脚本会打印当前版本并以退出码 2 结束，强制先确认，不猜。

### 5. 媒体生成（图片 / 音频 / 视频，自动）

默认由子代理完成，**不要切换主对话模型**：

```text
media_agent({ kind: "image" | "audio" | "video", request: "<完整创作要求>", project?, artifact?, mode?, outputDir?, n? })
```

- 子代理 LLM 模型取自 DSH 面板「配置中心 → 多模态生成」里为每类媒体选定的模型（必须是 DSH 可选模型）；生成引擎模型、API 地址、原始输出目录、默认比例/音色/时长也在那里配置。
- 子代理会读本 skill 的提示词参考与阶段指南，打磨提示词后调用 `generate_image` / `generate_audio` / `generate_video`。
- 传了 `project` + `artifact` 时，生成结果会复制到项目对应位置并按版本规则登记（单文件版本化文件 / 目录型素材目录 + 清单）；未传时只落原始输出目录。
- 传 artifact 前先与用户确认版本策略（首次 new；已有版本 update 还是 new）；工具在缺 mode 时会报错提示。
- 生成前确认数量/时长等计费项；子代理失败两次就停止并报告原因。详细协议见 [references/media-generation.md](references/media-generation.md)。

### 6. 恢复项目

用户回到已有项目时，先跑 `node scripts/context.mjs` 读上下文（会自动使用面板当前项目），再报告：当前阶段、已完成产出及版本、缺什么、下一步建议，然后继续推进。

## 三、先问清楚（不要直接生成）

每类只问最少的问题，用户已经说清的不重复问：

**图片**

1. 用途与画幅：封面/海报/配图/分镜？竖版 9:16、横版 16:9、方图 1:1？
2. 主体与风格：画什么、什么风格（写实/插画/3D/胶片/国风…）？
3. 有没有参考图或必须出现的文字？文字要准确就单独说明。

**音频**

1. 类型：音乐 / 配音 / 音效？
2. 时长与情绪：多少秒、什么情绪、什么节奏？
3. 配音还要问：音色（男/女/少年/沉稳…）、语速、语言、是否需要字幕时间轴。

**视频**

1. 时长与画幅：5s/10s/30s/60s+，竖版还是横版？
2. 叙事：一句话讲什么？有没有参考图/首帧？
3. 交付：只要片段，还是要分镜 + 配音 + 字幕 + 成片？

缺关键信息时给**默认值并说明**（例如「没有指定就按 9:16、8 秒、写实电影感来做」），不要停在提问上。

## 四、工作流路由

| 场景 | 工作流 |
| --- | --- |
| 先判断视频属于哪类（UGC 短/长、TVC、电视剧、电影） | [references/workflows/video-types.md](references/workflows/video-types.md) |
| 单张图 / 快速出图 | [references/image.md](references/image.md) 的六段式提示词 |
| 同一角色/风格的多张图 | [references/workflows/image-series.md](references/workflows/image-series.md) |
| 15–60 秒短视频 | [references/workflows/short-video.md](references/workflows/short-video.md) |
| 5–15 分钟解说/知识长视频 | [references/workflows/ugc-long.md](references/workflows/ugc-long.md) |
| TVC / 品牌广告（15/30/60s + cutdown） | [references/workflows/tvc.md](references/workflows/tvc.md) |
| 电视剧集（bible + 试播集 + 样片） | [references/workflows/series.md](references/workflows/series.md) |
| 电影级短片 / 预告片 | [references/workflows/film.md](references/workflows/film.md) |
| 背景音乐 / 歌曲 | [references/workflows/music.md](references/workflows/music.md) |
| 配音 / 音效 | [references/audio.md](references/audio.md) 的 TTS 与音效章节 |
| 当前阶段怎么问、产出什么、怎么验收 | [references/stage-guides/<阶段>.md](references/stage-guides/00-brief.md) |
| 外部工具生成与回填登记 | [references/external-tools.md](references/external-tools.md) |

## 五、提示词写法（图片与视频共用）

按「主体 → 场景/动作 → 镜头 → 光线 → 风格 → 画质与文字」六段写，一段一个信息层，避免堆形容词：

```text
主体：一位穿深蓝风衣的女性，短发，侧脸
场景/动作：站在雨后的旧城区街口，低头点烟
镜头：中景，35mm，浅景深，背景虚化
光线：傍晚蓝调时刻，霓虹反光，侧逆光
风格：写实电影感，胶片颗粒，低饱和
画质：高细节，皮肤质感真实；画面右下角手写体文字「归途」
```

规则：

- **具体名词优先于抽象形容词**：「旧城区街口」比「有氛围的场景」有效。
- **镜头语言单独成句**：景别、焦段、机位、运动分开写，模型更容易执行。
- **文字渲染**要给出内容、位置、字体风格；文字多时改用后期排版，不赌模型。
- **负面提示**只写真正要避免的：多余手指、水印、畸形、过多文字。
- 视频提示词额外写**运动**：主体动作、镜头运动、时间变化（见 [references/video.md](references/video.md)）。

模板：[templates/image-prompt.md](templates/image-prompt.md)。

## 六、参数速查

图片（以即梦当前界面为准）：

| 参数 | 建议 |
| --- | --- |
| 模型 | Seedream 5.0 Pro / 4.7 适合写实与复杂指令；4.5 稳定；Lite 快；图片美学模型偏风格化 |
| 比例 | 9:16 竖屏、16:9 横屏、1:1 方图、3:4 海报、2:3 印刷 |
| 步数 | 10–20 步日常够用；细节多或文字多时上调到 25–35 |
| 参考强度 | 0.3–0.5 保留风格；0.6–0.8 更贴参考但易丢创意 |

视频：优先 5–10 秒单镜头，分镜逐段生成再剪；图生视频比文生视频稳定；需要转场就用首尾帧。详见 [references/video.md](references/video.md)。

音频：音乐先定 BPM、时长、结构（前奏/主歌/副歌）；配音先定音色与语速；响度与平台有关，交付前统一。详见 [references/audio.md](references/audio.md)。

## 七、数据采集（图片）

数据源是即梦探索页下的**图片子 tab**，从官方分类树自动识别（`scene_list` 里 `item_type_list` 含 `9` 或 `109`）：

| 分类 | 图片子 tab |
| --- | --- |
| 影视作品 | 视觉设定 |
| 动画动漫 | 视觉设定 |
| 平面设计 | 海报、品牌设计 |
| 电商 | 电商头图 |

采集器默认遍历全部 5 个图片子 tab，**每个子 tab 默认只滚动 1 屏**（一屏 20 条；可用 `--screens` 最多滚到 10 屏），默认约 100 条。每个作品一个文件夹：

```text
data/images/<作品ID>/
  image.png|jpg|webp   # 原图：接口返回的原始上传文件（不缩放、不转码）
  meta.json            # 提示词、模型、比例、尺寸、步数、参考强度、作者、点赞收藏、原图链接
  README.md            # 人读版：提示词 + 参数表 + 来源与版权说明
data/images/index.json # 全部作品的索引
```

规则：

- **只下载原图**：使用 `large_images[0].image_url`（`0:0` 原始文件）；没有原图地址的作品跳过，不回退缩略图。
- **去重**：按作品 ID 记录在 `index.json`；ID 已在索引且原图文件存在时直接跳过，同一作品出现在多个子 tab 也只下载一次。`--force` 可强制重下。
- **风控**：分页 API 串行（≥0.9s 间隔），图片并发默认 3（最大 6）且全局限速；429 退避重试，403/412 视为风控立即停止。
- 原图单张通常 1–20 MB，`data/images/*/image.*` 已在 `.gitignore` 忽略：仓库提交元数据与说明，原图保存在本地。

常用命令：

```bash
node scripts/collect-images.mjs                          # 全部图片子 tab，各 1 屏（默认）
node scripts/collect-images.mjs --scene 海报 --screens 3  # 只采「海报」，3 屏
node scripts/collect-images.mjs --limit 20 --dry-run      # 只看前 20 条，不下载
```

参数：`--category`（按分类过滤）、`--scene`（按子 tab 名或 id 过滤）、`--screens`（每个子 tab 滚动几屏，1–10，默认 1）、`--concurrency`（并发下载，1–6，默认 3）、`--limit`（总量上限）、`--out`、`--delay`、`--force`、`--dry-run`。

排查数据源：`node scripts/check-source.mjs`（列出图片子 tab；加 `--scene 海报` 抽样一页，确认提示词、模型与原图链接仍可用）。

校验数据：`node scripts/verify-data.mjs`（检查索引重复、文件夹缺失、meta 不一致；缺原图默认只警告，`--strict` 视为失败）。

本 skill 的所有可执行代码都在 `scripts/` 内（见 [scripts/README.md](scripts/README.md)），不依赖仓库外的临时脚本。

**用法**：翻 `data/images/` 找同类作品 → 读 `README.md` 的提示词与参数 → 改成自己的 brief。**不要直接复用他人提示词发布作品**；图片与提示词版权归原作者，采集仅作学习参考，商用需授权。

## 八、交付规范

- 文件命名：产出统一走版本化命名 `<产出>.v<major>.r<revision>.<ext>`（见「版本规则」），放在对应阶段目录；目录型产出（`shots/`、`characters/` 等）内部文件名自由，由清单版本记录交付内容。
- 目录：一个项目一个文件夹，固定 7 个阶段目录 + `refs/`（由 `new-project.mjs` 生成）；不要另建平行的 `prompts/`、`outputs/` 目录。
- 每次生成记录：模型、参数、提示词、种子/参考图、生成时间，便于复现。
- 交付前检查：画幅与平台匹配、文字无错别字、无水印/畸形、音频无爆音、视频无闪烁。

## 九、质量检查

**图片**：主体清晰、比例正确、文字可读、手部/五官无畸形、风格统一、无多余水印。

**音频**：无爆音/电流声、配音与字幕对齐、音乐不盖过人声、结尾不突兀、响度统一。

**视频**：镜头运动自然、主体不变形、跨镜头角色一致、转场不跳、音画同步、首尾帧完整。

## 十、参考文件

- 阶段引导：[00-brief](references/stage-guides/00-brief.md) · [01-development](references/stage-guides/01-development.md) · [02-preproduction](references/stage-guides/02-preproduction.md) · [03-production](references/stage-guides/03-production.md) · [04-post](references/stage-guides/04-post.md) · [05-review](references/stage-guides/05-review.md) · [06-delivery](references/stage-guides/06-delivery.md)
- 外部工具：[交接与登记契约](references/external-tools.md)
- 媒体生成：[子代理自动生成协议](references/media-generation.md)

- [参考图与提示词](references/image.md) · [音频](references/audio.md) · [视频](references/video.md)
- 工作流：[类型总览](references/workflows/video-types.md) · [系列图](references/workflows/image-series.md) · [短视频](references/workflows/short-video.md) · [长视频](references/workflows/ugc-long.md) · [TVC](references/workflows/tvc.md) · [剧集](references/workflows/series.md) · [电影](references/workflows/film.md) · [音乐](references/workflows/music.md)
- 模板：[图片提示词](templates/image-prompt.md) · [分镜表](templates/shot-list.md) · [音频 brief](templates/audio-brief.md)
- 数据：[data/README.md](data/README.md)（采集格式、版权与刷新方式）
- 完整说明：[README.md](README.md)
