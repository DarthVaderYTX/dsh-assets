/**
 * Shared project model for ai-creator scripts.
 * Kept dependency-free (Node built-ins only).
 */

import fs from "node:fs";
import path from "node:path";

export const STAGES = [
  "00-brief",
  "01-development",
  "02-preproduction",
  "03-production",
  "04-post",
  "05-review",
  "06-delivery",
];

export const TYPES = {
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

export function loadProject(dir) {
  const projectDir = path.resolve(dir);
  const file = path.join(projectDir, "project.json");
  if (!fs.existsSync(file)) throw new Error(`不是 ai-creator 项目（缺少 project.json）：${projectDir}`);
  return { dir: projectDir, file, project: JSON.parse(fs.readFileSync(file, "utf8")) };
}

export function saveProject(ctx) {
  ctx.project.updated = new Date().toISOString();
  fs.writeFileSync(ctx.file, JSON.stringify(ctx.project, null, 2));
}

export function stageIndex(stage) {
  return STAGES.indexOf(stage);
}

export function typeConfig(project) {
  return TYPES[project.type] ?? { label: project.type, stages: [], gate: "" };
}

export function stageOutputs(project, stage) {
  const config = typeConfig(project);
  const row = config.stages.find(([dir]) => dir === stage);
  return row ? row[2] : [];
}

/** Artifacts recorded in project.json, grouped by stage, newest first. */
export function artifactsByStage(project) {
  const groups = {};
  for (const [key, entry] of Object.entries(project.artifacts ?? {})) {
    const stage = key.split("/")[0];
    (groups[stage] ??= []).push({ key, ...entry });
  }
  return groups;
}

/** Scan disk for versioned files such as script.v1.r2.md. */
export function scanVersions(projectDir, stage, artifactName) {
  const dir = path.join(projectDir, stage);
  if (!fs.existsSync(dir)) return [];
  const pattern = new RegExp(`^${artifactName}\\.v(\\d+)\\.r(\\d+)\\.[^.]+$`);
  return fs
    .readdirSync(dir)
    .map((name) => name.match(pattern))
    .filter(Boolean)
    .map((match) => ({ version: Number(match[1]), revision: Number(match[2]), name: match[0] }))
    .sort((a, b) => a.version - b.version || a.revision - b.revision);
}
