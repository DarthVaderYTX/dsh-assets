# dsh-perf-profiler 测试套件

无外部依赖的自动化测试，用**真实的** `@deepseek-ai/cordis` 事件总线与真实的
`ToolsService` / `NativeToolRegistry` / `CommandRuntime` 验证插件契约，只在
`systemPrompt`（工具服务仅用它取 prompt 段）和可控时钟处做替身。

## 运行（Windows，一条命令）

在仓库根目录 `D:\Work\Repository\dsh-assets` 执行：

```powershell
# 跨平台启动器（读取 DSH_NODE_EXECUTABLE，自动设置 ELECTRON_RUN_AS_NODE=1）
node plugins/dsh-perf-profiler/test/launch.mjs

# 或直接以 Electron-as-Node 运行
$env:ELECTRON_RUN_AS_NODE='1'; & $env:DSH_NODE_EXECUTABLE plugins/dsh-perf-profiler/test/run.mjs
```

或进入本目录后 `$env:ELECTRON_RUN_AS_NODE='1'; & $env:DSH_NODE_EXECUTABLE .\test\run.mjs`。

进入本目录后也可以 `node test/launch.mjs`（参数透传，例如 `--filter=JSONL`）；
若环境里有 `npm` / `pnpm`，`package.json` 的 `test` 脚本就是它：

```sh
node test/launch.mjs
```

- 必须用 Electron 可执行文件以 Node 模式运行：普通 `node` 读不到 ASAR 内的
  `@deepseek-ai/cordis`。测试只用 `$env:DSH_NODE_EXECUTABLE`，不复制任何已安装包代码。
- 非默认安装位置时先设置 `$env:DSH_ASAR_DIR='<...>\resources\app.asar\dsh'`。
- 只跑部分用例：追加 `--filter='JSONL'`（匹配 `分组: 用例名`，不区分大小写）。
- 退出码：全部通过为 0，有失败为 1。整套约 3 秒；用例串行执行，共享的全局桩不重叠。

## 测试环境

`test/lib/harness.mjs` 从已安装 ASAR 动态 import（`ELECTRON_RUN_AS_NODE=1` 下可读）：

| 真实模块 | 用途 |
| --- | --- |
| `@deepseek-ai/cordis` (`lib/index.js`) | 根 `Context`、fiber 生命周期、`ctx.on` / `internal/listener`、waterfall |
| `@deepseek-ai/dsh-tools` (`lib/index.js`, `lib/pipeline.js`) | 真实的 `ToolsService` 与 `NativeToolRegistry`（`tools.execute()` 走真实 pipeline） |
| `@deepseek-ai/dsh-commands` (`lib/index.js`) | 真实的 `CommandRuntime`（`/perf` 注册与校验） |
| `plugins/dsh-perf-profiler/index.js` | 待测插件，直接 `root.plugin(pluginModule, config)` 挂载 |

替身与可控项：

- `systemPrompt`：仅实现 `tools()/section()/getSectionOrder()` 三个空方法。
- **时钟**：`performance.now` 替换为可推进的假时钟，监听器里 `h.advance(ms)` 推进；
  所有耗时断言都是精确整数（无 `sleep`、无容差）。`Date.now` 保持真实，仅用于 `ts`。
- `Math.random` / `console.warn` 可按用例打桩并在 `teardown()` 恢复。
- 日志的 250ms 防抖与异步写盘用真实定时器：用例轮询直到文件出现（超时 5s），
  通过注入 `root.logger.exporter(...)` 捕获 `appending samples to <path>` 消息来确认
  sink 就绪，避免与 `mkdir` 竞争。
- 只要不显式传 `log: true`，harness 会注入 `log: false`，不会写到真实的 `~/.dsh`。

## 目录

```
test/
  run.mjs                   入口：打印环境、加载用例、执行、设置退出码
  launch.mjs                跨平台启动器：用 DSH_NODE_EXECUTABLE + ELECTRON_RUN_AS_NODE 拉起 run.mjs
  lib/
    harness.mjs             ASAR 定位/加载、真实服务装配、假时钟、日志等待、表格解析
    runner.mjs              极简串行 runner（suite/test/runRegistered）
    assert.mjs              断言（含结构化 deepEqual 与带实际值的失败信息）
  tests/
    01-hooks.test.mjs       包装（挂载前/后）、waterfall 独占/包含、async、抛错、dispose、卸载还原、配置事件、关联 id
    02-tools.test.mjs       注册、真实 pipeline 调用、参数 schema、工具归属与体耗时、toolOwners、卸载、无 tools 服务
    03-report.test.mjs      ring 顺序/上界、聚合排序、top、p95、过滤、reset、status、sampleRate、slowMs、自测量
    04-logging.test.mjs     logMinMs、JSONL 字段、$DSH_HOME 默认目录、teardown 排空、未就绪卸载、log:false
    05-analyze.test.mjs     analyze.mjs：聚合/过滤/文本与 JSON、畸形与截断行、flag 校验、最新日志、端到端
    06-command.test.mjs     /perf 注册与 report/tail/reset/status 各动词、卸载
    07-lifecycle.test.mjs   enabled:false、缺 commands、完整卸载与重挂载不重复包装
```

## 修复前基线（2026-12-15，供对照）

环境：node v24.22.3（Electron 44.11.5）· cordis 4.2.0 · dsh-tools 0.3.0-rc.2 ·
dsh-commands 0.3.0-rc.2 · ASAR `D:\Software\DeepSeek Harness\resources\app.asar\dsh`。

```
RESULT: 49 passed, 15 failed, 64 total (~3.9s)
```

三次连续运行结果完全一致（通过/失败集合相同）。15 个失败都对应实现缺陷（见下表），
不是测试环境问题。用例按**应然契约**断言，未迁就当前行为。

## 修复后结果（当前实现）

同一环境、同一套用例，并追加了 3 个回归用例（p95 nearest-rank ×2、`agent/disposed` 清理 turn/step ×1）：

```
RESULT: 67 passed, 0 failed, 67 total (~2.5s)
```

当前 `index.js` / `scripts/analyze.mjs` 的修复方式：

- `includeAllEvents` 用谓词判定，挂载前/后都包装所有非 `internal/*` 事件；
- 工具体计时改为"注册时就地包装 `definition.execute` + 挂载时扫描 `tools.getAll()` +
  `tools/change` 重扫"，归属在注册时按 `definition` 记录，`toolOwners` 按名字兜底；
  本插件自己的 `perf_report` / `perf_tail` 故意不计时；
- 工具参数直接给出 JSON Schema `{ type: 'object', properties }`；
- `tools.register` 补丁打到底层 service 实例并精确还原；工具服务通过 `ctx.get` /
  `ctx.inject` 获取，不再回退 `ctx.tools`；
- 挂载后注册的监听器在包装函数上带 Symbol 标记，卸载时穿过 `reflect.bind` 代理还原，
  重挂载不二次包装；不再改 `EventsService.unregister`；
- ring 用 `ringStart` 保持 O(1) 写入，`tail` 按时间序展开；p95 按完整 key（含 `fn`）分组；
- p95 使用 nearest-rank（`ceil(0.95·n)`），n=20 时单个离群值不会直接变成 p95；
- `agent/disposed` / `session/disposed` 清理 turn/step 缓存；
- 日志 sink 等待 `mkdir`、串行写入、跨 UTC 日换文件；teardown `await flushLog(true)`；
- `analyze.mjs` 校验 `ts`/数值字段与 `--kind`/`--top`，过滤为空时明确报错。

修复后用例仍全部通过；`test/README.md` 下方保留修复前的缺陷映射表作为回归背景。

### 失败用例 → 缺陷

| # | 缺陷 | 失败用例 / 关键输出 | 位置 |
| --- | --- | --- | --- |
| D1 | `includeAllEvents: true` 反而把 `profiled` 置为空集，任何事件都不包 | `includeAllEvents wraps every non-internal event...`：`must be wrapped with includeAllEvents; got false` | `index.js` `profiled` 构造与 `wrapExistingHooks` / `interceptFuture` 的 `profiled.has` 判断 |
| D2 | DSH 0.3 的 `ToolsService` 已无 `executable()`；工具体计时分支永不安装（归属仍记录，`status` 显示 `tool owners known: 1`） | `records ownership of a tool registered after mount and times its body`、`attributes pre-existing tools through toolOwners...`：期望 1/2 条 tool 样本，实际 0 条 | `patchToolRegistry` 的 `tools.executable` 块、`withTimedBody` |
| D3 | `tools.register` 补丁经 traceable 代理安装/回读，`tools.register === patched` 恒为 false，还原永不执行 | `unload removes the tools.register patch`：卸载后 `tools.register.name` 仍为 `patched` | `patchToolRegistry` 的 restores 比较 |
| D4 | 无 `tools` 服务时 `state.ctx.get?.('tools') ?? state.ctx.tools` 走回退访问并抛错，插件挂载失败，`/perf` 也不会注册 | `mounts without a tools service and still profiles hooks`、`registers /perf even when no tools service is composed`：`Error: cannot get property "tools" without inject` | `patchToolRegistry` 第 348 行 |
| D5 | 挂载**之后**注册的监听器，存储的回调是 `reflect.bind(wrapper)` 代理，`originalOf.get(hook.callback)` 找不到，卸载时未还原；重挂载会二次包装 | `unload restores hooks and removes every surface; remount wraps each listener once`：`expected "postHook", got "profiledListener"`（挂载前监听器可正常还原） | `interceptFuture` 的 `originalOf` 映射与 `unwrapAll` |
| D6 | ring 回绕后数组不再按时间序，`tail` 用 `.slice(-limit)` 取到错误顺序/成员 | `perf_tail keeps the newest samples last...`：`expected "agent/request-error", got "approval/request"`；`limit 2` 得到 `[e5, e3]` 而非 `[e4, e5]` | `pushRing` / `tail` |
| D7 | p95 只按 `kind/plugin/target` 过滤，未按 `fn` 过滤，不同监听器样本互相污染（p95 可大于该行 max） | `perf_report p95 is computed from the row own samples only`：`hookFast p95 expected 10, got 100`（max=10） | `percentileFor` |
| D8 | 卸载 `flushLog(state, true)` 未返回/未 await，`dispose()` 先于落盘完成 | `unload awaits pending log writes before dispose() resolves`：2000 条排队样本在 `dispose()` 返回瞬间落盘 0 条（约 250ms 后才被防抖定时器写出） | `apply` 的 effect teardown、`flushLog` |
| D9 | sink 尚未就绪时 `flushLog(drain=true)` 直接清空 `pending`，卸载会丢样本 | `unloading before the log sink is ready does not drop queued samples`：超时后 0 行（`mkdir` 的 promise 未等待） | `installLog` 的 `logReady` 与 `flushLog` 的 `if (drain) state.pending.length = 0` |
| D10 | `analyze.mjs` 的 `load()` 只校验 `exclusiveMs`/`target`，接受缺 `ts` 或非数值 `ts` 的行，`summarize()` 里 `toISOString()` 抛 `RangeError` | `skips malformed and torn JSONL lines instead of crashing`：退出码 1，`RangeError: Invalid time value` | `scripts/analyze.mjs` `load()` 与 `summarize()` 的 `from/to` |
| D11 | `--kind` 不校验；过滤后为空时 `Math.min(...[])` 产生 `Infinity` → `RangeError`，无清晰报错 | `rejects an unknown --kind with a clear error`：stderr 是 `RangeError` 栈，不含 `kind` | `scripts/analyze.mjs` 参数解析与空过滤 |
| D12 | `--top abc` 被静默接受（`slice(0, NaN)` 输出 0 行、退出码 0） | `rejects an invalid --top with a clear error`：`must exit non-zero; got false` | `scripts/analyze.mjs` `--top` 解析 |
| D13 | `perf_report` / `perf_tail` 把 **ParameterSchemaSpec 属性表**（`{kind:{...},top:{...}}`）直接当 `parameters` 传给 `tools.register`；DSH 0.3 的 `ToolSchema.parameters` 要求原始 JSON Schema 对象。注册不会被拒（`assertToolDefinition` 不校验 parameters），但模型侧 schema 缺 `type: "object"` 与 `properties` | `exposes model-facing JSON Schema parameters for both tools`：`expected "object", got undefined` | `REPORT_SCHEMA` / `TAIL_SCHEMA` / `toolDefinition` |

补充说明：

- D2 与 D13 是 DSH 0.3 的 API 形态变化；D10–D12 在 `scripts/analyze.mjs`；
  其余在 `index.js`。
- `events.unregister` 补丁实际是 no-op：disposer 传的是 Hook 记录而不是回调，
  `wrappedOf.get(hook)` 永不命中；但监听器确实能正常摘除（相关用例通过），
  所以不影响功能，仅说明该拦截点没有文档描述的作用。
- 真实 Cordis 的 waterfall `next()` 不接受参数（`next = () => dispatch()`，终端 `inner()`
  无参调用），测试据此断言；嵌套 waterfall 监听器按**完成顺序**记录（内层先写 ring），
  `perf_tail` 的顺序即记录顺序。

## API 形态核对（DSH 0.3.0-rc.2）

来自已安装源码与实测，供修复 `index.js` 时参考：

1. **工具服务无 `executable()`**。`ToolsService`（导出别名 `ToolRuntime`）的公开方法为
   `register(tool)` / `include(registry)` / `get(name, scope?)` / `getAll(scope?)` /
   `restrict` / `setRoot` / `setHosts` / `execute(batch)` / `guard` / `checkGuards`。
   pipeline 在调用时从所选 root 解析到 definition 后执行 `definition.execute(args, exec)`
   （`dsh-tools/src/pipeline.ts:394`）。`getAll()` 返回的是注册时存下的**同一 definition 对象**
   （未冻结），因此可行方案是：在 `register` 补丁里就地包装 `definition.execute`
   （先记归属），挂载时再遍历 `tools.getAll()` 包装已存在工具的 `execute`；
   `toolOwners` 在记录时查表即可覆盖挂载前工具。`executable()` 分支应删除或改为 API 探测。
2. **工具参数 schema**：`tools.register` 收原始 JSON Schema（`ToolSchema.parameters`：
   `Record<string, unknown>`，约定为 JSON Schema object）。ParameterSchemaSpec 由
   `defineTool` / `parameterSchemaSpecToJsonSchema` 编译成 `{type:'object', properties, required?}`；
   直接注册时不会代为编译。
3. **`internal/listener` 拦截**：`bail` 回调里的 `this` 是注册方上下文，`this.on(...)` 会以该上下文
   重新注册，因此 `hook.ctx.fiber.name` 归属正确（挂载前/后监听器均验证通过）。
   `ctx.on` 会把 `options` 归一化成对象（`{prepend: undefined}`）再传下来。
4. **卸载还原**：挂载前监听器是就地替换 `hook.callback`，可凭 `originalOf` 还原；
   挂载后监听器经 `this.on` 再 `reflect.bind` 一层，存储回调 ≠ `wrapped`。
   可用 wrapper 上的 Symbol 标记原始回调（`hook.callback?.[SYMBOL]`），或映射 bind 后的代理。
   工具方法同理：经 traceable 代理写入的是底层实例的自有属性，回读永远是新的 shadow 代理；
   直接对底层对象（`tools[Symbol.for('cordis.original')]`）打补丁并还原，或 `delete` 自有属性。
5. **`tools.getAll()` 可能抛 `ToolRegistryUnavailableError`**（尚未 `setRoot` 时），扫描已有工具要
   `try/catch`；harness 中已按真实 DSH 方式 `new NativeToolRegistry()` + `tools.setRoot(...)`。
6. **日志 sink**：`installLog` 用异步 `mkdir`；`flushLog` 在 `!logReady` 时直接丢弃 drain 队列。
   建议保存 `mkdir` promise，teardown 时 `return (async () => { await ready; await flushLog(state, true) })()`
   让 `dispose()` 等排空；`flushLog` 在 `drain` 且未就绪时等待就绪而不是清空 `pending`。
7. **analyze.mjs**：`load()` 至少应要求 `typeof ts === 'number' && Number.isFinite(ts)`；
   在 `summarize()` 前校验 `--kind ∈ {hook,tool}`、`--top` 为正整数，过滤后为空时给明确错误并非零退出。
8. **`perf_tail` 列**：表格列为 `time kind plugin hook/tool excl incl turn step callId`，
   没有单独的 `session`/`agent` 列（样本对象和 JSONL 里有）；插件 README 已按实际列表描述，
   本次未加列（加了会改变既有文本契约）。
9. 日志文件名按样本 `ts` 的 UTC 日计算（`perf-YYYY-MM-DD.jsonl`），跨 UTC 午夜会写到新文件；
   该行为由实现保证，未写成断言（需要可控 `Date`）。
10. **未断言项**：pending 队列 10000 上限、`appendFile` 失败路径、`--file` 不存在时的报错文案
    （仅断言非零退出）、`ringSize<=0` / `sampleRate` 越界等配置校验、`perf_report` 参数类型异常
    时的钳制行为。

## 用参考修复验证过测试本身

为确认这些断言可满足、不含错误的期望值，测试作者曾在 `%TEMP%` 的临时副本（**未写入仓库**）上
按上述方案做了参考修复并得到 **64/64 通过**（当时 64 条用例）；随后仓库里的
`index.js` / `scripts/analyze.mjs` 按等价方案实现，并补了上述 3 条回归用例，当前 **67/67**。
参考副本只是验证手段，本目录不包含参考补丁。
