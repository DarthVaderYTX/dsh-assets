/**
 * Client task-module checks that do not need a browser.
 *
 * The browser modules are plain scripts concatenated into one factory, so the
 * test evaluates them in a VM with small React/UI stubs and exercises only the
 * pure parts: paste parsing, initial values, and validators.
 * Run with: node test/client.mjs
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const client = path.join(root, 'src', 'client');

const context = vm.createContext({
  console,
  AnnotationApi: { media: { url: (file) => `/media/${file}` } },
});

await vm.runInContext(
  await readFile(path.join(client, 'core', 'util.js'), 'utf8'),
  context,
  { filename: 'core/util.js' },
);

const taskFiles = [
  'modalities/text/tasks/classification.js',
  'modalities/text/tasks/entity.js',
  'modalities/text/tasks/ranking.js',
  'modalities/image/tasks/classification.js',
  'modalities/image/tasks/bbox.js',
  'modalities/video/tasks/classification.js',
  'modalities/video/tasks/segments.js',
];

for (const relative of taskFiles) {
  await vm.runInContext(
    await readFile(path.join(client, relative), 'utf8'),
    context,
    { filename: relative },
  );
}

await vm.runInContext(
  await readFile(path.join(client, 'workbench-shared.js'), 'utf8'),
  context,
  { filename: 'workbench-shared.js' },
);

await vm.runInContext(
  await readFile(path.join(client, 'datasets-home.js'), 'utf8'),
  context,
  { filename: 'datasets-home.js' },
);

await vm.runInContext(
  await readFile(path.join(client, 'tools-home.js'), 'utf8'),
  context,
  { filename: 'tools-home.js' },
);

function check(value, message) {
  if (!value) throw new Error(`FAIL: ${message}`);
  console.log(`ok  ${message}`);
}

const h = () => null;
const React = {
  useMemo: (factory) => factory(),
  useRef: (value) => ({ current: value }),
  useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
};
const ui = {
  Icon: () => null,
  IconButton: () => null,
  Badge: () => null,
  Button: () => null,
};
const create = (name) => vm.runInContext(name, context)({ h, React, ui });
const t = (key) => key;

const ranking = create('createTextRankingTask');
const entity = create('createTextEntityTask');
const bbox = create('createImageBboxTask');
const segments = create('createVideoSegmentTask');
const textClassification = create('createTextClassificationTask');
const imageClassification = create('createImageClassificationTask');
const videoClassification = create('createVideoClassificationTask');

context.window = { innerWidth: 1200, localStorage: { getItem: () => null } };
check(vm.runInContext('initialRailWidth()', context) === 264, 'rail width uses the default when storage is empty');
context.window.localStorage.getItem = () => '200';
check(vm.runInContext('initialRailWidth()', context) === 200, 'rail width restores a stored width');

check(
  vm.runInContext('formatClock(2.3)', context) === '00:02.3' &&
    vm.runInContext('formatClock(59.9)', context) === '00:59.9' &&
    vm.runInContext('formatClock(65.3)', context) === '01:05.3',
  'clock formatting keeps the tenths digit',
);

check(
  vm.runInContext('choiceValue(3)', context) === '3' &&
    vm.runInContext('choiceLabel(10, (key) => key)', context) === '10',
  'numeric select choices keep their labels and values',
);

const searchableItem = {
  id: '00000000-0000-0000-0000-000000000000',
  name: 'alpha',
  text: 'beta',
  createdAt: 1234567890,
  media: { file: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png', name: 'photo.png', mime: 'image/png' },
};
check(
  vm.runInContext('itemSearchText(__item)', Object.assign(context, { __item: searchableItem })).includes('alpha') &&
    vm.runInContext('itemSearchText(__item)', context).includes('photo.png') &&
    !vm.runInContext('itemSearchText(__item)', context).includes('00000000'),
  'item search ignores identifiers and timestamps',
);

check(
  vm.runInContext('buildDatasetItems("42")', context).length === 1 &&
    vm.runInContext('buildDatasetItems("42")', context)[0].text === '42',
  'dataset import keeps JSON primitive values as text',
);

check(
  vm.runInContext('buildDatasetItems(\'{"foo":"bar"}\')', context).length === 1 &&
    vm.runInContext('buildDatasetItems(\'{"foo":"bar"}\')', context)[0].name === '#1',
  'dataset import uses a language-neutral fallback name',
);

const rankingGroups = vm.runInContext(
  `buildDatasetItems(${JSON.stringify('A | https://a | body\n\nB | https://b | body2')})`,
  context,
);
check(
  rankingGroups.length === 2 &&
    JSON.parse(rankingGroups[0].text).candidates[0].url === 'https://a' &&
    JSON.parse(rankingGroups[1].text).candidates[0].url === 'https://b',
  'dataset import accepts blank-line ranking groups',
);

const imported = ranking.parsePaste(
  JSON.stringify({
    query: 'best running shoes',
    requestTime: '2025-06-01 09:15:00',
    market: 'United States',
    location: 'New York',
    language: 'en-US',
    device: 'Mobile',
    searchEngine: 'Google',
    queryIntent: 'Commercial',
    candidates: [{ title: 'A', url: 'https://example.com/a', body: 'A body' }],
  }),
  t,
);
const importedItem = JSON.parse(imported[0].text);
check(
  importedItem.language === 'en-US' &&
    importedItem.device === 'Mobile' &&
    importedItem.searchEngine === 'Google' &&
    importedItem.queryIntent === 'Commercial',
  'ranking import keeps all query information fields',
);

const aliased = JSON.parse(
  ranking.parsePaste(
    JSON.stringify({
      query: 'q',
      lang: 'zh-CN',
      deviceType: 'Desktop',
      search_engine: 'Bing',
      intent: 'Navigational',
      candidates: [{ title: 'B', url: 'https://example.com/b' }],
    }),
    t,
  )[0].text,
);
check(
  aliased.language === 'zh-CN' &&
    aliased.device === 'Desktop' &&
    aliased.searchEngine === 'Bing' &&
    aliased.queryIntent === 'Navigational',
  'ranking import accepts query field aliases',
);

const grouped = ranking.parsePaste(
  'First | https://example.com/1 | One\n\nSecond | https://example.com/2 | Two',
  t,
);
check(grouped.length === 2, 'ranking paste keeps blank-line groups');

const assigned = { buckets: { candidates: [], perfect: ['c1'], excellent: [], good: [], fair: [], bad: [] } };
check(ranking.validate(assigned) === null, 'ranking completes when every bucket has a candidate');
check(
  ranking.validate({ buckets: { candidates: ['c2'], perfect: ['c1'], excellent: [], good: [], fair: [], bad: [] } }) ===
    'task.webRanking.remaining',
  'ranking completion requires all candidates to be assigned',
);

check(
  ranking.initial({}, { text: JSON.stringify({ query: 'q', candidates: [] }) }).buckets.candidates.length === 0,
  'ranking keeps a valid JSON item with no candidates empty',
);

const rankingItem = {
  text: JSON.stringify({
    candidates: [
      { id: 'c0', title: 'A' },
      { id: 'c1', title: 'B' },
    ],
  }),
};
check(
  ranking.validate(
    { buckets: { candidates: [], perfect: ['c0', 'c1'], excellent: [], good: [], fair: [], bad: [] } },
    undefined,
    rankingItem,
  ) === null &&
    ranking.validate(
      { order: [0], buckets: { candidates: ['c0', 'c1'] } },
      undefined,
      rankingItem,
    ) === 'task.webRanking.remaining' &&
    ranking.validate(
      { buckets: { candidates: [], perfect: ['bogus'] } },
      undefined,
      rankingItem,
    ) === 'task.webRanking.remaining',
  'ranking validation checks assignments against the item candidates',
);

const rankingFields = ranking.fieldChoices([
  {
    text: JSON.stringify({
      query: 'q',
      lang: 'en-US',
      deviceType: 'Mobile',
      search_engine: 'Google',
      intent: 'Commercial',
      candidates: [{ title: 'A', url: 'https://example.com/a' }],
    }),
  },
  {
    text: JSON.stringify({
      query: 'q2',
      market: 'US',
      candidates: [{ title: 'B', url: 'https://example.com/b' }],
    }),
  },
]);
check(
  rankingFields &&
    rankingFields.queryFields.map((choice) => choice.value).join(',') ===
      'query,market,language,device,searchEngine,queryIntent' &&
    rankingFields.listFields.some((choice) => choice.value === 'candidateCount') &&
    ranking.fieldChoices([]) === null,
  'ranking field choices are derived from dataset items',
);

const fieldChoices = {
  queryFields: [{ value: 'query' }, { value: 'language' }],
  listFields: [{ value: 'query' }, { value: 'language' }, { value: 'candidateCount' }],
};
const formTask = vm.runInContext(
  'taskWithOptionChoices(__task, __choices)',
  Object.assign(context, { __task: ranking, __choices: fieldChoices }),
);
const reconciled = vm.runInContext(
  'reconcileTaskOptionValues(__task, { queryFields: ["query", "requestTime", "market", "location"], listFields: ["query", "candidateCount"] }, __choices)',
  context,
);
check(
  formTask.options.find((field) => field.key === 'queryFields').choices.length === 2 &&
    reconciled.queryFields.join(',') === 'query' &&
    reconciled.listFields.join(',') === 'query,candidateCount',
  'ranking task options reconcile with dataset-derived field choices',
);

check(
  entity.validate({ spans: [{ start: 0, end: 2, label: '人名', text: '张三' }] }) === null &&
    entity.validate({ spans: [{ start: Number.NaN, end: 2 }] }) === 'task.textEntity.required' &&
    entity.validate({ spans: [{ start: 2, end: 2 }] }) === 'task.textEntity.required',
  'entity completion rejects malformed spans',
);

check(
  bbox.validate({ boxes: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: '目标' }] }) === null &&
    bbox.validate({ boxes: [{ x: 0.1, y: 0.1, w: 0, h: 0.2 }] }) === 'task.imageBbox.required',
  'bbox completion rejects zero-size boxes',
);

check(
  segments.validate({ segments: [{ start: 0, end: 1.5, label: '片段' }] }) === null &&
    segments.validate({ segments: [{ start: 1.5, end: 1.5 }] }) === 'task.videoSegment.required' &&
    segments.validate({ segments: [{ start: -1, end: 0 }] }) === 'task.videoSegment.required',
  'segment completion rejects empty ranges',
);

check(
  textClassification.validate({ label: '正面' }) === null &&
    textClassification.validate({ label: '   ' }) === 'task.textClassification.required' &&
    imageClassification.validate({ label: '' }) === 'task.imageClassification.required' &&
    videoClassification.validate({ label: ' ' }) === 'task.videoClassification.required',
  'classification completion rejects blank labels',
);

check(
  textClassification.options.some((field) => field.key === 'multiple') &&
    textClassification.initial({ multiple: 'single' }).label === '' &&
    textClassification.initial({ multiple: 'multiple' }).labels.length === 0 &&
    textClassification.validate({ label: '正面' }, { multiple: 'single' }) === null &&
    textClassification.validate({ labels: ['正面', '负面'] }, { multiple: 'multiple' }) === null &&
    textClassification.validate({ labels: [] }, { multiple: 'multiple' }) ===
      'task.textClassification.required' &&
    textClassification.summary({ labels: ['正面', '负面'] }) === '正面 / 负面',
  'text classification supports single and multiple selection modes',
);

const defaultOptions = vm.runInContext('buildOptionValues(__task)', Object.assign(context, { __task: textClassification }));
check(
  defaultOptions.multiple === 'single' &&
    defaultOptions.labels === '正面, 负面, 中性',
  'text classification task options default to single selection',
);

const collectedOptions = vm.runInContext(
  'collectTaskOptions(__task, { labels: "正面, 负面", multiple: "multiple" })',
  context,
);
check(
  collectedOptions.options.multiple === 'multiple' &&
    collectedOptions.options.labels.length === 2,
  'text classification task options can select multiple mode',
);

const tLabel = (key) =>
  ({
    'task.textClassification.mode': 'Mode',
    'task.textClassification.multiple': 'Multiple',
  })[key] || key;
context.__tool = {
  id: 'preset:text-classification',
  preset: true,
  modality: 'text',
  task: 'text-classification',
  taskOptions: { labels: ['正面'], multiple: 'multiple' },
};
context.__registry = {
  taskOf: () => textClassification,
  modalityOf: () => ({ id: 'text' }),
};
context.__t = tLabel;
const toolChips = vm.runInContext('toolChips(__tool, __registry, __t)', context);
check(toolChips.includes('Mode: Multiple'), 'tool chips render select choice labels');

const bundle = await readFile(path.join(root, 'client.js'), 'utf8');
let clientEntry = null;
const bundleContext = vm.createContext({
  console,
  window: {
    __ModuleLoader__: {
      load(entry) {
        clientEntry = entry;
      },
    },
  },
});
vm.runInContext(bundle, bundleContext, { filename: 'client.js' });
const ReactStub = {
  createElement: () => null,
  useCallback: (callback) => callback,
  useEffect: () => {},
  useMemo: (factory) => factory(),
  useRef: (value) => ({ current: value }),
  useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
};
const plugin = clientEntry.factory((name) => (name === 'react' ? ReactStub : {}));
check(Boolean(plugin && typeof plugin.apply === 'function'), 'generated client bundle loads its module graph');

console.log('\nAll client task checks passed.');
