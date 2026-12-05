#!/usr/bin/env node
/**
 * Validate the collected image data inside this skill.
 *
 * Checks index.json for duplicate ids, and each item folder for meta.json,
 * a matching id, and an original image file. Missing images are warnings by
 * default because originals are gitignored; use --strict to fail on them.
 *
 * Usage:
 *   node scripts/verify-data.mjs
 *   node scripts/verify-data.mjs --strict
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { effectiveDatasetDirectory, readSettings } from "./lib/settings.mjs";

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const STRICT = args.has("--strict");
const outIndex = process.argv.indexOf("--dir");
const DATA =
  outIndex > -1
    ? path.resolve(process.argv[outIndex + 1])
    : effectiveDatasetDirectory(readSettings().settings, path.join(SKILL_DIR, "data/images"));

const problems = [];
const warnings = [];

if (!fs.existsSync(DATA)) {
  console.error(`没有数据目录：${DATA}`);
  process.exit(2);
}

const indexPath = path.join(DATA, "index.json");
if (!fs.existsSync(indexPath)) {
  console.error(`缺少索引：${indexPath}`);
  process.exit(2);
}

let rows;
try {
  rows = JSON.parse(fs.readFileSync(indexPath, "utf8"));
} catch (error) {
  console.error(`index.json 解析失败：${error.message}`);
  process.exit(2);
}
if (!Array.isArray(rows)) {
  console.error("index.json 必须是数组");
  process.exit(2);
}

const seen = new Set();
for (const row of rows) {
  const id = String(row.id ?? "");
  if (!id) {
    problems.push("索引中存在没有 id 的行");
    continue;
  }
  if (seen.has(id)) problems.push(`索引重复 id：${id}`);
  seen.add(id);

  const dir = path.join(DATA, id);
  if (!fs.existsSync(dir)) {
    problems.push(`${id}: 缺少作品文件夹`);
    continue;
  }
  const metaPath = path.join(dir, "meta.json");
  if (!fs.existsSync(metaPath)) {
    problems.push(`${id}: 缺少 meta.json`);
    continue;
  }
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  } catch (error) {
    problems.push(`${id}: meta.json 解析失败（${error.message}）`);
    continue;
  }
  if (String(meta.id) !== id) problems.push(`${id}: meta.json 的 id 不一致（${meta.id}）`);
  if (!meta.prompt) warnings.push(`${id}: 提示词为空`);
  if (!meta.image?.original_url) warnings.push(`${id}: 缺少原图链接`);

  const image = ["webp", "png", "jpg"].map((ext) => path.join(dir, `image.${ext}`)).find((file) => fs.existsSync(file));
  if (!image) {
    if (STRICT) problems.push(`${id}: 缺少原图文件（本地未下载）`);
    else warnings.push(`${id}: 缺少原图文件（本地未下载，可重新采集）`);
  }
}

const folders = fs
  .readdirSync(DATA, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
for (const folder of folders) {
  if (!seen.has(folder)) warnings.push(`${folder}: 文件夹不在索引中`);
}

console.log(`数据目录：${DATA}`);
console.log(`索引：${rows.length} 条，文件夹：${folders.length} 个`);
if (warnings.length) {
  console.log(`\n警告（${warnings.length}）：`);
  warnings.slice(0, 20).forEach((line) => console.log(`  · ${line}`));
  if (warnings.length > 20) console.log(`  … 另有 ${warnings.length - 20} 条`);
}
if (problems.length) {
  console.error(`\n问题（${problems.length}）：`);
  problems.slice(0, 20).forEach((line) => console.error(`  ✗ ${line}`));
  process.exit(2);
}
console.log("\n✓ 数据一致");
