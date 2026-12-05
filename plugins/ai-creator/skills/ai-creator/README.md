# ai-creator

多模态 AI 内容创作 skill：**图片、音频、视频**三类，从一句想法到可用作品。它不只是一个提示词模板集，而是把「定 brief → 选模型与参数 → 生成 → 筛选 → 交付」串成流程，并附带一个可运行的**即梦探索数据采集器**，把优秀作品的原图、提示词与参数整理成可检索的参考库。

## 设计原则

1. **先定 brief 再生成**：用途、画幅、时长、情绪先对齐，减少无效抽卡。
2. **流程补稳定性**：AI 擅长单镜头、单张图；长内容靠分镜、首帧、剪辑与声音组装。
3. **可复现**：每次生成记录模型、参数、提示词与参考图。
4. **原图优先**：采集只保存原始上传文件，不存缩略图。
5. **版权清晰**：采集数据只作学习参考，标注来源与作者。

## 能力与状态

| 类别 | 内容 | 状态 |
| --- | --- | --- |
| 图片 image | 提示词方法、模型与参数、参考图与一致性、系列图工作流、数据采集器 | ✅ 完整 |
| 音频 audio | 音乐/配音/音效 brief、生成与混音交付、音乐工作流 | ✅ 流程与模板 |
| 视频 video | 图生/文生视频、镜头语言、一致性、短视频与电影工作流 | ✅ 流程与模板 |
| 数据采集 | 即梦探索原图 + 提示词 + 参数，按作品一文件夹 | ✅ 图片；音频/视频规划中 |

## 目录结构

```text
plugins/ai-creator/skills/ai-creator/
├── SKILL.md                      # 入口：何时用、怎么问、怎么路由
├── README.md                     # 本文件：完整说明
├── scripts/
│   ├── README.md                 # 脚本清单与约定（所有代码都在 scripts/ 内）
│   ├── context.mjs               # 当前项目上下文 + 阶段简报
│   ├── new-project.mjs           # 按类型创建项目骨架
│   ├── stage.mjs                 # 项目状态与阶段推进
│   ├── artifact.mjs              # 版本化产出（--from 外部文件、--manifest 目录清单）
│   ├── handoff.mjs               # 外部工具交接包
│   ├── assemble.mjs              # 按 edl.json 用 ffmpeg 自动拼接
│   ├── collect-images.mjs        # 即梦探索图片采集器（零依赖，Node 18+）
│   ├── check-source.mjs          # 检查数据源与图片子 tab
│   ├── check-docs.mjs            # 相对链接校验
│   ├── verify-data.mjs           # 数据一致性校验
│   └── lib/                      # project/brief/scaffold 共享模块
├── references/
│   ├── image.md                  # 图片提示词、模型、参数、失败修复
│   ├── audio.md                  # 音乐/配音/音效与混音
│   ├── video.md                  # 视频生成方式、镜头语言、一致性
│   └── workflows/
│       ├── video-types.md        # 五类视频流程调研与类型对比（UGC/广告/剧集/电影）
│       ├── short-video.md        # UGC 短视频 AI 全流程
│       ├── ugc-long.md           # UGC 长视频（解说/知识）AI 全流程
│       ├── tvc.md                # TVC 广告 AI 全流程
│       ├── series.md             # 电视剧开发包 + 样片 AI 流程
│       ├── film.md               # 电影级概念片/预告片 AI 流程
│       ├── image-series.md       # 系列图/角色一致性
│       └── music.md              # 音乐制作流程
├── templates/
│   ├── image-prompt.md           # 图片提示词模板
│   ├── shot-list.md              # 分镜表模板
│   └── audio-brief.md            # 音频 brief 模板
└── data/
    ├── README.md                 # 采集数据格式、字段、命令、版权
    └── images/
        ├── index.json            # 作品索引
        └── <作品ID>/             # 每个作品一个文件夹
            ├── image.png         # 原图（本地保存，git 忽略）
            ├── meta.json         # 完整元数据
            └── README.md         # 人读版
```

## 快速开始

### 1. 安装

这个 skill 随 `ai-creator` 插件分发：插件加载时通过 `ctx.skills.register` 注册为 runtime skill，不需要单独软链到 `~/.dsh/skills`。装插件即在 dsh-assets 仓库根执行：

```bash
./install.sh plugin ai-creator   # desktop profile 请在应用内「插件」页从本地目录安装
```

左侧栏「AI 创作」面板提供项目看板与参考作品浏览，和命令行脚本读写同一套项目目录与数据。

### 2. 读项目上下文

```bash
node scripts/context.mjs        # 当前项目、阶段、产出完成度、下一步建议
node scripts/context.mjs --json # 机器可读，便于 agent 处理
```

解析顺序：对话中明确的项目 → `AI_CREATOR_PROJECT` → DSH 面板选中的当前项目 → 项目目录里唯一/最近的项目。

### 3. 采集参考数据（可选）

```bash
cd plugins/ai-creator/skills/ai-creator

# 全部图片子 tab，每个子 tab 滚动 1 屏（默认）
node scripts/collect-images.mjs

# 只采「海报」子 tab，滚动 3 屏
node scripts/collect-images.mjs --scene 海报 --screens 3

# 只看看前 20 条，不下载
node scripts/collect-images.mjs --limit 20 --dry-run
```

### 4. 开始创作

对 dsh 说「帮我做一张 9:16 的国风海报」即可触发；skill 会先问用途、主体与风格，再给出提示词与参数建议。

## 媒体生成（自动）

配置中心为图片/音频/视频分别选好子代理模型（必须是 DSH 可选模型）后，对话里直接说"生成……"即可：主模型不切换，`media_agent` 子代理完成提示词打磨与生成，结果可自动登记进项目（项目内保存副本）。协议见 `references/media-generation.md`。

## 环境与跨平台

- **Node.js 18+**（使用内置 `fetch`、`node:test` 不需要额外依赖），Windows / macOS / Linux 均可。
- **ffmpeg** 只在 `scripts/assemble.mjs` 拼接成片时需要：
  - macOS：`brew install ffmpeg`
  - Ubuntu/Debian：`sudo apt install ffmpeg`
  - Windows：`winget install Gyan.FFmpeg`，或下载后把 `ffmpeg.exe` 加入 PATH
  - 自定义路径：设置环境变量 `FFMPEG_PATH`（例如 CI 里指向独立二进制）
- 所有脚本只用 Node 内置模块，路径由 `import.meta.url` 推导；项目内路径统一用 `/`，Windows 下同样可跑。
- 脚本带 `#!/usr/bin/env node`，仓库用 `.gitattributes` 强制 LF，macOS/Linux 可直接 `./scripts/xxx.mjs` 执行。
- 环境有疑问先跑：

```bash
node scripts/doctor.mjs
```

## 项目创建与版本管理

skill 以「项目」为单位工作：先建项目，再按阶段推进，每个产出都有版本。

### 创建

```bash
node scripts/new-project.mjs --type tvc --path ./work/acme-tvc --name "Acme 30s"
```

类型：`ugc-short`、`ugc-long`、`tvc`、`series`、`film`。创建：

```text
<项目>/
├── project.json      # 类型、当前阶段、产出登记、版本历史
├── README.md         # 阶段表与推进顺序
├── CHANGELOG.md
├── 00-brief/  01-development/  02-preproduction/  03-production/
├── 04-post/   05-review/       06-delivery/
└── refs/             # 参考资料
```

### 阶段推进

从 `00-brief` 开始，一次一个阶段：生成 AI 产出 → 确认 → 推进阶段 → 进入下一阶段；未过门禁不跳步。

```bash
node scripts/stage.mjs --project .                        # 状态：当前阶段、产出、下一阶段
node scripts/stage.mjs --project . --next --note "brief 通过"
node scripts/stage.mjs --project . --goto 03-production --note "回退补镜头"
```

后期用 EDL 自动拼接，不手剪：

```bash
node scripts/assemble.mjs --project .            # edl.json → 06-delivery/master.mp4
node scripts/assemble.mjs --project . --dry-run
```

### 版本规则

文件名：`<产出>.v<major>.r<revision>.<ext>`，例如 `script.v1.r1.md`、`script.v1.r2.md`、`script.v2.r1.md`。

**每次修改产出前先问用户**：更新当前版本（`r+1`），还是生成新版本（`v+1.r1`）？确认后用脚本执行，绝不覆盖已有文件：

```bash
node scripts/artifact.mjs --project . --artifact 01-development/script --mode new
node scripts/artifact.mjs --project . --artifact 01-development/script --mode update --note "改结尾"
node scripts/artifact.mjs --project . --artifact 01-development/script --mode new --note "改方向"
node scripts/artifact.mjs --project . --list
```

不带 `--mode` 且产出已存在时，脚本会打印当前版本并以退出码 2 结束，强制先确认。

回到已有项目时，先跑 `node scripts/context.mjs`（会自动使用 DSH 面板当前项目），报告当前阶段、产出完成度与下一步建议，再继续。

## 图片创作

- 六段式提示词：主体 → 场景/动作 → 镜头 → 光线 → 风格 → 画质/文字。
- 模型：Seedream 5.0 Pro（复杂指令）、4.7/4.5（主力）、Lite/3.1（草稿）、图片美学 V8.2（风格化）。
- 参数：步数 10–20 日常，参考强度 0.3–0.5 风格、0.6–0.8 构图/角色。
- 系列图：固定角色描述、三视图、模型与参数，见 [image-series](references/workflows/image-series.md)。

详见 [references/image.md](references/image.md)。

## 音频创作

- 音乐先写 brief：用途、风格、情绪、时长、BPM、结构、乐器、人声。
- 配音先改口语文本，再选音色/语速/情绪；字幕按句切分对齐。
- 音效按「动作 + 材质 + 空间」描述。
- 混音：人声为主、音乐铺底、音效点睛；响度按平台（短视频约 -14 LUFS）。

详见 [references/audio.md](references/audio.md) 与 [music 工作流](references/workflows/music.md)。

## 视频创作

- 优先图生视频：先出首帧，再写运动。
- 单镜头 5–10 秒，复杂动作拆镜头；跨镜头用三视图 + 固定首帧保持一致。
- 先看类型与流程差异：[video-types.md](references/workflows/video-types.md)（UGC 短/长视频、TVC、电视剧、电影的统一主干与覆盖参数）。
- 短视频：[short-video.md](references/workflows/short-video.md)。
- 长视频解说：[ugc-long.md](references/workflows/ugc-long.md)。
- 广告片：[tvc.md](references/workflows/tvc.md)。
- 剧集开发：[series.md](references/workflows/series.md)。
- 电影级：[film.md](references/workflows/film.md)（立项 → 剧本 → 视觉开发 → 分镜 → 角色设定 → 关键帧 → 视频 → 剪辑 → 声音 → 调色 QC → 交付）。

## 数据采集

### 来源与图片子 tab

即梦探索页的公开接口：

- 页面：<https://jimeng.jianying.com/ai-tool/explore>
- 分类树：`POST /mweb/v1/get_explore_category_list`，返回分类及其 `scene_list` 子 tab
- 列表：`POST /mweb/v1/get_explore`，参数 `offset / count / category_id`（`category_id` 传子 tab 的 scene id），每页 20 条

图片子 tab 由 `item_type_list` 含 `9` 或 `109` 识别，采集器自动发现，无需手填：

| 分类 | 图片子 tab |
| --- | --- |
| 影视作品 | 视觉设定 |
| 动画动漫 | 视觉设定 |
| 平面设计 | 海报、品牌设计 |
| 电商 | 电商头图 |

默认遍历全部图片子 tab，**每个子 tab 滚动 1 屏**（一屏 = 一页 20 条），可用 `--screens` 最多滚到 10 屏；这是接口层的滚动，不启动浏览器。

### 去重

- 以作品 ID 为准，记录在 `data/images/index.json`。
- 只有当 **ID 在索引中且原图文件存在**时才跳过；图片缺失会重新下载补齐。
- 同一作品出现在多个子 tab，只下载一次（本次运行内用 scheduled 集合，跨运行用索引）。
- `--force` 忽略索引与本地文件，强制重新下载。

### 原图策略

- **只保存原图**：使用 `image.large_images[0].image_url`（`0:0` 原始文件），不缩放、不转码。
- 没有原图地址的作品直接跳过，不回退缩略图。
- 原图单张通常 1–20 MB，因此 `data/images/*/image.*` 在 `.gitignore` 中忽略：仓库只提交元数据与说明，原图保存在本地。

### 目录与字段

```text
data/images/<作品ID>/
  image.png|jpg|webp   # 原图
  meta.json            # prompt、model、params、author、stats、image.urls、references、scene
  README.md            # 提示词 + 参数表 + 来源 + 版权说明
data/images/index.json # 索引（id、子 tab、模型、比例、尺寸、作者）
```

`meta.json` 的关键字段：

| 字段 | 说明 |
| --- | --- |
| `prompt` / `reference_prompt` | 原始提示词 / 平台改写版 |
| `model.name` / `req_key` | 例如 Seedream 4.7 / `high_aes_general_v43` |
| `params` | 比例、宽高、步数、参考强度、格式 |
| `scene` | 所属分类与图片子 tab |
| `author` | 昵称、uid、主页 |
| `stats` | 点赞、收藏、使用数 |
| `image.original_url` | 原图地址 |
| `references` | 参考图（存在时） |

### 命令与参数

```bash
node scripts/collect-images.mjs                          # 全部图片子 tab × 1 屏（默认）
node scripts/collect-images.mjs --scene 海报 --screens 3
node scripts/collect-images.mjs --category 平面设计 --limit 30
node scripts/collect-images.mjs --limit 20 --dry-run
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--screens` | 1 | 每个图片子 tab 滚动几屏（1–10，每屏约 20 条） |
| `--scene` | 全部 | 只采指定子 tab（名称或 id），如「海报」 |
| `--category` | 全部 | 只采指定分类（名称或 id） |
| `--concurrency` | 3 | 原图并发下载数（1–6）；API 分页始终串行 |
| `--limit` | 0 | 总量上限，0 不限 |
| `--out` | `data/images` | 输出目录 |
| `--delay` | 400 | 每张图完成后的随机等待基准（毫秒） |
| `--force` | 关 | 忽略已有数据，强制重下 |
| `--dry-run` | 关 | 只打印，不写文件 |

默认是 5 个子 tab × 1 屏 ≈ 100 条；要更多数据用 `--screens 10` 放到约 1000 条（原图可能达数 GB）。

采集后校验：

```bash
node scripts/check-source.mjs --scene 海报  # 数据源是否仍可用
node scripts/verify-data.mjs                # 索引/文件夹/meta 一致性，缺原图只警告
node scripts/verify-data.mjs --strict       # 缺原图也算失败
```

### 并发与风控

- **API 串行**：分类与分页请求一次只发一个，最小间隔 0.9s + 抖动；这是最敏感的部分，不做并发。
- **下载并发**：`--concurrency` 控制同时下载的原图数，默认 3、最大 6；全局每张间隔 ≥0.35s，并在每张完成后加 `--delay` 随机等待。
- **重试**：429/5xx 指数退避（0.8s → 8s，最多 3 次）；403/412 视为风控立即停止并返回码 2。
- **建议**：默认参数即可；遇到失败先降并发到 1、加大 `--delay`，隔一段时间再跑，不要连续重试。

## 提示词与模板

- [图片提示词模板](templates/image-prompt.md)：六段式 + 参数块 + 负面词。
- [分镜表模板](templates/shot-list.md)：镜号、时长、景别、运镜、画面、声音、状态。
- [音频 brief 模板](templates/audio-brief.md)：音乐、配音、音效三段式。

## 模型与参数速查

来自采集数据的观测（以即梦当前界面为准）：

| 模型 | 定位 |
| --- | --- |
| Seedream 5.0 Pro | 复杂指令、写实、文字与结构 |
| Seedream 4.7 / 4.5 | 日常主力，细节与稳定性均衡 |
| Seedream 5.0 Lite / 3.1 | 快速草稿、批量试方向 |
| 图片美学模型 V8.2 | 风格化插画 |

参数：比例 9:16 / 16:9 / 1:1 / 3:4 / 2:3；步数 10–20（复杂 25–35）；参考强度 0.3–0.8。视频与音频参数见各自参考文件。

## 扩展新类别

当前三类。新增类别（如 3D、文本）时：

1. 在 `references/` 增加该类参考文件，写清 brief、参数、工作流与检查清单。
2. 在 `SKILL.md` 的入口表与路由表登记。
3. 如需数据采集，在 `scripts/` 增加对应采集器，输出到 `data/<类别>/`，保持「一条数据一个文件夹 + meta.json + README.md」。
4. 同步本 README 与 `data/README.md`。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| 采集报 `invalid parameter` | 检查 query 参数（aid / web_version / da_version / aigc_features）是否完整 |
| 采集 0 条 | 换分类或用 `--dry-run` 确认接口；间隔太低可能被限流 |
| 原图下载失败 | 签名 URL 过期，重新运行采集（`--force`） |
| 图片扩展名异常 | 采集器按文件头识别 webp/png/jpg，不用 URL 后缀 |
| 跨镜头角色不一致 | 固定三视图、首帧与描述；减少特写 |
| 视频闪烁/形变 | 降运动强度、缩短时长、固定种子 |

## 版权与合规

- 采集的图片与提示词版权归原作者，仅作学习参考；转载、商用、二次分发需授权。
- 不生成真人肖像、受版权保护的角色或商标；商用前确认平台条款。
- 音乐、字体、参考素材确认授权；AI 生成内容按平台要求标识。
- 每个采集文件夹保留来源链接与作者，便于回溯。

## 路线图

- [ ] 视频探索采集器（原视频 + 提示词 + 参数）
- [ ] 音频素材库与音色清单
- [ ] 提示词质量评分与自动改写
- [x] 项目脚手架与阶段上下文（`new-project.mjs` / `context.mjs` / `stage.mjs`）
- [x] 外部工具交接与登记（`handoff.mjs` / `artifact --from` / `--manifest`）
- [ ] 工作流文档的目录结构统一到 7 阶段（当前部分旧文档仍用扁平目录示例）
