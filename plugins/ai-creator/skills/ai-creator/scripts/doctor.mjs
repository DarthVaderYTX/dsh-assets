#!/usr/bin/env node
/**
 * Cross-platform environment check for ai-creator.
 *
 * Verifies Node version, path handling, write access and ffmpeg (needed only
 * for scripts/assemble.mjs). Run this first when a script behaves differently
 * on Windows, macOS or Linux.
 *
 * Usage: node scripts/doctor.mjs
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
const issues = [];
const warnings = [];

const major = Number(process.versions.node.split(".")[0]);
console.log(`platform: ${process.platform} (${process.arch})`);
console.log(`node: ${process.versions.node}`);
console.log(`cwd: ${process.cwd()}`);
console.log(`skill: ${SKILL_DIR}`);
if (major < 18) issues.push(`Node ${process.versions.node} 太旧，需要 Node 18+`);

try {
  const probe = path.join(SKILL_DIR, `.doctor-${process.pid}.tmp`);
  fs.writeFileSync(probe, "ok");
  fs.unlinkSync(probe);
  console.log("write: ok");
} catch (error) {
  issues.push(`skill 目录不可写：${error.message}`);
}

const result = spawnSync(ffmpeg, ["-version"], { encoding: "utf8" });
if (result.error) {
  warnings.push(`未找到 ffmpeg（${ffmpeg}）；仅 scripts/assemble.mjs 需要，可用 FFMPEG_PATH 指定路径`);
} else {
  const first = (result.stdout || "").split("\n")[0].trim();
  console.log(`ffmpeg: ${first || "ok"}`);
}

if (issues.length) {
  console.error("\n问题:");
  for (const line of issues) console.error(`  ✗ ${line}`);
  process.exit(1);
}
if (warnings.length) {
  console.warn("\n提示:");
  for (const line of warnings) console.warn(`  ! ${line}`);
  console.log("\n✓ 基础环境可用（组装视频前请安装 ffmpeg）");
  process.exit(0);
}
console.log("\n✓ 环境就绪");
