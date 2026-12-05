# 02-preproduction 视觉锚点与资产

> 面板只读展示；本阶段通过对话与 agent 推进。

## 一句话目标

定死「同一角色、同一场景、同一风格」的锚点，让后面每张图、每条视频都能对齐；TVC 还要用 animatic 验证节奏与信息顺序。

## 进入本阶段前的前置检查

- `01-development` 的 required 已登记（脚本 / 分镜 / 故事板）；用 `node scripts/context.mjs --project <项目目录>` 核对。
- 分镜 / 剧本里的角色、场景、道具清单可列；本阶段按清单做，不临时加人加景。
- 目标画幅与成片一致（9:16 / 16:9 / 2.39:1），后面不靠裁切救构图。
- 编号规则先定：角色 `CHAR-01`、场景 `LOC-01`、道具 `PROP-01`，全项目复用。
- 参考图保持干净：不要文字、水印、多人脸，否则容易被带偏。

## 先问什么

1. 主要角色几个？每个的外貌锚点是什么？
   默认：1–3 个主角，每人三视图 + 3 个表情 + 服装说明（年龄、发型、体型、标志特征）。
2. 主要场景几个、光线方向如何？
   默认：按剧本场景数编号，`LOC-01` 起，每个场景一张广角主参考 + 光线方向 + 时间。
3. 风格锚点怎么定？
   默认：写实电影感、低饱和、胶片颗粒；风格词只留 1–3 个，配 1 张参考图。
4. 生成路线走图生视频还是文生视频？
   默认：图生视频；先有角色三视图，再出每镜首帧。
5. `tvc`：animatic 做哪一版、多长、给谁看？
   默认：30s 主版，720p，带临时配音，用于 PPM2 对齐节奏。
6. 有没有不能变形的元素（包装 / Logo / 价格 / 文字）？
   默认：后期贴回；生成画面只保证产品形状与材质。

## 本阶段产出（按类型）

| 类型 | required 产出 | 可选产出 |
| --- | --- | --- |
| `ugc-short` | `characters`（collection）、`style`（media） | — |
| `ugc-long` | `style`（media） | `characters`（collection） |
| `tvc` | `assets`（collection）、`animatic`（media） | — |
| `series` | `characters`、`locations`（collection）、`continuity`（text） | — |
| `film` | `characters`、`locations`（collection） | `props`（collection） |

## 产出怎么做

### text 类

- 只有 `series` 有 text 产出 `continuity`：人物关系、时间线、道具、地点、已发生事件，逐集更新。
- 规则：每次新设定先改表、再生成镜头；表内信息要能被别人直接拿去写分镜。
- 登记：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 02-preproduction/continuity --mode new --note "连续性表 v1"
```

- 其他类型的提示词与参数写在 [handoff 交接包](../external-tools.md) 里（`refs/handoff/`），不占版本化产出。

### media 类

- `style`（`ugc-short` / `ugc-long`）：只登记 1 张定稿风格参考图。参数：比例与成片一致；模型 Seedream 4.7 / 5.0 Pro；步数 10–20（文字 / 复杂结构 25–35）；一次出 3–5 张，参考强度 0.3–0.5 保留风格，选中 1 张再登记（见 [image.md](../image.md)）。
- `animatic`（`tvc`）：关键帧 + 临时配音按 15 / 30s 拼；先 720p、24/30fps；目的只是验证节奏与信息顺序，不追质感。可先用 EDL 把工作版输出到本阶段，再回填。
- 流程：提示词与参数先写进交接包（`handoff.mjs`，见 [external-tools.md](../external-tools.md)）→ 即梦等工具生成 → 下载 → 用 `--from` 登记：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 02-preproduction/style --from <图片文件> --mode new --note "风格锚点定稿"
node scripts/artifact.mjs --project <项目目录> --artifact 02-preproduction/animatic --from <视频文件> --mode new --note "30s animatic"
```

### collection 类

- `characters`：每角色正面 / 侧面 / 背面 + 3 表情 + 服装；固定一段外貌描述，全项目复用；参考强度 0.6–0.8。命名 `CHAR-01-front.png`。
- `locations`：每个主要地点 1 张广角主参考 + 光线方向 + 时间；命名 `LOC-01.png`；换镜头只改机位，不改环境词。
- `props`（`film` 可选）：道具首次出现、归属、材质；与 `continuity` 对应，命名 `PROP-01.png`。
- `assets`（`tvc`）：产品正面 / 45° / 细节 + 场景；包装与 Logo 准确优先，文字后期；品牌参考图放 `refs/`。
- 流程：放入 `<阶段>/<产出id>/` → 每类只留入选图 → 登记清单：

```bash
node scripts/artifact.mjs --project <项目目录> --artifact 02-preproduction/characters --manifest --mode new --note "角色锚点"
```

## 验收标准

- [ ] 每个主要角色 ≥3 视图 + 固定描述，跨图能认出同一人
- [ ] `style` 1 张定稿，风格词 1–3 个，后续生成参数与之一致
- [ ] 场景编号连续，光线方向与时间写清
- [ ] 产品包装 / Logo 无变形、无错字（TVC）
- [ ] animatic 时长与目标版本一致，能看出节奏与信息顺序（TVC）
- [ ] `series` 的 `continuity` 覆盖角色 / 场景 / 时间线 / 道具，无矛盾
- [ ] 文件命名统一、无废稿，collection 清单已登记
- [ ] required 的 `style` / `animatic` 已用 `--from` 登记

## 常见失败与修复

| 现象 | 原因 | 修复 |
| --- | --- | --- |
| 参考图带文字 / 水印 / 多人脸 | 直接拿截图当参考 | 换干净参考，或裁掉文字区域 |
| 三视图风格不一 | 换了模型或参数 | 固定模型、步数、风格词，同一批生成 |
| 角色跨图不像 | 参考强度低或描述不稳 | 提到 0.6–0.8，固定描述与首帧 |
| 产品包装变形 | 参考不足、动作大 | 补正面 / 侧面 / 细节参考，只做轻运动 |
| animatic 只是拼图 | 没设计时长与节奏 | 先写 EDL 时长，再配临时配音 |
| continuity 更新滞后 | 边做边改设定 | 新设定先更新表，再生成镜头 |

## 推进条件

- 必须齐全：`ugc-short` `characters` + `style`；`ugc-long` `style`（`characters` 可选）；`tvc` `assets` + `animatic`；`series` `characters` + `locations` + `continuity`；`film` `characters` + `locations`（`props` 可选）。
- 先 `node scripts/context.mjs --project <项目目录>` 核对 required，再推进：

```bash
node scripts/stage.mjs --project <项目目录> --next --note "视觉锚点通过"
```

- 回退：角色 / 风格不对在本阶段重做锚点，不要到 `03-production` 逐镜硬调；分镜问题回 `01-development`（`stage.mjs --goto 01-development`）。

## 相关文件

- 图片与一致性：[image.md](../image.md)、[image-series.md](../workflows/image-series.md)
- 电影 lookbook：[film.md](../workflows/film.md)；TVC animatic：[tvc.md](../workflows/tvc.md)
- 视频参数：[video.md](../video.md)
- 外部工具与回填：[external-tools.md](../external-tools.md)
