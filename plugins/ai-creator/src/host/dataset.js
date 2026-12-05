/**
 * Reference-dataset access for the ai-creator plugin.
 *
 * The dataset is the Jimeng exploration corpus the skill's collector writes:
 * `data/images/index.json` plus one folder per work. Images are optional on
 * disk (they are git-ignored), so every read tolerates missing files.
 */
import fs from 'node:fs';
import path from 'node:path';

const IMAGE_KINDS = [
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['webp', 'image/webp'],
];
const WORK_ID = /^\d{6,32}$/;

export function loadDataset(dataDirectory) {
  const indexPath = path.join(dataDirectory, 'index.json');
  let rows;
  try {
    rows = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  } catch (error) {
    return { items: [], error: `无法读取索引：${error instanceof Error ? error.message : String(error)}`, invalidRows: 0 };
  }
  if (!Array.isArray(rows)) return { items: [], error: '索引格式不是数组。', invalidRows: 0 };

  const items = [];
  let invalidRows = 0;
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      invalidRows += 1;
      continue;
    }
    const id = String(row.id ?? '').trim();
    if (!WORK_ID.test(id)) {
      invalidRows += 1;
      continue;
    }
    items.push({
      id,
      dir: typeof row.dir === 'string' && row.dir ? row.dir : id,
      prompt: typeof row.prompt === 'string' ? row.prompt : '',
      model: typeof row.model === 'string' ? row.model : '',
      ratio: typeof row.ratio === 'string' ? row.ratio : '',
      size: typeof row.size === 'string' ? row.size : '',
      author: typeof row.author === 'string' ? row.author : '',
      source: typeof row.source === 'string' ? row.source : '',
      scene: typeof row.scene === 'string' ? row.scene : '',
      createdAt: typeof row.created_at === 'string' ? row.created_at : '',
    });
  }
  return { items, error: null, invalidRows };
}

function matches(item, filters) {
  const query = (filters.q || '').trim().toLowerCase();
  if (filters.model && item.model !== filters.model) return false;
  if (filters.ratio && item.ratio !== filters.ratio) return false;
  if (filters.scene === '__none__') {
    if (item.scene) return false;
  } else if (filters.scene && item.scene !== filters.scene) {
    return false;
  }
  if (!query) return true;
  const haystack = `${item.prompt} ${item.model} ${item.author} ${item.id} ${item.scene}`.toLowerCase();
  return haystack.includes(query);
}

export function filterReferences(items, filters = {}) {
  const matched = items.filter((item) => matches(item, filters));
  const offset = Math.max(0, Number(filters.offset) || 0);
  const limit = Math.max(1, Math.min(500, Number(filters.limit) || 60));
  return { total: matched.length, offset, limit, items: matched.slice(offset, offset + limit) };
}

export function summarizeDataset(items) {
  const count = (field) => {
    const buckets = new Map();
    for (const item of items) {
      const key = item[field] || '';
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }
    return [...buckets.entries()]
      .map(([name, value]) => ({ name, count: value }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  };
  return {
    total: items.length,
    models: count('model'),
    ratios: count('ratio'),
    scenes: count('scene'),
  };
}

export function workDirectory(dataDirectory, id) {
  if (!WORK_ID.test(String(id ?? ''))) return null;
  return path.join(dataDirectory, String(id));
}

/** Locate the locally stored original image for one work. */
export function resolveImage(dataDirectory, id) {
  const directory = workDirectory(dataDirectory, id);
  if (!directory) return null;
  for (const [extension, mime] of IMAGE_KINDS) {
    const file = path.join(directory, `image.${extension}`);
    try {
      const stat = fs.statSync(file);
      if (stat.isFile()) return { file, mime, size: stat.size, extension };
    } catch {
      /* try the next extension */
    }
  }
  return null;
}

const META_FIELDS = [
  'id',
  'title',
  'prompt',
  'reference_prompt',
  'model',
  'params',
  'author',
  'stats',
  'categories',
  'created_at',
  'source_page',
  'source_url',
  'references',
  'scene',
];

export function readReferenceMeta(dataDirectory, id) {
  const directory = workDirectory(dataDirectory, id);
  if (!directory) return null;
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(path.join(directory, 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const projected = {};
  for (const field of META_FIELDS) if (meta[field] !== undefined) projected[field] = meta[field];
  const image = resolveImage(dataDirectory, id);
  projected.local_image = image ? { file: `image.${image.extension}`, bytes: image.size } : null;
  return projected;
}

/**
 * Read-only consistency report mirroring the skill's verify-data.mjs checks.
 * Missing originals are warnings (the CLI treats them the same way unless
 * --strict); everything else is a hard problem.
 */
export function verifyDataset(dataDirectory, items, options = {}) {
  const problems = [];
  const warnings = [];
  const seen = new Set();
  if (Number(options.invalidRows) > 0) {
    problems.push({
      kind: 'invalid-index-row',
      id: '',
      message: `索引中有 ${options.invalidRows} 条无法解析或 id 非法的记录`,
    });
  }
  for (const item of items) {
    if (seen.has(item.id)) problems.push({ kind: 'duplicate-id', id: item.id, message: `索引中重复的 id：${item.id}` });
    seen.add(item.id);
    const directory = workDirectory(dataDirectory, item.id);
    if (!directory || !fs.existsSync(directory)) {
      problems.push({ kind: 'missing-directory', id: item.id, message: `缺少作品文件夹：${item.id}` });
      continue;
    }
    if (!resolveImage(dataDirectory, item.id)) {
      warnings.push({ kind: 'missing-image', id: item.id, message: `缺少原图：${item.id}` });
    }
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(directory, 'meta.json'), 'utf8'));
      if (String(meta?.id ?? '') !== item.id) {
        problems.push({ kind: 'meta-mismatch', id: item.id, message: `meta.json 的 id 不一致：${item.id}` });
      }
    } catch {
      problems.push({ kind: 'missing-meta', id: item.id, message: `meta.json 缺失或损坏：${item.id}` });
    }
  }

  let directories = [];
  try {
    directories = fs
      .readdirSync(dataDirectory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && WORK_ID.test(entry.name))
      .map((entry) => entry.name);
  } catch {
    problems.push({ kind: 'missing-dataset', id: '', message: '数据目录不存在。' });
  }
  for (const directory of directories) {
    if (!seen.has(directory)) {
      problems.push({ kind: 'orphan-directory', id: directory, message: `工作目录未登记在索引中：${directory}` });
    }
  }

  return {
    ok: problems.length === 0,
    total: items.length,
    directories: directories.length,
    problems,
    warnings,
  };
}
