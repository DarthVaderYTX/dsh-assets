/**
 * Store recovery check: a malformed store.json must be preserved as a backup
 * before the service falls back to an empty store.
 * Run with: node test/recovery.mjs
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAnnotationService } from '../src/host/annotation-service.js';

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'human-intelligence-recovery-'));
const dataDirectory = path.join(temp, 'human-intelligence');
const mediaDirectory = path.join(dataDirectory, 'media');
const storeFile = path.join(dataDirectory, 'store.json');
const broken = '{"version":3,"datasets":';

function check(value, message) {
  if (!value) throw new Error(`FAIL: ${message}`);
  console.log(`ok  ${message}`);
}

const originalError = console.error;
console.error = () => {};

try {
  await fs.mkdir(dataDirectory, { recursive: true });
  await fs.writeFile(storeFile, broken, 'utf8');

  const service = createAnnotationService({ dataDirectory, mediaDirectory });
  await service.ensureLoaded();

  const state = service.getState();
  check(
    state.datasets.length === 0 && state.tasks.length === 0 && state.tools.length === 0,
    'a malformed store falls back to an empty in-memory state',
  );

  const files = await fs.readdir(dataDirectory);
  const backup = files.find((name) => name.startsWith('store.json.corrupt-'));
  check(Boolean(backup), 'a malformed store is copied to a backup file');
  check(
    backup ? (await fs.readFile(path.join(dataDirectory, backup), 'utf8')) === broken : false,
    'the backup preserves the original store bytes',
  );
} finally {
  console.error = originalError;
  await fs.rm(temp, { recursive: true, force: true });
}

console.log('\nStore recovery check passed.');
