#!/usr/bin/env node
/**
 * Generate an external-tool handoff packet for one stage deliverable.
 *
 * The packet is a markdown file under refs/handoff/ containing the prompt
 * structure, parameters, expected file names, and the exact registration
 * commands, so the user can generate media in Jimeng (or any other tool) and
 * then hand the files back to the agent for registration.
 *
 * Usage:
 *   node scripts/handoff.mjs --project . --artifact 03-production/keyframes
 *   node scripts/handoff.mjs --project . --artifact 04-post/audio --kind audio --force
 */

import fs from "node:fs";
import path from "node:path";
import { stageSpec, TYPES } from "./lib/project.mjs";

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
if (!args.project || !args.artifact) {
  console.error("用法: node scripts/handoff.mjs --project <项目目录> --artifact <阶段/产出> [--kind text|image|video|audio] [--note 说明] [--force]");
  process.exit(2);
}

const projectDir = path.resolve(String(args.project));
const registryPath = path.join(projectDir, "project.json");
if (!fs.existsSync(registryPath)) {
  console.error(`不是 ai-creator 项目（缺少 project.json）：${projectDir}`);
  process.exit(2);
}
const project = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const artifact = String(args.artifact);
if (!artifact.includes("/")) {
  console.error("--artifact 必须是 <阶段目录>/<产出>，例如 03-production/keyframes");
  process.exit(2);
}
const [stage, name] = artifact.split("/");
if (!fs.existsSync(path.join(projectDir, stage))) {
  console.error(`阶段目录不存在：${stage}`);
  process.exit(2);
}

const spec = stageSpec(project, stage);
const output = spec ? (spec.outputs ?? []).find((entry) => entry.id === name) : null;
const typeLabel = TYPES[project.type]?.label ?? project.type;
const requestedKind = args.kind ? String(args.kind).toLowerCase() : "";
const kind = ["text", "image", "video", "audio"].includes(requestedKind)
  ? requestedKind
  : output?.kind === "text"
    ? "text"
    : output?.kind === "media"
      ? "image"
      : "image";
const collection = output ? output.kind === "collection" : false;
const title = output?.title ?? name;

const handoffDir = path.join(projectDir, "refs", "handoff");
const target = path.join(handoffDir, `${stage}-${name}.md`);
if (fs.existsSync(target) && !args.force) {
  console.error(`交接包已存在：${path.relative(projectDir, target)}（需要覆盖请加 --force）`);
  process.exit(2);
}
fs.mkdirSync(handoffDir, { recursive: true });

const note = args.note ? String(args.note) : "";
const bullets = (items) => items.map((item) => `- ${item}`).join("\n");
const extensionHints = { text: "md", image: "png", video: "mp4", audio: "wav" };
const defaultExt = extensionHints[kind] ?? "md";

const imagePrompt = `[主体] 谁/什么：
[场景/动作] 地点、时间/天气、正在做什么、环境细节：
[镜头] 景别 / 焦段 / 机位 / 构图：
[光线] 方向 / 质感 / 色温与时间：
[风格] 1–3 个风格词、材质/媒介、色调：
[画质/文字] 画质词；要出现的文字内容、位置、字体（没有就删掉）`;

const videoPrompt = `主体动作：
镜头运动：
环境：
风格：
时长：5 秒`;

const audioBrief = `用途：
风格：
情绪（2–3 个词）：
时长 / BPM / 结构：
乐器：
人声：
避免：`;

const textBrief = `写作目的：
目标读者：
必须包含的信息：
长度与格式：
参考：上一阶段产物与 brief`;

const promptBlock =
  kind === "image"
    ? imagePrompt
    : kind === "video"
      ? videoPrompt
      : kind === "audio"
        ? audioBrief
        : textBrief;

const parameterTable =
  kind === "image"
    ? `| 参数 | 建议 |
| --- | --- |
| 模型 | Seedream 4.7 / 5.0 Pro（写实与复杂指令） |
| 比例 | 9:16 / 16:9 / 1:1 / 3:4（按交付画幅，不要后期裁） |
| 步数 | 10–20 日常，文字/复杂结构 25–35 |
| 参考强度 | 风格 0.3–0.5；构图/角色 0.6–0.8 |
| 批量 | 同一提示词出 3–5 张再挑 |`
    : kind === "video"
      ? `| 参数 | 建议 |
| --- | --- |
| 方式 | 图生视频优先（先出首帧） |
| 时长 | 单镜头 5–10 秒 |
| 比例 | 与成片一致 |
| 分辨率 | 先 720p 试，定稿再 1080p+ |
| 运动 | 中低强度更稳 |`
      : kind === "audio"
        ? `| 参数 | 建议 |
| --- | --- |
| 响度 | 短视频约 -14 LUFS，播客 -16 LUFS |
| 格式 | WAV 48kHz/24bit 交付 |
| 混音 | 人声 -6~-3 dB，音乐 -18~-12 dB |`
        : `| 参数 | 建议 |
| --- | --- |
| 格式 | Markdown，按模板填写 |
| 审阅 | 先给出结构，再补细节 |`;

const naming = collection
  ? `文件放进 \`${stage}/${name}/\`（可建子目录），建议命名 \`<主题>-<序号>.${defaultExt}\`；素材齐了以后登记清单：`
  : `把生成的文件放在项目外或项目内任意位置，然后登记为版本化产出：`;

const registerCommand = collection
  ? `node scripts/artifact.mjs --project "${projectDir}" --artifact ${artifact} --manifest --mode new`
  : `node scripts/artifact.mjs --project "${projectDir}" --artifact ${artifact} --from <生成的文件> --mode new`;

const content = `# 外部工具交接包：${title}

- 项目：${project.name ?? path.basename(projectDir)}（${typeLabel}）
- 阶段：${stage}${spec ? ` ${spec.title}` : ""}
- 产出：${artifact}（${output?.kind ?? "自定义"}，${collection ? "目录型" : "单文件"}）
- 生成时间：${new Date().toISOString()}
${note ? `- 补充要求：${note}\n` : ""}
> 面板只读展示；本文件由 skill 生成，供外部工具生成后回填登记。

## 1. 目标

本阶段需要交付「${title}」。${collection ? "这是目录型产出：素材按主题/镜头组织，登记时生成清单版本。" : "这是单文件产出：每个版本一个文件。"}

## 2. 提示词（按需填写）

\`\`\`text
${promptBlock}
\`\`\`

## 3. 参数建议

${parameterTable}

## 4. 输出与回填

${naming}

\`\`\`bash
${registerCommand}
\`\`\`

**版本规则**：创建新版本用 \`--mode new\`，在现有版本上改（r+1）用 \`--mode update\`；登记前先和用户确认，任何版本都不会覆盖已有文件。

## 5. 交付前自检

${bullets([
  "画幅与交付用途一致，主体完整未被裁切",
  kind === "audio" ? "无爆音、电流声、突然截断" : "无畸形、错字、水印、穿帮",
  "风格/角色与本项目已有产物一致",
  "已记录模型、参数、参考图（便于复现）",
  "版权与授权符合 references/external-tools.md 的要求",
])}

## 6. 相关文档

- 阶段引导：\`references/stage-guides/${stage}.md\`
- 外部工具契约：\`references/external-tools.md\`
${output?.template ? `- 模板：\`${output.template}\`\n` : ""}`;

fs.writeFileSync(target, content);
console.log(`handoff: ${path.relative(projectDir, target)}`);
console.log(`next: ${registerCommand}`);
