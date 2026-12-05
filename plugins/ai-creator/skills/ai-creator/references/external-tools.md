# 外部工具接入：交接、回填与登记

DSH agent 负责判断、写稿与组织，外部工具负责生成像素与声音。本文件是两者的接口约定：**agent 生成交接包 → 用户在外部工具生成 → 用脚本回填登记**，不改 skill 代码。

## 一、三条产出来源

| 来源 | 适用 | 谁生成 | 登记方式 |
| --- | --- | --- | --- |
| agent 文本 | brief、脚本、分镜、字幕、QC、发布包 | DSH agent 起草，用户确认 | `artifact.mjs --mode new` / `--mode update` |
| 媒体代理自动生成 | 图片、音频、视频（推荐路径） | 每类媒体一个子代理，调用 `generate_*` 工具 | `media_agent` 传 project + artifact；工具自动复制并登记 |
| 外部工具媒体 | 图片、视频、音频（风格图、关键帧、镜头、配音、音乐、封面） | 即梦或其它外部工具 | `artifact.mjs --from <文件>` |
| 脚本派生 | EDL 渲染成片、目录清单、数据校验 | 本 skill 脚本 | `assemble.mjs` + `--from`；`--manifest` |

原则：内容判断归 agent 与用户；确定性执行归脚本；外部工具只负责生成素材。

## 二、交接包（handoff）

生成：

```bash
node scripts/handoff.mjs --project <项目目录> --artifact 02-preproduction/style
```

产物：`refs/handoff/<阶段>-<产出>.md`，例如 `refs/handoff/02-preproduction-style.md`。交接包不登记为版本化产出；重复生成会拒绝覆盖，确认要更新再加 `--force`。可用 `--kind text|image|video|audio` 指定提示词与参数模板，用 `--note` 写补充要求（如「30s 竖版」）。

内容固定包含：

1. 任务与用途：项目、阶段、产出 id、产物形态（单文件 / 目录型）。
2. 提示词占位：图片用六段式；视频写主体动作 / 镜头运动 / 环境 / 风格 / 时长；音频写用途 / 风格 / 情绪 / 结构。
3. 模型与参数：模型、比例、步数、参考强度、时长 / 帧率、响度等（按 [image.md](image.md) 与 [video.md](video.md) 的建议填）。
4. 输出与回填：目录型给命名建议与放置目录，单文件可直接用生成文件名，并附完整登记命令。
5. 交付前自检：比例、文字、无畸形、参数已记录、版权合规。
6. 相关文档：本阶段的 `references/stage-guides/<阶段>.md` 与 [external-tools.md](external-tools.md) 自身。

用法：agent 把交接包填好交给你 → 你拿去即梦 / 其它工具生成 → 下载 → 按期望文件名放好 → 告诉 agent 回填登记。

## 三、回填与登记

### 3.1 单文件（media / text）

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 02-preproduction/style --from <生成的文件> --mode new --note "即梦 Seedream 4.7，步数 20"
```

- 适用：`media` 产出（`style` / `animatic` / `cover` / `master` / `teaser`），以及外部写好的文本。
- 脚本会把文件复制成版本化文件，源文件留在原地；登记后以版本文件为准。
- 模型、参数、参考图写进交接包或 `refs/prompts/`；`--note` 至少写模型与关键参数，便于复现。

### 3.2 目录型（collection）

- 文件放 `<阶段>/<产出id>/`，例如 `03-production/keyframes/S01-01/frame-01.png`、`03-production/shots/S01-01/take-01.mp4`。
- 先筛选：每镜留 1 条入选 + 至多 1 条备选，废片移出目录。
- 生成并登记清单：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 03-production/keyframes --manifest --mode new --note "S01 关键帧"
```

- 清单是版本化 JSON（`<产出>.v<major>.r<revision>.json`），列出目录内文件与大小；增删文件后重跑 `--manifest --mode update` 重建清单，整批替换用 `--mode new`。不要手改清单。

### 3.3 版本规则

- 任何版本都不覆盖：`--mode new` 生成 `v+1.r1`，`--mode update` 生成 `r+1`。
- 改之前先问用户：这次是对当前 `vX.rY` 更新，还是新版本？不带 `--mode` 时脚本会打印当前版本并以退出码 2 结束，强制先确认。
- 外部工具重复生成同一产出也要守版本规则；不能同名覆盖旧文件。

## 四、接口约定

任何外部生成器，只要能满足三件事就能接入：

1. **产出文件**：能把文件落盘到指定路径（图片 / 视频 / 音频 / 文本）。
2. **记录信息**：能给出模型名、关键参数、参考图 / 首帧、生成时间。
3. **回填路径**：知道文件该放 `<阶段>/<产出id>/`（目录型）还是作为单文件登记。

约定：

- **本地命令行型**：用环境变量指路径，不写死本机绝对路径。已有示例：`assemble.mjs` 用 `FFMPEG_PATH`；新工具沿用同类命名（如 `XXX_CLI`、`XXX_PATH`），并写进 `refs/tools/<工具名>.md`。
- **HTTP / API 型**：把请求参数与提示词写进交接包或参数文件，不在脚本里硬编码厂商；密钥用环境变量，不写进项目文件。
- **厂商可替换**：交接包只描述「模型能力 + 参数」，不绑定单一厂商；换工具时只改交接包与回填命令。

### 接入一个新的图片生成 CLI（5 步，不改 skill 代码）

1. 确认 CLI 能非交互运行、把图输出到指定路径，并能打印或写出模型与参数日志。
2. 选一个产出，如 `02-preproduction/style`；跑 `handoff.mjs` 生成交接包，把提示词与参数照抄进 CLI 参数。
3. 生成后按交接包写明的文件名与路径放好；单文件产出也可用任意文件名，回填时用 `--from` 指路径。
4. 回填：`artifact.mjs --from <文件> --mode new`；目录型产出放进 `<阶段>/<产出id>/` 后跑 `--manifest`。
5. 把 CLI 名称、版本、调用命令、环境变量、参数映射写进 `refs/tools/<工具名>.md`，并在 `--note` 与交接包里保留模型信息；最后用 `context.mjs` 复核登记结果。

## 五、版权与合规

- `data/images/` 的采集数据只作学习参考；不要直接复用他人提示词发布作品。
- 外部工具生成的素材同样要确认商用条款；音乐、字体、肖像、商标逐项授权。
- 参考图不要带他人水印、签名或未授权 IP 角色；不要生成真人肖像（除非已获授权）。
- 发布前按平台要求标识 AI 生成内容；保留生成记录（模型、提示词、时间）以便追溯。
- 交接包里的提示词如引用他人作品，只作风格参考，不照搬可识别元素。

## 六、当前限制（P1）

- 自动路径：图片/音频/视频可由 `media_agent` 子代理调用 `generate_*` 生成并自动登记（副本进项目），见 [media-generation.md](media-generation.md)。
- 不提供 API / CLI 自动化适配器：不自动上传、不自动下载、不自动调用厂商接口。
- 脚本不硬编码厂商；新增工具只做文件级适配，不改 skill 代码。
- 需要全自动批处理时，先确认外部工具的条款与配额，再单独评估适配器方案（留待后续版本）。

## 相关文件

- 阶段指南：[00-brief](stage-guides/00-brief.md)、[03-production](stage-guides/03-production.md)、[04-post](stage-guides/04-post.md)
- 提示词与参数：[image.md](image.md)、[video.md](video.md)、[audio.md](audio.md)
- 模板：[image-prompt.md](../templates/image-prompt.md)、[audio-brief.md](../templates/audio-brief.md)
- 项目与版本：[SKILL.md](../SKILL.md)、[scripts/README.md](../scripts/README.md)
- 数据版权：[data/README.md](../data/README.md)
