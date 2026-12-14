/**
 * Local run engine: expands a task snapshot into per-stage commands, prepares
 * inputs/datasets/stage assets, executes commands with timeouts and records
 * logs and results.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

import { MAX_RUNS } from './constants.js';
import {
  applyInputReferences,
  applyParameters,
  applyStageValues,
  isPathInside,
  text,
  truncateLog,
} from './util.js';
import {
  dedupeByName,
  normalizeInputReference,
  normalizeOutputDefinition,
  normalizeParameterBinding,
  normalizeParameterValues,
  normalizeStageBinding,
  normalizeTimeout,
} from './model.js';
import {
  assignRunPaths,
  materializeGroupDataset,
  materializeStageAsset,
  stageAssetDirectory,
  stageLogBase,
  writeRunArtifacts,
  writeRunSnapshot,
  writeStageLogFiles,
} from './workspace.js';

const WIN_KILL_GRACE_MS = 1_500;
const POSIX_KILL_GRACE_MS = 1_500;

/** Terminate a stage's process tree: taskkill on Windows, the process group elsewhere. */
export function terminateChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    if (process.platform !== 'win32') {
      const pid = child.pid;
      const send = (signal) => {
        try {
          if (pid !== undefined) process.kill(-pid, signal);
          else child.kill(signal);
        } catch {
          try {
            child.kill(signal);
          } catch {
            // Already gone.
          }
        }
      };
      send('SIGTERM');
      const force = setTimeout(() => send('SIGKILL'), POSIX_KILL_GRACE_MS);
      force.unref?.();
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch {
        // Already gone.
      }
      resolve();
    };
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.on('error', finish);
      killer.on('close', finish);
    } catch {
      finish();
    }
    setTimeout(finish, WIN_KILL_GRACE_MS).unref?.();
  });
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Create the run engine for one plugin instance.
 * @param {object} deps
 * @param {object} deps.store catalogue + runs (mutated in place)
 * @param {() => string} deps.workspacePath active workspace directory
 * @param {() => string} deps.defaultCwd default working directory
 * @param {() => void} deps.save schedule a catalogue save
 * @param {() => Promise<void>} [deps.syncStageLibraries] materialize stage folders before a run
 */
export function createRunner(deps) {
  const { store, workspacePath, defaultCwd, save, syncStageLibraries } = deps;
  /** Active runs by run id: { run, children, stopped, finished }. */
  const activeRuns = new Map();

  function snapshotRun(run) {
    return JSON.parse(JSON.stringify(run));
  }

  function trimRuns() {
    if (store.runs.length <= MAX_RUNS) return;
    const activeIds = new Set(activeRuns.keys());
    for (let index = store.runs.length - 1; index >= 0 && store.runs.length > MAX_RUNS; index -= 1) {
      if (activeIds.has(store.runs[index].id)) continue;
      store.runs.splice(index, 1);
    }
  }

  /** Values available to every stage command without declaring a port. */
  function builtinValues(context, stage) {
    const { run, task, group, datasetEnvironment } = context;
    return {
      run_id: run.id,
      run_dir: run.resultsDir || '',
      task_id: task.id,
      task_name: task.name,
      group_id: group.id,
      group_name: group.name,
      group_role: group.role,
      stage_id: stage.stageId,
      stage_name: stage.name,
      stage_dir: stage.resultsDir || '',
      input_dir: stage.inputDir || '',
      output_dir: stage.outputDir || '',
      workspace: run.workspace || workspacePath(),
      work_dir: context.workDir || '',
      dataset_path: datasetEnvironment?.TECHHUB_DATASET_PATH || '',
      dataset_format: datasetEnvironment?.TECHHUB_DATASET_FORMAT || '',
    };
  }

  function findUpstreamStage(group, stage, stageId) {
    const upstream = group.stages.find((candidate) => candidate.stageId === stageId);
    if (!upstream || upstream.status !== 'completed' || !upstream.outputDir) return null;
    if (group.stages.indexOf(upstream) >= group.stages.indexOf(stage)) return null;
    return upstream;
  }

  async function resolveOutputPath(upstream, outputName) {
    const output = (upstream.outputs || []).find((candidate) => candidate.name === outputName);
    if (!output) {
      throw new Error(`上游阶段没有配置对外输出：${upstream.name}.${outputName}`);
    }
    const outputRoot = path.resolve(upstream.outputDir);
    const filePath = path.resolve(outputRoot, output.file);
    if (!isPathInside(outputRoot, filePath)) {
      throw new Error(`上游输出文件路径越界：${upstream.name}.${output.name}`);
    }
    const stat = await fs.lstat(filePath).catch(() => null);
    const expectDirectory = output.type === 'directory';
    if (!stat || (expectDirectory ? !stat.isDirectory() : !stat.isFile())) {
      throw new Error(
        `上游输出${expectDirectory ? '目录' : '文件'}不存在：${upstream.name}.${output.name}（${output.file}）`,
      );
    }
    return { output, filePath };
  }

  async function resolveBindingValue(source, group, stage, context) {
    if (!source) return null;
    if (source.kind === 'global') {
      // An empty global value is a valid substitution; only a missing key fails.
      const value = context.globals.get(source.name);
      return typeof value === 'string' ? value : null;
    }
    const upstream = findUpstreamStage(group, stage, source.stageId);
    if (!upstream) return null;
    if (source.kind === 'parameter') {
      const values = context.parameters.get(source.stageId);
      if (!values || !Object.prototype.hasOwnProperty.call(values, source.name)) return null;
      return typeof values[source.name] === 'string' ? values[source.name] : null;
    }
    const resolved = await resolveOutputPath(upstream, source.name);
    return resolved.filePath.replace(/\\/g, '/');
  }

  async function prepareStageInputs(group, stage, context) {
    const inputDir = stage.inputDir;
    if (!inputDir) return { refs: {}, values: {}, paths: [] };
    await fs.rm(inputDir, { recursive: true, force: true });
    await fs.mkdir(inputDir, { recursive: true });
    const currentIndex = group.stages.indexOf(stage);
    const references = {};
    const values = builtinValues(context, stage);
    const paths = [];
    const selected = [];

    // Values bound in the template: declared inputs and parameters. An optional
    // input without a binding is left for the placeholder to survive; a required
    // input without a binding fails the stage; a binding that cannot resolve
    // fails with the reason.
    for (const binding of stage.inputs || []) {
      if (!binding.source) {
        if (binding.required === true) {
          throw new Error(`必填输入 ${binding.name} 未绑定：请在模板里为它选择来源`);
        }
        continue;
      }
      const value = await resolveBindingValue(binding.source, group, stage, context);
      if (value === null) {
        throw new Error(`输入 ${binding.name} 无法解析：来源必须是上游阶段的输出/参数或全局参数`);
      }
      values[binding.name] = value;
      if (binding.source.kind === 'output') paths.push(value);
      selected.push({ name: binding.name, kind: binding.source.kind, source: binding.source, value });
    }
    for (const binding of stage.parameters || []) {
      if (!binding.source) {
        values[binding.name] = text(binding.defaultValue);
        selected.push({ name: binding.name, kind: 'default', value: values[binding.name] });
        continue;
      }
      const value = await resolveBindingValue(binding.source, group, stage, context);
      if (value === null) {
        throw new Error(`参数 ${binding.name} 无法解析：来源必须是上游阶段的输出/参数或全局参数`);
      }
      values[binding.name] = value;
      if (binding.source.kind === 'output') paths.push(value);
      selected.push({ name: binding.name, kind: binding.source.kind, source: binding.source, value });
    }

    // Declared outputs are addressable in the command as @@name@@ (absolute path
    // inside this stage's output directory). Inputs/parameters win on a name clash.
    if (stage.outputDir) {
      const outputRoot = path.resolve(stage.outputDir);
      for (const output of stage.outputs || []) {
        const target = path.resolve(outputRoot, output.file);
        if (!isPathInside(outputRoot, target)) continue;
        if (!Object.prototype.hasOwnProperty.call(values, output.name)) {
          values[output.name] = target.replace(/\\/g, '/');
        }
      }
    }

    // Legacy per-reference wiring, kept for task snapshots created before bindings.
    for (const reference of stage.inputRefs || []) {
      if (references[reference.key]) {
        throw new Error(`输入引用 key 重复：${reference.key}`);
      }
      const upstream = group.stages.find((candidate) => candidate.stageId === reference.stageId);
      if (!upstream || upstream.status !== 'completed' || !upstream.outputDir) {
        throw new Error(`无法解析输入引用 ${reference.key}`);
      }
      if (group.stages.indexOf(upstream) >= currentIndex) {
        throw new Error(`输入引用必须来自前面的阶段：${reference.key}`);
      }
      const { output, filePath } = await resolveOutputPath(upstream, reference.outputName);
      references[reference.key] = filePath;
      paths.push(filePath);
      selected.push({
        key: reference.key,
        stageId: upstream.stageId,
        stageName: upstream.name,
        outputName: output.name,
        file: output.file,
        path: filePath,
      });
    }

    const manifest = {
      stage: { id: stage.stageId, name: stage.name },
      generatedAt: Date.now(),
      inputs: selected,
      refs: references,
      values,
    };
    await fs.writeFile(path.join(inputDir, 'input.json'), JSON.stringify(manifest, null, 2), 'utf8');
    return { refs: references, values, paths };
  }

  function executeCommand(commandLine, cwd, environment, entry, stage, logBase, timeoutSec = 0) {
    return new Promise((resolve) => {
      let child;
      let timer = null;
      let stdout = '';
      let stderr = '';
      let spawnError = null;
      let timedOut = false;
      let settled = false;
      let lastPublished = 0;
      let lastLogWrite = 0;

      const writeLogs = (force = false) => {
        if (!logBase) return;
        const now = Date.now();
        if (!force && now - lastLogWrite < 500) return;
        lastLogWrite = now;
        void writeStageLogFiles(logBase, stdout, stderr).catch((error) => {
          console.error('[techhub] failed to write stage logs:', error);
        });
      };
      const publish = (force = false) => {
        const now = Date.now();
        if (!force && now - lastPublished < 250) return;
        lastPublished = now;
        stage.stdout = stdout;
        stage.stderr = stderr;
        // In-memory state is enough for live polling (GET /state); the log files
        // are written progressively, so a log line never triggers a full save.
        writeLogs();
      };
      const finish = (code, signal) => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (child) entry.children.delete(child);
        stage.stdout = stdout;
        stage.stderr = stderr;
        save();
        writeLogs(true);
        resolve({ code, signal, stdout, stderr, error: spawnError, timedOut });
      };

      try {
        child = spawn(commandLine, {
          cwd,
          shell: true,
          windowsHide: true,
          env: environment,
          stdio: ['ignore', 'pipe', 'pipe'],
          // Own process group on POSIX so a timeout/stop can kill grandchildren.
          detached: process.platform !== 'win32',
        });
      } catch (error) {
        resolve({
          code: null,
          signal: null,
          stdout: '',
          stderr: '',
          error: error instanceof Error ? error.message : String(error),
          timedOut: false,
        });
        return;
      }
      entry.children.add(child);
      if (entry.stopped) void terminateChild(child);
      if (timeoutSec > 0) {
        timer = setTimeout(() => {
          timedOut = true;
          void terminateChild(child);
        }, timeoutSec * 1_000);
      }
      const collect = (current, chunk) => truncateLog(current + chunk.toString('utf8'));
      child.stdout?.on('data', (chunk) => {
        stdout = collect(stdout, chunk);
        publish();
      });
      child.stderr?.on('data', (chunk) => {
        stderr = collect(stderr, chunk);
        publish();
      });
      child.on('error', (error) => {
        spawnError = error instanceof Error ? error.message : String(error);
        // A spawn that never produced a pid may not emit 'close'.
        if (child.pid === undefined) finish(null, null);
      });
      child.on('close', (code, signal) => finish(code, signal));
    });
  }

  function setFailureMessage(run, message) {
    if (!run.message || run.message === '正在执行') run.message = message;
  }

  async function failStage(run, group, stage, message, stderr) {
    stage.status = 'failed';
    if (stderr !== undefined) stage.stderr = stderr;
    stage.endedAt = Date.now();
    group.status = 'failed';
    if (!run.failedStage) run.failedStage = stage.name;
    setFailureMessage(run, message);
    save();
  }

  async function executeGroup(run, task, group, entry, cwd) {
    if (entry.stopped) {
      group.status = 'stopped';
      for (const stage of group.stages) {
        if (stage.status === 'pending' || stage.status === 'running') stage.status = 'stopped';
      }
      return;
    }
    group.status = 'running';
    save();
    let datasetEnvironment = {};
    try {
      datasetEnvironment = await materializeGroupDataset(store.datasets, group);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      group.status = 'failed';
      for (const stage of group.stages) {
        if (stage.status === 'pending') stage.status = 'failed';
      }
      setFailureMessage(run, message);
      save();
      return;
    }
    // Values visible to the following stages of this group: global parameters
    // plus the parameters each completed stage resolved.
    const context = {
      run,
      task,
      group,
      datasetEnvironment,
      globals: new Map((group.parameters || []).map((parameter) => [parameter.key, parameter.value])),
      parameters: new Map(),
      workDir: cwd,
    };
    for (const stage of group.stages) {
      if (entry.stopped) {
        stage.status = 'stopped';
        group.status = 'stopped';
        return;
      }
      stage.status = 'running';
      stage.startedAt = Date.now();
      save();
      if (stage.outputDir) {
        await fs.mkdir(stage.outputDir, { recursive: true }).catch((error) => {
          console.error('[techhub] failed to create stage output directory:', error);
        });
      }
      // A stage that submitted files runs inside its own work directory, which
      // holds a copy of the submission at the root (Aether's node directory).
      let stageCwd = cwd;
      if (stage.assetMissing) {
        await failStage(
          run,
          group,
          stage,
          `阶段「${stage.name}」提交的文件不可用`,
          `阶段「${stage.name}」提交的文件不存在：素材已随阶段删除或从未保存。`,
        );
        return;
      }
      if (stage.assetSource && stage.workDir) {
        try {
          await materializeStageAsset(stage, stage.workDir);
          stageCwd = stage.workDir;
        } catch (error) {
          await failStage(
            run,
            group,
            stage,
            `阶段「${stage.name}」提交的文件不可用`,
            error instanceof Error ? error.message : String(error),
          );
          return;
        }
      }
      context.workDir = stageCwd;
      let inputs = { refs: {}, values: {}, paths: [] };
      try {
        inputs = await prepareStageInputs(group, stage, context);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await failStage(run, group, stage, `阶段「${stage.name}」无法准备上游输入`, `无法准备上游输入：${reason}`);
        return;
      }
      const parameters = {};
      for (const binding of stage.parameters || []) {
        if (Object.prototype.hasOwnProperty.call(inputs.values, binding.name)) {
          parameters[binding.name] = inputs.values[binding.name];
        }
      }
      context.parameters.set(stage.stageId, parameters);
      stage.values = { ...inputs.values };
      // Legacy args are merged on load; the fallback keeps hand-written run
      // records working if one still carries a separate args string.
      const rawCommand = [stage.command, typeof stage.args === 'string' ? stage.args : '']
        .filter((part) => typeof part === 'string' && part.trim() !== '')
        .join(' ');
      stage.command = applyStageValues(
        applyInputReferences(applyParameters(rawCommand, group.parameters), inputs.refs),
        inputs.values,
      );
      const commandLine = stage.command.trim();
      const logBase = stageLogBase(run, group, stage);
      const environment = {
        ...process.env,
        ...datasetEnvironment,
        TECHHUB_RUN_ID: run.id,
        TECHHUB_RESULTS_DIR: run.resultsDir,
        TECHHUB_INPUT_DIR: stage.inputDir,
        TECHHUB_INPUT_MANIFEST: stage.inputDir ? path.join(stage.inputDir, 'input.json') : '',
        TECHHUB_INPUT_REFS: JSON.stringify(inputs.refs),
        TECHHUB_INPUT_PATHS: JSON.stringify(inputs.paths),
        TECHHUB_INPUT_DIRS: JSON.stringify([]),
        TECHHUB_STAGE_VALUES: JSON.stringify(inputs.values),
        TECHHUB_WORK_DIR: stageCwd,
        TECHHUB_OUTPUT_DIR: stage.outputDir,
        TECHHUB_WORKSPACE: run.workspace || workspacePath(),
        TECHHUB_TASK_ID: task.id,
        TECHHUB_TASK_NAME: task.name,
        TECHHUB_GROUP_ID: group.id,
        TECHHUB_GROUP_NAME: group.name,
        TECHHUB_GROUP_ROLE: group.role,
        TECHHUB_STAGE_ID: stage.stageId,
        TECHHUB_STAGE_NAME: stage.name,
      };
      const result = await executeCommand(
        commandLine,
        stageCwd,
        environment,
        entry,
        stage,
        logBase,
        normalizeTimeout(stage.timeoutSec),
      );
      stage.exitCode = result.code;
      stage.stdout = result.stdout;
      stage.stderr = result.stderr;
      stage.endedAt = Date.now();
      if (entry.stopped) {
        stage.status = 'stopped';
        group.status = 'stopped';
        return;
      }
      if (result.timedOut) {
        stage.status = 'failed';
        stage.timedOut = true;
        stage.stderr = `${stage.stderr}\n阶段超时：超过 ${normalizeTimeout(stage.timeoutSec)} 秒，已终止。`.trim();
        group.status = 'failed';
        if (!run.failedStage) run.failedStage = stage.name;
        setFailureMessage(run, `阶段「${stage.name}」超时`);
        save();
        return;
      }
      if (result.code === 0 && result.error === null) {
        stage.status = 'completed';
      } else {
        stage.status = 'failed';
        if (result.error) stage.stderr = `${stage.stderr}\n${result.error}`.trim();
        if (result.signal) stage.stderr = `${stage.stderr}\nProcess ended by ${result.signal}.`.trim();
        group.status = 'failed';
        if (!run.failedStage) run.failedStage = stage.name;
        setFailureMessage(run, `阶段「${stage.name}」执行失败`);
        save();
        return;
      }
      save();
    }
    group.status = entry.stopped ? 'stopped' : 'completed';
    save();
  }

  async function executeRun(run, task, entry) {
    const baseCwd = defaultCwd();
    const rawCwd = typeof task.cwd === 'string' ? task.cwd.trim() : '';
    const cwd = rawCwd === '' ? baseCwd : path.resolve(baseCwd, rawCwd);
    try {
      const stat = await fs.stat(cwd);
      if (!stat.isDirectory()) throw new Error('Working directory is not a directory.');
    } catch (error) {
      run.status = 'failed';
      run.message = `无法使用工作目录 ${cwd}：${error instanceof Error ? error.message : String(error)}`;
      run.endedAt = Date.now();
      activeRuns.delete(run.id);
      await writeRunSnapshot(run).catch((writeError) => {
        console.error('[techhub] failed to write failed run snapshot:', writeError);
      });
      save();
      return;
    }
    run.cwd = cwd;
    run.message = '正在执行';

    await Promise.all(run.groups.map((group) => executeGroup(run, task, group, entry, cwd)));

    if (entry.stopped) {
      run.status = 'stopped';
      run.message = '任务已停止';
    } else if (run.groups.some((group) => group.status === 'failed')) {
      run.status = 'failed';
      if (!run.message || run.message === '正在执行') run.message = '任务执行失败';
    } else {
      run.status = 'completed';
      run.message = '全部阶段执行完成';
    }
    run.endedAt = Date.now();
    await writeRunArtifacts(run).catch((error) => {
      console.error('[techhub] failed to write run artifacts:', error);
    });
    activeRuns.delete(run.id);
    save();
  }

  function groupParameterValues(group) {
    const values = new Map(normalizeParameterValues(group.parameters).map((parameter) => [parameter.key, parameter.value]));
    const template = store.templates.find((item) => item.id === group.templateId);
    if (template) {
      for (const parameter of template.parameters || []) {
        if (!values.has(parameter.key)) values.set(parameter.key, parameter.defaultValue);
      }
    }
    return [...values.entries()].map(([key, value]) => ({ key, value }));
  }

  function resolveStageAsset(template, stageConfig) {
    const entry = (template?.stages || []).find((item) => item.id === stageConfig.stageId);
    const libraryStageId = text(stageConfig.libraryStageId).trim() || text(entry?.stageId).trim();
    const libraryStage = libraryStageId === '' ? null : store.stages.find((stage) => stage.id === libraryStageId) || null;
    const declaredKind = stageConfig.assetKind === 'file' || stageConfig.assetKind === 'directory' ? stageConfig.assetKind : '';
    const expectsAsset = declaredKind !== '' || text(stageConfig.assetName).trim() !== '' || Boolean(libraryStage && libraryStage.assetKind);
    if (!expectsAsset) {
      return { libraryStageId, assetKind: '', assetName: '', assetSource: '', assetMissing: false };
    }
    if (!libraryStage || !libraryStage.assetKind) {
      return {
        libraryStageId,
        assetKind: declaredKind,
        assetName: text(stageConfig.assetName),
        assetSource: '',
        assetMissing: true,
      };
    }
    return {
      libraryStageId,
      assetKind: libraryStage.assetKind,
      assetName: libraryStage.assetName,
      assetSource: stageAssetDirectory(workspacePath(), libraryStage),
      assetMissing: false,
    };
  }

  async function startRun(task) {
    // Make sure submitted stage files are materialized before resolving them.
    if (typeof syncStageLibraries === 'function') {
      await syncStageLibraries().catch((error) => {
        console.error('[techhub] failed to sync stage folders before run:', error);
      });
    }
    const workspace = workspacePath();
    await fs.mkdir(workspace, { recursive: true });
    // The template owns the dataset; task.datasetId is only a legacy fallback.
    const templateById = new Map(store.templates.map((template) => [template.id, template]));
    const datasetForGroup = (group) => {
      const template = templateById.get(group.templateId);
      const datasetId = text(template?.datasetId).trim() || text(task.datasetId).trim();
      const dataset = datasetId ? store.datasets.find((item) => item.id === datasetId) : null;
      return { datasetId, datasetName: dataset?.name || '' };
    };
    const groups = task.groups.map((group) => {
      const { datasetId, datasetName } = datasetForGroup(group);
      const template = templateById.get(group.templateId);
      return {
        id: group.id,
        name: group.name,
        role: group.role,
        templateId: group.templateId,
        datasetId,
        datasetName,
        parameters: groupParameterValues(group),
        status: 'pending',
        stages: group.stageConfigs.map((stage) => {
          const asset = resolveStageAsset(template, stage);
          return {
            id: `${group.id}:${stage.stageId}`,
            stageId: stage.stageId,
            libraryStageId: asset.libraryStageId,
            name: stage.name,
            command: stage.command,
            timeoutSec: normalizeTimeout(stage.timeoutSec),
            assetKind: asset.assetKind,
            assetName: asset.assetName,
            assetSource: asset.assetSource,
            assetMissing: asset.assetMissing,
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
            status: 'pending',
            exitCode: null,
            values: {},
            startedAt: null,
            endedAt: null,
            stdout: '',
            stderr: '',
          };
        }),
      };
    });
    const run = {
      id: `run-${randomUUID()}`,
      taskId: task.id,
      taskName: task.name,
      datasetId: groups[0]?.datasetId || '',
      cwd: task.cwd,
      status: 'running',
      message: '',
      startedAt: Date.now(),
      endedAt: null,
      groups,
    };
    assignRunPaths(run, workspace);
    await Promise.all(
      run.groups.flatMap((group) => [
        fs.mkdir(group.resultsDir, { recursive: true }),
        ...group.stages.flatMap((stage) => [
          fs.mkdir(stage.inputDir, { recursive: true }),
          fs.mkdir(stage.outputDir, { recursive: true }),
        ]),
      ]),
    );
    store.runs.unshift(run);
    const entry = { run, children: new Set(), stopped: false, finished: null };
    activeRuns.set(run.id, entry);
    trimRuns();
    save();
    await writeRunSnapshot(run).catch((error) => {
      console.error('[techhub] failed to write initial run snapshot:', error);
    });
    entry.finished = executeRun(run, task, entry).catch((error) => {
      run.status = 'failed';
      run.message = error instanceof Error ? error.message : String(error);
      run.endedAt = Date.now();
      void writeRunSnapshot(run).catch((writeError) => {
        console.error('[techhub] failed to write failed run snapshot:', writeError);
      });
      activeRuns.delete(run.id);
      save();
      console.error('[techhub] run failed:', error);
    });
    return run;
  }

  /** Stop a running run, killing its process trees; resolves with the run snapshot. */
  async function stopRun(run) {
    if (run.status !== 'running') return snapshotRun(run);
    const entry = activeRuns.get(run.id);
    if (entry) {
      entry.stopped = true;
      const children = [...entry.children];
      entry.children.clear();
      await Promise.all(children.map((child) => terminateChild(child)));
      if (entry.finished) await Promise.race([entry.finished, delay(1_500)]);
    }
    run.status = 'stopped';
    run.message = '任务已停止';
    run.endedAt = Date.now();
    for (const group of run.groups) {
      if (group.status === 'pending' || group.status === 'running') group.status = 'stopped';
      for (const stage of group.stages) {
        if (stage.status === 'pending' || stage.status === 'running') stage.status = 'stopped';
      }
    }
    save();
    return snapshotRun(run);
  }

  /** Stop every active run (workspace reset/import); returns the entries. */
  async function stopAllRuns() {
    const entries = [...activeRuns.values()];
    for (const entry of entries) {
      entry.stopped = true;
      for (const child of [...entry.children]) void terminateChild(child);
      entry.children.clear();
    }
    await Promise.all(
      entries.map((entry) =>
        entry.finished
          ? Promise.race([entry.finished.catch(() => {}), delay(1_500)])
          : Promise.resolve(),
      ),
    );
    activeRuns.clear();
    return entries;
  }

  return {
    activeRuns,
    startRun,
    stopRun,
    stopAllRuns,
    snapshotRun,
    trimRuns,
    terminateChild,
  };
}

