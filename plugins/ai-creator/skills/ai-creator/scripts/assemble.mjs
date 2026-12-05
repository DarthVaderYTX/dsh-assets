#!/usr/bin/env node
/**
 * Assemble a final video from an EDL (edit decision list) with ffmpeg.
 *
 * EDL (edl.json in the project root by default):
 * {
 *   "width": 1080, "height": 1920, "fps": 30,
 *   "clips":  [{"file": "03-production/shots/S01-01/take-01.mp4", "in": 0, "out": 3.2}],
 *   "audio":  [{"file": "04-post/audio/vo-01.mp3", "start": 0, "gain": 0}],
 *   "music":  [{"file": "04-post/audio/bgm.mp3", "gain": -15, "loop": true}],
 *   "subtitles": "04-post/subtitles/subs.srt",
 *   "output": "06-delivery/master.mp4"
 * }
 *
 * Paths are relative to the project directory. This script replaces manual
 * timeline assembly: the timeline itself is data, rendering is deterministic.
 *
 * Usage:
 *   node scripts/assemble.mjs --project <dir>
 *   node scripts/assemble.mjs --project <dir> --edl custom.json --dry-run
 */

import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { loadProject } from "./lib/project.mjs";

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
    } else out[key] = true;
  }
  return out;
}

if (!args.project) {
  console.error("用法: node scripts/assemble.mjs --project <目录> [--edl edl.json] [--dry-run]");
  process.exit(2);
}

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const ctx = loadProject(String(args.project));
const projectDir = ctx.dir;
const edlPath = path.resolve(projectDir, String(args.edl ?? "edl.json"));
if (!fs.existsSync(edlPath)) {
  console.error(`找不到 EDL：${edlPath}`);
  process.exit(2);
}
const edl = JSON.parse(fs.readFileSync(edlPath, "utf8"));

const clips = edl.clips ?? [];
if (!clips.length) {
  console.error("EDL 没有 clips");
  process.exit(2);
}
const width = Number(edl.width ?? 1080);
const height = Number(edl.height ?? 1920);
const fps = Number(edl.fps ?? 30);
const output = path.resolve(projectDir, String(edl.output ?? "06-delivery/master.mp4"));

function rel(file) {
  const absolute = path.resolve(projectDir, String(file));
  if (!fs.existsSync(absolute)) throw new Error(`缺少素材：${absolute}`);
  return path.relative(projectDir, absolute).replace(/\\/g, "/");
}

function filterPath(file) {
  // ffmpeg filtergraph escaping: backslashes to slashes, then escape separators.
  return rel(file).replace(/([:'\[\],; ])/g, "\\$1");
}

const inputs = [];
const videoParts = [];
let duration = 0;

clips.forEach((clip, i) => {
  const file = rel(clip.file);
  const start = Number(clip.in ?? 0);
  const end = clip.out !== undefined ? Number(clip.out) : start + 5;
  const length = Math.max(0.1, end - start);
  duration += length;
  inputs.push({ file, loop: false });
  videoParts.push(
    `[${i}:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS,` +
    `scale=${width}:${height}:force_original_aspect_ratio=increase,` +
    `crop=${width}:${height},fps=${fps},setsar=1,format=yuv420p[v${i}]`,
  );
});

const videoLabels = clips.map((_, i) => `[v${i}]`).join("");
let videoChain = `${videoLabels}concat=n=${clips.length}:v=1:a=0[vcat]`;
videoChain += `;[vcat]${edl.subtitles ? `subtitles=${filterPath(edl.subtitles)},` : ""}null[v]`;
videoParts.push(videoChain);

const audioTracks = [...(edl.audio ?? []), ...(edl.music ?? []).map((track) => ({ ...track, music: true }))];
const audioParts = [];
let audioIndex = clips.length;
if (audioTracks.length) {
  audioTracks.forEach((track, i) => {
    const file = rel(track.file);
    inputs.push({ file, loop: Boolean(track.loop) });
    const startMs = Math.round(Number(track.start ?? 0) * 1000);
    const gain = Number(track.gain ?? 0);
    const volume = gain ? `volume=${gain}dB,` : "";
    audioParts.push(
      `[${audioIndex}:a]${volume}atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS,` +
      `adelay=${startMs}|${startMs},apad,atrim=0:${duration.toFixed(3)}[a${i}]`,
    );
    audioIndex += 1;
  });
  const labels = audioTracks.map((_, i) => `[a${i}]`).join("");
  audioParts.push(`${labels}amix=inputs=${audioTracks.length}:normalize=0:dropout_transition=0[a]`);
} else {
  inputs.push({ silent: true });
  audioParts.push(`[${audioIndex}:a]atrim=0:${duration.toFixed(3)}[a]`);
}

const filter = [...videoParts, ...audioParts].join(";");
const ffArgs = [
  "-y",
  ...inputs.flatMap((item) => {
    if (item.silent) return ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"];
    if (item.loop) return ["-stream_loop", "-1", "-i", item.file];
    return ["-i", item.file];
  }),
  "-filter_complex", filter,
  "-map", "[v]", "-map", "[a]",
  "-c:v", "libx264", "-preset", "medium", "-crf", String(Number(edl.crf ?? 18)),
  "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "192k",
  "-movflags", "+faststart",
  "-shortest",
  path.relative(projectDir, output).replace(/\\/g, "/"),
];

if (args["dry-run"]) {
  console.log(`ffmpeg ${ffArgs.map((part) => (/\s/.test(part) ? JSON.stringify(part) : part)).join(" ")}`);
  console.log(`duration: ${duration.toFixed(2)}s, output: ${path.relative(projectDir, output)}`);
  process.exit(0);
}

const probe = spawnSync(FFMPEG, ["-version"], { encoding: "utf8" });
if (probe.error) {
  console.error(
    `无法启动 ffmpeg（${FFMPEG}）。\n` +
    "macOS: brew install ffmpeg\n" +
    "Ubuntu/Debian: sudo apt install ffmpeg\n" +
    "Windows: winget install Gyan.FFmpeg（或设置 FFMPEG_PATH）",
  );
  process.exit(2);
}

fs.mkdirSync(path.dirname(output), { recursive: true });
const child = spawn(FFMPEG, ffArgs, { cwd: projectDir, stdio: "inherit" });
child.on("error", (error) => {
  console.error(`无法启动 ffmpeg（${FFMPEG}）：${error.message}。可设置 FFMPEG_PATH 指向可执行文件。`);
  process.exit(2);
});
child.on("exit", (code) => {
  if (code !== 0) {
    console.error(`ffmpeg 失败，退出码 ${code}`);
    process.exit(code ?? 1);
  }
  const size = fs.statSync(output).size;
  console.log(`assembled: ${output} (${(size / 1048576).toFixed(1)} MB, ${duration.toFixed(2)}s)`);
});
