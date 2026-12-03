#!/usr/bin/env node
/**
 * Create an ai-creator project at a given path: stage folders, registry and
 * README. Every stage output is versioned (v<major>.r<revision>) and tracked
 * in project.json by scripts/artifact.mjs.
 *
 * Usage:
 *   node scripts/new-project.mjs --type tvc --path D:/work/acme-tvc --name "Acme 30s"
 *   node scripts/new-project.mjs --type ugc-short --path ./my-short
 */

import fs from "node:fs";
import path from "node:path";

const skillTypes = (await import("./lib/project.mjs")).TYPES;

const args = parseArgs(process.argv.slice(2));

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      out[key] = next;
      i += 1;
    } else {
      out[key] = true;
    }
  }
  return out;
}

if (!args.type || !args.path) {
  console.error("用法: node scripts/new-project.mjs --type <ugc-short|ugc-long|tvc|series|film> --path <目录> [--name 项目名] [--force]");
  process.exit(2);
}
const type = String(args.type);
const config = skillTypes[type];
if (!config) {
  console.error(`未知类型：${type}；可选：${Object.keys(skillTypes).join(" / ")}`);
  process.exit(2);
}

const target = path.resolve(String(args.path));
const name = String(args.name ?? path.basename(target));
const force = Boolean(args.force);

if (fs.existsSync(target)) {
  const entries = fs.readdirSync(target);
  if (entries.length && !force) {
    console.error(`目录已存在且非空：${target}（加 --force 才覆盖建结构）`);
    process.exit(2);
  }
}

fs.mkdirSync(target, { recursive: true });

for (const [dir, , outputs] of config.stages) {
  const stageDir = path.join(target, dir);
  fs.mkdirSync(stageDir, { recursive: true });
  for (const output of outputs) {
    if (!output.includes(".")) fs.mkdirSync(path.join(stageDir, output), { recursive: true });
  }
}
fs.mkdirSync(path.join(target, "refs"), { recursive: true });

const now = new Date().toISOString();
const project = {
  name,
  type,
  type_label: config.label,
  created: now,
  updated: now,
  stage: "00-brief",
  gate: config.gate,
  versioning: {
    scheme: "v<major>.r<revision>",
    rule: "每次产出变化前先确认：更新当前版本（r+1）还是生成新版本（v+1）。任何版本都不覆盖。",
  },
  artifacts: {},
  history: [],
};
fs.writeFileSync(path.join(target, "project.json"), JSON.stringify(project, null, 2));
fs.writeFileSync(path.join(target, "CHANGELOG.md"), `# ${name} 变更记录\n\n- ${now} 创建项目（${config.label}）\n`);

const rows = config.stages
  .map(([dir, title, outputs], index) => `| ${index} | \`${dir}\` | ${title} | ${outputs.join("、")} |`)
  .join("\n");

const readme = `# ${name}

- 类型：${config.label}（\`${type}\`）
- 创建：${now}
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

fs.writeFileSync(path.join(target, "README.md"), readme);

console.log(`created ${config.label} project: ${target}`);
for (const [dir] of config.stages) console.log(`  ${dir}/`);
console.log(`  refs/`);
console.log(`next: node scripts/artifact.mjs --project "${target}" --artifact 00-brief/brief --mode new`);
