#!/usr/bin/env node
/**
 * Offline analyzer for dsh-perf-profiler JSONL logs.
 *
 * Usage:
 *   node scripts/analyze.mjs [--file <path>] [--dir <path>] [--top 20] [--kind hook|tool|all] [--json] [--help]
 *
 * With no `--file`, the newest `perf-*.jsonl` under
 * `$DSH_HOME/logs/dsh-perf-profiler` (default `~/.dsh/...`) is analyzed.
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const USAGE = [
  'Usage: node scripts/analyze.mjs [options]',
  '',
  'Options:',
  '  --file <path>        Analyze one JSONL file.',
  '  --dir <path>         Directory searched when --file is omitted',
  '                       (default: $DSH_HOME/logs/dsh-perf-profiler).',
  '  --top <n>            Rows per section, positive integer (default 20).',
  '  --kind <kind>        hook | tool | all (default all).',
  '  --json               Print machine-readable JSON instead of text.',
  '  --help               Show this help.',
].join('\n')

const argv = process.argv.slice(2)

/**
 * Validate and parse command-line flags.
 * @param args - raw arguments.
 * @returns parsed options, or `{ help: true }`.
 */
function parseOptions(args) {
  const options = { file: undefined, dir: undefined, top: 20, kind: 'all', json: false, help: false }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    const equals = arg.indexOf('=')
    const flag = equals >= 0 ? arg.slice(0, equals) : arg
    const inline = equals >= 0 ? arg.slice(equals + 1) : undefined
    const takeValue = () => {
      if (inline !== undefined) return inline
      const next = args[index + 1]
      if (next === undefined || next.startsWith('--')) {
        fail(`error: ${flag} requires a value\n\n${USAGE}`, 2)
      }
      index += 1
      return next
    }
    switch (flag) {
      case '--help':
      case '-h':
        options.help = true
        break
      case '--json':
        options.json = true
        break
      case '--file':
        options.file = takeValue()
        break
      case '--dir':
        options.dir = takeValue()
        break
      case '--top': {
        const raw = takeValue()
        const parsed = Number(raw)
        if (!Number.isInteger(parsed) || parsed < 1) {
          fail(`error: --top expects a positive integer, got ${JSON.stringify(raw)}`, 2)
        }
        options.top = parsed
        break
      }
      case '--kind': {
        const raw = takeValue()
        if (raw !== 'all' && raw !== 'hook' && raw !== 'tool') {
          fail(`error: --kind must be one of all, hook, tool, got ${JSON.stringify(raw)}`, 2)
        }
        options.kind = raw
        break
      }
      default:
        fail(`error: unknown option ${JSON.stringify(arg)}\n\n${USAGE}`, 2)
    }
  }
  return options
}

/**
 * Print a diagnostic and exit with a status code.
 * @param message - error text.
 * @param code - process exit code.
 * @returns never.
 */
function fail(message, code) {
  console.error(message)
  process.exit(code)
}

const options = parseOptions(argv)
if (options.help) {
  console.log(USAGE)
  process.exit(0)
}

const top = options.top
const kindFilter = options.kind === 'all' ? undefined : options.kind
const asJson = options.json
const dir = options.dir === undefined
  ? join(resolveDshHome(), 'logs', 'dsh-perf-profiler')
  : resolve(expandHomePath(options.dir))
const file = options.file === undefined
  ? (await newestLog(dir))
  : resolve(expandHomePath(options.file))

if (file === undefined) {
  fail(`no perf-*.jsonl found under ${dir}`, 1)
}

let samples
try {
  samples = await load(file)
} catch (error) {
  fail(`cannot read ${file}: ${error?.message ?? String(error)}`, 1)
}

if (samples.length === 0) {
  fail(`no usable samples in ${file}`, 1)
}

const filtered = kindFilter === undefined ? samples : samples.filter((sample) => sample.kind === kindFilter)
if (filtered.length === 0) {
  fail(`no usable samples${kindFilter === undefined ? '' : ` of kind ${JSON.stringify(kindFilter)}`} in ${file}`, 1)
}

if (asJson) {
  console.log(JSON.stringify(summarize(filtered), null, 2))
} else {
  print(summarize(filtered))
}

/**
 * Resolve DSH_HOME the way the profiler does.
 * @returns the harness home directory.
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
 * @param directory - log directory.
 * @returns the most recently modified perf log, if any.
 */
async function newestLog(directory) {
  let entries
  try {
    entries = await readdir(directory)
  } catch {
    return undefined
  }
  const candidates = []
  for (const entry of entries) {
    if (!entry.startsWith('perf-') || !entry.endsWith('.jsonl')) continue
    const path = join(directory, entry)
    try {
      candidates.push({ path, mtime: (await stat(path)).mtimeMs })
    } catch {
      // A file removed while scanning is not a candidate.
    }
  }
  candidates.sort((left, right) => right.mtime - left.mtime)
  return candidates[0]?.path
}

/**
 * @param path - JSONL path.
 * @returns parsed samples; malformed, torn, and non-timing lines are skipped.
 */
async function load(path) {
  const text = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '')
  const out = []
  for (const line of text.split('\n')) {
    if (line.trim().length === 0) continue
    let sample
    try {
      sample = JSON.parse(line)
    } catch {
      // Ignore a torn final line from a process that exited mid-write.
      continue
    }
    if (sample === null || typeof sample !== 'object' || Array.isArray(sample)) continue
    if (typeof sample.ts !== 'number' || !Number.isFinite(sample.ts)) continue
    if (!Number.isFinite(new Date(sample.ts).getTime())) continue
    if (typeof sample.exclusiveMs !== 'number' || !Number.isFinite(sample.exclusiveMs)) continue
    if (typeof sample.target !== 'string') continue
    out.push(sample)
  }
  return out
}

/**
 * @param list - samples.
 * @returns aggregates and rollups.
 */
function summarize(list) {
  const keyed = new Map()
  const byPlugin = new Map()
  const byTarget = new Map()

  for (const sample of list) {
    const key = `${sample.kind}\u0000${sample.plugin}\u0000${sample.target}\u0000${sample.fn ?? ''}`
    accumulate(keyed, key, sample, { kind: sample.kind, plugin: sample.plugin, target: sample.target, fn: sample.fn })
    accumulate(byPlugin, sample.plugin, sample, { plugin: sample.plugin })
    accumulate(byTarget, `${sample.kind}\u0000${sample.target}`, sample, { kind: sample.kind, target: sample.target })
  }

  const from = list.reduce((minimum, sample) => Math.min(minimum, sample.ts), Infinity)
  const to = list.reduce((maximum, sample) => Math.max(maximum, sample.ts), -Infinity)

  return {
    file,
    samples: list.length,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    totalExclusiveMs: round(list.reduce((sum, sample) => sum + sample.exclusiveMs, 0)),
    rows: sortRows(keyed).slice(0, top),
    plugins: sortRows(byPlugin).slice(0, top),
    targets: sortRows(byTarget).slice(0, top),
    slowest: [...list].sort((left, right) => right.exclusiveMs - left.exclusiveMs).slice(0, top),
  }
}

/**
 * @param map - aggregate map.
 * @param key - group key.
 * @param sample - one sample.
 * @param label - fields carried into the aggregate.
 */
function accumulate(map, key, sample, label) {
  let row = map.get(key)
  if (row === undefined) {
    row = { ...label, count: 0, exclusiveMs: 0, inclusiveMs: 0, maxExclusiveMs: 0, durations: [] }
    map.set(key, row)
  }
  row.count += 1
  row.exclusiveMs += sample.exclusiveMs
  row.inclusiveMs += typeof sample.inclusiveMs === 'number' && Number.isFinite(sample.inclusiveMs)
    ? sample.inclusiveMs
    : sample.exclusiveMs
  row.maxExclusiveMs = Math.max(row.maxExclusiveMs, sample.exclusiveMs)
  row.durations.push(sample.exclusiveMs)
}

/**
 * @param map - aggregate map.
 * @returns rows sorted by total exclusive time.
 */
function sortRows(map) {
  return [...map.values()]
    .sort((left, right) => right.exclusiveMs - left.exclusiveMs)
    .map((row) => ({ ...row, percentile95: percentile(row.durations, 0.95), durations: undefined }))
}

/**
 * @param values - durations.
 * @param fraction - 0..1.
 * @returns nearest-rank percentile.
 */
function percentile(values, fraction) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))]
}

/** @param value - ms. @returns rounded ms. */
function round(value) {
  return Math.round(value * 1000) / 1000
}

/** @param summary - analyzer output. @returns void. */
function print(summary) {
  console.log(`file:     ${summary.file}`)
  console.log(`samples:  ${summary.samples}`)
  console.log(`range:    ${summary.from} → ${summary.to}`)
  console.log(`total:    ${summary.totalExclusiveMs} ms exclusive`)
  console.log()

  section('慢在哪（plugin × hook/tool）', summary.rows, ['kind', 'plugin', 'target', 'fn', 'count', 'exclusiveMs', 'maxExclusiveMs', 'percentile95'])
  section('按插件汇总', summary.plugins, ['plugin', 'count', 'exclusiveMs', 'maxExclusiveMs', 'percentile95'])
  section('按 hook / 工具汇总', summary.targets, ['kind', 'target', 'count', 'exclusiveMs', 'maxExclusiveMs', 'percentile95'])
  section('最慢的单次调用', summary.slowest.map((sample) => ({
    time: new Date(sample.ts).toISOString().slice(11, 23),
    kind: sample.kind,
    plugin: sample.plugin,
    target: sample.target,
    exclusiveMs: round(sample.exclusiveMs),
    turn: sample.turn,
    step: sample.step,
    callId: sample.callId,
  })), ['time', 'kind', 'plugin', 'target', 'exclusiveMs', 'turn', 'step', 'callId'])
}

/**
 * @param title - heading.
 * @param rows - rows.
 * @param columns - columns to print.
 */
function section(title, rows, columns) {
  console.log(`## ${title}`)
  if (rows.length === 0) {
    console.log('(none)\n')
    return
  }
  const table = rows.map((row) => columns.map((column) => format(row[column])))
  const widths = columns.map((column, index) => table.reduce(
    (width, cells) => Math.max(width, cells[index].length),
    column.length,
  ))
  const line = (cells) => cells.map((cell, index) => cell.padEnd(widths[index])).join('  ').trimEnd()
  console.log(line(columns))
  console.log(line(widths.map((width) => '-'.repeat(width))))
  for (const cells of table) console.log(line(cells))
  console.log()
}

/** @param value - cell value. @returns string. */
function format(value) {
  if (value === undefined || value === null) return '-'
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
  return String(value)
}
