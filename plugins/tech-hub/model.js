/**
 * Catalogue model: normalization, migration and validation for datasets, stages,
 * templates, tasks and runs. Everything here is pure (no I/O), so it can be
 * reused by the HTTP layer, the runner and tests.
 */
import {
  MAX_LOG_CHARS,
  MAX_RUNS,
  MAX_STAGE_TIMEOUT_SEC,
  OUTPUT_TYPES,
  PARAMETER_TYPES,
  STAGE_BUILTINS,
  STORE_VERSION,
  VALUE_TYPES,
} from './constants.js';
import {
  flag,
  isRecord,
  numberOrNull,
  stringArray,
  text,
} from './util.js';

export { isRecord, numberOrNull, stringArray, text };

export function emptyStore() {
  return {
    version: STORE_VERSION,
    datasets: [],
    stages: [],
    templates: [],
    tasks: [],
    runs: [],
  };
}

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BUILTIN_NAMES = new Set(STAGE_BUILTINS);

export function normalizeDataset(value) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const format = value.format === 'csv' ? 'csv' : 'jsonl';
  return {
    id,
    name: text(value.name, 'Untitled dataset').slice(0, 200),
    description: text(value.description).slice(0, 2_000),
    format,
    raw: text(value.raw),
    columns: stringArray(value.columns).slice(0, 500),
    rowCount: Math.max(0, Math.floor(numberOrNull(value.rowCount) ?? 0)),
    sourceName: text(value.sourceName),
    createdAt: numberOrNull(value.createdAt) ?? Date.now(),
    updatedAt: numberOrNull(value.updatedAt) ?? Date.now(),
  };
}

/** Defaults for typed template parameters must parse as their type; empty means "unset". */
export function defaultMatchesType(type, value) {
  const raw = String(value == null ? '' : value).trim();
  if (raw === '') return true;
  if (type === 'number') return Number.isFinite(Number(raw));
  if (type === 'boolean') return ['true', 'false', '1', '0'].includes(raw.toLowerCase());
  if (type === 'json') {
    try {
      JSON.parse(raw);
      return true;
    } catch {
      return false;
    }
  }
  return true;
}

export function normalizeParameterDefinition(value) {
  if (!isRecord(value)) return null;
  const key = text(value.key).trim();
  if (!NAME_PATTERN.test(key)) return null;
  return {
    id: text(value.id).trim() || `param-${key}`,
    key,
    type: normalizePortType(value.type, PARAMETER_TYPES, 'string'),
    defaultValue: text(value.defaultValue),
    description: text(value.description).slice(0, 2_000),
  };
}

function parameterValueText(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  return '';
}

export function normalizeParameterValues(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const parameters = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const key = text(item.key).trim();
    if (!NAME_PATTERN.test(key) || seen.has(key)) continue;
    seen.add(key);
    parameters.push({ key, value: parameterValueText(item.value) });
  }
  return parameters;
}

/** A relative path inside a stage's output directory: no absolute paths, drives or `..`. */
export function safeOutputFilePath(raw) {
  const normalized = String(raw || '').trim().replace(/\\/g, '/');
  if (normalized === '' || normalized.length > 1_000) return '';
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return '';
  const parts = normalized.split('/').filter((part) => part !== '');
  if (parts.length === 0) return '';
  if (parts.some((part) => part === '.' || part === '..' || part.includes(':'))) return '';
  return parts.join('/');
}

export function normalizeOutputDefinition(value) {
  if (!isRecord(value)) return null;
  const name = text(value.name).trim();
  const file = safeOutputFilePath(value.file);
  if (!NAME_PATTERN.test(name) || file === '') return null;
  return {
    id: text(value.id).trim() || `output-${name}`,
    name,
    type: OUTPUT_TYPES.includes(value.type) ? value.type : 'file',
    file,
  };
}

export function normalizePortType(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

export function normalizeTimeout(value) {
  const seconds = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.min(MAX_STAGE_TIMEOUT_SEC, Math.round(seconds));
}

export function normalizeInputReference(value) {
  if (!isRecord(value)) return null;
  const key = text(value.key).trim();
  const stageId = text(value.stageId).trim();
  const outputName = text(value.outputName).trim();
  if (!NAME_PATTERN.test(key)) return null;
  if (stageId === '' || !NAME_PATTERN.test(outputName)) return null;
  return { id: text(value.id).trim() || `input-${key}`, key, stageId, outputName };
}

/** A stage-declared input: a named value the stage consumes. */
export function normalizeStageInput(value) {
  if (!isRecord(value)) return null;
  const name = text(value.name).trim();
  if (!NAME_PATTERN.test(name)) return null;
  return {
    id: text(value.id).trim() || `in-${name}`,
    name,
    type: normalizePortType(value.type, VALUE_TYPES, 'string'),
    required: flag(value.required),
    description: text(value.description).slice(0, 2_000),
  };
}

/** A stage-declared parameter: a configurable value with a default. */
export function normalizeStageParameter(value) {
  if (!isRecord(value)) return null;
  const name = text(value.name).trim();
  if (!NAME_PATTERN.test(name)) return null;
  return {
    id: text(value.id).trim() || `param-${name}`,
    name,
    type: normalizePortType(value.type, PARAMETER_TYPES, 'string'),
    defaultValue: text(value.defaultValue),
    description: text(value.description).slice(0, 2_000),
  };
}

/**
 * A value source: the output of an earlier stage reference, the parameter of an
 * earlier stage reference, or a template global parameter.
 */
export function normalizeValueSource(value) {
  if (!isRecord(value)) return null;
  const name = text(value.name).trim();
  if (!NAME_PATTERN.test(name)) return null;
  if (value.kind === 'global') return { kind: 'global', stageId: '', name };
  if (value.kind !== 'output' && value.kind !== 'parameter') return null;
  const stageId = text(value.stageId).trim();
  if (stageId === '') return null;
  return { kind: value.kind, stageId, name };
}

/** A template binding for one declared input. */
export function normalizeStageBinding(value) {
  if (!isRecord(value)) return null;
  const name = text(value.name).trim();
  if (!NAME_PATTERN.test(name)) return null;
  const binding = {
    id: text(value.id).trim() || `binding-${name}`,
    name,
    source: normalizeValueSource(value.source),
  };
  // Task/run snapshots keep the declaration's type and requiredness so the run
  // engine can validate them without reading the live stage library.
  if (value.type !== undefined) binding.type = normalizePortType(value.type, VALUE_TYPES, 'string');
  if (value.required !== undefined) binding.required = flag(value.required);
  return binding;
}

/** A template binding for one declared parameter; a missing source means default. */
export function normalizeParameterBinding(value) {
  if (!isRecord(value)) return null;
  const name = text(value.name).trim();
  if (!NAME_PATTERN.test(name)) return null;
  const binding = {
    id: text(value.id).trim() || `binding-${name}`,
    name,
    defaultValue: text(value.defaultValue),
    source: normalizeValueSource(value.source),
  };
  if (value.type !== undefined) binding.type = normalizePortType(value.type, PARAMETER_TYPES, 'string');
  return binding;
}

export function dedupeByName(items) {
  return items.filter(
    (item, index, list) => list.findIndex((candidate) => candidate.name === item.name) === index,
  );
}

function dedupeByKey(items, key) {
  return items.filter(
    (item, index, list) => list.findIndex((candidate) => candidate[key] === item[key]) === index,
  );
}

/** A stage has one command string; legacy stores kept a separate args field. */
export function mergeCommand(command, args) {
  return [text(command), text(args)]
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' ');
}

/** Rewrite {{input}} placeholders into @@input@@ for the given names. */
export function rewriteLegacyPlaceholders(command, names) {
  if (!command || names.size === 0) return command;
  return command.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (match, name) =>
    names.has(name) ? `@@${name}@@` : match,
  );
}

export function normalizeStageAsset(value) {
  const kind = value.assetKind === 'file' || value.assetKind === 'directory' ? value.assetKind : '';
  return {
    assetKind: kind,
    assetName: kind ? text(value.assetName).slice(0, 200) : '',
    assetFileCount: kind ? Math.max(0, Math.floor(numberOrNull(value.assetFileCount) ?? 0)) : 0,
    assetSize: kind ? Math.max(0, Math.floor(numberOrNull(value.assetSize) ?? 0)) : 0,
  };
}

/** Port names share the @@namespace@@: unique across kinds and never a built-in name. */
function collectPortNames(inputs, parameters, outputs) {
  const names = new Set();
  const keep = (items) => items.filter((item) => {
    if (names.has(item.name) || BUILTIN_NAMES.has(item.name)) return false;
    names.add(item.name);
    return true;
  });
  return {
    inputs: keep(inputs),
    outputs: keep(outputs),
    parameters: keep(parameters),
  };
}

export function normalizeLibraryStage(value) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const rawInputs = dedupeByName(
    (Array.isArray(value.inputs) ? value.inputs : []).map(normalizeStageInput).filter(Boolean),
  ).slice(0, 40);
  const rawOutputs = dedupeByName(
    (Array.isArray(value.outputs) ? value.outputs : []).map(normalizeOutputDefinition).filter(Boolean),
  ).slice(0, 20);
  const rawParameters = dedupeByName(
    (Array.isArray(value.parameters) ? value.parameters : []).map(normalizeStageParameter).filter(Boolean),
  ).slice(0, 40);
  const { inputs, outputs, parameters } = collectPortNames(rawInputs, rawParameters, rawOutputs);
  return {
    id,
    name: text(value.name, 'Untitled stage').slice(0, 200),
    description: text(value.description).slice(0, 2_000),
    command: mergeCommand(value.command, value.args).slice(0, 12_000),
    timeoutSec: normalizeTimeout(value.timeoutSec),
    inputs,
    parameters,
    outputs,
    ...normalizeStageAsset(value),
    createdAt: numberOrNull(value.createdAt) ?? Date.now(),
    updatedAt: numberOrNull(value.updatedAt) ?? Date.now(),
  };
}

/** Placeholder problems in a stage command (same rules as the stage editor). */
export function commandTemplateProblems(command, declared) {
  const problems = [];
  const raw = String(command || '');
  if (!raw.includes('@@')) return problems;
  const parts = raw.split('@@');
  if (parts.length % 2 === 0) {
    problems.push('Command has an unclosed @@ placeholder.');
    return problems;
  }
  const unknown = new Set();
  for (let index = 1; index < parts.length; index += 2) {
    const name = parts[index].trim();
    if (name === '') {
      problems.push('Command contains an empty @@ placeholder.');
      continue;
    }
    if (/[\r\n]/.test(name)) {
      problems.push(`Command placeholder spans multiple lines: @@${name.replace(/[\r\n]+/g, ' ')}@@.`);
      continue;
    }
    if (!declared.has(name) && !BUILTIN_NAMES.has(name)) unknown.add(name);
  }
  if (unknown.size > 0) {
    problems.push(`Command references undeclared names: ${[...unknown].join(', ')}.`);
  }
  return problems;
}

/**
 * Semantic problems in a stage definition (before normalization). The HTTP layer
 * rejects changed/new stages that report problems; unchanged legacy stages are
 * tolerated so old workspaces stay editable.
 */
export function stageDefinitionProblems(value) {
  if (!isRecord(value)) return ['Stage must be an object.'];
  const problems = [];
  const inputs = (Array.isArray(value.inputs) ? value.inputs : []).map(normalizeStageInput).filter(Boolean);
  const parameters = (Array.isArray(value.parameters) ? value.parameters : []).map(normalizeStageParameter).filter(Boolean);
  const outputs = (Array.isArray(value.outputs) ? value.outputs : []).map(normalizeOutputDefinition).filter(Boolean);

  const checkNames = (items, kind) => {
    for (const item of items) {
      if (BUILTIN_NAMES.has(item.name)) {
        problems.push(`${kind} name "${item.name}" is reserved as a built-in variable.`);
      }
    }
  };
  checkNames(inputs, 'Input');
  checkNames(outputs, 'Output');
  checkNames(parameters, 'Parameter');

  const rawOutputs = Array.isArray(value.outputs) ? value.outputs : [];
  for (const rawOutput of rawOutputs) {
    if (!isRecord(rawOutput)) continue;
    const name = text(rawOutput.name).trim();
    if (text(rawOutput.file).trim() !== '' && safeOutputFilePath(rawOutput.file) === '') {
      problems.push(`Output "${name || '?'}" path must be relative and stay inside the output directory.`);
    }
  }

  const command = mergeCommand(value.command, value.args);
  if (command === '') {
    problems.push('Stage command is required.');
  } else {
    const declared = new Set([...inputs, ...parameters, ...outputs].map((item) => item.name));
    problems.push(...commandTemplateProblems(command, declared));
  }
  return problems;
}

export function templateDefinitionProblems(value) {
  if (!isRecord(value)) return ['Template must be an object.'];
  const problems = [];
  const parameters = (Array.isArray(value.parameters) ? value.parameters : [])
    .map(normalizeParameterDefinition)
    .filter(Boolean);
  for (const parameter of parameters) {
    if (!defaultMatchesType(parameter.type, parameter.defaultValue)) {
      problems.push(`Template parameter ${parameter.key} default does not fit its ${parameter.type} type.`);
    }
  }
  return problems;
}

export function normalizeTemplateStage(value) {
  if (!isRecord(value)) return null;
  // Legacy templates stored the whole stage inline (id + command + args + outputs).
  // Those are lifted into the stage library before normalization; a reference that
  // lost its stageId still resolves through the shared id.
  const stageId = text(value.stageId).trim() || text(value.id).trim();
  if (stageId === '') return null;
  const id = text(value.id).trim() || stageId;
  return {
    id,
    stageId,
    inputs: dedupeByName(
      (Array.isArray(value.inputs) ? value.inputs : []).map(normalizeStageBinding).filter(Boolean),
    ).slice(0, 40),
    parameters: dedupeByName(
      (Array.isArray(value.parameters) ? value.parameters : []).map(normalizeParameterBinding).filter(Boolean),
    ).slice(0, 40),
    inputRefs: (Array.isArray(value.inputRefs) ? value.inputRefs : [])
      .map(normalizeInputReference)
      .filter(Boolean),
  };
}

/** Only string is a universal sink; otherwise source and target types must match. */
export function portTypesCompatible(fromType, toType) {
  const from = VALUE_TYPES.includes(fromType) ? fromType : 'string';
  const to = VALUE_TYPES.includes(toType) ? toType : 'string';
  if (from === to) return true;
  return to === 'string';
}

function sourceType(source, resolved, stageById, globalTypes) {
  if (source.kind === 'global') return globalTypes.get(source.name) ?? 'string';
  const upstream = resolved.find((candidate) => candidate.id === source.stageId);
  const upstreamLibrary = upstream ? stageById.get(upstream.stageId) : null;
  if (!upstreamLibrary) return '';
  const pool = source.kind === 'output' ? upstreamLibrary.outputs : upstreamLibrary.parameters;
  const item = pool.find((entry) => entry.name === source.name);
  return item ? item.type || (source.kind === 'output' ? 'file' : 'string') : '';
}

/**
 * A source may only point at a template global, or at an output/parameter of an
 * earlier stage reference, and its type must be compatible with the target port.
 */
export function validateValueSource(source, resolved, stageById, globalTypes, targetType = 'string') {
  if (!source) return null;
  if (source.kind === 'global') {
    if (!globalTypes.has(source.name)) return null;
    return portTypesCompatible(globalTypes.get(source.name), targetType) ? source : null;
  }
  const upstream = resolved.find((candidate) => candidate.id === source.stageId);
  if (!upstream) return null;
  const upstreamLibrary = stageById.get(upstream.stageId);
  if (!upstreamLibrary) return null;
  const pool = source.kind === 'output' ? upstreamLibrary.outputs : upstreamLibrary.parameters;
  if (!pool.some((item) => item.name === source.name)) return null;
  return portTypesCompatible(sourceType(source, resolved, stageById, globalTypes), targetType) ? source : null;
}

export function resolveTemplateStages(entries, stageById, globalTypes = new Map()) {
  const resolved = [];
  const usedIds = new Set();
  const usedStages = new Set();
  for (const entry of entries) {
    const library = stageById.get(entry.stageId);
    // Templates may only use stages that exist in the library, and each at most once.
    if (!library || usedStages.has(entry.stageId)) continue;
    usedStages.add(entry.stageId);
    let id = entry.id;
    if (usedIds.has(id)) id = `${entry.stageId}~${resolved.length + 1}`;
    usedIds.add(id);
    const inputs = library.inputs.map((declaration) => {
      const binding = entry.inputs.find((candidate) => candidate.name === declaration.name);
      return {
        id: binding?.id || `binding-${declaration.name}`,
        name: declaration.name,
        source: validateValueSource(binding?.source, resolved, stageById, globalTypes, declaration.type || 'string'),
      };
    });
    const parameters = library.parameters.map((declaration) => {
      const binding = entry.parameters.find((candidate) => candidate.name === declaration.name);
      return {
        id: binding?.id || `binding-${declaration.name}`,
        name: declaration.name,
        defaultValue: declaration.defaultValue,
        source: validateValueSource(binding?.source, resolved, stageById, globalTypes, declaration.type || 'string'),
      };
    });
    const keys = new Set();
    const inputRefs = [];
    for (const reference of entry.inputRefs) {
      if (keys.has(reference.key)) continue;
      const upstream = resolved.find((candidate) => candidate.id === reference.stageId);
      const upstreamLibrary = upstream ? stageById.get(upstream.stageId) : null;
      if (!upstreamLibrary || !upstreamLibrary.outputs.some((output) => output.name === reference.outputName)) continue;
      keys.add(reference.key);
      inputRefs.push(reference);
    }
    resolved.push({
      id,
      stageId: library.id,
      inputs: inputs.slice(0, 40),
      parameters: parameters.slice(0, 40),
      inputRefs: inputRefs.slice(0, 40),
    });
  }
  return resolved;
}

export function normalizeTemplate(value, stageById = new Map()) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const entries = (Array.isArray(value.stages) ? value.stages : [])
    .map(normalizeTemplateStage)
    .filter(Boolean);
  const parameters = (Array.isArray(value.parameters) ? value.parameters : [])
    .map(normalizeParameterDefinition)
    .filter(Boolean)
    .filter((parameter, index, list) => list.findIndex((item) => item.key === parameter.key) === index)
    .slice(0, 60);
  const globalTypes = new Map(parameters.map((parameter) => [parameter.key, parameter.type]));
  return {
    id,
    name: text(value.name, 'Untitled template').slice(0, 200),
    description: text(value.description).slice(0, 2_000),
    datasetId: text(value.datasetId).trim(),
    parameters,
    stages: resolveTemplateStages(entries, stageById, globalTypes).slice(0, 60),
    createdAt: numberOrNull(value.createdAt) ?? Date.now(),
    updatedAt: numberOrNull(value.updatedAt) ?? Date.now(),
  };
}

/**
 * Older stores kept every stage inline in its template. Lift each one into the
 * shared stage library (keeping ids stable so references and task snapshots keep
 * resolving), turn the template entry into a reference, and turn the old
 * `inputRefs` wiring into declared stage inputs plus template bindings.
 */
export function migrateLegacyModel(value) {
  if (!isRecord(value)) return value;
  const templates = Array.isArray(value.templates) ? value.templates : [];
  const stages = Array.isArray(value.stages) ? value.stages.filter(isRecord) : [];
  const byId = new Map(stages.map((stage) => [text(stage.id).trim(), stage]));
  const lifted = [];
  const nextTemplates = templates.map((template) => {
    if (!isRecord(template) || !Array.isArray(template.stages)) return template;
    const nextStages = template.stages.map((stage) => {
      if (!isRecord(stage)) return stage;
      const inline = typeof stage.command === 'string' || typeof stage.args === 'string';
      const referenceId = text(stage.stageId).trim();
      if (!inline && referenceId !== '') return stage;
      const id = text(stage.id).trim();
      if (id === '') return stage;
      if (!byId.has(id)) {
        const liftedStage = {
          id,
          name: stage.name,
          description: stage.description,
          command: stage.command,
          args: stage.args,
          inputs: stage.inputs,
          outputs: stage.outputs,
          createdAt: template.createdAt,
          updatedAt: template.updatedAt,
        };
        byId.set(id, liftedStage);
        lifted.push(liftedStage);
      }
      return { id, stageId: id, inputRefs: stage.inputRefs };
    });
    return { ...template, stages: nextStages };
  });

  const stageById = new Map([...stages, ...lifted].map((stage) => [text(stage.id).trim(), stage]));
  const withBindings = nextTemplates.map((template) => {
    if (!isRecord(template) || !Array.isArray(template.stages)) return template;
    const nextStages = template.stages.map((entry) => {
      if (!isRecord(entry)) return entry;
      const references = Array.isArray(entry.inputRefs) ? entry.inputRefs.filter(isRecord) : [];
      if (references.length === 0) return entry;
      const stage = stageById.get(text(entry.stageId).trim() || text(entry.id).trim());
      if (!stage) return entry;
      const inputs = Array.isArray(entry.inputs) ? [...entry.inputs] : [];
      const declared = Array.isArray(stage.inputs) ? stage.inputs : [];
      for (const reference of references) {
        const key = text(reference.key).trim();
        const upstreamId = text(reference.stageId).trim();
        const outputName = text(reference.outputName).trim();
        if (key === '' || upstreamId === '' || outputName === '') continue;
        if (!inputs.some((binding) => isRecord(binding) && text(binding.name).trim() === key)) {
          inputs.push({
            id: text(reference.id).trim() || `binding-${key}`,
            name: key,
            source: { kind: 'output', stageId: upstreamId, name: outputName },
          });
        }
        if (!declared.some((input) => isRecord(input) && text(input.name).trim() === key)) {
          declared.push({ id: `in-${key}`, name: key, description: '' });
        }
      }
      stage.inputs = declared;
      return { ...entry, inputs, inputRefs: [] };
    });
    return { ...template, stages: nextStages };
  });

  // Command and args are one string now, and stage-local references use @@name@@.
  const mergedStages = [...stages, ...lifted].map((stage) => {
    const names = new Set(
      (Array.isArray(stage.inputs) ? stage.inputs : [])
        .map((input) => (isRecord(input) ? text(input.name).trim() : ''))
        .filter(Boolean),
    );
    const command = rewriteLegacyPlaceholders(mergeCommand(stage.command, stage.args), names);
    if (command === stage.command && stage.args === undefined) return stage;
    const next = { ...stage, command };
    delete next.args;
    return next;
  });

  return { ...value, stages: mergedStages, templates: withBindings };
}

export function normalizeStageConfig(value) {
  if (!isRecord(value)) return null;
  const stageId = text(value.stageId).trim();
  if (stageId === '') return null;
  return {
    stageId,
    libraryStageId: text(value.libraryStageId).trim(),
    name: text(value.name, 'Stage').slice(0, 200),
    command: mergeCommand(value.command, value.args).slice(0, 12_000),
    timeoutSec: normalizeTimeout(value.timeoutSec),
    assetKind: value.assetKind === 'file' || value.assetKind === 'directory' ? value.assetKind : '',
    assetName: text(value.assetName).slice(0, 200),
    inputs: dedupeByName(
      (Array.isArray(value.inputs) ? value.inputs : []).map(normalizeStageBinding).filter(Boolean),
    ).slice(0, 40),
    parameters: dedupeByName(
      (Array.isArray(value.parameters) ? value.parameters : []).map(normalizeParameterBinding).filter(Boolean),
    ).slice(0, 40),
    outputs: dedupeByName(
      (Array.isArray(value.outputs) ? value.outputs : []).map(normalizeOutputDefinition).filter(Boolean),
    ).slice(0, 20),
    inputRefs: dedupeByKey(
      (Array.isArray(value.inputRefs) ? value.inputRefs : []).map(normalizeInputReference).filter(Boolean),
      'key',
    ).slice(0, 40),
  };
}

export function normalizeGroup(value, index) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const role = value.role === 'control' ? 'control' : 'treatment';
  return {
    id,
    name: text(value.name, role === 'control' ? 'Control' : `Treatment ${index}`).slice(0, 200),
    role,
    templateId: text(value.templateId),
    parameters: normalizeParameterValues(value.parameters),
    stageConfigs: dedupeByKey(
      (Array.isArray(value.stageConfigs) ? value.stageConfigs : []).map(normalizeStageConfig).filter(Boolean),
      'stageId',
    ).slice(0, 60),
  };
}

export function normalizeTask(value) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const groups = dedupeByKey(
    (Array.isArray(value.groups) ? value.groups : []).map(normalizeGroup).filter(Boolean),
    'id',
  );
  const controls = groups.filter((group) => group.role === 'control');
  if (controls.length !== 1) return null;
  return {
    id,
    name: text(value.name, 'Untitled task').slice(0, 200),
    description: text(value.description).slice(0, 4_000),
    datasetId: text(value.datasetId),
    cwd: text(value.cwd).slice(0, 4_000),
    groups,
    createdAt: numberOrNull(value.createdAt) ?? Date.now(),
    updatedAt: numberOrNull(value.updatedAt) ?? Date.now(),
  };
}

export function normalizeRun(value) {
  if (!isRecord(value)) return null;
  const id = text(value.id).trim();
  if (id === '') return null;
  const status = ['running', 'completed', 'failed', 'stopped'].includes(value.status) ? value.status : 'stopped';
  return {
    id,
    taskId: text(value.taskId),
    taskName: text(value.taskName, 'Task').slice(0, 200),
    datasetId: text(value.datasetId),
    cwd: text(value.cwd),
    workspace: text(value.workspace),
    resultsDir: text(value.resultsDir),
    status: status === 'running' ? 'stopped' : status,
    message: text(value.message),
    failedStage: text(value.failedStage),
    startedAt: numberOrNull(value.startedAt) ?? Date.now(),
    endedAt: numberOrNull(value.endedAt) ?? (status === 'running' ? Date.now() : null),
    groups: (Array.isArray(value.groups) ? value.groups : []).map((group) => {
      if (!isRecord(group)) return null;
      return {
        id: text(group.id),
        name: text(group.name, 'Group').slice(0, 200),
        role: group.role === 'control' ? 'control' : 'treatment',
        templateId: text(group.templateId),
        datasetId: text(group.datasetId),
        datasetName: text(group.datasetName),
        parameters: normalizeParameterValues(group.parameters),
        resultsDir: text(group.resultsDir),
        status: ['pending', 'running', 'completed', 'failed', 'stopped'].includes(group.status)
          ? group.status
          : 'pending',
        stages: (Array.isArray(group.stages) ? group.stages : []).map((stage) => {
          if (!isRecord(stage)) return null;
          return {
            id: text(stage.id),
            stageId: text(stage.stageId),
            libraryStageId: text(stage.libraryStageId),
            name: text(stage.name, 'Stage').slice(0, 200),
            command: text(stage.command).slice(0, 8_000),
            args: text(stage.args).slice(0, 8_000),
            timeoutSec: normalizeTimeout(stage.timeoutSec),
            assetSource: text(stage.assetSource),
            workDir: text(stage.workDir),
            inputs: dedupeByName(
              (Array.isArray(stage.inputs) ? stage.inputs : []).map(normalizeStageBinding).filter(Boolean),
            ).slice(0, 40),
            parameters: dedupeByName(
              (Array.isArray(stage.parameters) ? stage.parameters : []).map(normalizeParameterBinding).filter(Boolean),
            ).slice(0, 40),
            outputs: dedupeByName(
              (Array.isArray(stage.outputs) ? stage.outputs : []).map(normalizeOutputDefinition).filter(Boolean),
            ).slice(0, 20),
            inputRefs: (Array.isArray(stage.inputRefs) ? stage.inputRefs : [])
              .map(normalizeInputReference)
              .filter(Boolean)
              .slice(0, 40),
            status: ['pending', 'running', 'completed', 'failed', 'stopped'].includes(stage.status)
              ? stage.status
              : 'pending',
            exitCode: numberOrNull(stage.exitCode),
            timedOut: Boolean(stage.timedOut),
            resultsDir: text(stage.resultsDir),
            outputDir: text(stage.outputDir),
            inputDir: text(stage.inputDir),
            values: isRecord(stage.values)
              ? Object.fromEntries(Object.entries(stage.values).filter(([, entry]) => typeof entry === 'string'))
              : {},
            startedAt: numberOrNull(stage.startedAt),
            endedAt: numberOrNull(stage.endedAt),
            stdout: text(stage.stdout).slice(-MAX_LOG_CHARS),
            stderr: text(stage.stderr).slice(-MAX_LOG_CHARS),
          };
        }).filter(Boolean),
      };
    }).filter(Boolean),
  };
}

export function normalizeLoadedStore(value) {
  const source = migrateLegacyModel(isRecord(value) ? value : {});
  const model = normalizeModel(source);
  return {
    version: STORE_VERSION,
    datasets: model.datasets,
    stages: model.stages,
    templates: model.templates,
    tasks: model.tasks,
    runs: (Array.isArray(source.runs) ? source.runs : []).map(normalizeRun).filter(Boolean).slice(0, MAX_RUNS),
  };
}

function dedupeById(items) {
  return items.filter((item, index, list) => list.findIndex((candidate) => candidate.id === item.id) === index);
}

export function normalizeModel(value) {
  const stages = dedupeById(
    (Array.isArray(value.stages) ? value.stages : []).map(normalizeLibraryStage).filter(Boolean),
  ).slice(0, 500);
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  return {
    datasets: dedupeById(
      (Array.isArray(value.datasets) ? value.datasets : []).map(normalizeDataset).filter(Boolean),
    ),
    stages,
    templates: dedupeById(
      (Array.isArray(value.templates) ? value.templates : [])
        .map((template) => normalizeTemplate(template, stageById))
        .filter(Boolean),
    ),
    tasks: dedupeById(
      (Array.isArray(value.tasks) ? value.tasks : []).map(normalizeTask).filter(Boolean),
    ),
  };
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function withoutTimestamps(value) {
  if (!isRecord(value)) return value;
  const { createdAt, updatedAt, ...rest } = value;
  return rest;
}

function sameItem(stored, incoming) {
  if (!stored || !isRecord(incoming)) return false;
  return stableStringify(withoutTimestamps(stored)) === stableStringify(withoutTimestamps(incoming));
}

/**
 * Problems that should block a save. Unchanged items are tolerated so a
 * workspace created by an older build stays editable; only new or edited stages
 * and templates are held to the documented contract.
 */
export function collectSaveProblems(raw, previous) {
  const problems = [];
  const rawStages = Array.isArray(raw?.stages) ? raw.stages : [];
  const previousStages = new Map((previous?.stages || []).map((stage) => [stage.id, stage]));
  for (const stage of rawStages) {
    if (!isRecord(stage)) continue;
    const id = text(stage.id).trim();
    if (id === '') continue;
    if (sameItem(previousStages.get(id), stage)) continue;
    for (const problem of stageDefinitionProblems(stage)) {
      problems.push(`Stage ${id}: ${problem}`);
    }
  }
  const rawTemplates = Array.isArray(raw?.templates) ? raw.templates : [];
  const previousTemplates = new Map((previous?.templates || []).map((template) => [template.id, template]));
  for (const template of rawTemplates) {
    if (!isRecord(template)) continue;
    const id = text(template.id).trim();
    if (id === '') continue;
    if (sameItem(previousTemplates.get(id), template)) continue;
    for (const problem of templateDefinitionProblems(template)) {
      problems.push(`Template ${id}: ${problem}`);
    }
  }
  return problems;
}

/**
 * A task can only be launched when every group has stages and every required
 * input that carries the flag is bound. Legacy snapshots without the flag are
 * not blocked here (the runtime still resolves what it can).
 */
export function runStartProblems(task) {
  if (!task || !Array.isArray(task.groups) || task.groups.length === 0) {
    return ['Task has no groups.'];
  }
  const problems = [];
  for (const group of task.groups) {
    if (!group.stageConfigs || group.stageConfigs.length === 0) {
      problems.push(`Group "${group.name}" has no stages.`);
      continue;
    }
    for (const stage of group.stageConfigs) {
      for (const input of stage.inputs || []) {
        if (input.required === true && !input.source) {
          problems.push(
            `Group "${group.name}" stage "${stage.name}": required input "${input.name}" is unbound. Bind it in the template and re-apply.`,
          );
        }
      }
    }
  }
  return problems;
}
