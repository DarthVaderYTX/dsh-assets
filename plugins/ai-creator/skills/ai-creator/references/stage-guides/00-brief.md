# 00-brief 立项与 brief

> 面板只读展示；本阶段通过对话与 agent 推进。

## 一句话目标

用一页纸回答「为什么做、给谁看、在哪发、做多长、怎样算成」，并把门禁写清楚；后续每个阶段都以这一页为准。

## 进入本阶段前的前置检查

- 项目已创建：`project.json` 的 `type`、`name`、`stage` 正确；没有项目先创建。
- 先跑 `node scripts/context.mjs --project <项目目录>`，确认当前阶段与 required 清单。
- 上一阶段产物：无（这是第一个阶段）。
- 参考资料放 `refs/`：参考片、参考图、竞品链接、客户资料；采集数据见 [data/README.md](../../data/README.md)。
- 先锁定四项再写 brief：类型、平台、时长/画幅、门禁；未定的给默认值并当面说明。

```bash
node scripts/new-project.mjs --type <ugc-short|ugc-long|tvc|series|film> --path <目录> --name "项目名"
node scripts/context.mjs --project <项目目录>
```

## 先问什么

1. 做什么类型、做什么用？（`project.json` 已有类型就一句话复核）
   默认：沿用项目类型；一个项目只做一类，不混 UGC 与广告流程。
2. 给谁看、在哪发？
   默认：`ugc-short` 抖音/小红书；`ugc-long` B 站；`tvc` 客户媒介；`series` / `film` 平台或提案场合。
3. 时长与画幅？
   默认：`ugc-short` 30s、9:16；`ugc-long` 10min、16:9；`tvc` 30s 主版 + 15s/6s、16:9 与 9:16；`series` 单集 45min、样片 3–5min；`film` 概念片 3min、2.39:1 或 16:9。
4. 只讲一件事：核心主张 / 一句话故事是什么？
   默认：agent 先给 3 个候选，用户选定 1 个再往下。
5. 怎样算成功？（完播、转化、客户签字、提案通过…）
   默认：一个可量化主指标 + 一条质量底线。
6. 禁区与门禁？（平台规则、事实核查、广告法、客户审批、授权）
   默认：按类型门禁逐条列出，标注待确认项。

## 本阶段产出（按类型）

| 类型 | required 产出 | 可选产出 | 本阶段重点 |
| --- | --- | --- | --- |
| `ugc-short` | `brief`（text） | — | 目标、平台、时长、CTA、禁区 |
| `ugc-long` | `brief`（text） | — | 受众、章节数、时长、事实核查范围 |
| `tvc` | `brief`（text） | — | 单一主张、受众、媒介、法务禁区 |
| `series` | `bible`（text） | `brief`（text） | logline、世界观、人物、季弧线 |
| `film` | `concept`（text） | `brief`（text） | logline、类型、参考片、片长、用途 |

类型门禁（写进 brief，推进前逐条确认）：

| 类型 | 门禁 |
| --- | --- |
| `ugc-short` | 平台规则、版权、广告标识 |
| `ugc-long` | 事实核查、赞助披露、版权 |
| `tvc` | PPM1 / PPM2、客户签字、广告法 |
| `series` | 剧本终审、平台审片、连续性 |
| `film` | 剧本终审、技术 QC、交付规范 |

## 产出怎么做

### text 类

1. agent 按上面问题起草一页纸，结构固定：目标 / 受众与平台 / 时长与画幅 / 核心主张 / 关键参考 / 成功标准 / 门禁与禁区 / 里程碑。
2. 与用户逐项确认，尤其「一句话主张」「成功标准」「门禁」；有分歧先改文档，不进入下一阶段。
3. 确认后登记。`series` 的 `bible` 至少含 3–6 个主要人物（欲望 / 缺陷 / 秘密）与季弧线（起 / 承 / 转 / 合）；`film` 的 `concept` 至少含 2–3 部参考片与目标片长。

```bash
# 通用类型
node scripts/artifact.mjs --project <项目目录> --artifact 00-brief/brief --mode new --note "brief 确认"
# 剧集
node scripts/artifact.mjs --project <项目目录> --artifact 00-brief/bible --mode new --note "bible 立项通过"
# 电影 / 概念片
node scripts/artifact.mjs --project <项目目录> --artifact 00-brief/concept --mode new --note "概念通过"
```

要改 brief 前先问用户：更新当前版本（`--mode update`，`r+1`）还是生成新版本（`--mode new`，`v+1.r1`）；脚本不覆盖已有文件。

### media 类

本阶段没有 media 产出。参考图、参考片一律放 `refs/`，只供阅读，不登记版本；要成为正式视觉锚点，留到 `02-preproduction` 的 `style`。

### collection 类

本阶段没有 collection 产出。

## 验收标准

- [ ] 一页纸能直接决定「做不做、做多长、发哪」，不需要再补会议信息
- [ ] 平台、时长、画幅、交付形态明确，与项目类型一致
- [ ] 只有一句核心主张；多主张时已由用户选定 1 个
- [ ] 成功标准可量化，质量底线可判断
- [ ] 门禁与禁区逐条列出，标注「已确认 / 待确认 / 需客户确认」
- [ ] 参考资料有来源与用途说明，未当作可商用素材
- [ ] required 产出已登记，版本从 `v1.r1` 开始

## 常见失败与修复

| 现象 | 原因 | 修复 |
| --- | --- | --- |
| brief 写成宣传文案 | 把「怎么讲」提前到「为什么做」 | 只保留目标、受众、平台、时长、主张、标准、门禁 |
| 受众写「所有人 / 年轻人」 | 没细分 | 写一个具体人群 + 1–2 个使用场景 |
| 没有成功标准 | 只谈创意 | 补主指标（完播 / 转化 / 签字）与质量底线 |
| 平台画幅没定就开发 | 想先做内容再适配 | 先定画幅，避免后期裁切、重做构图 |
| 门禁漏项 | 按经验而不是按类型 | 对照类型门禁表逐条确认 |

## 推进条件

- 必须登记：`ugc-short` / `ugc-long` / `tvc` 的 `brief`；`series` 的 `bible`（`brief` 可选）；`film` 的 `concept`（`brief` 可选）。
- 用 `node scripts/context.mjs --project <项目目录>` 核对 required 是否齐全；`stage.mjs` 只检查本阶段有无登记产出，不替你判断内容质量。
- 用户确认后推进：

```bash
node scripts/stage.mjs --project <项目目录> --next --note "brief 通过"
```

- 本阶段是起点，没有可回退的阶段；方向大改就改 brief 并升版本，不要跳到 01 硬改。

## 相关文件

- 类型差异与统一主干：[video-types.md](../workflows/video-types.md)
- 提示词与模板：[image.md](../image.md)、[shot-list.md](../../templates/shot-list.md)
- 项目命令与外部工具：[scripts/README.md](../../scripts/README.md)、[external-tools.md](../external-tools.md)
