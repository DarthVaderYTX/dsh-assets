# ai-creator

左侧栏 **AI 创作工作室**：把 ai-creator 的创作方法论、版本化项目流程和即梦参考作品库放进一个面板——人工在面板里看项目、翻参考；skill 与命令行脚本随插件分发，供 agent 使用，面板本身不展示技能内容。

## 面板（只读展示）

左侧栏「AI 创作」入口是**只读工作台**：展示项目、阶段、产出与版本、预览与最近变更；创作本身通过对话与 agent 完成。选中项目会写入 agent 上下文指针（见下），方便 skill 的 `context.mjs` 直接接上当前项目。

| 页签 | 内容 |
| --- | --- |
| 创作项目 | 扫描项目目录并展示：当前阶段与门禁、7 阶段路线（各阶段 required 完成度）、**当前阶段建议**（由 skill 的简报生成）、产出清单（按 `text / media / collection` 显示状态与版本，点击预览：文本、图片、视频、音频、目录文件清单）、最近变更（CHANGELOG 尾部）；**文本产出可在预览中编辑并保存**——保存走版本登记，生成 `r+1` 或 `v+1` 新版本，不覆盖当前文件，版本已变化时提示刷新；可打开项目/阶段目录、复制路径、手动刷新；右键项目可打开目录位置或**删除项目**（二次确认：勾选确认后才可删除，删除会连同全部阶段产出与版本历史一起移除，并清理 agent 当前项目指针）。面板不创建、不登记、不推进阶段 |
| 参考作品 | 浏览参考数据目录（默认 `skills/ai-creator/data/images`，可在「配置中心」修改）的即梦探索语料：按模型 / 比例 / 分类筛选、搜索提示词，卡片与详情显示原图、原始提示词、平台改写提示词、参数、作者与来源，参数区一个「复制全部参数」按钮可整块复制（模型 + req_key + 比例/尺寸/步数/参考强度/格式/种子等）；首屏 18 张、按需加载更多 |

参考缩略图：Host 首次访问某张原图时用 `ffmpeg`（或完整 Electron 运行时的 `nativeImage`）生成 JPEG（默认宽 480px，可在「配置中心」调整） 并缓存在 `$DSH_HOME/ai-creator/thumbs/`，卡片只加载缩略图；两者都不可用时回退原图，功能不受影响但会变慢。

面板只读为主：长耗时的采集与 ffmpeg 拼接仍由命令行脚本（或交给 agent）完成。

## 安装

插件是 bundle，需要装进 profile 才生效（skill 随插件注册，不需要再软链到 `~/.dsh/skills`）。

- **Desktop 应用**：打开「插件」页 → 从本地目录安装 → 指向本仓库的 `plugins/ai-creator`。
- **web profile**：在仓库根目录执行 `./install.sh plugin ai-creator`，或 `dsh plugin --profile <profile> add ./plugins/ai-creator`。
- **由 agent 安装**：`plugin_manager install_bundle`，`target` 传 `plugins/ai-creator` 的绝对路径。

安装后新会话生效；已打开的页面在客户端 bundle 重新加载后可看到左侧栏入口。

## 与 agent 协作

1. **选项目**：面板里选中的项目会写到 `$DSH_HOME/ai-creator/active-project.json`，agent 跑 `context.mjs` 时直接命中。
2. **对话生产**：用户对 agent 说"继续这个项目""先写分镜表"，agent 按 skill 的 [阶段引导](../skills/ai-creator/references/stage-guides/) 主动给出下一步建议；用户有明确目的时按需求执行。
3. **外部工具**：媒体类产物由 agent 用 `handoff.mjs` 出交接包，用户在即梦等工具生成后回填，再由 `artifact.mjs --from` 登记；目录型产出用 `--manifest` 登记清单版本。
4. **刷新查看**：agent 写完后，面板点「刷新」即可看到新版本、预览与最近变更。
5. **阶段推进**：required 产出齐全后由 agent 提示、用户确认，再运行 `stage.mjs --next`；面板只展示进度。
6. **手改文本（可选）**：文本产出预览里可直接编辑；保存同样走版本登记（`r+1` / `v+1`），不覆盖当前版本，冲突时提示刷新。

## 随插件分发的文件

- `skills/ai-creator/`（`SKILL.md` + `references/` + `templates/` + `scripts/`）供 agent 使用：插件 `apply` 时通过 `ctx.skills.register` 注册为 runtime skill，卸载时自动注销；面板不展示这些内容。
- 脚本也可单独运行：`node skills/ai-creator/scripts/new-project.mjs …`，`doctor.mjs` / `verify-data.mjs` / `check-docs.mjs` 等都不依赖插件。
- 数据：`skills/ai-creator/data/images/` 只提交索引与元数据，原图在 `.gitignore` 中忽略；克隆后运行 `collect-images.mjs` 补齐，否则参考卡片显示占位。

## 配置中心

第三个页签用于全局设置，保存到 `$DSH_HOME/ai-creator/settings.json`（同名环境变量优先，保存后立即生效，无需重启）：

| 设置 | 默认 | 影响 |
| --- | --- | --- |
| 项目目录 | `$DSH_HOME/ai-creator/projects` | 面板项目列表、状态接口、skill 的 `context.mjs` 解析 |
| 参考作品数据目录 | 插件内 `skills/ai-creator/data/images` | 参考作品页、缩略图、`verify-data.mjs` / `collect-images.mjs` 默认目录 |
| 缩略图宽度 | 480 px | 参考卡片缩略图生成尺寸（160–1280） |
| 参考作品每页数量 | 18 | 参考页初始加载量（6–60） |
| 文本保存默认方式 | 更新当前版本 | 预览编辑文本时的默认版本策略 |
| 多模态生成 | 开启 | 关闭后 `media_agent` 与生成工具拒绝执行 |
| 子代理 LLM 模型（图片/音频/视频各自） | 用默认 agent 模型 | 负责思考与调用工具；必须从 DSH 可选模型中选择 |
| 生成引擎模型（图片/音频/视频各自） | H3-Image / speech-2.6-hd / Hailuo-2.3 | MiniMax 接口实际生成素材的模型 |
| 媒体 API 地址 | https://api.minimax.cn | MiniMax 图片/语音/视频接口地址 |
| 默认输出目录 | `$DSH_HOME/ai-creator/generated` | 原始生成文件目录（项目登记会另存副本） |
| 默认比例/音色/时长/分辨率 | 1:1 / 中文女声 / 6s / 768P | 生成参数默认值 |

「关于」区还会显示插件版本、profile、设置文件与各数据目录的当前生效路径；被环境变量覆盖时会明确提示。

## 多模态生成（子代理 + MiniMax）

对话不再需要手动切换模型，也不要求主模型自己会画图：

1. **配置**：在「配置中心 → 多模态生成」里，先为图片、音频、视频分别选择**子代理 LLM 模型**（下拉列表来自 DSH 实际可选模型，例如 `minimax/MiniMax-M4`），再在「生成引擎（MiniMax API）」里调整引擎模型与默认参数（比例/音色/时长/分辨率）、API 地址与原始输出目录；密钥使用 DSH 凭据库里的 `MINIMAX_API_KEY`。
2. **对话**：用户说"生成一张…/把这段旁白读出来/做个 6 秒视频"，主代理（当前对话模型不变）调用 `media_agent`，把任务交给对应类别的子代理。
3. **执行**：子代理在自己的模型上思考、打磨提示词，调用 `generate_image` / `generate_audio` / `generate_video` 工具；工具调用 MiniMax API 生成并落盘。
4. **登记**：给 `media_agent` 传 `project` + `artifact` 时，生成文件会**复制一份到项目对应位置**并按版本规则登记（单文件 = 版本化文件；目录型 = 项目内素材目录 + 清单），面板刷新即可预览。
5. **手动路径保留**：特殊工具/模型仍可用 `handoff.mjs` + `artifact --from/--manifest` 回填，见 skill 的 `references/external-tools.md`。

模型可见工具：`media_agent`、`generate_image`、`generate_audio`、`generate_video`。图片同步生成；音频为 TTS（≤10,000 字符）；视频为异步任务（数分钟）。所有生成按 MiniMax 计费，调用前先与用户确认数量/时长。

## 项目目录

面板只扫描**一个**项目根目录：

```text
$DSH_HOME/ai-creator/projects/<目录名>/project.json
```

默认值即上面的路径；需要换位置时设置环境变量 `AI_CREATOR_PROJECTS_ROOT`（绝对路径）后重启 DSH。已有项目可以直接移进该目录，每个项目一个子目录。

## 开发

```bash
node build.mjs      # src/client/*.js -> client.js（拼接，无打包器）
node test/smoke.mjs # Host 助手、缩略图缓存、CLI 脚手架 smoke
node --check index.js
```

面板的外观参考飞书设计语言（[色彩规范](https://open.feishu.cn/document/design-specification/design-language/color)）：在 `.ac-root` 作用域内把 `--dsw-alias-*` 映射到飞书色板——中性色 N1–N6 `#1F2329 / #646A73 / #8F959E / #DEE0E3 / #F2F3F5 / #F5F6F7`、品牌蓝 `#1456F0`、成功/警告/危险 `#32A645 / #ED6D0C / #F54A45`，并补一套暗色映射（`body[data-ds-dark-theme]`），组件本身仍只读主题令牌；圆角、阴影、按钮/输入框尺寸也按飞书基础组件收敛（控件 6px、卡片 12px、弹窗 16px）。语言跟随 Host locale（`locale/*.json` 供插件页显示，面板文案在 `src/client/05-messages.js`）。

## 已知限制

- 项目类型、阶段名与门禁来自 skill 的 CLI 数据结构（中文）：英文界面里这些字段仍按中文显示，只有面板自身的界面文案跟随 locale。
- 面板不做采集、不做 ffmpeg 拼接、不改 `project.json`；这些操作仍通过命令行脚本完成。
- 项目目录只扫描配置根目录的一层子目录；已有项目请移入或设置 `AI_CREATOR_PROJECTS_ROOT`。
- 采集中途的风控与网络超时由脚本自身行为决定（403/412 停止逻辑见各脚本）；面板只读，不发起采集请求。

## 结构

```text
plugins/ai-creator/
├── package.json          # dsh.bundle.patch + dsh.client
├── cordis.patch.yml      # 插入 ai-creator 插件行
├── index.js              # Host：注册 skill + /ai-creator-api
├── src/host/             # skill 解析、项目读写、数据集、文档、路径
├── src/client/           # 面板源码（拼接进 client.js）
├── client.js             # 构建产物
├── locale/{zh,en}.json   # 插件页标题/描述
├── icon.svg
├── test/                 # smoke 测试
└── skills/ai-creator/    # 随插件分发的 skill（含参考数据）
```
