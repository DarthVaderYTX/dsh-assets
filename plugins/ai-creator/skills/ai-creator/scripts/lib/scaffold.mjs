/**
 * Project scaffolding shared by the CLI (`new-project.mjs`) and the Host half
 * of the ai-creator plugin, so both create byte-identical studio projects.
 *
 * Kept dependency-free (Node built-ins only).
 */
import fs from "node:fs";
import path from "node:path";
import { STAGES, TYPES } from "./project.mjs";

export class ScaffoldError extends Error {
  constructor(message, code = "EINVALID") {
    super(message);
    this.name = "ScaffoldError";
    this.code = code;
  }
}

export function describeType(type) {
  const config = TYPES[type];
  if (!config) {
    throw new ScaffoldError(`未知类型：${type}；可选：${Object.keys(TYPES).join(" / ")}`, "EUNKNOWN_TYPE");
  }
  return config;
}

export function projectDefinition(type, name, now = new Date().toISOString()) {
  const config = describeType(type);
  return {
    name,
    type,
    type_label: config.label,
    created: now,
    updated: now,
    stage: STAGES[0],
    gate: config.gate,
    versioning: {
      scheme: "v<major>.r<revision>",
      rule: "每次产出变化前先确认：更新当前版本（r+1）还是生成新版本（v+1）。任何版本都不覆盖。",
    },
    artifacts: {},
    history: [],
  };
}

export function renderChangelog(name, now, label) {
  return `# ${name} 变更记录\n\n- ${now} 创建项目（${label}）\n`;
}

export function renderReadme(project) {
  const config = describeType(project.type);
  const rows = config.stages
    .map(
      (stage, index) =>
        `| ${index} | \`${stage.dir}\` | ${stage.title} | ${(stage.outputs ?? [])
          .map((output) => output.title)
          .join("、")} |`,
    )
    .join("\n");

  return `# ${project.name}

- 类型：${config.label}（\`${project.type}\`）
- 创建：${project.created}
- 当前阶段：\`00-brief\`
- 主要门禁：${config.gate}

## 阶段与产出

| # | 目录 | 阶段 | 主要产出 |
| --- | --- | --- | --- |
${rows}

## 版本规则

- 同一阶段同一产出可能出现多个版本，文件名统一为 \`<产出>.v<major>.r<revision>.<ext>\`，例如 \`script.v1.r1.md\`、\`script.v1.r2.md\`、\`script.v2.r1.md\`。
- **每次改动前先确认**：是对当前版本的更新（\`r+1\`），还是生成新版本（\`v+1\`）。
- 任何版本都不覆盖；\`project.json\` 记录当前版本、历史与所属阶段，\`CHANGELOG.md\` 记录每次变更。
- 产出文件由 AI 生成；人工只做选择、审批与合规确认。

## 命令

\`\`\`bash
# 新建一个产出（v1.r1）或新版本/修订（脚本会读 project.json 计算）
node <skill>/scripts/artifact.mjs --project . --artifact 01-development/script --mode new

# 更新当前版本（r+1）
node <skill>/scripts/artifact.mjs --project . --artifact 01-development/script --mode update --note "按客户意见改结尾"

# 查看当前产出与版本
node <skill>/scripts/artifact.mjs --project . --list
\`\`\`

## 推进顺序

按上表从 \`00-brief\` 开始，每个阶段产出经你确认后再进入下一阶段；阶段门禁未通过不跳步。每次产出变化都先问版本策略，再生成文件。
`;
}

/**
 * Create a studio project on disk.
 *
 * @param {{ type: string, name?: string, target: string, force?: boolean, now?: string }} options
 * @returns {{ target: string, name: string, project: object, typeConfig: object }}
 */
export function createProject({ type, name, target, force = false, now = new Date().toISOString() }) {
  const config = describeType(type);
  const resolved = path.resolve(String(target));
  const finalName = String(name ?? path.basename(resolved));

  if (fs.existsSync(resolved)) {
    const entries = fs.readdirSync(resolved);
    if (entries.length && !force) {
      throw new ScaffoldError(`目录已存在且非空：${resolved}（加 --force 才覆盖建结构）`, "EEXIST");
    }
  }

  fs.mkdirSync(resolved, { recursive: true });

  for (const stage of config.stages) {
    const stageDir = path.join(resolved, stage.dir);
    fs.mkdirSync(stageDir, { recursive: true });
    for (const output of stage.outputs ?? []) {
      if (output.kind === "collection") fs.mkdirSync(path.join(stageDir, output.id), { recursive: true });
    }
  }
  fs.mkdirSync(path.join(resolved, "refs"), { recursive: true });

  const project = projectDefinition(type, finalName, now);
  fs.writeFileSync(path.join(resolved, "project.json"), JSON.stringify(project, null, 2));
  fs.writeFileSync(path.join(resolved, "CHANGELOG.md"), renderChangelog(finalName, now, config.label));
  fs.writeFileSync(path.join(resolved, "README.md"), renderReadme(project));

  return { target: resolved, name: finalName, project, typeConfig: config };
}

/** Materials the CLI prints after a successful creation. */
export function creationChecklist(typeConfig) {
  return [...typeConfig.stages.map((stage) => `${stage.dir}/`), "refs/"];
}
