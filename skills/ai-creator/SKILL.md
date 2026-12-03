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

## 二、先问清楚（不要直接生成）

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

## 三、工作流路由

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

## 四、提示词写法（图片与视频共用）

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

## 五、参数速查

图片（以即梦当前界面为准）：

| 参数 | 建议 |
| --- | --- |
| 模型 | Seedream 5.0 Pro / 4.7 适合写实与复杂指令；4.5 稳定；Lite 快；图片美学模型偏风格化 |
| 比例 | 9:16 竖屏、16:9 横屏、1:1 方图、3:4 海报、2:3 印刷 |
| 步数 | 10–20 步日常够用；细节多或文字多时上调到 25–35 |
| 参考强度 | 0.3–0.5 保留风格；0.6–0.8 更贴参考但易丢创意 |

视频：优先 5–10 秒单镜头，分镜逐段生成再剪；图生视频比文生视频稳定；需要转场就用首尾帧。详见 [references/video.md](references/video.md)。

音频：音乐先定 BPM、时长、结构（前奏/主歌/副歌）；配音先定音色与语速；响度与平台有关，交付前统一。详见 [references/audio.md](references/audio.md)。

## 六、数据采集（图片）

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

## 七、交付规范

- 文件命名：`<项目>-<类型>-<序号>.<ext>`，例如 `spring-film-shot03.mp4`、`spring-poster-v2.png`。
- 目录：一个项目一个文件夹，内含 `brief.md`、`prompts/`、`outputs/`、`selects/`。
- 每次生成记录：模型、参数、提示词、种子/参考图、生成时间，便于复现。
- 交付前检查：画幅与平台匹配、文字无错别字、无水印/畸形、音频无爆音、视频无闪烁。

## 八、质量检查

**图片**：主体清晰、比例正确、文字可读、手部/五官无畸形、风格统一、无多余水印。

**音频**：无爆音/电流声、配音与字幕对齐、音乐不盖过人声、结尾不突兀、响度统一。

**视频**：镜头运动自然、主体不变形、跨镜头角色一致、转场不跳、音画同步、首尾帧完整。

## 九、参考文件

- [参考图与提示词](references/image.md) · [音频](references/audio.md) · [视频](references/video.md)
- 工作流：[类型总览](references/workflows/video-types.md) · [系列图](references/workflows/image-series.md) · [短视频](references/workflows/short-video.md) · [长视频](references/workflows/ugc-long.md) · [TVC](references/workflows/tvc.md) · [剧集](references/workflows/series.md) · [电影](references/workflows/film.md) · [音乐](references/workflows/music.md)
- 模板：[图片提示词](templates/image-prompt.md) · [分镜表](templates/shot-list.md) · [音频 brief](templates/audio-brief.md)
- 数据：[data/README.md](data/README.md)（采集格式、版权与刷新方式）
- 完整说明：[README.md](README.md)
