#!/usr/bin/env node
/**
 * Validate relative Markdown links inside this skill.
 * External links (http/https/mailto) and pure anchors are ignored.
 *
 * Usage: node scripts/check-docs.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skip = new Set(["data/images", "node_modules", ".git"]);
const problems = [];
let checked = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(SKILL_DIR, full).replace(/\\/g, "/");
    if (skip.has(rel) || rel.startsWith("data/images/")) continue;
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".md")) check(full);
  }
}

function check(file) {
  const text = fs.readFileSync(file, "utf8");
  const pattern = /\]\(([^)\s]+)\)/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const target = match[1];
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const clean = target.split("#")[0];
    if (!clean) continue;
    checked += 1;
    const resolved = path.resolve(path.dirname(file), decodeURI(clean));
    if (!fs.existsSync(resolved)) {
      problems.push(`${path.relative(SKILL_DIR, file)} -> ${target}`);
    }
  }
}

walk(SKILL_DIR);
console.log(`checked ${checked} relative links`);
if (problems.length) {
  console.error(`broken ${problems.length}:`);
  for (const line of problems) console.error(`  ✗ ${line}`);
  process.exit(1);
}
console.log("✓ links ok");
