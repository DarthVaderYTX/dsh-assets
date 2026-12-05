# 05-review 审核：合规与 QC

> 面板只读展示；本阶段通过对话与 agent 推进。

## 一句话目标

回答「能不能发」：逐项核验平台规则、版权、事实与技审，留下证据与结论；不是再改创意，而是决定放行或打回。

## 进入本阶段前的前置检查

- `04-post` 的 required 已登记，成片工作版可播放（`assemble.mjs --dry-run` 通过）。
- 最终 EDL、字幕、音频版本确定；本阶段核对的是这一版，不是旧素材。
- 平台与品类明确：目标平台规则、广告法规、特殊品类要求（TVC 需客户 / 法务）。
- 素材授权清单已收齐：音乐、字体、肖像、参考图、采集数据来源。
- 事实来源（`ugc-long`）与送审材料（`series`）已备好。

## 先问什么

1. 发到哪个平台、哪类内容？平台规则以哪一版为准？
   默认：按项目目标平台当前规则核对；不确定就标「待平台确认」。
2. 需不需要客户 / 法务签字？谁签、签在哪一版？
   默认：`tvc` 必须有 `approval` 记录；其余类型由用户终审。
3. 事实核查范围多大？（`ugc-long`）
   默认：所有数据、年份、专有名词逐条核；来源链接写进 `fact-check`。
4. 敏感项怎么核：肖像、音乐、字体、商标、特殊品类？
   默认：逐项列「来源 / 授权状态 / 证据」，无授权不放行。
5. QC 标准按什么定？
   默认：分辨率 / 帧率 / 码率 / 时长符合平台；响度约 -14 LUFS；无黑帧、闪烁、音画不同步、字幕错字。
6. `series` 送审包里放哪些材料？
   默认：bible、分集大纲、试播集剧本、样片、字幕、物料索引。

## 本阶段产出（按类型）

| 类型 | required 产出 | 可选产出 |
| --- | --- | --- |
| `ugc-short` | `compliance`、`qc`（text） | — |
| `ugc-long` | `fact-check`、`qc`（text） | — |
| `tvc` | `compliance`、`approval`（text） | — |
| `series` | `pitch`（collection）、`compliance`、`qc`（text） | — |
| `film` | `qc`、`compliance`（text） | — |

## 产出怎么做

### text 类

统一写成「检查项 / 标准 / 结论 / 证据」四列表，结论只写 `通过 / 不通过 / 待补`，不写「整体感觉没问题」。

- `compliance`：平台规则、广告法（绝对化用语、功效宣称、价格）、版权与肖像、标识要求（广告 / AI 生成 / 赞助）；每条写依据与核对日期。
- `fact-check`（`ugc-long`）：每条结论对应来源链接与核对时间；区分事实 / 推测 / 观点。
- `qc`：实测分辨率、时长、帧率、码率（如 `ffprobe`）；听感检查爆音、响度、音画同步；逐条记录。
- `approval`（`tvc`）：客户 / 法务签字记录，写清版本号、日期、意见与修改项。
- 逐项登记：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 05-review/compliance --mode new --note "合规清单"
node scripts/artifact.mjs --project <项目目录> --artifact 05-review/qc --mode new --note "技术 QC"
```

### media 类

本阶段没有 media 产出。QC 用到的截图、波形图放 `refs/`，作为 `qc` 的证据引用，不单独登记。

### collection 类

- `series` 的 `pitch` 送审包：bible、分集大纲、试播集剧本、样片、字幕、物料索引；命名 `P01-bible.md`、`P02-episodes/`，与现有产出对应。
- 流程：材料放 `05-review/pitch/` → 去掉旧版本 → 登记清单：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 05-review/pitch --manifest --mode new --note "送审包"
```

## 验收标准

- [ ] 每个 required 检查项都有结论与证据，没有空项
- [ ] 平台规则逐条对照，不凭印象；红线项为零
- [ ] 版权 / 肖像 / 音乐 / 字体授权有清单与来源
- [ ] `fact-check` 每条有来源与核对时间（`ugc-long`）
- [ ] `qc` 数据实测且对应最终版本：分辨率、时长、码率、响度、无黑帧
- [ ] `tvc` 客户 / 法务签字记录对应最终 master 版本
- [ ] `series` 送审包内容与当前版本一致，无旧版混入

## 常见失败与修复

| 现象 | 原因 | 修复 |
| --- | --- | --- |
| 「应该没问题」当结论 | 没做逐项核验 | 按四列表写结论 + 证据 |
| 平台规则过期 | 凭旧经验 | 以平台当前规则为准，标注核对日期 |
| 只查画面不查声音 | QC 不完整 | 补响度、爆音、音画同步检查 |
| QC 对应旧版本 | 修改后没重跑 | 改完重测，结论绑定版本号 |
| 授权找不到 | 边做边用素材 | 建立素材清单，发布前补齐授权 |
| 送审包混入旧版 | 目录没清理 | 先清理再 `--manifest`，核对版本号 |

## 推进条件

- 必须齐全：`ugc-short` `compliance` + `qc`；`ugc-long` `fact-check` + `qc`；`tvc` `compliance` + `approval`；`series` `pitch` + `compliance` + `qc`；`film` `qc` + `compliance`。
- 所有 required 的结论必须是「通过」或用户明确接受的「待补」；有红线的先打回。
- 先 `node scripts/context.mjs --project <项目目录>` 核对 required，再推进：

```bash
node scripts/stage.mjs --project <项目目录> --next --note "审核通过"
```

- 回退：内容 / 镜头问题回 `03-production`；声音 / 字幕 / 剪辑问题回 `04-post`（`stage.mjs --goto 04-post`）；改完必须重跑 QC，不能沿用旧结论。

## 相关文件

- 平台规格与 QC：[video.md](../video.md)、[audio.md](../audio.md)
- TVC 合规检查：[tvc.md](../workflows/tvc.md)
- 剧集送审：[series.md](../workflows/series.md)
- 数据版权：[data/README.md](../../data/README.md)
