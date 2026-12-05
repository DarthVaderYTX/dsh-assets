/**
 * Documentation and command surface of the bundled ai-creator skill.
 *
 * The panel lists the skill's reference material and offers copyable commands;
 * documents are read through a bounded, containment-checked reader so the
 * browser can preview a file without exposing the rest of the package.
 */
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPTS_DIRECTORY, SKILL_DIRECTORY, isInsideRoot } from './paths.js';

const READABLE_EXTENSIONS = new Set(['.md', '.mjs', '.json']);
const MAX_DOCUMENT_BYTES = 512 * 1024;

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function fileEntry(group, absolutePath) {
  let stat;
  try {
    stat = fs.statSync(absolutePath);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;
  const relative = toPosix(path.relative(SKILL_DIRECTORY, absolutePath));
  return {
    group,
    path: relative,
    label: path.basename(absolutePath),
    directory: toPosix(path.dirname(relative)) === '.' ? '' : toPosix(path.dirname(relative)),
    bytes: stat.size,
    title: readTitle(absolutePath) || path.basename(absolutePath, path.extname(absolutePath)),
  };
}

function readTitle(absolutePath) {
  if (path.extname(absolutePath) !== '.md') return '';
  try {
    const handle = fs.openSync(absolutePath, 'r');
    const buffer = Buffer.alloc(Math.min(1024, fs.fstatSync(handle).size));
    fs.readSync(handle, buffer, 0, buffer.length, 0);
    fs.closeSync(handle);
    const firstLines = buffer.toString('utf8').split('\n').slice(0, 12);
    for (const line of firstLines) {
      const match = /^#\s+(.+?)\s*$/.exec(line.trim());
      if (match) return match[1].slice(0, 80);
    }
  } catch {
    return '';
  }
  return '';
}

function listDirectory(group, directory, predicate) {
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && predicate(entry.name))
    .map((entry) => fileEntry(group, path.join(directory, entry.name)))
    .filter(Boolean);
}

export function listDocuments() {
  const documents = [
    fileEntry('skill', path.join(SKILL_DIRECTORY, 'SKILL.md')),
    fileEntry('skill', path.join(SKILL_DIRECTORY, 'README.md')),
    ...listDirectory('references', path.join(SKILL_DIRECTORY, 'references'), (name) => name.endsWith('.md')),
    ...listDirectory('workflows', path.join(SKILL_DIRECTORY, 'references', 'workflows'), (name) => name.endsWith('.md')),
    ...listDirectory('templates', path.join(SKILL_DIRECTORY, 'templates'), (name) => name.endsWith('.md')),
    ...listDirectory('scripts', SCRIPTS_DIRECTORY, (name) => name.endsWith('.mjs') || name.endsWith('.md')),
    ...listDirectory('scripts', path.join(SCRIPTS_DIRECTORY, 'lib'), (name) => name.endsWith('.mjs')),
    fileEntry('data', path.join(SKILL_DIRECTORY, 'data', 'README.md')),
  ].filter(Boolean);

  return documents.sort((a, b) => a.group.localeCompare(b.group) || a.path.localeCompare(b.path));
}

export function readDocument(relativePath) {
  const cleaned = String(relativePath ?? '').trim();
  if (!cleaned) throw Object.assign(new Error('缺少文档路径。'), { status: 400 });
  if (cleaned.includes('\0')) throw Object.assign(new Error('文档路径不合法。'), { status: 400 });
  const target = path.resolve(SKILL_DIRECTORY, cleaned);
  if (!isInsideRoot(SKILL_DIRECTORY, target) || target === path.resolve(SKILL_DIRECTORY)) {
    throw Object.assign(new Error('文档路径超出 skill 目录。'), { status: 400 });
  }
  if (!READABLE_EXTENSIONS.has(path.extname(target).toLowerCase())) {
    throw Object.assign(new Error('只能预览 .md / .mjs / .json 文件。'), { status: 400 });
  }
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw Object.assign(new Error('文档不存在。'), { status: 404 });
  }
  if (!stat.isFile()) throw Object.assign(new Error('文档不存在。'), { status: 404 });
  if (stat.size > MAX_DOCUMENT_BYTES) {
    throw Object.assign(new Error('文档超过 512 KB，无法在面板中预览。'), { status: 413 });
  }
  return { path: toPosix(path.relative(SKILL_DIRECTORY, target)), text: fs.readFileSync(target, 'utf8') };
}

function quote(value) {
  return `"${value}"`;
}

export function listCommands() {
  const script = (name) => quote(path.join(SCRIPTS_DIRECTORY, name));
  return [
    { id: 'doctor', command: `node ${script('doctor.mjs')}` },
    { id: 'new-project', command: `node ${script('new-project.mjs')} --type tvc --path "./my-tvc" --name "Acme 30s"` },
    { id: 'stage', command: `node ${script('stage.mjs')} --project "./my-tvc"` },
    { id: 'artifact', command: `node ${script('artifact.mjs')} --project "./my-tvc" --artifact 01-development/script --mode new` },
    { id: 'assemble', command: `node ${script('assemble.mjs')} --project "./my-tvc" --dry-run` },
    { id: 'collect', command: `node ${script('collect-images.mjs')} --limit 20 --dry-run` },
    { id: 'verify', command: `node ${script('verify-data.mjs')}` },
  ];
}

