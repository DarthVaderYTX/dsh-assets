#!/usr/bin/env node
/**
 * Create an ai-creator project at a given path: stage folders, registry and
 * README. Every stage output is versioned (v<major>.r<revision>) and tracked
 * in project.json by scripts/artifact.mjs.
 *
 * The scaffolding itself lives in ./lib/scaffold.mjs so the ai-creator plugin's
 * Host half can create the same project without duplicating the layout.
 *
 * Usage:
 *   node scripts/new-project.mjs --type tvc --path ./work/acme-tvc --name "Acme 30s"
 *   node scripts/new-project.mjs --type ugc-short --path ./my-short
 */

import { createProject, creationChecklist, ScaffoldError } from "./lib/scaffold.mjs";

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

if (!args.type || !args.path) {
  console.error("用法: node scripts/new-project.mjs --type <ugc-short|ugc-long|tvc|series|film> --path <目录> [--name 项目名] [--force]");
  process.exit(2);
}

try {
  const result = createProject({
    type: String(args.type),
    name: args.name === undefined ? undefined : String(args.name),
    target: String(args.path),
    force: Boolean(args.force),
  });
  console.log(`created ${result.typeConfig.label} project: ${result.target}`);
  for (const entry of creationChecklist(result.typeConfig)) console.log(`  ${entry}`);
  const firstStage = result.typeConfig.stages[0];
  const firstOutput =
    (firstStage?.outputs ?? []).find((output) => output.required !== false) ?? (firstStage?.outputs ?? [])[0];
  const firstArtifact = `${firstStage?.dir ?? "00-brief"}/${firstOutput?.id ?? "brief"}`;
  console.log(`next: node scripts/artifact.mjs --project "${result.target}" --artifact ${firstArtifact} --mode new`);
} catch (error) {
  if (error instanceof ScaffoldError && error.code === "EUNKNOWN_TYPE") {
    console.error(error.message);
    process.exit(2);
  }
  if (error instanceof ScaffoldError && error.code === "EEXIST") {
    console.error(error.message);
    process.exit(2);
  }
  throw error;
}
