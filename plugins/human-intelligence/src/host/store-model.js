/**
 * Annotation store model.
 *
 * Pure constants, normalization, and summaries shared by the annotation
 * service. Keeping these functions free of file I/O makes the durable store
 * shape easy to reason about and test.
 */
import { randomUUID } from 'node:crypto';

export const STORE_VERSION = 3;
export const ANNOTATION_STATUSES = ['pending', 'draft', 'done', 'skipped'];
export const MODALITY_TASKS = {
  text: new Set(['text-classification', 'text-entity', 'text-rating', 'text-ranking']),
  image: new Set(['image-classification', 'image-bbox']),
  video: new Set(['video-classification', 'video-segment']),
};

export const STORED_ANNOTATION_STATUS = new Set(['draft', 'done', 'skipped']);
const MAX_TEXT_CHARS = 400_000;
export const MAX_ANNOTATION_BYTES = 1 * 1024 * 1024;
export const MAX_ITEMS_PER_DATASET = 50_000;
export const MAX_ITEMS_PER_REQUEST = 1_000;
const MAX_TASK_OPTIONS = 40;
export const MAX_TOOLS = 200;

export function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function text(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

export function finiteNumber(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function emptyStore() {
  return { version: STORE_VERSION, datasets: [], tasks: [], annotations: {}, tools: [] };
}

export function normalizeTaskOptions(value) {
  if (!isRecord(value)) return {};
  const output = {};
  for (const key of Object.keys(value).slice(0, MAX_TASK_OPTIONS)) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(key)) continue;
    const candidate = value[key];
    if (typeof candidate === 'string') {
      output[key] = candidate.slice(0, 2_000);
    } else if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      output[key] = candidate;
    } else if (typeof candidate === 'boolean') {
      output[key] = candidate;
    } else if (Array.isArray(candidate)) {
      output[key] = candidate
        .filter((entry) => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, 200)
        .map((entry) => entry.slice(0, 200));
    }
  }
  return output;
}

function normalizeTask(value) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const modality = text(value.modality).trim();
  const task = text(value.task).trim();
  const tasks = MODALITY_TASKS[modality];
  if (!tasks || !tasks.has(task)) return null;
  const now = Date.now();
  return {
    id,
    name: text(value.name, 'Untitled task').trim().slice(0, 200) || 'Untitled task',
    description: text(value.description).slice(0, 4_000),
    modality,
    task,
    toolId: text(value.toolId).trim().slice(0, 120),
    datasetId: text(value.datasetId).trim(),
    taskOptions: normalizeTaskOptions(value.taskOptions),
    createdAt: finiteNumber(value.createdAt, now),
    updatedAt: finiteNumber(value.updatedAt, now),
  };
}

function normalizeTool(value) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '' || id.startsWith('preset:')) return null;
  const modality = text(value.modality).trim();
  const task = text(value.task).trim();
  const tasks = MODALITY_TASKS[modality];
  if (!tasks || !tasks.has(task)) return null;
  const now = Date.now();
  return {
    id,
    name: text(value.name, 'Untitled tool').trim().slice(0, 120) || 'Untitled tool',
    modality,
    task,
    taskOptions: normalizeTaskOptions(value.taskOptions),
    createdAt: finiteNumber(value.createdAt, now),
    updatedAt: finiteNumber(value.updatedAt, now),
  };
}

function safeMediaName(value) {
  const base = text(value)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  return base || 'data';
}

function normalizeMedia(value) {
  if (!isRecord(value)) return null;
  const file = text(value.file).trim();
  if (!/^[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i.test(file)) return null;
  return {
    file,
    name: safeMediaName(value.name),
    mime: text(value.mime).split(';')[0].trim().toLowerCase().slice(0, 120),
    size: Math.max(0, Math.floor(finiteNumber(value.size))),
  };
}

export function normalizeItem(modality, value) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const base = {
    id,
    name: safeMediaName(value.name),
    createdAt: finiteNumber(value.createdAt, Date.now()),
  };
  if (modality === 'text') {
    const content = text(value.text);
    if (content.trim() === '') return null;
    return { ...base, text: content.slice(0, MAX_TEXT_CHARS) };
  }
  const media = normalizeMedia(value.media);
  if (!media) return null;
  return { ...base, media };
}

function normalizeDataset(value) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const modality = text(value.modality).trim();
  if (!MODALITY_TASKS[modality]) return null;
  const now = Date.now();
  const items = [];
  const seen = new Set();
  for (const rawItem of Array.isArray(value.items) ? value.items : []) {
    const item = normalizeItem(modality, rawItem);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return {
    id,
    name: text(value.name, 'Untitled dataset').trim().slice(0, 200) || 'Untitled dataset',
    description: text(value.description).slice(0, 4_000),
    modality,
    items,
    createdAt: finiteNumber(value.createdAt, now),
    updatedAt: finiteNumber(value.updatedAt, now),
  };
}

function normalizeAnnotation(value) {
  if (!isRecord(value)) return null;
  let status = text(value.status, 'draft');
  if (status === 'in_progress') status = 'draft';
  if (!STORED_ANNOTATION_STATUS.has(status)) status = 'draft';
  let payload = value.value;
  if (!isRecord(payload) && !Array.isArray(payload)) payload = {};
  let serialized;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return null;
  }
  if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > MAX_ANNOTATION_BYTES) {
    return null;
  }
  return {
    value: payload,
    status,
    revision: Math.max(1, Math.floor(finiteNumber(value.revision, 1))),
    updatedAt: finiteNumber(value.updatedAt, Date.now()),
  };
}

export function normalizeStore(raw) {
  const store = emptyStore();
  if (!isRecord(raw)) return store;

  const datasetIds = new Set();
  for (const candidate of Array.isArray(raw.datasets) ? raw.datasets : []) {
    const dataset = normalizeDataset(candidate);
    if (!dataset || datasetIds.has(dataset.id)) continue;
    datasetIds.add(dataset.id);
    store.datasets.push(dataset);
  }

  const legacyItems = isRecord(raw.items) ? raw.items : {};
  const rawTasks = Array.isArray(raw.tasks) ? raw.tasks : Array.isArray(raw.projects) ? raw.projects : [];
  const rawAnnotations = isRecord(raw.annotations) ? raw.annotations : {};
  const taskIds = new Set();

  for (const candidate of rawTasks) {
    const task = normalizeTask(candidate);
    if (!task || taskIds.has(task.id)) continue;
    taskIds.add(task.id);

    let dataset = task.datasetId ? store.datasets.find((entry) => entry.id === task.datasetId) : undefined;
    if (!dataset || dataset.modality !== task.modality) {
      const items = [];
      const seenItems = new Set();
      for (const rawItem of Array.isArray(legacyItems[task.id]) ? legacyItems[task.id] : []) {
        const item = normalizeItem(task.modality, rawItem);
        if (!item || seenItems.has(item.id)) continue;
        seenItems.add(item.id);
        items.push(item);
      }
      let datasetId = task.datasetId && !datasetIds.has(task.datasetId) ? task.datasetId : randomUUID();
      while (datasetIds.has(datasetId)) datasetId = randomUUID();
      dataset = {
        id: datasetId,
        name: `${task.name} dataset`,
        description: '',
        modality: task.modality,
        items,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      };
      datasetIds.add(dataset.id);
      store.datasets.push(dataset);
      task.datasetId = dataset.id;
    }

    store.tasks.push(task);
    const itemIds = new Set(dataset.items.map((item) => item.id));
    store.annotations[task.id] = {};
    const annotations = isRecord(rawAnnotations[task.id]) ? rawAnnotations[task.id] : {};
    for (const [itemId, rawAnnotation] of Object.entries(annotations)) {
      if (!itemIds.has(itemId)) continue;
      const annotation = normalizeAnnotation(rawAnnotation);
      if (annotation) store.annotations[task.id][itemId] = annotation;
    }
  }

  const rawTools = Array.isArray(raw.tools) ? raw.tools : [];
  const seenTools = new Set();
  for (const candidate of rawTools) {
    const tool = normalizeTool(candidate);
    if (!tool || seenTools.has(tool.id)) continue;
    seenTools.add(tool.id);
    store.tools.push(tool);
  }
  return store;
}

export function summarizeTask(task, items, annotations) {
  let done = 0;
  let skipped = 0;
  let draft = 0;
  for (const item of items) {
    const annotation = annotations[item.id];
    if (!annotation) continue;
    if (annotation.status === 'done') done += 1;
    else if (annotation.status === 'skipped') skipped += 1;
    else draft += 1;
  }
  const total = items.length;
  const reviewed = done + skipped;
  return {
    total,
    done,
    skipped,
    draft,
    pending: Math.max(0, total - reviewed - draft),
    todo: Math.max(0, total - reviewed),
    progress: total === 0 ? 0 : reviewed / total,
  };
}
