/**
 * Minimal ordered test runner for the dsh-perf-profiler suite.
 *
 * No npm dependencies: tests register themselves with {@link test} inside a
 * {@link suite}, and {@link runRegistered} executes them sequentially so the
 * shared `performance.now` / `Math.random` / `console.warn` stubs cannot
 * overlap. A failing assertion prints its message and stack; the process exit
 * code is set by the entrypoint.
 */

const registry = []
let currentGroup = 'general'

/**
 * Group the tests registered by `body` under a display name.
 * @param name - group heading.
 * @param body - registers tests synchronously.
 */
export function suite(name, body) {
  const previous = currentGroup
  currentGroup = name
  try {
    body()
  } finally {
    currentGroup = previous
  }
}

/**
 * Register one test.
 * @param name - test name.
 * @param fn - async or sync test body; throw to fail.
 */
export function test(name, fn) {
  registry.push({ group: currentGroup, name, fn })
}

function indent(text, prefix = '        ') {
  return String(text).split('\n').map((line) => prefix + line).join('\n')
}

function formatFailure(error) {
  const name = error?.name ?? 'Error'
  const message = error?.message ?? String(error)
  const stack = typeof error?.stack === 'string' ? error.stack : ''
  // Drop the first stack line when it is just "Name: message"; keep frames.
  const frames = stack.split('\n').slice(1).filter((line) => line.trim().startsWith('at '))
  return [`${name}: ${message}`, ...frames].join('\n')
}

/**
 * Run registered tests in order.
 * @param options - optional `filter` substring matched against `group: name`.
 * @returns counts and whether the run failed.
 */
export async function runRegistered(options = {}) {
  const filter = options.filter
  const selected = filter === undefined
    ? registry
    : registry.filter((item) => `${item.group}: ${item.name}`.toLowerCase().includes(filter.toLowerCase()))
  const startedAt = Date.now()
  let passed = 0
  let failed = 0
  let lastGroup
  console.log(`dsh-perf-profiler test suite — ${selected.length} test(s)${filter ? ` matching ${JSON.stringify(filter)}` : ''}`)
  for (const item of selected) {
    if (item.group !== lastGroup) {
      console.log(`\n[${item.group}]`)
      lastGroup = item.group
    }
    const started = Date.now()
    try {
      await item.fn()
      passed += 1
      console.log(`  PASS  ${item.name}  (${Date.now() - started}ms)`)
    } catch (error) {
      failed += 1
      console.log(`  FAIL  ${item.name}  (${Date.now() - started}ms)`)
      console.log(indent(formatFailure(error)))
    }
  }
  console.log(`\nRESULT: ${passed} passed, ${failed} failed, ${selected.length} total (${Date.now() - startedAt}ms)`)
  return { passed, failed, total: selected.length, ok: failed === 0 }
}

/** Number of registered tests (used by the entrypoint for sanity checks). */
export function registeredCount() {
  return registry.length
}
