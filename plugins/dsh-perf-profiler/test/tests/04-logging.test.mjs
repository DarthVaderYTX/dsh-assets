/**
 * JSONL sink: logMinMs gating, documented sample fields, $DSH_HOME default
 * directory, debounced appends, teardown draining and the log:false switch.
 */

import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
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

const todayUtc = () => new Date().toISOString().slice(0, 10)

suite('JSONL sink', () => {
  test('logs samples at or above logMinMs with the documented fields', async () => {
    await withHarness({}, async (h) => {
      const logDir = join(h.makeTempDir('dsh-perf-log-'), 'logs')
      await h.mountProfiler({ log: true, logDir, logMinMs: 20, slowMs: 1000 })
      const readyMessage = await h.waitForLogSink()
      includes(readyMessage, logDir, 'sink readiness message names the configured directory')

      let duration = 20
      await h.registerPlugin('plugin-log', (c) => {
        c.on('tools/execute', function loggedHook(exec, next) {
          h.advance(duration)
          return next()
        })
      })

      h.waterfall('tools/execute', { callId: 'c-log', agent: { id: 'agent-1' } }, () => undefined)
      duration = 19
      h.waterfall('tools/execute', { callId: 'c-skip', agent: { id: 'agent-1' } }, () => undefined)

      const { file, lines } = await h.waitForLogLines(logDir, (parsed) => parsed.some((line) => line.includes('"fn":"loggedHook"')))
      ok(file, 'a perf-*.jsonl file was created')
      equal(
        basename(file),
        `perf-${todayUtc()}.jsonl`,
        'log file name uses the UTC day',
      )
      equal(lines.length, 1, 'only the sample at or above logMinMs is written')

      const sample = JSON.parse(lines[0])
      deepEqual(
        {
          ts: typeof sample.ts,
          kind: sample.kind,
          plugin: sample.plugin,
          target: sample.target,
          fn: sample.fn,
          inclusiveMs: sample.inclusiveMs,
          exclusiveMs: sample.exclusiveMs,
          session: sample.session,
          agent: sample.agent,
          turn: sample.turn,
          step: sample.step,
          callId: sample.callId,
        },
        {
          ts: 'number',
          kind: 'hook',
          plugin: 'plugin-log',
          target: 'tools/execute',
          fn: 'loggedHook',
          inclusiveMs: 20,
          exclusiveMs: 20,
          session: 'agent-1',
          agent: 'agent-1',
          turn: '-',
          step: '-',
          callId: 'c-log',
        },
        'JSONL sample fields',
      )

      const report = parseReport(await h.perfText('report'))
      equal(report.counters.logged, 1, 'only the written sample is counted as logged')
      equal(report.rows[0].n, 2, 'aggregation is not gated by logMinMs')
      equal((parseTail(await h.perfText('tail 5')).rows).length, 2, 'the ring is not gated by logMinMs')
    })
  })

  test('uses $DSH_HOME/logs/dsh-perf-profiler when logDir is omitted', async () => {
    await withHarness({}, async (h) => {
      const dshHome = h.makeTempDir('dsh-perf-home-')
      const previous = process.env.DSH_HOME
      process.env.DSH_HOME = dshHome
      try {
        const expectedDir = join(dshHome, 'logs', 'dsh-perf-profiler')
        await h.mountProfiler({ log: true, slowMs: 1000 })
        await h.waitForLogSink()

        const expectedFile = join(expectedDir, `perf-${todayUtc()}.jsonl`)
        includes(await h.perfText('status'), `log: ${expectedFile}`, 'status shows the default log path')

        await h.registerPlugin('plugin-home', (c) => {
          c.on('tools/execute', function homeHook(exec, next) {
            h.advance(5)
            return next()
          })
        })
        h.waterfall('tools/execute', { callId: 'c-home' }, () => undefined)

        const { file } = await h.waitForLogLines(expectedDir, (lines) => lines.length === 1)
        equal(file, expectedFile, 'sample is written under the DSH_HOME default directory')
      } finally {
        if (previous === undefined) delete process.env.DSH_HOME
        else process.env.DSH_HOME = previous
      }
    })
  })

  test('unload awaits pending log writes before dispose() resolves', async () => {
    await withHarness({}, async (h) => {
      const logDir = join(h.makeTempDir('dsh-perf-log-'), 'logs')
      const profilerFiber = await h.mountProfiler({ log: true, logDir, logMinMs: 1, slowMs: 1_000_000_000 })
      await h.waitForLogSink()
      await h.registerPlugin('plugin-drain', (c) => {
        c.on('tools/execute', function drainHook(exec, next) {
          h.advance(5)
          return next()
        })
      })

      const total = 2000
      for (let index = 0; index < total; index += 1) {
        h.waterfall('tools/execute', { callId: `c-${index}` }, () => undefined)
      }

      await profilerFiber.dispose()

      // Read synchronously: the debounce timer has not fired yet (250ms), so the
      // only writer is the teardown flush. If dispose() resolved before that
      // flush finished, the file is empty or short here.
      const immediately = h.readLog(logDir)
      equal(
        immediately.lines.length,
        total,
        'every queued sample must be durable by the time dispose() resolves',
      )

      // Let the normal debounce timer (if any) settle before cleanup so the
      // harness does not delete a file that is still being written.
      await h.waitForLogLines(logDir, (lines) => lines.length === total, 3000).catch(() => {})
    })
  })

  test('unloading before the log sink is ready does not drop queued samples', async () => {
    await withHarness({}, async (h) => {
      const logDir = join(h.makeTempDir('dsh-perf-log-'), 'logs')
      const profilerFiber = await h.mountProfiler({ log: true, logDir, logMinMs: 1, slowMs: 1_000_000_000 })
      await h.registerPlugin('plugin-early', (c) => {
        c.on('tools/execute', function earlyHook(exec, next) {
          h.advance(5)
          return next()
        })
      })

      // No await between mount and unload: the log directory creation is still
      // pending when the synchronous sample is queued and teardown starts.
      h.waterfall('tools/execute', { callId: 'c-early' }, () => undefined)
      await profilerFiber.dispose()

      const { lines } = await h.waitForLogLines(logDir, (parsed) => parsed.length >= 1, 1500)
      equal(lines.length, 1, 'the sample queued before the sink was ready is still written on unload')
      equal(JSON.parse(lines[0]).fn, 'earlyHook', 'the flushed sample is the queued hook sample')
    })
  })

  test('log:false disables the sink and the report log line', async () => {
    await withHarness({}, async (h) => {
      const logDir = join(h.makeTempDir('dsh-perf-log-'), 'never-created')
      await h.mountProfiler({ log: false, logDir, slowMs: 1000 })
      await h.registerPlugin('plugin-nolog', (c) => {
        c.on('tools/execute', function noLogHook(exec, next) {
          h.advance(5)
          return next()
        })
      })
      h.waterfall('tools/execute', { callId: 'c-nolog' }, () => undefined)

      includes(await h.perfText('status'), 'log: (disabled)', 'status shows the disabled sink')
      const report = parseReport(await h.perfText('report'))
      equal(report.log, undefined, 'report has no log path line when logging is disabled')
      equal(report.rows[0].n, 1, 'aggregation still works with logging disabled')
      equal((parseTail(await h.perfText('tail 5')).rows).length, 1, 'ring still works with logging disabled')
      equal(existsSync(logDir), false, 'no log directory is created when logging is disabled')
    })
  })
})
