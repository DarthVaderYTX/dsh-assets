#!/usr/bin/env node
/**
 * Project status and stage transitions for ai-creator.
 *
 *   node scripts/stage.mjs --project <dir>                 # status
 *   node scripts/stage.mjs --project <dir> --next --note "brief 通过"
 *   node scripts/stage.mjs --project <dir> --goto 03-production --note "回退补镜头"
 *
 * Advancing warns when the current stage has no recorded artifacts; add
 * --force only when that is intentional.
 */

import fs from "node:fs";
import path from "node:path";
import {
  STAGES, artifactsByStage, loadProject, saveProject, stageIndex, stageOutputs, typeConfig,
} from "./lib/project.mjs";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      out[key] = next;
      i += 1;
    } else out[key] = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.project) {
  console.error("用法: node scripts/stage.mjs --project <目录> [--status|--next|--goto <stage>] [--note 说明] [--force]");
  process.exit(2);
}

const ctx = loadProject(String(args.project));
const { project, dir } = ctx;
const config = typeConfig(project);
const groups = artifactsByStage(project);
const current = project.stage ?? STAGES[0];
const index = stageIndex(current);

function artifactLines(stage) {
  const items = groups[stage] ?? [];
  if (!items.length) return "    （暂无产出）";
  return items
    .map((item) => `    ${item.key} → ${item.file} (v${item.version}.r${item.revision})`)
    .join("\n");
}

function printStatus() {
  console.log(`项目：${project.name}`);
  console.log(`类型：${config.label}（${project.type}）`);
  console.log(`当前阶段：${current}  [${index + 1}/${STAGES.length}]`);
  console.log(`阶段门禁：${project.gate || config.gate || "—"}`);
  console.log("");
  config.stages.forEach(([stage, title], i) => {
    const mark = i < index ? "✓" : i === index ? "→" : "·";
    const count = (groups[stage] ?? []).length;
    console.log(`${mark} ${stage}  ${title}  (${count} 个产出)`);
    if (i === index) console.log(artifactLines(stage));
  });
  const next = STAGES[index + 1];
  console.log("");
  console.log(next ? `下一阶段：${next}` : "已到最后一个阶段");
}

function advance(target, note) {
  const targetIndex = STAGES.indexOf(target);
  if (targetIndex < 0) {
    console.error(`未知阶段：${target}；可选：${STAGES.join(" / ")}`);
    process.exit(2);
  }
  if (targetIndex === index) {
    console.log(`已经在 ${target}`);
    return;
  }
  const hasArtifacts = (groups[current] ?? []).length > 0;
  if (!hasArtifacts && !args.force) {
    console.error(`当前阶段 ${current} 还没有登记产出；确认要推进请加 --force。`);
    process.exit(2);
  }
  const now = new Date().toISOString();
  project.stage = target;
  project.history = [...(project.history ?? []), {
    action: "stage", from: current, to: target, note: String(note ?? ""), at: now,
  }];
  saveProject(ctx);
  fs.appendFileSync(path.join(dir, "CHANGELOG.md"), `- ${now} 阶段 ${current} → ${target}${note ? `（${note}）` : ""}\n`);
  console.log(`stage: ${current} → ${target}`);
}

if (args.next) {
  const next = STAGES[index + 1];
  if (!next) {
    console.error("已经是最后一个阶段");
    process.exit(2);
  }
  advance(next, args.note);
} else if (args.goto) {
  advance(String(args.goto), args.note);
} else {
  printStatus();
}
