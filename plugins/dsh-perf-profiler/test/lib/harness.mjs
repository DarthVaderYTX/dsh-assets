/**
 * Test harness for dsh-perf-profiler.
 *
 * The harness runs the real `@deepseek-ai/cordis` event bus and the real
 * `ToolsService` / `NativeToolRegistry` / `CommandRuntime` services imported
 * from the installed DeepSeek Harness ASAR, so listener wrapping, fiber
 * teardown, tool registration and command registration follow the same code
 * paths as a running host. Only `systemPrompt` (which the tools service merely
 * calls to ask for a prompt section) is a tiny fake.
 *
 * The plugin under test is imported directly from `../../index.js` and mounted
 * with `ctx.plugin(pluginModule, config)`, exactly as the loader would.
 *
 * Timing is deterministic: `performance.now` is replaced by a controllable
 * clock, so a listener advances time explicitly with {@link Harness.advance}.
 * `Math.random` and `console.warn` can be stubbed per test as well. Nothing in
 * this harness copies installed package code into the repository.
 */

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fail } from './assert.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = resolve(HERE, '..', '..')
const ANALYZE_SCRIPT = resolve(PLUGIN_ROOT, 'scripts', 'analyze.mjs')
const HARNESS_ASAR_PACKAGE = '@deepseek-ai'

/** Real-timer sleep; only used for polling asynchronous I/O (log flushes). */
export function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
}

/**
 * Locate the `dsh` directory inside the installed DeepSeek Harness ASAR.
 *
 * With `ELECTRON_RUN_AS_NODE=1`, `process.execPath` is the Electron executable
 * and `process.resourcesPath` points at `.../resources`; both are tried before
 * giving up. `DSH_ASAR_DIR` overrides the lookup for a non-default install.
 * @returns absolute path to the unpacked `app.asar/dsh` view.
 */
export function resolveDshDir() {
  const candidates = []
  if (process.env.DSH_ASAR_DIR) {
    const override = resolve(process.env.DSH_ASAR_DIR)
    candidates.push(override, join(override, 'dsh'))
  }
  if (process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'app.asar', 'dsh'), join(process.resourcesPath, 'app', 'dsh'))
  }
  candidates.push(join(dirname(process.execPath), 'resources', 'app.asar', 'dsh'))
  for (const directory of candidates) {
    if (existsSync(join(directory, 'node_modules', HARNESS_ASAR_PACKAGE, 'cordis', 'lib', 'index.js'))) {
      return directory
    }
  }
  fail(
    'cannot locate the installed DeepSeek Harness sources.\n'
    + `Tried:\n${candidates.map((candidate) => `  - ${candidate}`).join('\n')}\n`
    + 'Run this suite through the Electron executable in Node mode (ELECTRON_RUN_AS_NODE=1), '
    + 'or point DSH_ASAR_DIR at the installed app.asar/dsh directory.',
  )
}

let modulesPromise

/**
 * Import the real Cordis/tools/commands modules from the installed ASAR and
 * the plugin under test from the repository. Cached for the whole run.
 */
export function loadDshModules() {
  modulesPromise ??= (async () => {
    const dshDir = resolveDshDir()
    const packageFile = (...parts) => pathToFileURL(join(dshDir, 'node_modules', HARNESS_ASAR_PACKAGE, ...parts)).href
    const [cordis, tools, pipeline, commands, profiler] = await Promise.all([
      import(packageFile('cordis', 'lib', 'index.js')),
      import(packageFile('dsh-tools', 'lib', 'index.js')),
      import(packageFile('dsh-tools', 'lib', 'pipeline.js')),
      import(packageFile('dsh-commands', 'lib', 'index.js')),
      import(pathToFileURL(resolve(PLUGIN_ROOT, 'index.js')).href),
    ])
    const readVersion = (name) => {
      try {
        return JSON.parse(readFileSync(join(dshDir, 'node_modules', HARNESS_ASAR_PACKAGE, name, 'package.json'), 'utf8')).version
      } catch {
        return 'unknown'
      }
    }
    return {
      dshDir,
      cordis,
      tools,
      pipeline,
      commands,
      profiler,
      analyzeScript: ANALYZE_SCRIPT,
      versions: {
        cordis: readVersion('cordis'),
        tools: readVersion('dsh-tools'),
        commands: readVersion('dsh-commands'),
        node: process.version,
        electron: process.versions.electron ?? '(not electron)',
      },
    }
  })()
  return modulesPromise
}

/**
 * Describe the runtime for the suite banner.
 * @returns a one-line environment summary.
 */
export async function describeEnvironment() {
  const modules = await loadDshModules()
  const { versions, dshDir } = modules
  return `node ${versions.node} · electron ${versions.electron} · cordis ${versions.cordis} · dsh-tools ${versions.tools}`
    + ` · dsh-commands ${versions.commands}\n  asar: ${dshDir}`
}

/* ------------------------------------------------------------------- clock */

/**
 * Replace `performance.now()` with a controllable clock. The prototype method
 * is inherited, so restoring removes the own property instead of redefining.
 * @returns `{ now, advance, set, restore }`.
 */
export function installFakeClock(start = 1000) {
  const ownDescriptor = Object.getOwnPropertyDescriptor(performance, 'now')
  const clock = {
    now: start,
    advance(ms = 1) {
      this.now += ms
      return this.now
    },
    set(value) {
      this.now = value
      return this.now
    },
    restore() {
      if (ownDescriptor) {
        Object.defineProperty(performance, 'now', ownDescriptor)
      } else {
        delete performance.now
      }
    },
  }
  Object.defineProperty(performance, 'now', {
    value: () => clock.now,
    configurable: true,
    writable: true,
  })
  return clock
}

/* ----------------------------------------------------------------- parsing */

/**
 * Parse a duration rendered by the profiler (`12.34ms` or `1.23s`).
 * @param text - rendered cell.
 * @returns milliseconds, or NaN for `-`.
 */
export function msValue(text) {
  const value = String(text ?? '').trim()
  if (value === '' || value === '-') return Number.NaN
  if (value.endsWith('ms')) return Number.parseFloat(value.slice(0, -2))
  if (value.endsWith('s')) return Number.parseFloat(value.slice(0, -1)) * 1000
  return Number.parseFloat(value)
}

function splitRow(line) {
  return line.trimEnd().split(/\s{2,}/)
}

/**
 * Parse `perf_report` / `/perf report` text into counters, rows and metadata.
 * @param text - report text.
 * @returns `{ counters, log, rows, noSamples, text }`.
 */
export function parseReport(text) {
  const output = String(text)
  const lines = output.split('\n')
  const counters = {}
  const headerMatch = /samples=(\d+) logged=(\d+) dropped=(\d+) warnings=(\d+)/.exec(output)
  if (headerMatch) {
    counters.samples = Number(headerMatch[1])
    counters.logged = Number(headerMatch[2])
    counters.dropped = Number(headerMatch[3])
    counters.warnings = Number(headerMatch[4])
  }
  const logLine = lines.find((line) => line.startsWith('log: '))
  const rows = []
  const headerIndex = lines.findIndex((line) => /^kind\s{2,}plugin\s{2,}hook\/tool\s{2,}fn\s{2,}n\s{2,}total/.test(line))
  if (headerIndex >= 0) {
    for (let index = headerIndex + 2; index < lines.length; index++) {
      const line = lines[index]
      if (line.trim() === '' || line.startsWith('…')) break
      let cells = splitRow(line)
      if (cells.length === 8) {
        // The `fn` cell is empty (fn name equals the target) and got collapsed.
        cells = [...cells.slice(0, 3), '', ...cells.slice(3)]
      }
      if (cells.length !== 9) {
        fail(`cannot parse perf_report row: ${JSON.stringify(line)}`)
      }
      rows.push({
        kind: cells[0],
        plugin: cells[1],
        target: cells[2],
        fn: cells[3],
        n: Number(cells[4]),
        total: msValue(cells[5]),
        avg: msValue(cells[6]),
        p95: msValue(cells[7]),
        max: msValue(cells[8]),
      })
    }
  }
  return {
    counters,
    log: logLine === undefined ? undefined : logLine.slice('log: '.length),
    rows,
    noSamples: output.includes('no samples yet'),
    text: output,
  }
}

/**
 * Parse `perf_tail` / `/perf tail` text into sample rows.
 * @param text - tail text.
 * @returns `{ rows, noMatches, text }`.
 */
export function parseTail(text) {
  const output = String(text)
  const lines = output.split('\n')
  const rows = []
  const headerIndex = lines.findIndex((line) => /^time\s{2,}kind\s{2,}plugin\s{2,}hook\/tool\s{2,}excl\s{2,}incl/.test(line))
  if (headerIndex >= 0) {
    for (let index = headerIndex + 2; index < lines.length; index++) {
      const line = lines[index]
      if (line.trim() === '') break
      const cells = splitRow(line)
      if (cells.length !== 9) {
        fail(`cannot parse perf_tail row: ${JSON.stringify(line)}`)
      }
      rows.push({
        time: cells[0],
        kind: cells[1],
        plugin: cells[2],
        target: cells[3],
        excl: msValue(cells[4]),
        incl: msValue(cells[5]),
        turn: cells[6],
        step: cells[7],
        callId: cells[8],
      })
    }
  }
  return { rows, noMatches: output.includes('no matching samples'), text: output }
}

/* ----------------------------------------------------------------- harness */

/**
 * Build one isolated plugin environment: a fresh root context with the real
 * tools, native tool registry and commands services, logger capture, and a
 * fake clock. Mount plugins with `mountProfiler` / `registerPlugin` and always
 * call `teardown()` in a `finally`.
 * @param options - `{ tools?: boolean, commands?: boolean }` to omit a service.
 */
export async function createHarness(options = {}) {
  const { tools: withTools = true, commands: withCommands = true } = options
  const modules = await loadDshModules()
  const { cordis, tools: toolsModule, pipeline, commands: commandsModule, profiler } = modules
  const root = new cordis.Context()

  class FakeSystemPrompt extends cordis.Service {
    constructor(ctx) {
      super(ctx, 'systemPrompt')
    }

    tools() {
      return () => {}
    }

    section() {
      return () => {}
    }

    getSectionOrder(order) {
      return order
    }
  }

  new FakeSystemPrompt(root)

  const logMessages = []
  const loggerDisposer = root.logger.exporter({
    export(message) {
      logMessages.push(message)
    },
  })

  const tools = withTools ? new toolsModule.ToolsService(root) : undefined
  const rootRegistry = withTools ? new pipeline.NativeToolRegistry() : undefined
  if (tools) tools.setRoot(rootRegistry)
  const commands = withCommands ? new commandsModule.CommandRuntime(root) : undefined

  const clock = installFakeClock()
  const fibers = []
  const tempDirs = []
  const restores = []

  /** Create a temp directory that teardown removes. */
  function makeTempDir(prefix = 'dsh-perf-test-') {
    const directory = mkdtempSync(join(tmpdir(), prefix))
    tempDirs.push(directory)
    return directory
  }

  /** Mount a named test plugin; returns its fiber. */
  async function registerPlugin(name, apply, config) {
    const fiber = root.plugin({ name, apply }, config)
    fibers.push(fiber)
    await fiber
    return fiber
  }

  /**
   * Mount the profiler under test. JSONL logging is disabled unless the test
   * passes `log: true` (or a `logDir`), so an accidental run never writes to
   * the user's real DSH home.
   */
  async function mountProfiler(config = {}) {
    const fiber = root.plugin(profiler, { log: false, ...config })
    fibers.push(fiber)
    await fiber
    return fiber
  }

  /** Run the `/perf` command handler and return its `{ kind, text }` result. */
  async function perf(rawInput = '') {
    if (!commands) fail('harness: commands service is disabled')
    const command = commands.find({}, 'perf')
    if (!command) fail('harness: the /perf command is not registered')
    const result = await command.handler({ rawInput })
    return result
  }

  /** Run `/perf` and return its text (asserting it succeeded). */
  async function perfText(rawInput = '') {
    const result = await perf(rawInput)
    if (result?.kind !== 'success') fail(`/perf ${rawInput} failed: ${JSON.stringify(result)}`)
    return result.text
  }

  /** Resolve a tool definition from the real registry. */
  function toolDefinition(name) {
    if (!tools) fail('harness: tools service is disabled')
    const definition = root.tools.get(name)
    if (!definition) fail(`harness: tool ${name} is not registered`)
    return definition
  }

  function execStub(overrides = {}) {
    return {
      callId: 'perf-call',
      signal: new AbortController().signal,
      deferContext() {},
      concludeTurn() {},
      ...overrides,
    }
  }

  /**
   * Invoke a registered tool definition directly (bypassing the batch
   * pipeline, so no `tools/*` events or tool-body timing wrap this call).
   */
  async function callToolDirect(name, args = {}, exec = {}) {
    return toolDefinition(name).execute(args, execStub(exec))
  }

  /**
   * Invoke a tool through the real `tools.execute()` pipeline, exactly like the
   * model loop does. Returns the rendered text and the call id.
   */
  async function callTool(name, args = {}, opts = {}) {
    if (!tools) fail('harness: tools service is disabled')
    const callId = opts.callId ?? `call-${name}`
    const input = {
      calls: [{ type: 'tool-call', id: callId, name, arguments: JSON.stringify(args ?? {}) }],
      signal: new AbortController().signal,
    }
    if (opts.agent !== undefined) input.agent = opts.agent
    const batch = await root.tools.execute(input)
    const first = batch.results[0]
    const text = first.result.content.filter((block) => block.type === 'text').map((block) => block.text).join('')
    if (first.result.isError) {
      fail(`tool ${name} failed through the pipeline: ${JSON.stringify(first.result.error)} ${JSON.stringify(text)}`)
    }
    return { text, result: first.result, callId }
  }

  /** Emit a bus event synchronously. */
  function emit(name, ...args) {
    root.emit(name, ...args)
  }

  /** Dispatch a waterfall event; the final argument is the terminal `next`. */
  function waterfall(name, ...argsAndTerminal) {
    return root.waterfall(name, ...argsAndTerminal)
  }

  /** Dispatch a serial event. */
  function serial(name, ...args) {
    return root.serial(name, ...args)
  }

  /** Dispatch a parallel event. */
  function parallel(name, ...args) {
    return root.parallel(name, ...args)
  }

  /** Advise the fake clock forward by `ms`. */
  function advance(ms = 1) {
    return clock.advance(ms)
  }

  /**
   * Stub `Math.random` with a fixed sequence. Restored by teardown.
   * @param values - values returned in order; the last value repeats.
   * @returns the stub call counter object.
   */
  function stubRandom(values) {
    const original = Math.random
    let index = 0
    const state = { calls: 0 }
    Math.random = () => {
      state.calls += 1
      return index < values.length ? values[index++] : values[values.length - 1]
    }
    restores.push(() => { Math.random = original })
    return state
  }

  /**
   * Capture `console.warn` calls. Restored by teardown.
   * @returns the array of warning strings.
   */
  function captureWarnings() {
    const original = console.warn
    const warnings = []
    console.warn = (...args) => {
      warnings.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '))
    }
    restores.push(() => { console.warn = original })
    return warnings
  }

  function loggerTexts() {
    return logMessages.map((message) => String(message.args?.[0] ?? ''))
  }

  /**
   * Wait until the profiler reports that its JSONL sink is ready (the
   * `appending samples to <path>` info message is emitted right after
   * `mkdir` resolves), so tests never race the sink setup.
   * @returns the info message text.
   */
  async function waitForLogSink(timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const hit = loggerTexts().find((text) => text.includes('[perf-profiler] appending samples to'))
      if (hit) return hit
      await delay(5)
    }
    fail(`log sink did not become ready in ${timeoutMs}ms; logger messages: ${JSON.stringify(loggerTexts())}`)
  }

  /** Read the newest `perf-*.jsonl` under `directory`, or undefined. */
  function readLog(directory) {
    let names
    try {
      names = readdirSync(directory)
    } catch {
      return { file: undefined, raw: undefined, lines: [] }
    }
    const logs = names.filter((name) => name.startsWith('perf-') && name.endsWith('.jsonl')).sort()
    if (logs.length === 0) return { file: undefined, raw: undefined, lines: [] }
    const file = join(directory, logs[logs.length - 1])
    const raw = readFileSync(file, 'utf8')
    return { file, raw, lines: raw.split('\n').filter((line) => line.trim() !== '') }
  }

  /** Poll until `predicate(lines)` accepts the newest log file's parsed lines. */
  async function waitForLogLines(directory, predicate, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs
    let last = { file: undefined, raw: '', lines: [] }
    while (Date.now() < deadline) {
      last = readLog(directory)
      if (last.lines.length > 0 && predicate(last.lines, last.raw)) return last
      await delay(10)
    }
    fail(
      `timed out after ${timeoutMs}ms waiting for log lines under ${directory}; `
      + `saw ${last.lines.length} line(s): ${JSON.stringify(last.lines.map((line) => line.slice(0, 120)))}`,
    )
  }

  /** Dispose everything created by this harness and restore global stubs. */
  async function teardown() {
    for (const restore of restores.splice(0).reverse()) {
      try {
        restore()
      } catch {
        // Best-effort cleanup; a failing restore must not hide test results.
      }
    }
    for (const fiber of fibers.splice(0).reverse()) {
      try {
        await fiber.dispose()
      } catch {
        // Fibers that failed to mount are still safe to dispose.
      }
    }
    try {
      loggerDisposer?.()
    } catch {
      // Logger exporter cleanup is best effort.
    }
    clock.restore()
    await delay(0)
    for (const directory of tempDirs.splice(0)) {
      try {
        rmSync(directory, { recursive: true, force: true })
      } catch {
        // Temp cleanup is best effort (Windows can briefly hold a just-written log).
      }
    }
  }

  return {
    modules,
    root,
    tools,
    rootRegistry,
    commands,
    clock,
    logMessages,
    loggerTexts,
    makeTempDir,
    mountProfiler,
    registerPlugin,
    perf,
    perfText,
    toolDefinition,
    execStub,
    callToolDirect,
    callTool,
    emit,
    waterfall,
    serial,
    parallel,
    advance,
    stubRandom,
    captureWarnings,
    waitForLogSink,
    readLog,
    waitForLogLines,
    teardown,
  }
}

/** Shape used by tests that need a throwaway directory. */
export function makeTempDir(prefix = 'dsh-perf-test-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

/** Exported for tests that run the analyzer as a child process. */
export const ANALYZE_PATH = ANALYZE_SCRIPT
