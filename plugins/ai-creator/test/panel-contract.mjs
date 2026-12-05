/**
 * End-to-end check of the plugin's HTTP surface without a running Harness.
 *
 * Imports the Host module's pure helpers instead of `apply()` (which needs a
 * Cordis context), so this stays a contract test for the panel's data shapes.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { loadDataset, verifyDataset } from '../src/host/dataset.js';
import { DATA_DIRECTORY } from '../src/host/paths.js';

test('panel state payload pieces are serializable', () => {
  const corpus = loadDataset(DATA_DIRECTORY);
  assert.equal(corpus.error, null);
  const report = verifyDataset(DATA_DIRECTORY, corpus.items);
  const payload = {
    dataset: {
      total: corpus.items.length,
      models: [...new Set(corpus.items.map((item) => item.model))],
      ratios: [...new Set(corpus.items.map((item) => item.ratio))],
      scenes: [...new Set(corpus.items.map((item) => item.scene).filter(Boolean))],
    },
    verify: report.ok,
  };
  const encoded = JSON.stringify(payload);
  assert.ok(encoded.length > 0);
  assert.equal(JSON.parse(encoded).dataset.total, corpus.items.length);
});
