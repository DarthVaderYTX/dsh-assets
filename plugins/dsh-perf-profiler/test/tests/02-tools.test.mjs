/**
 * Tool integration: registration of the profiler's own tools, model-facing
 * parameter schemas, ownership attribution and body timing for tools
 * registered before/after mount, and restoration of the patched registry.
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

/**
 * Build a minimal DSH 0.3 tool definition (raw JSON Schema parameters plus the
 * mandatory `output` declaration) accepted by the real ToolsService.
 */
function toolDefinition(name, body) {
  return {
    name,
    description: `test tool ${name}`,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute() {
      return body()
    },
  }
}

const toolRows = async (h) => parseTail(await h.perfText('tail 50')).rows.filter((row) => row.kind === 'tool')

suite('tool integration', () => {
  test('registers perf_report and perf_tail on the real tool registry', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler()
      const names = h.root.tools.getAll().map((definition) => definition.name)
      deepEqual(
        names.filter((name) => name === 'perf_report' || name === 'perf_tail').sort(),
        ['perf_report', 'perf_tail'],
        'both profiler tools are registered in the real registry',
      )

      const report = h.root.tools.get('perf_report')
      equal(typeof report.execute, 'function', 'perf_report has an execute function')
      equal(typeof report.output?.render, 'function', 'perf_report declares output.render')
      deepEqual(report.output.render({}, 'hello'), [{ type: 'text', text: 'hello' }], 'output.render projects text')
      includes(report.description, 'Show', 'perf_report description')

      const tail = h.root.tools.get('perf_tail')
      equal(typeof tail.execute, 'function', 'perf_tail has an execute function')
      includes(tail.description, 'most recent', 'perf_tail description')
    })
  })

  test('serves perf_report and perf_tail through the real tool execution pipeline', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler()
      const report = await h.callTool('perf_report', {}, { callId: 'call-report' })
      includes(report.text, 'perf-profiler · samples=', 'report header through the pipeline')
      includes(report.text, 'no samples yet', 'first report has no samples yet')
      const tail = await h.callTool('perf_tail', { limit: 5 }, { callId: 'call-tail' })
      ok(tail.text.length > 0, 'perf_tail returns text through the pipeline')
    })
  })

  test('exposes model-facing JSON Schema parameters for both tools', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler()
      const report = h.root.tools.get('perf_report')
      equal(report.parameters.type, 'object', 'perf_report parameters must be an object-rooted JSON Schema')
      ok(report.parameters.properties, 'perf_report parameters must declare properties')
      deepEqual(
        Object.keys(report.parameters.properties).sort(),
        ['kind', 'reset', 'top'],
        'perf_report parameter properties',
      )
      deepEqual(report.parameters.properties.kind.enum, ['all', 'hook', 'tool'], 'perf_report kind enum')
      equal(report.parameters.properties.top.type, 'number', 'perf_report top type')
      equal(report.parameters.properties.reset.type, 'boolean', 'perf_report reset type')

      const tail = h.root.tools.get('perf_tail')
      equal(tail.parameters.type, 'object', 'perf_tail parameters must be an object-rooted JSON Schema')
      ok(tail.parameters.properties, 'perf_tail parameters must declare properties')
      deepEqual(
        Object.keys(tail.parameters.properties).sort(),
        ['kind', 'limit', 'minMs', 'plugin'],
        'perf_tail parameter properties',
      )
      equal(tail.parameters.properties.limit.type, 'number', 'perf_tail limit type')
      equal(tail.parameters.properties.minMs.type, 'number', 'perf_tail minMs type')
      equal(tail.parameters.properties.plugin.type, 'string', 'perf_tail plugin type')
    })
  })

  test('records ownership of a tool registered after mount and times its body', async () => {
    await withHarness({}, async (h) => {
      await h.mountProfiler()
      await h.registerPlugin('plugin-tools', (c) => {
        c.tools.register(toolDefinition('tool_d', () => {
          h.advance(25)
          return 'tool-d-result'
        }))
      })

      includes(await h.perfText('status'), 'tool owners known: 1', 'register patch records the owning plugin')

      const { text } = await h.callTool('tool_d', {}, { callId: 'call-tool-1' })
      equal(text, 'tool-d-result', 'tool result passes through unchanged')

      const rows = await toolRows(h)
      deepEqual(
        rows.map((row) => [row.plugin, row.target, row.excl, row.incl, row.callId]),
        [['plugin-tools', 'tool_d', 25, 25, 'call-tool-1']],
        'the tool body is timed and attributed to the registering plugin',
      )

      const report = parseReport(await h.perfText('report'))
      const row = report.rows.find((entry) => entry.kind === 'tool' && entry.target === 'tool_d')
      ok(row, 'perf_report contains a tool row for tool_d')
      equal(row.plugin, 'plugin-tools', 'tool row plugin')
      equal(row.fn, 'execute:tool_d', 'tool row fn label')
      equal(row.n, 1, 'tool row count')
      equal(row.total, 25, 'tool row total exclusive ms')
    })
  })

  test('attributes pre-existing tools through toolOwners and reports unmapped ones as unknown', async () => {
    await withHarness({}, async (h) => {
      await h.registerPlugin('plugin-legacy', (c) => {
        c.tools.register(toolDefinition('tool_early', () => {
          h.advance(11)
          return 'early'
        }))
        c.tools.register(toolDefinition('tool_unmapped', () => {
          h.advance(12)
          return 'unmapped'
        }))
      })
      await h.mountProfiler({ toolOwners: { tool_early: 'legacy-plugin' } })

      await h.callTool('tool_early', {}, { callId: 'call-early' })
      await h.callTool('tool_unmapped', {}, { callId: 'call-unmapped' })

      const rows = await toolRows(h)
      deepEqual(
        rows.map((row) => [row.plugin, row.target, row.excl, row.callId]),
        [
          ['legacy-plugin', 'tool_early', 11, 'call-early'],
          ['(unknown)', 'tool_unmapped', 12, 'call-unmapped'],
        ],
        'toolOwners maps names registered before mount; unmapped tools fall back to (unknown)',
      )
    })
  })

  test('unload removes the tools.register patch', async () => {
    await withHarness({}, async (h) => {
      const originalRegister = h.tools.register
      const profilerFiber = await h.mountProfiler()
      ok(h.tools.register !== originalRegister, 'tools.register is patched while the profiler is mounted')

      await profilerFiber.dispose()

      // The patch must be gone: a leftover wrapper would keep reporting into the
      // unloaded profiler state and would show its own function name here.
      equal(h.tools.register.name, 'register', 'the profiler patch is removed from tools.register on unload')

      await h.registerPlugin('plugin-after', (c) => {
        c.tools.register(toolDefinition('tool_after', () => {
          h.advance(3)
          return 'after'
        }))
      })
      const { text } = await h.callTool('tool_after', {})
      equal(text, 'after', 'tools can still be registered and executed after the profiler unloads')
    })
  })

  test('unload removes the profiler tools from the registry', async () => {
    await withHarness({}, async (h) => {
      const profilerFiber = await h.mountProfiler()
      ok(h.root.tools.getAll().some((definition) => definition.name === 'perf_report'), 'perf_report registered')
      ok(h.root.tools.getAll().some((definition) => definition.name === 'perf_tail'), 'perf_tail registered')

      await profilerFiber.dispose()

      const names = h.root.tools.getAll().map((definition) => definition.name)
      ok(!names.includes('perf_report'), 'perf_report is unregistered on unload')
      ok(!names.includes('perf_tail'), 'perf_tail is unregistered on unload')
      let report
      try {
        report = await h.callTool('perf_report', {})
      } catch {
        report = undefined
      }
      equal(report, undefined, 'calling perf_report after unload must fail as an unknown tool')
    })
  })

  test('mounts without a tools service and still profiles hooks', async () => {
    await withHarness({ tools: false, commands: true }, async (h) => {
      await h.registerPlugin('plugin-before', (c) => {
        c.on('tools/execute', function beforeHook(exec, next) {
          h.advance(3)
          return next()
        })
      })

      const profilerFiber = await h.mountProfiler({})
      ok(profilerFiber, 'profiler mounts when no tools service is composed')

      h.waterfall('tools/execute', { callId: 'c-no-tools' }, () => undefined)
      const rows = parseTail(await h.perfText('tail 10')).rows
      deepEqual(
        rows.map((row) => [row.plugin, row.target, row.excl]),
        [['plugin-before', 'tools/execute', 3]],
        'hook profiling works without a tools service',
      )
      includes(await h.perfText('status'), 'tool owners known: 0', 'status reports no known tool owners')
    })
  })
})
