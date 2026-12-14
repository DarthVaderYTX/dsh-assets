# dsh-perf-profiler

把 hook 监听器与工具执行体的耗时，归因到**是哪个插件、在哪个 hook 点或哪个工具、在哪一次调用**上。实时报告和离线分析都支持，**不修改 dsh 源码**。

已按 DSH **`0.3.0-rc.2`**（`@deepseek-ai/cordis` 4.2.0、`dsh-tools` / `dsh-commands` 0.3.0-rc.2）核对；`engines.dsh` 为 `^0.3.0-rc.2`。

## 为什么不用改源码

拦截点都来自 Cordis / ToolsService 的公开（或运行期可达）接口：

| 拦截点 | 作用 | 关键事实 |
| --- | --- | --- |
| `internal/listener` 事件 | 拦截之后每一次 `ctx.on()` 注册，替换成计时包装 | 返回 disposer 即"替换本次注册"；`ctx.on` 先 `reflect.bind` 再发事件，所以用重入标志防递归；`ctx.once()` 也走 `on()` |
| `ctx.tools.register` | 记录工具归属，并就地给 `definition.execute` 套计时 | 服务方法内 `this.ctx` 是**调用方**上下文，`this.ctx.fiber.name` 是注册者；`register(tool)` 在 0.3 已不接受 options |
| `definition.execute`（就地进行包装） | 给工具**执行体**计时 | 0.3 的 `ToolsService` 已没有 `executable()`；pipeline 直接调用 `definition.execute(args, exec)`。挂载时扫描 `ctx.tools.getAll()` 可拿到已注册的同一 definition 对象（未冻结），之后再按 `tools/change` 重扫 |

hook 的插件归属来自监听器上下文的 `fiber.name`；工具的归属来自注册时的 `this.ctx.fiber.name`（`ToolDefinition` 本身没有 owner 字段）。`perf_report` / `perf_tail` 自身不参与工具体计时。

卸载时按标记还原（不是依赖 `EventsService.unregister`）：

- 先注册的 hook：直接替换 `hook.callback`，卸载时还原为原回调；
- 挂载后注册的 hook：存储的是 `reflect.bind(wrapper)` 代理，包装函数上带 `Symbol.for('dsh-perf-profiler.hook')` 标记，卸载时穿过代理读取标记并还原为原回调（连同其 `reflect.bind` 代理），重挂载不会二次包装；
- `tools.register` 与工具 `execute`：在原始 service / definition 上还原，不留下指向已卸载状态的闭包。

## 安装

```sh
# 从本地目录装入 profile（link，改完重启生效）
dsh plugin --profile web add /path/to/dsh-assets/plugins/dsh-perf-profiler

# 或者先打包再装
pnpm pack && dsh plugin --profile web add ./dsh-perf-profiler-0.2.0.tgz
```

装完后 `dsh --profile web --dump-config` 能看到 `# == dsh-perf-profiler` 这一层。

## 实时看

模型侧两个工具，用户侧一个斜杠命令：

```
perf_report { kind: "all" | "hook" | "tool", top: 20, reset: false }
perf_tail   { limit: 20, kind, minMs, plugin }
/perf [report | tail [n] | reset | status]
```

`perf_report` 的列：`kind / plugin / hook-tool / fn / n / total / avg / p95 / max`（按独占时间降序）。`fn` 为空表示监听器函数名与事件名相同。

```
kind  plugin    hook/tool      fn           n  total    avg     p95     max
----  --------  -------------  -----------  -  -------  ------  ------  ------
hook  plugin-a  tools/execute  pluginAHook  2  12.89ms  6.45ms  6.51ms  6.51ms
tool  plugin-b  tool_b         execute:…    1  5.05ms   5.05ms  5.05ms  5.05ms
```

- `p95` 按 `(kind, plugin, target, fn)` 从**最近 `ringSize` 条样本**计算（nearest-rank：第 `ceil(0.95·n)` 个值）；样本已被环形缓冲淘汰时显示 `-`。
- `total / avg / max` 来自整个生命周期（直到 `reset`）的聚合。
- 报头 `samples / logged / dropped / warnings`：`samples` 统计所有被记录调用（含 `sampleRate` 丢弃的）；`logged` 是成功写入 JSONL 的条数；`dropped` 是日志队列溢出、写入失败或 sink 不可用而丢弃的条数；`warnings` 是超过 `slowMs` 的条数。

`perf_tail` 给的是**最近 N 条原始样本**（按时间从旧到新），表格列为 `time / kind / plugin / hook-tool / excl / incl / turn / step / callId`（`time` 是 UTC 时刻），回答"慢在哪一次调用"；JSONL 样本里另有 `session` / `agent`（`agent` 即 SessionId）。

`/perf status` 输出当前配置、环形缓冲/聚合计数，以及（能读到工具列表时）`unknown tool owners: …`，列出仍为 `(unknown)` 归属的工具名，直接照着填 `toolOwners` 即可。`/perf` 的其它未知动词回退到 `report`；`tail` 的非数字参数回退到 20 条。`/perf reset` 只清聚合、ring 与计数器；日志队列、turn/step 缓存与工具归属映射保留。

`exclusiveMs >= slowMs`（默认 50ms）的**被保留样本**会同时打一行 console 警告；`slowMs` 只看监听器自身的独占时间，`next()` 下游耗时不算，且被 `sampleRate` 丢弃的调用不会警告：

```
[perf-profiler] slow hook: plugin-a · tools/execute · slowHook 60.0ms (inclusive 60.0ms)
```

### 关联字段

- `callId`：来自 `ToolExecution` / `approval/request`；`fs/*` 的 `actor` 里带 tool execution 时也能取到。
- `session / agent`：来自 agent 对象（`Agent.id` 即 SessionId）；`system-prompt/assemble` 的 `AssembleContext`、`approval/request` 的 `req.agent` 也能取到。
- `turn / step`：`ToolExecution` 不带 turn/step，由插件自己监听 `agent/pre-step`（并读取 agent 事件上的 `turn`/`step`）维护；独立工具调用、尚未进入任何 step 时为 `-`。

## 离线看

样本以 JSONL 追加到 `$DSH_HOME/logs/dsh-perf-profiler/perf-YYYY-MM-DD.jsonl`（文件名按样本 `ts` 的 **UTC 日期**，跨日自动换文件）：

```json
{"ts":1793590211180,"kind":"hook","plugin":"plugin-slow","target":"tools/execute",
 "fn":"slowHook","inclusiveMs":7.34,"exclusiveMs":7.26,
 "session":"sess-1","agent":"sess-1","turn":"-","step":"-","callId":"c-0"}
```

```sh
node scripts/analyze.mjs                       # 自动取最新日志
node scripts/analyze.mjs --file perf.jsonl --top 30 --kind tool
node scripts/analyze.mjs --json > report.json
node scripts/analyze.mjs --help
```

输出四段：`慢在哪（plugin × hook/tool）`、`按插件汇总`、`按 hook/工具汇总`、`最慢的单次调用`。

- 只接受至少有**数值 `ts`、数值 `exclusiveMs`、字符串 `target`** 的行；畸形/截断行会跳过。
- 分析器会把整份 JSONL 读入内存（按样本聚合）；超大的单日日志请先用 `--kind` / 切分文件控制规模。`--top` 同时限制四段的输出行数。
- `--top` 必须是正整数；`--kind` 只接受 `all | hook | tool`，非法值以非零退出并给出明确错误，不会在 `toISOString()` 处抛 `RangeError`。
- 缺 `--file` 时读 `--dir`（默认 `$DSH_HOME/logs/dsh-perf-profiler`）下 mtime 最新的 `perf-*.jsonl`。

## 配置

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 关掉则什么都不装（不包 hook、不注册工具/命令、不建日志目录） |
| `log` | `true` | 是否写 JSONL；`false` 时既不建目录，也没有 `log:` 行 |
| `logDir` | `$DSH_HOME/logs/dsh-perf-profiler` | 日志目录 |
| `logMinMs` | `1` | 只落盘 `inclusiveMs >= 该值` 的样本（聚合与 ring 仍统计全部） |
| `slowMs` | `50` | `exclusiveMs >= 该值` 时打 console 警告（仅被采样保留的调用；不含 `next()` 下游） |
| `ringSize` | `2000` | 内存里保留的最近样本数（供 `perf_tail` 与 p95）；必须为正整数 |
| `includeAllEvents` | `false` | 包装**所有非 `internal/*` 事件**（含挂载前已存在的与之后注册的）；高频事件成本自负 |
| `events` | `[]` | 追加要观测的事件名（与默认列表合并） |
| `waterfallEvents` | `[]` | 追加"最后一个参数是 next"的事件名；默认列表已覆盖内置 waterfall 事件 |
| `sampleRate` | `1` | 采样率，`[0, 1]`；被丢弃的调用仍计入 `samples`，但不进聚合/ring/日志，也不触发 slow 警告 |
| `toolOwners` | `{}` | 手工补 `{ "工具名": "插件名" }`，用于挂载前已注册、拿不到 owner 的工具；优先于自动归属 |

默认观测事件：`agent/pre-step`、`agent/request`、`agent/request-error`、`approval/request`、`fs/edit-intent`、`fs/write-intent`、`system-prompt/assemble`、`tools/pre-execute`、`tools/execute`、`tools/post-execute`、`tools/result`。`agent/request` 在 0.3 中标记为 deprecated，但 dispatch 仍在，保留以兼容旧监听器。

## 开销

设计目标是最小占用：

- **默认只包装白名单事件**（工具流水线、agent 步骤、system-prompt 组装等）。`llm/stream`、`session/event` 这类每 token / 每事件触发的高频事件**默认不碰**——包它们比测量本身更贵。
- 包装成本主要是一次闭包调用 + 两次 `performance.now()`；waterfall 事件每个监听器额外包一次 `next`。本机同步 `emit` 场景的额外开销在微秒量级（实测约 1–2 µs/次，200k 次对照），不是纳秒级；测试用可控假时钟验证 exclusivity，不做纳秒级基准。
- **工具体只在每个 definition 上包一层**：注册时（`tools.register` 补丁）或挂载/`tools/change` 扫描时安装；之后每次调用只有一次计时包装，不再每次 `executable()` 做对象浅拷贝。
- 聚合是 `Map` 累加；原始样本是固定容量的环形缓冲（`ringSize`），写入为 O(1)，`perf_tail`/p95 读取时按需展开。
- 日志走异步串行写：250ms 一批，队列上限 10000 条，溢出计数丢弃而不阻塞；写入串行化，避免多批乱序；卸载时等待排空。
- `turn/step` 映射在 `agent/disposed` / `session/disposed` 时清理，不随会话数无限增长。

## 已知限制

| 限制 | 原因 | 缓解 |
| --- | --- | --- |
| `ctx.tools.guard()` 看不到 | 它不走事件总线，也不经过 `definition.execute` | — |
| `internal/*` 上的监听器不包装 | 避免递归与噪声 | — |
| 高频事件的耗时默认不可见 | 见"开销" | `includeAllEvents: true` 或 `events` 追加，自行承担成本 |
| `llm/stream` 等返回 AsyncIterable 的 waterfall 只测到返回迭代器为止 | 当前包装器只对 thenable 等待结算；默认列表不含它们，但 `includeAllEvents` 也会包装它们 | 默认不要打开；需要流式耗时请用专门的采样/埋点，并接受此处口径限制 |
| `turn/step` 可能为 `-` | `ToolExecution` 不带 turn/step；依赖 `agent/pre-step` | 正常会话在首个 step 后填上；独立调用本来就没有 step |
| 工具 definition 被冻结时无法计时执行体 | 需要就地替换 `definition.execute` | 记录一次 warning；hook 计时与 owner 记录仍可用 |
| `p95` 只反映最近 ring 样本 | ring 有界；完整分布请用 `analyze.mjs` | 淘汰后显示 `-`；日志里有全量样本 |
| 同名工具跨 scope / 重名注册 | 归属按 definition 对象优先、名字兜底 | `toolOwners` 按名字覆盖；`status` 列出 unknown |
| 日志队列、turn/step 缓存与工具归属映射不随 `reset` 清空 | 它们是关联/归属状态，不是统计值；`agent/disposed` / `session/disposed` 会清 turn/step | 需要彻底清空时重挂插件 |
| `rows` 按 `(kind, plugin, target, fn)` 聚合，动态事件/动态工具名很多时不会自动淘汰 | 没有行数上限（与 `ringSize` 不同） | `perf_report { reset: true }` 或 `/perf reset` 清空；长期运行可定期 reset |
| 只测墙钟时间 | 不做 CPU/内存剖析 | — |

### 工具归属与覆盖率

hook 的归属是可靠的：`hook.ctx.fiber.name` 直接给出注册方，且能回溯**已存在**的监听器。

工具的归属机制同样可靠，但**owner 覆盖率**仍取决于注册时机（`ToolDefinition` 无 owner 字段）：

| 工具来源 | 执行体计时 | 归属 | 说明 |
| --- | --- | --- | --- |
| 本插件挂载之后注册 | ✅ 自动 | ✅ 自动 | 走 `tools.register` 补丁，`this.ctx.fiber.name` 即注册者 |
| 挂载前已注册（启动期 harness 工具等） | ✅ 自动（扫描 `getAll()`） | ❌ `(unknown)` | 用 `toolOwners` 按工具名补；`/perf status` 会列出 unknown 名字 |
| 挂载前已通过 `toolOwners` 配置 | ✅ 自动 | ✅ 配置值 | 配置优先于自动归属 |
| 会话期才注册：per-agent 作用域工具、子 agent 工具、按需连接的 MCP 工具、GUI 里现装的插件 | ✅ 自动 | ✅ 自动 | 这类是主要受益者 |
| definition 被冻结 | ❌（warning） | ✅ 仍记录 | 需要就地替换 `execute` |
| 本插件自己的 `perf_report` / `perf_tail` | ❌ 故意跳过 | 显示为自身 | 避免自测量递归污染 |

为什么启动期的工具拿不到 owner：配置层按顺序应用，`dsh plugin add` 默认把本插件追加到 `dsh.profile.bundles` 末尾，于是本插件最后启动，harness 自带插件早已注册完毕；注册记录里不保留 owner，事后无法从 definition 反推。可选路径：

| 方案 | 做法 | 覆盖 | 代价 |
| --- | --- | --- | --- |
| ① bundle 前置 | 手工把本 bundle 挪到 `dsh.profile.bundles` 里 `@deepseek-ai/dsh-base` 之前 | 大部分，取决于插件启动顺序 | 改动 profile 顺序；顺序本身会影响启动行为 |
| ② 手工映射 + 诊断 | 配置 `toolOwners`；`/perf status` 列出 `unknown tool owners` | 精确，但需人工维护 | 工具增减时跟着改 |
| ③ 改 dsh 源码 | 注册记录里写入 owner | 100% | 需维护 fork |

当前实现支持 ②，并已补上"列出 `(unknown)` 工具名"的诊断。工具执行体计时不再受注册顺序限制（扫描 + 就地包装）。

## 验证记录

在 DSH `0.3.0-rc.2`（`@deepseek-ai/cordis` 4.2.0、`dsh-tools` / `dsh-commands` 0.3.0-rc.2）上用**真实** Cordis 事件总线 + 真实 `ToolsService` / `NativeToolRegistry` / `CommandRuntime` 跑自动化测试（只替身 `systemPrompt` 与可控时钟）：

```powershell
# 仓库根目录：跨平台启动器（读取 DSH_NODE_EXECUTABLE，自动设置 ELECTRON_RUN_AS_NODE=1）
node plugins/dsh-perf-profiler/test/launch.mjs
# 也可直接 Electron-as-Node
$env:ELECTRON_RUN_AS_NODE='1'; & $env:DSH_NODE_EXECUTABLE plugins/dsh-perf-profiler/test/run.mjs
```

当前结果：**67 passed, 0 failed**（详见 [test/README.md](test/README.md)；其中保留了修复前 49 passed / 15 failed 的缺陷基线表）。

覆盖并通过的契约：

- 挂载前/后的监听器包装；waterfall 的 inclusive / exclusive（同步、async、抛错、veto、next 参数转发）；emit/serial；`events` / `waterfallEvents` / `includeAllEvents`（含不包装 `internal/*`）
- 监听器 disposer 摘除、卸载还原（含挂载后注册的 reflect 代理回调）、重挂载只包装一次
- 真实 `tools.execute()` pipeline 下的工具注册、JSON Schema 参数、自注册工具归属、工具体计时（新注册与挂载前已有）、`toolOwners`、unknown 标记、`tools.register` 还原、卸载移除工具、无 tools 服务时仍能工作
- ring 顺序/上界/tail 过滤；聚合排序、`top`、p95 按监听器隔离与 nearest-rank（n=20 单离群值不会变成 p95）、kind 过滤、reset、status、`sampleRate`、`slowMs` 警告、自测量排除
- `agent/pre-step` 关联、`agent/disposed` 后 turn/step 缓存清理
- JSONL 字段、`logMinMs`、`$DSH_HOME` 默认目录、卸载等待排空、sink 未就绪即卸载不丢样本、`log:false`
- `analyze.mjs` 聚合/过滤/文本与 JSON、畸形与截断行、非法 flag、缺文件、最新日志选择、与 profiler 端到端
- `/perf` 注册与 report/tail/reset/status、卸载；`enabled:false`、缺 commands、完整卸载与重挂载

未覆盖（已知限制）：真实 provider 对 schema 的接受度、HMR 下的插件重载、非本机 execution host 的复制 definition、真实 Desktop 配置下的 `$DSH_HOME` 解析差异。
