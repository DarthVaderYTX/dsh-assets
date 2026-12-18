# ai-video-studio M1 实现契约

- 状态：M1 已实现（2026-12-19）；本文件为 M1 实现与验收基线。M1.5 增补（自动/定长时长、时间轴播放头/播放器、版本删除）见 [M1.5 契约](./ai-video-studio-m1.5-contract.md)；M1.6 增补（资产标签、多配置与多参考图、分镜配置选择、解析指纹）见 [M1.6 计划/契约](./ai-video-studio-m1.6-plan.md)；冲突处以较新的增量文档为准
- 适用范围：新插件 `plugins/ai-video-studio` 的 M1 视觉链路；M2（配音、成片）不在本次实现范围
- 关联方案：[AI 视频工坊方案](../proposals/ai-video-studio.md)
- 运行环境：DSH 0.3.0-rc.2（本机实例）；目标目录名为 `ai-video-studio`

本文是实现分工与联调的单一契约。除本文明确约定外，不自行更改字段名、路由和优先级语义；发现契约缺口先记录并在集成时补齐。

## 1. 本次交付范围

必须完成：

1. 左侧栏入口「AI 视频」+ 主面板；顶部三页：项目 / 资产库 / 引擎。
2. 项目、剧本编辑、AI 拆镜（DSH LLM）、拆镜前备份与恢复、项目删除。
3. 数字资产库：角色 / 场景 / 道具 / 风格 / 其他；参考图片、参考声音、纯文字描述、默认分类字段、引用关系、归档与删除保护。
4. 分镜时间轴：编辑、重排、改时长、新增、复制、拆分、删除、撤销/重做（会话内）、版本切换、顺序预览。
5. 分层提示词编译器：镜头描述 > 绑定资产预设 > 项目风格；预览即发送；输入指纹与“内容已变更”标记。
6. 生成：首帧驱动（默认）与直出视频；MiniMax 适配器；异步任务、取消、重试、重启恢复、版本、部分成功。
7. 可配置的引擎页：DSH 拆镜模型、MiniMax 基址、API Key（写入 DSH 凭据）、图片/视频模型、图片面积、视频分辨率、默认时长、原生音频开关、能力提示。
8. 测试、README、根 README 同步、图标、中英文本地化；安装到当前 DSH 并验收。

明确不做（M2 或后续）：TTS/参考声音入生成、成片拼接导出、字幕、转场、口型同步、视频参考素材、长剧本分块拆解、Agent 工具/skill、云同步。

## 2. 目录与写入边界

```text
plugins/ai-video-studio/
  package.json              # lead
  cordis.patch.yml          # lead
  locale/zh.json, en.json   # lead
  icon.svg                  # lead
  README.md                 # lead
  build.mjs                 # frontend
  client.js                 # frontend（构建产物，不在源码内手改）
  src/client/**             # frontend
  src/host/**               # backend
  index.js                  # backend（Host 入口 + API 路由）
  test/**                   # backend 负责 host 测试；frontend 负责 client smoke/build 测试
```

- 并行写入时严格按上述文件归属，不跨范围修改他人文件。
- 根 README、`docs/**`、`install.sh` 由 lead 维护。
- 不引入第三方 npm 依赖；只用 Node 内置模块和浏览器模块表里的 React。
- Client 源码按仓库既有插件方式拼接（参考 `plugins/ai-creator/build.mjs`），不出现 `import`/`export`；构建产物形如 `window.__ModuleLoader__.load({ id: 'ai-video-studio', factory(require) { ... } })`。

## 3. 通用约定

- 路由前缀：`/ai-video-api`，由 Host `webServer.register({ kind: 'prefix', path, handler })` 注册；路由不声明匿名访问，依赖宿主 WebServer 的默认 required auth / connection admission 拒绝未鉴权请求（DSH 0.3.0-rc.2 的 `connection` 服务没有 `requestRejection`；handler 内保留该钩子仅作旧版本兼容，实测未鉴权 `/overview` 返回 401）。
- JSON 请求/响应 UTF-8；错误统一：`{ "error": { "code": "string", "message": "string", "details"?: any } }`。
  - 400 参数/校验；404 未找到；409 版本/引用冲突；422 配置缺失/无法生成；502 供应商失败；504 超时；500 未知。
- 所有 ID 用前缀 + UUID：`prj_` 项目、`sht_` 分镜、`ast_` 资产、`med_` 媒体、`gen_` 生成、`job_` 任务。ID 仅允许 `[A-Za-z0-9_-]`，任何路径拼接都必须校验。
- 时间用 ISO 字符串；数值时长用秒（整数）；大小用 bytes。
- 工作区默认 `$DSH_HOME/ai-video-studio`，可用 `AI_VIDEO_STUDIO_HOME` 覆盖；`DSH_HOME` 取环境变量，否则 `~/.dsh`。所有数据写入此目录；不写插件目录。
- 密钥只从 DSH `credentials` 服务取 `MINIMAX_API_KEY`（缺服务时回退 `process.env.MINIMAX_API_KEY`）；任何 API 响应、日志、错误信息、项目/资产 JSON 都不得包含完整密钥。
- 允许默认保存中英文 UI；项目内容/资产内容与提示词保持用户输入语言；结构标题可用中文。

## 4. 数据模型

### 4.1 设置 `settings.json`

```json
{
  "schemaVersion": 1,
  "model": { "provider": "", "model": "" },
  "engine": {
    "provider": "minimax",
    "baseUrl": "https://api.minimax.cn",
    "imageModel": "MiniMax-H3-Image",
    "imageArea": "2K",
    "videoModel": "MiniMax-H3",
    "videoResolution": "768P",
    "videoDurationSec": 6,
    "videoGenerateAudio": false
  }
}
```

- `model` 为空表示使用 DSH 当前默认模型（`agentDefaultModel.currentSelection()`）。
- 默认基址使用中国站 `https://api.minimax.cn`（本机现有 key 经探测对此站有效；页面可改国际站 `https://api.minimax.io`）。
- 服务端校验：`baseUrl` 必须 http/https 且无尾随 `/`；`imageArea ∈ {1K,2K,4K}`；`videoResolution ∈ {480P,768P,2K,1080P}`；`videoDurationSec` 为 4–15 整数；`videoGenerateAudio` 布尔；模型名非空；`provider` 固定 `minimax`。
- 设置写入原子替换。

### 4.2 资产 `Asset`

```json
{
  "id": "ast_...",
  "kind": "character",
  "name": "林夏",
  "aliases": [],
  "summary": "一句话概要",
  "description": "详细文字设定",
  "facets": [{ "key": "appearance", "label": "外貌", "value": "..." }],
  "media": [{
    "id": "med_...", "kind": "image", "role": "定妆照", "file": "med_xxx.png",
    "originalName": "linxia.png", "caption": "", "primary": true, "mime": "image/png", "bytes": 12345, "createdAt": "..."
  }],
  "tags": [],
  "status": "draft|ready|archived",
  "revision": 1,
  "createdAt": "...",
  "updatedAt": "..."
}
```

- `kind ∈ {character, scene, prop, style, other}`；创建后不可改 kind（需要换类型则新建/复制，M1 不做复制）。
- 默认 facets（创建时补全空值，按 kind）：
  - character：`appearance/外貌`, `costume/服装`, `personality/性格`, `features/标志特征`, `voice/说话方式`
  - scene：`environment/环境`, `time/时间/天气`, `lighting/光线`, `atmosphere/氛围`, `composition/构图特征`
  - prop：`form/形态`, `material/材质`, `scale/尺度`, `state/状态`, `usage/使用方式`
  - style：`style/画风`, `render/渲染质感`, `color/色彩`, `camera/镜头偏好`
  - other：无默认字段
- `facets` 可增删；最多 30 项；label/value 最长 2000；空 value 不进入提示词。
- `media.kind ∈ {image, audio}`；图片格式 png/jpg/jpeg/webp/gif，单文件 ≤ 25 MiB；音频 mp3/wav/m4a，单文件 ≤ 30 MiB；服务端校验扩展名与内容签名。
- 每资产每种 media.kind 至多一个 `primary: true`；上传/更新时自动保证。
- `status`：手动创建为 `ready`；拆镜自动创建为 `draft`；归档为 `archived`（不出现在选择器，但分镜仍可解析）。档案/删除规则见 API。
- revision：资产内容或 media 每次变更 +1；生成快照与输入指纹使用 revision。
- 资产引用：项目分镜的 `characterIds / sceneId / propIds / extraAssetIds / dialogue[].speakerId`。删除资产前检查所有项目（不含备份快照），有引用则 409 并列出引用。
- 读取接口返回资产时追加 `usage: [{ projectId, projectTitle, shotIds: string[] }]` 和 `media[].url` / `media[].absolute url`（客户端只需要 url）。持久化文件不存 usage/url。

### 4.3 项目 `Project`

```json
{
  "id": "prj_...", "title": "未命名项目", "script": "", "aspectRatio": "16:9",
  "style": "", "defaultDurationSec": 6,
  "shots": [], "revision": 1, "createdAt": "...", "updatedAt": "..."
}
```

- `aspectRatio ∈ {16:9, 9:16, 1:1}`；`title ≤ 120`；`script ≤ 30000`（拆镜另有 12000 字符上限）；`style ≤ 3000`；`defaultDurationSec` 整数 1–30。
- `revision` 仅在项目内容（标题/剧本/设置/分镜/恢复拆镜/拆镜替换）变化时 +1；生成记录与任务状态不改变项目 revision。

### 4.4 分镜 `Shot`

```json
{
  "id": "sht_...",
  "title": "雨夜天台",
  "description": "本镜动作与画面，最高优先级",
  "camera": "中景，缓慢推近",
  "plannedDurationSec": 6,
  "sceneId": null,
  "characterIds": [],
  "propIds": [],
  "extraAssetIds": [],
  "dialogue": [{ "id": "d_...", "speakerId": null, "text": "", "delivery": "" }],
  "generationMode": "keyframe",
  "referenceMediaIds": null,
  "createdAt": "...", "updatedAt": "..."
}
```

- `description` 最长 4000；`camera` 最长 500；`title` 最长 120；`plannedDurationSec` 整数 1–30；`dialogue` ≤ 20 条，`text ≤ 1000`，`delivery ≤ 200`。
- `generationMode ∈ {keyframe, direct}`，默认 `keyframe`。
- `sceneId` 可空；`characterIds` / `propIds` / `extraAssetIds` 是资产 ID 数组且不重复。
  - characterIds：character 资产；sceneId：scene 资产；propIds：prop 资产；extraAssetIds：style 或 other 资产。
  - dialogue.speakerId 只能是本镜 characterIds 中的角色或 null（旁白）。
  - `referenceMediaIds` 为 null 表示“自动取全部绑定资产的主参考图”；为数组时，每个 ID 必须属于本镜所绑定资产（含 extra）的图片媒体。空数组表示明确不使用参考图。
- 保存分镜时服务端校验以上约束；违反返回 400 并带字段说明。不存在/已归档资产 ID 仍算存在；归档不阻止。
- 顺序由 `shots` 数组决定，序号总是派生，不存序号；ID 重排不变，拆分创建两个新 ID。
- 分镜编辑面板展示的字段以本契约为准；`generationMode` 是分镜级设置。

项目备份：`projects/<id>/backups/storyboard-<ISO 时间戳>.json`，内容 `{ createdAt, shots }`。只保留最近 5 份。恢复使用最新一份；恢复时移除已不存在的资产/媒体引用，dialogue 说话人失效则置 null；若当前 shots 为空仍可恢复（覆盖为空由用户确认）。

### 4.5 生成记录 `Generation`

目录：`projects/<id>/generations/<shotId>/<generationId>/`，含 `meta.json` 与文件（`keyframe.<ext>` / `clip.mp4`）。

```json
{
  "id": "gen_...", "shotId": "sht_...", "kind": "keyframe|video",
  "mode": "keyframe|direct",
  "active": true,
  "inputFingerprint": "sha256...",
  "provider": "minimax", "model": "MiniMax-H3",
  "params": { "durationSec": 6, "resolution": "768P", "aspectRatio": "16:9", "generateAudio": false },
  "parentId": null,
  "prompt": "实际发送的提示词（keyframe 为首帧提示词，video 为视频提示词）",
  "files": [{ "kind": "image|video", "file": "keyframe.png", "mime": "image/png", "bytes": 0, "width": 0, "height": 0, "durationSec": 0 }],
  "createdAt": "..."
}
```

- 每个镜头每种 kind 至多一个 `active: true`。新成功记录自动成为 active 并取消同 kind 旧 active。`kind: keyframe` 的 active 用于展示首帧；`kind: video` 的 active 用于预览/版本。
- `keyframe` 记录的 `mode` 为 `keyframe`；`video` 记录记录本次任务模式，`parentId` 在首帧驱动时指向本次首帧记录。
- 元数据中不保存绝对路径；API 返回时生成 `files[].url` 与 `posterUrl`（video 的 parent keyframe 的首帧 URL；无 parent 时 null）。
- 版本切换：`active` 切换；可切换 keyframe 或 video 的版本。切换后应校验属于该镜头该 kind。
- 生成快照中的提示词与参数保存后不可变；重新生成产生新记录。

`GenerationView`（API 返回）：

```json
{
  "id": "...", "shotId": "...", "kind": "keyframe|video", "active": true, "stale": false,
  "mode": "keyframe|direct", "parentId": null, "createdAt": "...",
  "provider": "minimax", "model": "MiniMax-H3", "params": {},
  "prompt": "...", "inputFingerprint": "...",
  "files": [{ "kind": "video", "url": "/ai-video-api/media/generation/...", "mime": "video/mp4", "bytes": 0, "width": 0, "height": 0, "durationSec": 6, "filename": "clip.mp4" }],
  "posterUrl": null
}
```

- `stale = (inputFingerprint !== 当前镜头编译指纹)`；镜头无法编译时按 stale=true 处理。每个镜头返回两 kind 的记录，按 `createdAt` 降序。
- 项目/状态接口另返回 `currentFingerprints: { [shotId]: string | null }`（可选但推荐，便于调试；客户端不依赖）。

### 4.6 任务 `Job`

持久化到 `jobs/<jobId>.json`：

```json
{
  "id": "job_...", "projectId": "...", "shotId": "...", "mode": "keyframe|direct",
  "status": "queued|running|succeeded|failed|cancelled",
  "stage": "keyframe|video|done",
  "error": null,
  "provider": "minimax", "model": "MiniMax-H3",
  "providerTaskId": null,
  "keyframeGenerationId": null,
  "videoGenerationId": null,
  "cancelRequested": false,
  "createdAt": "...", "updatedAt": "...", "startedAt": null, "finishedAt": null
}
```

- `JobView` 对客户端不暴露 `providerTaskId`、`cancelRequested`，其余相同并补 `projectId`。`jobs` 返回按创建时间降序，最多取最近 50 条。
- 串行队列（并发 1）；每个镜头同时只允许一个 queued/running 任务。重复请求复用现有活动任务。
- `POST /jobs/:id/retry`：仅 failed/cancelled 可用；重置为 queued，清空 error/providerTaskId，`stage` 按当前镜头 mode 决定；若 mode=keyframe 且存在与当前输入指纹一致的首帧记录，可复用（`stage='video'`），否则重做首帧。`mode` 以当前镜头为准，并被任务更新。
- 取消：queued 直接 cancelled；running 时标记 `cancelRequested` 并 abort 当前 fetch；如已有 H3 `providerTaskId`，可尝试 `DELETE /v2/video_generation/{taskId}`，失败忽略。最终状态为 cancelled；不保证供应商不计费。
- 重启恢复：
  - queued：继续排队；
  - running + stage=video + 有 `providerTaskId`：改回 queued，恢复/继续轮询供应商任务；
  - running 其他情况（首帧进行中、视频创建请求未返回 taskId）：标记 failed，error 说明“服务重启导致任务中断，可重试”；
  - 恢复在插件加载后执行一次，且不能重复创建供应商任务。
- 不自动重试非幂等的任务创建 POST（避免重复计费）；轮询/下载 GET 可对瞬时错误重试；失败后由用户点“重试”或“重新生成”。

## 5. API 契约

所有路径以 `/ai-video-api` 开头。

### 5.1 只读

| 接口 | 响应 |
| --- | --- |
| `GET /overview` | `{ version, workspace, assetCount, projects: ProjectSummary[] }`；`ProjectSummary = { id, title, scriptPreview, shotCount, generatedCount, aspectRatio, updatedAt }`，`generatedCount` 为有 active video 的镜头数 |
| `GET /projects/:id` | `ProjectState` |
| `GET /projects/:id/status` | `{ projectRevision, generations, jobs, backup }`（轮询用；不含 project/assets） |
| `GET /assets` | `{ assets: Asset[] }`（含 usage、media url） |
| `GET /assets/:id` | `{ asset }` |
| `GET /engine` | `EngineState` |

`ProjectState`：

```json
{
  "project": { "...": "Project + shots" },
  "assets": ["...AssetView..."],
  "generations": { "sht_...": ["...GenerationView..."] },
  "jobs": ["...JobView..."],
  "backup": { "available": true, "createdAt": "...", "shotCount": 4 }
}
```

`backup` 无备份时为 `null`。

`EngineState`：

```json
{
  "version": "1.0.0",
  "workspace": "C:/.../.dsh/ai-video-studio",
  "settings": { "...": "4.1 设置" },
  "credential": { "ref": "MINIMAX_API_KEY", "configured": true, "source": "file", "writable": true, "masked": "sk-***" },
  "llm": {
    "providers": [{ "id": "deepseek-official", "name": "DeepSeek" }],
    "models": [{ "provider": "deepseek-official", "id": "deepseek-v4", "name": "DeepSeek V4", "description": "" }],
    "defaultSelection": { "provider": "deepseek-official", "model": "deepseek-v4" },
    "effective": { "provider": "deepseek-official", "model": "deepseek-v4" }
  },
  "capabilities": {
    "image": { "referenceImages": true, "areas": ["1K", "2K", "4K"] },
    "video": {
      "referenceImages": true, "firstFrame": true, "nativeAudio": true,
      "minDuration": 4, "maxDuration": 15, "allowedDurations": [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      "resolutions": ["768P", "2K"]
    },
    "aspectRatios": ["16:9", "9:16", "1:1"]
  }
}
```

- `llm.models` 汇总 `ctx.llm.listProviders()` 与 `listModels`；读取失败返回空列表而不是抛错；`effective` 为设置模型（校验可用）或默认选择；无可用模型时为 null。
- `capabilities` 由保存后的模型推导（见 8.2）；用于 UI 提示。若 `imageModel` 不是 H3 Image 则 `image.referenceImages=false`、`areas=[]`；若 `videoModel` 非 H3 则 `referenceImages=false`、`nativeAudio=false`，时长为 `[6,10]`，分辨率为 `["768P","1080P"]`。H3-Max 最短 5 秒，其余 H3 最短 4 秒；H3 最大 15 秒。

### 5.2 项目

- `POST /projects`：body `{ title?, script?, aspectRatio?, style?, defaultDurationSec? }` → 201 `{ project }`。空标题默认「未命名项目」。
- `PATCH /projects/:id`：body 可含 `title, script, aspectRatio, style, defaultDurationSec, shots` 及必填 `baseRevision`。服务端在锁内比较 revision；不等返回 409 `{ error: { code: 'revision-conflict', message, details: { currentRevision, current } } }`（`current` 至少含 project 或可让客户端刷新）。成功 revision+1，返回 `{ project, generations, jobs }`（`generations/jobs` 用于客户端立即刷新 stale 与活动任务状态；若无生成可返回空对象/空数组）。
  - 只传入需要更新的字段；`shots` 传入时为完整数组。
  - 保存前规范化/校验（4.3/4.4）；保留已有 shot 的 createdAt，更新 updatedAt。
  - 可同时变更 title/script/settings/shots；一次请求只 +1 revision。
- `DELETE /projects/:id` → `{ deleted: true }`；删除项目目录（含生成文件），保留库资产。需客户端二次确认。
- `POST /projects/:id/breakdown`：body `{}`（读取已保存剧本）。成功返回 `ProjectState + warnings: string[]`；失败不修改项目/资产。要求当前 project.script 非空且 ≤12000 字符；无可用 LLM 模型返回 422。
  - 若已有 shots：先把旧 shots 写入备份文件。
  - 拆镜会将识别出的资产按 kind+名称/别名匹配现有非归档资产；未匹配则创建 `draft` 资产（默认 facets、候选 description、summary）。已存在资产不因拆镜被改写。
  - 拆镜替换 shots；project.style 若为空且模型返回 style 可用之；project.title 不改；aspectRatio/defaultDurationSec 不改。
  - 返回的 assets 为完整库；generations 通常为空（旧生成文件保留在磁盘，但其 shot 已不在 project 中，不再展示）。
  - `warnings` 可包含：duration 被调整、未匹配资产以空描述创建、台词说话人无法关联等。
- `POST /projects/:id/restore-storyboard`：body `{}` → `ProjectState`；从最新备份恢复 shots；备份文件不删；revision+1；恢复时清理失效引用（4.4）。
- `POST /projects/:id/generations`：body `{ shotIds: string[] }` → 202 `{ jobs: JobView[] }`。
  - 校验所有 shotId 属于项目；空/重复处理；校验引擎配置（key、model）与每个镜头的可生成性（见 6.3）；任一镜头校验失败则整个请求 422/400 且不建任何任务。
  - 对每个 shot：已有 queued/running 任务则复用该任务；否则创建 queued 任务并入队。`mode` 取 shot.generationMode。
  - 任务在响应后异步执行；客户端通过 `/status` 轮询。
- `POST /projects/:id/shots/:shotId/prompt-preview`：body `{}` → `{ compiled, validator: { canGenerate: boolean, errors: string[], warnings: string[] } }`。
  - `compiled` 见第 7 节；`validator` 用当前引擎配置评估生成可行性（缺 API key、时长不支持、参考图不支持/超限、缺描述等）。预览不写入任何文件，不调用模型。
- `POST /projects/:id/shots/:shotId/generations/:generationId/activate`：body `{ kind? }` → `{ projectRevision, generations, jobs }`（与 `/status` 同形）。校验记录属于该镜头；切换 active。
- `POST /jobs/:id/cancel` → `{ job }`。
- `POST /jobs/:id/retry` → `{ job }`；错误：404、409（非 failed/cancelled 或已有其他活动任务）。

### 5.3 资产

- `GET /assets` → `{ assets }`。
- `POST /assets`：body `{ kind, name, aliases?, summary?, description?, facets?, tags?, status? }` → 201 `{ asset }`。自动补默认 facets；手动创建默认 `ready`；校验 kind/name（1–120）。
- `PATCH /assets/:id`：body 可含 `name, aliases, summary, description, facets, tags, status` 及可选 `baseRevision`。成功 revision+1，返回 `{ asset }`。若 `baseRevision` 不匹配 → 409。拒绝修改 kind。
  - `status` 只能为 draft/ready/archived。
- `DELETE /assets/:id` → `{ deleted: true }`；若被任何项目分镜引用 → 409 `{ error: { code:'asset-in-use', details: { usage } } }`。
- `POST /assets/:id/media?mediaKind=image|audio&filename=<name>&role=<role>&caption=<text>&primary=1`：请求体为原始二进制（Content-Type 为文件 MIME）。→ 201 `{ asset, media }`。校验格式/大小/签名；服务端生成媒体 ID、文件名为 `<mediaId>.<ext>`；若未指定 primary，且该 kind 尚无主素材，则设 primary；若指定 primary=1，清除同类其他 primary。revision+1。
- `PATCH /assets/:id/media/:mediaId`：body `{ role?, caption?, primary?, baseRevision? }`；primary=true 时清同类其他；primary=false 时若它是唯一主素材，允许无主素材。→ `{ asset }`。
- `DELETE /assets/:id/media/:mediaId` → `{ asset }`；删除文件，revision+1；若删除的是主素材，同类下一项自动成为主素材（如有）。在同一事务内遍历所有项目，把该 `mediaId` 从各分镜显式 `referenceMediaIds` 数组剔除（`null` 不动；移除后为空保留 `[]`）；仅对发生变化的项目 revision+1 / updatedAt 更新，确保之后项目保存不会因悬空引用 400。
- `GET /media/asset/:assetId/:mediaId`：读取资产媒体，支持 Range（音频/提供拖动），`Cache-Control: private, max-age=3600`。
- `GET /media/generation/:projectId/:shotId/:generationId/:filename`：读取生成文件，支持 Range；只允许 meta.files 中登记的文件名。视频推断 `video/mp4`，图片按扩展名。

### 5.4 引擎与任务

- `PATCH /engine`：body 可含：
  ```json
  {
    "model": { "provider": "", "model": "" },
    "engine": { "baseUrl": "...", "imageModel": "...", "imageArea": "2K", "videoModel": "...", "videoResolution": "768P", "videoDurationSec": 6, "videoGenerateAudio": false },
    "apiKey": "只写字段，绝不回显",
    "removeApiKey": false
  }
  ```
  - 部分更新；先校验全部字段再写。`model.provider/model` 要同在；非空时用 `llm.listModels(provider)` 校验模型存在（列表不可用时只校验 provider 存在，并把校验降级为提示而非失败）。允许清空（使用 DSH 默认）。
  - 若 `apiKey` 非空：调用 `credentials.set('MINIMAX_API_KEY', apiKey)`（需要服务存在且可写），失败则 422 且不改设置；若 `removeApiKey: true`：调用 `credentials.unset`。同时提供两者返回 400。
  - 成功后返回最新 `EngineState`。不记录密钥。
- `POST /jobs/:id/cancel`、`POST /jobs/:id/retry` 见 4.6。
- `GET /projects/:id/status` 的 `jobs` 与 `GenerationView` 是轮询数据源；无 WebSocket/SSE。

## 6. 提示词编译器与生成规则

### 6.1 输入绑定与参考图

- 编译器入参：`project`、`shot`、`assetsById`、`settings`。只纳入该镜头绑定资产：characters（顺序）、scene、props、extra（style/other，顺序）。
- 参考图 selection：
  - `shot.referenceMediaIds === null`：对每个绑定资产按上述顺序取其 `media` 中 `kind==='image' && primary===true` 的项（没有则跳过）。
  - 数组：按数组顺序取对应媒体（必须已由 API 校验属于绑定资产且为图片）；空数组 = 不用参考图。
  - 风格/其他资产的图片也参与自动选择（放在最后）。
- 参考图数量限制（由模型能力决定）：
  - H3 图片编辑最多 16 张；H3 视频直出最多 9 张；超出时 `validator` 报错，编译器 warnings 同样记录。
  - 非 H3 模型不支持参考图入生成：若最终参考图非空且模式需要把参考图送入模型（keyframe 的图片阶段或 direct 的视频阶段），validator 报错。若 keyframe 模式且图片模型是 H3 但视频模型是旧版：参考图只进图片阶段，首帧进视频，允许。

### 6.2 分层与输出

层级（高 → 低）：

1. L1 镜头专属（最高创作优先级）：`shot.description`、`camera`、台词（作为表演/情境参考，并注明 M1 不出配音）。
2. L2 绑定资产预设（默认；冲突让位 L1）：按 characters → scene → props → extra 顺序输出资产名、description、非空 facets、以及参考图对应说明。
3. L3 项目风格（最低）：`project.style`（非空时）。
4. L0 输出规格：机器参数说明（比例/时长等）放在尾部的 `[输出规格]`，不参与创作优先级竞争；不得被 L1 覆盖。

每层输出为文本层，同时保留结构化 `layers: [{ id: 'shot'|'assets'|'style'|'spec', priority: number, title, content, sources: [...] }]`。`priority` 数值可自定，但顺序与上表一致。

必须包含的从属声明（用于 L2 或参考图块）：

- 对 L1/L2：`镜头要求为最高优先级；角色、场景、道具、风格等预设仅作默认补充，若与镜头要求冲突，以镜头要求为准。`
- 参考图块：`参考图用于保持角色身份、场景与道具特征；分镜要求中明确改变的内容以分镜要求为准。`

参考图块（仅有参考图且该提示词实际使用参考图时）：

```text
[参考图对应]
参考图 1：角色「林夏」— 定妆照（可选 caption）
参考图 2：场景「雨夜天台」— 全景
```

- 必须使用 `参考图 N` 与发送顺序一致。`imagePrompt` 使用参考图时包含；`direct` 视频提示词使用参考图时包含；`keyframe` 模式的 `videoPrompt` 不包含参考图块（视频只接收首帧），并明确“以首帧图作为画面起点，保持角色/场景/道具一致性；镜头要求为最高优先级”。
- 输出结构：

```json
{
  "inputFingerprint": "sha256...",
  "layers": [{ "id": "shot", "priority": 100, "title": "镜头要求｜最高优先级", "content": "...", "sources": ["shot.description"] }],
  "prompts": { "image": "...", "video": "..." },
  "references": [{ "index": 1, "mediaId": "med_...", "assetId": "ast_...", "assetName": "林夏", "assetKind": "character", "role": "定妆照", "caption": "", "url": "/ai-video-api/media/asset/..." }],
  "warnings": [{ "code": "string", "message": "string" }],
  "limits": { "imagePromptMax": 32000, "videoPromptMax": 7000, "maxImageReferences": 16, "maxVideoReferences": 9 },
  "mode": "keyframe|direct",
  "durationSec": 6
}
```

- 两种模式下：
  - `keyframe`：`prompts.image` = L1+L2+参考图块+L3+输出规格；`prompts.video` = L1+L2+“以首帧图…”说明+L3+输出规格（无参考图块）。
  - `direct`：`prompts.video` = L1+L2+参考图块+L3+输出规格；`prompts.image` 仍生成（用于预览/未来），不含首帧说明。
- 合并文本的固定格式建议：

```text
[镜头要求｜最高优先级]
...

[绑定资产预设｜默认；若与镜头要求冲突，以镜头要求为准]
...

[参考图对应]
...

[项目风格｜默认]
...

[输出规格]
...
```

- 提示词长度：超过上限时从**低优先级尾部**截断并追加 warning（不能截掉 L1 的优先语义）；L1 自身超长时截断 L1 并 warning。图片上限 32000，视频上限 7000。
- 台词输出（可选但推荐）：`[对白｜仅作表演与情境参考，本次不生成配音]` 列出说话角色: 文本（语气）。若台词为空可省略。
- `inputFingerprint` 必须覆盖：`aspectRatio`、`style`、`shot` 的 description/camera/plannedDurationSec/sceneId/characterIds/propIds/extraAssetIds/dialogue/generationMode/referenceMediaIds，以及所有绑定资产（含 extra）的 id、kind、revision；不覆盖标题、模型名、项目 revision。用规范化 JSON 的 SHA-256 十六进制。该函数必须同时用于 stale 检测和生成记录写入，不能在两处各算一套。

### 6.3 生成校验（validator）

返回 `{ canGenerate, errors: string[], warnings: string[] }`。校验至少包括：

1. API Key 已配置（`MINIMAX_API_KEY`）。
2. 图片/视频模型已配置；`provider=minimax`。
3. `shot.description` 非空。
4. `shot.plannedDurationSec` 在当前视频模型支持的 allowedDurations 内；否则错误注明“当前模型仅支持 X–Y 秒”等。
5. `keyframe` 模式：若最终参考图非空且图片模型不支持参考图 → 错误（提示配 H3 Image 或取消参考图）；`direct` 模式：参考图非空且视频模型不支持参考图 → 错误。
6. 参考图数量：keyframe 按图片上限；direct 按视频上限。
7. 缺失资产：错误；已归档但存在：允许并 warning。
8. 图片提示词长度超限：可截断并 warning；不阻止。
9. 视频模式与模型：legacy 不支持参考图；H3 支持首帧/参考；直出文本视频要求 H3 时按模型能力。
10. `mode` 与当前镜头一致（生成时以 shot.generationMode 为准）。

`POST /projects/:id/generations` 对每个镜头调用同一 validator；错误直接 422，details 带 `[{shotId, errors}]`。

### 6.4 供应商调用与模型能力

**MiniMax 基址** 默认 `https://api.minimax.cn`（也可配置 `.io`）。所有请求带 `Authorization: Bearer <key>`，`Content-Type: application/json`；下载 URL 无需鉴权。超时：图片同步 600s；视频任务创建 60s，查询 60s；下载 300s。轮询间隔 5s，最长等待 20 分钟。上传/请求体大小：H3 视频请求体建议 ≤64 MiB（base64 参考图需控制）；超限时报错并建议减少图片/分辨率。

**H3 判定**：视频模型以 `MiniMax-H3` 开头；图片模型以 `MiniMax-H3-Image` 开头。其余模型走 legacy。

**H3 视频（`MiniMax-H3` 系列）**：

- 创建：`POST /v2/video_generation`，body：

```json
{
  "model": "MiniMax-H3",
  "content": [
    { "type": "text", "text": "<videoPrompt>" },
    { "type": "image_url", "image_url": { "url": "data:image/png;base64,..." }, "role": "first_frame" }
  ],
  "duration": 6,
  "resolution": "768P",
  "ratio": "adaptive",
  "generate_audio": false
}
```

  - keyframe 模式：content = text + 首帧（`role: first_frame`）；`ratio: "adaptive"`。
  - direct 模式：content = text + 参考图（`role: reference_image`，最多 9 张，data URI）；无参考图则只 text；`ratio` 为项目比例（16:9/9:16/1:1，不能 adaptive）。
  - 不支持在 direct 中混用 first_frame 与 reference_image。首帧图 data URL：从 keyframe 文件读取，mime 依扩展名；视频请求体 ≥ 图片文件大小；若单请求接近/超过 64 MiB，返回友好错误。
  - 创建响应 `{ "task_id": "..." }`；错误为 `{error:{message,type,http_code}}` 或非 2xx。
  - 查询：`GET /v2/query/video_generation/{taskId}`；响应 `{ task: { status, content?: { url }, error?: { message, code }, duration, resolution, ratio } }`。`status ∈ queued|running|succeeded|failed|cancelled`；成功用 `task.content.url` 下载。
  - 取消：`DELETE /v2/video_generation/{taskId}`（尽力而为；仅对 queued 可能成功）。
- 音频：把 `generate_audio` 设为设置值；默认 false。非 H3 legacy 不发该字段。

**H3 图片（`MiniMax-H3-Image*`）**：

- 无参考图：`POST /v1/images/generations`，body `{ model, prompt, aspect_ratio, area, n: 1, response_format: "url", output_format: "png" }`。
- 有参考图：`POST /v1/images/edits`，body `{ model, prompt, images: [{ image_url: "data:image/...;base64,..." }, ...], aspect_ratio, area, n: 1, response_format: "url", output_format: "png" }`（1–16 张，按编译顺序）。
- 响应（非流式）：`{ data: [{ url, size, revised_prompt } | { error: { code, message } }], output_format, usage? }`。取第一个带 url 的项；全部失败则抛错误（用 error.message）。
- 下载图片到生成目录；`output_format` 为 png 时扩展名 .png。宽高从 `size`（`WxH`）解析。超时 600s，不自动重试 POST（避免重复计费）。
- 请求体总大小：若参考图 base64 累计可能超 64 MiB，报错提示减少参考图或降低面积。

**Legacy 视频（非 H3）**：

- 创建：`POST /v1/video_generation`，body `{ model, prompt, duration, resolution, prompt_optimizer: true, ...(firstFrame ? { first_frame_image: "data:image/...;base64,..." } : {}) }`。首帧驱动时发送；direct 不发送参考图（validator 已阻止）。
- 查询：`GET /v1/query/video_generation?task_id=...`，成功时 `status: "Success"` 且含 `file_id`；失败 `status: "Fail"`，取 `base_resp.status_msg`。
- 取文件：`GET /v1/files/retrieve?file_id=...` → `file.download_url`；下载保存为 `clip.mp4`。
- 时长为模型支持值（validator 用 `[6,10]`）；分辨率为 768P/1080P（配置透传）。
- 错误体常为 `{ base_resp: { status_code, status_msg } }`；统一提取 message。H3 的 OaiError 也统一提取。

**Legacy 图片（非 H3）**：`POST /v1/image_generation` body `{ model, prompt, aspect_ratio, n: 1, response_format: "url" }`；解析响应中 `data[].url` 或 `data.image_urls[]`。不支持参考图（validator 阻止）。

**下载与元数据**：从 CDN 下载后保存到 `projects/<pid>/generations/<shotId>/<genId>/`。媒体类型由 Content-Type/扩展名/响应字段决定；视频写入 `clip.mp4`。记录宽高/时长：视频时长取任务响应 `duration` 或计划时长（若响应缺失），图片取 `size` 或响应；下载内容大小必须写入 meta。

**错误与重试**：

- 轮询 GET 的瞬时错误（网络错误/5xx/429）最多重试 3 次退避（1s/2s/4s）；任务创建错误不自动重试；若创建响应丢失但可能已计费，由用户手动重试并知情。
- 用户可取消；取消后需检查 `cancelRequested` 并写 cancelled，避免 abort 被误记为 failed。
- 错误消息面向用户可读；带上供应商 message 与 task id（若有）；不包含 API key。

## 7. AI 拆镜契约

- 使用 DSH `ctx.llm.stream()`；模型：settings.model（provider+model）优先；否则 `ctx.get('agentDefaultModel')?.currentSelection()`；无则 422，提示到引擎页配置或 DSH 默认模型。
- 调用形式：

```js
ctx.llm.stream({
  provider, model,
  system: SYSTEM_PROMPT,
  messages: [{ role: 'user', content: [{ type: 'text', text: userPrompt }] }],
  signal,
})
```

不要依赖 `temperature`/`maxTokens` 必被某些模型接受；可省略。读取 `text-delta` 拼接；`finish` 的 `reason.kind === 'error'` 时抛错；忽略 reasoning。整体超时 180s；客户端断开时 abort。若模型需要，可按返回错误重试一次。
- 调用失败/超时/无模型：不改数据，返回 422/502/504。
- 输出 JSON（仅 JSON，不要 Markdown 代码围栏；提取时兼容围栏/前后说明）：

```json
{
  "title": "可选",
  "style": "可选，画面风格建议",
  "characters": [{ "name": "角色名", "summary": "一句话", "description": "外貌/服装/性格等文字设定" }],
  "scenes": [{ "name": "场景名", "summary": "一句话", "description": "环境/时间/光线等文字设定" }],
  "props": [{ "name": "道具名", "summary": "一句话", "description": "形态/材质等文字设定" }],
  "shots": [{
    "title": "镜头标题",
    "description": "本镜画面/动作的详细描述（最高优先级文本）",
    "camera": "景别/运镜/节奏",
    "durationSec": 6,
    "characters": ["角色名"],
    "scene": "场景名或null",
    "props": ["道具名"],
    "dialogue": [{ "speaker": "角色名或null", "text": "台词", "delivery": "语气/表演" }]
  }]
}
```

- SYSTEM 需强调：`description` 必须详细、可直接用于 AI 视频；镜头数量按剧情拆分，每个镜头 4–15 秒（以当前引擎可用时长为准）；角色/场景/道具名称在各镜头与候选列表中保持一致；优先复用“现有资产”的精确名称/别名；未匹配的新实体必须在候选列表给出 description；对白不要混入画面描述（除表演动作），带说话人；只输出 JSON。用户 prompt 含：剧本、拆解约束（镜头数建议 3–30、时长范围/默认）、现有资产摘要（kind、name、aliases、summary，最多 200 项）、项目风格（若有）。
- 若输出不是合法 JSON：做一次“修复”调用（把原始输出与校验错误发回，要求只返回合法 JSON）；仍失败则失败，不写数据。
- 解析与归一化：
  - 兼容 `shots` 非空；description 为空 → 丢弃该镜头并 warning 或让失败？建议丢弃空描述镜头并在 warnings 说明；若所有镜头空则失败。
  - 时长：在当前引擎 `allowedDurations` 中取；非法取 project.defaultDurationSec（若可用）否则 first allowed；调整时加 warning。最多 100 个镜头，超出截断并 warning。
  - 资产名匹配：按 kind + normalize(name 或 alias) 匹配现有非归档资产；`normalize = trim → lowercase → 去空白与常见标点`。未匹配：使用候选描述创建 `draft` 资产；若镜头引用了未出现在候选中的名字，创建 `draft` 资产（description 空、summary 空）并 warning。候选列表同 kind 同名去重。
  - 映射：characterIds（去重保序）、sceneId、propIds；找不到的引用按上一条创建（与 candidate 合并）。
  - dialogue.speaker：按名称匹配 character 资产；若未在本镜 characterIds 中，则追加到 characterIds；若找不到则 speakerId=null 并 warning。`dialogue[].id` 生成 `dlg_<uuid>`；过滤空 text。
  - shots 替换后重新分配 `sht_<uuid>`、timestamps、默认 `generationMode: 'keyframe'`、`referenceMediaIds: null`、`extraAssetIds: []`。旧 shots 备份。
  - 新资产默认 facets 空值；若候选 description 非空则写入 description；status draft。
  - 若 project.style 为空且 model.style 非空：写入 project.style（≤3000）。
  - 返回 warnings：调整时长、空描述丢弃、未匹配资产创建等。
- 拆镜时资产库可能存在旧资产与备份；不删除任何资产。
- Key 安全：LLM 请求不发送 API key（DSH 服务处理）。

## 8. UI 契约

### 8.1 页面结构（必须）

- 左侧栏入口：`sidebar.panellist`，id `ai-video-studio`，order 32，label 跟随 locale（zh「AI 视频」，en「AI video」）；图标为原创影片/分镜符号。
- 主面板：`main`，key `ai-video-studio`，locale namespace `ai-video-studio`。
- 顶部：品牌区「AI 视频工坊 / AI Video Studio」+ 顶层 tabs：**项目 / 资产库 / 引擎**。显示加载/错误/重试；全局 toast。
- 项目页：
  - 文件列表/卡片（名称、剧本摘要、分镜数、已生成数、比例、更新时间），新建项目、删除项目（确认）。
  - 进入项目：返回项目、可编辑标题、自动保存状态；子 tabs：**剧本 / 分镜**；项目菜单含“恢复上一版分镜”（有备份时）与“删除项目”。
  - 剧本 tab：大文本域（自动保存）、项目设置（比例、默认时长、风格）、AI 拆解按钮；拆解中 spinner/禁用；失败提示；拆解完成后进入分镜并显示 warnings。
  - 分镜 tab：时间轴 + 右侧分镜编辑面板；工具栏（新增/生成选中/生成全部/顺序预览/撤销/重做/缩放）。
- 时间轴：
  - 时间尺（秒）、横向滚动、缩放（例如 24–80 px/秒，默认 40）；播放头可省略但需显示选中镜头。
  - 镜头卡片宽度按计划时长比例（最小宽度保证可点），展示序号、缩略图/占位、标题或描述摘要、时长、状态徽标、绑定角色/场景名称小标（可截断）。
  - 拖拽重排（HTML5 drag 或指针事件；显示插入位置）；拖右边缘改计划时长（整数 1–30 秒，按像素换算，至少 1 秒；松手提交）；点击选中。
  - 新增、复制、拆分（复制为两个并分配时长）、删除（确认）、撤销/重做（会话内；至少覆盖结构操作与时长；文本编辑可用原生输入撤销；若实现全量快照，每条快照粒度不要细到每个按键）。**实现决策**：撤销/重做使用 client 侧 shots 快照栈，覆盖新增、删除、复制、拆分、重排、改时长、绑定选择与生成方式；文本框采用 blur 时记录一步；限制 30 步；撤销/重做后触发自动保存。
  - 镜头状态：未生成 / 排队 / 首帧生成中 / 视频生成中 / 已完成 / 失败 / 内容已变更；由 `jobs`、`generations` 与 stale 推导。失败状态提供重试入口（选中该镜头后在面板中操作）。
- 分镜编辑面板：
  - 描述（必填，textarea）、标题、镜头语言、计划时长、台词列表（说话人下拉=本镜角色+旁白；文本；语气；增删）、场景（单选，可清空）、角色（多选，可排序或至少按选定顺序）、道具（多选）、其他参考（style/other，多选）、生成方式（首帧驱动/直出视频）、参考图选择（见下）、操作。
  - 资产选择：弹窗/下拉，按类型过滤+搜索；允许直接新建草稿资产（至少 chars/scenes/props 可快速创建；也可引导到资产库）。已归档资产不出现。显示缩略图/类型图标、名称、概要。
  - 参考图：列出绑定资产的所有图片媒体（按绑定顺序：角色→场景→道具→其他），默认勾选主参考图；可勾选/取消（多选）。修改后写 `referenceMediaIds`。显示每张图所属资产、用途 caption 与主图标；提示超过模型上限时的 warning；当选择与自动主图完全一致时可存 null，否则存明确数组。若最终选择为空（空数组）显示“不使用参考图”。
  - 动作：「查看提示词」→ 调 prompt-preview，先 flush 保存；modal 展示 warnings、各层（标题/内容/来源）、image/video 最终提示词、参考图顺序。`validator.canGenerate` 及 errors 显示在面板；禁用生成按钮或有错误提示。
  - 生成：「生成此镜」；若存在该镜头活动任务则显示进度/取消；失败显示错误+“重试”。版本列表：展示该镜头 video 版本（时间、模型、是否 current）；可“设为当前”；显示 stale 标记；keyframe 也做只读展示/版本（可切换 active）。面板内播放当前视频；无视频时可显示 active keyframe；都没有则占位。
  - 保存：分镜/项目内容自动保存（约 600ms 防抖）；保存前先 flush 再预览/生成/拆镜/切换版本。保存中/已保存/失败明确显示；409 时提示刷新并可重试。生成中轮询不能覆盖未保存的本地编辑（仅合并 generations/jobs）。
  - 进度：活动任务显示阶段与已用时；提供取消；失败可重试；`/jobs` 状态自动更新；全部完成后停止轮询。批量生成确认框列出镜头数、每镜模式与调用次数（首帧模式 2 次调用，直出 1 次）、总调用数、费用提示；用户确认才发 POST。
- 顺序预览：可选实现；若做，按 `shots` 顺序播放 active video；缺失镜头暂停并提示。可先实现为模态播放器。若未做，必须在 README 标注；但本次要求尽量完成。
- 资产库：
  - 搜索、类型筛选、卡片/列表（封面/类型占位、名称、类型、引用数、归档状态）、新建、刷新。
  - 资产编辑 modal/drawer：文字设定（名称、别名、summary、description、默认/自定义 facets、标签、状态）；参考素材（上传图片/音频、预览/试听、role、caption、设为主参考、删除）；引用情况（项目/镜头）；归档/取消归档；删除（被引用时显示阻断原因）。上传后立即刷新资产。支持纯文字资产。
  - 媒体上传使用原始二进制请求；显示上传中/错误；图片校验错误由服务端返回并展示。
  - 新建资产后打开编辑；编辑保存自动/显式按钮均可，但必须明确保存状态且不丢字段。
- 引擎页（用户特别要求，必须完整可用）：
  - 「拆镜模型」：选择 DSH provider/model（下拉，含“使用 DSH 默认模型”），显示当前默认/生效模型；无模型时提示。
  - 「MiniMax 引擎」：API 基址（输入 + 中国站/国际站快捷按钮）、API Key 状态（已配置/未配置、来源、masked；可写输入框“更新 API Key”；“移除已保存的 Key”操作）；说明密钥写入 DSH 凭据且不回显。
  - 图片模型（输入/建议）、图片面积（1K/2K/4K）、视频模型（输入/建议）、视频分辨率（480P/768P/2K/1080P）、默认时长（4–15）、原生视频音频开关（标明 M1 不混音）、保存按钮；保存后显示生效能力摘要（源自 API capabilities）：参考图支持、支持时长范围、分辨率、原生音频。
  - 工作区路径、插件版本、保存/错误提示。
  - “保存配置”必须发送 model/engine/apiKey 字段；成功重新加载 EngineState；失败显示服务端消息，不伪造保存成功。
  - 快捷建议：图片 `MiniMax-H3-Image`、`MiniMax-H3-Image-Highspeed`；视频 `MiniMax-H3`、`MiniMax-H3-Highspeed`、`MiniMax-H3-Lite`、`MiniMax-H3-Max`；并提示旧模型不支持参考图入生成。
  - 调整键/引擎后，分镜页下一次预览/生成使用新配置；已生成版本保持不变（可能因模型改变不标 stale；契约不把模型纳入输入指纹）。
- Bilingual：所有可见 UI 文案经 `ctx.locale`，提供 zh/en 词典；默认跟随宿主；面板内不能硬编码仅中文。错误消息来自服务端可原样展示。

### 8.2 视觉与可用性

- 使用宿主主题令牌 `--dsw-alias-*` 与 `--dsw-specific-sidebar-fill`；确保亮/暗主题都可读；可参考 ai-creator 的主题适配方式，但不得覆盖宿主全局样式。
- 所有 CSS 限定在 `.avs-root` 前缀内；不使用 iframe、不写 `document.body`、不读取其他插件 DOM。
- 图标使用 React 内联 SVG；按钮/输入/模态/开关至少具备 focus、disabled、Escape 关闭、点击遮罩关闭、`aria-*` 基本语义。Modal 聚焦与关闭参考 ai-creator。
- 视觉目标：生产工具感而非演示稿；紧凑排版、清晰分栏、时间轴可横向滚动、右栏可滚动；宽度约 900px 时仍可用（窄屏下编辑面板可改为上下布局或纵向堆叠）。
- 空态、加载态、错误态齐全；长操作有进度/禁用；不假装成功。

## 9. 测试与验收

### 9.1 Host 测试（backend）

- 单元：prompt compiler
  - 标题/资产绑定注入，层级顺序与从属声明；冲突示例（角色预设黑长发蓝风衣 vs 分镜短发红雨衣）中 L1 位于最前且 L2 声明从属；参考图标签与顺序；keyframe/direct 两种 prompt 差异；`inputFingerprint` 对 description/资产 revision/referenceMediaIds 敏感、对模型名/标题不敏感；提示词截断从低优先级开始；`validator` 的参考图数量、时长、缺描述、legacy 参考图错误。
- 单元：breakdown 解析/归一化（用固定 JSON 字符串，不调用真实 LLM）：时长归一化、名称/别名匹配、未匹配创建、说话人映射、空描述处理、失败不改数据。
- 单元：存储与 API（使用 fake provider、临时工作区）：
  - 项目 CRUD/版本冲突/备份与恢复；资产 CRUD/媒体上传（可用测试字节或 mock 请求）/引用保护/归档；引擎设置保存与密钥写入/移除（mock credentials）；
  - 任务：fake provider 成功（首帧+视频）、首帧失败、视频失败与重试复用首帧、取消、重启恢复（视频 taskId 存在时）、重复生成复用活动任务；版本 active 切换与 stale 计算。
  - 媒体 Range 响应。
- 真实供应商路径用可注入的 `fetch` 或 provider 抽象做请求构造测试；不在自动化测试中调用真实付费接口。
- 必须提供 `node test/host.test.mjs`（或等价）并能从插件目录运行；测试环境不能读写真实工作区（用临时目录或可注入 workspace）。

### 9.2 Client 测试/构建（frontend）

- `build.mjs` 可重建 `client.js`；`node --check` / `vm.Script` 通过。
- `test/client-smoke.mjs` 至少验证：构建成功、模块 id/locale 注册正确、关键字符串/路由存在（如 `/ai-video-api`、engine、prompt-preview）。
- 为最终集成提供：如何运行构建/测试的命令。
- 在实现代码完成后，frontend 需自检关键交互逻辑（保存队列、轮询、模态、选择器）并修复明显问题；能跑真实浏览器检查时尽量运行。

### 9.3 集成验收（lead）

- 插件可安装到当前 DSH；左侧栏出现入口；主面板加载。
- 后端：真实 DSH LLM 拆镜（至少一次小剧本；若模型不可用则记录并验证失败路径）；真实 MiniMax 最小生成按用户确认执行（费用提示；若未确认则记录为未验证）。
- 前端：使用当前 DSH 页面或可用的浏览器自动化检查以下用户路径；若无法控制页面，记录限制并至少检查 slot 注册、API、构建产物。
  1. 进入「AI 视频」→ 新建项目 → 写剧本 → 拆镜 → 看到时间轴；
  2. 编辑分镜/绑定资产/查看提示词分层与优先级 → 生成（若真实调用）；
  3. 资产库创建角色+参考图+文字、创建场景、纯文字资产；分镜选用；
  4. 引擎页修改模型/参数与 Key；保存后重新加载验证生效；
  5. 关闭并重新打开（或重启软件）验证项目/资产/生成记录仍在。
- 最终报告必须区分：已实测通过、仅用 fake/单元验证、未验证。不得声称未观测到的 UI 成功。

## 10. 供应商 API 速查与参考

- 文档入口（撰写时 2026-12-18 可访问）：
  - H3 视频创建（CN）：`https://platform.minimax.cn/docs/api-reference/video-generation-v2-create.md`
  - H3 视频查询：`https://platform.minimax.cn/docs/api-reference/video-generation-v2-query.md`
  - H3 图片编辑：`https://platform.minimax.cn/docs/api-reference/image-generation-h3-edits.md`
  - H3 文生图：`https://platform.minimax.cn/docs/api-reference/image-generation-h3-generations.md`
  - 音色复刻（M2 用）：`https://platform.minimax.cn/docs/guides/speech-voice-clone`
- 本机实测（2026-12-18）：现有 `MINIMAX_API_KEY` 对 `https://api.minimax.cn` 旧版查询有效，对 `https://api.minimax.io` 返回 401。因此默认基址采用中国站；页面必须可改。
- 本机实测（2026-12-19）：现有 `MINIMAX_API_KEY` 是 MiniMax Token Plan 订阅 Key。`MiniMax-H3-Image` 文生图与参考图编辑成功；视频任务 `MiniMax-H3`、`MiniMax-H3-Lite`、`MiniMax-H3-Max`、`MiniMax-Hailuo-2.3` 均返回 HTTP 402 / 2068「当前 Token Plan 套餐等级不支持该模型」。这不是插件逻辑，默认视频模型仍为 `MiniMax-H3`；真实视频验收需按量计费 Key 或支持视频的套餐，UI 必须清晰展示原始错误并在引擎页提示更新 Key。
- H3 视频输出：4–15 秒（H3-Max 5–15），768P/2K（H3 系列不同）；最多 9 张参考图；首帧/尾帧与 reference 角色不可混用；`generate_audio` 默认 true，M1 需显式传 false（若设置为 false）。
- H3 图片编辑接受 1–16 张参考图；文生图 1–10 张；非流式响应为 `data[]`。图片 edit 请求体上限 64 MiB。
- 参考图 data URI：图片用 `data:image/<fmt>;base64,<b64>`；视频首帧同理。若 base64 后请求体超限需报错并提示。

## 11. 交付前自检（两方共同）

- [ ] 未跨范围改动；未提交密钥或测试用真实数据。
- [ ] 所有 API 路由与本文一致；错误结构一致；无未捕获异常导致进程崩溃。
- [ ] 服务端不因单个坏请求崩溃；任务失败不会影响其他镜头。
- [ ] UI 中所有按钮有实际行为；不存在必须手工编辑 JSON 才能完成的主流程。
- [ ] 引擎页确实可修改并保存模型/基址/Key/参数，保存后能力显示与服务端一致。
- [ ] 提示词预览与实际发送使用同一编译结果；分镜描述优先级在代码与预览中可核查。
- [ ] 通知 lead 验证结果与任何契约偏离；不要自行标记最终验收。
