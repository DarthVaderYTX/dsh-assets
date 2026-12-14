// 图存储：实验与子图分目录管理，每张图一个目录。
//   experiments/<folder>/experiment.json   可独立运行的实验
//   subgraphs/<folder>/subgraph.json       被图模块引用的子图
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { DATA_VERSION } from './constants.js';
import { safeSegment } from './executor.js';

const CATEGORIES = ['experiments', 'subgraphs'];

function shortHash(value) {
  return createHash('sha1').update(String(value)).digest('hex').slice(0, 8);
}

function categoryRoot(root, category) {
  return path.join(root, category);
}

function fileNameFor(category) {
  return category === 'subgraphs' ? 'subgraph.json' : 'experiment.json';
}

async function readDescription(folder, fileName) {
  try {
    return JSON.parse(await fsp.readFile(path.join(folder, fileName), 'utf8'));
  } catch {
    return null;
  }
}

async function listGraphFolders(root, category) {
  const parent = categoryRoot(root, category);
  const entries = await fsp.readdir(parent, { withFileTypes: true }).catch(() => []);
  const folders = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(parent, entry.name);
    const description = await readDescription(folder, fileNameFor(category));
    if (description) folders.push({ folder, description });
  }
  return folders;
}

export async function findGraphFolder(root, graphId) {
  for (const category of CATEGORIES) {
    for (const item of await listGraphFolders(root, category)) {
      if (item.description.id === graphId) return item.folder;
    }
  }
  return '';
}

/** 按实验 id 归组目录：同一张图可能同时留在 experiments/ 与 subgraphs/ 下。 */
async function graphFolderIndex(root) {
  const index = new Map();
  for (const category of CATEGORIES) {
    for (const item of await listGraphFolders(root, category)) {
      if (!item.description.id) continue;
      const folders = index.get(item.description.id);
      if (folders) folders.push(item.folder);
      else index.set(item.description.id, [item.folder]);
    }
  }
  return index;
}

async function chooseFolder(root, graph, category, index) {
  const parent = categoryRoot(root, category);
  await fsp.mkdir(parent, { recursive: true });
  const existing = (index.get(graph.id) || [])[0] || '';
  if (existing && path.dirname(existing) === parent) return existing;
  if (existing) await fsp.rm(existing, { recursive: true, force: true });
  let target = path.join(parent, safeSegment(graph.id));
  if (await fsp.stat(target).catch(() => null)) {
    const description = await readDescription(target, fileNameFor(category));
    if (!description || description.id !== graph.id) target = `${target}-${shortHash(graph.id)}`;
  }
  return target;
}

function descriptionFor(graph, category) {
  return {
    format: category === 'subgraphs' ? 'aether-subgraph' : 'aether-experiment',
    formatVersion: 1,
    dataVersion: DATA_VERSION,
    category,
    id: graph.id,
    name: graph.name,
    description: graph.description,
    layout: graph.layout,
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    nodes: graph.nodes,
    edges: graph.edges,
    createdAt: graph.createdAt,
    updatedAt: graph.updatedAt,
  };
}

async function removeOtherFolder(graphId, keepFolder, index) {
  for (const folder of index.get(graphId) || []) {
    if (folder !== keepFolder) await fsp.rm(folder, { recursive: true, force: true });
  }
}

export async function writeGraphFolder(root, graph, isSubgraph, folderIndex) {
  const category = isSubgraph ? 'subgraphs' : 'experiments';
  const index = folderIndex || (await graphFolderIndex(root));
  const folder = await chooseFolder(root, graph, category, index);
  await fsp.mkdir(folder, { recursive: true });
  await fsp.writeFile(
    path.join(folder, fileNameFor(category)),
    JSON.stringify(descriptionFor(graph, category), null, 2),
    'utf8',
  );
  await removeOtherFolder(graph.id, folder, index);
  index.set(graph.id, [folder]);
  return folder;
}

/** 一次性落盘所有实验目录；isSubgraphOf 返回 true 的实验放进 subgraphs/。 */
export async function materializeGraphs(root, graphs, isSubgraphOf) {
  const index = await graphFolderIndex(root);
  for (const graph of graphs || []) {
    await writeGraphFolder(root, graph, isSubgraphOf(graph), index);
  }
}

export async function removeGraphFolder(root, graphId) {
  for (const category of CATEGORIES) {
    for (const item of await listGraphFolders(root, category)) {
      if (item.description.id === graphId) {
        await fsp.rm(item.folder, { recursive: true, force: true });
      }
    }
  }
}
