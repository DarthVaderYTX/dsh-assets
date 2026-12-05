#!/usr/bin/env node
/**
 * Project context for the ai-creator skill.
 *
 * The agent runs this before any creative work so the conversation follows the
 * user's current project and stage. Resolution order:
 *   1. --project <dir>
 *   2. AI_CREATOR_PROJECT environment variable
 *   3. the panel's active-project pointer ($DSH_HOME/ai-creator/active-project.json)
 *   4. the only project under $DSH_HOME/ai-creator/projects (newest wins if many)
 *
 * Usage:
 *   node scripts/context.mjs                 # human-readable brief
 *   node scripts/context.mjs --json          # machine-readable brief
 *   node scripts/context.mjs --project ./work/acme-tvc
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatBrief, projectBrief } from "./lib/brief.mjs";
import { dshHome as settingsDshHome, effectiveProjectsRoot, readSettings } from "./lib/settings.mjs";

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

const args = parseArgs(process.argv.slice(2));

function dshHome() {
  return settingsDshHome();
}

function projectsRoot() {
  return effectiveProjectsRoot(readSettings().settings);
}

function mediaSettings() {
  const settings = readSettings().settings;
  return {
    enabled: settings.mediaEnabled,
    routes: {
      image: { provider: settings.mediaImageAgentProvider, model: settings.mediaImageAgentModel },
      audio: { provider: settings.mediaAudioAgentProvider, model: settings.mediaAudioAgentModel },
      video: { provider: settings.mediaVideoAgentProvider, model: settings.mediaVideoAgentModel },
    },
    engines: {
      image: settings.mediaImageEngine,
      audio: settings.mediaAudioEngine,
      video: settings.mediaVideoEngine,
    },
    baseURL: settings.mediaBaseURL,
    outputDir: settings.mediaOutputDir || path.join(dshHome(), "ai-creator", "generated"),
  };
}

function pointerFile() {
  return path.join(dshHome(), "ai-creator", "active-project.json");
}

function readPointer() {
  try {
    const parsed = JSON.parse(fs.readFileSync(pointerFile(), "utf8"));
    return typeof parsed.dir === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function listProjects() {
  const root = projectsRoot();
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const projects = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    try {
      const project = JSON.parse(fs.readFileSync(path.join(dir, "project.json"), "utf8"));
      projects.push({ dir, updated: typeof project.updated === "string" ? project.updated : "" });
    } catch {
      /* not a project */
    }
  }
  return projects.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

function resolveProjectDir() {
  const explicit = typeof args.project === "string" ? args.project : "";
  if (explicit) return { dir: path.resolve(explicit), source: "--project" };

  const fromEnv = (process.env.AI_CREATOR_PROJECT || "").trim();
  if (fromEnv) return { dir: path.resolve(fromEnv), source: "AI_CREATOR_PROJECT" };

  const pointer = readPointer();
  if (pointer) return { dir: path.resolve(pointer.dir), source: "面板当前项目" };

  const projects = listProjects();
  if (projects.length === 1) return { dir: projects[0].dir, source: "项目目录中的唯一项目" };
  if (projects.length > 1) return { dir: projects[0].dir, source: "项目目录中最近更新的项目" };
  return { dir: "", source: "" };
}

function printMissing() {
  const root = projectsRoot();
  console.log("没有找到可用的 ai-creator 项目。");
  console.log("");
  console.log("可选做法：");
  console.log("- 新建项目：node scripts/new-project.mjs --type <ugc-short|ugc-long|tvc|series|film> --path <目录> --name \"项目名\"");
  console.log(`- 在面板左侧栏「AI 创作」里选择一个已有项目（会写入 ${pointerFile()}）`);
  console.log(`- 或把项目放进 ${root}，再用 --project <目录> 指定`);
  if (typeof args.json !== "undefined") {
    console.log(JSON.stringify({ project: null, projectsRoot: root, pointerFile: pointerFile(), suggestions: [] }, null, 2));
  }
}

const resolved = resolveProjectDir();
if (!resolved.dir) {
  printMissing();
  process.exit(0);
}

let brief;
try {
  brief = projectBrief(resolved.dir);
} catch (error) {
  console.error(`无法读取项目：${error instanceof Error ? error.message : String(error)}`);
  console.log("提示：项目目录必须包含有效的 project.json。");
  process.exit(2);
}

// Attach where the project came from so the agent can tell the user.
brief.resolution = {
  source: resolved.source,
  pointerFile: pointerFile(),
  projectsRoot: projectsRoot(),
};
brief.media = mediaSettings();

if (args.json) {
  console.log(JSON.stringify(brief, null, 2));
  process.exit(0);
}

console.log(formatBrief(brief));
console.log("");
console.log(`上下文来源：${resolved.source}`);
console.log("");
console.log("常用命令：");
console.log(`- 登记外部生成的文件：node scripts/artifact.mjs --project <项目> --artifact <阶段>/<产出> --from <文件> --mode new|update`);
console.log(`- 登记目录型产出清单：node scripts/artifact.mjs --project <项目> --artifact <阶段>/<产出> --manifest --mode new|update`);
console.log(`- 生成外部工具交接包：node scripts/handoff.mjs --project <项目> --artifact <阶段>/<产出>`);
console.log(`- 推进/回退阶段：node scripts/stage.mjs --project <项目> --next|--goto <阶段> [--force]`);
if (brief.guide) {
  const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  console.log(`- 阶段引导：${path.join(skillRoot, brief.guide)}`);
}
console.log("");
console.log("媒体生成（交给子代理，主模型不切换）：");
for (const kind of ["image", "audio", "video"]) {
  const route = brief.media.routes[kind];
  const engine = brief.media.engines[kind];
  const line = route.provider && route.model ? `${route.provider}/${route.model}` : "默认 agent 模型";
  console.log(`- ${kind} 子代理：${line}；引擎：${engine}`);
}
if (!brief.media.enabled) console.log("- 注意：媒体生成已在配置中心关闭。");
console.log("- 用法：调用 media_agent(kind, request, project?, artifact?, mode?)；生成后按项目版本规则登记，面板会显示预览。");
