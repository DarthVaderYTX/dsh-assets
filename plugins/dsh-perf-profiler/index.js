/**
 * dsh-perf-profiler — attribute hook-listener and tool-body wall time to the
 * plugin that owns it, without modifying the harness.
 *
 * Interception points (all reachable from the public Cordis surface):
 *
 * 1. `internal/listener` — every later `ctx.on()` registration passes through
 *    here; returning a disposer replaces the registration, so a wrapped
 *    listener is stored in its place.
 * 2. `ctx.tools.register` — inside a service method `this.ctx` is the
 *    *calling* context, so the registering plugin is readable at registration
 *    time. Tool definitions carry no owner field; this is how ownership is
 *    recovered for tools registered after this plugin mounted.
 * 3. A tool definition's own `execute` — tool bodies run through
 *    `ToolDefinition.execute(args, exec)` (there is no `executable()` hook in
 *    DSH 0.3). The wrapper is installed once per definition: at registration
 *    for new tools, and by scanning `ctx.tools.getAll()` for tools that were
 *    already registered when this plugin mounted.
 *
 * Samples are aggregated in memory for live reporting (`perf_report`,
 * `perf_tail`, `/perf`) and optionally appended as JSONL for post-hoc
 * analysis (`scripts/analyze.mjs`).
 *
 * @module dsh-perf-profiler
 */

import { appendFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const name = 'dsh-perf-profiler'

/** Cordis events whose last argument is the `next` continuation. */
const DEFAULT_WATERFALL = [
  'agent/pre-step',
  'agent/request',
  'agent/request-error',
  'approval/request',
  'compaction/summary-error',
  'connection/request',
  'fs/delete-intent',
  'fs/edit-intent',
  'fs/write-intent',
  'im/before-send',
  'im/message',
  'llm-pi-ai/request-headers',
  'schedule/resolve-agent',
  'session-telemetry/record',
  'system-prompt/assemble',
  'tools/execute',
  'tools/post-execute',
  'tools/pre-execute',
  'tools/ptc-dispatch-log',
  'user-questions/request',
  'webserver/request',
  'webserver/upgrade',
  'working-directory/access',
  'workspace/session-activity',
]

/**
 * Events profiled by default. `llm/stream` and `session/event` are deliberately
 * excluded: they fire per token or per event, and wrapping them costs more than
 * the measurement is worth. Opt in with `includeAllEvents` or `events`.
 */
const DEFAULT_EVENTS = [
  'agent/pre-step',
  'agent/request',
  'agent/request-error',
  'approval/request',
  'fs/edit-intent',
  'fs/write-intent',
  'system-prompt/assemble',
  'tools/pre-execute',
  'tools/execute',
  'tools/post-execute',
  'tools/result',
]

const DEFAULTS = {
  /** Master switch; false installs nothing. */
  enabled: true,
  /** Append samples to a JSONL file for offline analysis. */
  log: true,
  /** Log directory; defaults to `<dshHome>/logs/dsh-perf-profiler`. */
  logDir: undefined,
  /** Only samples whose inclusive duration is at or above this reach the log file (ms). */
  logMinMs: 1,
  /** Emit a console warning for samples whose exclusive duration is at or above this (ms). */
  slowMs: 50,
  /** Recent raw samples kept in memory for `perf_tail` and p95 estimates. */
  ringSize: 2000,
  /** Wrap every non-internal event instead of {@link DEFAULT_EVENTS}. */
  includeAllEvents: false,
  /** Extra event names to profile. */
  events: [],
  /** Extra event names whose last argument is a `next` continuation. */
  waterfallEvents: [],
  /** Fraction of samples to keep, in [0, 1]. */
  sampleRate: 1,
  /** Manual `{ toolName: pluginName }` map for tools registered before this plugin. */
  toolOwners: {},
}

const MISSING = '-'
const UNKNOWN_OWNER = '(unknown)'
const MAX_PENDING_SAMPLES = 10_000
const FLUSH_DELAY_MS = 250
const UTF8 = 'utf8'

/** Symbol under which a profiler wrapper stores its original callback. */
const HOOK_MARK = Symbol.for('dsh-perf-profiler.hook')
/** Symbol under which a timed tool body stores its original `execute`. */
const TIMED_MARK = Symbol.for('dsh-perf-profiler.timed')
/** Symbol marking a patched `register` method. */
const REGISTER_MARK = Symbol.for('dsh-perf-profiler.register')
/** Cordis traceable proxies expose their target under this symbol. */
const CORDIS_ORIGINAL = Symbol.for('cordis.original')

/** Aggregated timing for one (kind, plugin, target, function) key. */
class Row {
  constructor() {
    this.count = 0
    this.exclusiveMs = 0
    this.inclusiveMs = 0
    this.maxExclusiveMs = 0
    this.minExclusiveMs = Infinity
  }

  add(inclusiveMs, exclusiveMs) {
    this.count += 1
    this.inclusiveMs += inclusiveMs
    this.exclusiveMs += exclusiveMs
    if (exclusiveMs > this.maxExclusiveMs) this.maxExclusiveMs = exclusiveMs
    if (exclusiveMs < this.minExclusiveMs) this.minExclusiveMs = exclusiveMs
  }
}

/**
 * Install profiling. Every registration below is an effect, so unloading this
 * plugin removes its listeners; the service and definition patches are
 * restored explicitly in the teardown effect.
 * @param ctx - this plugin's context.
 * @param config - user configuration merged over {@link DEFAULTS}.
 */
export function apply(ctx, config = {}) {
  const settings = normalizeSettings(config)
  if (settings.enabled === false) return

  const events = ctx?.events
  if (!events) {
    ctx?.logger?.warn?.('[perf-profiler] no event bus; nothing installed')
    return
  }

  const state = createState(ctx, settings)
  const profiled = new Set(DEFAULT_EVENTS)
  for (const extra of settings.events) profiled.add(extra)
  const waterfall = new Set([...DEFAULT_WATERFALL, ...settings.waterfallEvents])
  const isProfiled = (eventName) => typeof eventName === 'string'
    && !eventName.startsWith('internal/')
    && (settings.includeAllEvents || profiled.has(eventName))

  installLog(state)
  wrapExistingHooks(state, events, isProfiled, waterfall)
  const stopInterceptor = interceptFuture(state, isProfiled, waterfall)
  const stopSteps = trackAgentSteps(state)
  const stopToolsService = whenService(state, 'tools', (tools) => installTools(state, tools))
  const stopCommandsService = whenService(state, 'commands', (commands) => installCommands(state, commands))

  ctx.effect(() => async () => {
    state.closed = true
    stopLogTimer(state)
    stopInterceptor()
    stopSteps()
    stopToolsService()
    stopCommandsService()
    unwrapAll(state, events)
    restoreToolPatches(state)
    restoreTimedDefinitions(state)
    await flushLog(state, true)
  })
}

/* -------------------------------------------------------------------- state */

/**
 * Build the per-mount mutable state.
 * @param ctx - this plugin's context.
 * @param settings - normalized configuration.
 * @returns fresh profiler state.
 */
function createState(ctx, settings) {
  const state = {
    settings,
    ctx,
    rows: new Map(),
    ring: [],
    ringStart: 0,
    /** `{ toolName: owner }` for the status summary (configured and learned names). */
    toolOwners: new Map(),
    /** Explicit `toolOwners` config entries, checked after definition identity. */
    configuredOwners: new Map(),
    /** Definition object → registering plugin name. */
    definitionOwners: new WeakMap(),
    /** Tool names registered by this profiler itself (never profiled). */
    selfTools: new Set(),
    selfDefinitions: new WeakSet(),
    /** Names seen through `register`, for status fallbacks. */
    toolNames: new Set(),
    /** Latest turn/step per agent id, filled from `agent/pre-step`. */
    stepByAgent: new Map(),
    pending: [],
    counters: { samples: 0, logged: 0, dropped: 0, warnings: 0 },
    reentrant: false,
    closed: false,
    logReady: undefined,
    logBase: undefined,
    logFailed: false,
    logWriteWarned: false,
    flushScheduled: false,
    flushTimer: undefined,
    flushChain: Promise.resolve(),
    restores: [],
    timedDefinitions: new Map(),
    untimedWarned: new Set(),
    toolTargets: new WeakSet(),
    commandTargets: new WeakSet(),
    toolChangeStops: [],
  }
  for (const [toolName, owner] of Object.entries(settings.toolOwners)) {
    state.toolOwners.set(toolName, owner)
    state.configuredOwners.set(toolName, owner)
  }
  return state
}

/**
 * Merge user config over the defaults and clamp numeric knobs.
 * @param config - raw configuration.
 * @returns normalized settings.
 */
function normalizeSettings(config) {
  const input = config !== null && typeof config === 'object' ? config : {}
  const settings = { ...DEFAULTS, ...input }
  settings.ringSize = positiveInteger(settings.ringSize, DEFAULTS.ringSize)
  const logMinMs = Number(settings.logMinMs)
  settings.logMinMs = Number.isFinite(logMinMs) ? Math.max(0, logMinMs) : DEFAULTS.logMinMs
  const slowMs = Number(settings.slowMs)
  settings.slowMs = Number.isFinite(slowMs) ? Math.max(0, slowMs) : DEFAULTS.slowMs
  const sampleRate = Number(settings.sampleRate)
  settings.sampleRate = Number.isFinite(sampleRate) ? Math.min(1, Math.max(0, sampleRate)) : DEFAULTS.sampleRate
  settings.includeAllEvents = settings.includeAllEvents === true
  settings.logDir = typeof settings.logDir === 'string' && settings.logDir.length > 0 ? settings.logDir : undefined
  settings.events = Array.isArray(input.events)
    ? input.events.filter((eventName) => typeof eventName === 'string' && eventName.length > 0)
    : []
  settings.waterfallEvents = Array.isArray(input.waterfallEvents)
    ? input.waterfallEvents.filter((eventName) => typeof eventName === 'string' && eventName.length > 0)
    : []
  settings.toolOwners = {}
  if (input.toolOwners !== null && typeof input.toolOwners === 'object') {
    for (const [toolName, owner] of Object.entries(input.toolOwners)) {
      if (typeof toolName === 'string' && typeof owner === 'string' && owner.length > 0) {
        settings.toolOwners[toolName] = owner
      }
    }
  }
  return settings
}

/* ------------------------------------------------------------------ install */

/**
 * Wrap listeners that registered before this plugin mounted. The loader applies
 * patches in order, so most harness plugins are already listening by now.
 * @param state - profiler state.
 * @param events - process-wide event bus.
 * @param isProfiled - predicate selecting profiled event names.
 * @param waterfall - event names whose trailing argument is `next`.
 */
function wrapExistingHooks(state, events, isProfiled, waterfall) {
  const hooksByEvent = events?._hooks
  if (hooksByEvent === null || typeof hooksByEvent !== 'object') return
  for (const eventName of Object.keys(hooksByEvent)) {
    if (!isProfiled(eventName)) continue
    const hooks = hooksByEvent[eventName]
    if (!Array.isArray(hooks)) continue
    for (const hook of [...hooks]) {
      if (hook?.ctx?.fiber === state.ctx.fiber) continue
      if (hook?.ctx?.fiber?.name === name) continue
      wrapStoredHook(state, hook, eventName, waterfall)
    }
  }
}

/**
 * Replace one stored hook callback in place, remembering the original so
 * disposal and uninstall can find it again.
 * @param state - profiler state.
 * @param hook - stored listener record.
 * @param eventName - bus event name.
 * @param waterfall - event names whose trailing argument is `next`.
 */
function wrapStoredHook(state, hook, eventName, waterfall) {
  if (hook === null || typeof hook !== 'object' || typeof hook.callback !== 'function') return
  const original = unwrapHook(hook.callback, state)
  if (typeof original !== 'function') return
  hook.callback = makeWrapper(state, hook.ctx, eventName, original, waterfall)
}

/**
 * Intercept later `ctx.on()` registrations.
 *
 * `ctx.on` reflect-binds the listener before this event fires, so identity
 * comparison cannot break the recursion: a reentrancy flag is used instead.
 * The disposer returned by the inner `on()` is returned to the caller, so the
 * caller's disposer still removes the wrapped hook.
 * @param state - profiler state.
 * @param isProfiled - predicate selecting profiled event names.
 * @param waterfall - event names whose trailing argument is `next`.
 * @returns teardown that removes the interceptor.
 */
function interceptFuture(state, isProfiled, waterfall) {
  const dispose = state.ctx.on('internal/listener', function (eventName, listener, options) {
    if (state.reentrant) return
    if (typeof eventName !== 'string' || !isProfiled(eventName)) return
    if (typeof listener !== 'function') return
    if (this?.fiber === state.ctx.fiber || this?.fiber?.name === name) return
    const wrapped = makeWrapper(state, this, eventName, listener, waterfall)
    state.reentrant = true
    try {
      return this.on(eventName, wrapped, options)
    } finally {
      state.reentrant = false
    }
  }, { prepend: true, global: true })
  return typeof dispose === 'function' ? dispose : () => {}
}

/**
 * Time one listener invocation.
 *
 * For waterfall events the trailing `next` is wrapped so exclusive time is the
 * listener body minus downstream work; inclusive time is the whole body.
 * @param state - profiler state.
 * @param listenerCtx - context that owns the listener (carries the plugin name).
 * @param eventName - bus event name.
 * @param listener - original callback.
 * @param waterfall - event names whose trailing argument is `next`.
 * @returns the stored wrapper.
 */
function makeWrapper(state, listenerCtx, eventName, listener, waterfall) {
  const plugin = listenerCtx?.fiber?.name ?? '(root)'
  const fnName = functionName(listener)
  const isWaterfall = waterfall.has(eventName)

  const wrapped = function profiledListener(...args) {
    let nextMs = 0
    if (isWaterfall) {
      const next = args[args.length - 1]
      if (typeof next === 'function') {
        args[args.length - 1] = function profiledNext(...nextArgs) {
          const started = performance.now()
          const finish = () => { nextMs += performance.now() - started }
          try {
            const result = next.apply(this, nextArgs)
            if (isThenable(result)) return Promise.resolve(result).finally(finish)
            finish()
            return result
          } catch (error) {
            finish()
            throw error
          }
        }
      }
    }

    const context = extractContext(state, eventName, args)
    const started = performance.now()
    const finish = () => {
      record(state, 'hook', plugin, eventName, fnName, performance.now() - started, nextMs, context)
    }
    try {
      const result = listener.apply(this, args)
      if (isThenable(result)) return Promise.resolve(result).finally(finish)
      finish()
      return result
    } catch (error) {
      finish()
      throw error
    }
  }
  defineMarker(wrapped, HOOK_MARK, { original: listener, state })
  return wrapped
}

/**
 * Restore every wrapped callback to the function it wrapped.
 *
 * Post-mount registrations are stored behind Cordis' reflect `Proxy`, so the
 * marker is read through the proxy; the proxy itself is a valid restored
 * callback and keeps its argument/`this` tracing.
 * @param state - profiler state.
 * @param events - process-wide event bus.
 */
function unwrapAll(state, events) {
  const hooksByEvent = events?._hooks
  if (hooksByEvent === null || typeof hooksByEvent !== 'object') return
  for (const eventName of Object.keys(hooksByEvent)) {
    const hooks = hooksByEvent[eventName]
    if (!Array.isArray(hooks)) continue
    for (const hook of hooks) {
      if (hook === null || typeof hook !== 'object' || typeof hook.callback !== 'function') continue
      const original = unwrapHook(hook.callback, state)
      if (original !== hook.callback) hook.callback = original
    }
  }
}

/**
 * Follow wrapper markers back to the original callback.
 *
 * Wrappers from this mount are always unwrapped; wrappers left by a closed
 * earlier mount are unwrapped too, so remounting never double-wraps. A wrapper
 * owned by some other live profiler is left alone.
 * @param callback - stored callback, possibly a wrapper or a proxy around one.
 * @param state - current profiler state.
 * @returns the underlying callback.
 */
function unwrapHook(callback, state) {
  let current = callback
  for (let depth = 0; depth < 16; depth += 1) {
    if (typeof current !== 'function') return current
    const marker = current[HOOK_MARK]
    if (marker === undefined || marker === null) return current
    if (marker.state !== state && marker.state?.closed !== true) return current
    current = marker.original
  }
  return current
}

/**
 * Track the latest turn/step for each agent id, independent of whether another
 * plugin happens to listen to `agent/pre-step`. `ToolExecution` does not carry
 * turn/step, so samples for tool calls and other events read this map.
 * @param state - profiler state.
 * @returns teardown for the tracking listeners.
 */
function trackAgentSteps(state) {
  const stops = []
  const forget = (id) => {
    if (typeof id === 'string' && id.length > 0) state.stepByAgent.delete(id)
  }
  try {
    stops.push(state.ctx.on('agent/pre-step', (payload, next) => {
      const agent = readAgent(payload?.agent ?? payload)
      if (agent !== undefined) rememberStep(state, agent.id, payload?.turn, payload?.step)
      // `agent/pre-step` is a waterfall: not calling next() would veto the step.
      return typeof next === 'function' ? next() : undefined
    }, { global: true }))
    stops.push(state.ctx.on('agent/disposed', (payload) => {
      forget(payload?.agent?.id ?? payload?.id)
    }, { global: true }))
    stops.push(state.ctx.on('session/disposed', (session) => {
      forget(session?.id)
    }, { global: true }))
  } catch (error) {
    state.ctx.logger?.warn?.(`[perf-profiler] step tracking unavailable: ${String(error)}`)
  }
  return () => {
    for (const stop of stops.splice(0)) {
      try {
        if (typeof stop === 'function') stop()
      } catch {
        // Teardown is best effort; the owner fiber removes leftovers.
      }
    }
  }
}

/**
 * Run `setup` now when `serviceName` is already available, otherwise wait for
 * the Cordis injection to provide it (and re-run if it is replaced).
 * @param state - profiler state.
 * @param serviceName - service name to resolve through `ctx.get`.
 * @param setup - callback receiving the service proxy bound to this plugin's context.
 * @returns teardown for the injection fiber, if one was created.
 */
function whenService(state, serviceName, setup) {
  const ctx = state.ctx
  const run = () => {
    if (state.closed) return
    const service = typeof ctx.get === 'function' ? ctx.get(serviceName) : ctx[serviceName]
    if (service === undefined || service === null) return
    try {
      setup(service)
    } catch (error) {
      ctx.logger?.warn?.(`[perf-profiler] ${serviceName} setup failed: ${String(error)}`)
    }
  }
  const available = typeof ctx.get === 'function' ? ctx.get(serviceName) : undefined
  if (available !== undefined && available !== null) {
    run()
    return () => {}
  }
  if (typeof ctx.inject !== 'function') return () => {}
  let fiber
  try {
    fiber = ctx.inject([serviceName], run)
  } catch (error) {
    ctx.logger?.warn?.(`[perf-profiler] cannot wait for ${serviceName}: ${String(error)}`)
    return () => {}
  }
  return () => {
    try {
      void fiber?.dispose?.()
    } catch {
      // The parent fiber disposes the injection fiber as well.
    }
  }
}

/**
 * Patch one tools service: learn ownership at registration time, wrap tool
 * bodies, rescan when the visible tool set changes, and register the two
 * model-facing tools.
 * @param state - profiler state.
 * @param tools - tools service proxy bound to this plugin's context.
 */
function installTools(state, tools) {
  const target = serviceTarget(tools)
  if (target === undefined || target === null) return
  if (state.toolTargets.has(target)) return
  state.toolTargets.add(target)

  patchToolRegistry(state, tools, target)
  scanTools(state, tools)
  try {
    const stop = state.ctx.on('tools/change', () => scanTools(state, tools))
    state.toolChangeStops.push(stop)
  } catch (error) {
    state.ctx.logger?.warn?.(`[perf-profiler] cannot watch tools/change: ${String(error)}`)
  }
  try {
    registerModelTools(state, tools)
  } catch (error) {
    state.ctx.logger?.warn?.(`[perf-profiler] cannot register model tools: ${String(error)}`)
  }
}

/**
 * Learn tool ownership and wrap bodies registered after this patch.
 *
 * `ToolDefinition` has no owner field, but inside a service method `this.ctx`
 * is the caller's context, so `this.ctx.fiber.name` identifies the registering
 * plugin. The definition's `execute` is wrapped in place before registration,
 * preserving definition identity for the tool pipeline's captured-definition
 * check.
 * @param state - profiler state.
 * @param tools - tools service proxy (unused directly; kept for symmetry).
 * @param target - underlying service object to patch.
 */
function patchToolRegistry(state, tools, target) {
  const original = target.register
  if (typeof original !== 'function') return
  if (original[REGISTER_MARK] === state) return
  const hadOwn = Object.prototype.hasOwnProperty.call(target, 'register')

  const patched = function (definition, ...rest) {
    const toolName = typeof definition?.name === 'string' ? definition.name : undefined
    const fiber = this?.ctx?.fiber
    const selfCall = fiber === state.ctx.fiber || fiber?.name === name
    const owner = fiber?.name
    if (toolName !== undefined) {
      state.toolNames.add(toolName)
      if (selfCall) {
        state.selfTools.add(toolName)
        if (definition !== null && typeof definition === 'object') state.selfDefinitions.add(definition)
      } else {
        if (definition !== null && typeof definition === 'object' && typeof owner === 'string') {
          state.definitionOwners.set(definition, owner)
        }
        ensureTimedDefinition(state, definition)
      }
    }
    const result = original.call(this, definition, ...rest)
    if (toolName !== undefined && typeof owner === 'string' && !selfCall) {
      state.toolOwners.set(toolName, owner)
    }
    return result
  }
  defineMarker(patched, REGISTER_MARK, state)
  try {
    target.register = patched
  } catch (error) {
    state.ctx.logger?.warn?.(`[perf-profiler] cannot patch tools.register: ${String(error)}`)
    return
  }
  state.restores.push(() => {
    if (target.register !== patched) return
    if (hadOwn) target.register = original
    else delete target.register
  })
}

/**
 * Wrap every currently visible tool definition that is not wrapped yet.
 * @param state - profiler state.
 * @param tools - tools service proxy.
 */
function scanTools(state, tools) {
  if (state.closed) return
  let definitions
  try {
    definitions = tools.getAll?.()
  } catch {
    // No root tool registry yet (or an inclusion cycle): retry on tools/change.
    return
  }
  if (!Array.isArray(definitions)) return
  for (const definition of definitions) ensureTimedDefinition(state, definition)
}

/**
 * Return a timed `execute` for one tool definition, installed in place.
 *
 * The wrapper is installed once per definition and marked; a stale wrapper
 * from an earlier mount is unwrapped first. Definitions that cannot be
 * modified (frozen objects) are left untimed with a one-time warning.
 * @param state - profiler state.
 * @param definition - tool definition discovered by registration or scan.
 * @returns whether this call installed a wrapper.
 */
function ensureTimedDefinition(state, definition) {
  if (definition === null || typeof definition !== 'object') return false
  if (state.selfDefinitions.has(definition)) return false
  const toolName = typeof definition.name === 'string' && definition.name.length > 0 ? definition.name : undefined
  if (toolName === undefined || state.selfTools.has(toolName)) return false
  let execute = definition.execute
  if (typeof execute !== 'function') return false

  for (let depth = 0; depth < 16; depth += 1) {
    const marker = execute[TIMED_MARK]
    if (marker === undefined || marker === null) break
    if (marker.state === state) return false
    if (marker.state !== undefined && marker.state.closed !== true) return false
    execute = marker.original
    if (typeof execute !== 'function') return false
    try {
      definition.execute = execute
    } catch {
      return false
    }
  }

  const timed = async function timedExecute(args, exec) {
    const started = performance.now()
    try {
      return await execute.call(this, args, exec)
    } finally {
      const owner = resolveOwner(state, definition).owner
      const context = extractContext(state, 'tools/execute', [exec ?? {}])
      record(state, 'tool', owner, toolName, `execute:${toolName}`, performance.now() - started, 0, context)
    }
  }
  defineMarker(timed, TIMED_MARK, { original: execute, state })
  try {
    definition.execute = timed
    state.timedDefinitions.set(definition, { original: execute, wrapped: timed })
    return true
  } catch (error) {
    if (!state.untimedWarned.has(toolName)) {
      state.untimedWarned.add(toolName)
      state.ctx.logger?.warn?.(`[perf-profiler] cannot time tool "${toolName}": ${String(error)}`)
    }
    return false
  }
}

/**
 * Restore wrapped tool bodies to their original `execute` functions.
 * @param state - profiler state.
 */
function restoreTimedDefinitions(state) {
  for (const [definition, entry] of state.timedDefinitions) {
    try {
      if (definition.execute === entry.wrapped) definition.execute = entry.original
    } catch {
      // A frozen definition cannot be restored; its wrapper is already closed.
    }
  }
  state.timedDefinitions.clear()
}

/**
 * Restore patched `tools.register` methods.
 * @param state - profiler state.
 */
function restoreToolPatches(state) {
  for (const stop of state.toolChangeStops.splice(0)) {
    try {
      if (typeof stop === 'function') stop()
    } catch {
      // The owner fiber removes the effect as well.
    }
  }
  for (const restore of state.restores.splice(0).reverse()) {
    try {
      restore()
    } catch (error) {
      state.ctx.logger?.warn?.(`[perf-profiler] tool restore failed: ${String(error)}`)
    }
  }
}

/* ----------------------------------------------------------------- plumbing */

/**
 * Resolve the underlying object behind a Cordis traceable proxy.
 * @param value - service proxy or plain object.
 * @returns the object to patch.
 */
function serviceTarget(value) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value
  try {
    const target = value[CORDIS_ORIGINAL]
    if (target !== null && (typeof target === 'object' || typeof target === 'function')) return target
  } catch {
    // Not a traceable proxy; patch the value itself.
  }
  return value
}

/**
 * Resolve a tool's owner from definition identity, then configured name map.
 * @param state - profiler state.
 * @param definition - tool definition or `{ name }`.
 * @returns `{ owner, source }`.
 */
function resolveOwner(state, definition) {
  const toolName = typeof definition?.name === 'string' ? definition.name : undefined
  if (toolName !== undefined && state.selfTools.has(toolName)) return { owner: name, source: 'self' }
  if (definition !== null && typeof definition === 'object') {
    let current = definition
    for (let depth = 0; depth < 16 && current !== null && typeof current === 'object'; depth += 1) {
      const owner = state.definitionOwners.get(current)
      if (typeof owner === 'string') return { owner, source: 'registered' }
      current = current.origin
    }
  }
  if (toolName !== undefined) {
    const configured = state.configuredOwners.get(toolName)
    if (typeof configured === 'string') return { owner: configured, source: 'config' }
    const mapped = state.toolOwners.get(toolName)
    if (typeof mapped === 'string') return { owner: mapped, source: 'registered' }
  }
  return { owner: UNKNOWN_OWNER, source: 'unknown' }
}

/**
 * Describe visible tools with their owners for status diagnostics.
 * @param state - profiler state.
 * @returns `{ name, owner }` rows sorted by name.
 */
function describeTools(state) {
  let definitions
  try {
    const tools = state.ctx.get?.('tools')
    definitions = tools?.getAll?.()
  } catch {
    definitions = undefined
  }
  if (Array.isArray(definitions) && definitions.length > 0) {
    return definitions
      .filter((definition) => definition !== null && typeof definition === 'object' && typeof definition.name === 'string')
      .map((definition) => ({ name: definition.name, owner: resolveOwner(state, definition).owner }))
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  }
  return [...state.toolNames]
    .sort()
    .map((toolName) => ({ name: toolName, owner: resolveOwner(state, { name: toolName }).owner }))
}

/* ------------------------------------------------------------------- record */

/**
 * Accumulate one sample, keep it in the ring, and queue it for the log.
 * @param state - profiler state.
 * @param kind - `hook` or `tool`.
 * @param plugin - owning plugin display name.
 * @param target - event name or tool name.
 * @param fnName - listener function name, or the call label for tools.
 * @param inclusiveMs - full wall time.
 * @param nextMs - time spent downstream (waterfall only).
 * @param context - correlation ids for this invocation.
 */
function record(state, kind, plugin, target, fnName, inclusiveMs, nextMs, context) {
  if (state.closed) return
  const settings = state.settings
  const exclusiveMs = Math.max(0, inclusiveMs - nextMs)

  state.counters.samples += 1
  if (settings.sampleRate < 1 && Math.random() >= settings.sampleRate) return

  const key = `${kind}\u0000${plugin}\u0000${target}\u0000${fnName}`
  let row = state.rows.get(key)
  if (row === undefined) {
    row = new Row()
    state.rows.set(key, row)
  }
  row.add(inclusiveMs, exclusiveMs)

  const sample = { ts: Date.now(), kind, plugin, target, fn: fnName, inclusiveMs, exclusiveMs, ...context }
  pushRing(state, sample)

  if (settings.log && inclusiveMs >= settings.logMinMs) enqueueLog(state, sample)

  if (exclusiveMs >= settings.slowMs) {
    state.counters.warnings += 1
    console.warn(
      `[perf-profiler] slow ${kind}: ${plugin} · ${target}${fnName === target ? '' : ` · ${fnName}`}`
      + ` ${exclusiveMs.toFixed(1)}ms (inclusive ${inclusiveMs.toFixed(1)}ms)`,
    )
  }
}

/**
 * Store a sample in the bounded recent-sample ring.
 * @param state - profiler state.
 * @param sample - one timing sample.
 */
function pushRing(state, sample) {
  const size = state.settings.ringSize
  if (state.ring.length < size) {
    state.ring.push(sample)
    return
  }
  state.ring[state.ringStart] = sample
  state.ringStart = (state.ringStart + 1) % size
}

/**
 * Return the ring's samples oldest first.
 * @param state - profiler state.
 * @returns chronological samples.
 */
function orderedRing(state) {
  const size = state.settings.ringSize
  if (state.ring.length < size || state.ringStart === 0) return state.ring
  return [...state.ring.slice(state.ringStart), ...state.ring.slice(0, state.ringStart)]
}

/**
 * Pull correlation ids out of whatever payload an event carries: `callId` and
 * `agent` (with `turn`/`step` remembered from agent events), plus a session id
 * fallback when no agent is present. Multiple arguments are scanned because
 * some events (for example `fs/*`) carry the tool execution in a later slot.
 * @param state - profiler state.
 * @param eventName - bus event name.
 * @param args - listener arguments.
 * @returns correlation ids, missing values as `-`.
 */
function extractContext(state, eventName, args) {
  const context = { session: MISSING, agent: MISSING, turn: MISSING, step: MISSING, callId: MISSING }
  let callId
  let agentId
  let sessionId
  let agentArg

  for (const arg of args) {
    if (arg === null || typeof arg !== 'object') continue
    if (callId === undefined && arg.callId !== undefined && arg.callId !== null) callId = arg.callId
    if (agentId === undefined) {
      let candidate = arg.agent
      if (candidate === undefined && (eventName.startsWith('agent/') || eventName === 'approval/request')) candidate = arg
      const info = readAgent(candidate)
      if (info !== undefined) {
        agentId = info.id
        agentArg = arg
      }
    }
    if (sessionId === undefined) {
      if (typeof arg.sessionId === 'string') sessionId = arg.sessionId
      else if (typeof arg.session?.id === 'string') sessionId = arg.session.id
    }
  }

  if (agentArg !== undefined && agentId !== undefined) rememberStep(state, agentId, agentArg.turn, agentArg.step)
  if (agentId !== undefined) {
    context.agent = agentId
    context.session = agentId
    const step = state.stepByAgent.get(agentId)
    if (step !== undefined) {
      context.turn = String(step.turn)
      context.step = String(step.step)
    }
  } else if (sessionId !== undefined) {
    context.session = sessionId
  }
  if (callId !== undefined) context.callId = String(callId)
  return context
}

/**
 * Extract a stable id from an agent-like value.
 * @param value - candidate agent or payload.
 * @returns `{ id }`, or undefined when the value is not agent-shaped.
 */
function readAgent(value) {
  if (value === null || typeof value !== 'object') return undefined
  const id = value.id ?? value.sessionId ?? value.agentId
  if (id === undefined || id === null) return undefined
  const text = String(id)
  return text.length > 0 ? { id: text } : undefined
}

/**
 * Remember the latest turn/step observed for an agent.
 * @param state - profiler state.
 * @param agentId - agent/session id.
 * @param turn - turn number, when known.
 * @param step - step number, when known.
 */
function rememberStep(state, agentId, turn, step) {
  if (typeof agentId !== 'string' || agentId.length === 0) return
  const previous = state.stepByAgent.get(agentId)
  const nextTurn = Number.isFinite(turn) ? turn : previous?.turn
  const nextStep = Number.isFinite(step) ? step : previous?.step
  if (nextTurn === undefined || nextStep === undefined) return
  if (previous !== undefined && previous.turn === nextTurn && previous.step === nextStep) return
  state.stepByAgent.set(agentId, { turn: nextTurn, step: nextStep })
}

/* ---------------------------------------------------------------------- log */

/**
 * Prepare the append-only JSONL sink.
 *
 * The directory is created asynchronously; `flushLog` awaits this promise so
 * samples recorded before the directory exists still reach disk.
 * @param state - profiler state.
 */
function installLog(state) {
  if (!state.settings.log) return
  const base = resolve(expandHomePath(state.settings.logDir ?? join(resolveDshHome(), 'logs', 'dsh-perf-profiler')))
  state.logBase = base
  state.logReady = mkdir(base, { recursive: true }).then(
    () => {
      if (state.logFailed) return false
      state.ctx.logger?.info?.(`[perf-profiler] appending samples to ${logPathFor(state, Date.now()) ?? base}`)
      return true
    },
    (error) => {
      state.logFailed = true
      state.ctx.logger?.warn?.(`[perf-profiler] cannot create ${base}: ${String(error)}`)
      return false
    },
  )
}

/**
 * Path of the JSONL file for one sample timestamp (UTC day).
 * @param state - profiler state.
 * @param ts - epoch milliseconds.
 * @returns the file path, or undefined when logging is off or failed.
 */
function logPathFor(state, ts) {
  if (!state.settings.log || state.logBase === undefined || state.logFailed) return undefined
  return join(state.logBase, `perf-${utcDay(ts)}.jsonl`)
}

/**
 * @param ts - epoch milliseconds.
 * @returns `YYYY-MM-DD` in UTC.
 */
function utcDay(ts) {
  const date = new Date(ts)
  const safe = Number.isFinite(date.getTime()) ? date : new Date()
  return safe.toISOString().slice(0, 10)
}

/**
 * Queue one sample for the background writer.
 * @param state - profiler state.
 * @param sample - one timing sample.
 */
function enqueueLog(state, sample) {
  if (state.pending.length >= MAX_PENDING_SAMPLES) {
    state.counters.dropped += 1
    return
  }
  state.pending.push(sample)
  if (state.flushScheduled) return
  state.flushScheduled = true
  const timer = setTimeout(() => {
    state.flushScheduled = false
    state.flushTimer = undefined
    void flushLog(state, false).catch((error) => {
      state.ctx.logger?.warn?.(`[perf-profiler] log flush failed: ${String(error)}`)
    })
  }, FLUSH_DELAY_MS)
  timer.unref?.()
  state.flushTimer = timer
}

/**
 * Cancel a pending debounce timer (teardown drains explicitly instead).
 * @param state - profiler state.
 */
function stopLogTimer(state) {
  if (state.flushTimer === undefined) return
  clearTimeout(state.flushTimer)
  state.flushTimer = undefined
  state.flushScheduled = false
}

/**
 * Write queued samples, optionally awaiting the result.
 *
 * Writes are serialized through a promise chain so concurrent timer flushes
 * cannot reorder lines. With `drain`, the loop keeps emptying the queue until
 * every queued sample has been written (or dropped).
 * @param state - profiler state.
 * @param drain - whether to keep writing until the queue is empty.
 * @returns a promise settling after this flush.
 */
function flushLog(state, drain = false) {
  if (!state.settings.log) {
    if (drain) state.pending.length = 0
    return Promise.resolve()
  }
  const run = () => drainLog(state, drain)
  state.flushChain = state.flushChain.then(run, run)
  return state.flushChain
}

/**
 * One serialized drain pass.
 * @param state - profiler state.
 * @param drain - whether to loop until the queue is empty.
 */
async function drainLog(state, drain) {
  if (state.pending.length === 0) {
    if (drain && state.logReady !== undefined) await state.logReady
    return
  }
  const ready = state.logReady === undefined ? false : await state.logReady
  if (!ready) {
    const count = state.pending.length
    state.pending.length = 0
    state.counters.dropped += count
    return
  }
  while (state.pending.length > 0) {
    const batch = state.pending.splice(0, state.pending.length)
    await appendBatch(state, batch)
    if (!drain) break
  }
}

/**
 * Append one batch, grouped by the UTC day of its samples.
 * @param state - profiler state.
 * @param batch - samples taken from the pending queue.
 */
async function appendBatch(state, batch) {
  const groups = new Map()
  for (const sample of batch) {
    const path = logPathFor(state, sample.ts)
    if (path === undefined) {
      state.counters.dropped += 1
      continue
    }
    let list = groups.get(path)
    if (list === undefined) {
      list = []
      groups.set(path, list)
    }
    list.push(sample)
  }
  for (const [path, list] of groups) {
    const text = `${list.map((sample) => JSON.stringify(sample)).join('\n')}\n`
    try {
      await appendFile(path, text, UTF8)
      state.counters.logged += list.length
    } catch (error) {
      state.counters.dropped += list.length
      if (!state.logWriteWarned) {
        state.logWriteWarned = true
        state.ctx.logger?.warn?.(`[perf-profiler] log write failed: ${String(error)}`)
      }
    }
  }
}

/* ------------------------------------------------------------------ surfaces */

/**
 * Build a model-facing tool definition without importing `@deepseek-ai/dsh-tools`.
 * @param toolName - tool name.
 * @param parameters - JSON Schema object for the arguments.
 * @param description - model-facing description.
 * @param run - implementation returning the text result.
 * @returns a plain tool definition accepted by `tools.register`.
 */
function toolDefinition(toolName, parameters, description, run) {
  return {
    name: toolName,
    description,
    host: 'independent',
    parameters,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args) {
      return run(args ?? {})
    },
  }
}

const REPORT_PARAMETERS = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['all', 'hook', 'tool'], description: 'Which samples to include.' },
    top: { type: 'number', description: 'Rows to show, default 20.' },
    reset: { type: 'boolean', description: 'Clear counters after formatting.' },
  },
}

const REPORT_DESCRIPTION = 'Show accumulated plugin/hook/tool execution time grouped by plugin, hook point, and tool.'

const TAIL_PARAMETERS = {
  type: 'object',
  properties: {
    limit: { type: 'number', description: 'Samples to show, default 20.' },
    kind: { type: 'string', enum: ['all', 'hook', 'tool'], description: 'Filter by kind.' },
    minMs: { type: 'number', description: 'Only samples at or above this inclusive duration.' },
    plugin: { type: 'string', description: 'Only samples from this plugin.' },
  },
}

const TAIL_DESCRIPTION = 'Show the most recent individual hook/tool samples with session, turn, step, and callId.'

/**
 * Register the model-facing `perf_report` and `perf_tail` tools.
 * @param state - profiler state.
 * @param tools - tools service proxy bound to this plugin's context.
 */
function registerModelTools(state, tools) {
  tools.register(toolDefinition('perf_report', REPORT_PARAMETERS, REPORT_DESCRIPTION, (args) => report(state, args)))
  tools.register(toolDefinition('perf_tail', TAIL_PARAMETERS, TAIL_DESCRIPTION, (args) => tail(state, args)))
}

/**
 * Register the `/perf` slash command.
 * @param state - profiler state.
 * @param commands - commands service proxy bound to this plugin's context.
 */
function installCommands(state, commands) {
  const target = serviceTarget(commands)
  if (target === undefined || target === null) return
  if (state.commandTargets.has(target)) return
  state.commandTargets.add(target)
  commands.register({
    name: 'perf',
    description: 'Show plugin/hook/tool timing. Usage: /perf [report|tail [n]|reset|status]',
    input: { hint: '[report|tail [n]|reset|status]' },
    handler: ({ rawInput }) => {
      const raw = String(rawInput ?? '').trim()
      const parts = raw.length === 0 ? [] : raw.split(/\s+/)
      const verb = parts[0] ?? 'report'
      if (verb === 'reset') {
        resetStats(state)
        return { kind: 'success', text: 'perf-profiler: counters cleared' }
      }
      if (verb === 'status') return { kind: 'success', text: statusText(state) }
      if (verb === 'tail') {
        return { kind: 'success', text: tail(state, { limit: positiveInteger(parts[1], 20) }) }
      }
      return { kind: 'success', text: report(state, {}) }
    },
  })
}

/* ------------------------------------------------------------------- reports */

/**
 * Format aggregated timings.
 * @param state - profiler state.
 * @param args - `kind`, `top`, `reset`.
 * @returns the report text.
 */
function report(state, args = {}) {
  const kind = args.kind === 'hook' || args.kind === 'tool' ? args.kind : 'all'
  const top = positiveInteger(args.top, 20)
  const rows = []
  for (const [key, row] of state.rows) {
    const [rowKind, plugin, target, fnName] = key.split('\u0000')
    if (kind !== 'all' && rowKind !== kind) continue
    rows.push({ key, kind: rowKind, plugin, target, fnName, row })
  }
  rows.sort((left, right) => right.row.exclusiveMs - left.row.exclusiveMs)

  const shown = rows.slice(0, top)
  const durations = ringDurationsByKey(state)
  const logPath = state.settings.log ? logPathFor(state, Date.now()) : undefined
  const lines = [
    `perf-profiler · samples=${state.counters.samples} logged=${state.counters.logged}`
    + ` dropped=${state.counters.dropped} warnings=${state.counters.warnings}`,
  ]
  if (logPath !== undefined) lines.push(`log: ${logPath}`)
  lines.push('')

  if (shown.length === 0) {
    lines.push('no samples yet')
  } else {
    const header = ['kind', 'plugin', 'hook/tool', 'fn', 'n', 'total', 'avg', 'p95', 'max']
    const body = shown.map((entry) => {
      const p95 = percentileOf(durations.get(entry.key), 0.95)
      return [
        entry.kind,
        clip(entry.plugin, 22),
        clip(entry.target, 26),
        clip(entry.fnName === entry.target ? '' : entry.fnName, 22),
        String(entry.row.count),
        ms(entry.row.exclusiveMs),
        ms(entry.row.exclusiveMs / entry.row.count),
        p95 === undefined ? MISSING : ms(p95),
        ms(entry.row.maxExclusiveMs),
      ]
    })
    lines.push(formatTable(header, body))
    const rest = rows.length - shown.length
    if (rest > 0) lines.push(`… ${rest} more rows — raise \`top\` to see them`)
  }

  if (args.reset === true) resetStats(state)
  return lines.join('\n')
}

/**
 * Index the recent ring by aggregate key for per-row p95 estimates.
 * @param state - profiler state.
 * @returns map of key → sorted exclusive durations.
 */
function ringDurationsByKey(state) {
  const map = new Map()
  for (const sample of state.ring) {
    const key = `${sample.kind}\u0000${sample.plugin}\u0000${sample.target}\u0000${sample.fn}`
    let list = map.get(key)
    if (list === undefined) {
      list = []
      map.set(key, list)
    }
    list.push(sample.exclusiveMs)
  }
  for (const list of map.values()) list.sort((left, right) => left - right)
  return map
}

/**
 * Nearest-rank percentile of a sorted duration list.
 * @param values - sorted durations, or undefined.
 * @param fraction - 0..1.
 * @returns the percentile duration, or undefined when there are no samples.
 */
function percentileOf(values, fraction) {
  if (values === undefined || values.length === 0) return undefined
  const index = Math.min(values.length - 1, Math.max(0, Math.ceil(fraction * values.length) - 1))
  return values[index]
}

/**
 * Format the most recent individual samples.
 * @param state - profiler state.
 * @param args - `limit`, `kind`, `minMs`, `plugin`.
 * @returns the report text.
 */
function tail(state, args = {}) {
  const limit = positiveInteger(args.limit, 20)
  const kind = args.kind === 'hook' || args.kind === 'tool' ? args.kind : 'all'
  const minMsValue = Number(args.minMs)
  const minMs = Number.isFinite(minMsValue) ? Math.max(0, minMsValue) : 0
  const plugin = typeof args.plugin === 'string' && args.plugin.length > 0 ? args.plugin : undefined

  const selected = orderedRing(state)
    .filter((sample) => (kind === 'all' || sample.kind === kind)
      && sample.inclusiveMs >= minMs
      && (plugin === undefined || sample.plugin === plugin))
    .slice(-limit)

  if (selected.length === 0) return 'no matching samples in the recent ring'
  const header = ['time', 'kind', 'plugin', 'hook/tool', 'excl', 'incl', 'turn', 'step', 'callId']
  const body = selected.map((sample) => [
    new Date(sample.ts).toISOString().slice(11, 23),
    sample.kind,
    clip(sample.plugin, 20),
    clip(sample.target, 24),
    ms(sample.exclusiveMs),
    ms(sample.inclusiveMs),
    sample.turn,
    sample.step,
    clip(sample.callId, 16),
  ])
  return formatTable(header, body)
}

/**
 * Short status report, including unknown tool owners for `toolOwners` hints.
 * @param state - profiler state.
 * @returns the status text.
 */
function statusText(state) {
  const settings = state.settings
  const logPath = logPathFor(state, Date.now())
  const events = settings.includeAllEvents
    ? '(all non-internal)'
    : [...new Set([...DEFAULT_EVENTS, ...settings.events])].join(', ')
  const lines = [
    `enabled: ${settings.enabled}`,
    `events: ${events}`,
    `log: ${logPath ?? '(disabled)'} (min ${settings.logMinMs}ms)`,
    `slowMs: ${settings.slowMs}`,
    `ring: ${state.ring.length}/${settings.ringSize}`,
    `rows: ${state.rows.size}`,
    `tool owners known: ${state.toolOwners.size}`,
    `samples: ${state.counters.samples}`,
  ]
  const unknown = describeTools(state).filter((entry) => entry.owner === UNKNOWN_OWNER).map((entry) => entry.name)
  if (unknown.length > 0) {
    const shown = unknown.slice(0, 30)
    const suffix = unknown.length > shown.length ? ` (+${unknown.length - shown.length} more)` : ''
    lines.push(`unknown tool owners: ${shown.join(', ')}${suffix}`)
  }
  return lines.join('\n')
}

/**
 * Clear aggregates, ring, and counters.
 * @param state - profiler state.
 */
function resetStats(state) {
  state.rows.clear()
  state.ring.length = 0
  state.ringStart = 0
  state.counters = { samples: 0, logged: 0, dropped: 0, warnings: 0 }
}

/* -------------------------------------------------------------------- utils */

/**
 * Read DSH_HOME the way the harness resolves it.
 * @returns absolute home directory.
 */
function resolveDshHome() {
  const fromEnv = process.env.DSH_HOME
  if (fromEnv !== undefined && fromEnv.trim().length > 0) return resolve(expandHomePath(fromEnv.trim()))
  return join(homedir(), '.dsh')
}

/**
 * Expand a leading `~` the way the harness home-path resolver does.
 * @param value - configured or environment path.
 * @returns the path with `~` expanded.
 */
function expandHomePath(value) {
  if (value === '~') return homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2))
  return value
}

/**
 * @param value - candidate.
 * @returns whether the value behaves like a promise.
 */
function isThenable(value) {
  return value !== null && typeof value === 'object' && typeof value.then === 'function'
}

/**
 * @param listener - callback.
 * @returns its name, or a compact source excerpt.
 */
function functionName(listener) {
  let declared
  try {
    declared = listener.name
  } catch {
    declared = undefined
  }
  if (typeof declared === 'string' && declared.length > 0) return declared
  let source = ''
  try {
    source = Function.prototype.toString.call(listener).replace(/\s+/g, ' ').trim()
  } catch {
    source = ''
  }
  if (source.length === 0 || source.includes('[native code]')) return '(anonymous)'
  return source.slice(0, 40)
}

/**
 * @param value - duration in ms.
 * @returns fixed-width rendering.
 */
function ms(value) {
  if (!Number.isFinite(value)) return MISSING
  if (value >= 1000) return `${(value / 1000).toFixed(2)}s`
  return `${value.toFixed(2)}ms`
}

/**
 * @param text - input.
 * @param width - maximum length.
 * @returns possibly-truncated text.
 */
function clip(text, width) {
  const value = String(text ?? '')
  return value.length <= width ? value : `${value.slice(0, width - 1)}…`
}

/**
 * Parse a positive integer, falling back on missing/non-numeric input.
 * @param value - candidate value (number or string).
 * @param fallback - value used when parsing fails.
 * @returns a positive integer.
 */
function positiveInteger(value, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(1, Math.floor(number))
}

/**
 * Attach a non-enumerable marker (readable through Cordis reflect proxies).
 * @param target - object or function to mark.
 * @param key - symbol key.
 * @param value - marker payload.
 */
function defineMarker(target, key, value) {
  try {
    Object.defineProperty(target, key, { value, enumerable: false, configurable: true, writable: false })
  } catch {
    try {
      target[key] = value
    } catch {
      // Marker is diagnostic only; wrapping still works without it.
    }
  }
}

/**
 * Render a left-aligned text table.
 * @param header - column titles.
 * @param body - rows of cells.
 * @returns the table text.
 */
function formatTable(header, body) {
  const widths = header.map((title, column) => body.reduce(
    (width, row) => Math.max(width, String(row[column] ?? '').length),
    title.length,
  ))
  const line = (cells) => cells
    .map((cell, column) => String(cell ?? '').padEnd(widths[column]))
    .join('  ')
    .trimEnd()
  return [line(header), line(widths.map((width) => '-'.repeat(width))), ...body.map(line)].join('\n')
}
