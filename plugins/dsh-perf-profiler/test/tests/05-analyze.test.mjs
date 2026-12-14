/**
 * Offline analyzer (`scripts/analyze.mjs`): valid rollups, text/JSON output,
 * filtering and `--top`, malformed/torn JSONL, flag validation, newest-log
 * selection, and an end-to-end run over JSONL written by the profiler.
 */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { suite, test } from '../lib/runner.mjs'
import { ANALYZE_PATH, createHarness } from '../lib/harness.mjs'
import { deepEqual, equal, includes, notIncludes, ok } from '../lib/assert.mjs'

/** Run the analyzer as a child process under the same Electron-as-node runtime. */
function runAnalyze(args) {
  return spawnSync(process.execPath, [ANALYZE_PATH, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  })
}

async function withTempDir(fn) {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-perf-analyze-'))
  try {
    return await fn(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

const hookSample = {
  ts: 1_700_000_000_000,
  kind: 'hook',
  plugin: 'plugin-slow',
  target: 'tools/execute',
  fn: 'slowHook',
  inclusiveMs: 30,
  exclusiveMs: 25,
  session: 's-1',
  agent: 'a-1',
  turn: '1',
  step: '2',
  callId: 'c-1',
}
const hookSampleSlow = { ...hookSample, ts: 1_700_000_001_000, inclusiveMs: 15, exclusiveMs: 10, callId: 'c-2' }
const toolSample = {
  ts: 1_700_000_002_000,
  kind: 'tool',
  plugin: 'plugin-tool',
  target: 'tool_d',
  fn: 'execute:tool_d',
  inclusiveMs: 50,
  exclusiveMs: 50,
  session: '-',
  agent: '-',
  turn: '-',
  step: '-',
  callId: 'c-3',
}

function writeFixture(directory, name, samples) {
  const file = join(directory, name)
  writeFileSync(file, samples.map((sample) => JSON.stringify(sample)).join('\n') + '\n', 'utf8')
  return file
}

const jsonOf = (result) => {
  equal(result.status, 0, `analyzer exit status (stderr: ${result.stderr.trim().slice(0, 300)})`)
  try {
    return JSON.parse(result.stdout)
  } catch {
    throw new Error(`analyzer output is not JSON: ${result.stdout.slice(0, 300)}`)
  }
}

suite('analyze.mjs', () => {
  test('summarizes valid JSONL into rows, plugin/target rollups and slowest calls', async () => {
    await withTempDir((directory) => {
      const file = writeFixture(directory, 'perf-2026-12-14.jsonl', [hookSample, hookSampleSlow, toolSample])
      const summary = jsonOf(runAnalyze(['--file', file, '--json']))

      equal(summary.file, file, 'summary reports the analyzed file')
      equal(summary.samples, 3, 'sample count')
      equal(summary.from, new Date(hookSample.ts).toISOString(), 'from timestamp')
      equal(summary.to, new Date(toolSample.ts).toISOString(), 'to timestamp')
      equal(summary.totalExclusiveMs, 85, 'total exclusive ms')

      deepEqual(
        summary.rows.map((row) => [row.kind, row.plugin, row.target, row.fn, row.count, row.exclusiveMs, row.inclusiveMs, row.maxExclusiveMs, row.percentile95]),
        [
          ['tool', 'plugin-tool', 'tool_d', 'execute:tool_d', 1, 50, 50, 50, 50],
          ['hook', 'plugin-slow', 'tools/execute', 'slowHook', 2, 35, 45, 25, 25],
        ],
        'rows aggregate per key, sort by exclusive ms and compute nearest-rank p95',
      )
      deepEqual(
        summary.plugins.map((row) => [row.plugin, row.count, row.exclusiveMs]),
        [['plugin-tool', 1, 50], ['plugin-slow', 2, 35]],
        'plugin rollup',
      )
      deepEqual(
        summary.targets.map((row) => [row.kind, row.target, row.count, row.exclusiveMs]),
        [['tool', 'tool_d', 1, 50], ['hook', 'tools/execute', 2, 35]],
        'target rollup',
      )
      deepEqual(
        summary.slowest.map((row) => [row.callId, row.exclusiveMs]),
        [['c-3', 50], ['c-1', 25], ['c-2', 10]],
        'slowest calls are sorted by exclusive ms',
      )
    })
  })

  test('filters by --kind and limits sections with --top', async () => {
    await withTempDir((directory) => {
      const file = writeFixture(directory, 'perf-2026-12-14.jsonl', [hookSample, hookSampleSlow, toolSample])

      const hooks = jsonOf(runAnalyze(['--file', file, '--kind', 'hook', '--json']))
      equal(hooks.samples, 2, '--kind hook sample count')
      deepEqual(hooks.rows.map((row) => row.kind), ['hook'], '--kind hook keeps hook rows only')
      equal(hooks.slowest.length, 2, '--kind hook slowest list')

      const tools = jsonOf(runAnalyze(['--file', file, '--kind', 'tool', '--json']))
      equal(tools.samples, 1, '--kind tool sample count')
      deepEqual(tools.rows.map((row) => row.target), ['tool_d'], '--kind tool keeps tool rows only')

      const top = jsonOf(runAnalyze(['--file', file, '--top', '1', '--json']))
      equal(top.rows.length, 1, '--top limits rows')
      equal(top.plugins.length, 1, '--top limits plugins')
      equal(top.targets.length, 1, '--top limits targets')
      equal(top.slowest.length, 1, '--top limits slowest')
      deepEqual(top.rows.map((row) => row.target), ['tool_d'], '--top keeps the largest exclusive row')
    })
  })

  test('prints the four report sections in text mode', async () => {
    await withTempDir((directory) => {
      const file = writeFixture(directory, 'perf-2026-12-14.jsonl', [hookSample, hookSampleSlow, toolSample])
      const result = runAnalyze(['--file', file])
      equal(result.status, 0, `text report exit status (stderr: ${result.stderr.trim().slice(0, 300)})`)
      for (const heading of ['## 慢在哪（plugin × hook/tool）', '## 按插件汇总', '## 按 hook / 工具汇总', '## 最慢的单次调用']) {
        includes(result.stdout, heading, 'report section heading')
      }
      includes(result.stdout, `file:     ${file}`, 'report file line')
      includes(result.stdout, 'samples:  3', 'report sample count line')
      includes(result.stdout, '85 ms exclusive', 'report total line')
      includes(result.stdout, 'plugin-slow', 'plugin appears in the report')
      includes(result.stdout, 'plugin-tool', 'tool plugin appears in the report')
      includes(result.stdout, 'slowHook', 'hook function appears in the report')
      includes(result.stdout, 'tool_d', 'tool target appears in the report')
    })
  })

  test('skips malformed and torn JSONL lines instead of crashing', async () => {
    await withTempDir((directory) => {
      const file = join(directory, 'perf-2026-12-14.jsonl')
      const lines = [
        'this is not json',
        '',
        '{"kind":"hook"}',
        '{"exclusiveMs":5,"target":"x"}',
        '{"ts":"not-a-date","exclusiveMs":5,"target":"x"}',
        JSON.stringify(hookSample),
        '{"exclusiveMs":"5","target":"x"}',
        JSON.stringify(toolSample),
        '{"ts":1700000009000,"exclusiveMs":null,"target":"x"}',
        '{"ts":1700000010000,"kind":"hook","plugin":"p","target":"t","fn":"f","inclusiveMs":5,"exclusiveMs":5',
      ]
      writeFileSync(file, lines.join('\n'), 'utf8')

      const summary = jsonOf(runAnalyze(['--file', file, '--json']))
      equal(summary.samples, 2, 'only lines with a numeric ts, numeric exclusiveMs and string target are usable')
      deepEqual(
        summary.rows.map((row) => [row.kind, row.target]),
        [['tool', 'tool_d'], ['hook', 'tools/execute']],
        'the valid samples survive the malformed neighbours',
      )
    })
  })

  test('computes nearest-rank p95 without letting one outlier dominate n=20', async () => {
    await withTempDir((directory) => {
      const samples = Array.from({ length: 20 }, (_, index) => ({
        ...hookSample,
        ts: hookSample.ts + index * 1000,
        exclusiveMs: index === 0 ? 80 : 2,
        inclusiveMs: index === 0 ? 80 : 2,
        callId: `c-rank-${index}`,
      }))
      const file = writeFixture(directory, 'perf-2026-12-14.jsonl', samples)

      const summary = jsonOf(runAnalyze(['--file', file, '--json']))
      equal(summary.rows.length, 1, 'one aggregate row')
      const row = summary.rows[0]
      equal(row.count, 20, 'all 20 samples aggregated')
      equal(row.maxExclusiveMs, 80, 'max is the outlier')
      equal(row.percentile95, 2, 'nearest-rank p95 for n=20 is the 19th sorted value (index 18)')
    })
  })

  test('rejects an unknown --kind with a clear error', async () => {
    await withTempDir((directory) => {
      const file = writeFixture(directory, 'perf-2026-12-14.jsonl', [hookSample, toolSample])
      const result = runAnalyze(['--file', file, '--kind', 'bogus'])
      ok(result.status !== 0, 'an unknown --kind must exit non-zero')
      includes(result.stderr, 'kind', 'the error names the --kind flag')
      notIncludes(result.stderr, 'RangeError', 'flag validation must not surface a RangeError stack')
      notIncludes(result.stderr, 'Invalid time value', 'flag validation must not crash in toISOString()')
    })
  })

  test('rejects an invalid --top with a clear error', async () => {
    await withTempDir((directory) => {
      const file = writeFixture(directory, 'perf-2026-12-14.jsonl', [hookSample, toolSample])
      const result = runAnalyze(['--file', file, '--top', 'abc'])
      ok(result.status !== 0, 'a non-numeric --top must exit non-zero')
      includes(result.stderr, 'top', 'the error names the --top flag')
    })
  })

  test('exits non-zero when the log directory holds no logs', async () => {
    await withTempDir((directory) => {
      const missing = join(directory, 'nope')
      const result = runAnalyze(['--dir', missing])
      equal(result.status, 1, 'exit code')
      includes(result.stderr, 'no perf-*.jsonl found under', 'missing log directory message')
      includes(result.stderr, missing, 'missing directory is named')
    })
  })

  test('exits non-zero when a file has no usable samples', async () => {
    await withTempDir((directory) => {
      const empty = join(directory, 'empty.jsonl')
      writeFileSync(empty, '\n\nnot-json\n{"kind":"hook"}\n', 'utf8')
      const result = runAnalyze(['--file', empty])
      equal(result.status, 1, 'exit code')
      includes(result.stderr, 'no usable samples', 'empty file message')
      includes(result.stderr, empty, 'empty file is named')
    })
  })

  test('exits non-zero for a missing --file', async () => {
    await withTempDir((directory) => {
      const missing = join(directory, 'missing.jsonl')
      const result = runAnalyze(['--file', missing])
      ok(result.status !== 0, 'a missing --file must exit non-zero')
      const stderr = result.stderr
      ok(
        stderr.includes('ENOENT') || stderr.includes(basename(missing)),
        `error output should identify the missing file, got: ${stderr.trim().slice(0, 300)}`,
      )
    })
  })

  test('picks the newest perf-*.jsonl under --dir', async () => {
    await withTempDir((directory) => {
      const oldFile = writeFixture(directory, 'perf-2026-12-13.jsonl', [hookSample])
      const newFile = writeFixture(directory, 'perf-2026-12-14.jsonl', [toolSample])
      const past = new Date(Date.now() - 60_000)
      utimesSync(oldFile, past, past)

      const summary = jsonOf(runAnalyze(['--dir', directory, '--json']))
      equal(summary.file, newFile, 'the most recently modified log is analyzed')
      equal(summary.samples, 1, 'sample count from the newest log')
      deepEqual(summary.rows.map((row) => row.target), ['tool_d'], 'rows come from the newest log')
    })
  })

  test('summarizes JSONL written by the profiler end to end', async () => {
    const h = await createHarness()
    try {
      const logDir = join(h.makeTempDir('dsh-perf-e2e-'), 'logs')
      const profilerFiber = await h.mountProfiler({ log: true, logDir, logMinMs: 1, slowMs: 1000 })
      await h.waitForLogSink()
      await h.registerPlugin('plugin-e2e', (c) => {
        c.on('tools/execute', function e2eHook(exec, next) {
          h.advance(30)
          return next()
        })
      })
      h.waterfall('tools/execute', { callId: 'c-e2e', agent: { id: 'agent-e2e' } }, () => undefined)

      const { file, lines } = await h.waitForLogLines(logDir, (parsed) => parsed.length >= 1)
      equal(lines.length, 1, 'one line written for one sample')
      await profilerFiber.dispose()

      const summary = jsonOf(runAnalyze(['--file', file, '--json']))
      equal(summary.samples, 1, 'the analyzer sees the profiler sample')
      equal(summary.totalExclusiveMs, 30, 'total exclusive ms')
      deepEqual(
        summary.rows.map((row) => [row.kind, row.plugin, row.target, row.fn, row.count, row.exclusiveMs, row.inclusiveMs, row.maxExclusiveMs, row.percentile95]),
        [['hook', 'plugin-e2e', 'tools/execute', 'e2eHook', 1, 30, 30, 30, 30]],
        'row matches the recorded hook sample',
      )
      equal(summary.slowest[0].callId, 'c-e2e', 'slowest call keeps callId')
      equal(summary.slowest[0].agent, 'agent-e2e', 'slowest call keeps agent')
      equal(summary.slowest[0].session, 'agent-e2e', 'slowest call keeps session')
      equal(summary.from, summary.to, 'from and to match the single sample timestamp')
      equal(summary.from, new Date(summary.slowest[0].ts).toISOString(), 'from matches the sample ts')
    } finally {
      await h.teardown()
    }
  })
})
