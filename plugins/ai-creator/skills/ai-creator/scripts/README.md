# 脚本

本 skill 的**所有可执行代码都放在这个目录**，不依赖仓库外的临时脚本或全局工具。每个脚本只使用 Node.js 内置模块（`fs`、`path`、`url`、`fetch`），要求 Node 18+。

| 脚本 | 用途 |
| --- | --- |
| `doctor.mjs` | 跨平台环境自检：Node 版本、目录写权限、ffmpeg 是否可用 |
| `new-project.mjs` | 在指定目录创建项目：按类型生成阶段文件夹、project.json、README、CHANGELOG |
| `stage.mjs` | 查看项目状态、推进/回退阶段（写回 project.json 与 CHANGELOG） |
| `context.mjs` | 输出当前项目上下文与阶段简报（项目/阶段/产出完成度/下一步建议），支持 `--json` |
| `artifact.mjs` | 创建或修订版本化产出（v<major>.r<revision>），支持 `--from` 登记外部文件、`--manifest` 登记目录清单 |
| `handoff.mjs` | 为外部工具生成交接包（提示词/参数/期望文件名/登记命令），写到 `refs/handoff/` |
| `assemble.mjs` | 按 `edl.json` 用 ffmpeg 自动拼接成片（剪辑、混音、烧字幕） |
| `collect-images.mjs` | 从即梦探索页的 5 个图片子 tab 采集原图 + 提示词 + 参数，按作品一文件夹存放，默认每个子 tab 1 屏、自动去重 |
| `check-source.mjs` | 检查数据源：列出分类与图片子 tab，抽样一页确认提示词/模型/原图链接仍可用 |
| `check-docs.mjs` | 校验 skill 内 Markdown 的相对链接 |
| `verify-data.mjs` | 校验 `data/images`：索引重复、文件夹缺失、meta 不一致、原图缺失 |
| `lib/project.mjs` | 共享的类型/阶段/产出规格定义与项目读写（内部模块） |
| `lib/brief.mjs` | 项目简报：阶段产出完成度、建议与模板（context.mjs 与面板共用） |
| `lib/scaffold.mjs` | 项目脚手架（CLI 与面板 Host 共用） |
| `lib/artifacts.mjs` | 版本登记核心（不覆盖、v/r 计算、registry/CHANGELOG），CLI 与面板文本编辑共用 |
| `lib/settings.mjs` | 全局设置（项目目录、数据目录、缩略图宽度、分页、默认保存方式）；`$DSH_HOME/ai-creator/settings.json`，环境变量优先 |

## doctor.mjs

```bash
node scripts/doctor.mjs
```

输出平台/架构、Node 版本、skill 目录写权限与 ffmpeg 版本。Node < 18 或目录不可写时退出 1；缺 ffmpeg 只提示（仅 `assemble.mjs` 需要）。

## new-project.mjs

```bash
node scripts/new-project.mjs --type tvc --path ./work/acme-tvc --name "Acme 30s"
```

类型：`ugc-short`、`ugc-long`、`tvc`、`series`、`film`。创建 `00-brief` 到 `06-delivery` 七个阶段目录、`refs/`、`project.json`、`README.md`、`CHANGELOG.md`；目录非空时需加 `--force`。

## artifact.mjs

```bash
# 首次创建 v1.r1
node scripts/artifact.mjs --project . --artifact 01-development/script --mode new

# 同一版本更新：v1.r1 → v1.r2
node scripts/artifact.mjs --project . --artifact 01-development/script --mode update --note "改结尾"

# 新版本：v2.r1
node scripts/artifact.mjs --project . --artifact 01-development/script --mode new --note "改方向"

# 查看登记
node scripts/artifact.mjs --project . --list
```

- 文件名：`<产出>.v<major>.r<revision>.<ext>`，从不覆盖已有文件。
- 不带 `--mode` 且产出已存在时，打印当前版本并以退出码 2 结束——强制先与用户确认「更新当前版本」还是「新版本」。
- `--mode update` 会复制上一版内容到新 revision，便于在其上修改。

## 外部登记：artifact.mjs 的 `--from` 与 `--manifest`

```bash
# 外部工具生成的文件登记为版本
node scripts/artifact.mjs --project . --artifact 03-production/keyframes --from ./frame-01.png --mode new

# 目录型产出登记清单版本（记录文件列表/大小/时间）
node scripts/artifact.mjs --project . --artifact 03-production/shots --manifest --mode new --note "首批镜头"
```

- `--from`：`--ext` 不填时按源文件扩展名；文件被复制成版本名，不覆盖任何已有文件。
- `--manifest`：目标目录是 `<阶段>/<产出id>/`，清单文件为 `<产出id>.vX.rY.json`。
- 两者都需要先与用户确认版本策略（new/update），规则同普通产出。
- 面板里直接编辑文本并保存时也调用同一登记核心，生成新版本（r+1 或 v+1），不会原地覆盖；保存时会校验你打开编辑器时的版本，已被他人更新则提示刷新。

## context.mjs

```bash
node scripts/context.mjs                 # 人读简报
node scripts/context.mjs --json          # 机器可读
node scripts/context.mjs --project ./x   # 指定项目
```

解析顺序：`--project` → `AI_CREATOR_PROJECT` → 面板当前项目指针（`$DSH_HOME/ai-creator/active-project.json`）→ 项目目录中唯一/最近的项目。没有项目时打印新建/选择建议并以 0 退出。

媒体生成（图片/音频/视频）由插件 Host 工具完成，不走 scripts：主代理调用 `media_agent`，子代理调用 `generate_*`，生成结果用 `artifact` 的同一套版本规则登记；详见 skill 的 `references/media-generation.md`。

项目目录与参考数据目录来自面板「配置中心」写入的 `settings.json`（`AI_CREATOR_PROJECTS_ROOT` / `AI_CREATOR_DATA_DIR` 环境变量优先）。`verify-data.mjs` 与 `collect-images.mjs` 的默认数据目录也遵循该设置。

## handoff.mjs

```bash
node scripts/handoff.mjs --project . --artifact 03-production/keyframes [--kind image|video|audio|text] [--force]
```

生成 `refs/handoff/<阶段>-<产出>.md`：提示词占位、参数建议、期望文件名与回填登记命令；已存在时拒绝覆盖（`--force` 覆盖）。

## stage.mjs

```bash
node scripts/stage.mjs --project .              # 当前阶段、产出、下一阶段
node scripts/stage.mjs --project . --next --note "brief 通过"
node scripts/stage.mjs --project . --goto 03-production --note "回退补镜头"
```

- 推进/回退都会写 `project.json` 与 `CHANGELOG.md`。
- 当前阶段没有任何登记产出时，`--next` 会拒绝并要求加 `--force`。

## assemble.mjs

```bash
node scripts/assemble.mjs --project .            # 读取 edl.json，输出 06-delivery/master.mp4
node scripts/assemble.mjs --project . --dry-run  # 只打印 ffmpeg 命令
```

EDL 示例：

```json
{
  "width": 1080, "height": 1920, "fps": 30,
  "clips": [{"file": "03-production/shots/S01-01/take-01.mp4", "in": 0, "out": 3.2}],
  "audio": [{"file": "04-post/audio/vo.mp3", "start": 0, "gain": 0}],
  "music": [{"file": "04-post/audio/bgm.mp3", "gain": -15, "loop": true}],
  "subtitles": "04-post/subtitles/subs.srt",
  "output": "06-delivery/master.mp4"
}
```

需要本机 `ffmpeg`（含 subtitles/libass）。剪辑时间线是数据，渲染是确定性执行：改节奏改 EDL，不手剪。

## collect-images.mjs

```bash
# 默认：全部图片子 tab，各 1 屏
node scripts/collect-images.mjs

# 指定子 tab / 屏数 / 总量
node scripts/collect-images.mjs --scene 海报 --screens 3 --limit 20

# 只看不下载
node scripts/collect-images.mjs --limit 10 --dry-run
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--scene` | 全部 | 图片子 tab 名称或 id（海报、品牌设计、视觉设定、电商头图） |
| `--category` | 全部 | 分类名称或 id |
| `--screens` | 1 | 每个子 tab 滚动屏数，1–10 |
| `--concurrency` | 3 | 原图并发下载数，1–6 |
| `--limit` | 0 | 单次运行下载上限，0 不限 |
| `--out` | `data/images` | 输出目录 |
| `--delay` | 400 | 每张图完成后的随机等待基准（毫秒） |
| `--force` | 关 | 忽略已有数据，强制重下 |

风控保护：分页 API 串行（≥0.9s + 抖动），图片全局限速 ≥0.35s，429 退避重试，403/412 立即停止。

## check-source.mjs

```bash
node scripts/check-source.mjs                  # 列出分类与图片子 tab
node scripts/check-source.mjs --scene 海报     # 抽样一页，检查提示词/模型/原图
node scripts/check-source.mjs --json           # 机器可读
```

站点改版或采集报错时先跑它：确认 5 个图片子 tab 仍能被识别、列表接口仍返回 `prompt`、`model`、`large_images`。

## check-docs.mjs

```bash
node scripts/check-docs.mjs
```

扫描 skill 内所有 Markdown 的相对链接（忽略 http/https 与纯锚点），断链时打印并退出 1。

## verify-data.mjs

```bash
node scripts/verify-data.mjs          # 缺原图只警告
node scripts/verify-data.mjs --strict # 缺原图也算失败
```

检查索引重复 id、作品文件夹缺失、`meta.json` 解析与 id 一致、原图文件缺失、索引与文件夹是否对应。退出码：`0` 一致（可能有警告），`2` 存在问题。

## 约定

- 新增脚本放在本目录，并在本文件登记用途与命令。
- 脚本内的路径必须由 `import.meta.url` 推导，禁止写死本机绝对路径。
- 不在仓库外保存一次性执行脚本；需要复用就落在这里。
