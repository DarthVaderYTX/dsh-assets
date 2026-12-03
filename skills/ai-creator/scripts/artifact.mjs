#!/usr/bin/env node
/**
 * Create or revise a versioned deliverable in an ai-creator project.
 *
 * Naming: <artifact>.v<major>.r<revision>.<ext>
 *   - new:    first time -> v1.r1, otherwise v+1.r1
 *   - update: same major, r+1
 * Nothing is overwritten; project.json and CHANGELOG.md are updated.
 *
 * The script refuses to guess the mode: when the artifact already exists and
 * --mode is missing, it prints the current version and exits 2, forcing the
 * caller to confirm "update the same version" or "create a new version".
 *
 * Usage:
 *   node scripts/artifact.mjs --project . --artifact 01-development/script --mode new
 *   node scripts/artifact.mjs --project . --artifact 01-development/script --mode update --note "改结尾"
 *   node scripts/artifact.mjs --project . --list
 */

import fs from "node:fs";
import path from "node:path";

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

if (!args.project) {
  console.error("用法: node scripts/artifact.mjs --project <项目目录> --artifact <阶段/名称> --mode new|update [--ext md] [--note 说明]");
  process.exit(2);
}
const projectDir = path.resolve(String(args.project));
const registryPath = path.join(projectDir, "project.json");
if (!fs.existsSync(registryPath)) {
  console.error(`不是 ai-creator 项目（缺少 project.json）：${projectDir}`);
  process.exit(2);
}
const project = JSON.parse(fs.readFileSync(registryPath, "utf8"));
project.artifacts ??= {};

if (args.list) {
  const entries = Object.entries(project.artifacts);
  if (!entries.length) console.log("还没有产出");
  for (const [key, item] of entries) {
    console.log(`${key}  ->  ${item.file}  (v${item.version}.r${item.revision}, ${item.updated})`);
  }
  process.exit(0);
}

const artifact = args.artifact ? String(args.artifact) : "";
if (!artifact.includes("/")) {
  console.error("--artifact 必须是 <阶段目录>/<名称>，例如 01-development/script");
  process.exit(2);
}
const [stage, name] = artifact.split("/");
if (!fs.existsSync(path.join(projectDir, stage))) {
  console.error(`阶段目录不存在：${stage}`);
  process.exit(2);
}
if (!/^[a-z0-9][a-z0-9-]*$/i.test(name)) {
  console.error(`产出名只能是字母、数字和连字符：${name}`);
  process.exit(2);
}

const existing = project.artifacts[artifact];
const mode = args.mode ? String(args.mode) : "";
if (!mode) {
  if (existing) {
    console.error(
      `「${artifact}」当前是 v${existing.version}.r${existing.revision}（${existing.file}）。\n` +
      "请与用户确认后指定 --mode：update（同一版本更新，r+1）或 new（新版本，v+1）。",
    );
  } else {
    console.error(`「${artifact}」还没有产出；首次创建请指定 --mode new。`);
  }
  process.exit(2);
}
if (!["new", "update"].includes(mode)) {
  console.error("--mode 只能是 new 或 update");
  process.exit(2);
}
if (mode === "update" && !existing) {
  console.error(`「${artifact}」还没有产出，不能 update；请用 --mode new。`);
  process.exit(2);
}

let version = 1;
let revision = 1;
if (mode === "new" && existing) {
  version = existing.version + 1;
  revision = 1;
}
if (mode === "update" && existing) {
  version = existing.version;
  revision = existing.revision + 1;
}

const stageDir = path.join(projectDir, stage);
const prior = existing?.file ? path.join(projectDir, existing.file) : "";
const ext = String(args.ext ?? (prior ? path.extname(prior).slice(1) : "md"));
const file = path.join(stageDir, `${name}.v${version}.r${revision}.${ext}`);

if (fs.existsSync(file)) {
  console.error(`目标文件已存在，拒绝覆盖：${file}`);
  process.exit(2);
}

if (prior && fs.existsSync(prior)) {
  fs.copyFileSync(prior, file);
} else if (ext === "md") {
  fs.writeFileSync(file, `# ${name} v${version}.r${revision}\n\n`);
} else {
  fs.writeFileSync(file, "");
}

const now = new Date().toISOString();
const note = String(args.note ?? "");
const entry = project.artifacts[artifact] ?? { history: [] };
entry.version = version;
entry.revision = revision;
entry.file = path.relative(projectDir, file).replace(/\\/g, "/");
entry.ext = ext;
entry.updated = now;
entry.history = [...(entry.history ?? []), { file: entry.file, note, at: now }];
project.artifacts[artifact] = entry;
project.updated = now;
project.history = [...(project.history ?? []), { action: mode, artifact, file: entry.file, note, at: now }];
fs.writeFileSync(registryPath, JSON.stringify(project, null, 2));

const changelog = path.join(projectDir, "CHANGELOG.md");
const line = `- ${now} ${mode === "update" ? "更新" : "新版本"} ${artifact} → ${entry.file}${note ? `（${note}）` : ""}\n`;
fs.appendFileSync(changelog, line);

console.log(`${mode === "update" ? "updated" : "created"}: ${entry.file}`);
console.log(`current: ${artifact} = v${version}.r${revision}`);
