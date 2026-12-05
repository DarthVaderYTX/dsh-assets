# 04-post 后期：剪辑、声音、字幕、封面

> 面板只读展示；本阶段通过对话与 agent 推进。

## 一句话目标

把素材变成能看的片子：剪辑决策（EDL）定节奏，声音与字幕补齐信息，封面定第一眼；成片由 EDL 渲染，不手剪。

## 进入本阶段前的前置检查

- `03-production` 的 required 已登记（关键帧 + 镜头；长视频为静帧 + 动态插入）。
- 分镜 / 镜头表最新，镜号与素材文件名对得上。
- 声音文本定稿：旁白 / 台词 / 字幕文本已确认，避免边配音边改稿。
- 平台规格明确：比例、时长、响度、字幕安全区（见 [video.md](../video.md)）。
- 环境确认：`node scripts/doctor.mjs`，ffmpeg 可用（可用 `FFMPEG_PATH` 指定）。

## 先问什么

1. 成片版本与时长？要不要 15s / 6s cutdown、横竖两版？
   默认：先出主版（30s 或目标时长），再派生 cutdown；每个版本独立 EDL。
2. 配音：音色、语速、情绪？
   默认：按用途选音色，中文 4–6 字/秒，句间停 0.2–0.4s（见 [audio.md](../audio.md)）。
3. 音乐：风格、情绪、BPM、结构？
   默认：按 [audio-brief.md](../../templates/audio-brief.md) 写清；无人声铺底，首尾 0.3–1s 淡入淡出。
4. 字幕：语言、单行字数、软字幕还是硬字幕？
   默认：中文，短视频单行 ≤18 字、长视频 ≤20 字；先出 SRT，硬字幕在渲染时烧。
5. 封面要不要、写什么标题？
   默认：`ugc-short` / `ugc-long` 各出 3 张候选选 1 张，标题 6–12 字；没有要求可不做（可选产出）。
6. 调色 / 响度目标？
   默认：短视频约 -14 LUFS，播客 -16 LUFS；同一项目统一色调与 LUT。

## 本阶段产出（按类型）

| 类型 | required 产出 | 可选产出 |
| --- | --- | --- |
| `ugc-short` | `audio`、`edit`（collection）、`subtitles`（text） | `cover`（media） |
| `ugc-long` | `audio`、`edit`（collection）、`subtitles`（text） | `chapters`（text）、`cover`（media） |
| `tvc` | `audio`、`edit`（collection） | — |
| `series` | `edit`、`audio`（collection）、`subtitles`（text） | — |
| `film` | `edit`、`sound`（collection）、`grade`（text） | — |

## 产出怎么做

### text 类

- `subtitles`：按句切分，与配音逐句对齐；短视频单行 ≤18 字、长视频 ≤20 字；专有名词统一。登记时指定扩展名：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 04-post/subtitles --ext srt --mode new --note "字幕 v1"
```

- `chapters`（`ugc-long` 可选）：章节标题 4–10 字 + 时间码 `mm:ss`，与成片一致。
- `grade`（`film`）：调色方案（对比度、饱和度、色偏、LUT 参数）+ 技术 QC 项，全片统一。
- 规则：字幕 / 章节 / 调色方案都要能对上最终 EDL 时间码，不能凭记忆写。

### media 类

- `cover`（`ugc-short` / `ugc-long`，可选）：生成 3 张候选选 1 张；比例与平台一致（9:16 / 16:9 / 3:4）；标题 6–12 字，写清位置、字体风格、颜色；长文案改后期排版。图像参数：模型 Seedream 4.7 / 5.0 Pro、步数 10–20、画面只留一个主体（见 [image.md](../image.md)）。
- 流程：提示词与参数写进交接包（`handoff.mjs`，见 [external-tools.md](../external-tools.md)）→ 即梦生成 → 下载 → `--from` 登记：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 04-post/cover --from <封面文件> --mode new --note "封面定稿"
```

- `cover` 是可选产出，缺失不阻塞推进；要交付平台封面就建议做。

### collection 类

- `audio`：配音 / 音乐 / 音效按 [audio-brief.md](../../templates/audio-brief.md) 组织；命名 `vo-01.wav`、`bgm.mp3`、`sfx/whoosh-01.wav`；WAV 48kHz/24bit，混音人声为主、音乐 -18~-12 dB，响度按平台统一。
- `edit`：EDL 是剪辑决策的数据，放 `04-post/edit/`；`assemble.mjs` 按 EDL 渲染，改节奏就改 EDL。EDL 里写 `width` / `height` / `fps`（默认 1080×1920/30，横屏写 1920×1080），先 `--dry-run` 验证。
- `sound`（`film`）：对白、环境、拟音、混音工程，与 EDL 轨对齐；混音目标见 [audio.md](../audio.md)。
- 版本提醒：`tvc` 每个版本（30 / 15 / 6s）独立 EDL；竖版需要重新构图，不是把横版裁开。
- 登记清单：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 04-post/audio --manifest --mode new --note "配音与音乐"
node scripts/artifact.mjs --project <项目目录> --artifact 04-post/edit --manifest --mode new --note "EDL v1"
```

不要让成片 mp4 留在 `04-post`：master 属于 `06-delivery`。

## 验收标准

- [ ] EDL 覆盖全部分镜，总时长与目标一致（±3s 或 ±5%）
- [ ] `node scripts/assemble.mjs --project <项目目录> --dry-run` 不报错、无缺素材
- [ ] 配音清晰，音乐不盖人声，无爆音 / 电流声
- [ ] 响度统一（短视频约 -14 LUFS），首尾不突兀
- [ ] 字幕逐句对齐、无错字、单行字数达标
- [ ] 封面（如做）文字可读、无错字、比例正确
- [ ] EDL / 音频 / 声音清单已登记，文件命名统一

## 常见失败与修复

| 现象 | 原因 | 修复 |
| --- | --- | --- |
| 手剪成片 | 不用 EDL | 把剪辑点写回 EDL，重新渲染 |
| 音乐盖人声 | 没做音量分层 | 音乐降 3–6 dB，人声段加侧链 |
| 字幕错字 / 串行 | 转写后没校对 | 对照配音稿逐句改，按句切分 |
| 竖版直接裁横版 | 构图没重做 | 重新构图或改画幅，别硬裁 |
| 版本混乱 | 多版手剪 | 每版独立 EDL，自动渲染 |
| 成片散落 | 交付阶段才想归档 | 04 只放工作版与 EDL，master 统一在 06 |

## 推进条件

- 必须齐全：`ugc-short` `audio` + `subtitles` + `edit`；`ugc-long` `audio` + `subtitles` + `edit`（`chapters` / `cover` 可选）；`tvc` `audio` + `edit`；`series` `edit` + `audio` + `subtitles`；`film` `edit` + `sound` + `grade`。
- 先 `node scripts/context.mjs --project <项目目录>` 核对 required，再推进：

```bash
node scripts/stage.mjs --project <项目目录> --next --note "后期完成"
```

- 回退：缺镜头回 `03-production`；声音 / 字幕 / 剪辑问题在本阶段用 `--mode update` 改；不要跨阶段凑素材。

## 相关文件

- 声音与响度：[audio.md](../audio.md)、[audio-brief.md](../../templates/audio-brief.md)
- 剪辑与 EDL：[video.md](../video.md)、[scripts/README.md](../../scripts/README.md)
- 封面：[image.md](../image.md)
- 外部工具与回填：[external-tools.md](../external-tools.md)
