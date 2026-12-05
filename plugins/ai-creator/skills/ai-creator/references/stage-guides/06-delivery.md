# 06-delivery 交付：Master 与发布包

> 面板只读展示；本阶段通过对话与 agent 推进。

## 一句话目标

把审核通过的版本变成符合平台规格的交付物：版本化 master、平台版本、发布包与归档，做到「拿到就能发、以后能复现」。

## 进入本阶段前的前置检查

- `05-review` 的 required 已登记，结论为「通过」（TVC 有客户 / 法务签字记录）。
- 最终 EDL、字幕、音频版本与审核版本是同一份。
- 平台交付规格明确：比例、分辨率、帧率、码率、响度、字幕形式（软 / 硬）、文件大小上限。
- 发布文案所需信息齐全：标题、卖点、标签、CTA、赞助披露、发布时间。
- 归档清单准备好：EDL、提示词、模型版本、授权记录。

## 先问什么

1. 交付到哪些平台、各要什么规格？
   默认：竖屏 9:16 / 横屏 16:9、1080p、24/30fps 按平台；码率与响度按平台规范（见 [video.md](../video.md)）。
2. 是否需要多版本（横竖、15/30/60s、6s cutdown）？
   默认：先交主版 + 目标平台版本；cutdown 按投放需求派生。
3. 字幕要软字幕还是硬字幕？
   默认：保留 SRT 源文件，平台支持就交软字幕；需要烧制时在 EDL 里指定。
4. 发布包包含什么？
   默认：标题 3 候选、简介 150 字内、标签 5–8 个、封面、CTA、发布时间、赞助披露。
5. 交付目录与命名规则？
   默认：`06-delivery/` 下按 `<项目>-<类型>-<序号>.<ext>`；版本文件以 `vX.rY` 为准。
6. `series` / `film` 要不要提案包？
   默认：`film` 交付 `pitch` 提案包；`series` 交样片 + 提案发布包。

## 本阶段产出（按类型）

| 类型 | required 产出 | 可选产出 |
| --- | --- | --- |
| `ugc-short` | `master`（media）、`publish`（text） | — |
| `ugc-long` | `master`（media）、`publish`（text） | — |
| `tvc` | `master`（media）、`deliver`（collection）、`publish`（text） | — |
| `series` | `master`（media）、`publish`（text） | — |
| `film` | `master`（media）、`pitch`（collection） | `teaser`（media） |

## 产出怎么做

### text 类

- `publish`：发布包，按平台写标题（3 个候选）、简介（150 字内）、标签（5–8 个）、封面指认、CTA、发布时间、赞助披露；`series` 的 `publish` 同时承担提案与发布说明。
- 规则：标题与正文不得出现未核实的宣称；赞助 / 广告 / AI 标识按 `compliance` 结论写。
- 登记：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 06-delivery/publish --mode new --note "发布包"
```

### media 类

- `master`：由 `assemble.mjs` 按最终 EDL 渲染，不手剪。默认输出 `06-delivery/master.mp4`，再登记为版本文件；渲染用 H.264、AAC 192k、`+faststart`，分辨率 / 帧率以 EDL 为准。
- 渲染与登记：

```bash
node scripts/assemble.mjs --project <项目目录>
node scripts/artifact.mjs --project <项目目录> --artifact 06-delivery/master --from 06-delivery/master.mp4 --mode new --note "终版 master"
```

- 交付以脚本输出的版本文件 `master.vX.rY.mp4` 为准；确认登记结果前不要删除渲染产物。
- `teaser`（`film` 可选）：30–60s 预告，从 master 派生或单独 EDL，同样用 `--from` 登记；不替代 master。
- 参数建议：竖屏 1080×1920、横屏 1920×1080，24/30fps 与素材一致；短视频响度约 -14 LUFS；文件名带版本号，不覆盖。

### collection 类

- `deliver`（`tvc`）：平台版本与交付包，放 `06-delivery/deliver/`：30/15/6s、横竖版、SRT、封面、命名规范说明；每个文件注明对应 EDL。
- `pitch`（`film`）：提案包，放 `06-delivery/pitch/`：概念文档、剧本、关键帧精选、片花链接、演职员 / 预算摘要（如有）。
- 流程：文件放 `<阶段>/<产出id>/` → 核对与 master 版本一致 → 登记清单：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 06-delivery/deliver --manifest --mode new --note "平台版本"
```

## 验收标准

- [ ] `master` 规格实测达标：分辨率、帧率、码率、时长、响度（ffprobe / 播放器实测）
- [ ] 音画同步、首尾完整、无黑帧；字幕位置在安全区内
- [ ] 横竖版是多版本输出，不是简单裁切（TVC）
- [ ] 发布包信息完整：标题、简介、标签、封面、CTA、披露
- [ ] 所有 required 产出已登记，版本与审核版本一致
- [ ] `deliver` / `pitch` 清单已登记且无旧版
- [ ] 归档齐全：EDL、提示词、模型与参数、授权记录

## 常见失败与修复

| 现象 | 原因 | 修复 |
| --- | --- | --- |
| 拿工作版当交付 | 没重渲染 | 用最终 EDL 重新 `assemble`，按版本登记 |
| 平台裁切 / 压暗 | 比例与安全区没核 | 按平台规格重出，字幕避开边缘 |
| 响度不统一 | 没有统一混音 | 按平台目标响度重混 |
| 文件名混乱 | 手工改名 | 统一 `<项目>-<类型>-<序号>.<ext>` + 版本号 |
| 发布包缺披露 | 漏合规结论 | 按 `compliance` 补赞助 / 广告 / AI 标识 |
| 后续无法复现 | 只存了成片 | 归档 EDL、提示词、模型版本、授权 |

## 推进条件

- 必须齐全：`ugc-short` / `ugc-long` / `series` 的 `master` + `publish`；`tvc` 的 `master` + `deliver` + `publish`；`film` 的 `master` + `pitch`（`teaser` 可选）。
- 本阶段之后没有下一阶段：`stage.mjs --next` 会提示「已经是最后一个阶段」。以 required 齐全 + 用户确认为完成标准，用 `node scripts/context.mjs --project <项目目录>` 复核。
- 回退：需要改片回 `04-post`（`stage.mjs --goto 04-post`），改完重跑 `05-review` 的 QC，再回 06 重新渲染登记。

## 相关文件

- 平台规格与交付：[video.md](../video.md)、[audio.md](../audio.md)
- 渲染与 EDL：[scripts/README.md](../../scripts/README.md)
- 外部工具与回填：[external-tools.md](../external-tools.md)
- 完整说明：[SKILL.md](../../SKILL.md)
