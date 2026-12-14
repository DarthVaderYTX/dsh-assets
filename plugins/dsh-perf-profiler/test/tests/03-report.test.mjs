/**
 * In-memory reporting: ring ordering and bounds, aggregation, p95, top,
 * reset, status, tail filters, sampleRate and slowMs warnings.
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

const tailRows = async (h, rawInput = 'tail 50') => parseTail(await h.perfText(rawInput)).rows
const reportOf = async (h) => parseReport(await h.perfText('report'))

suite('ring, aggregation and reports', () => {
  test('perf_tail lists samples oldest first while the ring is not full', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-order', (c) => {
        c.on('agent/pre-step', function first(exec, next) { h.advance(1); return next() })
        c.on('agent/request', function second(exec, next) { h.advance(2); return next() })
        c.on('agent/request-error', function third(exec, next) { h.advance(3); return next() })
        c.on('approval/request', function fourth(exec, next) { h.advance(4); return next() })
      })

      for (const event of ['agent/pre-step', 'agent/request', 'agent/request-error', 'approval/request']) {
        h.waterfall(event, { agent: { id: 'a' } }, () => undefined)
      }

      const rows = await tailRows(h)
      deepEqual(
        rows.map((row) => [row.target, row.excl]),
        [
          ['agent/pre-step', 1],
          ['agent/request', 2],
          ['agent/request-error', 3],
          ['approval/request', 4],
        ],
        'tail order matches dispatch order',
      )
    })
  })

  test('perf_tail keeps the newest samples last and drops the oldest after the ring wraps', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, ringSize: 3, slowMs: 1000 })
      await h.registerPlugin('plugin-ring', (c) => {
        c.on('agent/pre-step', function e1(exec, next) { h.advance(1); return next() })
        c.on('agent/request', function e2(exec, next) { h.advance(2); return next() })
        c.on('agent/request-error', function e3(exec, next) { h.advance(3); return next() })
        c.on('approval/request', function e4(exec, next) { h.advance(4); return next() })
        c.on('fs/edit-intent', function e5(exec, next) { h.advance(5); return next() })
      })

      for (const event of ['agent/pre-step', 'agent/request', 'agent/request-error', 'approval/request', 'fs/edit-intent']) {
        h.waterfall(event, { agent: { id: 'a' } }, () => undefined)
      }

      includes(await h.perfText('status'), 'ring: 3/3', 'ring is bounded at ringSize')

      const all = await tailRows(h, 'tail 10')
      deepEqual(
        all.map((row) => [row.target, row.excl]),
        [
          ['agent/request-error', 3],
          ['approval/request', 4],
          ['fs/edit-intent', 5],
        ],
        'tail shows the last three samples in chronological order',
      )

      const newestTwo = await tailRows(h, 'tail 2')
      deepEqual(
        newestTwo.map((row) => [row.target, row.excl]),
        [
          ['approval/request', 4],
          ['fs/edit-intent', 5],
        ],
        'tail 2 selects the two newest samples in chronological order',
      )

      const report = parseReport(await h.perfText('report'))
      equal(report.rows.length, 5, 'aggregation still keeps all five rows after the ring wraps')
    })
  })

  test('perf_report aggregates count/total/avg/p95/max and sorts by total exclusive time', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      let duration = 10
      await h.registerPlugin('plugin-p', (c) => {
        c.on('tools/execute', function hookA(exec, next) { h.advance(duration); return next() })
        c.on('agent/request', function hookB(exec, next) { h.advance(15); return next() })
        c.on('fs/edit-intent', function hookC(exec, next) { h.advance(5); return next() })
      })

      h.waterfall('tools/execute', { callId: 'a-1' }, () => undefined)
      duration = 30
      h.waterfall('tools/execute', { callId: 'a-2' }, () => undefined)
      h.waterfall('agent/request', { agent: { id: 'a' } }, () => undefined)
      h.waterfall('fs/edit-intent', { agent: { id: 'a' } }, () => undefined)

      const report = await reportOf(h)
      equal(report.noSamples, false, 'report has rows')
      deepEqual(
        report.rows.map((row) => [row.kind, row.plugin, row.target, row.fn, row.n, row.total, row.avg, row.p95, row.max]),
        [
          ['hook', 'plugin-p', 'tools/execute', 'hookA', 2, 40, 20, 30, 30],
          ['hook', 'plugin-p', 'agent/request', 'hookB', 1, 15, 15, 15, 15],
          ['hook', 'plugin-p', 'fs/edit-intent', 'hookC', 1, 5, 5, 5, 5],
        ],
        'rows aggregate per (kind, plugin, target, fn), sort by total exclusive ms and compute p95 within the row',
      )
      deepEqual(
        [report.counters.samples, report.counters.warnings],
        [4, 0],
        'report counters',
      )
    })
  })

  test('perf_report truncates rows by top and reports the remainder', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-p', (c) => {
        c.on('tools/execute', function hookA(exec, next) { h.advance(30); return next() })
        c.on('agent/request', function hookB(exec, next) { h.advance(15); return next() })
        c.on('fs/edit-intent', function hookC(exec, next) { h.advance(5); return next() })
      })
      h.waterfall('tools/execute', { callId: 'a' }, () => undefined)
      h.waterfall('agent/request', { agent: { id: 'a' } }, () => undefined)
      h.waterfall('fs/edit-intent', { agent: { id: 'a' } }, () => undefined)

      const text = await h.callToolDirect('perf_report', { top: 2 })
      const report = parseReport(text)
      equal(report.rows.length, 2, 'only the requested number of rows is shown')
      deepEqual(
        report.rows.map((row) => row.target),
        ['tools/execute', 'agent/request'],
        'top keeps the rows with the largest total exclusive time',
      )
      includes(text, '… 1 more rows', 'report announces hidden rows')
    })
  })

  test('perf_report p95 is computed from the row own samples only', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-p', (c) => {
        c.on('tools/execute', function hookFast(exec, next) { h.advance(10); return next() })
        c.on('tools/execute', function hookSlow(exec, next) { h.advance(100); return next() })
      })

      for (let index = 0; index < 2; index += 1) {
        h.waterfall('tools/execute', { callId: `c-${index}` }, () => undefined)
      }

      const report = await reportOf(h)
      const fast = report.rows.find((row) => row.fn === 'hookFast')
      const slow = report.rows.find((row) => row.fn === 'hookSlow')
      ok(fast, 'hookFast row exists')
      ok(slow, 'hookSlow row exists')
      equal(fast.n, 2, 'hookFast count')
      equal(fast.max, 10, 'hookFast max exclusive')
      equal(fast.p95, 10, 'hookFast p95 must not include hookSlow samples')
      ok(fast.p95 <= fast.max, 'p95 cannot exceed the row maximum')
      equal(slow.p95, 100, 'hookSlow p95')
    })
  })

  test('perf_report p95 uses nearest-rank (ceil), so one outlier in 20 samples does not become p95', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      let duration = 80
      await h.registerPlugin('plugin-rank', (c) => {
        c.on('tools/execute', function rankHook(exec, next) {
          h.advance(duration)
          return next()
        })
      })

      for (let index = 0; index < 20; index += 1) {
        duration = index === 0 ? 80 : 2
        h.waterfall('tools/execute', { callId: `c-rank-${index}` }, () => undefined)
      }

      const report = parseReport(await h.perfText('report'))
      const row = report.rows.find((entry) => entry.fn === 'rankHook')
      ok(row, 'rankHook row exists')
      equal(row.n, 20, 'all 20 samples are aggregated')
      equal(row.max, 80, 'max is the outlier')
      equal(row.p95, 2, 'nearest-rank p95 for n=20 is the 19th value (index 18), not the max')
    })
  })

  test('perf_report kind filter selects hooks or tools', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-k', (c) => {
        c.on('tools/execute', function kHook(exec, next) { h.advance(7); return next() })
      })
      h.waterfall('tools/execute', { callId: 'c-k' }, () => undefined)

      // Ask for tools first: no tool sample exists yet (the profiler's own tools
      // are not profiled), so the filter must report an empty selection.
      const toolsOnly = await h.callToolDirect('perf_report', { kind: 'tool' })
      includes(toolsOnly, 'no samples yet', 'kind=tool with only hook samples reports no samples')

      const hooksOnly = parseReport(await h.callToolDirect('perf_report', { kind: 'hook' }))
      deepEqual(
        hooksOnly.rows.map((row) => [row.kind, row.plugin, row.target]),
        [['hook', 'plugin-k', 'tools/execute']],
        'kind=hook keeps only hook rows',
      )
    })
  })

  test('perf_report reset clears aggregates after formatting the report', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-p', (c) => {
        c.on('tools/execute', function p1(exec, next) { h.advance(5); return next() })
      })
      h.waterfall('tools/execute', { callId: 'c-p' }, () => undefined)

      const text = await h.callToolDirect('perf_report', { reset: true })
      includes(text, 'plugin-p', 'the resetting report still shows the collected row')
      includes(text, 'samples=1', 'the resetting report still shows the counter')

      includes(await h.perfText('report'), 'no samples yet', 'aggregation is empty after reset')
      includes(await h.perfText('tail 5'), 'no matching samples', 'ring is empty after reset')
      const status = await h.perfText('status')
      includes(status, 'samples: 0', 'sample counter reset')
      includes(status, 'ring: 0/2000', 'ring reset')
      includes(status, 'rows: 0', 'rows reset')
    })
  })

  test('/perf reset clears statistics', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-p', (c) => {
        c.on('tools/execute', function p1(exec, next) { h.advance(5); return next() })
        c.on('agent/request', function p2(exec, next) { h.advance(6); return next() })
      })
      h.waterfall('tools/execute', { callId: 'c-1' }, () => undefined)
      h.waterfall('agent/request', { agent: { id: 'a' } }, () => undefined)

      equal(await h.perfText('reset'), 'perf-profiler: counters cleared', '/perf reset response text')
      const report = parseReport(await h.perfText('report'))
      ok(report.noSamples, 'report is empty after /perf reset')
      equal(report.rows.length, 0, 'no rows after /perf reset')
      includes(await h.perfText('status'), 'samples: 0', 'counter is zero after /perf reset')
    })
  })

  test('/perf status reports the active settings and live counters', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 50 })
      let status = await h.perfText('status')
      includes(status, 'enabled: true', 'enabled line')
      includes(status, 'slowMs: 50', 'default slowMs')
      includes(status, 'log: (disabled) (min 1ms)', 'disabled log line')
      includes(status, 'ring: 0/2000', 'default ring size')
      includes(status, 'rows: 0', 'initial rows')
      includes(status, 'tool owners known: 0', 'initial tool owners')
      includes(status, 'samples: 0', 'initial samples')
      includes(status, 'events: agent/pre-step, agent/request, agent/request-error, approval/request', 'default event list')

      await h.registerPlugin('plugin-p', (c) => {
        c.on('tools/execute', function p1(exec, next) { h.advance(5); return next() })
        c.on('agent/request', function p2(exec, next) { h.advance(6); return next() })
      })
      h.waterfall('tools/execute', { callId: 'c-1' }, () => undefined)
      h.waterfall('agent/request', { agent: { id: 'a' } }, () => undefined)

      status = await h.perfText('status')
      includes(status, 'ring: 2/2000', 'ring count')
      includes(status, 'rows: 2', 'row count')
      includes(status, 'samples: 2', 'sample count')
    })
  })

  test('perf_tail filters by plugin, minMs and kind', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.registerPlugin('plugin-a', (c) => {
        c.on('tools/execute', function a1(exec, next) { h.advance(10); return next() })
        c.on('agent/request', function a2(exec, next) { h.advance(5); return next() })
      })
      await h.registerPlugin('plugin-b', (c) => {
        c.on('tools/pre-execute', function b1(exec, next) { h.advance(40); return next() })
      })
      h.waterfall('tools/execute', { callId: 'c-a1' }, () => undefined)
      h.waterfall('agent/request', { agent: { id: 'a' } }, () => undefined)
      h.waterfall('tools/pre-execute', { callId: 'c-b1' }, () => undefined)

      const latest = parseTail(await h.callToolDirect('perf_tail', { limit: 1 }))
      deepEqual(
        latest.rows.map((row) => [row.plugin, row.target, row.excl]),
        [['plugin-b', 'tools/pre-execute', 40]],
        'limit keeps the newest sample',
      )

      const tools = parseTail(await h.callToolDirect('perf_tail', { kind: 'tool' }))
      equal(tools.rows.length, 0, 'kind=tool excludes hook samples')
      ok(tools.noMatches, 'kind=tool with no tool samples reports no matches')

      const byPlugin = parseTail(await h.callToolDirect('perf_tail', { plugin: 'plugin-a' }))
      deepEqual(
        byPlugin.rows.map((row) => row.target),
        ['tools/execute', 'agent/request'],
        'plugin filter keeps only that plugin samples',
      )

      const byMin = parseTail(await h.callToolDirect('perf_tail', { minMs: 10 }))
      deepEqual(
        byMin.rows.map((row) => [row.target, row.excl]),
        [['tools/execute', 10], ['tools/pre-execute', 40]],
        'minMs is inclusive and drops faster samples',
      )

      const byKind = parseTail(await h.callToolDirect('perf_tail', { kind: 'hook', minMs: 40 }))
      deepEqual(
        byKind.rows.map((row) => row.plugin),
        ['plugin-b'],
        'filters combine',
      )
    })
  })

  test('perf_tail on a fresh profiler reports no matches', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false })
      const text = await h.callToolDirect('perf_tail', {})
      includes(text, 'no matching samples in the recent ring', 'empty ring message')
    })
  })

  test('sampleRate keeps the configured fraction while counting every invocation', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000, sampleRate: 0.5 })
      await h.registerPlugin('plugin-s', (c) => {
        c.on('tools/execute', function sampled(exec, next) { h.advance(5); return next() })
      })
      const random = h.stubRandom([0.9, 0.1, 0.75, 0.25])

      for (let index = 0; index < 4; index += 1) {
        h.waterfall('tools/execute', { callId: `c-${index}` }, () => undefined)
      }
      equal(random.calls, 4, 'one Math.random() check per recorded invocation')

      const status = await h.perfText('status')
      includes(status, 'samples: 4', 'every invocation is counted')
      includes(status, 'ring: 2/2000', 'only sampled invocations reach the ring')
      includes(status, 'rows: 1', 'only sampled invocations reach the aggregates')

      const report = parseReport(await h.perfText('report'))
      equal(report.rows[0].n, 2, 'row count reflects kept samples only')
      equal(report.rows[0].total, 10, 'row total reflects kept samples only')
      equal((await tailRows(h)).length, 2, 'tail has kept samples only')
    })
  })

  test('slowMs warns for samples at or above the threshold', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 50 })
      const warnings = h.captureWarnings()
      let duration = 60
      await h.registerPlugin('plugin-slow', (c) => {
        c.on('tools/execute', function slowHook(exec, next) {
          h.advance(duration)
          return next()
        })
      })

      h.waterfall('tools/execute', { callId: 'c-60' }, () => undefined)
      duration = 50
      h.waterfall('tools/execute', { callId: 'c-50' }, () => undefined)
      duration = 49
      h.waterfall('tools/execute', { callId: 'c-49' }, () => undefined)

      equal(warnings.length, 2, 'samples at 60ms and 50ms warn; 49ms does not')
      includes(warnings[0], '[perf-profiler] slow hook: plugin-slow', 'warning names the slow listener plugin')
      includes(warnings[0], 'tools/execute', 'warning names the target')
      includes(warnings[0], 'slowHook', 'warning names the listener function')
      includes(warnings[0], '60.0ms', 'warning reports exclusive time')
      includes(warnings[0], 'inclusive 60.0ms', 'warning reports inclusive time')
      includes(warnings[1], '50.0ms', 'warning at the inclusive threshold boundary')

      const report = parseReport(await h.perfText('report'))
      equal(report.counters.warnings, 2, 'warning counter matches emitted warnings')
    })
  })

  test('the profiler does not time its own perf_report and perf_tail tool bodies', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler({ log: false, slowMs: 1000 })
      await h.callToolDirect('perf_report', {})
      await h.callToolDirect('perf_tail', { limit: 5 })
      const rows = await tailRows(h)
      equal(
        rows.filter((row) => row.kind === 'tool' && (row.target === 'perf_report' || row.target === 'perf_tail')).length,
        0,
        'the profiler must not attribute its own model-facing tools',
      )
    })
  })
})
