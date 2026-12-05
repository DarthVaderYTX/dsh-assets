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
 * Content sources:
 *   (default)   copy the previous revision (update) or create a markdown stub
 *   --from FILE register an externally generated file (image/video/audio/text)
 *   --manifest  snapshot the collection directory <stage>/<name>/ into a JSON
 *               manifest, so directory deliverables are versioned too
 *
 * Registration itself lives in ./lib/artifacts.mjs, shared with the panel.
 *
 * Usage:
 *   node scripts/artifact.mjs --project . --artifact 01-development/script --mode new
 *   node scripts/artifact.mjs --project . --artifact 01-development/script --mode update --note "改结尾"
 *   node scripts/artifact.mjs --project . --artifact 03-production/keyframes --from ./keyframes-01.png --mode new
 *   node scripts/artifact.mjs --project . --artifact 03-production/keyframes --manifest --mode new --note "首批 8 张"
 *   node scripts/artifact.mjs --project . --list
 */

import fs from "node:fs";
import path from "node:path";
import { ArtifactError, EXTENSION, loadRegistry, parseArtifactKey, registerArtifact } from "./lib/artifacts.mjs";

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

function extensionOf(file) {
  return path.extname(file).slice(1).toLowerCase();
}

function resolveSourceFile(projectDir, source) {
  const raw = String(source);
  const candidates = path.isAbsolute(raw) ? [raw] : [path.resolve(process.cwd(), raw), path.resolve(projectDir, raw)];
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      /* try the next candidate */
    }
  }
  return "";
}

function manifestFiles(directory, base = directory, depth = 0, rows = []) {
  if (depth > 6 || rows.length >= 2000) return rows;
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return rows;
  }
  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue;
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      manifestFiles(target, base, depth + 1, rows);
      continue;
    }
    try {
      const stat = fs.statSync(target);
      rows.push({
        file: path.relative(base, target).split(path.sep).join('/'),
        bytes: stat.size,
        modified: stat.mtime.toISOString(),
      });
    } catch {
      /* skip unreadable files */
    }
    if (rows.length >= 2000) return rows;
  }
  return rows;
}

function fail(message) {
  console.error(message);
  process.exit(2);
}

if (!args.project) {
  fail("用法: node scripts/artifact.mjs --project <项目目录> --artifact <阶段/名称> --mode new|update [--ext md] [--from 文件 | --manifest] [--note 说明]");
}
const projectDir = path.resolve(String(args.project));
let registry;
try {
  registry = loadRegistry(projectDir);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
const project = registry.project;

if (args.list) {
  const entries = Object.entries(project.artifacts);
  if (!entries.length) console.log("还没有产出");
  for (const [key, item] of entries) {
    const extra = item.collection ? ` (collection: ${item.collection}/)` : '';
    console.log(`${key}  ->  ${item.file}  (v${item.version}.r${item.revision}, ${item.updated})${extra}`);
  }
  process.exit(0);
}

const artifact = args.artifact ? String(args.artifact) : "";
let parsed;
try {
  parsed = parseArtifactKey(artifact);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
const { stage, name, key } = parsed;
const stageDir = path.join(projectDir, stage);
if (!fs.existsSync(stageDir)) fail(`阶段目录不存在：${stage}`);

const fromRequested = args.from !== undefined && args.from !== true ? String(args.from) : "";
const manifestRequested = Boolean(args.manifest);
if (args.from === true) fail("--from 需要一个文件路径。");
if (fromRequested && manifestRequested) fail("--from 与 --manifest 不能同时使用。");

const existing = project.artifacts[key];
const mode = args.mode ? String(args.mode) : "";
if (!mode) {
  if (existing) {
    console.error(
      `「${key}」当前是 v${existing.version}.r${existing.revision}（${existing.file}）。\n` +
      "请与用户确认后指定 --mode：update（同一版本更新，r+1）或 new（新版本，v+1）。",
    );
  } else {
    console.error(`「${key}」还没有产出；首次创建请指定 --mode new。`);
  }
  process.exit(2);
}
if (!["new", "update"].includes(mode)) fail("--mode 只能是 new 或 update");
if (mode === "update" && !existing) fail(`「${key}」还没有产出，不能 update；请用 --mode new。`);

const prior = existing?.file ? path.join(projectDir, existing.file) : "";
let source = "";
let manifest = null;
let ext = "";
let kind = "generated";

if (fromRequested) {
  source = resolveSourceFile(projectDir, fromRequested);
  if (!source) fail(`找不到要登记的文件：${fromRequested}`);
  ext = String(args.ext ?? extensionOf(source)).toLowerCase();
  kind = "external";
} else if (manifestRequested) {
  const collectionDir = path.join(stageDir, name);
  let stat = null;
  try {
    stat = fs.statSync(collectionDir);
  } catch {
    stat = null;
  }
  if (!stat || !stat.isDirectory()) {
    fail(`--manifest 需要目录 ${path.relative(projectDir, collectionDir)}/，先把素材放进去。`);
  }
  const files = manifestFiles(collectionDir);
  if (!files.length) fail(`目录 ${path.relative(projectDir, collectionDir)}/ 里还没有文件，无法登记清单。`);
  manifest = {
    artifact: key,
    stage,
    name,
    collection: path.relative(projectDir, collectionDir).split(path.sep).join("/"),
    generated: new Date().toISOString(),
    count: files.length,
    files,
  };
  ext = String(args.ext ?? "json").toLowerCase();
  kind = "manifest";
} else {
  ext = String(args.ext ?? (prior ? path.extname(prior).slice(1) : "md")).toLowerCase();
}

if (!EXTENSION.test(ext)) fail(`扩展名只能是 1–8 位字母数字：${ext}`);

const note = String(args.note ?? "");
let result;
try {
  result = registerArtifact({
    projectDir,
    stage,
    name,
    mode,
    ext,
    meta: {
      kind,
      note,
      ...(manifest ? { collection: manifest.collection, count: manifest.count } : {}),
      ...(source ? { origin: path.basename(source) } : {}),
    },
    label: manifest ? "清单" : source ? "外部文件" : mode === "update" ? "更新" : "新版本",
    createContent(target, level) {
      if (source) {
        if (path.resolve(source) !== path.resolve(target)) fs.copyFileSync(source, target);
        return;
      }
      if (manifest) {
        fs.writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`);
        return;
      }
      if (prior && fs.existsSync(prior)) {
        fs.copyFileSync(prior, target);
        return;
      }
      fs.writeFileSync(target, ext === "md" ? `# ${name} v${level.version}.r${level.revision}\n\n` : "");
    },
  });
} catch (error) {
  if (error instanceof ArtifactError) fail(error.message);
  throw error;
}

console.log(`${mode === "update" ? "updated" : "created"}: ${result.file}`);
console.log(`current: ${key} = v${result.version}.r${result.revision}`);
if (manifest) console.log(`manifest: ${manifest.count} files in ${manifest.collection}/`);
