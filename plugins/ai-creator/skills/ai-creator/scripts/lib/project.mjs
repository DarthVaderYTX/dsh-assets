/**
 * Shared project model for ai-creator scripts and plugin halves.
 * Kept dependency-free (Node built-ins only).
 *
 * `TYPES[type].stages` carries the structured deliverable specs that drive the
 * CLI scaffold, the project brief printed by `context.mjs`, and the panel's
 * read-only stage checklist:
 *
 *   { id, title, kind: 'text' | 'media' | 'collection', required, template? }
 *
 * - text:       one versioned markdown artifact at the stage root
 * - media:      one versioned file artifact (image / video / audio) at the stage root
 * - collection: a directory of files, versioned through a `<id>.manifest` artifact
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

const text = (id, title, options = {}) => ({ id, title, kind: "text", required: true, ...options });
const media = (id, title, options = {}) => ({ id, title, kind: "media", required: true, ...options });
const collection = (id, title, options = {}) => ({ id, title, kind: "collection", required: true, ...options });

export const TYPES = {
  "ugc-short": {
    label: "UGC 短视频",
    stages: [
      {
        dir: "00-brief",
        title: "立项与 brief",
        outputs: [text("brief", "项目 brief")],
      },
      {
        dir: "01-development",
        title: "开发：钩子、脚本、分镜",
        outputs: [
          text("hooks", "钩子清单", { required: false, template: "templates/shot-list.md" }),
          text("script", "脚本", { template: "templates/shot-list.md" }),
          text("storyboard", "分镜表", { template: "templates/shot-list.md" }),
        ],
      },
      {
        dir: "02-preproduction",
        title: "视觉锚点：角色、风格",
        outputs: [
          collection("characters", "角色三视图"),
          media("style", "风格参考图"),
        ],
      },
      {
        dir: "03-production",
        title: "关键帧与镜头视频",
        outputs: [
          collection("keyframes", "关键帧"),
          collection("shots", "镜头视频"),
        ],
      },
      {
        dir: "04-post",
        title: "配音、音乐、字幕、封面、剪辑",
        outputs: [
          collection("audio", "配音 / 音乐 / 音效", { template: "templates/audio-brief.md" }),
          text("subtitles", "字幕 (SRT)"),
          media("cover", "封面", { required: false }),
          collection("edit", "剪辑与 EDL"),
        ],
      },
      {
        dir: "05-review",
        title: "平台规则与终审",
        outputs: [
          text("compliance", "合规检查"),
          text("qc", "QC 记录"),
        ],
      },
      {
        dir: "06-delivery",
        title: "成片与发布包",
        outputs: [
          media("master", "成片"),
          text("publish", "发布包"),
        ],
      },
    ],
    gate: "平台规则/版权/广告标识",
  },
  "ugc-long": {
    label: "UGC 长视频",
    stages: [
      {
        dir: "00-brief",
        title: "立项与 brief",
        outputs: [text("brief", "项目 brief")],
      },
      {
        dir: "01-development",
        title: "研究、提纲、脚本、画面方案",
        outputs: [
          text("research", "研究与来源"),
          text("outline", "提纲"),
          text("script", "脚本"),
          text("shot-plan", "画面方案"),
        ],
      },
      {
        dir: "02-preproduction",
        title: "风格锚点与视觉母题",
        outputs: [
          media("style", "风格参考图"),
          collection("characters", "角色素材", { required: false }),
        ],
      },
      {
        dir: "03-production",
        title: "静帧与动态插入",
        outputs: [
          collection("visuals", "静帧"),
          collection("motion", "动态插入", { required: false }),
        ],
      },
      {
        dir: "04-post",
        title: "旁白、音乐、字幕、章节、剪辑",
        outputs: [
          collection("audio", "旁白 / 音乐 / 音效", { template: "templates/audio-brief.md" }),
          text("subtitles", "字幕 (SRT)"),
          text("chapters", "章节时间码", { required: false }),
          media("cover", "封面", { required: false }),
          collection("edit", "剪辑与 EDL"),
        ],
      },
      {
        dir: "05-review",
        title: "事实核查与终审",
        outputs: [
          text("fact-check", "事实核查"),
          text("qc", "QC 记录"),
        ],
      },
      {
        dir: "06-delivery",
        title: "成片与发布包",
        outputs: [
          media("master", "成片"),
          text("publish", "发布包"),
        ],
      },
    ],
    gate: "事实核查/赞助披露/版权",
  },
  tvc: {
    label: "TVC 广告",
    stages: [
      {
        dir: "00-brief",
        title: "客户 brief",
        outputs: [text("brief", "客户 brief")],
      },
      {
        dir: "01-development",
        title: "策略、创意、脚本、故事板",
        outputs: [
          text("strategy", "策略"),
          text("concepts", "创意路线", { required: false }),
          text("script", "脚本"),
          collection("storyboard", "故事板"),
        ],
      },
      {
        dir: "02-preproduction",
        title: "产品/场景资产与 animatic",
        outputs: [
          collection("assets", "产品与场景资产"),
          media("animatic", "动态分镜 (animatic)"),
        ],
      },
      {
        dir: "03-production",
        title: "成片镜头",
        outputs: [collection("shots", "成片镜头")],
      },
      {
        dir: "04-post",
        title: "配音、音乐、剪辑与多版本",
        outputs: [
          collection("audio", "配音 / 音乐 / 音效", { template: "templates/audio-brief.md" }),
          collection("edit", "剪辑与多版本 EDL"),
        ],
      },
      {
        dir: "05-review",
        title: "合规与客户终审",
        outputs: [
          text("compliance", "合规检查"),
          text("approval", "客户审批记录"),
        ],
      },
      {
        dir: "06-delivery",
        title: "Master 与平台版本",
        outputs: [
          media("master", "Master"),
          collection("deliver", "平台版本与交付包"),
          text("publish", "发布包"),
        ],
      },
    ],
    gate: "PPM1/PPM2、客户签字、广告法",
  },
  series: {
    label: "电视剧集",
    stages: [
      {
        dir: "00-brief",
        title: "立项与 bible",
        outputs: [
          text("bible", "剧集 bible"),
          text("brief", "项目 brief", { required: false }),
        ],
      },
      {
        dir: "01-development",
        title: "季弧线、分集大纲、试播集剧本",
        outputs: [
          text("season-arc", "季弧线"),
          collection("episodes", "分集大纲"),
          collection("scripts", "分集剧本"),
        ],
      },
      {
        dir: "02-preproduction",
        title: "角色、场景、连续性",
        outputs: [
          collection("characters", "角色设定"),
          collection("locations", "场景设定"),
          text("continuity", "连续性表"),
        ],
      },
      {
        dir: "03-production",
        title: "分镜、关键帧、样片镜头",
        outputs: [
          collection("storyboard", "分镜"),
          collection("keyframes", "关键帧"),
          collection("shots", "样片镜头"),
        ],
      },
      {
        dir: "04-post",
        title: "剪辑、配音、音乐、字幕",
        outputs: [
          collection("edit", "剪辑与 EDL"),
          collection("audio", "配音 / 音乐 / 音效", { template: "templates/audio-brief.md" }),
          text("subtitles", "字幕 (SRT)"),
        ],
      },
      {
        dir: "05-review",
        title: "送审包与平台审片",
        outputs: [
          collection("pitch", "送审包"),
          text("compliance", "合规检查"),
          text("qc", "QC 记录"),
        ],
      },
      {
        dir: "06-delivery",
        title: "样片与提案交付",
        outputs: [
          media("master", "样片"),
          text("publish", "提案与发布包"),
        ],
      },
    ],
    gate: "剧本终审、平台审片、连续性",
  },
  film: {
    label: "电影 / 概念片",
    stages: [
      {
        dir: "00-brief",
        title: "概念与立项",
        outputs: [
          text("concept", "概念文档"),
          text("brief", "项目 brief", { required: false }),
        ],
      },
      {
        dir: "01-development",
        title: "剧本、lookbook、分镜",
        outputs: [
          text("script", "剧本"),
          collection("lookbook", "视觉参考 (lookbook)"),
          collection("storyboard", "分镜"),
          text("shot-list", "镜头表", { template: "templates/shot-list.md" }),
        ],
      },
      {
        dir: "02-preproduction",
        title: "角色、场景、道具",
        outputs: [
          collection("characters", "角色设定"),
          collection("locations", "场景设定"),
          collection("props", "道具设定", { required: false }),
        ],
      },
      {
        dir: "03-production",
        title: "关键帧与镜头视频",
        outputs: [
          collection("keyframes", "关键帧"),
          collection("shots", "镜头视频"),
          collection("audio", "现场/参考声音", { required: false }),
        ],
      },
      {
        dir: "04-post",
        title: "剪辑、声音、调色",
        outputs: [
          collection("edit", "剪辑与 EDL"),
          collection("sound", "声音与混音"),
          text("grade", "调色与 QC 方案"),
        ],
      },
      {
        dir: "05-review",
        title: "技术 QC 与合规",
        outputs: [
          text("qc", "QC 记录"),
          text("compliance", "合规检查"),
        ],
      },
      {
        dir: "06-delivery",
        title: "Master、预告片、提案包",
        outputs: [
          media("master", "Master"),
          media("teaser", "预告片", { required: false }),
          collection("pitch", "提案包"),
        ],
      },
    ],
    gate: "剧本终审、技术 QC、交付规范",
  },
};

export function loadProject(dir) {
  const projectDir = path.resolve(String(dir));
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

export function stageSpec(project, stage) {
  const config = typeConfig(project);
  return (config.stages ?? []).find((entry) => entry.dir === stage) ?? null;
}

export function stageOutputs(project, stage) {
  const spec = stageSpec(project, stage);
  return spec ? spec.outputs ?? [] : [];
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
  const pattern = new RegExp(`^${escapeRegExp(artifactName)}\\.v(\\d+)\\.r(\\d+)\\.[^.]+$`);
  return fs
    .readdirSync(dir)
    .map((name) => name.match(pattern))
    .filter(Boolean)
    .map((match) => ({ version: Number(match[1]), revision: Number(match[2]), name: match[0] }))
    .sort((a, b) => a.version - b.version || a.revision - b.revision);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
