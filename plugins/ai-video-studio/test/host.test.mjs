/**
 * ai-video-studio host test entry point.
 *
 * Runs with `node test/host.test.mjs` from the plugin directory. Every test
 * uses a throwaway workspace and injected fake provider/LLM/credentials; no
 * network calls or paid generation ever happen here.
 */
import { runTests } from './host-harness.mjs';
import './host-compiler.test.mjs';
import './host-adapter.test.mjs';
import './host-breakdown.test.mjs';
import './host-api.test.mjs';
import './host-jobs.test.mjs';
import './host-plugin.test.mjs';

const result = await runTests();
if (result.failed > 0) process.exitCode = 1;
