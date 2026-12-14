# 媒体生成（图片 / 音频 / 视频）：子代理自动执行

本文件是「对话里直接生成媒体」的协作协议。它建立在 [external-tools.md](external-tools.md) 的文件级交接之上，但把「外部工具手动生成」升级为「由子代理调用生成工具自动完成」。

## 一、原则

1. **主对话模型不切换**：当前 session 用什么模型，对话就继续用什么模型。
2. **每类媒体一个子代理**：图片、音频、视频分别使用配置中心「多模态生成」里选定的子代理 LLM 模型（必须是 DSH 可选模型列表中的 provider/model）。子代理的思考、提示词打磨、重试都由它自己的模型完成。
3. **像素与声音由引擎生成**：子代理调用 `generate_image` / `generate_audio` / `generate_video` 工具，工具通过 MiniMax API 生成并落盘；密钥只从 DSH 凭据库读取，不进入提示词或项目文件。
4. **登记必须留副本**：当传入 `project` + `artifact` 时，工具会把生成文件复制到项目对应位置，并按版本规则登记（单文件产出 = 版本化文件；目录型产出 = 项目内素材目录 + 清单版本）。

## 二、前置配置（配置中心 → 多模态生成）

在左侧栏「AI 创作」→「配置中心」→「多模态生成」里：

| 配置 | 说明 |
| --- | --- |
| 启用多模态生成 | 关闭后 `media_agent` 与生成工具都会拒绝执行 |
| 子代理 LLM 模型（图片/音频/视频各自） | 负责思考与编排；必须从 DSH 可选模型里选择（例如 `minimax/MiniMax-M4`）；留空回退默认 agent 模型 |
| 生成引擎模型（图片/音频/视频各自） | MiniMax 实际生成模型名（默认 `MiniMax-H3-Image`、`speech-2.6-hd`、`MiniMax-Hailuo-2.3`） |
| 媒体 API 地址 | 默认 `https://api.minimax.cn`；国际账号可改 `https://api.minimax.io` |
| 原始输出目录 | 留空为 `$DSH_HOME/ai-creator/generated/<类型>/`；登记到项目时会复制一份到项目对应位置 |
| 默认比例 / 音色 / 时长 / 分辨率 | 生成参数默认值 |

还需要在 DSH 设置里保存 `MINIMAX_API_KEY` 凭据（配置中心会显示「已配置 / 未配置」）。

## 三、调用方式

主代理用 `media_agent` 把任务交给子代理：

```text
media_agent({
  kind: "image" | "audio" | "video",
  request: "完整创作要求（风格、比例、时长、脚本等）",
  project: "<项目绝对路径>",          // 可选；项目内任务必填
  artifact: "<阶段>/<产出id>",        // 可选；登记到项目时必填
  mode: "new" | "update",              // 可选；首次可省略，更新必须先与用户确认
  outputDir: "<绝对路径>",             // 可选；原始文件目录
  n: 1                                 // 图片张数
})
```

调用后主代理立刻拿到子代理名，可以继续做别的事；子代理完成时返回文件清单、模型与参数摘要。

子代理内部流程：

1. 读取 `references/image.md`、`audio.md` 或 `video.md` 与阶段指南，按当前项目与阶段补全上下文。
2. 打磨提示词与参数（视频可用 `[Push in]` 等运镜命令）。
3. 调用 `generate_<kind>`；传了 `project` + `artifact` 时工具自动复制并登记。
4. 返回 JSON 摘要：`{kind, files, projectFiles, model, params, prompt, notes}`。

## 四、项目登记规则

- `artifact` 必须是该类型项目已登记的产出 id（例如 `ugc-short` 的 `02-preproduction/style`、`03-production/keyframes`）。
- **单文件产出**（`style`、`animatic`、`cover`、`master` 等）：复制为 `<产出>.v<major>.r<revision>.<ext>`，原文件保留在输出目录。
- **目录型产出**（`keyframes`、`shots` 等）：文件复制到 `<阶段>/<产出>/`，并生成 `<产出>.v<major>.r<revision>.json` 清单；同名文件自动加序号，不覆盖已有素材。
- 版本规则不变：首次 `mode=new`；已有版本时必须先问用户是 `update`（r+1）还是 `new`（v+1）。不带 mode 且已有版本时工具报错并给出当前版本，强制确认。
- 面板「创作项目」刷新后即可看到新版本与预览；副本就在项目目录里，不依赖输出目录长期存在。

## 五、成本、时间与失败处理

- **图片**：同步生成，通常数十秒；`n` 越大越慢，按张计费。
- **音频**：同步 TTS，按字符计费；文本上限 10,000 字符。
- **视频**：异步任务，通常数分钟；工具内部轮询到完成才返回，按秒计费。
- 视频模型是否可用取决于 MiniMax 账号套餐：套餐等级不支持时会返回「当前 Token Plan 套餐等级不支持该模型」，此时换可用模型或升级套餐；这不是代码故障。
- 生成前先确认用户意图与数量；批量（多镜头）分批做，不要一次把预算打满。
- 常见失败：
  - 内容安全（1026/1027）：改写提示词，去掉敏感/侵权元素后重试一次；
  - 额度不足（1008）：停止重试，提示用户充值或换引擎；
  - 鉴权失败（1004/2049）：检查 `MINIMAX_API_KEY` 是否保存/有效；
  - 超时：图片可重试；视频先查任务是否已生成，避免重复计费。
- 子代理连续失败两次就停止并报告原因，不要无限重试。

## 六、与手动交接的关系

- 默认走本文件的自动路径。
- 用户指定了别的工具/模型，或需要精细人工挑选时，仍可用 [external-tools.md](external-tools.md) 的交接包：`handoff.mjs` → 外部工具生成 → `artifact.mjs --from/--manifest` 回填。
- 两条路径的登记结果一致：项目内都有副本与版本记录。

## 相关文件

- 配置与运行：`SKILL.md`、[scripts/README.md](../scripts/README.md)、[external-tools.md](external-tools.md)
- 阶段指南：[00-brief](stage-guides/00-brief.md)、[02-preproduction](stage-guides/02-preproduction.md)、[03-production](stage-guides/03-production.md)、[04-post](stage-guides/04-post.md)
- 提示词与参数：[image.md](image.md)、[audio.md](audio.md)、[video.md](video.md)
