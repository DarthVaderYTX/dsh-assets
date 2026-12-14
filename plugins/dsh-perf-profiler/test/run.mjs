#!/usr/bin/env node
/**
 * Entry point for the dsh-perf-profiler test suite.
 *
 * Run it with the installed Electron executable in Node mode so the suite can
 * import the real `@deepseek-ai/cordis`, `dsh-tools` and `dsh-commands`
 * packages from the DSH ASAR:
 *
 *   $env:ELECTRON_RUN_AS_NODE='1'; & $env:DSH_NODE_EXECUTABLE test/run.mjs
 *
 * Optional arguments:
 *   --filter=<substring>   only run tests whose "group: name" contains it.
 *
 * Exit code is 0 when every test passes and 1 otherwise.
 */

import { describeEnvironment } from './lib/harness.mjs'
import { runRegistered } from './lib/runner.mjs'
import './tests/01-hooks.test.mjs'
import './tests/02-tools.test.mjs'
import './tests/03-report.test.mjs'
import './tests/04-logging.test.mjs'
import './tests/05-analyze.test.mjs'
import './tests/06-command.test.mjs'
import './tests/07-lifecycle.test.mjs'

const filterArg = process.argv.slice(2).find((arg) => arg.startsWith('--filter='))
const filter = filterArg === undefined ? undefined : filterArg.slice('--filter='.length)

console.log('dsh-perf-profiler test suite')
try {
  console.log(`  ${String(await describeEnvironment()).replace(/\n/g, '\n  ')}`)
  console.log()
} catch (error) {
  console.error(error?.message ?? String(error))
  process.exitCode = 1
}

if (process.exitCode !== 1) {
  const result = await runRegistered({ filter })
  process.exitCode = result.ok ? 0 : 1
}
