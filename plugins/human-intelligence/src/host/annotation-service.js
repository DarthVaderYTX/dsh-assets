/**
 * Annotation service API.
 *
 * Owns the durable annotation model: datasets (with their pending items),
 * annotation tasks, per-task annotation status/result records, and custom
 * annotation tools. Datasets and tasks are separate entities; a task points to
 * one dataset. Every mutation goes through this module; store normalization
 * and the on-disk shape live in store-model.js.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  ANNOTATION_STATUSES,
  MAX_ANNOTATION_BYTES,
  MAX_ITEMS_PER_DATASET,
  MAX_ITEMS_PER_REQUEST,
  MAX_TOOLS,
  MODALITY_TASKS,
  STORE_VERSION,
  STORED_ANNOTATION_STATUS,
  emptyStore,
  fail,
  isRecord,
  normalizeItem,
  normalizeStore,
  normalizeTaskOptions,
  summarizeTask,
  text,
} from './store-model.js';
import { mediaMatchesModality } from './media-types.js';

export { ANNOTATION_STATUSES, MODALITY_TASKS, STORE_VERSION };

export function createAnnotationService(options) {
  const dataDirectory = options.dataDirectory;
  const mediaDirectory = options.mediaDirectory;
  const storeFile = path.join(dataDirectory, 'store.json');
  const store = emptyStore();
  let loadPromise;
  let saveChain = Promise.resolve();
  let lastSaveError = null;

  async function backupCorruptStore() {
    const backupFile = `${storeFile}.corrupt-${Date.now()}`;
    try {
      await fs.copyFile(storeFile, backupFile);
      console.error(`[human-intelligence] backed up the unreadable annotation store to ${backupFile}`);
    } catch (error) {
      console.error('[human-intelligence] could not back up the unreadable annotation store:', error);
    }
  }

  async function ensureLoaded() {
    if (!loadPromise) {
      loadPromise = (async () => {
        let raw;
        try {
          raw = await fs.readFile(storeFile, 'utf8');
        } catch (error) {
          if (!error || error.code !== 'ENOENT') {
            console.error('[human-intelligence] could not read the annotation store:', error);
          }
          return;
        }
        let parsedJson;
        try {
          parsedJson = JSON.parse(raw);
        } catch (error) {
          console.error('[human-intelligence] could not parse the annotation store:', error);
          await backupCorruptStore();
          return;
        }
        if (!isRecord(parsedJson)) {
          console.error('[human-intelligence] annotation store root is not an object.');
          await backupCorruptStore();
          return;
        }
        if (typeof parsedJson.version === 'number' && parsedJson.version > STORE_VERSION) {
          console.error(
            `[human-intelligence] annotation store version ${parsedJson.version} is newer than ${STORE_VERSION}.`,
          );
          await backupCorruptStore();
          return;
        }
        try {
          const parsed = normalizeStore(parsedJson);
          store.version = parsed.version;
          store.datasets = parsed.datasets;
          store.tasks = parsed.tasks;
          store.annotations = parsed.annotations;
          store.tools = parsed.tools;
        } catch (error) {
          console.error('[human-intelligence] could not normalize the annotation store:', error);
          await backupCorruptStore();
        }
      })();
    }
    return loadPromise;
  }

  function persist() {
    const payload = JSON.stringify(store, null, 2);
    const run = saveChain.then(async () => {
      try {
        await fs.mkdir(dataDirectory, { recursive: true });
        const temporary = `${storeFile}.${process.pid}.tmp`;
        await fs.writeFile(temporary, payload, 'utf8');
        await fs.rename(temporary, storeFile);
        lastSaveError = null;
      } catch (error) {
        lastSaveError = error instanceof Error ? error.message : String(error);
        console.error('[human-intelligence] failed to save the annotation store:', error);
        throw error;
      }
    });
    saveChain = run.catch(() => {});
    return run;
  }

  function requireTask(taskId) {
    const task = store.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw fail(404, 'Annotation task not found.');
    return task;
  }

  function requireDataset(datasetId) {
    const dataset = store.datasets.find((candidate) => candidate.id === datasetId);
    if (!dataset) throw fail(404, 'Dataset not found.');
    return dataset;
  }

  function taskDataset(task) {
    const dataset = store.datasets.find((candidate) => candidate.id === task.datasetId);
    if (!dataset) throw fail(500, 'The task dataset is missing.');
    return dataset;
  }

  function requireTaskItem(task, itemId) {
    const dataset = taskDataset(task);
    const item = dataset.items.find((candidate) => candidate.id === itemId);
    if (!item) throw fail(404, 'Dataset item not found.');
    return item;
  }

  function datasetSummary(dataset) {
    return {
      id: dataset.id,
      name: dataset.name,
      description: dataset.description,
      modality: dataset.modality,
      itemCount: dataset.items.length,
      taskCount: store.tasks.reduce((count, task) => count + (task.datasetId === dataset.id ? 1 : 0), 0),
      createdAt: dataset.createdAt,
      updatedAt: dataset.updatedAt,
    };
  }

  function datasetDetail(dataset) {
    return { ...datasetSummary(dataset), items: dataset.items };
  }

  function taskSnapshot(task) {
    const dataset = taskDataset(task);
    const annotations = store.annotations[task.id] || {};
    return { ...task, stats: summarizeTask(task, dataset.items, annotations) };
  }

  function taskDetail(task) {
    const dataset = taskDataset(task);
    const annotations = store.annotations[task.id] || {};
    return {
      task: taskSnapshot(task),
      dataset: {
        ...datasetDetail(dataset),
        annotations,
        stats: summarizeTask(task, dataset.items, annotations),
      },
    };
  }

  function getState() {
    return {
      version: STORE_VERSION,
      datasets: store.datasets.map(datasetSummary),
      tasks: store.tasks.map(taskSnapshot),
      tools: store.tools,
      saveError: lastSaveError,
    };
  }

  function listDatasets() {
    return store.datasets.map(datasetSummary);
  }

  function getDataset(datasetId) {
    return datasetDetail(requireDataset(datasetId));
  }

  function getTask(taskId) {
    return taskDetail(requireTask(taskId));
  }

  function getTaskDataset(taskId) {
    const task = requireTask(taskId);
    const dataset = taskDataset(task);
    const annotations = store.annotations[task.id] || {};
    return {
      ...datasetDetail(dataset),
      annotations,
      stats: summarizeTask(task, dataset.items, annotations),
    };
  }

  function listTools() {
    return store.tools.slice();
  }

  async function createDataset(input) {
    if (!isRecord(input)) throw fail(400, 'A dataset payload is required.');
    const modality = text(input.modality).trim();
    if (!MODALITY_TASKS[modality]) throw fail(400, 'Unknown data modality.');
    const name = text(input.name).trim().slice(0, 200);
    if (name === '') throw fail(400, 'A dataset name is required.');
    const now = Date.now();
    const dataset = {
      id: randomUUID(),
      name,
      description: text(input.description).slice(0, 4_000),
      modality,
      items: [],
      createdAt: now,
      updatedAt: now,
    };
    store.datasets.unshift(dataset);
    await persist();
    return datasetSummary(dataset);
  }

  async function updateDataset(datasetId, patch) {
    const dataset = requireDataset(datasetId);
    if (!isRecord(patch)) throw fail(400, 'A dataset payload is required.');
    if (typeof patch.name === 'string') {
      const name = patch.name.trim().slice(0, 200);
      if (name !== '') dataset.name = name;
    }
    if (typeof patch.description === 'string') dataset.description = patch.description.slice(0, 4_000);
    dataset.updatedAt = Date.now();
    await persist();
    return datasetSummary(dataset);
  }

  function mediaFileInUse(file) {
    for (const dataset of store.datasets) {
      for (const item of dataset.items) {
        if (item.media && item.media.file === file) return true;
      }
    }
    return false;
  }

  async function deleteMediaFiles(files) {
    for (const file of files) {
      if (!file || mediaFileInUse(file)) continue;
      await fs.rm(path.join(mediaDirectory, file), { force: true }).catch(() => {});
    }
  }

  async function deleteDataset(datasetId) {
    const dataset = requireDataset(datasetId);
    const usedBy = store.tasks.filter((task) => task.datasetId === dataset.id);
    if (usedBy.length > 0) {
      throw fail(409, `This dataset is used by ${usedBy.length} annotation task(s). Delete those tasks first.`);
    }
    const files = dataset.items.map((item) => item.media && item.media.file);
    store.datasets = store.datasets.filter((candidate) => candidate.id !== dataset.id);
    await persist();
    await deleteMediaFiles(files);
    return { deleted: true, id: dataset.id };
  }

  async function prepareItems(modality, incoming) {
    if (!Array.isArray(incoming)) throw fail(400, 'An items array is required.');
    if (incoming.length > MAX_ITEMS_PER_REQUEST) {
      throw fail(413, `At most ${MAX_ITEMS_PER_REQUEST} items can be added at once.`);
    }
    const prepared = [];
    for (const candidate of incoming) {
      const item = normalizeItem(modality, { ...(isRecord(candidate) ? candidate : {}), id: randomUUID() });
      if (!item) throw fail(400, 'Every item needs valid text or an uploaded media reference.');
      if (modality !== 'text') {
        if (!mediaMatchesModality(modality, item.media)) {
          throw fail(400, 'Uploaded media does not match the dataset modality.');
        }
        const mediaPath = path.join(mediaDirectory, item.media.file);
        let stat;
        try {
          stat = await fs.stat(mediaPath);
        } catch {
          throw fail(400, 'Uploaded media was not found. Re-upload the file.');
        }
        if (!stat.isFile()) throw fail(400, 'Uploaded media was not found. Re-upload the file.');
        if (stat.size === 0) throw fail(400, 'Uploaded media is empty.');
        item.media.size = stat.size;
      }
      prepared.push(item);
    }
    return prepared;
  }

  async function addDatasetItems(datasetId, incoming) {
    const dataset = requireDataset(datasetId);
    if (dataset.items.length + (Array.isArray(incoming) ? incoming.length : 0) > MAX_ITEMS_PER_DATASET) {
      throw fail(413, `A dataset can hold at most ${MAX_ITEMS_PER_DATASET} items.`);
    }
    const prepared = await prepareItems(dataset.modality, incoming);
    if (dataset.items.length + prepared.length > MAX_ITEMS_PER_DATASET) {
      throw fail(413, `A dataset can hold at most ${MAX_ITEMS_PER_DATASET} items.`);
    }
    dataset.items.push(...prepared);
    dataset.updatedAt = Date.now();
    await persist();
    return { items: prepared, dataset: datasetSummary(dataset) };
  }

  async function deleteDatasetItem(datasetId, itemId) {
    const dataset = requireDataset(datasetId);
    const item = dataset.items.find((candidate) => candidate.id === itemId);
    if (!item) throw fail(404, 'Dataset item not found.');
    dataset.items = dataset.items.filter((candidate) => candidate.id !== itemId);
    dataset.updatedAt = Date.now();
    for (const task of store.tasks) {
      if (task.datasetId === dataset.id && store.annotations[task.id]) {
        delete store.annotations[task.id][itemId];
      }
    }
    await persist();
    if (item.media) await deleteMediaFiles([item.media.file]);
    return {
      deleted: true,
      id: itemId,
      dataset: datasetSummary(dataset),
    };
  }

  async function createTask(input) {
    if (!isRecord(input)) throw fail(400, 'A task payload is required.');
    const modality = text(input.modality).trim();
    const taskId = text(input.task).trim();
    if (!MODALITY_TASKS[modality]) throw fail(400, 'Unknown data modality.');
    if (!MODALITY_TASKS[modality].has(taskId)) throw fail(400, 'Unknown task type for this modality.');
    const toolId = text(input.toolId).trim().slice(0, 120);
    if (toolId !== '') {
      if (toolId.startsWith('preset:')) {
        if (toolId !== `preset:${taskId}`) {
          throw fail(400, 'Annotation tool does not match the task type.');
        }
      } else {
        const tool = store.tools.find((candidate) => candidate.id === toolId);
        if (!tool) throw fail(400, 'Annotation tool not found.');
        if (tool.modality !== modality || tool.task !== taskId) {
          throw fail(400, 'Annotation tool does not match the task.');
        }
      }
    }
    const name = text(input.name).trim().slice(0, 200) || 'Untitled task';
    const requestedDatasetId = text(input.datasetId).trim();
    let dataset;
    if (requestedDatasetId !== '') {
      dataset = store.datasets.find((candidate) => candidate.id === requestedDatasetId);
      if (!dataset) throw fail(400, 'Dataset not found.');
      if (dataset.modality !== modality) throw fail(400, 'Dataset modality does not match the task modality.');
    } else {
      const now = Date.now();
      dataset = {
        id: randomUUID(),
        name: `${name} dataset`.slice(0, 200),
        description: '',
        modality,
        items: [],
        createdAt: now,
        updatedAt: now,
      };
      store.datasets.unshift(dataset);
    }
    const now = Date.now();
    const task = {
      id: randomUUID(),
      name,
      description: text(input.description).slice(0, 4_000),
      modality,
      task: taskId,
      toolId,
      datasetId: dataset.id,
      taskOptions: normalizeTaskOptions(input.taskOptions),
      createdAt: now,
      updatedAt: now,
    };
    store.tasks.unshift(task);
    store.annotations[task.id] = {};
    await persist();
    return taskSnapshot(task);
  }

  async function updateTask(taskId, patch) {
    const task = requireTask(taskId);
    if (!isRecord(patch)) throw fail(400, 'A task payload is required.');
    if (typeof patch.name === 'string') {
      const name = patch.name.trim().slice(0, 200);
      if (name !== '') task.name = name;
    }
    if (typeof patch.description === 'string') task.description = patch.description.slice(0, 4_000);
    if (patch.taskOptions !== undefined) task.taskOptions = normalizeTaskOptions(patch.taskOptions);
    task.updatedAt = Date.now();
    await persist();
    return taskSnapshot(task);
  }

  async function deleteTask(taskId) {
    const task = requireTask(taskId);
    store.tasks = store.tasks.filter((candidate) => candidate.id !== task.id);
    delete store.annotations[task.id];
    await persist();
    return { deleted: true, id: task.id };
  }

  async function saveAnnotation(taskId, itemId, input) {
    const task = requireTask(taskId);
    requireTaskItem(task, itemId);
    if (!isRecord(input)) throw fail(400, 'An annotation payload is required.');
    const current = store.annotations[task.id] ? store.annotations[task.id][itemId] : undefined;
    if (input.expectedRevision !== undefined) {
      const expected = Number(input.expectedRevision);
      if (!Number.isInteger(expected) || expected < 0) {
        throw fail(400, 'expectedRevision must be a non-negative integer.');
      }
      if ((current ? current.revision : 0) !== expected) {
        throw fail(409, 'The annotation was updated by another writer.');
      }
    }
    let value = input.value;
    if (!isRecord(value) && !Array.isArray(value)) value = {};
    let serialized;
    try {
      serialized = JSON.stringify(value);
    } catch {
      throw fail(400, 'The annotation payload must be JSON serializable.');
    }
    if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > MAX_ANNOTATION_BYTES) {
      throw fail(400, 'The annotation payload is too large.');
    }
    let status = current ? current.status : 'draft';
    if (input.status !== undefined) {
      status = text(input.status);
      if (!STORED_ANNOTATION_STATUS.has(status)) throw fail(400, 'Unknown annotation status.');
    }
    const annotation = {
      value,
      status,
      revision: (current ? current.revision : 0) + 1,
      updatedAt: Date.now(),
    };
    store.annotations[task.id] = store.annotations[task.id] || {};
    store.annotations[task.id][itemId] = annotation;
    task.updatedAt = Date.now();
    await persist();
    const dataset = taskDataset(task);
    return {
      annotation,
      stats: summarizeTask(task, dataset.items, store.annotations[task.id] || {}),
    };
  }

  async function setStatus(taskId, itemId, status) {
    const task = requireTask(taskId);
    requireTaskItem(task, itemId);
    if (!ANNOTATION_STATUSES.includes(status)) throw fail(400, 'Unknown annotation status.');
    const current = store.annotations[task.id] ? store.annotations[task.id][itemId] : undefined;
    if (status === 'pending') {
      if (store.annotations[task.id]) delete store.annotations[task.id][itemId];
      task.updatedAt = Date.now();
      await persist();
      const dataset = taskDataset(task);
      return {
        annotation: null,
        stats: summarizeTask(task, dataset.items, store.annotations[task.id] || {}),
      };
    }
    const annotation = {
      value: current ? current.value : {},
      status,
      revision: (current ? current.revision : 0) + 1,
      updatedAt: Date.now(),
    };
    store.annotations[task.id] = store.annotations[task.id] || {};
    store.annotations[task.id][itemId] = annotation;
    task.updatedAt = Date.now();
    await persist();
    const dataset = taskDataset(task);
    return {
      annotation,
      stats: summarizeTask(task, dataset.items, store.annotations[task.id] || {}),
    };
  }

  async function createTool(input) {
    if (!isRecord(input)) throw fail(400, 'A tool payload is required.');
    const modality = text(input.modality).trim();
    const taskId = text(input.task).trim();
    if (!MODALITY_TASKS[modality]) throw fail(400, 'Unknown data modality.');
    if (!MODALITY_TASKS[modality].has(taskId)) throw fail(400, 'Unknown task type for this modality.');
    const name = text(input.name).trim().slice(0, 120);
    if (name === '') throw fail(400, 'A tool name is required.');
    if (store.tools.length >= MAX_TOOLS) throw fail(413, `At most ${MAX_TOOLS} custom tools can be created.`);
    const now = Date.now();
    const tool = {
      id: randomUUID(),
      name,
      modality,
      task: taskId,
      taskOptions: normalizeTaskOptions(input.taskOptions),
      createdAt: now,
      updatedAt: now,
    };
    store.tools.unshift(tool);
    await persist();
    return tool;
  }

  async function deleteTool(toolId) {
    const tool = store.tools.find((candidate) => candidate.id === toolId);
    if (!tool) throw fail(404, 'Annotation tool not found.');
    store.tools = store.tools.filter((candidate) => candidate.id !== tool.id);
    await persist();
    return { deleted: true, id: tool.id };
  }

  function exportTask(taskId) {
    const task = requireTask(taskId);
    const dataset = taskDataset(task);
    const annotations = store.annotations[task.id] || {};
    return {
      format: 'human-intelligence-annotations',
      version: STORE_VERSION,
      exportedAt: new Date().toISOString(),
      task: taskSnapshot(task),
      dataset: datasetSummary(dataset),
      stats: summarizeTask(task, dataset.items, annotations),
      items: dataset.items.map((item) => ({ ...item, annotation: annotations[item.id] || null })),
    };
  }

  return {
    ensureLoaded,
    getState,
    listDatasets,
    getDataset,
    createDataset,
    updateDataset,
    deleteDataset,
    addDatasetItems,
    deleteDatasetItem,
    getTask,
    getTaskDataset,
    createTask,
    updateTask,
    deleteTask,
    saveAnnotation,
    setStatus,
    listTools,
    createTool,
    deleteTool,
    exportTask,
  };
}
