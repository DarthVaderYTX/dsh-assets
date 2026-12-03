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

const TYPES = {
  "ugc-short": {
    label: "UGC 短视频",
    stages: [
      ["00-brief", "立项与 brief", ["brief.md"]],
      ["01-development", "开发：钩子、脚本、分镜", ["hooks", "script", "storyboard"]],
      ["02-preproduction", "视觉锚点：角色、风格", ["characters", "style"]],
      ["03-production", "关键帧与镜头视频", ["keyframes", "shots"]],
      ["04-post", "配音、音乐、字幕、封面、剪辑", ["audio", "subtitles", "cover", "edit"]],
      ["05-review", "平台规则与终审", ["compliance.md", "qc.md"]],
      ["06-delivery", "成片与发布包", ["master", "publish.md"]],
    ],
    gate: "平台规则/版权/广告标识",
  },
  "ugc-long": {
    label: "UGC 长视频",
    stages: [
      ["00-brief", "立项与 brief", ["brief.md"]],
      ["01-development", "研究、提纲、脚本、画面方案", ["research", "outline", "script", "shot-plan"]],
      ["02-preproduction", "风格锚点与视觉母题", ["style", "characters"]],
      ["03-production", "静帧与动态插入", ["visuals", "motion"]],
      ["04-post", "旁白、音乐、字幕、章节、剪辑", ["audio", "subtitles", "chapters", "cover", "edit"]],
      ["05-review", "事实核查与终审", ["fact-check.md", "qc.md"]],
      ["06-delivery", "成片与发布包", ["master", "publish.md"]],
    ],
    gate: "事实核查/赞助披露/版权",
  },
  tvc: {
    label: "TVC 广告",
    stages: [
      ["00-brief", "客户 brief", ["brief.md"]],
      ["01-development", "策略、创意、脚本、故事板", ["strategy", "concepts", "script", "storyboard"]],
      ["02-preproduction", "产品/场景资产与 animatic", ["assets", "animatic"]],
      ["03-production", "成片镜头", ["shots"]],
      ["04-post", "配音、音乐、剪辑与多版本", ["audio", "edit"]],
      ["05-review", "合规与客户终审", ["compliance.md", "approval.md"]],
      ["06-delivery", "Master 与平台版本", ["master", "deliver", "publish.md"]],
    ],
    gate: "PPM1/PPM2、客户签字、广告法",
  },
  series: {
    label: "电视剧集",
    stages: [
      ["00-brief", "立项与 bible", ["bible.md", "brief.md"]],
      ["01-development", "季弧线、分集大纲、试播集剧本", ["season-arc", "episodes", "scripts"]],
      ["02-preproduction", "角色、场景、连续性", ["characters", "locations", "continuity.md"]],
      ["03-production", "分镜、关键帧、样片镜头", ["storyboard", "keyframes", "shots"]],
      ["04-post", "剪辑、配音、音乐、字幕", ["edit", "audio", "subtitles"]],
      ["05-review", "送审包与平台审片", ["pitch", "compliance.md", "qc.md"]],
      ["06-delivery", "样片与提案交付", ["master", "publish.md"]],
    ],
    gate: "剧本终审、平台审片、连续性",
  },
  film: {
    label: "电影 / 概念片",
    stages: [
      ["00-brief", "概念与立项", ["concept.md", "brief.md"]],
      ["01-development", "剧本、lookbook、分镜", ["script", "lookbook", "storyboard", "shot-list.md"]],
      ["02-preproduction", "角色、场景、道具", ["characters", "locations", "props"]],
      ["03-production", "关键帧与镜头视频", ["keyframes", "shots", "audio"]],
      ["04-post", "剪辑、声音、调色", ["edit", "sound", "grade"]],
      ["05-review", "技术 QC 与合规", ["qc.md", "compliance.md"]],
      ["06-delivery", "Master、预告片、提案包", ["master", "teaser", "pitch"]],
    ],
    gate: "剧本终审、技术 QC、交付规范",
  },
};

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
const config = TYPES[type];
if (!config) {
  console.error(`未知类型：${type}；可选：${Object.keys(TYPES).join(" / ")}`);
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
