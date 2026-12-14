/**
 * Hook profiling: wrapping listeners registered before/after mount, waterfall
 * inclusive vs exclusive time, async listeners, error propagation, listener
 * disposal, unload restoration, config event selection and correlation ids.
 */

import { suite, test } from '../lib/runner.mjs'
import { createHarness, parseReport, parseTail } from '../lib/harness.mjs'
import { deepEqual, equal, ok, rejects, throws } from '../lib/assert.mjs'

async function withHarness(options, fn) {
  const h = await createHarness(options)
  try {
    return await fn(h)
  } finally {
    await h.teardown()
  }
}

const tailRows = async (h, rawInput = 'tail 20') => parseTail(await h.perfText(rawInput)).rows
const reportOf = async (h) => parseReport(await h.perfText('report'))

suite('hook wrapping', () => {
  test('wraps a listener registered before mount and attributes the sample to its plugin', async () => {
    await withHarness({}, async (h) => {
      let calls = 0
      await h.registerPlugin('plugin-before', (c) => {
        c.on('tools/execute', function beforeHook(exec, next) {
          calls += 1
          h.advance(4)
          return next()
        })
      })
      const originalCallback = h.root.events._hooks['tools/execute'][0].callback

      await h.mountProfiler()

      const hooks = h.root.events._hooks['tools/execute']
      equal(hooks.length, 1, 'one stored hook after mount')
      equal(hooks[0].callback.name, 'profiledListener', 'stored callback should be the profiler wrapper')
      ok(hooks[0].callback !== originalCallback, 'stored callback should replace the original function')

      h.waterfall('tools/execute', { callId: 'c-1', agent: { id: 'agent-1' } }, () => undefined)
      equal(calls, 1, 'the original listener must still run exactly once')

      const rows = await tailRows(h)
      equal(rows.length, 1, 'one sample row')
      equal(rows[0].kind, 'hook', 'sample kind')
      equal(rows[0].plugin, 'plugin-before', 'sample plugin')
      equal(rows[0].target, 'tools/execute', 'sample target')
      equal(rows[0].excl, 4, 'exclusive ms')
      equal(rows[0].incl, 4, 'inclusive ms')
      equal(rows[0].callId, 'c-1', 'callId correlation')

      const report = await reportOf(h)
      equal(report.rows.length, 1, 'one aggregated row')
      equal(report.rows[0].plugin, 'plugin-before', 'report plugin')
      equal(report.rows[0].fn, 'beforeHook', 'report listener name')
      equal(report.rows[0].n, 1, 'report count')
      equal(report.rows[0].total, 4, 'report total exclusive ms')
    })
  })

  test('wraps a listener registered after mount and keeps pre-existing listeners working', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-before', (c) => {
        c.on('tools/execute', function beforeHook(exec, next) {
          h.advance(3)
          return next()
        })
      })
      await h.mountProfiler()
      await h.registerPlugin('plugin-after', (c) => {
        c.on('tools/execute', function afterHook(exec, next) {
          h.advance(5)
          return next()
        })
      })

      const hooks = h.root.events._hooks['tools/execute']
      equal(hooks.length, 2, 'both listeners stay registered')
      deepEqual(
        hooks.map((hook) => [hook.callback.name, hook.ctx.fiber.name]),
        [['profiledListener', 'plugin-before'], ['profiledListener', 'plugin-after']],
        'both stored callbacks are wrappers owned by their original plugin contexts',
      )

      h.waterfall('tools/execute', { callId: 'c-2' }, () => undefined)

      const rows = await tailRows(h)
      deepEqual(
        rows.map((row) => [row.plugin, row.target, row.excl, row.incl]),
        [
          ['plugin-after', 'tools/execute', 5, 5],
          ['plugin-before', 'tools/execute', 3, 8],
        ],
        'samples are recorded on completion (inner first); the outer listener includes the inner one',
      )
      equal(rows[0].callId, 'c-2', 'callId on inner listener')
      equal(rows[1].callId, 'c-2', 'callId on outer listener')
    })
  })

  test('waterfall exclusive time is the listener body and inclusive time includes next()', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-waterfall', (c) => {
        c.on('tools/execute', function shape(exec, next) {
          h.advance(5)
          const result = next()
          h.advance(2)
          return result
        })
      })
      await h.mountProfiler()

      const terminal = () => {
        h.advance(20)
        return 'terminal-result'
      }
      const result = h.waterfall('tools/execute', { callId: 'c-w' }, terminal)
      equal(result, 'terminal-result', 'waterfall return value passes through')

      const rows = await tailRows(h)
      equal(rows.length, 1, 'one sample row')
      equal(rows[0].excl, 7, 'exclusive = 5ms before next + 2ms after next')
      equal(rows[0].incl, 27, 'inclusive = 5ms + 20ms downstream + 2ms')
    })
  })

  test('passes the payload to the listener and returns the terminal value', async () => {
    await withHarness({}, async (h) => {
      const payload = { callId: 'c-fwd', agent: { id: 'a1' }, value: 20 }
      let seenPayload
      await h.registerPlugin('plugin-forward', (c) => {
        c.on('tools/execute', function forward(exec, next) {
          seenPayload = exec
          h.advance(2)
          return next()
        })
      })
      await h.mountProfiler()

      const result = h.waterfall('tools/execute', payload, () => {
        h.advance(10)
        return 'terminal-value'
      })
      equal(result, 'terminal-value', 'the terminal return value passes through the waterfall')
      equal(seenPayload, payload, 'listener receives the original payload object')

      const rows = await tailRows(h)
      equal(rows[0].excl, 2, 'exclusive ms')
      equal(rows[0].incl, 12, 'inclusive ms')
    })
  })

  test('measures async waterfall listeners after their promise settles', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-async', (c) => {
        c.on('tools/execute', async function asyncHook(exec, next) {
          await Promise.resolve()
          h.advance(5)
          const result = await next()
          await Promise.resolve()
          h.advance(2)
          return result
        })
      })
      await h.mountProfiler()

      const result = await h.waterfall('tools/execute', { callId: 'c-async' }, async () => {
        await Promise.resolve()
        h.advance(20)
        return 'async-ok'
      })
      equal(result, 'async-ok', 'async waterfall return value')

      const rows = await tailRows(h)
      equal(rows.length, 1, 'one sample row after settlement')
      equal(rows[0].excl, 7, 'exclusive ms')
      equal(rows[0].incl, 27, 'inclusive ms')
      equal(rows[0].callId, 'c-async', 'callId correlation')
    })
  })

  test('records a sample when a waterfall listener vetoes next()', async () => {
    await withHarness({}, async (h) => {
      let terminalRan = false
      await h.registerPlugin('plugin-veto', (c) => {
        c.on('tools/execute', function vetoHook(exec, next) {
          h.advance(3)
          return 'vetoed'
        })
      })
      await h.mountProfiler()

      const result = h.waterfall('tools/execute', { callId: 'c-veto' }, () => {
        terminalRan = true
        return 'terminal'
      })
      equal(result, 'vetoed', 'vetoed result is returned')
      equal(terminalRan, false, 'terminal next() must not run')

      const rows = await tailRows(h)
      equal(rows[0].excl, 3, 'exclusive ms')
      equal(rows[0].incl, 3, 'inclusive ms without downstream work')
    })
  })

  test('records a sample and rethrows when a synchronous listener throws', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-throw', (c) => {
        c.on('tools/execute', function failingHook(exec, next) {
          h.advance(4)
          throw new Error('boom-sync')
        })
      })
      await h.mountProfiler()

      const error = throws(
        () => h.waterfall('tools/execute', { callId: 'c-throw' }, () => undefined),
        /boom-sync/,
        'the listener error must propagate',
      )
      equal(error.message, 'boom-sync', 'original error object is rethrown')

      const rows = await tailRows(h)
      equal(rows.length, 1, 'sample recorded despite the throw')
      equal(rows[0].plugin, 'plugin-throw', 'sample plugin')
      equal(rows[0].excl, 4, 'exclusive ms')
      equal(rows[0].incl, 4, 'inclusive ms')
    })
  })

  test('records a sample and rejects when an async listener rejects', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-reject', (c) => {
        c.on('tools/execute', async function failingAsync(exec, next) {
          await Promise.resolve()
          h.advance(6)
          throw new Error('boom-async')
        })
      })
      await h.mountProfiler()

      await rejects(
        h.waterfall('tools/execute', { callId: 'c-reject' }, () => undefined),
        /boom-async/,
        'the listener rejection must propagate',
      )

      const rows = await tailRows(h)
      equal(rows.length, 1, 'sample recorded despite the rejection')
      equal(rows[0].plugin, 'plugin-reject', 'sample plugin')
      equal(rows[0].excl, 6, 'exclusive ms')
      equal(rows[0].incl, 6, 'inclusive ms')
    })
  })

  test('records emit-mode listeners with inclusive equal to exclusive', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-emit', (c) => {
        c.on('tools/result', function emitHook(exec, result) {
          h.advance(6)
        })
      })
      await h.mountProfiler()

      h.emit('tools/result', { callId: 'c-emit' }, { isError: false })

      const rows = await tailRows(h)
      equal(rows.length, 1, 'one sample row')
      equal(rows[0].kind, 'hook', 'kind')
      equal(rows[0].plugin, 'plugin-emit', 'plugin')
      equal(rows[0].target, 'tools/result', 'target')
      equal(rows[0].excl, 6, 'exclusive ms')
      equal(rows[0].incl, 6, 'inclusive ms')
      equal(rows[0].callId, 'c-emit', 'callId from the first payload')
    })
  })

  test('measures async listeners on non-waterfall events after settlement', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-serial', (c) => {
        c.on('custom/serial', async function serialHook(payload) {
          await Promise.resolve()
          h.advance(8)
          return 'bail-value'
        })
      })
      await h.mountProfiler({ log: false, events: ['custom/serial'], slowMs: 1000 })

      const value = await h.serial('custom/serial', { id: 's-1' })
      equal(value, 'bail-value', 'serial bail value passes through')

      const rows = await tailRows(h)
      equal(rows.length, 1, 'one sample row')
      equal(rows[0].plugin, 'plugin-serial', 'plugin')
      equal(rows[0].target, 'custom/serial', 'target')
      equal(rows[0].excl, 8, 'exclusive ms')
      equal(rows[0].incl, 8, 'inclusive ms')
    })
  })

  test('does not profile events outside the default list', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-custom', (c) => {
        c.on('custom/thing', function customHook() {
          h.advance(5)
        })
      })
      const before = h.root.events._hooks['custom/thing'][0].callback

      await h.mountProfiler()

      equal(h.root.events._hooks['custom/thing'][0].callback, before, 'unlisted event listener stays untouched')
      h.emit('custom/thing', { id: 'x' })
      const tail = parseTail(await h.perfText('tail 10'))
      equal(tail.rows.length, 0, 'no samples for an unlisted event')
      ok(tail.noMatches, 'tail reports no matching samples')
    })
  })

  test('profiles extra events from config.events in addition to the defaults', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-custom', (c) => {
        c.on('custom/thing', function customHook() {
          h.advance(5)
        })
        c.on('tools/execute', function defaultHook(exec, next) {
          h.advance(2)
          return next()
        })
      })
      const beforeCustom = h.root.events._hooks['custom/thing'][0].callback
      const beforeDefault = h.root.events._hooks['tools/execute'][0].callback

      await h.mountProfiler({ log: false, events: ['custom/thing'], slowMs: 1000 })

      ok(h.root.events._hooks['custom/thing'][0].callback !== beforeCustom, 'custom event listener is wrapped')
      ok(h.root.events._hooks['tools/execute'][0].callback !== beforeDefault, 'default event listener is still wrapped')

      h.emit('custom/thing', { id: 'x' })
      h.waterfall('tools/execute', { callId: 'c-def' }, () => undefined)

      const rows = await tailRows(h)
      deepEqual(
        rows.map((row) => [row.plugin, row.target, row.excl, row.incl]),
        [
          ['plugin-custom', 'custom/thing', 5, 5],
          ['plugin-custom', 'tools/execute', 2, 2],
        ],
        'both the extra event and the default event are sampled',
      )
    })
  })

  test('treats config.waterfallEvents entries as waterfalls', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-flow', (c) => {
        c.on('custom/flow', function flowHook(payload, next) {
          h.advance(4)
          return next()
        })
      })
      await h.mountProfiler({
        log: false,
        events: ['custom/flow'],
        waterfallEvents: ['custom/flow'],
        slowMs: 1000,
      })

      const result = h.waterfall('custom/flow', { id: 'f-1' }, () => {
        h.advance(20)
        return 'done'
      })
      equal(result, 'done', 'return value passes through')

      const rows = await tailRows(h)
      equal(rows.length, 1, 'one sample row')
      equal(rows[0].excl, 4, 'exclusive ms excludes next()')
      equal(rows[0].incl, 24, 'inclusive ms includes next()')
    })
  })

  test('includeAllEvents wraps every non-internal event, before and after mount', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-before', (c) => {
        c.on('custom/thing', function preCustomHook() {
          h.advance(5)
        })
        c.on('tools/execute', function defaultHook(exec, next) {
          h.advance(2)
          return next()
        })
      })
      const beforeCustom = h.root.events._hooks['custom/thing'][0].callback

      await h.mountProfiler({ log: false, includeAllEvents: true, slowMs: 1000 })

      ok(
        h.root.events._hooks['custom/thing'][0].callback !== beforeCustom,
        'a pre-existing listener on an arbitrary event must be wrapped with includeAllEvents',
      )
      equal(
        h.root.events._hooks['custom/thing'][0].callback.name,
        'profiledListener',
        'pre-existing custom listener wrapper name',
      )
      equal(
        h.root.events._hooks['tools/execute'][0].callback.name,
        'profiledListener',
        'default event listener wrapper name',
      )

      await h.registerPlugin('plugin-after', (c) => {
        c.on('custom/second', function postCustomHook() {
          h.advance(6)
        })
      })
      equal(
        h.root.events._hooks['custom/second'][0].callback.name,
        'profiledListener',
        'a listener registered after mount on an arbitrary event must be wrapped with includeAllEvents',
      )

      h.emit('custom/thing', { id: '1' })
      h.emit('custom/second', { id: '2' })
      h.waterfall('tools/execute', { callId: 'c-all' }, () => undefined)

      const rows = await tailRows(h)
      deepEqual(
        rows.map((row) => [row.plugin, row.target, row.excl]),
        [
          ['plugin-before', 'custom/thing', 5],
          ['plugin-after', 'custom/second', 6],
          ['plugin-before', 'tools/execute', 2],
        ],
        'all non-internal events are sampled under includeAllEvents, in dispatch order',
      )
    })
  })

  test('includeAllEvents never wraps internal/* events', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, includeAllEvents: true })
      await h.registerPlugin('plugin-internal', (c) => {
        c.on('internal/status', function internalHook() {})
      })
      const internalHook = h.root.events._hooks['internal/status'][0].callback
      equal(internalHook.name, 'internalHook', 'internal listener keeps its original callback')
      ok(
        !h.root.events._hooks['internal/listener'].some((hook) => hook.callback.name === 'profiledListener'),
        'the profiler must not wrap the listener-registration event itself',
      )
    })
  })

  test('unload restores pre-existing hooks and removes the profiler interceptor', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-before', (c) => {
        c.on('tools/execute', function preHook(exec, next) {
          h.advance(2)
          return next()
        })
      })
      const originalCallback = h.root.events._hooks['tools/execute'][0].callback
      const internalBefore = (h.root.events._hooks['internal/listener'] ?? []).length

      const profilerFiber = await h.mountProfiler()
      equal(
        (h.root.events._hooks['internal/listener'] ?? []).length,
        internalBefore + 1,
        'mount adds the internal/listener interceptor',
      )

      await profilerFiber.dispose()

      equal(h.root.events._hooks['tools/execute'][0].callback, originalCallback, 'stored hook is restored to the original callback')
      equal(
        (h.root.events._hooks['internal/listener'] ?? []).length,
        internalBefore,
        'the interceptor is removed on unload',
      )

      await h.registerPlugin('plugin-after', (c) => {
        c.on('tools/execute', function afterHook(exec, next) {
          h.advance(3)
          return next()
        })
      })
      equal(
        h.root.events._hooks['tools/execute'][1].callback.name,
        'afterHook',
        'listeners registered after unload are not wrapped',
      )

      let ran = 0
      const terminal = () => {
        ran += 1
      }
      h.waterfall('tools/execute', { callId: 'c-after' }, terminal)
      equal(ran, 1, 'original listeners still run after unload')
    })
  })

  test('disposing a listener while mounted removes the wrapped hook', async () => {
    await withHarness({}, async (h) => {
      let disposeBefore
      await h.registerPlugin('plugin-before', (c) => {
        disposeBefore = c.on('tools/execute', function preHook(exec, next) {
          h.advance(2)
          return next()
        })
      })
      await h.mountProfiler()
      equal(h.root.events._hooks['tools/execute'].length, 1, 'wrapped hook present before disposal')

      disposeBefore()
      equal((h.root.events._hooks['tools/execute'] ?? []).length, 0, 'disposer removes the wrapped hook')

      let disposeAfter
      await h.registerPlugin('plugin-after', (c) => {
        disposeAfter = c.on('tools/execute', function postHook(exec, next) {
          h.advance(3)
          return next()
        })
      })
      equal(h.root.events._hooks['tools/execute'].length, 1, 'wrapped post-mount hook present')
      disposeAfter()
      equal((h.root.events._hooks['tools/execute'] ?? []).length, 0, 'post-mount disposer removes the wrapped hook')

      await h.registerPlugin('plugin-final', (c) => {
        c.on('tools/execute', function finalHook(exec, next) {
          h.advance(7)
          return next()
        })
      })
      h.waterfall('tools/execute', { callId: 'c-final' }, () => undefined)
      const rows = await tailRows(h)
      deepEqual(
        rows.map((row) => [row.plugin, row.excl]),
        [['plugin-final', 7]],
        'no leaked wrapper fires after listener disposal',
      )
    })
  })

  test('remounting after unload wraps each listener exactly once', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-before', (c) => {
        c.on('tools/execute', function preHook(exec, next) {
          h.advance(2)
          return next()
        })
      })
      const firstMount = await h.mountProfiler()
      await firstMount.dispose()
      await h.mountProfiler()

      equal(h.root.events._hooks['tools/execute'].length, 1, 'one stored hook')
      equal(h.root.events._hooks['tools/execute'][0].callback.name, 'profiledListener', 'remounted wrapper')
      h.waterfall('tools/execute', { callId: 'c-remount' }, () => undefined)

      const report = await reportOf(h)
      equal(report.rows.length, 1, 'one aggregated row')
      equal(report.rows[0].n, 1, 'the listener is sampled once, not double-wrapped')
      equal(report.rows[0].total, 2, 'exclusive total matches the single listener body')
    })
  })

  test('correlates session, agent, turn, step and callId across events', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-agent', (c) => {
        c.on('agent/pre-step', function stepHook(payload, next) {
          h.advance(1)
          return next()
        })
        c.on('tools/execute', function execHook(exec, next) {
          h.advance(2)
          return next()
        })
      })
      await h.mountProfiler()

      await h.waterfall('agent/pre-step', { agent: { id: 'agent-7' }, turn: 2, step: 3 }, async () => undefined)
      await h.waterfall('tools/execute', { callId: 'call-9', agent: { id: 'agent-7' } }, async () => undefined)

      const rows = await tailRows(h)
      deepEqual(
        rows.map((row) => [row.target, row.turn, row.step, row.callId]),
        [
          ['agent/pre-step', '2', '3', '-'],
          ['tools/execute', '2', '3', 'call-9'],
        ],
        'turn/step from agent/pre-step fill tools/execute samples for the same agent',
      )
    })
  })

  test('forgets cached turn/step after the agent is disposed', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-agent', (c) => {
        c.on('agent/pre-step', function stepHook(payload, next) {
          h.advance(1)
          return next()
        })
        c.on('tools/execute', function execHook(exec, next) {
          h.advance(2)
          return next()
        })
      })
      await h.mountProfiler()

      await h.waterfall('agent/pre-step', { agent: { id: 'agent-gone' }, turn: 4, step: 5 }, async () => undefined)
      h.emit('agent/disposed', { agent: { id: 'agent-gone' } })
      await h.waterfall('tools/execute', { callId: 'call-gone', agent: { id: 'agent-gone' } }, async () => undefined)

      const rows = await tailRows(h)
      const toolRow = rows.find((row) => row.target === 'tools/execute')
      ok(toolRow, 'tools/execute sample exists')
      equal(toolRow.turn, '-', 'turn cache is removed with the agent')
      equal(toolRow.step, '-', 'step cache is removed with the agent')
    })
  })
})
