# 03-production 关键帧与镜头

> 面板只读展示；本阶段通过对话与 agent 推进。

## 一句话目标

把分镜逐镜变成可用素材：每镜先有合格关键帧（首帧），再生成镜头视频；不合格就回炉，不把问题带进剪辑。

## 进入本阶段前的前置检查

- `02-preproduction` 的 required 已登记：角色 / 场景 / 风格锚点（TVC 还有 animatic 节奏）。
- 分镜 / 镜头表是最新版本，镜号、时长、画幅与后续 EDL 规划一致。
- 角色描述、场景参考图、风格图可从 `02-preproduction/` 直接引用。
- 参数先试再批量：先用 720p / 低步数试构图，定稿再拉高（见 [image.md](../image.md)、[video.md](../video.md)）。
- 生成记录有地方放：提示词、模型、种子、参考图写进交接包或 `refs/prompts/`。

## 先问什么

1. 每镜关键帧出几张、视频出几条 take？
   默认：每镜 2–4 张关键帧、2–3 条 take；`film` 可到 4–8 张、2–5 条。
2. 单镜时长定多少？
   默认：5s 起步；8–10s 只给动作简单的镜头，再长就拆镜。
3. 生成路线：图生视频 / 文生视频 / 首尾帧？
   默认：图生视频，用选中的关键帧当首帧。
4. 运动强度与镜头运动？
   默认：中低运动强度，固定机位或缓慢推 / 移；复杂动作拆成多镜。
5. 画幅与分辨率？
   默认：与成片一致（9:16 或 16:9），先 720p 试、定稿 1080p。
6. 失败镜头重做几轮、什么情况改拆镜？
   默认：每镜最多 2 轮；同镜连续失败就拆镜或改动作，不无限抽卡。

## 本阶段产出（按类型）

| 类型 | required 产出 | 可选产出 |
| --- | --- | --- |
| `ugc-short` | `keyframes`、`shots`（collection） | — |
| `ugc-long` | `visuals`（collection） | `motion`（collection） |
| `tvc` | `shots`（collection） | — |
| `series` | `storyboard`、`keyframes`、`shots`（collection） | — |
| `film` | `keyframes`、`shots`（collection） | `audio`（collection） |

本阶段所有 required 产出都是 collection，没有 text / media 登记。

## 产出怎么做

### text 类

本阶段没有 text 登记。生成记录（提示词、模型、参数、种子、参考图）写进 `refs/prompts/` 或 [handoff 交接包](../external-tools.md)，便于复现；不进阶段版本，但交付时要归档。

### media 类

本阶段没有独立登记的 media 产出：镜头视频以 `keyframes` / `shots` / `motion` collection 内的文件存在，不单独占版本。关键参数：

- 单镜 5s 起步，8–10s 需动作简单；先 720p 试、定稿 1080p；24/30fps 与 EDL 一致。
- 运动强度中低；提示词只写运动（主体动作 + 镜头运动 + 环境变化）；固定种子便于微调。
- 画幅与成片一致，别后期裁；画面内不要生成需要精确识别的文字。

### collection 类

- `keyframes`：每镜 2–4 张（`film` 4–8 张），按「构图 > 角色一致 > 光线匹配」筛选，选中的裁到目标画幅。图像参数：角色参考强度 0.6–0.8，步数 10–20（细节多 25–35）。
- `shots`：每镜 2–3 条 take（`film` 2–5 条）；用图生视频，首帧就是选中关键帧；每镜只做一个主要动作。
- `visuals`（`ugc-long`）：40–80 个画面单元，每单元 2–3 张静帧，选构图最服务信息的一张；同一张图不得用超过 2 次。
- `motion`（`ugc-long` 可选）：从静帧里挑 10–20 个做 3–5s 动态插入，只用于强调数据变化、动作或转场。
- `storyboard`（`series`）：按镜头表出分镜画面，命名 `S01-01.png`，与 `keyframes` 同镜号。
- `audio`（`film` 可选）：现场 / 参考声音按场次命名，供后期对齐。
- 文件结构：`<阶段>/<产出id>/S01-01/frame-01.png`、`take-01.mp4`；每镜留 1 条入选 + 至多 1 条备选，废片移出目录。
- 登记清单：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 03-production/keyframes --manifest --mode new --note "S01 关键帧"
node scripts/artifact.mjs --project <项目目录> --artifact 03-production/shots --manifest --mode update --note "S01 镜头入选"
```

首次登记用 `--mode new`；之后每补一批镜头用 `--mode update`，清单始终指向全部入选文件。

## 验收标准

- [ ] 每个分镜镜号都有关键帧与入选 take，无漏镜
- [ ] 单镜 3–8s（个别 10s 已确认动作简单），总时长接近目标
- [ ] 角色、场景、色调跨镜头一致，首帧就是选中的关键帧
- [ ] 无闪烁、形变、穿帮、黑帧，动作完整落在镜头内
- [ ] 画面内没有需要精确的文字（文字统一后期）
- [ ] 文件可播放，命名与镜号对应，废片已移出目录
- [ ] `keyframes` / `shots`（及 `visuals` / `storyboard`）清单已登记

## 常见失败与修复

| 现象 | 原因 | 修复 |
| --- | --- | --- |
| 跨镜不像同一人 | 首帧不同、描述漂移 | 统一关键帧 + 三视图 + 固定描述与种子 |
| 闪烁 / 抖动 | 运动过大、单镜太长 | 降运动强度、缩到 3–5s、拆镜 |
| 手部 / 五官崩 | 特写 + 快速动作 | 改中景、减少手部动作、剪辑遮挡 |
| 画面文字乱码 | 在视频里生成文字 | 后期加字，不在画面里赌文字 |
| 废片混进清单 | 全目录直接登记 | 先把未过片移出目录，再 `--manifest` |
| 关键帧漂亮但视频不动 | 提示词只写画面没写运动 | 补主体动作 + 镜头运动句 |

## 推进条件

- 必须齐全：`ugc-short` `keyframes` + `shots`；`ugc-long` `visuals`（`motion` 可选）；`tvc` `shots`；`series` `storyboard` + `keyframes` + `shots`；`film` `keyframes` + `shots`（`audio` 可选）。
- 先 `node scripts/context.mjs --project <项目目录>` 核对 required，再推进：

```bash
node scripts/stage.mjs --project <项目目录> --next --note "镜头素材齐"
```

- 回退：关键帧 / 镜头问题在本阶段重生成；角色 / 风格问题回 `02-preproduction`；叙事问题回 `01-development`（`stage.mjs --goto 01-development`）。不要用重复镜头掩盖缺镜。

## 相关文件

- 视频参数与一致性：[video.md](../video.md)
- 图片与关键帧：[image.md](../image.md)、[shot-list.md](../../templates/shot-list.md)
- 类型工作流：[short-video.md](../workflows/short-video.md)、[film.md](../workflows/film.md)、[series.md](../workflows/series.md)
- 外部工具与回填：[external-tools.md](../external-tools.md)
