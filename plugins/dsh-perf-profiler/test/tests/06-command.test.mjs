/**
 * `/perf` slash-command registration and verb handling through the real
 * CommandRuntime service.
 */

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

suite('/perf command', () => {
  test('registers /perf with a description, input hint and handler', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false })
      const command = h.commands.find({}, 'perf')
      ok(command, '/perf is registered in the real command runtime')
      equal(command.name, 'perf', 'command name')
      includes(command.description, 'Usage: /perf', 'description documents usage')
      includes(command.description, 'report', 'description lists verbs')
      deepEqual(command.input, { hint: '[report|tail [n]|reset|status]' }, 'input hint')
      equal(typeof command.handler, 'function', 'handler is a function')
    })
  })

  test('handles report, tail, reset, status and unknown verbs', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-cmd', (c) => {
        c.on('tools/execute', function cmdHookA(exec, next) { h.advance(10); return next() })
        c.on('agent/request', function cmdHookB(exec, next) { h.advance(5); return next() })
      })
      h.waterfall('tools/execute', { callId: 'c-a' }, () => undefined)
      h.waterfall('agent/request', { agent: { id: 'a' } }, () => undefined)

      const bare = await h.perf('')
      equal(bare.kind, 'success', 'bare /perf succeeds')
      includes(bare.text, 'perf-profiler · samples=2', 'bare /perf defaults to report')
      includes(bare.text, 'plugin-cmd', 'report lists the profiled plugin')

      const report = await h.perf('report')
      equal(report.kind, 'success', '/perf report succeeds')
      includes(report.text, 'perf-profiler · samples=2', '/perf report shows counters')
      deepEqual(
        parseReport(report.text).rows.map((row) => row.target),
        ['tools/execute', 'agent/request'],
        '/perf report rows sorted by total exclusive time',
      )

      const tailDefault = parseTail(await h.perfText('tail'))
      deepEqual(
        tailDefault.rows.map((row) => row.target),
        ['tools/execute', 'agent/request'],
        '/perf tail without an argument lists all recent samples',
      )

      const tailOne = parseTail(await h.perfText('tail 1'))
      deepEqual(
        tailOne.rows.map((row) => row.target),
        ['agent/request'],
        '/perf tail 1 shows only the newest sample',
      )

      const tailBad = parseTail(await h.perfText('tail abc'))
      equal(tailBad.rows.length, 2, 'a non-numeric tail limit falls back to the default')

      const status = await h.perfText('status')
      includes(status, 'samples: 2', '/perf status shows counters')
      includes(status, 'slowMs: 1000', '/perf status shows slowMs')

      const unknown = await h.perfText('bogus')
      includes(unknown, 'perf-profiler · samples=2', 'an unknown verb falls back to the report')

      const trimmed = await h.perfText('  status  ')
      includes(trimmed, 'ring: 2/2000', 'surrounding whitespace is ignored')

      const reset = await h.perf('reset')
      equal(reset.kind, 'success', '/perf reset succeeds')
      equal(reset.text, 'perf-profiler: counters cleared', '/perf reset text')
      includes(await h.perfText('report'), 'no samples yet', 'report is empty after /perf reset')
    })
  })

  test('unload removes the /perf command', async () => {
    await withHarness({}, async (h) => {
      const profilerFiber = await h.mountProfiler({ log: false })
      ok(h.commands.find({}, 'perf'), '/perf registered while mounted')
      await profilerFiber.dispose()
      equal(h.commands.find({}, 'perf'), undefined, '/perf is unregistered on unload')
    })
  })

  test('registers /perf even when no tools service is composed', async () => {
    await withHarness({ tools: false, commands: true }, async (h) => {
      await h.mountProfiler({ log: false })
      const command = h.commands.find({}, 'perf')
      ok(command, '/perf is registered without a tools service')
      includes(await h.perfText('status'), 'tool owners known: 0', '/perf status works without a tools service')
    })
  })
})
