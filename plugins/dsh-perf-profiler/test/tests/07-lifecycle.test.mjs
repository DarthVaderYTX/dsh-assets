/**
 * Mount/unmount lifecycle: the enabled switch, optional services, full unload
 * restoration and repeated mount cycles.
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { suite, test } from '../lib/runner.mjs'
import { createHarness, parseReport, parseTail } from '../lib/harness.mjs'
import { deepEqual, equal, includes, ok } from '../lib/assert.mjs'

async function withHarness(options, fn) {
  const h = await createHarness(options)
  try {
    return await fn(h)
  } finally {
    await h.teardown()
  }
}

suite('lifecycle', () => {
  test('enabled:false installs no hooks, interceptor, surfaces or log sink', async () => {
    await withHarness({}, async (h) => {
      const logDir = join(h.makeTempDir('dsh-perf-disabled-'), 'logs')
      let beforeRuns = 0
      await h.registerPlugin('plugin-before', (c) => {
        c.on('tools/execute', function preHook(exec, next) {
          beforeRuns += 1
          h.advance(2)
          return next()
        })
      })
      const originalCallback = h.root.events._hooks['tools/execute'][0].callback
      const internalBefore = (h.root.events._hooks['internal/listener'] ?? []).length

      await h.mountProfiler({ enabled: false, log: true, logDir })

      equal(h.root.events._hooks['tools/execute'][0].callback, originalCallback, 'pre-existing hook is untouched')
      equal(
        (h.root.events._hooks['internal/listener'] ?? []).length,
        internalBefore,
        'no internal/listener interceptor is installed',
      )
      equal(h.commands.find({}, 'perf'), undefined, 'no /perf command is registered')
      ok(
        !h.root.tools.getAll().some((definition) => definition.name === 'perf_report' || definition.name === 'perf_tail'),
        'no profiler tools are registered',
      )
      equal(existsSync(logDir), false, 'no log directory is created')

      let afterRuns = 0
      await h.registerPlugin('plugin-after', (c) => {
        c.on('tools/execute', function postHook(exec, next) {
          afterRuns += 1
          h.advance(3)
          return next()
        })
      })
      equal(h.root.events._hooks['tools/execute'][1].callback.name, 'postHook', 'listeners registered later are not wrapped')

      h.waterfall('tools/execute', { callId: 'c-disabled' }, () => undefined)
      equal(beforeRuns, 1, 'pre-existing listener still runs')
      equal(afterRuns, 1, 'later listener still runs')
    })
  })

  test('mounts without a commands service and still registers the tools', async () => {
    await withHarness({ tools: true, commands: false }, async (h) => {
      const profilerFiber = await h.mountProfiler({ log: false, slowMs: 1000 })
      ok(profilerFiber, 'profiler mounts without a commands service')
      ok(h.root.tools.get('perf_report'), 'perf_report is registered without commands')
      ok(h.root.tools.get('perf_tail'), 'perf_tail is registered without commands')
      includes(await h.callToolDirect('perf_report', {}), 'no samples yet', 'first report is empty')

      await h.registerPlugin('plugin-hook', (c) => {
        c.on('tools/execute', function hookOnly(exec, next) {
          h.advance(4)
          return next()
        })
      })
      h.waterfall('tools/execute', { callId: 'c-hook' }, () => undefined)

      const report = parseReport(await h.callToolDirect('perf_report', {}))
      const row = report.rows.find((entry) => entry.plugin === 'plugin-hook')
      ok(row, 'hook sample is reported through the tool without a commands service')
      equal(row.target, 'tools/execute', 'hook row target')
      equal(row.total, 4, 'hook row total')
    })
  })

  test('unload restores hooks and removes every surface; remount wraps each listener once', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-before', (c) => {
        c.on('tools/execute', function preHook(exec, next) {
          h.advance(2)
          return next()
        })
      })
      const preCallback = h.root.events._hooks['tools/execute'][0].callback
      const internalBefore = (h.root.events._hooks['internal/listener'] ?? []).length

      const firstMount = await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-after', (c) => {
        c.on('tools/execute', function postHook(exec, next) {
          h.advance(3)
          return next()
        })
      })
      h.waterfall('tools/execute', { callId: 'c-1' }, () => undefined)
      equal(parseReport(await h.perfText('report')).rows.length, 2, 'both listeners are profiled while mounted')

      await firstMount.dispose()

      const restoredHooks = h.root.events._hooks['tools/execute']
      deepEqual(
        restoredHooks.map((hook) => hook.callback.name),
        ['preHook', 'postHook'],
        'stored callbacks are restored to the original listener functions',
      )
      equal(restoredHooks[0].callback, preCallback, 'pre-existing callback identity is restored')
      equal(
        (h.root.events._hooks['internal/listener'] ?? []).length,
        internalBefore,
        'internal/listener interceptor is removed',
      )
      equal(h.root.events.unregister.name, 'unregister', 'events.unregister is restored')
      equal(h.commands.find({}, 'perf'), undefined, '/perf command is removed')
      ok(
        !h.root.tools.getAll().some((definition) => definition.name === 'perf_report' || definition.name === 'perf_tail'),
        'profiler tools are removed',
      )

      let runs = 0
      h.waterfall('tools/execute', { callId: 'c-2' }, () => {
        runs += 1
      })
      equal(runs, 1, 'the original listeners still run after unload')

      await h.mountProfiler({ log: false, slowMs: 1000 })
      h.waterfall('tools/execute', { callId: 'c-3' }, () => undefined)
      const report = parseReport(await h.perfText('report'))
      deepEqual(
        report.rows.map((row) => [row.fn, row.n, row.total]).sort(),
        [['postHook', 1, 3], ['preHook', 1, 2]],
        'after remount each listener is wrapped exactly once (no double counting)',
      )

      const tail = parseTail(await h.perfText('tail 10'))
      deepEqual(
        tail.rows.map((row) => row.target),
        ['tools/execute', 'tools/execute'],
        'tail has one sample per listener, not two',
      )
    })
  })
})
