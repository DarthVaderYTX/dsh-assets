#!/usr/bin/env node
/**
 * Cross-platform launcher for the dsh-perf-profiler test suite.
 *
 * The suite imports the real Cordis/tools/commands modules from the installed
 * DSH ASAR, which requires the Electron executable running as Node
 * (`ELECTRON_RUN_AS_NODE=1`). Run this through `npm test` / `pnpm test`, or call
 * `test/run.mjs` directly with those environment variables.
 *
 * `DSH_NODE_EXECUTABLE` selects the installed Electron executable; additional
 * arguments are forwarded to `run.mjs` (for example `--filter=JSONL`).
 */

import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const executable = process.env.DSH_NODE_EXECUTABLE || (process.versions.electron ? process.execPath : undefined)
if (executable === undefined || executable.length === 0) {
  console.error(
    'dsh-perf-profiler tests need the DeepSeek Harness Electron executable.\n'
    + 'Set DSH_NODE_EXECUTABLE to the installed executable (for example '
    + '"D:\\Software\\DeepSeek Harness\\DeepSeek Harness.exe") and run again, or run test/run.mjs '
    + 'directly with ELECTRON_RUN_AS_NODE=1 and DSH_NODE_EXECUTABLE set.',
  )
  process.exit(1)
}

const child = spawn(executable, [join(here, 'run.mjs'), ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
})
child.on('error', (error) => {
  console.error(`cannot launch ${executable}: ${error.message}`)
  process.exit(1)
})
child.on('exit', (code, signal) => {
  if (signal !== null) {
    console.error(`test run terminated by ${signal}`)
    process.exit(1)
  }
  process.exit(code ?? 1)
})
