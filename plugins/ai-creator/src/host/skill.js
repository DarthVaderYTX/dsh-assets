/**
 * Standard-format skill document loader for ai-creator.
 *
 * The skill lives in skills/ai-creator/SKILL.md with YAML frontmatter, the
 * same layout the other dsh-assets bundles use. The Host registers it as a
 * runtime skill during plugin apply, so it is disposed with the plugin fiber.
 */
import { readFileSync } from 'node:fs';
import { SKILL_FILE } from './paths.js';

function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

export function parseSkillDocument(raw) {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    throw new Error('ai-creator skill is missing YAML frontmatter.');
  }
  const end = normalized.indexOf('\n---', 4);
  if (end < 0) throw new Error('ai-creator skill frontmatter is not closed.');

  const meta = {};
  for (const line of normalized.slice(4, end).split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const match = /^([A-Za-z][A-Za-z0-9-]*):\s*(.*)$/.exec(line);
    if (!match) continue;
    meta[match[1]] = unquote(match[2]);
  }

  const name = meta.name || '';
  const description = meta.description || '';
  if (name === '' || description === '') {
    throw new Error('ai-creator skill requires name and description frontmatter.');
  }
  if (description.length > 480) {
    throw new Error('ai-creator skill description must be at most 480 characters.');
  }

  const content = normalized.slice(end + 4).replace(/^\n+/, '').trimEnd();
  if (!content.trim()) throw new Error('ai-creator skill content is empty.');

  return {
    name,
    description,
    ...(meta.whenToUse ? { whenToUse: meta.whenToUse } : {}),
    source: 'runtime',
    invocation: {
      modelInvocable: meta['disable-model-invocation'] !== 'true',
      userInvocable: meta['user-invocable'] !== 'false',
    },
    content,
  };
}

export const AI_CREATOR_SKILL = parseSkillDocument(readFileSync(SKILL_FILE, 'utf8'));
