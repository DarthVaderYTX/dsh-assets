# AI 视频工坊 M1.5 实现契约

- 状态：已实现并通过自动化验收（Host 92/92、Client 41/41，2026-12-19）；真实视频仍受当前 Token Plan Key 的 402/2068 限制。后续 M1.6 增补（资产标签/多配置/多参考图/解析指纹）见 [M1.6 计划/契约](./ai-video-studio-m1.6-plan.md)，冲突处以 M1.6 为准
- 基线：M1 实现契约（`docs/plans/ai-video-studio-m1-contract.md`）与本文件；冲突处以本文件为准。
- 范围：分镜时长「自动 / 定长」、时间轴播放头自由拖动预览、分镜视频版本持久化/选择/删除。M2 的配音、音频轨、成片导出仍不在本轮。
- 所有接口仍挂在 `/ai-video-api`，鉴权沿用 M1（DSH WebServer required auth）。

## 1. 数据模型

### 1.1 Shot 新增字段

```ts
durationMode: 'auto' | 'fixed'   // 缺省/旧数据按 'fixed' 兼容
```

- `plannedDurationSec` 保留，仍为 1–30 的整数，但语义变为「当前计划/估算时长」。
- `auto`：该值是**当前估算值**。每次生成前由 AI 按当前提示词重新选择；用户也可以手动点「重新估算」。自动估算结果写回 `plannedDurationSec`。
- `fixed`：用户指定 `plannedDurationSec`；生成时原样使用（仍受引擎允许时长校验）。
- 新数据规则：
  - AI 拆镜生成的分镜：`durationMode = 'auto'`。
  - 手动新增分镜（`+ 分镜`）：`durationMode = 'fixed'`，时长用项目默认值。
  - 复制/拆分：继承来源镜头的 `durationMode`；拆分时长沿用现有逻辑。
  - 旧项目缺字段：读取/保存时补 `'fixed'`，不改变既有行为。
- `durationMode` **不进入**提示词/输入指纹；`plannedDurationSec` 已在输入指纹内，因此自动估算改时长后会正确把旧生成标为 stale。
- `PATCH /projects/:id` 的 shots 可携带 `durationMode`；非法值 400；未携带时旧分镜保留原值，新分镜默认 `'fixed'`。

### 1.2 生成版本

- 生成记录（keyframe / video）继续按现有格式持久化在 `projects/<id>/generations/<shotId>/<generationId>/`，接口返回的 `generations[shotId][]` 已包含全部版本和 `active` 标记。
- 每个分镜每种 kind 最多一个 active；active 选择与「设为当前版本」沿用 M1。删除规则见 §4。

## 2. 自动/定长时长

### 2.1 新接口：按时长估算

`POST /projects/:id/durations/plan`

请求：

```json
{ "shotIds": ["sht_x", "sht_y"] }
```

- `shotIds` 省略时：目标为全部 `durationMode === 'auto'` 的分镜。
- 显式给出时：只处理其中仍为 `auto` 的分镜；fixed 分镜忽略。不存在的 shotId 返回 400。
- 有 queued/running 任务的分镜：不调用模型、不修改其时长，在 plan 中标记 `skipped: 'active-job'` 并加 warning。其余目标继续。
- 没有任何 auto 目标（无 auto 或显式只传 fixed）：直接返回当前 `ProjectState` + `plan: []`，不调用模型。若存在 auto 目标但它们都在进行中任务里，则不调用模型，返回对应的 `skipped: 'active-job'` 条目 + warning（此时 `plan` 非空）。

处理：

1. 用当前项目/资产/引擎配置编译每个目标分镜，取**创作层**（L1/L2/L3，排除输出规格/时长规格，避免把旧时长反向喂给模型）作为时长估算依据；包含台词/镜头语言与参考图说明。超长时按每镜约 1800 字符截断，保留标题与镜头内容。
2. 调用与「拆镜模型」相同的 DSH LLM（`engine.settings.model` 或 DSH 默认），一次调用处理全部目标。系统提示要求只返回 JSON：

```json
{ "plans": [ { "index": 1, "durationSec": 6, "reason": "短句对白，动作集中" } ] }
```

`index` 是本次目标列表的 1-based 序号。允许时长由当前视频模型能力给出（如 H3 4–15、H3-Max 5–15、legacy 6/10）。

3. 校验/归一化：
   - 合法整数且属于允许时长 → 采用。
   - 数值但不在允许集合 → 取最接近的允许值，并记 warning。
   - 缺失/非法 → 当前 `plannedDurationSec` 若在允许集合则保留，否则取允许集合最小值；记 warning。
- 模型调用失败、超时、或 JSON 无法解析（可做一次修复重试）→ 502，**不修改任何分镜**；超时错误码为 `llm-timeout`，配置类错误（未配置模型/LLM 服务、无可用目录等）为 422。拆镜仍沿用 M1 的 504/422 语义。
4. 写回：只改目标分镜的 `plannedDurationSec`/`updatedAt`；仅当值变化才 `revision+1`；没有变化不增加 revision。
5. 并发：快照后到写回前若项目 `revision` 变化，返回 409 `revision-conflict` 且不写入（客户端会先 flush，再调用本接口）。

响应（`ProjectState` + 额外字段）：

```json
{
  "project": { "...": "..." },
  "assets": [],
  "generations": {},
  "jobs": [],
  "backup": null,
  "plan": [
    {
      "shotId": "sht_x",
      "title": "雨夜撕信",
      "previousDurationSec": 6,
      "durationSec": 8,
      "changed": true,
      "reason": "对白与动作较长",
      "skipped": null
    }
  ],
  "warnings": []
}
```

`plan` 中条目顺序与目标顺序一致；`reason` 可为空；`skipped` 为 `'active-job'` 时 `durationSec = previousDurationSec` 且 `changed = false`。

### 2.2 生成前自动估算（客户端流程）

- 任何生成入口（单镜、「生成选中」、「生成全部」）在真正创建任务前，若目标中有 `durationMode === 'auto'` 的分镜：
  1. 先 flush 当前未保存编辑；flush 失败则中止并提示。
  2. 调用 `POST /projects/:id/durations/plan`，只传本次目标 ID；成功后合并返回状态并提示自动时长结果（如「自动时长：镜 1 → 6s，镜 2 → 5s」）。
  3. 单镜生成：随后直接创建任务；批量生成：随后打开/继续批量确认弹窗，弹窗中显示更新后的分镜时长与自动/定长标记。
  4. 估算失败：中止生成，展示服务端错误；不弹出确认、不创建任务。用户可重试或把该镜改为「定长」。
- 批量流程是「先估算、再确认」：点击生成全部/选中后先完成自动估算，再显示确认弹窗；若用户在弹窗取消，不创建任务（已估算的时长保留）。
- 生成接口本身不调用 LLM；它使用当前 `plannedDurationSec`。在创建任务时必须严格校验允许时长（即使 `durationMode === 'auto'`）。`prompt-preview` 的校验对 auto 分镜不因「当前估算暂时不被模型支持」而阻止；用 warning 提示会在生成前重新估算。直接调用生成接口而传入不被支持的 auto 时长时返回 422。
- 交互 busy：估算期间，相关生成按钮/操作禁用并显示进行中状态；避免重复点击。
- 估算在途（LLM 可耗时数秒）期间锁定所有可能改变项目/版本状态或影响输入的交互（ShotPanel 字段与按钮、项目标题/菜单、剧本设置、时间轴选择/拖拽/resize/删除、版本操作、播放器、子 tab 切换；UI disabled + handler 守卫），显示「正在估算自动时长…」。这防止 plan 返回时 `applyFullState` 覆盖等待期间输入而造成静默丢编辑。估算完成/失败后恢复；仍允许顶层离开（离开前 flush；unmount 后迟到响应不应用、不建任务）。
- 额外模型调用提示：在时长区域、批量确认或生成提示中告知「自动时长每次生成前会调用拆镜模型估算（可能产生少量模型费用）」。

### 2.3 手动「重新估算」

- 分镜右侧「时长」区，`auto` 模式下显示当前估算值（只读）、说明「生成前会按当前提示词重新估算」和「重新估算」按钮。
- 点击时先 flush 编辑，再对当前分镜调用 plan 接口；成功合并时长并 toast，失败显示错误。该分镜有 queued/running 任务时按钮禁用或由后端返回 skipped/warning（不得修改进行中任务的快照）。
- `fixed` 模式保留现有数字输入（字符串草稿、blur 归一化、非法/越界处理）与不可用时长提示。切换模式只 PATCH `durationMode`；切到 fixed 时沿用当前计划值，切到 auto 时保留当前值作为新估算起点。

### 2.4 校验/提示调整

- 生成/预览校验：
  - `fixed`：现有引擎允许时长校验，不满足则阻止生成。
- `auto`：prompt-preview 不将当前估算值超范围视为阻断，并在 `validator.warnings` 字符串中加入 `autoDurationPending` 提示；创建任务时严格校验允许时长（服务端不强制校验是否调用过 plan；客户端在生成前调用）。
- 客户端 `durationSupported()` 造成的阻断问题：auto 分镜不得仅因当前估算值不在模型允许时长内而禁用生成/批量确认；应以服务端校验与重新估算为准。
- 批量确认中每个分镜显示其计划时长与「自动 / 定长」标签；若 auto 已在打开弹窗前估算，显示估算后的值。

## 3. 时间轴预览与自由拖动

### 3.1 时间轴使用「实际时长优先」

- 定义 `timelineDurationSec(shot, generations)`：
  - 若该镜存在 active video 且其视频文件带有效 `durationSec > 0` → 用该实际时长；
  - 否则用 `plannedDurationSec`。
- 时间轴布局、总时长、时间尺、播放头/分段、顺序播放全部使用上述有效时长。生成出的视频实际时长与计划不同时，以实际时长排布，避免拖动位置与视频错位。
- 卡片上：
  - 显示有效时长；
  - `auto` 分镜显示「自动」标记；`fixed` 不显示或显示普通时长；
  - 若同时存在 active video 且实际时长 ≠ 计划时长，提供计划/实际两个值（如「实际 6s · 计划 8s」或 tooltip/次级标签），提示用户在右侧修改计划并重新生成。
- 拖拽右边缘改时长：
  - 仅当 `durationMode === 'fixed'` 且该镜没有 active video 时可用；
  - auto 或已有 active video 时禁用，并给出说明（自动→改用「重新估算」；已有视频→右侧改计划后重新生成）；
  - 保留原有拖拽/键盘/撤销重做行为；`onResize` 仍只改 `plannedDurationSec`。
- 工具栏总时长、`timelineSummary` 使用有效时长之和。

### 3.2 时间轴播放器（替换原「顺序预览」弹窗）

- 移除原 `SequentialPreviewModal` 与工具栏「顺序预览」按钮/弹窗；在时间轴列中、时间尺/卡片上方放置常驻的**预览播放器**（仅当至少存在一个 active video 时显示；没有任何视频时隐藏）。
- 播放器内容：
  - 视频舞台：播放当前播放头所在分镜的 **active video**；无 active video 时显示该镜 active keyframe（若有）或占位提示「此分镜尚未生成视频」。视频使用自定义控制（不使用原生进度条）：播放/暂停、上一镜、下一镜、当前时间/总时长、静音/声音；时间轴即进度条。
  - 信息：当前分镜序号/标题、生成方式/模型、当前时长（实际或计划）、自动/定长。
  - 明确提示可拖动时间轴/ruler 查看；播放中拖动会暂停。
- 时间轴交互：
  - 添加播放头状态 `playheadSec` 与垂直播放头线/手柄；仅在播放器可见时显示。
  - 时间尺/播放头手柄支持按下并拖动（mouse/pointer 事件，含横向滚动与缩放换算）；点击分镜卡片也把播放头移到该镜起点并选中它。
  - 拖动时间尺/播放头：暂停播放，按时间定位到对应分镜与视频内偏移，并同步选中该镜（右侧面板跟随）。视频定位到对应 `currentTime`；若该位置无视频，显示占位。
  - 播放：从当前播放头开始，若当前段无 active video，自动跳到下一个有视频的分镜起点；播放中连续播放各视频，遇到无视频分镜自动跳过；到最后一个有视频的分镜结尾后停止（或到总时长结尾停止）。拖动/暂停后再次播放从当前播放头继续。
  - 播放器的 `timeupdate` 映射必须保持在当前分段 `[start, end)` 内（例如 clamp 到 `duration - 0.001`）；否则视频精确播放到段尾时会被映射到下一镜（尤其是末尾未生成的空镜），错误触发“当前段无视频”并停止/切换选中。`ended` 再负责跳转到下一个有视频镜头或停在最后一个视频。
  - 分段映射：分镜有效时长累加；播放头时间在 `[start, end)` 属于该镜，偏移 = `playhead - start`。active 视频实际时长以 `timelineDurationSec` 一致（无元数据时由视频 `duration` 兜底）。
  - 切换当前版本（「设为当前版本」）或删除版本：若影响当前播放头所在分镜，播放器暂停、按新 active video 重新加载并尽量保持偏移（或从镜头起点开始，需在实现中稳定处理）；若没有 active video 了，显示占位/隐藏播放器。
  - 时间轴结构变化（重排、拆分、删除、自动估算改计划、重命名等）：播放头 clamp 到总时长；选中镜与播放头尽量保持一致。
  - 播放器不自动播放；只有用户点播放或（可选）拖动后点播放才播放。
- 播放头/播放器状态由工作区管理，`Timeline` 接收 `playheadSec`、`onScrub`、`showPlayhead` 等；播放器不复制时间轴卡片。
- 原「顺序预览」的自动跳镜、缺失提示、重播能力由新播放器覆盖；缺失分镜在播放时自动跳过，手动拖动到缺失分镜时显示占位。

## 4. 版本保存、选择与删除

### 4.1 新接口：删除指定版本

`DELETE /projects/:id/shots/:shotId/generations/:generationId`

- 校验 project/shot/generation 归属；不存在 404。
- 删除前保护：
- 若目标是 keyframe 且同镜任意 video 的 `parentId === generationId` → 409 `generation-in-use`（先删视频版本或保留首帧）；错误信息说明被哪些视频使用。
- 若目标被任意 queued/running 任务引用（job 的 `keyframeGenerationId` 或 `videoGenerationId` 等于该 generationId）→ 409 `generation-in-use`；`details` 始终包含 `{ videos: [...], jobs: [...] }`。
- 删除文件与记录（generation 目录整体清理），并维护 active 不变量：
  - 每个 kind 最多一个 active。
  - 删除的是 active：在同镜同 kind 的剩余记录中选最新（按 `createdAt`，沿用 compareGenerationDesc）为 active；没有剩余则无 active。
  - 删除非 active：不动其他 active。
  - 若因数据异常某 kind 有记录但无 active，删除后保证选择最新剩余（可选，但保持至少一个 active）。
- 不修改项目 `revision`（版本不属于项目 JSON）；不改备份。
- `deleted.activeReplacementId` 仅在“被删记录原本 active 且同 kind 仍有剩余记录”时为新 active 的 id，否则为 null；若异常数据原本没有任何 active，会在删除后提升剩余最新记录，但该字段仍为 null。客户端以合并后的 `generations[].active` 为准，不依赖该字段。
- 响应（status 形状 + deleted 信息）：

```json
{
  "projectRevision": 7,
  "generations": { "...": ["..."] },
  "jobs": [],
  "backup": null,
  "deleted": {
    "id": "gen_x",
    "kind": "video",
    "wasActive": true,
    "activeReplacementId": "gen_y"
  }
}
```

### 4.2 客户端版本 UI

- 每个版本行增加「删除」操作（垃圾桶图标/按钮）；`video` 行可用；`keyframe` 行在下列情况禁用并给出原因：被同镜任意 video 引用（`parentId`）、被 queued/running 任务引用（来自 `jobs` 的 `keyframeGenerationId`/`videoGenerationId`）。
- 点击删除 → 确认弹窗：
  - 说明永久删除该版本文件；
  - 若为当前 active：说明将自动选剩余最新版本（或该镜将没有该 kind 的版本）；
  - 若删除的是最后一个视频：说明该镜将没有可用视频；播放器/预览回退到首帧或占位。
  - 确认后调用接口；失败（如并发任务引用 409）在弹窗或 toast 中显示错误，不静默。
- 成功后合并响应中的 `generations/jobs/backup` 与 `projectRevision`，保留选中镜与未受影响状态；若正在预览的 `viewGenId` 被删，回退到 active 或清空；若播放器正在使用该版本，按 §3.2 处理；toast 提示删除成功。
- 「供用户选择」：保留/强化现有版本列表与「设为当前版本」；当前版本以 active 标记。版本列表中的预览按钮继续用于预览任意版本（不改变 active）；当前版本的切换只通过「设为当前版本」。
- 版本持久化无需新格式；重启后列表、active、可播放性保持。删除是永久删除（有确认），不提供回收站。

## 5. 测试与验收

### 5.1 后端（新增/更新）

- Shot `durationMode`：旧数据默认 fixed；PATCH 校验；breakdown 产出 auto；手动新增 fixed；复制/拆分继承；提示词/输入指纹语义不变（plannedDurationSec 改 → stale）。
- `POST /durations/plan`：
  - 自动目标选择/固定忽略/缺省全选；无效 shotId 400；无 auto 不调用 LLM；
  - 合法/非法/缺失/越界时长的归一化与 warning；
  - 模型失败/坏 JSON 后 502 且不写入；一次修复重试（若实现）；
  - active job 跳过且 warning；无变化不增 revision；变化只改目标、revision+1；
  - 并发 revision 变化 409 且不写入；
  - 响应形状、项目/代际 stale 更新。
- 校验：auto 在 preview 不因当前时长阻断并给出提示；创建任务严格校验允许时长；fixed 行为不变。
- 版本删除：active 回退、非 active、最后一个、keyframe 被 video 引用阻断、active job 引用阻断、404、目录清理、响应形状、不改变 revision、删除后重启/列表稳定。
- 所有现有 Host 测试保持通过；新增用例至少覆盖上述。

### 5.2 客户端（新增/更新）

- 时长模式切换/保存；auto 只读 + 重新估算；fixed 数字输入仍满足 M1 的字符串草稿/归一化修复。
- 生成前自动估算：单镜、批量（先估算后弹确认）、无 auto 不调用、估算失败不创建任务、busy/防重复、计划结果合并、toast。
- 时间轴有效时长（实际优先）、自动标记、计划/实际显示、resize 禁用条件（auto 或已有视频）；总时长。
- 自动估算在途锁定编辑/时间轴/版本/播放/子 tab，连续输入、临返回输入与批量入口均不丢编辑；失败/409/离开路径安全。
- 播放器与播放头：拖动/点击定位、选中同步、跨镜连续播放、缺失跳过、暂停、拖拽时暂停、切换/删除版本后的播放器状态、无视频时隐藏；底部/顶部布局与 i18n。
- 版本删除：确认弹窗、active 回退展示、keyframe 禁用条件、接口错误、`viewGenId` 回退、播放器刷新。
- 原「顺序预览」测试迁移到新播放器；保持其它 M1 测试通过。
- i18n zh/en 完整对齐，无缺失/未使用 key（沿用 smoke 审计）。

### 5.3 手工/真实环境验收（记录，不阻塞代码合并）

- 真实 DSH LLM 自动估算（M4/默认模型）与真实页面播放/拖拽；真实视频仍受 Token Plan 402 限制，当前环境无法生成真实视频用于播放验收；用 fake provider 与测试覆盖状态/交互。

## 6. 文件与职责

- Host：`src/host/{projects,breakdown,compiler,jobs,host,api,store,engine,minimax}.js`（按需）；新增 `src/host/durations.js`（自动时长估算服务/prompt/归一化）与 `src/host/llm.js`（拆镜与时长估算共享 LLM 路由/流式/错误映射/JSON 修复）；`test/host-*.test.mjs`。
- Client：`src/client/{05-messages,30-core,40-projects,45-timeline,50-shot-panel,55-player,60-workspace,75-engine,20-api}.js`，`test/client-smoke.mjs`。
- 文档：`README.md`、方案、M1/M1.5 契约；由 lead 汇总。
- 安装/重载/最终验收与提交由 lead 负责。
