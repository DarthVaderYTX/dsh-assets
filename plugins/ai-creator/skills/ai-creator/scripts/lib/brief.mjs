/**
 * Project brief: the shared read model behind `context.mjs` (agent) and the
 * panel (display). One function computes what stage the project is in, which
 * deliverables exist, what is missing, and what the next action should be.
 */
import fs from 'node:fs';
import path from 'node:path';
import { STAGES, TYPES, artifactsByStage, stageIndex, typeConfig } from './project.mjs';

function readProjectJson(projectDir) {
  const file = path.join(projectDir, 'project.json');
  const project = JSON.parse(fs.readFileSync(file, 'utf8'));
  return project;
}

function artifactRows(project) {
  const groups = artifactsByStage(project);
  const rows = [];
  for (const [stage, items] of Object.entries(groups)) {
    for (const item of items) {
      rows.push({
        key: item.key,
        stage,
        name: item.key.split('/')[1] ?? '',
        file: typeof item.file === 'string' ? item.file : '',
        version: Number(item.version) || 0,
        revision: Number(item.revision) || 0,
        updated: typeof item.updated === 'string' ? item.updated : '',
        kind: typeof item.kind === 'string' ? item.kind : 'generated',
        ext: typeof item.ext === 'string' ? item.ext : '',
        origin: typeof item.origin === 'string' ? item.origin : '',
        collection: typeof item.collection === 'string' ? item.collection : '',
        count: Number(item.count) || 0,
      });
    }
  }
  return rows.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

function countCollection(dir) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && entry.name !== '.DS_Store').length;
  } catch {
    return 0;
  }
}

const KIND_HINTS = {
  text: '由 agent 起草，确认后登记版本',
  media: '在外部工具生成后回填登记（artifact --from）',
  collection: '素材放入阶段子目录后登记清单（artifact --manifest）',
};

export function projectBrief(projectDir) {
  const dir = path.resolve(String(projectDir));
  const project = readProjectJson(dir);
  const config = typeConfig(project);
  const knownStage = STAGES.indexOf(project.stage);
  const currentIndex = knownStage >= 0 ? knownStage : 0;
  const artifacts = artifactRows(project);
  const artifactByKey = new Map(artifacts.map((row) => [row.key, row]));

  const stages = (config.stages ?? []).map((stage, index) => {
    const outputs = (stage.outputs ?? []).map((output) => {
      const registered = artifactByKey.get(`${stage.dir}/${output.id}`) ?? null;
      const collectionDir = path.join(dir, stage.dir, output.id);
      const presence =
        output.kind === 'collection' ? countCollection(collectionDir) : registered && registered.file ? 1 : 0;
      return {
        id: output.id,
        title: output.title,
        kind: output.kind,
        required: output.required !== false,
        template: output.template ?? null,
        hint: KIND_HINTS[output.kind] ?? '',
        registered,
        fileCount: output.kind === 'collection' ? presence : 0,
      };
    });
    const requiredOutputs = outputs.filter((output) => output.required);
    const doneRequired = requiredOutputs.filter((output) => output.registered);
    return {
      dir: stage.dir,
      title: stage.title,
      index,
      reached: index <= currentIndex,
      current: index === currentIndex,
      outputs,
      requiredDone: doneRequired.length,
      requiredTotal: requiredOutputs.length,
      complete: requiredOutputs.length === doneRequired.length,
    };
  });

  const current = stages[currentIndex] ?? null;
  const missing = current ? current.outputs.filter((output) => output.required && !output.registered) : [];
  const nextStage = STAGES[currentIndex + 1] ?? null;
  const templates = [
    ...new Set((current?.outputs ?? []).map((output) => output.template).filter(Boolean)),
  ];

  const suggestions = [];
  if (!current) {
    suggestions.push('项目类型缺失或未知，先检查 project.json 的 type 字段。');
  } else if (missing.length) {
    for (const output of missing.slice(0, 3)) {
      suggestions.push(`补齐「${output.title}」（${output.id}）：${output.hint}`);
    }
    if (missing.length > 3) suggestions.push(`其余 ${missing.length - 3} 项按同样方式补齐。`);
  } else {
    suggestions.push(`本阶段 required 产出已齐全，可以推进到 ${nextStage ?? '交付完成'}（stage.mjs --next）。`);
  }
  if (current) {
    suggestions.push(
      `阶段引导见 references/stage-guides/${current.dir}.md${templates.length ? `，模板：${templates.join('、')}` : ''}。`,
    );
  }

  return {
    project: {
      dir,
      name: typeof project.name === 'string' ? project.name : path.basename(dir),
      type: project.type,
      typeLabel: config.label ?? String(project.type),
      stage: project.stage,
      stageIndex: currentIndex,
      gate: project.gate ?? config.gate ?? '',
      updated: typeof project.updated === 'string' ? project.updated : '',
      created: typeof project.created === 'string' ? project.created : '',
    },
    stage: current,
    stages,
    artifacts,
    templates,
    guide: current ? `references/stage-guides/${current.dir}.md` : '',
    suggestions,
  };
}

/** Human-readable brief printed by `context.mjs` (and reusable by tests). */
export function formatBrief(brief) {
  if (!brief || !brief.project) return '未找到 ai-creator 项目。';
  const lines = [];
  lines.push(`项目：${brief.project.name}（${brief.project.typeLabel}）`);
  lines.push(`路径：${brief.project.dir}`);
  lines.push(`当前阶段：${brief.stage ? `${brief.stage.dir} ${brief.stage.title} [${brief.stage.index + 1}/${brief.stages.length}]` : brief.project.stage}`);
  lines.push(`阶段门禁：${brief.project.gate || '—'}`);
  lines.push('');
  if (brief.stage) {
    lines.push('本阶段产出：');
    for (const output of brief.stage.outputs) {
      const state = output.registered
        ? `已登记 v${output.registered.version}.r${output.registered.revision}（${output.registered.file}）`
        : output.kind === 'collection' && output.fileCount
          ? `未登记清单（目录 ${output.fileCount} 个文件）`
          : '未创建';
      const flag = output.required ? '必做' : '可选';
      lines.push(`- [${flag}] ${output.title}（${output.id}, ${output.kind}）：${state}`);
    }
    lines.push('');
  }
  lines.push('下一步建议：');
  for (const suggestion of brief.suggestions) lines.push(`- ${suggestion}`);
  return lines.join('\n');
}
