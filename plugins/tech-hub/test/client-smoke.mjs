#!/usr/bin/env node
/**
 * TechHub DSH client plugin — render / behavior smoke harness.
 *
 * Loads a *copy* of plugins/tech-hub/client.js (never the repo file itself)
 * into Node with a tiny React-compatible renderer, a stubbed browser
 * environment and a mock TechHub HTTP API. No React install, no DOM, no
 * network, no writes under the repository.
 *
 * Usage:
 *   node client-smoke.mjs [--source <path-to-client.js>] [--filter <text>] [--verbose]
 *
 * Exit code: 0 when every check passes, 1 when any check fails or the harness
 * cannot load the client.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SOURCE = path.join(HERE, '..', 'client.js');
const API_BASE = '/techhub/api';

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = {
    source: process.env.TECHHUB_CLIENT || DEFAULT_SOURCE,
    filter: '',
    verbose: false,
    help: false,
    list: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--verbose' || arg === '-v') options.verbose = true;
    else if (arg === '--list') options.list = true;
    else if (arg === '--source') {
      const value = argv[index + 1];
      if (!value) throw new Error('--source requires a path');
      options.source = value;
      index += 1;
    } else if (arg.startsWith('--source=')) {
      options.source = arg.slice('--source='.length);
    } else if (arg === '--filter' || arg === '-f') {
      const value = argv[index + 1];
      if (!value) throw new Error('--filter requires a substring');
      options.filter = value;
      index += 1;
    } else if (arg.startsWith('--filter=')) {
      options.filter = arg.slice('--filter='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function usage() {
  return [
    'TechHub client smoke harness',
    '',
    'Usage:',
    '  node client-smoke.mjs [options]',
    '',
    'Options:',
    '  --source <path>   client.js to test (default: $TECHHUB_CLIENT or the repo plugin)',
    '  --filter <text>   only run checks whose id or title contains <text>',
    '  --list            list check ids/titles and exit',
    '  --verbose         print stack traces and extra diagnostics on failure',
    '  --help            show this help',
    '',
    'The harness copies client.js into .build/ next to this script, injects a',
    '__test export, and imports the copy. The repository is only read.',
  ].join('\n');
}

const CLI = parseArgs(process.argv.slice(2));
if (CLI.help) {
  console.log(usage());
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Loading the client (copy + inject __test)
// ---------------------------------------------------------------------------

const TEST_EXPORTS = [
  'TechHubPage',
  'StageEditor',
  'StagePreview',
  'StagesPage',
  'TemplateEditor',
  'TemplatePreview',
  'TemplatesPage',
  'TasksPage',
  'TaskEditor',
  'DatasetsPage',
  'DatasetEditor',
  'DatasetPreview',
  'TaskDetail',
  'RunView',
  'WorkspaceSettings',
  'ThemePicker',
  'DocsPage',
  'Button',
  'ConfirmDialog',
  'IconButton',
  'MarkdownView',
  'RunGroupView',
  'RunStageView',
  'StageLogModal',
  'TechHubNavIcon',
  'Modal',
  'Field',
  'PreviewTable',
  'ZH',
  'EN',
  'THEME_PRESETS',
  'STAGE_BUILTIN_NAMES',
  'PORT_VALUE_TYPES',
  'PORT_PARAMETER_TYPES',
  'PORT_OUTPUT_TYPES',
  'parseCsv',
  'parseJsonl',
  'parseDatasetText',
  'detectDatasetFormat',
  'commandTemplateProblems',
  'portTypesCompatible',
  'portDefaultMatches',
  'portTypeLabel',
  'safeMarkdownHref',
  'renderInlineMarkdown',
  'renderMarkdownBlocks',
  'makeTranslate',
  'groupDatasetId',
  'taskDatasetNames',
  'parameterRowsForGroup',
  'latestRunOf',
  'formatBytes',
  'safeFilename',
  'isTextOutputFile',
  'groupProgress',
];

function buildTestCopy(sourcePath) {
  const source = fs.readFileSync(sourcePath, 'utf8');
  const marker = "    return {\n      inject: ['slots', 'locale'],";
  const occurrences = source.split(marker).length - 1;
  if (occurrences !== 1) {
    throw new Error(
      `Cannot inject __test: expected exactly one factory return marker, found ${occurrences}. ` +
        'client.js layout changed; update TEST_EXPORTS/marker in client-smoke.mjs.',
    );
  }
  const testLiteral = TEST_EXPORTS.map((name) => `       ${name},`).join('\n');
  const injected = source.replace(
    marker,
    `    return {\n      __test: {\n${testLiteral}\n      },\n      inject: ['slots', 'locale'],`,
  );
  const buildDir = path.join(HERE, '.build');
  fs.mkdirSync(buildDir, { recursive: true });
  const buildPath = path.join(buildDir, 'client.smoke.build.mjs');
  fs.writeFileSync(buildPath, injected, 'utf8');
  return { source, buildPath, sha256: crypto.createHash('sha256').update(source, 'utf8').digest('hex') };
}

// ---------------------------------------------------------------------------
// Tiny React-compatible renderer (hooks + reconciliation by stable path)
// ---------------------------------------------------------------------------
//
// Every function component render gets a stable path derived from its parent
// host path + sibling key/index + component name. Hook state and effects live
// in a per-mount Map keyed by that path, so local state (useState/useMemo/
// useRef/useEffect) survives re-renders without a real DOM or fiber tree.

const FRAGMENT = Symbol.for('react.fragment');

function createElement(type, config, ...children) {
  const props = {};
  let key = null;
  if (config && typeof config === 'object') {
    for (const [name, value] of Object.entries(config)) {
      if (name === 'key') {
        key = value;
      } else {
        props[name] = value;
      }
    }
  }
  if (children.length === 0) {
    // `children` may already have been supplied in the config object.
  } else if (children.length === 1) {
    props.children = children[0];
  } else {
    props.children = children;
  }
  return { type, props, key };
}

function depsChanged(previous, next) {
  if (previous === undefined || previous === null || next === undefined || next === null) return true;
  if (previous.length !== next.length) return true;
  for (let index = 0; index < previous.length; index += 1) {
    if (!Object.is(previous[index], next[index])) return true;
  }
  return false;
}

let activeHookCtx = null;

function hookSlot(kind) {
  if (!activeHookCtx) throw new Error('A hook was called outside of a component render.');
  const { root, path: hookPath } = activeHookCtx;
  const index = activeHookCtx.hookIndex;
  activeHookCtx.hookIndex += 1;
  const key = `${hookPath}#${index}`;
  let slot = root.hooks.get(key);
  if (!slot) {
    slot = { kind, key, gen: root.renderGen };
    root.hooks.set(key, slot);
  } else if (slot.kind !== kind) {
    throw new Error(`Hook kind changed at ${key}: was ${slot.kind}, now ${kind}.`);
  }
  slot.gen = root.renderGen;
  activeHookCtx.visited.add(key);
  return slot;
}

const ReactStub = {
  createElement,
  Fragment: FRAGMENT,
  useState(initial) {
    const slot = hookSlot('state');
    if (!slot.initialized) {
      slot.value = typeof initial === 'function' ? initial() : initial;
      slot.initialized = true;
    }
    if (!slot.setter) {
      const { root } = activeHookCtx;
      slot.setter = (action) => {
        const next = typeof action === 'function' ? action(slot.value) : action;
        if (Object.is(next, slot.value)) return;
        slot.value = next;
        root.requestRender();
      };
    }
    const setter = slot.setter;
    return [slot.value, setter];
  },
  useMemo(factory, deps) {
    const slot = hookSlot('memo');
    if (!slot.initialized || depsChanged(slot.deps, deps)) {
      slot.value = factory();
      slot.deps = deps ? [...deps] : null;
      slot.initialized = true;
    }
    return slot.value;
  },
  useCallback(fn, deps) {
    return ReactStub.useMemo(() => fn, deps);
  },
  useRef(initial) {
    const slot = hookSlot('ref');
    if (!slot.initialized) {
      slot.ref = { current: initial };
      slot.initialized = true;
    }
    return slot.ref;
  },
  useEffect(effect, deps) {
    const ctx = activeHookCtx;
    const slot = hookSlot('effect');
    ctx.effects.push({ slot, effect, deps: deps ? [...deps] : null, path: ctx.path });
    return undefined;
  },
  useLayoutEffect(effect, deps) {
    return ReactStub.useEffect(effect, deps);
  },
};

function childSlots(children, basePath, out = [], depth = 0) {
  const list = Array.isArray(children) ? children : [children];
  list.forEach((child, index) => {
    if (Array.isArray(child)) {
      childSlots(child, `${basePath}/${depth}:${index}`, out, depth + 1);
      return;
    }
    let key = null;
    if (child && typeof child === 'object' && !Array.isArray(child) && child.key !== undefined && child.key !== null) {
      key = child.key;
    }
    const suffix = key !== null ? `k:${String(key)}` : `i:${index}`;
    out.push({ node: child, path: `${basePath}/${suffix}` });
  });
  return out;
}

function flattenNodes(value, out = []) {
  if (!value) return out;
  if (Array.isArray(value)) {
    for (const item of value) flattenNodes(item, out);
    return out;
  }
  out.push(value);
  return out;
}

function renderNode(element, where, ctx) {
  if (element === null || element === undefined || typeof element === 'boolean') return null;
  if (typeof element === 'string' || typeof element === 'number') {
    return { kind: 'text', text: String(element), parent: where.parent };
  }
  if (Array.isArray(element)) {
    return renderChildren(element, where.path, where.parent, ctx);
  }
  if (typeof element !== 'object' || element.type === undefined) {
    throw new Error(`Invalid element: ${JSON.stringify(element)}`);
  }
  const { type, props, key } = element;
  if (type === FRAGMENT) {
    return renderChildren(props.children, `${where.path}/fragment`, where.parent, ctx);
  }
  if (typeof type === 'string') {
    const hostPath = `${where.path}/${type}`;
    const host = {
      kind: 'host',
      tag: type,
      props,
      key,
      path: hostPath,
      parent: where.parent,
      children: [],
    };
    host.children = renderChildren(props.children, hostPath, host, ctx);
    return host;
  }
  if (typeof type === 'function') {
    const compPath = `${where.path}/${type.name || 'Anonymous'}`;
    const componentCtx = {
      root: ctx.root,
      path: compPath,
      hookIndex: 0,
      effects: ctx.effects,
      visited: ctx.visited,
      renderGen: ctx.renderGen,
    };
    const previous = activeHookCtx;
    activeHookCtx = componentCtx;
    let output;
    try {
      output = type(props);
    } catch (error) {
      error.message = `Render error in ${compPath}: ${error.message}`;
      throw error;
    } finally {
      activeHookCtx = previous;
    }
    return renderNode(output, { path: compPath, parent: where.parent }, ctx);
  }
  throw new Error(`Unsupported element type: ${String(type)}`);
}

function renderChildren(children, basePath, parent, ctx) {
  const out = [];
  for (const slot of childSlots(children, basePath)) {
    const rendered = renderNode(slot.node, { path: slot.path, parent }, ctx);
    if (rendered !== null && rendered !== undefined) flattenNodes(rendered, out);
  }
  return out;
}

function commitEffects(root, ctx) {
  // Unmount cleanups + hook slots for components that did not render this pass.
  for (const [key, slot] of [...root.hooks.entries()]) {
    if (slot.gen !== root.renderGen) {
      if (slot.kind === 'effect' && typeof slot.cleanup === 'function') {
        try {
          slot.cleanup();
        } catch (error) {
          root.effectErrors.push(error);
        }
      }
      root.hooks.delete(key);
    }
  }
  for (const entry of ctx.effects) {
    const { slot, effect, deps, path: effectPath } = entry;
    if (slot.deps !== undefined && !depsChanged(slot.deps, deps)) continue;
    if (typeof slot.cleanup === 'function') {
      try {
        slot.cleanup();
      } catch (error) {
        root.effectErrors.push(error);
      }
      slot.cleanup = undefined;
    }
    try {
      const cleanup = effect();
      slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
      slot.deps = deps;
      slot.path = effectPath;
    } catch (error) {
      error.message = `Effect error in ${effectPath}: ${error.message}`;
      root.effectErrors.push(error);
    }
  }
}

function performRender(root) {
  if (root.rendering) {
    root.dirty = true;
    return;
  }
  root.rendering = true;
  root.renderGen += 1;
  try {
    const ctx = {
      root,
      visited: new Set(),
      effects: [],
      renderGen: root.renderGen,
    };
    const output = renderNode(root.element, { path: 'root', parent: null }, ctx);
    root.tree = flattenNodes(output);
    root.visited = ctx.visited;
    root.dirty = false;
    root.rendering = false;
    root.renderCount += 1;
    if (root.effectErrors.length > 0 && root.throwEffects) {
      const error = root.effectErrors.shift();
      throw error;
    }
    commitEffects(root, ctx);
    if (root.effectErrors.length > 0 && root.throwEffects) {
      const error = root.effectErrors.shift();
      throw error;
    }
  } catch (error) {
    root.rendering = false;
    root.error = error;
    throw error;
  }
}

function mountComponent(Component, props = {}) {
  const root = {
    hooks: new Map(),
    element: createElement(Component, props),
    tree: [],
    visited: new Set(),
    dirty: false,
    rendering: false,
    scheduled: false,
    renderGen: 0,
    renderCount: 0,
    effectErrors: [],
    throwEffects: true,
    error: null,
  };
  root.perform = () => performRender(root);
  root.requestRender = () => {
    root.dirty = true;
    if (root.scheduled || root.rendering) return;
    root.scheduled = true;
    queueMicrotask(() => {
      root.scheduled = false;
      if (root.dirty && !root.rendering) {
        try {
          performRender(root);
        } catch (error) {
          root.error = error;
        }
      }
    });
  };
  performRender(root);
  return root;
}

// ---------------------------------------------------------------------------
// Serialization + queries
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const RAW_TEXT_TAGS = new Set(['style', 'script']);

function escapeHtmlText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function styleToCss(style) {
  if (typeof style === 'string') return style;
  return Object.entries(style || {})
    .filter(([, value]) => value !== null && value !== undefined && value !== false)
    .map(([name, value]) => `${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}:${value}`)
    .join(';');
}

function toHtml(node) {
  if (!node) return '';
  if (Array.isArray(node)) return node.map(toHtml).join('');
  if (node.kind === 'text') return escapeHtmlText(node.text);
  const { tag, props, children } = node;
  const attrs = [];
  for (const [rawName, value] of Object.entries(props || {})) {
    if (rawName === 'children' || rawName === 'key' || rawName === 'ref' || rawName === 'dangerouslySetInnerHTML') continue;
    if (/^on[A-Z]/.test(rawName)) continue;
    if (rawName === 'style') {
      if (value === null || value === undefined || value === '') continue;
      attrs.push(`style="${escapeHtmlAttr(styleToCss(value))}"`);
      continue;
    }
    if (value === null || value === undefined || value === false) continue;
    const name = rawName === 'className' ? 'class' : rawName === 'htmlFor' ? 'for' : rawName;
    if (name === 'value' && tag === 'textarea') continue;
    if (value === true) {
      attrs.push(name);
      continue;
    }
    attrs.push(`${name}="${escapeHtmlAttr(value)}"`);
  }
  const attrText = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
  if (VOID_TAGS.has(tag)) return `<${tag}${attrText}>`;
  let inner;
  if (RAW_TEXT_TAGS.has(tag)) {
    inner = children.map((child) => (child.kind === 'text' ? child.text : toHtml(child))).join('');
  } else if (tag === 'textarea' && props && props.value !== undefined && props.value !== null && children.length === 0) {
    inner = escapeHtmlText(props.value);
  } else {
    inner = children.map(toHtml).join('');
  }
  return `<${tag}${attrText}>${inner}</${tag}>`;
}

function textOf(node, options = {}) {
  if (!node) return '';
  if (Array.isArray(node)) return node.map((item) => textOf(item, options)).join('');
  if (node.kind === 'text') return node.text;
  if (node.tag === 'style' || node.tag === 'script') return '';
  if (node.tag === 'textarea' && node.props && node.props.value !== undefined && node.children.length === 0) {
    return String(node.props.value);
  }
  return node.children.map((child) => textOf(child, options)).join('');
}

function walkHostNodes(value, out = []) {
  if (!value) return out;
  if (Array.isArray(value)) {
    for (const item of value) walkHostNodes(item, out);
    return out;
  }
  if (value.kind === 'host') {
    out.push(value);
    for (const child of value.children) walkHostNodes(child, out);
  }
  return out;
}

function hostNodes(rootOrNode) {
  const source = rootOrNode && rootOrNode.root ? rootOrNode.root.tree : rootOrNode && rootOrNode.tree ? rootOrNode.tree : rootOrNode;
  return walkHostNodes(source, []);
}

function findNode(rootOrNode, predicate) {
  return hostNodes(rootOrNode).find(predicate) || null;
}

function findAllNodes(rootOrNode, predicate) {
  return hostNodes(rootOrNode).filter(predicate);
}

function hasClass(node, className) {
  if (!node || !node.props) return false;
  const value = node.props.className;
  if (Array.isArray(value)) return value.includes(className);
  return String(value || '').split(/\s+/).includes(className);
}

function classNodes(rootOrNode, className) {
  return findAllNodes(rootOrNode, (node) => hasClass(node, className));
}

function within(rootOrNode, predicate) {
  return hostNodes(rootOrNode).filter(predicate);
}

function findWithin(rootOrNode, predicate) {
  return hostNodes(rootOrNode).find(predicate) || null;
}

function buttonByIcon(rootOrNode, label) {
  return findNode(
    rootOrNode,
    (node) => node.tag === 'button' && (node.props['aria-label'] === label || node.props.title === label),
  );
}

function buttonByText(rootOrNode, label) {
  const buttons = findAllNodes(rootOrNode, (node) => node.tag === 'button' && node.props['aria-label'] === undefined);
  return buttons.find((node) => textOf(node).trim() === label) || null;
}

function buttonByLabelOrText(rootOrNode, label) {
  return buttonByIcon(rootOrNode, label) || buttonByText(rootOrNode, label);
}

function findTab(rootOrNode, label) {
  return findNode(
    rootOrNode,
    (node) => node.tag === 'button' && node.props.role === 'tab' && textOf(node).includes(label),
  );
}

function inputByLabel(rootOrNode, label) {
  return findNode(
    rootOrNode,
    (node) =>
      (node.tag === 'input' || node.tag === 'textarea' || node.tag === 'select') &&
      node.props['aria-label'] === label,
  );
}

function inputByPlaceholder(rootOrNode, placeholder) {
  return findNode(
    rootOrNode,
    (node) => (node.tag === 'input' || node.tag === 'textarea') && node.props.placeholder === placeholder,
  );
}

function selectByAria(rootOrNode, label) {
  return findNode(rootOrNode, (node) => node.tag === 'select' && node.props['aria-label'] === label);
}

function modals(rootOrNode) {
  return findAllNodes(rootOrNode, (node) => node.props.role === 'dialog');
}

function modalTitle(rootOrNode) {
  const modal = modals(rootOrNode)[0];
  if (!modal) return '';
  const heading = findWithin(modal, (node) => node.tag === 'h2');
  return heading ? textOf(heading) : '';
}

function visibleText(rootOrNode) {
  const source = rootOrNode && rootOrNode.root ? rootOrNode.root.tree : rootOrNode && rootOrNode.tree ? rootOrNode.tree : rootOrNode;
  return textOf(source).replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Browser environment stubs + mock API
// ---------------------------------------------------------------------------

function createDocumentStub(env) {
  const makeElement = (tag) => {
    const element = {
      tagName: String(tag).toUpperCase(),
      style: {},
      attributes: {},
      classList: { add() {}, remove() {}, contains() { return false; } },
      children: [],
      setAttribute(name, value) {
        this.attributes[name] = String(value);
      },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        this.children = this.children.filter((item) => item !== child);
        return child;
      },
      remove() {},
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll() {
        return [];
      },
      closest() {
        return null;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 280, height: 120, right: 280, bottom: 120 };
      },
      cloneNode() {
        return makeElement(tag);
      },
      click() {
        env.downloads.push({ href: this.href, download: this.download, tagName: this.tagName });
      },
    };
    return element;
  };
  return {
    body: {
      children: [],
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        this.children = this.children.filter((item) => item !== child);
        return child;
      },
    },
    createElement: makeElement,
    addEventListener(type, fn) {
      env.documentListeners.push({ type, fn });
    },
    removeEventListener(type, fn) {
      env.documentListeners = env.documentListeners.filter((item) => !(item.type === type && item.fn === fn));
    },
  };
}

function createFileReaderStub(env) {
  return class FileReaderStub {
    constructor() {
      this.result = null;
      this.error = null;
      this.onload = null;
      this.onerror = null;
    }
    readAsDataURL(file) {
      queueMicrotask(() => {
        try {
          const base64 = Buffer.from(file.__content || '', 'utf8').toString('base64');
          this.result = `data:${file.type || 'application/octet-stream'};base64,${base64}`;
          if (typeof this.onload === 'function') this.onload();
        } catch (error) {
          this.error = error;
          if (typeof this.onerror === 'function') this.onerror();
        }
      });
    }
  };
}

function createEnv() {
  const env = {
    listeners: new Map(),
    documentListeners: [],
    timers: [],
    intervals: new Map(),
    nextTimerId: 1,
    storage: new Map(),
    downloads: [],
    confirmResult: true,
    confirmMessages: [],
    clipboardWrites: [],
    objectUrls: [],
    api: null,
  };
  env.window = {
    __ModuleLoader__: { load() {} },
    setTimeout(fn, ms, ...args) {
      const id = env.nextTimerId;
      env.nextTimerId += 1;
      env.timers.push({ id, fn, ms, args });
      return id;
    },
    clearTimeout(id) {
      env.timers = env.timers.filter((timer) => timer.id !== id);
    },
    setInterval(fn, ms, ...args) {
      const id = env.nextTimerId;
      env.nextTimerId += 1;
      env.intervals.set(id, { fn, ms, args });
      return id;
    },
    clearInterval(id) {
      env.intervals.delete(id);
    },
    addEventListener(type, fn, capture) {
      const list = env.listeners.get(type) || [];
      list.push({ fn, capture: Boolean(capture) });
      env.listeners.set(type, list);
    },
    removeEventListener(type, fn, capture) {
      const list = env.listeners.get(type) || [];
      env.listeners.set(
        type,
        list.filter((entry) => !(entry.fn === fn && entry.capture === Boolean(capture))),
      );
    },
    confirm() {
      env.confirmMessages.push(arguments[0]);
      return env.confirmResult;
    },
  };
  env.localStorage = {
    getItem(key) {
      return env.storage.has(key) ? env.storage.get(key) : null;
    },
    setItem(key, value) {
      env.storage.set(key, String(value));
    },
    removeItem(key) {
      env.storage.delete(key);
    },
    clear() {
      env.storage.clear();
    },
  };
  env.document = createDocumentStub(env);
  env.navigator = {
    clipboard: {
      async writeText(text) {
        env.clipboardWrites.push(text);
      },
    },
  };
  env.FileReader = createFileReaderStub(env);
  env.fetch = async (url, options = {}) => {
    if (env.api) return env.api.request(url, options);
    return makeResponse({ status: 404, json: { error: { status: 404, message: `Unmocked URL: ${url}` } } });
  };
  // Install as globals used by the client module.
  globalThis.window = env.window;
  globalThis.document = env.document;
  globalThis.localStorage = env.localStorage;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: env.navigator,
      configurable: true,
      writable: true,
    });
  } catch {
    // Node versions that expose a read-only navigator keep their own; clipboard checks are skipped then.
  }
  globalThis.FileReader = env.FileReader;
  globalThis.fetch = env.fetch;
  return env;
}

function makeResponse({ status = 200, json, text, body, headers = {} } = {}) {
  const bodyText =
    text !== undefined
      ? String(text)
      : json !== undefined
        ? JSON.stringify(json)
        : body !== undefined
          ? String(body)
          : '';
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[String(name).toLowerCase()] ?? null;
      },
    },
    async json() {
      if (json !== undefined) return json;
      return JSON.parse(bodyText);
    },
    async text() {
      return bodyText;
    },
    async blob() {
      return new Blob([bodyText], { type: headers['content-type'] || 'application/octet-stream' });
    },
    async arrayBuffer() {
      return new TextEncoder().encode(bodyText).buffer;
    },
  };
}

function jsonResponse(status, payload) {
  return makeResponse({ status, json: payload, headers: { 'content-type': 'application/json' } });
}

function textResponse(status, text) {
  return makeResponse({ status, text, headers: { 'content-type': 'text/markdown; charset=utf-8' } });
}

function createApi(initialState, options = {}) {
  const api = {
    state: initialState,
    guide: options.guide ?? DEFAULT_GUIDE,
    requests: [],
    overrides: new Map(),
    outputListings: options.outputListings || {},
    outputFiles: options.outputFiles || {},
    nextRunId: 1,
  };
  api.override = (method, pathPattern, handler) => {
    api.overrides.set(`${String(method).toUpperCase()} ${pathPattern}`, handler);
  };
  api.requestsFor = (method, pathname) =>
    api.requests.filter((request) => request.method === method.toUpperCase() && request.path === pathname);
  api.lastRequest = (method, pathname) => {
    const matches = api.requestsFor(method, pathname);
    return matches[matches.length - 1] || null;
  };
  api.findRun = (runId) => api.state.runs.find((run) => run.id === runId) || null;

  api.request = async (rawUrl, rawOptions = {}) => {
    const method = String(rawOptions.method || 'GET').toUpperCase();
    const parsed = new URL(String(rawUrl), 'http://techhub.local');
    let body = rawOptions.body;
    let parsedBody;
    if (typeof body === 'string') {
      try {
        parsedBody = JSON.parse(body);
      } catch {
        parsedBody = undefined;
      }
    }
    const request = {
      url: String(rawUrl),
      path: parsed.pathname,
      query: Object.fromEntries(parsed.searchParams.entries()),
      method,
      headers: rawOptions.headers || {},
      body,
      parsedBody,
      rawOptions,
    };
    api.requests.push(request);
    const overrideKey = `${method} ${parsed.pathname}`;
    if (api.overrides.has(overrideKey)) {
      const result = await api.overrides.get(overrideKey)(request, api);
      if (result !== undefined) return result;
    }
    return api.defaultRequest(request);
  };

  api.defaultRequest = async (request) => {
    const { method, path: pathname, parsedBody } = request;
    const state = api.state;
    const body = parsedBody && typeof parsedBody === 'object' ? parsedBody : {};

    if (pathname === `${API_BASE}/state`) {
      if (method === 'GET') return jsonResponse(200, state);
      if (method === 'PUT') {
        const next = {
          ...state,
          datasets: body.datasets ?? state.datasets,
          stages: body.stages ?? state.stages,
          templates: body.templates ?? state.templates,
          tasks: body.tasks ?? state.tasks,
        };
        api.state = next;
        return jsonResponse(200, next);
      }
    }
    if (pathname === `${API_BASE}/open-folder` && method === 'POST') {
      return jsonResponse(200, { opened: true, path: 'mock://opened' });
    }
    if (pathname === `${API_BASE}/language` && method === 'PUT') {
      state.settings = { ...(state.settings || {}), language: body.language };
      return jsonResponse(200, { settings: state.settings });
    }
    if (pathname === `${API_BASE}/theme` && method === 'PUT') {
      state.settings = { ...(state.settings || {}), theme: body.theme };
      return jsonResponse(200, { settings: state.settings });
    }
    if (pathname === `${API_BASE}/workspace` && method === 'PUT') {
      const defaultWorkspace = state.settings?.defaultWorkspace || '';
      state.settings = {
        ...(state.settings || {}),
        configured: body.path || '',
        workspace: body.path || defaultWorkspace,
      };
      return jsonResponse(200, { settings: state.settings });
    }
    if (pathname === `${API_BASE}/workspace/reset` && method === 'POST') {
      state.tasks = [];
      state.runs = [];
      return jsonResponse(200, state);
    }
    if (pathname === `${API_BASE}/workspace/export` && method === 'GET') {
      return makeResponse({
        status: 200,
        text: 'PK-mock-export',
        headers: { 'content-type': 'application/zip' },
      });
    }
    if (pathname === `${API_BASE}/workspace/import` && method === 'POST') {
      return jsonResponse(200, { ok: true });
    }
    if (pathname === `${API_BASE}/guide`) {
      if (method === 'GET') return textResponse(200, api.guide);
      if (method === 'PUT') {
        api.guide = typeof body.markdown === 'string' ? body.markdown : '';
        return jsonResponse(200, { ok: true, markdown: api.guide });
      }
    }
    if (pathname === `${API_BASE}/stage-assets` && method === 'POST') {
      const files = Array.isArray(body.files) ? body.files : [];
      return jsonResponse(200, {
        assetKind: body.kind === 'directory' ? 'directory' : 'file',
        assetName: body.name || (files[0]?.path ?? 'asset'),
        assetFileCount: files.length,
        assetSize: files.reduce((total, file) => total + Buffer.from(String(file.data || ''), 'base64').length, 0),
      });
    }
    if (pathname === `${API_BASE}/runs` && method === 'POST') {
      const task = (state.tasks || []).find((item) => item.id === body.taskId);
      if (!task) return jsonResponse(404, { error: { status: 404, message: 'Task not found.' } });
      const runId = `run-new-${api.nextRunId}`;
      api.nextRunId += 1;
      const run = {
        id: runId,
        taskId: task.id,
        taskName: task.name,
        status: 'running',
        cwd: task.cwd || '',
        resultsDir: `mock://workspace/runs/${runId}`,
        startedAt: Date.now(),
        endedAt: null,
        groups: (task.groups || []).map((group) => ({
          id: group.id,
          name: group.name,
          role: group.role,
          templateId: group.templateId,
          status: 'running',
          stages: (group.stageConfigs || []).map((stage) => ({
            id: `${group.id}:${stage.stageId}`,
            stageId: stage.stageId,
            name: stage.name,
            command: stage.command,
            status: 'pending',
          })),
        })),
      };
      state.runs = [run, ...(state.runs || [])];
      return jsonResponse(201, run);
    }
    let match = pathname.match(/^\/techhub\/api\/runs\/([^/]+)\/stop$/);
    if (match && method === 'POST') {
      const run = api.findRun(decodeURIComponent(match[1]));
      if (!run) return jsonResponse(404, { error: { status: 404, message: 'Run not found.' } });
      run.status = 'stopped';
      run.endedAt = Date.now();
      return jsonResponse(200, run);
    }
    match = pathname.match(/^\/techhub\/api\/runs\/([^/]+)\/stages\/([^/]+)\/output$/);
    if (match && method === 'GET') {
      const runId = decodeURIComponent(match[1]);
      const stageId = decodeURIComponent(match[2]);
      const listing = api.outputListings[`${runId}|${stageId}`] || { dir: `mock://output/${stageId}`, files: [] };
      return jsonResponse(200, listing);
    }
    match = pathname.match(/^\/techhub\/api\/runs\/([^/]+)\/stages\/([^/]+)\/output\/file$/);
    if (match && method === 'GET') {
      const runId = decodeURIComponent(match[1]);
      const stageId = decodeURIComponent(match[2]);
      const filePath = request.query.path || '';
      const content = api.outputFiles[`${runId}|${stageId}|${filePath}`];
      if (content === undefined) return jsonResponse(404, { error: { status: 404, message: 'File not found.' } });
      return textResponse(200, content);
    }
    match = pathname.match(/^\/techhub\/api\/runs\/([^/]+)$/);
    if (match && method === 'GET') {
      const run = api.findRun(decodeURIComponent(match[1]));
      if (!run) return jsonResponse(404, { error: { status: 404, message: 'Run not found.' } });
      return jsonResponse(200, run);
    }
    return jsonResponse(404, { error: { status: 404, message: `No mock for ${method} ${pathname}` } });
  };
  return api;
}

// ---------------------------------------------------------------------------
// App wrapper: mount + queries + event dispatch
// ---------------------------------------------------------------------------

async function settle(app, options = {}) {
  const root = app.root;
  const maxTicks = options.ticks ?? 80;
  const deadline = Date.now() + (options.timeoutMs ?? 3000);
  let quiet = 0;
  let lastRenderCount = root.renderCount;
  for (let tick = 0; tick < maxTicks; tick += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    if (root.effectErrors.length > 0) {
      throw root.effectErrors.shift();
    }
    if (root.dirty && !root.rendering) {
      performRender(root);
      quiet = 0;
      lastRenderCount = root.renderCount;
      continue;
    }
    if (root.renderCount !== lastRenderCount) {
      quiet = 0;
      lastRenderCount = root.renderCount;
    } else {
      quiet += 1;
    }
    if (quiet >= 3) break;
    if (Date.now() > deadline) break;
  }
  if (root.dirty && !root.rendering) performRender(root);
  if (root.error) throw root.error;
  return app;
}

function mountApp(Component, props = {}) {
  const root = mountComponent(Component, props);
  const app = {
    root,
    get tree() {
      return root.tree;
    },
    get renderCount() {
      return root.renderCount;
    },
    html() {
      return toHtml(root.tree);
    },
    text() {
      return visibleText(root);
    },
    nodes(predicate) {
      return findAllNodes(root, predicate);
    },
    node(predicate) {
      return findNode(root, predicate);
    },
    byClass(className) {
      return classNodes(root, className);
    },
    byTag(tag) {
      return findAllNodes(root, (node) => node.tag === tag);
    },
    byLabel(label) {
      return inputByLabel(root, label);
    },
    byPlaceholder(placeholder) {
      return inputByPlaceholder(root, placeholder);
    },
    iconButton(label) {
      return buttonByIcon(root, label);
    },
    textButton(label) {
      return buttonByText(root, label);
    },
    button(label) {
      return buttonByLabelOrText(root, label);
    },
    tab(label) {
      return findTab(root, label);
    },
    modal() {
      return modals(root)[0] || null;
    },
    modals() {
      return modals(root);
    },
    modalTitle() {
      return modalTitle(root);
    },
    settle(options) {
      return settle(app, options);
    },
    fire(node, type, init = {}) {
      return fireEvent(app, node, type, init);
    },
    click(node, init = {}) {
      return fireEvent(app, node, 'click', init);
    },
    change(node, init = {}) {
      return fireEvent(app, node, 'change', init);
    },
    keydown(node, init = {}) {
      return fireEvent(app, node, 'keydown', init);
    },
  };
  return app;
}

const EVENT_PROP_NAMES = {
  click: 'onClick',
  change: 'onChange',
  input: 'onInput',
  keydown: 'onKeyDown',
  keyup: 'onKeyUp',
  mousedown: 'onMouseDown',
  mouseup: 'onMouseUp',
  mousemove: 'onMouseMove',
  dragover: 'onDragOver',
  dragleave: 'onDragLeave',
  dragstart: 'onDragStart',
  dragend: 'onDragEnd',
  drop: 'onDrop',
  submit: 'onSubmit',
  focus: 'onFocus',
  blur: 'onBlur',
};

function eventPropName(type) {
  return EVENT_PROP_NAMES[type] || `on${type.charAt(0).toUpperCase()}${type.slice(1)}`;
}

function buildTarget(node, init) {
  if (init.target) return init.target;
  if (init.value !== undefined || init.checked !== undefined || init.files !== undefined) {
    return {
      value: init.value !== undefined ? init.value : node.props?.value,
      checked: init.checked !== undefined ? init.checked : node.props?.checked,
      files: init.files !== undefined ? init.files : node.props?.files,
      name: node.props?.name,
      type: node.props?.type,
      tagName: String(node.tag || '').toUpperCase(),
    };
  }
  return node;
}

async function fireEvent(app, node, type, init = {}) {
  if (!node) throw new Error(`Cannot fire ${type}: target node was not found.`);
  const handlerName = init.handlerName || eventPropName(type);
  const event = {
    type,
    target: buildTarget(node, init),
    currentTarget: node,
    bubbles: init.bubbles !== false,
    cancelable: true,
    defaultPrevented: false,
    propagationStopped: false,
    immediatePropagationStopped: false,
    stopPropagation() {
      this.propagationStopped = true;
    },
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopImmediatePropagation() {
      this.immediatePropagationStopped = true;
      this.propagationStopped = true;
    },
    ...init.event,
  };
  // Fill in remaining init fields (key, ctrlKey, metaKey, dataTransfer, clientX, ...).
  for (const [name, value] of Object.entries(init)) {
    if (name === 'target' || name === 'bubbles' || name === 'handlerName' || name === 'event') continue;
    if (!(name in event)) event[name] = value;
  }
  if (node.props && node.props.disabled) {
    await settle(app);
    return event;
  }
  let current = node;
  while (current) {
    event.currentTarget = current;
    const handler = current.props ? current.props[handlerName] : undefined;
    if (typeof handler === 'function') {
      const result = handler(event);
      if (result && typeof result.then === 'function') await result;
    }
    if (event.immediatePropagationStopped) break;
    if (!event.bubbles || event.propagationStopped) break;
    current = current.parent || null;
  }
  await settle(app);
  return event;
}

async function pressEscape(app, env) {
  const listeners = [...(env.listeners.get('keydown') || [])];
  const event = {
    type: 'keydown',
    key: 'Escape',
    target: null,
    currentTarget: null,
    defaultPrevented: false,
    propagationStopped: false,
    immediatePropagationStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    },
    stopImmediatePropagation() {
      this.immediatePropagationStopped = true;
      this.propagationStopped = true;
    },
  };
  for (const listener of listeners) {
    listener.fn(event);
    if (event.immediatePropagationStopped) break;
  }
  await settle(app);
  return event;
}

// ---------------------------------------------------------------------------
// Fixtures (realistic TechHub state, shared by render + behavior checks)
// ---------------------------------------------------------------------------

const BASE_TIME = Date.UTC(2026, 11, 14, 9, 30, 0);
const WORKSPACE = 'D:/smoke/techhub-workspace';

const DEFAULT_GUIDE = `# TechHub smoke guide

Welcome to **TechHub** — manage datasets, templates and tasks.

## Links

- [Safe docs](https://example.com/docs)
- [Relative guide](./guide.md)
- [Anchor](#links)
- [Dangerous](javascript:alert(1))
- [Mixed case](JaVaScRiPt:alert(1))
- [Data URL](data:text/html,<script>alert(1)</script>)

## Steps

1. Create a dataset
2. Create a template
3. Run a task

\`\`\`js
console.log('techhub');
\`\`\`

| Column | Meaning |
| --- | --- |
| id | Identifier |
| query | Input text |

> Tip: prefer \`@@name@@\` placeholders for stage ports.
`;

function makeState(overrides = {}) {
  const state = {
    version: 1,
    datasets: [datasetFixture(), csvDatasetFixture()],
    stages: stageFixtures(),
    templates: [templateFixture()],
    tasks: [taskFixture()],
    runs: [failedRunFixture()],
    settings: {
      workspace: WORKSPACE,
      defaultWorkspace: 'D:/smoke/default-workspace',
      configured: '',
      theme: 'default',
      language: 'en',
    },
    saveError: null,
  };
  return { ...state, ...overrides };
}

function datasetFixture(overrides = {}) {
  return {
    id: 'ds-queries',
    name: 'Query eval set',
    description: 'Real user queries for the smoke harness',
    format: 'jsonl',
    raw: '{"query":"hello world","lang":"en"}\n{"query":"weather today","lang":"en"}\n{"query":"翻译一下","lang":"zh"}\n',
    columns: ['query', 'lang'],
    rowCount: 3,
    sourceName: 'queries.jsonl',
    createdAt: BASE_TIME - 5000,
    updatedAt: BASE_TIME - 1000,
    ...overrides,
  };
}

function csvDatasetFixture(overrides = {}) {
  return {
    id: 'ds-labels',
    name: 'Label sheet',
    description: 'CSV dataset for preview and editor checks',
    format: 'csv',
    raw: 'query,label\n"hello, world",greeting\n"say ""hi""",greeting\nweather,weather\n',
    columns: ['query', 'label'],
    rowCount: 3,
    sourceName: 'labels.csv',
    createdAt: BASE_TIME - 4000,
    updatedAt: BASE_TIME - 900,
    ...overrides,
  };
}

function stageFixtures() {
  return [
    {
      id: 'stage-clean',
      name: 'Clean and normalize',
      description: 'Normalize raw queries from the dataset',
      command:
        'node clean.js "@@dataset_path@@" "@@LIMIT@@" "@@run_id@@" > "@@normalized@@"',
      timeoutSec: 120,
      inputs: [],
      parameters: [
        { id: 'param-limit', name: 'LIMIT', type: 'number', defaultValue: '100', description: 'Max rows to keep' },
      ],
      outputs: [{ id: 'out-normalized', name: 'normalized', type: 'file', file: 'normalized.json' }],
      assetKind: '',
      assetName: '',
      assetFileCount: 0,
      assetSize: 0,
      createdAt: BASE_TIME - 8000,
      updatedAt: BASE_TIME - 800,
    },
    {
      id: 'stage-score',
      name: 'Score responses',
      description: 'Score normalized records and emit artifacts',
      command:
        'node score.js "@@payload@@" "@@THRESHOLD@@" "@@hint@@" "@@dry_run@@" > "@@score@@" && mkdir -p "@@artifacts@@"',
      timeoutSec: 60,
      inputs: [
        { id: 'in-payload', name: 'payload', type: 'file', required: true, description: 'Normalized file from the previous stage' },
        { id: 'in-hint', name: 'hint', type: 'string', required: false, description: 'Optional prompt hint' },
      ],
      parameters: [
        { id: 'param-threshold', name: 'THRESHOLD', type: 'number', defaultValue: '0.5', description: 'Minimum score' },
        { id: 'param-dryrun', name: 'dry_run', type: 'boolean', defaultValue: 'false', description: 'Skip writes' },
      ],
      outputs: [
        { id: 'out-score', name: 'score', type: 'file', file: 'score.json' },
        { id: 'out-artifacts', name: 'artifacts', type: 'directory', file: 'artifacts' },
      ],
      assetKind: 'directory',
      assetName: 'score-bundle',
      assetFileCount: 2,
      assetSize: 1024,
      createdAt: BASE_TIME - 7000,
      updatedAt: BASE_TIME - 700,
    },
    {
      id: 'stage-report',
      name: 'Build report',
      description: 'Aggregate score artifacts into a report directory',
      command: 'node report.js "@@scores@@" "@@FORMAT@@" > "@@report@@"',
      timeoutSec: 0,
      inputs: [
        { id: 'in-scores', name: 'scores', type: 'directory', required: true, description: 'Directory with score artifacts' },
      ],
      parameters: [
        { id: 'param-format', name: 'FORMAT', type: 'json', defaultValue: '{"style":"summary"}', description: 'Report options' },
      ],
      outputs: [{ id: 'out-report', name: 'report', type: 'directory', file: 'report' }],
      assetKind: '',
      assetName: '',
      assetFileCount: 0,
      assetSize: 0,
      createdAt: BASE_TIME - 6000,
      updatedAt: BASE_TIME - 600,
    },
  ];
}

function templateFixture(overrides = {}) {
  const template = {
    id: 'tpl-eval',
    name: 'Query scoring pipeline',
    description: 'Clean, score and report query data',
    datasetId: 'ds-queries',
    parameters: [
      { id: 'p-weight', key: 'WEIGHT', type: 'number', defaultValue: '1.25', description: 'Score weight' },
      { id: 'p-flag', key: 'FLAG', type: 'boolean', defaultValue: 'true', description: 'Dry-run flag' },
      { id: 'p-meta', key: 'META', type: 'json', defaultValue: '{"style":"summary"}', description: 'Report options' },
      { id: 'p-tag', key: 'TAG', type: 'string', defaultValue: 'smoke', description: 'Prompt tag' },
    ],
    stages: [
      {
        id: 'ts-clean',
        stageId: 'stage-clean',
        inputs: [],
        parameters: [{ id: 'b-limit', name: 'LIMIT', source: { kind: 'global', name: 'WEIGHT' } }],
      },
      {
        id: 'ts-score',
        stageId: 'stage-score',
        inputs: [
          { id: 'b-payload', name: 'payload', source: { kind: 'output', stageId: 'ts-clean', name: 'normalized' } },
          { id: 'b-hint', name: 'hint', source: { kind: 'parameter', stageId: 'ts-clean', name: 'LIMIT' } },
        ],
        parameters: [
          { id: 'b-threshold', name: 'THRESHOLD', source: { kind: 'global', name: 'WEIGHT' } },
          { id: 'b-dryrun', name: 'dry_run', source: { kind: 'global', name: 'FLAG' } },
        ],
      },
      {
        id: 'ts-report',
        stageId: 'stage-report',
        inputs: [
          { id: 'b-scores', name: 'scores', source: { kind: 'output', stageId: 'ts-score', name: 'artifacts' } },
        ],
        parameters: [{ id: 'b-format', name: 'FORMAT', source: { kind: 'global', name: 'META' } }],
      },
    ],
    createdAt: BASE_TIME - 5000,
    updatedAt: BASE_TIME - 500,
  };
  return { ...template, ...overrides };
}

const DEFAULT_GROUP_PARAMETERS = [
  { key: 'WEIGHT', value: '1.25' },
  { key: 'FLAG', value: 'true' },
  { key: 'META', value: '{"style":"summary"}' },
  { key: 'TAG', value: 'control' },
];

function stageConfigsFixture(template = templateFixture(), stages = stageFixtures()) {
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  return template.stages.map((entry) => {
    const stage = stageById.get(entry.stageId);
    return {
      stageId: entry.id,
      libraryStageId: stage.id,
      name: stage.name,
      command: stage.command,
      timeoutSec: stage.timeoutSec || 0,
      outputs: (stage.outputs || []).map((output) => ({ ...output })),
      inputs: (stage.inputs || []).map((declaration) => ({
        id: declaration.id,
        name: declaration.name,
        type: declaration.type || 'string',
        required: declaration.required !== false,
        source: (entry.inputs || []).find((binding) => binding.name === declaration.name)?.source || null,
      })),
      parameters: (stage.parameters || []).map((declaration) => ({
        id: declaration.id,
        name: declaration.name,
        type: declaration.type || 'string',
        defaultValue: declaration.defaultValue || '',
        source: (entry.parameters || []).find((binding) => binding.name === declaration.name)?.source || null,
      })),
    };
  });
}

function taskFixture(overrides = {}) {
  const template = templateFixture();
  const stages = stageFixtures();
  const task = {
    id: 'task-eval',
    name: 'Query scoring A/B',
    description: 'Control vs treatment for the smoke test',
    cwd: '',
    datasetId: '',
    groups: [
      {
        id: 'group-control',
        name: 'Control',
        role: 'control',
        templateId: template.id,
        parameters: DEFAULT_GROUP_PARAMETERS.map((parameter) => ({ ...parameter })),
        stageConfigs: stageConfigsFixture(template, stages),
      },
      {
        id: 'group-treatment',
        name: 'Treatment A',
        role: 'treatment',
        templateId: template.id,
        parameters: [
          { key: 'WEIGHT', value: '2.5' },
          { key: 'FLAG', value: 'true' },
          { key: 'META', value: '{"style":"detailed"}' },
          { key: 'TAG', value: 'treatment-a' },
        ],
        stageConfigs: stageConfigsFixture(template, stages),
      },
    ],
    createdAt: BASE_TIME - 4000,
    updatedAt: BASE_TIME - 400,
  };
  return { ...task, ...overrides };
}

function runStageFixture(groupId, stageId, libraryStageId, name, command, overrides = {}) {
  return {
    id: `${groupId}:${stageId}`,
    stageId,
    libraryStageId,
    name,
    command,
    args: '',
    timeoutSec: 0,
    status: 'completed',
    exitCode: 0,
    timedOut: false,
    resultsDir: `${WORKSPACE}/runs/run-eval-001/groups/${groupId}/stages/${stageId}`,
    outputDir: `${WORKSPACE}/runs/run-eval-001/groups/${groupId}/stages/${stageId}/output`,
    inputDir: `${WORKSPACE}/runs/run-eval-001/groups/${groupId}/stages/${stageId}/input`,
    workDir: '',
    values: {},
    stdout: `${name} stdout\n`,
    stderr: '',
    startedAt: BASE_TIME - 60_000,
    endedAt: BASE_TIME - 50_000,
    ...overrides,
  };
}

function failedRunFixture(overrides = {}) {
  const stages = stageFixtures();
  const cleanCommand = stages[0].command;
  const scoreCommand = stages[1].command;
  const reportCommand = stages[2].command;
  const run = {
    id: 'run-eval-001',
    taskId: 'task-eval',
    taskName: 'Query scoring A/B',
    datasetId: '',
    cwd: WORKSPACE,
    workspace: WORKSPACE,
    resultsDir: `${WORKSPACE}/runs/run-eval-001`,
    status: 'failed',
    message: '',
    failedStage: 'Score responses',
    startedAt: BASE_TIME - 60_000,
    endedAt: BASE_TIME - 48_000,
    groups: [
      {
        id: 'group-control',
        name: 'Control',
        role: 'control',
        templateId: 'tpl-eval',
        datasetId: 'ds-queries',
        datasetName: 'Query eval set',
        parameters: DEFAULT_GROUP_PARAMETERS.map((parameter) => ({ ...parameter })),
        resultsDir: `${WORKSPACE}/runs/run-eval-001/groups/control`,
        status: 'completed',
        stages: [
          runStageFixture('group-control', 'ts-clean', 'stage-clean', 'Clean and normalize', cleanCommand, {
            stdout: 'clean-ok\n',
          }),
          runStageFixture('group-control', 'ts-score', 'stage-score', 'Score responses', scoreCommand, {
            stdout: 'score-ok\n',
          }),
          runStageFixture('group-control', 'ts-report', 'stage-report', 'Build report', reportCommand, {
            stdout: 'report-ok\n',
          }),
        ],
      },
      {
        id: 'group-treatment',
        name: 'Treatment A',
        role: 'treatment',
        templateId: 'tpl-eval',
        datasetId: 'ds-queries',
        datasetName: 'Query eval set',
        parameters: [
          { key: 'WEIGHT', value: '2.5' },
          { key: 'FLAG', value: 'true' },
          { key: 'META', value: '{"style":"detailed"}' },
          { key: 'TAG', value: 'treatment-a' },
        ],
        resultsDir: `${WORKSPACE}/runs/run-eval-001/groups/treatment`,
        status: 'failed',
        stages: [
          runStageFixture('group-treatment', 'ts-clean', 'stage-clean', 'Clean and normalize', cleanCommand, {
            stdout: 'clean-ok\n',
          }),
          runStageFixture('group-treatment', 'ts-score', 'stage-score', 'Score responses', scoreCommand, {
            status: 'failed',
            exitCode: 1,
            stdout: 'score-start\n',
            stderr: 'Error: score threshold rejected\n',
          }),
          runStageFixture('group-treatment', 'ts-report', 'stage-report', 'Build report', reportCommand, {
            status: 'pending',
            exitCode: null,
            stdout: '',
            stderr: '',
            startedAt: null,
            endedAt: null,
          }),
        ],
      },
    ],
  };
  return { ...run, ...overrides };
}

function runningRunFixture(overrides = {}) {
  const run = failedRunFixture(overrides);
  run.status = 'running';
  run.failedStage = '';
  run.endedAt = null;
  for (const group of run.groups) {
    group.status = 'running';
    for (const stage of group.stages) {
      stage.status = 'pending';
      stage.exitCode = null;
      stage.stdout = '';
      stage.stderr = '';
    }
  }
  run.groups[0].stages[0].status = 'running';
  return run;
}

function outputListingFixture() {
  return {
    dir: `${WORKSPACE}/runs/run-eval-001/groups/control/stages/ts-clean/output`,
    files: [
      { path: 'normalized.json', size: 128, mtime: BASE_TIME - 55_000 },
      { path: 'summary.txt', size: 32, mtime: BASE_TIME - 54_000 },
    ],
  };
}

// ---------------------------------------------------------------------------
// Test registry + shared helpers
// ---------------------------------------------------------------------------

const checks = [];
function check(id, title, run) {
  checks.push({ id, title, run });
}

function makeTranslators(test) {
  return {
    en: test.makeTranslate({}, 'en'),
    zh: test.makeTranslate({}, 'zh'),
  };
}

async function loadClient() {
  const info = buildTestCopy(CLI.source);
  const env = createEnv();
  let moduleExports;
  env.window.__ModuleLoader__ = {
    load(definition) {
      if (!definition || typeof definition.factory !== 'function') {
        throw new Error('__ModuleLoader__.load received no factory.');
      }
      moduleExports = definition.factory(() => ReactStub);
    },
  };
  globalThis.window = env.window;
  await import(`${pathToFileURL(info.buildPath).href}?v=${Date.now()}-${Math.random().toString(36).slice(2)}`);
  if (!moduleExports) throw new Error('The client module did not export anything via __ModuleLoader__.load.');
  if (!moduleExports.__test) throw new Error('The injected __test export is missing.');
  return { ...info, moduleExports, test: moduleExports.__test, env };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function parsedBody(request) {
  if (!request) throw new Error('Expected an HTTP request, found none.');
  if (request.parsedBody !== undefined) return request.parsedBody;
  try {
    return JSON.parse(request.body);
  } catch {
    throw new Error(`Request body is not JSON: ${String(request.body).slice(0, 120)}`);
  }
}

function recordsMatching(api, method, pathname) {
  return api.requestsFor(method, pathname);
}

function onlyRequest(api, method, pathname) {
  const requests = recordsMatching(api, method, pathname);
  assert.equal(
    requests.length,
    1,
    `expected exactly one ${method} ${pathname}, saw ${requests.length}: ${api.requests.map((request) => `${request.method} ${request.path}`).join(', ')}`,
  );
  return requests[0];
}

function cloneTemplateWith(mutate) {
  const template = clone(templateFixture());
  mutate(template);
  return template;
}

function cloneTaskWith(mutate) {
  const task = clone(taskFixture());
  mutate(task);
  return task;
}

function mountStageEditor(initial, overrides = {}) {
  const saves = [];
  const app = mountApp(TEST.StageEditor, {
    initial,
    stages: stageFixtures(),
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => saves.push(saved),
    ...overrides,
  });
  return { app, saves };
}

function mountTemplateEditor(initial, overrides = {}) {
  const saves = [];
  const app = mountApp(TEST.TemplateEditor, {
    initial,
    stages: stageFixtures(),
    datasets: [datasetFixture(), csvDatasetFixture()],
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => saves.push(saved),
    ...overrides,
  });
  return { app, saves };
}

function mountTaskEditor(initial, overrides = {}) {
  const saves = [];
  const app = mountApp(TEST.TaskEditor, {
    initial,
    templates: [templateFixture()],
    stages: stageFixtures(),
    datasets: [datasetFixture(), csvDatasetFixture()],
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => saves.push(saved),
    ...overrides,
  });
  return { app, saves };
}

function saveButton(app) {
  const button = app.textButton(t('common.save'));
  assert.ok(button, 'Save button was not found');
  return button;
}

function formErrorText(app) {
  return app
    .byClass('th-form-error')
    .map((node) => textOf(node))
    .join(' | ')
    .trim();
}

async function tryStageSave(initial, overrides = {}) {
  const { app, saves } = mountStageEditor(initial, overrides);
  await app.click(saveButton(app));
  return { app, saves, error: formErrorText(app) };
}

async function tryTemplateSave(initial, overrides = {}) {
  const { app, saves } = mountTemplateEditor(initial, overrides);
  await app.click(saveButton(app));
  return { app, saves, error: formErrorText(app) };
}

async function tryTaskSave(initial, overrides = {}) {
  const { app, saves } = mountTaskEditor(initial, overrides);
  await app.click(saveButton(app));
  return { app, saves, error: formErrorText(app) };
}

function setTemplateBinding(template, stageEntryId, section, name, source) {
  const entry = template.stages.find((item) => item.id === stageEntryId);
  if (!entry) throw new Error(`Unknown template stage entry: ${stageEntryId}`);
  if (!Array.isArray(entry[section])) entry[section] = [];
  const existing = entry[section].find((binding) => binding.name === name);
  if (existing) existing.source = source;
  else entry[section].push({ id: `b-${name}`, name, source });
}

function setTemplateGlobal(template, key, patch) {
  const parameter = template.parameters.find((item) => item.key === key);
  if (!parameter) throw new Error(`Unknown template global: ${key}`);
  Object.assign(parameter, patch);
}

function setTaskParameter(task, groupId, key, value) {
  const group = task.groups.find((item) => item.id === groupId);
  if (!group) throw new Error(`Unknown task group: ${groupId}`);
  const parameter = (group.parameters || []).find((item) => item.key === key);
  if (!parameter) throw new Error(`Unknown group parameter: ${key}`);
  parameter.value = value;
}

function typeKey(type) {
  return `stages.type${type.charAt(0).toUpperCase()}${type.slice(1)}`;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

let TEST;
let PLUGIN;
let t;
let tZh;

const REQUIRED_COMPONENTS = [
  'TechHubPage',
  'StageEditor',
  'StagePreview',
  'StagesPage',
  'TemplateEditor',
  'TemplatePreview',
  'TemplatesPage',
  'TasksPage',
  'TaskEditor',
  'DatasetsPage',
  'DatasetEditor',
  'DatasetPreview',
  'TaskDetail',
  'RunView',
  'WorkspaceSettings',
  'ThemePicker',
  'DocsPage',
  'Button',
  'ConfirmDialog',
  'IconButton',
];

function zhKeys() {
  return Object.keys(TEST.ZH);
}

function enKeys() {
  return Object.keys(TEST.EN);
}

function placeholders(value) {
  return [...String(value).matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((match) => match[1]).sort();
}

function staticTranslationKeys(source) {
  const keys = new Set();
  for (const match of source.matchAll(/\bt\(\s*'([^'\\]+)'/g)) keys.add(match[1]);
  for (const match of source.matchAll(/\bt\(\s*"([^"\\]+)"/g)) keys.add(match[1]);
  for (const match of source.matchAll(/\bt\(\s*`([^`$]+)`/g)) keys.add(match[1]);
  return keys;
}

// ---- A. module loading & plugin wiring ------------------------------------

check('A1', 'client module loads via __ModuleLoader__ and exports the DSH plugin API', async () => {
  assert.equal(typeof PLUGIN, 'object');
  assert.equal(typeof PLUGIN.apply, 'function');
  assert.deepEqual(PLUGIN.inject, ['slots', 'locale']);
});

check('A2', 'apply(ctx) registers zh/en dictionaries, the main slot and the sidebar nav slot', async () => {
  const calls = { effects: [], locale: [], injects: [], slots: [] };
  const ctx = {
    effect(fn, label) {
      calls.effects.push(label);
      return fn();
    },
    locale: {
      register(ns, dicts) {
        calls.locale.push({ ns, dicts });
        return () => {};
      },
      bind(ns) {
        return (key) => TEST.EN[key] ?? TEST.ZH[key] ?? key;
      },
    },
    slots: {
      inject(name, factory) {
        calls.injects.push(name);
        return factory();
      },
      register(meta, component) {
        calls.slots.push({ meta, component });
        return () => {};
      },
    },
  };
  PLUGIN.apply(ctx);
  assert.deepEqual(calls.injects, ['main', 'sidebar.panellist']);
  assert.deepEqual(calls.effects, ['techhub: dictionaries']);
  assert.equal(calls.locale.length, 1);
  assert.equal(calls.locale[0].ns, 'techhub');
  assert.equal(calls.locale[0].dicts.zh, TEST.ZH);
  assert.equal(calls.locale[0].dicts.en, TEST.EN);

  const main = calls.slots.find((entry) => entry.meta.name === 'main');
  assert.ok(main, 'main slot was not registered');
  assert.equal(main.component, TEST.TechHubPage);
  assert.equal(main.meta.key, 'techhub');
  assert.equal(main.meta.locale, 'techhub');
  assert.equal(typeof main.meta.inject, 'function');
  const injected = main.meta.inject();
  assert.equal(typeof injected.fallbackTranslate, 'function');
  assert.equal(injected.fallbackTranslate('title'), 'TechHub');

  const sidebar = calls.slots.find((entry) => entry.meta.name === 'sidebar.panellist');
  assert.ok(sidebar, 'sidebar.panellist slot was not registered');
  assert.equal(sidebar.component, TEST.TechHubNavIcon);
  assert.equal(sidebar.meta.id, 'techhub');
  assert.equal(sidebar.meta.order, 20);
  assert.equal(sidebar.meta.label(), 'TechHub');
});

check('A3', 'all required components and validation helpers are exposed through __test', async () => {
  for (const name of REQUIRED_COMPONENTS) {
    assert.equal(typeof TEST[name], 'function', `missing component export: ${name}`);
  }
  const helperFunctions = [
    'commandTemplateProblems',
    'portTypesCompatible',
    'portDefaultMatches',
    'detectDatasetFormat',
    'parseDatasetText',
    'parseCsv',
    'parseJsonl',
    'safeMarkdownHref',
    'renderMarkdownBlocks',
    'makeTranslate',
    'groupDatasetId',
    'parameterRowsForGroup',
  ];
  for (const name of helperFunctions) {
    assert.equal(typeof TEST[name], 'function', `missing helper export: ${name}`);
  }
  assert.deepEqual(TEST.PORT_VALUE_TYPES, ['string', 'number', 'boolean', 'json', 'file', 'directory']);
  assert.deepEqual(TEST.PORT_PARAMETER_TYPES, ['string', 'number', 'boolean', 'json']);
  assert.deepEqual(TEST.PORT_OUTPUT_TYPES, ['file', 'directory']);
  assert.ok(TEST.STAGE_BUILTIN_NAMES.includes('dataset_path'));
  assert.ok(TEST.STAGE_BUILTIN_NAMES.includes('run_id'));
  assert.equal(TEST.THEME_PRESETS.length, 6);
});

// ---- B. i18n dictionaries --------------------------------------------------

check('B1', 'ZH and EN dictionaries have exactly the same key set', async () => {
  const zh = zhKeys();
  const en = enKeys();
  assert.ok(zh.length >= 400, `expected a substantial dictionary, got ${zh.length} keys`);
  const missingInEn = zh.filter((key) => !(key in TEST.EN));
  const missingInZh = en.filter((key) => !(key in TEST.ZH));
  assert.deepEqual(missingInEn, [], `ZH keys missing from EN: ${missingInEn.join(', ')}`);
  assert.deepEqual(missingInZh, [], `EN keys missing from ZH: ${missingInZh.join(', ')}`);
  assert.equal(new Set(zh).size, zh.length, 'ZH has duplicate keys');
  assert.equal(new Set(en).size, en.length, 'EN has duplicate keys');
});

check('B2', 'every dictionary value is a non-empty string', async () => {
  for (const key of zhKeys()) {
    const zh = TEST.ZH[key];
    const en = TEST.EN[key];
    assert.equal(typeof zh, 'string', `ZH[${key}] is not a string`);
    assert.equal(typeof en, 'string', `EN[${key}] is not a string`);
    assert.notEqual(zh, '', `ZH[${key}] is empty`);
    assert.notEqual(en, '', `EN[${key}] is empty`);
  }
});

check('B3', 'ZH/EN translations use the same placeholder variables', async () => {
  for (const key of zhKeys()) {
    const zh = TEST.ZH[key];
    const en = TEST.EN[key];
    assert.deepEqual(
      placeholders(zh),
      placeholders(en),
      `placeholder mismatch for ${key}: ZH ${JSON.stringify(placeholders(zh))} vs EN ${JSON.stringify(placeholders(en))}`,
    );
  }
});

check('B4', 'every static t(...) key used in client.js exists in both dictionaries', async () => {
  const source = fs.readFileSync(CLI.source, 'utf8');
  const used = staticTranslationKeys(source);
  assert.ok(used.size > 300, `expected 300+ static keys, found ${used.size}`);
  const missing = [...used].filter((key) => !(key in TEST.ZH) || !(key in TEST.EN));
  assert.deepEqual(missing, [], `used i18n keys missing from dictionaries: ${missing.join(', ')}`);
});

check('B5', 'dynamic t(...) key families (statuses, runs, formats, port types) exist in both dictionaries', async () => {
  const expected = new Set();
  for (const type of TEST.PORT_VALUE_TYPES) {
    expected.add(`stages.type${type.charAt(0).toUpperCase()}${type.slice(1)}`);
  }
  for (const status of ['idle', 'pending', 'running', 'completed', 'failed', 'stopped']) {
    expected.add(`status.${status}`);
  }
  for (const status of ['running', 'completed', 'failed', 'stopped', 'pending']) {
    expected.add(`run.${status}`);
  }
  for (const status of ['running', 'completed', 'failed', 'stopped']) {
    expected.add(`run.${status}Message`);
  }
  expected.add('datasets.jsonl');
  expected.add('datasets.csv');
  expected.add('datasets.contentPlaceholderCsv');
  expected.add('datasets.contentPlaceholderJsonl');
  const missing = [...expected].filter((key) => !(key in TEST.ZH) || !(key in TEST.EN));
  assert.deepEqual(missing, [], `dynamic i18n keys missing: ${missing.join(', ')}`);
});

check('B6', 'every theme preset label/hint key and indirect callback key exists in both dictionaries', async () => {
  const source = fs.readFileSync(CLI.source, 'utf8');
  const keys = new Set();
  for (const preset of TEST.THEME_PRESETS) {
    keys.add(preset.label);
    keys.add(preset.hint);
  }
  const libraryCall = /open(?:Library)?Folder\(\{[^}]+\},\s*'([^']+)',\s*'([^']+)'\)/g;
  for (const match of source.matchAll(libraryCall)) {
    keys.add(match[1]);
    keys.add(match[2]);
  }
  // Guard against a future renamed callback pattern silently dropping coverage.
  assert.ok([...keys].some((key) => key.startsWith('stages.folder')), 'stage folder callback keys were not discovered');
  assert.ok([...keys].some((key) => key.startsWith('templates.folder')), 'template folder callback keys were not discovered');
  const missing = [...keys].filter((key) => !(key in TEST.ZH) || !(key in TEST.EN));
  assert.deepEqual(missing, [], `indirect i18n keys missing: ${missing.join(', ')}`);
});

check('B7', 'every dynamic template-literal t(`...${...}`) call is covered by the checked key families', async () => {
  const source = fs.readFileSync(CLI.source, 'utf8');
  const patterns = [
    /^status\.\$\{[^}]+\}$/,
    /^run\.\$\{[^}]+\}$/,
    /^run\.\$\{[^}]+\}Message$/,
    /^datasets\.\$\{[^}]+\}$/,
  ];
  const dynamic = [...source.matchAll(/\bt\(\s*`([^`]*)`/g)]
    .map((match) => match[1])
    .filter((key) => key.includes('${'));
  assert.ok(dynamic.length >= 5, `expected dynamic t() calls, found ${dynamic.length}`);
  const uncovered = dynamic.filter((key) => !patterns.some((pattern) => pattern.test(key)));
  assert.deepEqual(uncovered, [], `uncovered dynamic i18n keys: ${uncovered.join(', ')}`);
});

check('B8', 'interpolated messages keep literal {{KEY}} examples when substituting {variables}', async () => {
  const en = TEST.makeTranslate({}, 'en');
  const zh = TEST.makeTranslate({}, 'zh');
  const enMessage = en('tasks.parameterTypeInvalid', { key: 'WEIGHT', type: 'Number' });
  const zhMessage = zh('tasks.parameterTypeInvalid', { key: 'WEIGHT', type: 'Number' });
  assert.ok(
    enMessage.includes('{{WEIGHT}}'),
    `EN task parameter error should keep the {{KEY}} placeholder syntax, got: ${JSON.stringify(enMessage)}`,
  );
  assert.ok(
    zhMessage.includes('{{WEIGHT}}'),
    `ZH task parameter error should keep the {{KEY}} placeholder syntax, got: ${JSON.stringify(zhMessage)}`,
  );
  assert.equal(enMessage, 'Global parameter {{WEIGHT}} must be a Number value.');
  assert.equal(zhMessage, '全局参数 {{WEIGHT}} 的值必须是 Number。');
});

// ---- C. rendering pages / editors / previews ------------------------------

check('C1', 'TechHubPage loads state, shows the loading view first, then renders the Tasks page', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  assert.equal(app.byClass('th-root-loading').length, 1, 'loading view should render before the state request resolves');
  await app.settle();
  assert.equal(app.modals().length, 0, 'no dialog should be open initially');
  assert.equal(app.byClass('th-topbar').length, 1, 'top bar should render');
  assert.equal(app.byClass('th-taskcard').length, 1, 'one task card should render');
  const card = app.byClass('th-taskcard')[0];
  const cardText = textOf(card);
  assert.match(cardText, /Query scoring A\/B/);
  assert.match(cardText, /Query eval set/);
  assert.match(cardText, /Control/);
  assert.match(cardText, /Treatment A/);
  assert.equal(within(card, (node) => hasClass(node, 'th-badge-failed')).length, 1, 'failed run should show the failed badge');
  assert.equal(app.byClass('th-root')[0].props['data-theme'], 'default');
  const stageTab = app.tab(t('tab.stages'));
  assert.ok(stageTab, 'Stages tab should exist');
  assert.match(textOf(stageTab), /3/, 'Stages tab should show the stage count');
  assert.equal(env.api.requestsFor('GET', `${API_BASE}/state`).length, 1);
  assert.equal(env.storage.get('techhub:active-tab'), 'tasks');
});

check('C2', 'TechHubPage tab switching renders Templates, Stages, Datasets and Docs pages', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();

  await app.click(app.tab(t('tab.templates')));
  assert.equal(app.byClass('th-template-card').length, 1);
  const templateCard = app.byClass('th-template-card')[0];
  assert.match(textOf(templateCard), /Query scoring pipeline/);
  assert.match(textOf(templateCard), /Query eval set/);
  assert.equal(app.tab(t('tab.templates')).props['aria-selected'], true);

  await app.click(app.tab(t('tab.stages')));
  assert.equal(app.byClass('th-stage-card').length, 3);
  const stagesText = app.text();
  for (const name of ['Clean and normalize', 'Score responses', 'Build report']) {
    assert.match(stagesText, new RegExp(name));
  }
  assert.equal(env.storage.get('techhub:active-tab'), 'stages');

  await app.click(app.tab(t('tab.datasets')));
  assert.equal(app.byClass('th-dataset-card').length, 2);
  const datasetsText = app.text();
  assert.match(datasetsText, /Query eval set/);
  assert.match(datasetsText, /Label sheet/);

  await app.click(app.tab(t('tab.docs')));
  assert.equal(app.byClass('th-docs-page').length, 1);
  const docsText = app.text();
  assert.match(docsText, /TechHub smoke guide/);
  assert.match(docsText, /Safe docs/);
  assert.equal(env.api.requestsFor('GET', `${API_BASE}/guide`).length, 1);
});

check('C3', 'StagesPage renders stage cards (sorted by update time) with command, counts and outputs', async () => {
  const data = makeState();
  const calls = { preview: [], edit: [], folder: [], remove: [] };
  const app = mountApp(TEST.StagesPage, {
    data,
    t,
    query: '',
    setQuery() {},
    onNew() {},
    onPreview: (stage) => calls.preview.push(stage.id),
    onEdit: (stage) => calls.edit.push(stage.id),
    onDelete: (stage) => calls.remove.push(stage.id),
    onOpenFolder: (id) => calls.folder.push(id),
    usage: (id) => (id === 'stage-clean' ? 1 : 0),
  });
  const cards = app.byClass('th-stage-card');
  assert.equal(cards.length, 3, 'three stage cards should render');
  assert.match(textOf(cards[0]), /Build report/);
  assert.match(textOf(cards[1]), /Score responses/);
  assert.match(textOf(cards[2]), /Clean and normalize/);

  const scoreText = textOf(cards[1]);
  assert.ok(scoreText.includes('2 inputs'));
  assert.ok(scoreText.includes('2 parameters'));
  assert.ok(scoreText.includes('2 outputs'));
  assert.ok(scoreText.includes('60s'));
  assert.ok(scoreText.includes('score'), 'score output chip missing');
  assert.ok(scoreText.includes('artifacts'), 'artifacts output chip missing');
  assert.ok(scoreText.includes(`${t('stages.assetFolder')} · score-bundle`), 'asset indicator missing');
  assert.ok(scoreText.includes(t('stages.unused')), 'unused stage indicator missing');

  const cleanText = textOf(cards[2]);
  assert.ok(cleanText.includes('@@dataset_path@@'), 'stage command should be shown on the card');
  assert.ok(cleanText.includes('@@run_id@@'));
  assert.ok(cleanText.includes(t('stages.usedBy', { n: 1 })), 'usage count should be shown');
  assert.ok(cleanText.includes('normalized'), 'normalized output chip missing');

  for (const card of cards) {
    assert.ok(buttonByText(card, t('common.preview')), 'preview button missing');
    assert.ok(buttonByIcon(card, t('stages.openFolder')), 'open folder button missing');
    assert.ok(buttonByIcon(card, t('common.edit')), 'edit icon missing');
    assert.ok(buttonByIcon(card, t('common.delete')), 'delete icon missing');
    assert.ok(buttonByText(card, t('common.edit')), 'footer edit button missing');
  }
});

check('C4', 'StagePreview renders command, ports, asset, usage and footer handlers', async () => {
  const stage = stageFixtures()[1];
  const templates = [templateFixture()];
  const calls = { close: 0, edit: 0, folder: [] };
  const app = mountApp(TEST.StagePreview, {
    stage,
    templates,
    t,
    onClose: () => {
      calls.close += 1;
    },
    onEdit: () => {
      calls.edit += 1;
    },
    onOpenFolder: (id) => calls.folder.push(id),
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Score responses');
  const text = app.text();
  for (const snippet of [
    '2 outputs',
    '2 inputs',
    '2 parameters',
    '60s',
    'score-bundle',
    '2 files',
    `${t('stages.typeFile')} — Normalized file from the previous stage`,
    `${t('stages.typeString')} · ${t('stages.optional')}`,
    `THRESHOLD · ${t('stages.typeNumber')} = 0.5`,
    `dry_run · ${t('stages.typeBoolean')} = false`,
    `score · ${t('stages.typeFile')} = score.json`,
    `artifacts · ${t('stages.typeDirectory')} = artifacts`,
    t('stages.usedBy', { n: 1 }),
    'Query scoring pipeline',
  ]) {
    assert.ok(text.includes(snippet), `expected preview text to include ${JSON.stringify(snippet)}`);
  }
  assert.ok(text.includes(stage.command), 'preview should show the full command');

  await app.click(app.textButton(t('stages.openFolder')));
  assert.deepEqual(calls.folder, [stage.id]);
  await app.click(app.textButton(t('common.edit')));
  assert.equal(calls.edit, 1);
  await app.click(app.textButton(t('common.close')));
  assert.equal(calls.close, 1);

  const backdrop = app.byClass('th-modal-backdrop')[0];
  await app.fire(backdrop, 'mousedown', { target: backdrop });
  assert.equal(calls.close, 2, 'clicking the modal backdrop should close the preview');
});

check('C5', 'StageEditor renders an existing stage, its ports/asset/builtins, and saves the unchanged draft', async () => {
  const stage = stageFixtures()[1];
  const calls = { close: 0, saves: [] };
  const app = mountApp(TEST.StageEditor, {
    initial: stage,
    stages: stageFixtures(),
    t,
    saving: false,
    onClose: () => {
      calls.close += 1;
    },
    onSave: (saved) => calls.saves.push(saved),
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), t('stages.editTitle'));
  assert.equal(app.byPlaceholder(t('stages.namePlaceholder')).props.value, 'Score responses');
  assert.equal(app.byLabel(t('stages.command')).props.value, stage.command);
  assert.equal(app.byPlaceholder(t('stages.descriptionPlaceholder')).props.value, stage.description);

  const inputNames = within(app, (node) => node.props?.['aria-label'] === t('stages.inputName'));
  assert.deepEqual(inputNames.map((node) => node.props.value), ['payload', 'hint']);
  const parameterNames = within(app, (node) => node.props?.['aria-label'] === t('stages.parameterName'));
  assert.deepEqual(parameterNames.map((node) => node.props.value), ['THRESHOLD', 'dry_run']);
  const outputFiles = within(app, (node) => node.props?.['aria-label'] === t('templates.outputFile'));
  assert.deepEqual(outputFiles.map((node) => node.props.value), ['score.json', 'artifacts']);
  const outputNames = within(app, (node) => node.props?.['aria-label'] === t('templates.outputName'));
  assert.deepEqual(outputNames.map((node) => node.props.value), ['score', 'artifacts']);
  const defaults = within(app, (node) => node.props?.['aria-label'] === t('stages.parameterDefault'));
  assert.deepEqual(defaults.map((node) => node.props.value), ['0.5', 'false']);
  const typeSelects = app.byTag('select');
  assert.deepEqual(
    typeSelects.map((select) => select.props.value),
    ['file', 'string', 'file', 'directory', 'number', 'boolean'],
    'input/output/parameter type selects should reflect the stage declaration',
  );

  const text = app.text();
  assert.ok(text.includes('score-bundle'));
  assert.ok(text.includes(t('stages.assetFiles', { n: 2 })));
  assert.ok(text.includes('1.0 KB'));
  for (const builtin of ['@@dataset_path@@', '@@run_id@@', '@@work_dir@@']) {
    assert.ok(text.includes(builtin), `builtin hint missing ${builtin}`);
  }

  await app.click(app.textButton(t('common.save')));
  assert.equal(calls.saves.length, 1, 'saving a valid stage should call onSave exactly once');
  const saved = calls.saves[0];
  assert.equal(saved.id, stage.id);
  assert.equal(saved.name, 'Score responses');
  assert.equal(saved.description, stage.description);
  assert.equal(saved.command, stage.command);
  assert.equal(saved.timeoutSec, 60);
  assert.equal(saved.createdAt, stage.createdAt);
  assert.ok(saved.updatedAt >= BASE_TIME);
  assert.equal(saved.assetKind, 'directory');
  assert.equal(saved.assetName, 'score-bundle');
  assert.equal(saved.assetFileCount, 2);
  assert.equal(saved.assetSize, 1024);
  assert.deepEqual(
    saved.inputs.map((input) => [input.name, input.type, input.required]),
    [
      ['payload', 'file', true],
      ['hint', 'string', false],
    ],
  );
  assert.deepEqual(
    saved.parameters.map((parameter) => [parameter.name, parameter.type, parameter.defaultValue]),
    [
      ['THRESHOLD', 'number', '0.5'],
      ['dry_run', 'boolean', 'false'],
    ],
  );
  assert.deepEqual(
    saved.outputs.map((output) => [output.name, output.type, output.file]),
    [
      ['score', 'file', 'score.json'],
      ['artifacts', 'directory', 'artifacts'],
    ],
  );
});

check('C6', 'TemplatePreview renders globals, ordered stages, bindings, dataset and usage', async () => {
  const template = templateFixture();
  const calls = { close: 0, edit: 0, folder: [] };
  const app = mountApp(TEST.TemplatePreview, {
    template,
    stages: stageFixtures(),
    datasets: [datasetFixture(), csvDatasetFixture()],
    usageCount: 2,
    t,
    onClose: () => {
      calls.close += 1;
    },
    onEdit: () => {
      calls.edit += 1;
    },
    onOpenFolder: (id) => calls.folder.push(id),
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Query scoring pipeline');
  const text = app.text();
  assert.ok(text.includes(t('templates.stageCount', { n: 3 })));
  assert.ok(text.includes(`${t('templates.dataset')} · Query eval set`));
  assert.ok(text.includes(t('templates.previewUsage', { n: 2 })));
  for (const key of ['WEIGHT', 'FLAG', 'META', 'TAG']) {
    assert.ok(text.includes(`{{${key}}}`), `global ${key} missing from preview`);
  }
  assert.equal(app.byClass('th-preview-stage').length, 3);
  for (const line of [
    'LIMIT ← Global parameters · WEIGHT',
    'payload ← Upstream outputs · Clean and normalize.normalized',
    'hint ← Upstream parameters · Clean and normalize.LIMIT',
    'THRESHOLD ← Global parameters · WEIGHT',
    'dry_run ← Global parameters · FLAG',
    'scores ← Upstream outputs · Score responses.artifacts',
    'FORMAT ← Global parameters · META',
  ]) {
    assert.ok(text.includes(line), `binding line missing: ${line}`);
  }
  await app.click(app.textButton(t('templates.openFolder')));
  assert.deepEqual(calls.folder, [template.id]);
  await app.click(app.textButton(t('common.edit')));
  assert.equal(calls.edit, 1);
  await app.click(app.textButton(t('common.close')));
  assert.equal(calls.close, 1);
});

check('C7', 'TemplateEditor renders globals, dataset choice, stages and type-filtered bindings', async () => {
  const stages = stageFixtures();
  const datasets = [datasetFixture(), csvDatasetFixture()];
  const app = mountApp(TEST.TemplateEditor, {
    initial: templateFixture(),
    stages,
    datasets,
    t,
    saving: false,
    onClose() {},
    onSave() {},
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), t('templates.editTitle'));
  assert.equal(app.byPlaceholder(t('templates.namePlaceholder')).props.value, 'Query scoring pipeline');

  const selects = app.byTag('select');
  const datasetSelect = selects.find((select) =>
    within(select, (node) => node.tag === 'option' && node.props.value === 'ds-queries').length > 0,
  );
  assert.ok(datasetSelect, 'dataset select missing');
  assert.equal(datasetSelect.props.value, 'ds-queries');
  const datasetOptions = within(datasetSelect, (node) => node.tag === 'option');
  assert.deepEqual(
    datasetOptions.map((option) => option.props.value),
    ['', 'ds-queries', 'ds-labels'],
  );

  const keyInputs = within(app, (node) => node.props?.['aria-label'] === t('templates.parameterKey'));
  assert.deepEqual(keyInputs.map((node) => node.props.value), ['WEIGHT', 'FLAG', 'META', 'TAG']);
  const defaultInputs = within(app, (node) => node.props?.['aria-label'] === t('templates.parameterDefault'));
  assert.deepEqual(defaultInputs.map((node) => node.props.value), ['1.25', 'true', '{"style":"summary"}', 'smoke']);
  for (const [key, type] of [
    ['WEIGHT', 'number'],
    ['FLAG', 'boolean'],
    ['META', 'json'],
    ['TAG', 'string'],
  ]) {
    const select = selectByAria(app, `${key} · ${t('stages.type')}`);
    assert.ok(select, `type select missing for ${key}`);
    assert.equal(select.props.value, type);
  }

  assert.equal(app.byClass('th-stagebuilder-card').length, 3);
  const builderText = app.text();
  for (const name of ['Clean and normalize', 'Score responses', 'Build report']) {
    assert.ok(builderText.includes(name), `stage builder missing ${name}`);
  }

  const sourceSelects = within(
    app,
    (node) =>
      node.tag === 'select' &&
      typeof node.props?.['aria-label'] === 'string' &&
      node.props['aria-label'].endsWith(` · ${t('templates.bindingSource')}`),
  );
  assert.equal(sourceSelects.length, 7, 'one source select per declared input/parameter');
  const sourceSelect = (name) =>
    sourceSelects.find((select) => select.props['aria-label'] === `${name} · ${t('templates.bindingSource')}`);
  const optionValues = (name) => within(sourceSelect(name), (node) => node.tag === 'option').map((option) => option.props.value);

  assert.equal(sourceSelect('payload').props.value, 'output:ts-clean:normalized');
  assert.equal(sourceSelect('hint').props.value, 'parameter:ts-clean:LIMIT');
  assert.equal(sourceSelect('LIMIT').props.value, 'global::WEIGHT');
  assert.equal(sourceSelect('THRESHOLD').props.value, 'global::WEIGHT');
  assert.equal(sourceSelect('dry_run').props.value, 'global::FLAG');
  assert.equal(sourceSelect('scores').props.value, 'output:ts-score:artifacts');
  assert.equal(sourceSelect('FORMAT').props.value, 'global::META');

  // Option lists are filtered by the target port type.
  assert.deepEqual(optionValues('payload'), ['', 'output:ts-clean:normalized']);
  assert.deepEqual(optionValues('THRESHOLD'), ['', 'parameter:ts-clean:LIMIT', 'global::WEIGHT']);
  assert.deepEqual(optionValues('dry_run'), ['', 'global::FLAG']);
  assert.deepEqual(optionValues('FORMAT'), ['', 'global::META']);
  const hintOptions = optionValues('hint');
  for (const value of [
    'output:ts-clean:normalized',
    'parameter:ts-clean:LIMIT',
    'global::WEIGHT',
    'global::FLAG',
    'global::META',
    'global::TAG',
  ]) {
    assert.ok(hintOptions.includes(value), `string sink should accept ${value}`);
  }
  assert.deepEqual(
    within(app, (node) => hasClass(node, 'th-port-optional')).length,
    1,
    'optional input badge should be shown for hint',
  );
  assert.equal(app.byClass('th-binding-row').length, 7);
});

check('C8', 'TemplatesPage renders template cards with dataset, stage/parameter counts, usage and actions', async () => {
  const data = makeState();
  const app = mountApp(TEST.TemplatesPage, {
    data,
    t,
    query: '',
    setQuery() {},
    onNew() {},
    onPreview() {},
    onEdit() {},
    onDelete() {},
    onOpenFolder() {},
    usage: () => 2,
  });
  const cards = app.byClass('th-template-card');
  assert.equal(cards.length, 1);
  const card = cards[0];
  const text = textOf(card);
  assert.ok(text.includes('Query scoring pipeline'));
  assert.ok(text.includes(`${t('templates.stageCount', { n: 3 })} · ${t('templates.parameterCount', { n: 4 })}`));
  assert.ok(text.includes('Query eval set'));
  assert.ok(text.includes(t('templates.usedBy', { n: 2 })));
  assert.ok(buttonByText(card, t('common.preview')));
  assert.ok(buttonByIcon(card, t('templates.openFolder')));
  assert.ok(buttonByIcon(card, t('common.edit')));
  assert.ok(buttonByIcon(card, t('common.delete')));

  const filtered = mountApp(TEST.TemplatesPage, {
    data,
    t,
    query: 'no-such-template',
    setQuery() {},
    onNew() {},
    onPreview() {},
    onEdit() {},
    onDelete() {},
    onOpenFolder() {},
    usage: () => 0,
  });
  assert.equal(filtered.byClass('th-template-card').length, 0);
  assert.ok(filtered.text().includes(t('common.none')));
});

check('C9', 'TasksPage renders task cards with groups, parameter overrides, run status and actions', async () => {
  const data = makeState();
  const calls = { open: [], edit: [], remove: [], run: [], stop: [], folder: [] };
  const props = {
    data,
    t,
    query: '',
    setQuery() {},
    filter: 'all',
    setFilter() {},
    onNew() {},
    onOpen: (task) => calls.open.push(task.id),
    onEdit: (task) => calls.edit.push(task.id),
    onDelete: (task) => calls.remove.push(task.id),
    onRun: (task) => calls.run.push(task.id),
    onStop: (task, run) => calls.stop.push(run.id),
    onOpenFolder: (runId) => calls.folder.push(runId),
    busyTaskId: null,
    stoppingRunId: null,
  };
  const app = mountApp(TEST.TasksPage, props);
  const cards = app.byClass('th-taskcard');
  assert.equal(cards.length, 1);
  const card = cards[0];
  const text = textOf(card);
  assert.ok(text.includes('Query scoring A/B'));
  assert.ok(text.includes('Query eval set'));
  assert.ok(text.includes(t('tasks.groups', { n: 2 })));
  assert.ok(text.includes(t('tasks.stages', { n: 6 })));
  assert.ok(text.includes('WEIGHT=1.25'));
  assert.ok(text.includes('WEIGHT=2.5'));
  assert.ok(text.includes('TAG=control'));
  assert.ok(text.includes('TAG=treatment-a'));
  assert.ok(text.includes('META={"style":"summary"}'));
  assert.ok(text.includes('META={"style":"detailed"}'));
  assert.ok(text.includes(t('tasks.latestRun')));
  assert.equal(within(card, (node) => hasClass(node, 'th-badge-failed')).length, 1);
  assert.ok(buttonByText(card, t('tasks.detail')));
  assert.ok(buttonByIcon(card, t('tasks.openTaskFolder')));
  assert.ok(buttonByText(card, t('common.run')));
  assert.ok(buttonByIcon(card, t('common.edit')));
  assert.ok(buttonByIcon(card, t('common.delete')));
  assert.equal(within(card, (node) => node.tag === 'button' && node.props['aria-label'] === t('tasks.stop')).length, 0);
  assert.equal(app.byClass('th-segment').length, 5, 'five run-status filter segments');

  const runningOnly = mountApp(TEST.TasksPage, { ...props, filter: 'running' });
  assert.equal(runningOnly.byClass('th-taskcard').length, 0);
  assert.ok(runningOnly.text().includes(t('common.none')));
});

check('C10', 'TaskEditor renders groups, template picks, parameter values and stage-command snapshots', async () => {
  const stages = stageFixtures();
  const app = mountApp(TEST.TaskEditor, {
    initial: taskFixture(),
    templates: [templateFixture()],
    stages,
    datasets: [datasetFixture(), csvDatasetFixture()],
    t,
    saving: false,
    onClose() {},
    onSave() {},
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), t('tasks.editTitle'));
  assert.equal(app.byPlaceholder(t('tasks.namePlaceholder')).props.value, 'Query scoring A/B');
  assert.equal(app.byClass('th-group').length, 2);
  assert.equal(app.byClass('th-group-control').length, 1);
  assert.equal(app.byClass('th-group-treatment').length, 1);

  const groupNames = within(app, (node) => node.props?.['aria-label'] === t('tasks.groupName'));
  assert.deepEqual(groupNames.map((node) => node.props.value), ['Control', 'Treatment A']);

  const templateSelects = app.byTag('select').filter(
    (select) => within(select, (node) => node.tag === 'option' && node.props.value === 'tpl-eval').length > 0,
  );
  assert.equal(templateSelects.length, 2);
  for (const select of templateSelects) {
    assert.equal(select.props.value, 'tpl-eval');
    assert.ok(
      within(select, (node) => node.tag === 'option' && node.props.value === 'tpl-eval')[0].children.some(
        (child) => textOf(child) === 'Query scoring pipeline',
      ),
    );
  }

  const text = app.text();
  assert.equal(
    (text.match(/Dataset: Query eval set \(from template\)/g) || []).length,
    2,
    'both groups should inherit the template dataset',
  );
  assert.deepEqual(
    within(app, (node) => node.tag === 'input' && node.props?.['aria-label'] === 'WEIGHT').map((node) => node.props.value),
    ['1.25', '2.5'],
  );
  assert.deepEqual(
    within(app, (node) => node.tag === 'input' && node.props?.['aria-label'] === 'FLAG').map((node) => node.props.value),
    ['true', 'true'],
  );
  assert.deepEqual(
    within(app, (node) => node.tag === 'input' && node.props?.['aria-label'] === 'META').map((node) => node.props.value),
    ['{"style":"summary"}', '{"style":"detailed"}'],
  );
  assert.deepEqual(
    within(app, (node) => node.tag === 'input' && node.props?.['aria-label'] === 'TAG').map((node) => node.props.value),
    ['control', 'treatment-a'],
  );

  const stageAreas = app.byClass('th-stagecfg-command');
  assert.equal(stageAreas.length, 6, 'two groups x three stage snapshots');
  assert.deepEqual(
    stageAreas.map((area) => area.props.value),
    [...stages.map((stage) => stage.command), ...stages.map((stage) => stage.command)],
  );
  assert.ok(buttonByText(app, t('tasks.addTreatment')));
});

check('C11', 'DatasetsPage renders dataset cards with format, row/column counts, source and column chips', async () => {
  const data = makeState();
  const app = mountApp(TEST.DatasetsPage, {
    data,
    t,
    query: '',
    setQuery() {},
    onNew() {},
    onPreview() {},
    onEdit() {},
    onDelete() {},
    onOpenFolder() {},
  });
  const cards = app.byClass('th-dataset-card');
  assert.equal(cards.length, 2);
  const csvText = textOf(cards[0]);
  assert.ok(csvText.includes('Label sheet'));
  assert.ok(csvText.includes(t('datasets.csv')));
  assert.ok(csvText.includes('3 rows'));
  assert.ok(csvText.includes('2 columns'));
  assert.ok(csvText.includes('labels.csv'));
  assert.ok(csvText.includes('query'));
  assert.ok(csvText.includes('label'));
  const jsonlText = textOf(cards[1]);
  assert.ok(jsonlText.includes('Query eval set'));
  assert.ok(jsonlText.includes(t('datasets.jsonl')));
  assert.ok(jsonlText.includes('queries.jsonl'));
  assert.ok(buttonByText(cards[0], t('common.preview')));
  assert.ok(buttonByIcon(cards[0], t('datasets.openFolder')));
  assert.ok(buttonByIcon(cards[0], t('common.edit')));
  assert.ok(buttonByIcon(cards[0], t('common.delete')));
  assert.ok(buttonByText(cards[0], t('common.edit')));
});

check('C12', 'DatasetPreview renders parsed CSV rows, stats, raw content and footer handlers', async () => {
  const dataset = csvDatasetFixture();
  const calls = { close: 0, edit: 0, folder: [] };
  const app = mountApp(TEST.DatasetPreview, {
    dataset,
    t,
    onClose: () => {
      calls.close += 1;
    },
    onEdit: () => {
      calls.edit += 1;
    },
    onOpenFolder: (id) => calls.folder.push(id),
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Label sheet');
  const text = app.text();
  assert.ok(text.includes(t('datasets.csv')));
  assert.ok(text.includes(`${t('datasets.rowsTotal')} 3`));
  assert.ok(text.includes(`${t('datasets.columnsTotal')} 2`));
  assert.ok(text.includes('labels.csv'));
  assert.equal(app.byClass('th-table').length, 1);
  const rows = app.byTag('tr');
  assert.equal(rows.length, 4, 'header row plus three data rows');
  assert.ok(textOf(rows[1]).includes('hello, world'));
  assert.ok(textOf(rows[1]).includes('greeting'));
  assert.ok(textOf(rows[2]).includes('say "hi"'));
  assert.equal(app.byTag('details').length, 1);
  assert.ok(app.byTag('details')[0].children.some((child) => textOf(child).includes('Raw content')));

  await app.click(app.textButton(t('datasets.openFolder')));
  assert.deepEqual(calls.folder, [dataset.id]);
  await app.click(app.textButton(t('common.edit')));
  assert.equal(calls.edit, 1);
  await app.click(app.textButton(t('common.close')));
  assert.equal(calls.close, 1);
});

check('C13', 'TaskDetail renders stats, per-group progress, run history and RunView', async () => {
  const task = taskFixture();
  const runs = [failedRunFixture()];
  const calls = { close: 0, edit: [], remove: [], run: [], stop: [], folder: [] };
  const app = mountApp(TEST.TaskDetail, {
    task,
    datasets: [datasetFixture(), csvDatasetFixture()],
    templates: [templateFixture()],
    runs,
    t,
    onClose: () => {
      calls.close += 1;
    },
    onEdit: (target) => calls.edit.push(target.id),
    onDelete: (target) => calls.remove.push(target.id),
    onRun: (target) => calls.run.push(target.id),
    onStop: (target, run) => calls.stop.push(run?.id ?? null),
    onOpenFolder: (...args) => calls.folder.push(args),
    busy: false,
    stopping: false,
    stoppingRunId: null,
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Query scoring A/B');
  const text = app.text();
  assert.ok(text.includes('Query eval set'));
  assert.ok(text.includes(t('tasks.groups', { n: 2 })));
  assert.ok(text.includes(t('tasks.stages', { n: 6 })));
  assert.equal(app.byClass('th-detail-group').length, 2);
  assert.ok(text.includes(t('tasks.stagesProgress', { done: 3, total: 3 })));
  assert.ok(text.includes(t('tasks.stagesProgress', { done: 2, total: 3 })));
  assert.ok(text.includes(t('tasks.history')));
  assert.equal(within(app, (node) => hasClass(node, 'th-run')).length, 1);
  assert.ok(text.includes(t('run.stageFailed', { name: 'Score responses' })));
  assert.ok(text.includes(t('run.exportResults')));

  assert.ok(buttonByText(app, t('common.delete')));
  assert.ok(buttonByText(app, t('common.close')));
  assert.ok(buttonByText(app, t('common.edit')));
  assert.ok(buttonByText(app, t('tasks.run')));
  const groupFolders = within(
    app,
    (node) => node.tag === 'button' && node.props['aria-label'] === t('tasks.openGroupFolder'),
  );
  assert.equal(groupFolders.length, 2, 'one folder button per group with results');
  await app.click(groupFolders[0]);
  assert.deepEqual(calls.folder[0], ['run-eval-001', 'group-control']);

  await app.click(app.textButton(t('common.edit')));
  assert.deepEqual(calls.edit, [task.id]);
  await app.click(app.textButton(t('common.close')));
  assert.equal(calls.close, 1);
});

check('C14', 'Button, IconButton and ConfirmDialog render and dispatch their handlers', async () => {
  let clicks = 0;
  const buttonApp = mountApp(TEST.Button, {
    variant: 'primary',
    icon: 'plus',
    children: 'Run now',
    onClick: () => {
      clicks += 1;
    },
  });
  const buttonNode = buttonApp.byTag('button')[0];
  assert.ok(buttonNode);
  assert.ok(hasClass(buttonNode, 'th-btn'));
  assert.ok(hasClass(buttonNode, 'th-btn-primary'));
  assert.ok(hasClass(buttonNode, 'th-btn-md'));
  assert.ok(within(buttonNode, (node) => node.tag === 'svg').length === 1, 'Button icon missing');
  assert.equal(textOf(buttonNode), 'Run now');
  await buttonApp.click(buttonNode);
  assert.equal(clicks, 1);

  let disabledClicks = 0;
  const disabledApp = mountApp(TEST.Button, {
    disabled: true,
    children: 'Disabled',
    onClick: () => {
      disabledClicks += 1;
    },
  });
  await disabledApp.click(disabledApp.byTag('button')[0]);
  assert.equal(disabledClicks, 0, 'disabled buttons should not dispatch clicks');
  assert.equal(disabledApp.byTag('button')[0].props.disabled, true);

  let iconClicks = 0;
  const iconApp = mountApp(TEST.IconButton, {
    icon: 'edit',
    label: 'Edit thing',
    onClick: () => {
      iconClicks += 1;
    },
  });
  const iconNode = iconApp.byTag('button')[0];
  assert.equal(iconNode.props['aria-label'], 'Edit thing');
  assert.equal(iconNode.props.title, 'Edit thing');
  await iconApp.click(iconNode);
  assert.equal(iconClicks, 1);

  const emptyConfirm = mountApp(TEST.ConfirmDialog, { state: null, t, onClose() {} });
  assert.equal(emptyConfirm.byTag('button').length, 0, 'ConfirmDialog should render nothing without state');

  let confirms = 0;
  let closes = 0;
  const confirmApp = mountApp(TEST.ConfirmDialog, {
    state: {
      title: 'Delete this stage?',
      body: 'It is referenced by one template.',
      onConfirm: async () => {
        confirms += 1;
        return true;
      },
    },
    t,
    onClose: () => {
      closes += 1;
    },
  });
  assert.equal(confirmApp.modalTitle(), 'Delete this stage?');
  assert.ok(confirmApp.text().includes('It is referenced by one template.'));
  assert.ok(confirmApp.text().includes(t('common.deleteIrreversible')));
  await confirmApp.click(confirmApp.textButton(t('common.cancel')));
  assert.equal(closes, 1);
  assert.equal(confirms, 0);
  await confirmApp.click(confirmApp.textButton(t('confirm.delete')));
  assert.equal(confirms, 1);
  assert.equal(closes, 2, 'successful confirmation should call onClose');

  let failingCloses = 0;
  const failingConfirm = mountApp(TEST.ConfirmDialog, {
    state: {
      title: 'Delete this dataset?',
      body: 'Used by one template.',
      onConfirm: async () => false,
    },
    t,
    onClose: () => {
      failingCloses += 1;
    },
  });
  await failingConfirm.click(failingConfirm.textButton(t('confirm.delete')));
  assert.equal(failingCloses, 0, 'failed confirmation should keep the dialog open');
});

check('C15', 'list pages render helpful empty states with their call-to-action', async () => {
  const stagesApp = mountApp(TEST.StagesPage, {
    data: makeState({ stages: [] }),
    t,
    query: '',
    setQuery() {},
    onNew() {},
    onPreview() {},
    onEdit() {},
    onDelete() {},
    onOpenFolder() {},
    usage: () => 0,
  });
  assert.equal(stagesApp.byClass('th-empty').length, 1);
  assert.ok(stagesApp.text().includes(t('stages.empty')));
  assert.ok(buttonByText(stagesApp, t('stages.emptyAction')));

  const templatesApp = mountApp(TEST.TemplatesPage, {
    data: makeState({ templates: [] }),
    t,
    query: '',
    setQuery() {},
    onNew() {},
    onPreview() {},
    onEdit() {},
    onDelete() {},
    onOpenFolder() {},
    usage: () => 0,
  });
  assert.equal(templatesApp.byClass('th-empty').length, 1);
  assert.ok(templatesApp.text().includes(t('templates.empty')));

  const datasetsApp = mountApp(TEST.DatasetsPage, {
    data: makeState({ datasets: [] }),
    t,
    query: '',
    setQuery() {},
    onNew() {},
    onPreview() {},
    onEdit() {},
    onDelete() {},
    onOpenFolder() {},
  });
  assert.equal(datasetsApp.byClass('th-empty').length, 1);
  assert.ok(datasetsApp.text().includes(t('datasets.empty')));

  const tasksApp = mountApp(TEST.TasksPage, {
    data: makeState({ tasks: [], runs: [] }),
    t,
    query: '',
    setQuery() {},
    filter: 'all',
    setFilter() {},
    onNew() {},
    onOpen() {},
    onEdit() {},
    onDelete() {},
    onRun() {},
    onStop() {},
    onOpenFolder() {},
    busyTaskId: null,
    stoppingRunId: null,
  });
  assert.equal(tasksApp.byClass('th-empty').length, 1);
  assert.ok(tasksApp.text().includes(t('tasks.empty')));
});

check('C16', 'TechHubPage shows the load-error view and recovers when Retry succeeds', async ({ env }) => {
  env.api = createApi(makeState());
  env.api.override('GET', `${API_BASE}/state`, async () =>
    jsonResponse(500, { error: { status: 500, message: 'state backend down' } }),
  );
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  assert.equal(app.byClass('th-load-error').length, 1, 'error view should render');
  assert.equal(app.byClass('th-taskcard').length, 0);
  assert.ok(app.text().includes(t('common.networkError')));
  assert.ok(app.text().includes('HTTP 500'));
  const retry = app.textButton(t('common.retry'));
  assert.ok(retry, 'retry button missing');

  env.api.overrides.delete(`GET ${API_BASE}/state`);
  await app.click(retry);
  assert.equal(app.byClass('th-load-error').length, 0);
  assert.equal(app.byClass('th-taskcard').length, 1);
  assert.equal(env.api.requestsFor('GET', `${API_BASE}/state`).length, 2);
});

// ---- D. stage command template validation --------------------------------

check('D1', 'commandTemplateProblems accepts declared ports and builtins and flags malformed/unknown placeholders', async () => {
  const declared = new Set(['payload', 'LIMIT', 'normalized']);
  assert.deepEqual(
    TEST.commandTemplateProblems(
      'node run.js "@@payload@@" "@@LIMIT@@" "@@normalized@@" "@@dataset_path@@" "@@run_id@@"',
      declared,
      t,
    ),
    [],
  );
  const builtinCommand = TEST.STAGE_BUILTIN_NAMES.map((name) => `@@${name}@@`).join(' ');
  assert.deepEqual(TEST.commandTemplateProblems(builtinCommand, new Set(), t), [], 'all builtins should be allowed');
  assert.deepEqual(TEST.commandTemplateProblems('echo plain text', declared, t), [], 'commands without placeholders are fine');

  assert.deepEqual(TEST.commandTemplateProblems('echo @@mystery@@ @@other@@', declared, t), [
    t('stages.commandUnknownRefs', { names: 'mystery, other' }),
  ]);
  assert.deepEqual(TEST.commandTemplateProblems('echo @@payload', declared, t), [t('stages.commandUnclosed')]);
  assert.deepEqual(TEST.commandTemplateProblems('echo @@@@', declared, t), [t('stages.commandEmptyRef')]);
  assert.deepEqual(TEST.commandTemplateProblems('echo @@LIMIT\nX@@', declared, t), [
    t('stages.commandMultilineRef', { name: 'LIMIT X' }),
  ]);
});

check('D2', 'StageEditor blocks saving a command that references an undeclared @@name@@', async () => {
  const stage = clone(stageFixtures()[0]);
  stage.command = 'node run.js "@@mystery@@" > "@@normalized@@"';
  const { saves, error } = await tryStageSave(stage);
  assert.equal(saves.length, 0, 'undeclared placeholder must block save');
  assert.ok(
    error.includes(t('stages.commandUnknownRefs', { names: 'mystery' })),
    `expected unknown-ref error, got: ${error}`,
  );
});

check('D3', 'StageEditor blocks saving a command with an unclosed @@ placeholder', async () => {
  const stage = clone(stageFixtures()[0]);
  stage.command = 'node run.js @@run_id';
  const { saves, error } = await tryStageSave(stage);
  assert.equal(saves.length, 0, 'unclosed @@ must block save');
  assert.ok(error.includes(t('stages.commandUnclosed')), `expected unclosed error, got: ${error}`);
});

check('D4', 'StageEditor blocks empty @@placeholder@@ and multi-line placeholders', async () => {
  const emptyStage = clone(stageFixtures()[0]);
  emptyStage.command = 'echo @@@@';
  const emptyResult = await tryStageSave(emptyStage);
  assert.equal(emptyResult.saves.length, 0);
  assert.ok(emptyResult.error.includes(t('stages.commandEmptyRef')), emptyResult.error);

  const multilineStage = clone(stageFixtures()[0]);
  multilineStage.command = 'echo @@LIMIT\nX@@';
  const multilineResult = await tryStageSave(multilineStage);
  assert.equal(multilineResult.saves.length, 0);
  assert.ok(
    multilineResult.error.includes(t('stages.commandMultilineRef', { name: 'LIMIT X' })),
    multilineResult.error,
  );
});

check('D5', 'StageEditor allows built-in @@variables@@ without declaring them', async () => {
  const stage = clone(stageFixtures()[0]);
  stage.command =
    'node run.js "@@dataset_path@@" "@@dataset_format@@" "@@run_id@@" "@@run_dir@@" "@@task_id@@" "@@group_role@@" "@@stage_id@@" "@@workspace@@" "@@work_dir@@" "@@output_dir@@" > "@@normalized@@"';
  const { saves, error } = await tryStageSave(stage);
  assert.equal(saves.length, 1, `builtin placeholders should save; error=${error}`);
  assert.equal(saves[0].command, stage.command.trim());
});

check('D6', 'StageEditor saves commands that reference declared inputs, parameters and outputs', async () => {
  const stage = clone(stageFixtures()[0]);
  stage.inputs = [{ id: 'in-payload', name: 'payload', type: 'string', required: true, description: 'Input text' }];
  stage.command =
    'node run.js "@@payload@@" "@@LIMIT@@" > "@@normalized@@"';
  const { saves, error } = await tryStageSave(stage);
  assert.equal(saves.length, 1, `declared port references should save; error=${error}`);
  assert.equal(saves[0].inputs[0].name, 'payload');
  assert.ok(saves[0].command.includes('@@payload@@'));
});

check('D7', 'StageEditor rejects built-in names and duplicate names across input/output/parameter ports', async () => {
  const builtinStage = clone(stageFixtures()[0]);
  builtinStage.inputs = [{ id: 'in-runid', name: 'run_id', type: 'string', required: true, description: '' }];
  const builtinResult = await tryStageSave(builtinStage);
  assert.equal(builtinResult.saves.length, 0);
  assert.ok(
    builtinResult.error.includes(t('stages.builtinNameConflict', { name: 'run_id' })),
    builtinResult.error,
  );

  const duplicateStage = clone(stageFixtures()[0]);
  duplicateStage.parameters.push({
    id: 'param-dup',
    name: 'normalized',
    type: 'string',
    defaultValue: '',
    description: '',
  });
  const duplicateResult = await tryStageSave(duplicateStage);
  assert.equal(duplicateResult.saves.length, 0);
  assert.ok(duplicateResult.error.includes(t('stages.nameConflict')), duplicateResult.error);

  const duplicateInputStage = clone(stageFixtures()[0]);
  duplicateInputStage.inputs = [
    { id: 'in-a', name: 'payload', type: 'string', required: true, description: '' },
    { id: 'in-b', name: 'payload', type: 'string', required: true, description: '' },
  ];
  const duplicateInputResult = await tryStageSave(duplicateInputStage);
  assert.equal(duplicateInputResult.saves.length, 0);
  assert.ok(duplicateInputResult.error.includes(t('stages.nameConflict')), duplicateInputResult.error);
});

check('D8', 'StageEditor rejects typed parameter defaults that do not match their declared type', async () => {
  const cases = [
    { type: 'number', value: 'abc' },
    { type: 'number', value: 'Infinity' },
    { type: 'boolean', value: 'maybe' },
    { type: 'json', value: '{oops' },
  ];
  for (const testCase of cases) {
    const stage = clone(stageFixtures()[0]);
    stage.parameters[0].type = testCase.type;
    stage.parameters[0].defaultValue = testCase.value;
    const { saves, error } = await tryStageSave(stage);
    assert.equal(saves.length, 0, `${testCase.type} default ${JSON.stringify(testCase.value)} must block save`);
    const expected = t('stages.defaultInvalid', { name: 'LIMIT', type: t(typeKey(testCase.type)) });
    assert.ok(error.includes(expected), `expected ${JSON.stringify(expected)}, got: ${error}`);
  }
});

check('D9', 'StageEditor accepts valid number, boolean and json parameter defaults', async () => {
  const stage = clone(stageFixtures()[0]);
  stage.parameters = [
    { id: 'p-limit', name: 'LIMIT', type: 'number', defaultValue: '42.5', description: '' },
    { id: 'p-dry', name: 'dry_run', type: 'boolean', defaultValue: 'TRUE', description: '' },
    { id: 'p-meta', name: 'META', type: 'json', defaultValue: '{"k":1}', description: '' },
  ];
  stage.command =
    'node run.js "@@LIMIT@@" "@@dry_run@@" "@@META@@" "@@run_id@@" > "@@normalized@@"';
  const { saves, error } = await tryStageSave(stage);
  assert.equal(saves.length, 1, `valid typed defaults should save; error=${error}`);
  assert.deepEqual(
    saves[0].parameters.map((parameter) => [parameter.name, parameter.type, parameter.defaultValue]),
    [
      ['LIMIT', 'number', '42.5'],
      ['dry_run', 'boolean', 'TRUE'],
      ['META', 'json', '{"k":1}'],
    ],
  );
});

check('D10', 'StageEditor rejects absolute, parent-traversal and missing output files', async () => {
  for (const badFile of ['../escape.json', 'C:/abs.json', '/abs.json', '']) {
    const stage = clone(stageFixtures()[0]);
    stage.outputs = [{ id: 'out-normalized', name: 'normalized', type: 'file', file: badFile }];
    const { saves, error } = await tryStageSave(stage);
    assert.equal(saves.length, 0, `output file ${JSON.stringify(badFile)} must block save`);
    const expected = badFile === '' ? t('stages.outputFileRequired') : t('templates.outputFileInvalid');
    assert.ok(error.includes(expected), `expected ${JSON.stringify(expected)} for ${JSON.stringify(badFile)}, got: ${error}`);
  }

  const missingName = clone(stageFixtures()[0]);
  missingName.outputs = [{ id: 'out-normalized', name: '', type: 'file', file: 'normalized.json' }];
  const missingNameResult = await tryStageSave(missingName);
  assert.equal(missingNameResult.saves.length, 0);
  assert.ok(missingNameResult.error.includes(t('stages.outputNameRequired')), missingNameResult.error);
});

check('D11', 'StageEditor can build and save a brand new stage through its controls', async () => {
  const { app, saves } = mountStageEditor(null);
  assert.ok(app.text().includes(t('stages.noInputs')));
  assert.ok(app.text().includes(t('stages.noOutputs')));
  assert.ok(app.text().includes(t('stages.noParameters')));

  await app.change(app.byPlaceholder(t('stages.namePlaceholder')), { value: 'Fresh stage' });
  await app.click(app.textButton(t('stages.addInput')));
  await app.change(app.byLabel(t('stages.inputName')), { value: 'payload' });
  await app.click(app.textButton(t('stages.addOutput')));
  await app.change(app.byLabel(t('templates.outputFile')), { value: 'out.txt' });
  await app.change(app.byLabel(t('templates.outputName')), { value: 'out' });
  await app.change(app.byLabel(t('stages.command')), {
    value: 'node run.js "@@payload@@" "@@run_id@@" > "@@out@@"',
  });
  await app.click(saveButton(app));

  assert.equal(saves.length, 1, 'new stage should save');
  const saved = saves[0];
  assert.match(saved.id, /^stage-/);
  assert.equal(saved.name, 'Fresh stage');
  assert.equal(saved.command, 'node run.js "@@payload@@" "@@run_id@@" > "@@out@@"');
  assert.equal(saved.timeoutSec, 0);
  assert.deepEqual(saved.inputs.map((input) => [input.name, input.type, input.required]), [['payload', 'string', true]]);
  assert.deepEqual(saved.outputs.map((output) => [output.name, output.type, output.file]), [['out', 'file', 'out.txt']]);
  assert.deepEqual(saved.parameters, []);
});

check('D12', 'StageEditor requires a name and command and rejects duplicate stage names', async () => {
  const { app } = mountStageEditor(null);
  await app.click(saveButton(app));
  let error = formErrorText(app);
  assert.ok(error.includes(t('stages.nameRequired')), `missing nameRequired: ${error}`);
  assert.ok(error.includes(t('stages.commandRequired')), `missing commandRequired: ${error}`);

  await app.change(app.byPlaceholder(t('stages.namePlaceholder')), { value: 'Score responses' });
  await app.change(app.byLabel(t('stages.command')), { value: 'echo ok' });
  await app.click(saveButton(app));
  error = formErrorText(app);
  assert.ok(error.includes(t('stages.nameDuplicate')), `missing nameDuplicate: ${error}`);
});

check('D13', 'StageEditor single-file submission never uploads more than one file', async ({ env }) => {
  env.api = createApi(makeState());
  const { app } = mountStageEditor(clone(stageFixtures()[0]));
  const fileInputs = within(app, (node) => node.tag === 'input' && node.props.type === 'file');
  assert.equal(fileInputs.length, 2, 'expected one single-file input and one folder input');
  const singleInput = fileInputs.find((node) => !node.props.webkitdirectory && !node.props.directory);
  assert.ok(singleInput, 'single-file input missing');

  // The host rejects a kind=file submission that contains more than one file.
  // Either the picker is single-select (browser enforces one file) or the client
  // must trim/refuse multi-file payloads before calling /stage-assets.
  const multiple = singleInput.props.multiple === true;
  let uploadedFileCount = 0;
  if (multiple) {
    const fileA = { name: 'a.txt', size: 3, webkitRelativePath: '', __content: 'aaa' };
    const fileB = { name: 'b.txt', size: 3, webkitRelativePath: '', __content: 'bbb' };
    await app.change(singleInput, { files: [fileA, fileB] });
    const uploads = env.api.requestsFor('POST', `${API_BASE}/stage-assets`);
    for (const request of uploads) {
      const body = parsedBody(request);
      if (body.kind === 'file') uploadedFileCount = Math.max(uploadedFileCount, body.files.length);
    }
  }
  assert.equal(
    multiple && uploadedFileCount > 1,
    false,
    `single-file picker has multiple=${multiple} and uploads ${uploadedFileCount} files for kind=file; ` +
      'the host rejects any single-file submission that does not contain exactly one file',
  );
});

// ---- E. template bindings & typed globals ---------------------------------

check('E1', 'TemplateEditor saves a complete valid template with typed globals, bindings and datasetId', async () => {
  const template = templateFixture();
  const { app, saves } = mountTemplateEditor(template);
  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `valid template should save; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.equal(saved.id, 'tpl-eval');
  assert.equal(saved.name, 'Query scoring pipeline');
  assert.equal(saved.description, template.description);
  assert.equal(saved.datasetId, 'ds-queries');
  assert.equal(saved.createdAt, template.createdAt);
  assert.ok(saved.updatedAt >= BASE_TIME);
  assert.deepEqual(
    saved.parameters.map((parameter) => [parameter.key, parameter.type, parameter.defaultValue]),
    [
      ['WEIGHT', 'number', '1.25'],
      ['FLAG', 'boolean', 'true'],
      ['META', 'json', '{"style":"summary"}'],
      ['TAG', 'string', 'smoke'],
    ],
  );
  assert.deepEqual(saved.stages.map((entry) => entry.stageId), ['stage-clean', 'stage-score', 'stage-report']);
  assert.deepEqual(saved.stages.map((entry) => entry.id), ['ts-clean', 'ts-score', 'ts-report']);
  assert.deepEqual(saved.stages.map((entry) => entry.inputRefs), [[], [], []]);

  const [clean, score, report] = saved.stages;
  assert.deepEqual(clean.inputs, []);
  assert.equal(clean.parameters.length, 1);
  assert.equal(clean.parameters[0].id, 'b-limit');
  assert.equal(clean.parameters[0].name, 'LIMIT');
  assert.deepEqual(clean.parameters[0].source, { kind: 'global', name: 'WEIGHT' });

  assert.deepEqual(score.inputs.map((binding) => binding.name), ['payload', 'hint']);
  assert.equal(score.inputs[0].id, 'b-payload');
  assert.deepEqual(score.inputs[0].source, { kind: 'output', stageId: 'ts-clean', name: 'normalized' });
  assert.equal(score.inputs[1].id, 'b-hint');
  assert.deepEqual(score.inputs[1].source, { kind: 'parameter', stageId: 'ts-clean', name: 'LIMIT' });
  assert.deepEqual(score.parameters.map((binding) => binding.name), ['THRESHOLD', 'dry_run']);
  assert.deepEqual(score.parameters[0].source, { kind: 'global', name: 'WEIGHT' });
  assert.deepEqual(score.parameters[1].source, { kind: 'global', name: 'FLAG' });

  assert.deepEqual(report.inputs.map((binding) => binding.name), ['scores']);
  assert.deepEqual(report.inputs[0].source, { kind: 'output', stageId: 'ts-score', name: 'artifacts' });
  assert.deepEqual(report.parameters.map((binding) => binding.name), ['FORMAT']);
  assert.deepEqual(report.parameters[0].source, { kind: 'global', name: 'META' });
});

check('E2', 'TemplateEditor blocks saving when a required input is unbound or its binding row is missing', async () => {
  const unbound = cloneTemplateWith((template) => {
    setTemplateBinding(template, 'ts-score', 'inputs', 'payload', null);
  });
  const unboundResult = await tryTemplateSave(unbound);
  assert.equal(unboundResult.saves.length, 0, 'unbound required input must block save');
  assert.ok(
    unboundResult.error.includes(t('templates.bindingRequired', { name: 'payload' })),
    `expected bindingRequired for payload, got: ${unboundResult.error}`,
  );
  assert.ok(!unboundResult.error.includes(t('templates.bindingRequired', { name: 'hint' })), 'optional input should not be reported');

  const missingRow = cloneTemplateWith((template) => {
    const entry = template.stages.find((item) => item.id === 'ts-score');
    entry.inputs = entry.inputs.filter((binding) => binding.name !== 'payload');
  });
  const missingRowResult = await tryTemplateSave(missingRow);
  assert.equal(missingRowResult.saves.length, 0, 'missing binding row must block save for required input');
  assert.ok(
    missingRowResult.error.includes(t('templates.bindingRequired', { name: 'payload' })),
    `expected bindingRequired for missing payload row, got: ${missingRowResult.error}`,
  );
});

check('E3', 'TemplateEditor allows an unbound optional input (explicit null or missing row)', async () => {
  const unbound = cloneTemplateWith((template) => {
    setTemplateBinding(template, 'ts-score', 'inputs', 'hint', null);
  });
  const unboundResult = await tryTemplateSave(unbound);
  assert.equal(unboundResult.saves.length, 1, `optional unbound input should save; error=${unboundResult.error}`);
  const hintUnbound = unboundResult.saves[0].stages[1].inputs.find((binding) => binding.name === 'hint');
  assert.equal(hintUnbound.source, null);
  assert.deepEqual(
    unboundResult.saves[0].stages[1].inputs.map((binding) => binding.name),
    ['payload', 'hint'],
  );

  const missingRow = cloneTemplateWith((template) => {
    const entry = template.stages.find((item) => item.id === 'ts-score');
    entry.inputs = entry.inputs.filter((binding) => binding.name !== 'hint');
  });
  const missingRowResult = await tryTemplateSave(missingRow);
  assert.equal(missingRowResult.saves.length, 1, `missing optional row should save; error=${missingRowResult.error}`);
  const hintMissing = missingRowResult.saves[0].stages[1].inputs.find((binding) => binding.name === 'hint');
  assert.ok(hintMissing, 'optional binding should still be normalised into the saved entry');
  assert.equal(hintMissing.source, null);
  assert.deepEqual(
    missingRowResult.saves[0].stages[1].inputs.map((binding) => binding.name),
    ['payload', 'hint'],
  );
});

check('E4', 'TemplateEditor blocks save on binding type mismatches (number/file/directory/boolean targets)', async () => {
  const cases = [
    {
      name: 'THRESHOLD',
      stage: 'ts-score',
      section: 'parameters',
      source: { kind: 'global', name: 'TAG' },
      expected: 'number',
      actual: 'string',
    },
    {
      name: 'payload',
      stage: 'ts-score',
      section: 'inputs',
      source: { kind: 'global', name: 'WEIGHT' },
      expected: 'file',
      actual: 'number',
    },
    {
      name: 'scores',
      stage: 'ts-report',
      section: 'inputs',
      source: { kind: 'output', stageId: 'ts-score', name: 'score' },
      expected: 'directory',
      actual: 'file',
    },
    {
      name: 'dry_run',
      stage: 'ts-score',
      section: 'parameters',
      source: { kind: 'global', name: 'TAG' },
      expected: 'boolean',
      actual: 'string',
    },
  ];
  for (const testCase of cases) {
    const template = cloneTemplateWith((draft) =>
      setTemplateBinding(draft, testCase.stage, testCase.section, testCase.name, testCase.source),
    );
    const { saves, error } = await tryTemplateSave(template);
    assert.equal(
      saves.length,
      0,
      `${testCase.name}: ${testCase.actual} -> ${testCase.expected} must block save`,
    );
    const expected = t('templates.bindingTypeMismatch', {
      name: testCase.name,
      expected: t(typeKey(testCase.expected)),
      actual: t(typeKey(testCase.actual)),
    });
    assert.ok(error.includes(expected), `expected ${JSON.stringify(expected)}, got: ${error}`);
  }
});

check('E5', 'TemplateEditor accepts matching types, string sinks and upstream-parameter sources', async () => {
  const template = cloneTemplateWith((draft) => {
    // file -> string is allowed (a string sink accepts every source type).
    setTemplateBinding(draft, 'ts-score', 'inputs', 'hint', { kind: 'output', stageId: 'ts-clean', name: 'normalized' });
    // number -> number from an upstream parameter.
    setTemplateBinding(draft, 'ts-score', 'parameters', 'THRESHOLD', {
      kind: 'parameter',
      stageId: 'ts-clean',
      name: 'LIMIT',
    });
  });
  const { saves, error } = await tryTemplateSave(template);
  assert.equal(saves.length, 1, `compatible sources should save; error=${error}`);
  const saved = saves[0];
  assert.deepEqual(saved.stages[1].inputs.find((binding) => binding.name === 'hint').source, {
    kind: 'output',
    stageId: 'ts-clean',
    name: 'normalized',
  });
  assert.deepEqual(saved.stages[1].parameters.find((binding) => binding.name === 'THRESHOLD').source, {
    kind: 'parameter',
    stageId: 'ts-clean',
    name: 'LIMIT',
  });
  assert.deepEqual(saved.stages[1].parameters.find((binding) => binding.name === 'dry_run').source, {
    kind: 'global',
    name: 'FLAG',
  });
});

check('E6', 'portTypesCompatible and portDefaultMatches enforce the documented port type rules', async () => {
  const compat = TEST.portTypesCompatible;
  for (const [from, to] of [
    ['string', 'string'],
    ['number', 'number'],
    ['boolean', 'boolean'],
    ['json', 'json'],
    ['file', 'file'],
    ['directory', 'directory'],
    ['number', 'string'],
    ['file', 'string'],
    ['json', 'string'],
    ['string', undefined],
  ]) {
    assert.equal(compat(from, to), true, `${from} -> ${to} should be compatible`);
  }
  for (const [from, to] of [
    ['string', 'number'],
    ['string', 'boolean'],
    ['string', 'json'],
    ['string', 'file'],
    ['number', 'boolean'],
    ['boolean', 'number'],
    ['file', 'number'],
    ['file', 'directory'],
    ['directory', 'file'],
    ['json', 'number'],
  ]) {
    assert.equal(compat(from, to), false, `${from} -> ${to} should be incompatible`);
  }

  const defaults = TEST.portDefaultMatches;
  for (const [type, value] of [
    ['number', '12.5'],
    ['number', ' 7 '],
    ['number', ''],
    ['boolean', 'TRUE'],
    ['boolean', '0'],
    ['boolean', 'false'],
    ['json', '{"a":1}'],
    ['json', '[1,2]'],
    ['string', 'anything'],
    ['string', ''],
  ]) {
    assert.equal(defaults(type, value), true, `${type} default ${JSON.stringify(value)} should be accepted`);
  }
  for (const [type, value] of [
    ['number', 'abc'],
    ['number', 'Infinity'],
    ['number', '1,2'],
    ['boolean', 'yes'],
    ['boolean', '2'],
    ['json', '{oops'],
    ['json', 'undefined'],
  ]) {
    assert.equal(defaults(type, value), false, `${type} default ${JSON.stringify(value)} should be rejected`);
  }
  assert.equal(TEST.portTypeLabel(t, 'number'), t('stages.typeNumber'));
  assert.equal(TEST.portTypeLabel(t, 'file'), t('stages.typeFile'));
});

check('E7', 'TemplateEditor blocks invalid, forward, missing and unknown-upstream bindings', async () => {
  const cases = [
    {
      label: 'undeclared global',
      stage: 'ts-score',
      section: 'inputs',
      name: 'hint',
      source: { kind: 'global', name: 'MISSING' },
    },
    {
      label: 'missing upstream output',
      stage: 'ts-score',
      section: 'inputs',
      name: 'payload',
      source: { kind: 'output', stageId: 'ts-clean', name: 'missing' },
    },
    {
      label: 'forward stage reference',
      stage: 'ts-score',
      section: 'inputs',
      name: 'payload',
      source: { kind: 'output', stageId: 'ts-report', name: 'report' },
    },
    {
      label: 'unknown upstream stage',
      stage: 'ts-score',
      section: 'inputs',
      name: 'payload',
      source: { kind: 'output', stageId: 'ts-ghost', name: 'normalized' },
    },
  ];
  for (const testCase of cases) {
    const template = cloneTemplateWith((draft) =>
      setTemplateBinding(draft, testCase.stage, testCase.section, testCase.name, testCase.source),
    );
    const { saves, error } = await tryTemplateSave(template);
    assert.equal(saves.length, 0, `${testCase.label} must block save`);
    assert.ok(
      error.includes(t('templates.bindingInvalid', { name: testCase.name })),
      `${testCase.label}: expected bindingInvalid(${testCase.name}), got: ${error}`,
    );
  }
});

check('E8', 'TemplateEditor blocks typed global defaults that do not match their type', async () => {
  const cases = [
    { key: 'WEIGHT', type: 'number', value: 'abc' },
    { key: 'WEIGHT', type: 'number', value: 'NaN' },
    { key: 'FLAG', type: 'boolean', value: 'maybe' },
    { key: 'META', type: 'json', value: '{oops' },
  ];
  for (const testCase of cases) {
    const template = cloneTemplateWith((draft) =>
      setTemplateGlobal(draft, testCase.key, { type: testCase.type, defaultValue: testCase.value }),
    );
    const { saves, error } = await tryTemplateSave(template);
    assert.equal(saves.length, 0, `${testCase.key}=${JSON.stringify(testCase.value)} must block save`);
    const expected = t('stages.defaultInvalid', {
      name: testCase.key,
      type: t(typeKey(testCase.type)),
    });
    assert.ok(error.includes(expected), `expected ${JSON.stringify(expected)}, got: ${error}`);
  }
});

check('E9', 'TemplateEditor accepts valid typed global defaults (number/boolean/json/string)', async () => {
  const template = cloneTemplateWith((draft) => {
    setTemplateGlobal(draft, 'WEIGHT', { type: 'number', defaultValue: '2.5' });
    setTemplateGlobal(draft, 'FLAG', { type: 'boolean', defaultValue: 'FALSE' });
    setTemplateGlobal(draft, 'META', { type: 'json', defaultValue: '[1,2,3]' });
    setTemplateGlobal(draft, 'TAG', { type: 'string', defaultValue: 'custom' });
  });
  const { saves, error } = await tryTemplateSave(template);
  assert.equal(saves.length, 1, `valid global defaults should save; error=${error}`);
  assert.deepEqual(
    saves[0].parameters.map((parameter) => [parameter.key, parameter.type, parameter.defaultValue]),
    [
      ['WEIGHT', 'number', '2.5'],
      ['FLAG', 'boolean', 'FALSE'],
      ['META', 'json', '[1,2,3]'],
      ['TAG', 'string', 'custom'],
    ],
  );
});

check('E10', 'TemplateEditor requires valid, unique, non-empty global parameter keys', async () => {
  const emptyKey = cloneTemplateWith((draft) => setTemplateGlobal(draft, 'WEIGHT', { key: '' }));
  const emptyResult = await tryTemplateSave(emptyKey);
  assert.equal(emptyResult.saves.length, 0);
  assert.ok(emptyResult.error.includes(t('templates.parameterKeyRequired')), emptyResult.error);

  const badKey = cloneTemplateWith((draft) => setTemplateGlobal(draft, 'TAG', { key: '1BAD' }));
  const badResult = await tryTemplateSave(badKey);
  assert.equal(badResult.saves.length, 0);
  assert.ok(badResult.error.includes(t('templates.parameterKeyInvalid')), badResult.error);

  const duplicateKey = cloneTemplateWith((draft) => {
    draft.parameters.push({ id: 'p-dup', key: 'WEIGHT', type: 'string', defaultValue: '', description: '' });
  });
  const duplicateResult = await tryTemplateSave(duplicateKey);
  assert.equal(duplicateResult.saves.length, 0);
  assert.ok(duplicateResult.error.includes(t('templates.parameterKeyDuplicate')), duplicateResult.error);
});

check('E11', 'TemplateEditor requires a name and at least one valid stage reference', async () => {
  const noName = cloneTemplateWith((template) => {
    template.name = '   ';
  });
  const noNameResult = await tryTemplateSave(noName);
  assert.equal(noNameResult.saves.length, 0);
  assert.ok(noNameResult.error.includes(t('templates.nameRequired')), noNameResult.error);

  const noStages = cloneTemplateWith((template) => {
    template.stages = [];
  });
  const noStagesResult = await tryTemplateSave(noStages);
  assert.equal(noStagesResult.saves.length, 0);
  assert.ok(noStagesResult.error.includes(t('templates.stageRequired')), noStagesResult.error);

  const missingStage = cloneTemplateWith((template) => {
    template.stages[2].stageId = 'stage-ghost';
  });
  const missingResult = await tryTemplateSave(missingStage);
  assert.equal(missingResult.saves.length, 0);
  assert.ok(missingResult.error.includes(t('templates.stageMissing')), missingResult.error);
});

check('E12', 'TemplateEditor binding selects update the draft and save the selected sources', async () => {
  const { app, saves } = mountTemplateEditor(templateFixture());
  const hintSelect = selectByAria(app, `hint · ${t('templates.bindingSource')}`);
  assert.ok(hintSelect, 'hint binding select missing');
  await app.change(hintSelect, { value: '' });
  const thresholdSelect = selectByAria(app, `THRESHOLD · ${t('templates.bindingSource')}`);
  assert.ok(thresholdSelect, 'THRESHOLD binding select missing');
  await app.change(thresholdSelect, { value: 'parameter:ts-clean:LIMIT' });
  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `updated bindings should save; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.equal(saved.stages[1].inputs.find((binding) => binding.name === 'hint').source, null);
  assert.deepEqual(saved.stages[1].parameters.find((binding) => binding.name === 'THRESHOLD').source, {
    kind: 'parameter',
    stageId: 'ts-clean',
    name: 'LIMIT',
  });
});

check('E13', 'TemplateEditor can add a global parameter and remove a stage, then save', async () => {
  const { app, saves } = mountTemplateEditor(templateFixture());
  await app.click(app.textButton(t('templates.addParameter')));
  let keyInputs = within(app, (node) => node.props?.['aria-label'] === t('templates.parameterKey'));
  assert.equal(keyInputs.length, 5, 'new global parameter row should appear');
  await app.change(keyInputs[4], { value: 'EXTRA' });
  const defaultInputs = within(app, (node) => node.props?.['aria-label'] === t('templates.parameterDefault'));
  assert.equal(defaultInputs.length, 5);
  await app.change(defaultInputs[4], { value: 'hello' });

  const removeButtons = within(
    app,
    (node) => node.tag === 'button' && node.props?.['aria-label'] === t('templates.removeStage'),
  );
  assert.equal(removeButtons.length, 3);
  await app.click(removeButtons[2]);
  assert.equal(app.byClass('th-stagebuilder-card').length, 2);
  await app.click(saveButton(app));

  assert.equal(saves.length, 1, `saving after add/remove should succeed; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.equal(saved.parameters.length, 5);
  const extra = saved.parameters.find((parameter) => parameter.key === 'EXTRA');
  assert.ok(extra, 'EXTRA global missing from saved template');
  assert.equal(extra.type, 'string');
  assert.equal(extra.defaultValue, 'hello');
  assert.deepEqual(saved.stages.map((entry) => entry.id), ['ts-clean', 'ts-score']);
});

check('E14', 'TemplateEditor adds a stage from the library menu, enforces required bindings, then saves', async () => {
  const { app, saves } = mountTemplateEditor(templateFixture());
  const removeButtons = within(
    app,
    (node) => node.tag === 'button' && node.props?.['aria-label'] === t('templates.removeStage'),
  );
  await app.click(removeButtons[2]);
  assert.equal(app.byClass('th-stagebuilder-card').length, 2);

  await app.click(app.textButton(t('templates.addStage')));
  const menu = app.byClass('th-stage-menu')[0];
  assert.ok(menu, 'stage menu did not open');
  const item = findWithin(
    menu,
    (node) => node.tag === 'button' && node.props.role === 'menuitem' && textOf(node).includes('Build report'),
  );
  assert.ok(item, 'Build report menu item missing');
  await app.click(item);
  assert.equal(app.byClass('th-stagebuilder-card').length, 3);

  await app.click(saveButton(app));
  assert.equal(saves.length, 0, 'newly added stage with unbound required input must block save');
  assert.ok(
    formErrorText(app).includes(t('templates.bindingRequired', { name: 'scores' })),
    `expected bindingRequired(scores), got: ${formErrorText(app)}`,
  );

  const scoresSelect = selectByAria(app, `scores · ${t('templates.bindingSource')}`);
  assert.ok(scoresSelect, 'scores binding select missing after adding stage');
  await app.change(scoresSelect, { value: 'output:ts-score:artifacts' });
  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `binding the added stage should save; error=${formErrorText(app)}`);
  const report = saves[0].stages.find((entry) => entry.stageId === 'stage-report');
  assert.ok(report, 'added report stage missing from saved template');
  assert.deepEqual(report.inputs.find((binding) => binding.name === 'scores').source, {
    kind: 'output',
    stageId: 'ts-score',
    name: 'artifacts',
  });
  assert.equal(report.parameters.find((binding) => binding.name === 'FORMAT').source, null);
});

check('E15', 'TemplateEditor rejects a binding whose source kind is not output/parameter/global', async () => {
  const template = cloneTemplateWith((draft) =>
    setTemplateBinding(draft, 'ts-score', 'parameters', 'THRESHOLD', {
      kind: 'bogus',
      stageId: 'ts-clean',
      name: 'LIMIT',
    }),
  );
  const { saves, error } = await tryTemplateSave(template);
  if (saves.length > 0) {
    const savedSource = saves[0].stages[1].parameters.find((binding) => binding.name === 'THRESHOLD').source;
    assert.equal(
      savedSource,
      null,
      `an unknown source kind must be rejected or cleared, not saved verbatim; got ${JSON.stringify(savedSource)}`,
    );
  } else {
    assert.ok(
      error.includes(t('templates.bindingInvalid', { name: 'THRESHOLD' })),
      `expected bindingInvalid(THRESHOLD), got: ${error}`,
    );
  }
});

// ---- F. task group parameter validation -----------------------------------

check('F1', 'TaskEditor saves control + treatment groups with group parameters and stageConfig snapshots', async () => {
  const task = taskFixture();
  const { app, saves } = mountTaskEditor(task);
  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `valid task should save; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.equal(saved.id, 'task-eval');
  assert.equal(saved.name, 'Query scoring A/B');
  assert.equal(saved.description, task.description);
  assert.equal(saved.cwd, '');
  assert.equal(saved.createdAt, task.createdAt);
  assert.ok(saved.updatedAt >= BASE_TIME);
  assert.deepEqual(
    saved.groups.map((group) => [group.role, group.name, group.id, group.templateId]),
    [
      ['control', 'Control', 'group-control', 'tpl-eval'],
      ['treatment', 'Treatment A', 'group-treatment', 'tpl-eval'],
    ],
  );
  assert.equal(saved.groups.filter((group) => group.role === 'control').length, 1);
  assert.deepEqual(saved.groups[0].parameters, DEFAULT_GROUP_PARAMETERS);
  assert.deepEqual(saved.groups[1].parameters, [
    { key: 'WEIGHT', value: '2.5' },
    { key: 'FLAG', value: 'true' },
    { key: 'META', value: '{"style":"detailed"}' },
    { key: 'TAG', value: 'treatment-a' },
  ]);
  const expectedCommands = stageFixtures().map((stage) => stage.command);
  for (const group of saved.groups) {
    assert.equal(group.stageConfigs.length, 3);
    assert.deepEqual(group.stageConfigs.map((stage) => stage.stageId), ['ts-clean', 'ts-score', 'ts-report']);
    assert.deepEqual(group.stageConfigs.map((stage) => stage.command), expectedCommands);
    assert.deepEqual(group.stageConfigs.map((stage) => stage.libraryStageId), ['stage-clean', 'stage-score', 'stage-report']);
    const score = group.stageConfigs[1];
    assert.deepEqual(score.inputs.find((binding) => binding.name === 'payload').source, {
      kind: 'output',
      stageId: 'ts-clean',
      name: 'normalized',
    });
    assert.deepEqual(score.inputs.find((binding) => binding.name === 'hint').source, {
      kind: 'parameter',
      stageId: 'ts-clean',
      name: 'LIMIT',
    });
    assert.deepEqual(score.parameters.find((binding) => binding.name === 'THRESHOLD').source, {
      kind: 'global',
      name: 'WEIGHT',
    });
    assert.deepEqual(score.parameters.find((binding) => binding.name === 'dry_run').source, {
      kind: 'global',
      name: 'FLAG',
    });
    assert.equal(group.stageConfigs[0].outputs.length, 1);
    assert.equal(score.outputs.length, 2);
  }
});

check('F2', 'TaskEditor blocks an invalid number value for a typed global group parameter', async () => {
  const task = cloneTaskWith((draft) => setTaskParameter(draft, 'group-treatment', 'WEIGHT', '2.5x'));
  const { saves, error } = await tryTaskSave(task);
  assert.equal(saves.length, 0, 'non-numeric WEIGHT must block task save');
  const expected = t('tasks.parameterTypeInvalid', { key: 'WEIGHT', type: t('stages.typeNumber') });
  assert.ok(error.includes(expected), `expected ${JSON.stringify(expected)}, got: ${error}`);
  assert.ok(error.includes('WEIGHT'), 'error should name the offending parameter');
});

check('F3', 'TaskEditor blocks invalid boolean and json group parameter values', async () => {
  const cases = [
    { key: 'FLAG', value: 'maybe', type: 'boolean' },
    { key: 'META', value: '{oops', type: 'json' },
  ];
  for (const testCase of cases) {
    const task = cloneTaskWith((draft) => setTaskParameter(draft, 'group-control', testCase.key, testCase.value));
    const { saves, error } = await tryTaskSave(task);
    assert.equal(saves.length, 0, `${testCase.key}=${JSON.stringify(testCase.value)} must block save`);
    const expected = t('tasks.parameterTypeInvalid', {
      key: testCase.key,
      type: t(typeKey(testCase.type)),
    });
    assert.ok(error.includes(expected), `expected ${JSON.stringify(expected)}, got: ${error}`);
  }
});

check('F4', 'TaskEditor accepts valid typed group parameter overrides and preserves them on save', async () => {
  const task = cloneTaskWith((draft) => {
    setTaskParameter(draft, 'group-control', 'WEIGHT', '3.5');
    setTaskParameter(draft, 'group-control', 'FLAG', '0');
    setTaskParameter(draft, 'group-control', 'META', '{"seed":7}');
    setTaskParameter(draft, 'group-control', 'TAG', '');
    setTaskParameter(draft, 'group-treatment', 'WEIGHT', '4');
  });
  const { saves, error } = await tryTaskSave(task);
  assert.equal(saves.length, 1, `valid typed overrides should save; error=${error}`);
  assert.deepEqual(saves[0].groups[0].parameters, [
    { key: 'WEIGHT', value: '3.5' },
    { key: 'FLAG', value: '0' },
    { key: 'META', value: '{"seed":7}' },
    { key: 'TAG', value: '' },
  ]);
  assert.equal(saves[0].groups[1].parameters.find((parameter) => parameter.key === 'WEIGHT').value, '4');
});

check('F5', 'TaskEditor requires exactly one control group', async () => {
  const twoControls = cloneTaskWith((draft) => {
    draft.groups[1].role = 'control';
  });
  const twoResult = await tryTaskSave(twoControls);
  assert.equal(twoResult.saves.length, 0, 'two control groups must block save');
  assert.ok(twoResult.error.includes(t('tasks.groupsHint')), twoResult.error);

  const zeroControls = cloneTaskWith((draft) => {
    draft.groups[0].role = 'treatment';
  });
  const zeroResult = await tryTaskSave(zeroControls);
  assert.equal(zeroResult.saves.length, 0, 'zero control groups must block save');
  assert.ok(zeroResult.error.includes(t('tasks.groupsHint')), zeroResult.error);
});

check('F6', 'TaskEditor requires a name, a template, stage configs and non-empty stage commands', async () => {
  const noName = cloneTaskWith((draft) => {
    draft.name = '   ';
  });
  const noNameResult = await tryTaskSave(noName);
  assert.equal(noNameResult.saves.length, 0);
  assert.ok(noNameResult.error.includes(t('tasks.nameRequired')), noNameResult.error);

  const noTemplate = cloneTaskWith((draft) => {
    draft.groups[0].templateId = '';
    draft.groups[0].stageConfigs = [];
  });
  const noTemplateResult = await tryTaskSave(noTemplate);
  assert.equal(noTemplateResult.saves.length, 0);
  assert.ok(noTemplateResult.error.includes(t('tasks.templateRequired')), noTemplateResult.error);
  assert.ok(noTemplateResult.error.includes(t('tasks.stageRequired')), noTemplateResult.error);

  const emptyCommand = cloneTaskWith((draft) => {
    draft.groups[0].stageConfigs[0].command = '   ';
  });
  const emptyCommandResult = await tryTaskSave(emptyCommand);
  assert.equal(emptyCommandResult.saves.length, 0);
  assert.ok(emptyCommandResult.error.includes(t('tasks.stageCommandRequired')), emptyCommandResult.error);
});

check('F7', 'TaskEditor creates a new two-group task from templates, defaulting group parameters', async () => {
  const { app, saves } = mountTaskEditor(null);
  assert.equal(app.byClass('th-group').length, 1);
  assert.equal(app.byClass('th-group-control').length, 1);
  assert.ok(app.text().includes(t('tasks.noStageConfig')));

  await app.change(app.byPlaceholder(t('tasks.namePlaceholder')), { value: 'New smoke task' });
  const controlGroup = app.byClass('th-group-control')[0];
  const controlSelect = findWithin(controlGroup, (node) => node.tag === 'select');
  assert.ok(controlSelect, 'control template select missing');
  assert.equal(controlSelect.props.value, '');
  await app.change(controlSelect, { value: 'tpl-eval' });
  assert.equal(app.byClass('th-stagecfg-command').length, 3);
  assert.ok(app.text().includes('Dataset: Query eval set (from template)'));

  await app.click(app.textButton(t('tasks.addTreatment')));
  assert.equal(app.byClass('th-group').length, 2);
  const treatmentGroup = app.byClass('th-group-treatment')[0];
  assert.ok(treatmentGroup, 'treatment group was not added');
  assert.deepEqual(
    within(app, (node) => node.props?.['aria-label'] === t('tasks.groupName')).map((node) => node.props.value),
    ['Control group', 'Treatment 1'],
  );
  const treatmentSelect = findWithin(treatmentGroup, (node) => node.tag === 'select');
  assert.ok(treatmentSelect, 'treatment template select missing');
  assert.equal(treatmentSelect.props.value, '');
  await app.change(treatmentSelect, { value: 'tpl-eval' });
  assert.equal(app.byClass('th-stagecfg-command').length, 6);

  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `new task should save; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.match(saved.id, /^task-/);
  assert.equal(saved.name, 'New smoke task');
  assert.deepEqual(saved.groups.map((group) => group.role), ['control', 'treatment']);
  assert.deepEqual(saved.groups.map((group) => group.templateId), ['tpl-eval', 'tpl-eval']);
  assert.deepEqual(saved.groups.map((group) => group.name), ['Control group', 'Treatment 1']);
  const expectedDefaults = [
    { key: 'WEIGHT', value: '1.25' },
    { key: 'FLAG', value: 'true' },
    { key: 'META', value: '{"style":"summary"}' },
    { key: 'TAG', value: 'smoke' },
  ];
  for (const group of saved.groups) {
    assert.deepEqual(group.parameters, expectedDefaults);
    assert.equal(group.stageConfigs.length, 3);
    assert.deepEqual(group.stageConfigs.map((stage) => stage.stageId), ['ts-clean', 'ts-score', 'ts-report']);
    assert.ok(group.stageConfigs.every((stage) => stage.command.trim() !== ''));
  }
});

// ---- G. card actions, dialogs & folders -----------------------------------

function stagesPageProps(data, calls) {
  return {
    data,
    t,
    query: '',
    setQuery() {},
    onNew() {},
    onPreview: (stage) => calls.preview.push(stage.id),
    onEdit: (stage) => calls.edit.push(stage.id),
    onDelete: (stage) => calls.remove.push(stage.id),
    onOpenFolder: (id) => calls.folder.push(id),
    usage: () => 0,
  };
}

function templatesPageProps(data, calls) {
  return {
    data,
    t,
    query: '',
    setQuery() {},
    onNew() {},
    onPreview: (template) => calls.preview.push(template.id),
    onEdit: (template) => calls.edit.push(template.id),
    onDelete: (template) => calls.remove.push(template.id),
    onOpenFolder: (id) => calls.folder.push(id),
    usage: () => 0,
  };
}

check('G1', 'StagesPage edit icon and footer edit do not trigger the card preview', async () => {
  const calls = { preview: [], edit: [], folder: [], remove: [] };
  const app = mountApp(TEST.StagesPage, stagesPageProps(makeState(), calls));
  const findCard = () => app.byClass('th-stage-card').find((card) => textOf(card).includes('Score responses'));

  await app.click(findCard());
  assert.deepEqual(calls.preview, ['stage-score'], 'clicking the card body should open the preview');
  assert.deepEqual(calls.edit, []);

  await app.click(buttonByIcon(findCard(), t('common.edit')));
  assert.deepEqual(calls.edit, ['stage-score'], 'edit icon should call onEdit');
  assert.deepEqual(calls.preview, ['stage-score'], 'edit icon must not bubble to the card preview');

  const footer = findWithin(findCard(), (node) => hasClass(node, 'th-card-foot'));
  assert.ok(footer, 'card footer missing');
  await app.click(buttonByText(footer, t('common.edit')));
  assert.deepEqual(calls.edit, ['stage-score', 'stage-score'], 'footer edit should call onEdit');
  assert.deepEqual(calls.preview, ['stage-score'], 'footer edit must not bubble to the card preview');
});

check('G2', 'StagesPage folder, preview and delete actions call their handler without opening preview', async () => {
  const calls = { preview: [], edit: [], folder: [], remove: [] };
  const app = mountApp(TEST.StagesPage, stagesPageProps(makeState(), calls));
  const findCard = () => app.byClass('th-stage-card').find((card) => textOf(card).includes('Score responses'));

  await app.click(buttonByIcon(findCard(), t('stages.openFolder')));
  assert.deepEqual(calls.folder, ['stage-score']);
  assert.deepEqual(calls.preview, [], 'folder button must not open the preview');

  await app.click(buttonByText(findCard(), t('common.preview')));
  assert.deepEqual(calls.preview, ['stage-score']);
  assert.deepEqual(calls.folder, ['stage-score']);

  await app.click(buttonByIcon(findCard(), t('common.delete')));
  assert.deepEqual(calls.remove, ['stage-score']);
  assert.deepEqual(calls.preview, ['stage-score'], 'delete button must not open the preview');
});

check('G3', 'TemplatesPage card edit/folder/delete actions do not stack the preview', async () => {
  const calls = { preview: [], edit: [], folder: [], remove: [] };
  const app = mountApp(TEST.TemplatesPage, templatesPageProps(makeState(), calls));
  const findCard = () => app.byClass('th-template-card')[0];

  await app.click(findCard());
  assert.deepEqual(calls.preview, ['tpl-eval']);
  await app.click(buttonByIcon(findCard(), t('common.edit')));
  assert.deepEqual(calls.edit, ['tpl-eval']);
  assert.deepEqual(calls.preview, ['tpl-eval']);
  await app.click(buttonByIcon(findCard(), t('templates.openFolder')));
  assert.deepEqual(calls.folder, ['tpl-eval']);
  await app.click(buttonByIcon(findCard(), t('common.delete')));
  assert.deepEqual(calls.remove, ['tpl-eval']);
  assert.deepEqual(calls.preview, ['tpl-eval'], 'card action buttons must not re-open the preview');
});

function tasksPageProps(data, calls) {
  return {
    data,
    t,
    query: '',
    setQuery() {},
    filter: 'all',
    setFilter() {},
    onNew() {},
    onOpen: (task) => calls.open.push(task.id),
    onEdit: (task) => calls.edit.push(task.id),
    onDelete: (task) => calls.remove.push(task.id),
    onRun: (task) => calls.run.push(task.id),
    onStop: (task, run) => calls.stop.push([task.id, run.id]),
    onOpenFolder: (runId) => calls.folder.push(runId),
    busyTaskId: null,
    stoppingRunId: null,
  };
}

check('G4', 'TasksPage action buttons call their handlers without opening the task detail', async () => {
  const calls = { open: [], edit: [], remove: [], run: [], stop: [], folder: [] };
  const app = mountApp(TEST.TasksPage, tasksPageProps(makeState(), calls));
  const findCard = () => app.byClass('th-taskcard')[0];

  await app.click(buttonByIcon(findCard(), t('common.edit')));
  assert.deepEqual(calls.edit, ['task-eval']);
  assert.deepEqual(calls.open, []);
  await app.click(buttonByIcon(findCard(), t('tasks.openTaskFolder')));
  assert.deepEqual(calls.folder, ['run-eval-001']);
  assert.deepEqual(calls.open, []);
  await app.click(buttonByText(findCard(), t('common.run')));
  assert.deepEqual(calls.run, ['task-eval']);
  assert.deepEqual(calls.open, []);
  await app.click(buttonByIcon(findCard(), t('common.delete')));
  assert.deepEqual(calls.remove, ['task-eval']);
  assert.deepEqual(calls.open, []);

  await app.click(buttonByText(findCard(), t('tasks.detail')));
  assert.deepEqual(calls.open, ['task-eval']);
  await app.click(findCard());
  assert.deepEqual(calls.open, ['task-eval', 'task-eval'], 'card body opens the task detail');
});

check('G5', 'TasksPage running run exposes Stop run, which calls onStop without opening detail', async () => {
  const data = makeState({ runs: [runningRunFixture()] });
  const calls = { open: [], edit: [], remove: [], run: [], stop: [], folder: [] };
  const app = mountApp(TEST.TasksPage, tasksPageProps(data, calls));
  const card = app.byClass('th-taskcard')[0];
  assert.equal(within(card, (node) => hasClass(node, 'th-badge-running')).length, 1);
  assert.ok(buttonByText(card, t('tasks.runAgain')));
  const stop = buttonByText(card, t('tasks.stop'));
  assert.ok(stop, 'Stop run button missing');
  await app.click(stop);
  assert.deepEqual(calls.stop, [['task-eval', 'run-eval-001']]);
  assert.deepEqual(calls.open, [], 'stop button must not open the task detail');
});

check('G6', 'TechHubPage: stage edit opens only the editor, preview→edit never stacks, Escape closes', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  await app.click(app.tab(t('tab.stages')));
  const findCard = () => app.byClass('th-stage-card').find((card) => textOf(card).includes('Score responses'));

  // Edit icon from the card: editor only, no preview behind it.
  await app.click(buttonByIcon(findCard(), t('common.edit')));
  assert.equal(app.modals().length, 1, 'exactly one dialog should be open');
  assert.equal(app.modalTitle(), t('stages.editTitle'));
  assert.equal(app.byClass('th-preview-detail').length, 0, 'preview must not render behind the editor');
  assert.equal(app.byClass('th-form').length, 1);
  assert.equal(app.byClass('th-preview-stage').length, 0);

  // Escape closes the modal via the window keydown listener.
  await pressEscape(app, env);
  assert.equal(app.modals().length, 0, 'Escape should close the editor');
  assert.equal((env.listeners.get('keydown') || []).length, 0, 'keydown listener should be cleaned up');

  // Clicking the card opens the preview.
  await app.click(findCard());
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Score responses');
  assert.equal(app.byClass('th-preview-detail').length, 1);
  assert.equal(app.byClass('th-form').length, 0);

  // Editing from the preview replaces it with the editor (still one modal).
  const editFromPreview = buttonByText(app.modal(), t('common.edit'));
  assert.ok(editFromPreview, 'preview edit button missing');
  await app.click(editFromPreview);
  assert.equal(app.modals().length, 1, 'preview must be replaced, not stacked');
  assert.equal(app.modalTitle(), t('stages.editTitle'));
  assert.equal(app.byClass('th-preview-detail').length, 0);
  assert.equal(app.byClass('th-form').length, 1);

  await pressEscape(app, env);
  assert.equal(app.modals().length, 0);
  assert.equal((env.listeners.get('keydown') || []).length, 0);
});

check('G7', 'TechHubPage: stage folder button posts open-folder with libraryStageId and shows a toast', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  await app.click(app.tab(t('tab.stages')));
  const card = app.byClass('th-stage-card').find((node) => textOf(node).includes('Clean and normalize'));
  await app.click(buttonByIcon(card, t('stages.openFolder')));
  const request = onlyRequest(env.api, 'POST', `${API_BASE}/open-folder`);
  assert.deepEqual(parsedBody(request), { libraryStageId: 'stage-clean' });
  assert.equal(app.modals().length, 0, 'folder action must not open preview or editor');
  assert.equal(app.byClass('th-stage-card').length, 3);
  assert.ok(app.text().includes(t('stages.folderOpened')));
});

check('G8', 'TechHubPage: deleting a stage asks for confirmation, cancels cleanly, then saves sanitised state', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  await app.click(app.tab(t('tab.stages')));
  const findCard = () => app.byClass('th-stage-card').find((node) => textOf(node).includes('Score responses'));

  await app.click(buttonByIcon(findCard(), t('common.delete')));
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), t('stages.deleteTitle'));
  assert.ok(app.text().includes(t('stages.deleteUsedBody', { n: 1 })));

  await app.click(buttonByText(app.modal(), t('common.cancel')));
  assert.equal(app.modals().length, 0);
  assert.equal(env.api.requestsFor('PUT', `${API_BASE}/state`).length, 0, 'cancel must not save');

  await app.click(buttonByIcon(findCard(), t('common.delete')));
  const confirm = buttonByText(app.modal(), t('confirm.delete'));
  assert.ok(confirm, 'confirm delete button missing');
  await app.click(confirm);

  const put = onlyRequest(env.api, 'PUT', `${API_BASE}/state`);
  const body = parsedBody(put);
  assert.deepEqual(body.stages.map((stage) => stage.id), ['stage-clean', 'stage-report']);
  assert.deepEqual(body.templates[0].stages.map((entry) => entry.stageId), ['stage-clean', 'stage-report']);
  assert.deepEqual(body.datasets.map((dataset) => dataset.id), ['ds-queries', 'ds-labels']);
  assert.equal(body.tasks.length, 1, 'tasks keep their stage snapshot');
  assert.equal(app.modals().length, 0, 'dialog should close after a successful delete');
  assert.equal(app.byClass('th-stage-card').length, 2, 'deleted stage card should disappear');
  assert.ok(app.text().includes(t('stages.deleted')));
});

check('G9', 'TechHubPage: template and dataset folder buttons post their ids to open-folder', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();

  await app.click(app.tab(t('tab.templates')));
  const templateCard = app.byClass('th-template-card')[0];
  await app.click(buttonByIcon(templateCard, t('templates.openFolder')));
  let request = onlyRequest(env.api, 'POST', `${API_BASE}/open-folder`);
  assert.deepEqual(parsedBody(request), { templateId: 'tpl-eval' });
  assert.equal(app.modals().length, 0);

  await app.click(app.tab(t('tab.datasets')));
  const datasetCard = app.byClass('th-dataset-card').find((node) => textOf(node).includes('Query eval set'));
  await app.click(buttonByIcon(datasetCard, t('datasets.openFolder')));
  const requests = env.api.requestsFor('POST', `${API_BASE}/open-folder`);
  assert.equal(requests.length, 2);
  assert.deepEqual(parsedBody(requests[1]), { datasetId: 'ds-queries' });
  assert.equal(app.modals().length, 0);
  assert.ok(app.text().includes(t('datasets.folderOpened')));
});

check('G10', 'Escape closes only the topmost dialog when a confirmation sits over task detail', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  await app.click(app.byClass('th-taskcard')[0]);
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Query scoring A/B');
  await app.click(buttonByText(app.modal(), t('common.delete')));
  assert.equal(app.modals().length, 2, 'task detail and its delete confirmation should both be open');
  assert.deepEqual(
    app.modals().map((modal) => textOf(findWithin(modal, (node) => node.tag === 'h2'))),
    ['Query scoring A/B', t('tasks.deleteTitle')],
  );
  await pressEscape(app, env);
  const remainingTitles = app.modals().map((modal) => textOf(findWithin(modal, (node) => node.tag === 'h2')));
  assert.deepEqual(
    remainingTitles,
    ['Query scoring A/B'],
    `after Escape the remaining dialogs should be the task detail only; got ${JSON.stringify(remainingTitles)}`,
  );
  assert.equal(app.byClass('th-confirm-note').length, 0, 'the confirm dialog should be the dialog that closed');
});

check('G11', 'Escape from a stage log opened inside task detail closes only the log dialog', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  await app.click(app.byClass('th-taskcard')[0]);
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Query scoring A/B');

  const controlGroup = app.byClass('th-rungroup').find((node) => textOf(node).includes('Control'));
  assert.ok(controlGroup, 'control run group missing');
  await app.click(findWithin(controlGroup, (node) => node.tag === 'button' && hasClass(node, 'th-rungroup-head')));
  const cleanRow = app.byClass('th-runstage').find((row) => textOf(row).includes('Clean and normalize'));
  assert.ok(cleanRow, 'clean stage row missing inside task detail');
  await app.click(buttonByText(cleanRow, t('run.log')));
  assert.equal(app.modals().length, 2, 'task detail + stage log should both be open');
  assert.deepEqual(
    app.modals().map((modal) => textOf(findWithin(modal, (node) => node.tag === 'h2'))),
    ['Query scoring A/B', 'Clean and normalize'],
  );

  await pressEscape(app, env);
  const remainingTitles = app.modals().map((modal) => textOf(findWithin(modal, (node) => node.tag === 'h2')));
  assert.deepEqual(
    remainingTitles,
    ['Query scoring A/B'],
    `after Escape the stage log should close and the task detail should stay; got ${JSON.stringify(remainingTitles)}`,
  );
});

// ---- H. markdown renderer safety ------------------------------------------

check('H1', 'MarkdownView never renders javascript:/vbscript:/data:/file:/ftp: targets as href', async () => {
  const cases = [
    ['lowercase javascript', '[click](javascript:alert(1))'],
    ['mixed-case javascript', '[click](JaVaScRiPt:alert(1))'],
    ['padded javascript', '[click](  javascript:alert(1))'],
    ['entity-ish javascript', '[click](javascript&#58;alert(1))'],
    ['vbscript', '[click](vbscript:msgbox(1))'],
    ['data url with markup', '[click](data:text/html,<script>alert(1)</script>)'],
    ['file url', '[click](file:///etc/passwd)'],
    ['ftp url', '[click](ftp://example.com/x)'],
    ['formatted label on javascript', '[**click**](javascript:alert(1))'],
  ];
  for (const [label, markdown] of cases) {
    const app = mountApp(TEST.MarkdownView, { markdown });
    assert.equal(app.byTag('a').length, 0, `${label}: unsafe target must not produce an anchor`);
    const html = app.html();
    assert.ok(!/\shref\s*=/i.test(html), `${label}: HTML must not contain an href attribute`);
    assert.ok(!/javascript:|vbscript:|file:|ftp:/i.test(html), `${label}: unsafe scheme leaked into HTML`);
    assert.ok(app.text().includes('click'), `${label}: link label should remain as visible text`);
  }
});

check('H2', 'MarkdownView still renders safe absolute, mailto, anchor and relative links with noreferrer', async () => {
  const cases = [
    ['https://example.com/docs', 'https://example.com/docs'],
    ['http://example.com/a?b=1#c', 'http://example.com/a?b=1#c'],
    ['mailto:smoke@example.com', 'mailto:smoke@example.com'],
    ['#links', '#links'],
    ['/docs/guide', '/docs/guide'],
    ['./guide.md', './guide.md'],
    ['../up.md', '../up.md'],
  ];
  for (const [href, expected] of cases) {
    const app = mountApp(TEST.MarkdownView, { markdown: `[go](${href})` });
    const anchors = app.byTag('a');
    assert.equal(anchors.length, 1, `${href} should render an anchor`);
    assert.equal(anchors[0].props.href, expected);
    assert.equal(anchors[0].props.target, '_blank');
    assert.equal(anchors[0].props.rel, 'noreferrer');
    assert.equal(textOf(anchors[0]), 'go');
  }
});

check('H3', 'DocsPage renders the markdown guide and drops dangerous links while keeping safe ones', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.DocsPage, { t, pushToast() {} });
  await app.settle();
  assert.equal(env.api.requestsFor('GET', `${API_BASE}/guide`).length, 1);
  const anchors = app.byTag('a');
  assert.deepEqual(
    anchors.map((anchor) => anchor.props.href),
    ['https://example.com/docs', './guide.md', '#links'],
  );
  for (const anchor of anchors) {
    assert.equal(anchor.props.target, '_blank');
    assert.equal(anchor.props.rel, 'noreferrer');
  }
  const text = app.text();
  for (const snippet of [
    'TechHub smoke guide',
    'Welcome to TechHub',
    'Dangerous',
    'Mixed case',
    'Data URL',
    'Create a dataset',
    'Identifier',
    'console.log(\'techhub\');',
    'Tip: prefer @@name@@ placeholders for stage ports.',
  ]) {
    assert.ok(text.includes(snippet), `docs text missing ${JSON.stringify(snippet)}`);
  }
  const markdownNodes = app.byClass('th-markdown');
  assert.equal(markdownNodes.length, 1, 'DocsPage should render one markdown view');
  const markdown = markdownNodes[0];
  assert.equal(within(markdown, (node) => node.tag === 'h1').length, 1);
  assert.ok(within(markdown, (node) => node.tag === 'h2').length >= 2);
  assert.equal(within(markdown, (node) => node.tag === 'ul').length, 1);
  assert.equal(within(markdown, (node) => node.tag === 'ol').length, 1);
  assert.equal(within(markdown, (node) => node.tag === 'table').length, 1);
  assert.equal(within(markdown, (node) => node.tag === 'pre').length, 1);
  assert.equal(within(markdown, (node) => node.tag === 'blockquote').length, 1);
  assert.equal(app.byTag('script').length, 0, 'raw <script> must not become a DOM node');
  assert.equal(app.byTag('img').length, 0, 'raw <img> must not become a DOM node');
  const html = app.html();
  assert.ok(!html.includes('<script'), 'script tag must be escaped');
  assert.ok(!/<a\b[^>]*\shref\s*=\s*["']?\s*javascript:/i.test(html));
});

check('H4', 'MarkdownView renders headings, emphasis, lists, tables, quotes, code fences and rules', async () => {
  const markdown = [
    '# Heading 1',
    '',
    '## Heading 2',
    '',
    'Paragraph with **bold**, *em*, _em2_, `inline code`, and [a link](https://example.com).',
    '',
    '- item one',
    '- item two',
    '',
    '1. first',
    '2. second',
    '',
    '> quoted **text**',
    '',
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '```js',
    'const x = 1;',
    '```',
    '',
    '---',
  ].join('\n');
  const app = mountApp(TEST.MarkdownView, { markdown });
  assert.equal(app.byTag('h1').length, 1);
  assert.equal(textOf(app.byTag('h1')[0]), 'Heading 1');
  assert.equal(app.byTag('h2').length, 1);
  assert.equal(textOf(app.byTag('h2')[0]), 'Heading 2');
  assert.ok(app.byTag('strong').length >= 2, 'bold + bold inside quote');
  assert.ok(app.byTag('em').length >= 2, 'em + _em2_');
  assert.ok(app.byTag('code').length >= 2, 'inline code + code fence');
  assert.equal(app.byTag('ul').length, 1);
  assert.equal(app.byTag('ul')[0].children.length, 2);
  assert.equal(app.byTag('ol').length, 1);
  assert.equal(app.byTag('ol')[0].children.length, 2);
  assert.equal(app.byTag('blockquote').length, 1);
  assert.equal(app.byTag('table').length, 1);
  assert.equal(app.byTag('th').length, 2);
  assert.equal(app.byTag('td').length, 2);
  assert.equal(app.byTag('pre').length, 1);
  const codeBlock = app.byTag('pre')[0].children[0];
  assert.equal(codeBlock.props.className, 'language-js');
  assert.equal(textOf(codeBlock), 'const x = 1;');
  assert.equal(app.byTag('hr').length, 1);
  const link = app.byTag('a')[0];
  assert.equal(link.props.href, 'https://example.com');
  assert.equal(textOf(link), 'a link');
  assert.ok(app.text().includes('Paragraph with bold, em, em2, inline code, and a link.'));
});

check('H5', 'raw HTML in markdown is escaped as text and never becomes live markup', async () => {
  const markdown = [
    'Literal <script>alert("x")</script> text',
    '',
    '<img src=x onerror=alert(1)>',
    '',
    '<a href="javascript:alert(1)">raw anchor</a>',
    '',
    '[link](javascript:alert(1))',
  ].join('\n');
  const app = mountApp(TEST.MarkdownView, { markdown });
  assert.equal(app.byTag('script').length, 0);
  assert.equal(app.byTag('img').length, 0);
  assert.equal(app.byTag('a').length, 0);
  const html = app.html();
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('<img'));
  assert.ok(!/<[a-z][^>]*\sonerror\s*=/i.test(html), 'inline event handler leaked into an HTML tag');
  assert.ok(!/<a\b[^>]*\shref\s*=\s*["']?\s*javascript:/i.test(html));
  assert.ok(html.includes('&lt;script&gt;alert("x")&lt;/script&gt;'), 'script source should be escaped as text');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'img source should be escaped as text');
  const text = app.text();
  assert.ok(text.includes('<script>alert("x")</script>'), 'raw script text should remain visible as text');
  assert.ok(text.includes('<img src=x onerror=alert(1)>'));
  assert.ok(text.includes('link'));
});

check('H6', 'safeMarkdownHref allows only the documented href prefixes', async () => {
  const safe = TEST.safeMarkdownHref;
  for (const href of [
    'https://example.com',
    'http://example.com/a',
    'mailto:smoke@example.com',
    '#anchor',
    '/docs',
    './docs',
    '../docs',
  ]) {
    assert.equal(safe(href), href, `${href} should be allowed`);
  }
  assert.equal(safe('  https://example.com  '), 'https://example.com');
  for (const href of [
    '',
    '   ',
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,x',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'ftp://example.com/x',
    'javascript&#58;alert(1)',
  ]) {
    assert.equal(safe(href), null, `${JSON.stringify(href)} must be rejected`);
  }
});

// ---- I. dataset editor & parsing ------------------------------------------

check('I1', 'parseJsonl / parseDatasetText parse JSONL rows, columns, limits and errors', async () => {
  const parsed = TEST.parseJsonl('{"a":1,"b":"x"}\n{"b":"y","c":true}\n\n', 10);
  assert.deepEqual(parsed.columns, ['a', 'b', 'c']);
  assert.equal(parsed.rowCount, 2);
  assert.deepEqual(parsed.rows, [
    { a: 1, b: 'x' },
    { b: 'y', c: true },
  ]);
  const limited = TEST.parseJsonl('{"a":1}\n{"a":2}\n{"a":3}\n', 2);
  assert.equal(limited.rowCount, 3);
  assert.equal(limited.rows.length, 2);

  const viaText = TEST.parseDatasetText('\ufeff{"a":1}\n{"a":2}\n', 'jsonl', 10);
  assert.equal(viaText.error, null);
  assert.deepEqual(viaText.columns, ['a']);
  assert.equal(viaText.rowCount, 2);
  assert.deepEqual(TEST.parseDatasetText('   ', 'jsonl'), { columns: [], rows: [], rowCount: 0, error: null });

  const invalid = TEST.parseDatasetText('{"a":1}\nnot-json\n', 'jsonl', 10);
  assert.equal(invalid.rowCount, 0);
  assert.equal(typeof invalid.error, 'string');
  assert.ok(invalid.error.length > 0);
  const nonObject = TEST.parseDatasetText('[1,2]\n', 'jsonl', 10);
  assert.ok(nonObject.error, 'a JSON array line must be rejected');
  assert.throws(() => TEST.parseJsonl('{"a":1}\nnot-json\n', 10));
  assert.throws(() => TEST.parseJsonl('"text"\n', 10));
  assert.throws(() => TEST.parseJsonl('null\n', 10));
});

check('I2', 'parseCsv / parseDatasetText parse quoted CSV, headers, limits and empty input', async () => {
  const parsed = TEST.parseCsv('name,note\r\n"A, B","say ""hi"""\r\n\r\nC,ok\r\n', 10);
  assert.deepEqual(parsed.columns, ['name', 'note']);
  assert.equal(parsed.rowCount, 2);
  assert.deepEqual(parsed.rows, [
    { name: 'A, B', note: 'say "hi"' },
    { name: 'C', note: 'ok' },
  ]);

  const fallbackHeader = TEST.parseCsv('a,,c\n1,2,3\n', 10);
  assert.deepEqual(fallbackHeader.columns, ['a', 'Column 2', 'c']);
  assert.deepEqual(fallbackHeader.rows, [{ a: '1', 'Column 2': '2', c: '3' }]);

  const limited = TEST.parseCsv('a\n1\n2\n3\n', 1);
  assert.equal(limited.rowCount, 3);
  assert.equal(limited.rows.length, 1);
  assert.deepEqual(limited.columns, ['a']);
  assert.throws(() => TEST.parseCsv('', 10));

  const viaText = TEST.parseDatasetText('a,b\n1,2\n', 'csv', 10);
  assert.equal(viaText.error, null);
  assert.deepEqual(viaText.columns, ['a', 'b']);
  assert.equal(viaText.rowCount, 1);
});

check('I3', 'detectDatasetFormat prefers JSON content, then extensions, then CSV/JSONL probing', async () => {
  const detect = TEST.detectDatasetFormat;
  assert.equal(detect('{"a":1}\n', '', 'jsonl'), 'jsonl');
  assert.equal(detect('{"a":1}\n', 'data.csv', 'jsonl'), 'jsonl', 'JSON content should win over a .csv extension');
  assert.equal(detect('a,b\n1,2\n', '', 'jsonl'), 'csv');
  assert.equal(detect('a,b\n1,2\n', 'data.csv', 'jsonl'), 'csv');
  assert.equal(detect('a,b\n1,2\n', 'data.txt', 'csv'), 'csv');
  assert.equal(detect('hello\nworld\n', '', 'jsonl'), 'csv', 'single-column CSV should still be detected');
  assert.equal(detect('\ufeff{"a":1}\n', 'data.csv', 'jsonl'), 'jsonl', 'BOM-prefixed JSONL should be detected');
  assert.equal(detect('', 'data.csv', 'jsonl'), 'csv');
  assert.equal(detect('', 'data.jsonl', 'csv'), 'jsonl');
  assert.equal(detect('', '', 'csv'), 'csv');
  assert.equal(detect('', '', 'jsonl'), 'jsonl');
  assert.equal(detect('just some words', '', 'jsonl'), 'jsonl', 'ambiguous text falls back to the fallback');
  assert.equal(detect('just some words', '', 'csv'), 'csv');
});

check('I4', 'DatasetEditor renders and saves an existing CSV dataset with detected format and parsed preview', async () => {
  const dataset = csvDatasetFixture();
  const saves = [];
  const app = mountApp(TEST.DatasetEditor, {
    initial: dataset,
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => saves.push(saved),
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), t('datasets.editTitle'));
  const detected = app.byClass('th-detected-format')[0];
  assert.ok(detected, 'detected format block missing');
  assert.ok(textOf(detected).includes(t('datasets.csv')));
  assert.equal(app.byTag('textarea')[0].props.value, dataset.raw);
  assert.equal(app.byClass('th-table').length, 1);
  const cells = app.byTag('td').map((node) => textOf(node));
  assert.ok(cells.includes('hello, world'));
  assert.ok(cells.includes('say "hi"'));
  assert.ok(app.text().includes(`${t('common.rows', { n: 3 })} · ${t('common.columns', { n: 2 })}`));

  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `valid CSV should save; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.equal(saved.id, dataset.id);
  assert.equal(saved.name, 'Label sheet');
  assert.equal(saved.description, dataset.description);
  assert.equal(saved.format, 'csv');
  assert.equal(saved.raw, dataset.raw);
  assert.deepEqual(saved.columns, ['query', 'label']);
  assert.equal(saved.rowCount, 3);
  assert.equal(saved.sourceName, 'labels.csv');
  assert.equal(saved.createdAt, dataset.createdAt);
  assert.ok(saved.updatedAt >= BASE_TIME);
});

check('I5', 'DatasetEditor detects and saves an existing JSONL dataset', async () => {
  const dataset = datasetFixture();
  const saves = [];
  const app = mountApp(TEST.DatasetEditor, {
    initial: dataset,
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => saves.push(saved),
  });
  assert.equal(app.modalTitle(), t('datasets.editTitle'));
  const detected = app.byClass('th-detected-format')[0];
  assert.ok(textOf(detected).includes(t('datasets.jsonl')));
  const textarea = app.byTag('textarea')[0];
  assert.equal(textarea.props.value, dataset.raw);
  assert.equal(textarea.props.placeholder, t('datasets.contentPlaceholderJsonl'));
  assert.deepEqual(app.byTag('th').map((node) => textOf(node)), ['query', 'lang']);
  assert.equal(app.byClass('th-table').length, 1);

  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `valid JSONL should save; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.equal(saved.format, 'jsonl');
  assert.deepEqual(saved.columns, ['query', 'lang']);
  assert.equal(saved.rowCount, 3);
  assert.equal(saved.sourceName, 'queries.jsonl');
  assert.equal(saved.raw, dataset.raw);
});

check('I6', 'DatasetEditor shows parse errors and blocks saving broken JSONL', async () => {
  const dataset = datasetFixture({ raw: '{"query":"ok"}\nnot-json\n', sourceName: 'broken.jsonl' });
  const saves = [];
  const app = mountApp(TEST.DatasetEditor, {
    initial: dataset,
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => saves.push(saved),
  });
  assert.ok(textOf(app.byClass('th-detected-format')[0]).includes(t('datasets.jsonl')));
  assert.equal(app.byClass('th-parse-error').length, 1, 'preview should show the parse error');
  await app.click(saveButton(app));
  assert.equal(saves.length, 0, 'broken content must not save');
  const error = formErrorText(app);
  assert.ok(error.includes(t('datasets.parseError', { message: '' })), `expected parse error, got: ${error}`);
});

check('I7', 'DatasetEditor re-detects the format live as the content changes and saves the parsed result', async () => {
  const saves = [];
  const app = mountApp(TEST.DatasetEditor, {
    initial: null,
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => saves.push(saved),
  });
  assert.ok(textOf(app.byClass('th-detected-format')[0]).includes(t('datasets.autoDetectPending')));
  assert.ok(app.text().includes(t('datasets.noPreview')));
  assert.equal(app.byClass('th-table').length, 0);

  await app.change(app.byPlaceholder(t('datasets.namePlaceholder')), { value: 'Typed dataset' });
  await app.change(app.byTag('textarea')[0], { value: 'query,label\nhello,greeting\nweather,weather\n' });
  let detected = textOf(app.byClass('th-detected-format')[0]);
  assert.ok(detected.includes(t('datasets.csv')), `CSV content should be detected, got: ${detected}`);
  assert.ok(!detected.includes(t('datasets.jsonl')));
  assert.equal(app.byClass('th-table').length, 1, 'CSV preview table should appear');
  assert.deepEqual(app.byTag('th').map((node) => textOf(node)), ['query', 'label']);
  const cells = app.byTag('td').map((node) => textOf(node));
  assert.ok(cells.includes('hello'));
  assert.ok(cells.includes('greeting'));

  await app.change(app.byTag('textarea')[0], { value: '{"query":"hi"}\n{"query":"bye"}\n' });
  detected = textOf(app.byClass('th-detected-format')[0]);
  assert.ok(detected.includes(t('datasets.jsonl')), `JSONL content should be detected, got: ${detected}`);
  assert.deepEqual(app.byTag('th').map((node) => textOf(node)), ['query']);
  const jsonlCells = app.byTag('td').map((node) => textOf(node));
  assert.ok(jsonlCells.includes('hi'));
  assert.ok(jsonlCells.includes('bye'));

  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `typed dataset should save; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.match(saved.id, /^dataset-/);
  assert.equal(saved.name, 'Typed dataset');
  assert.equal(saved.format, 'jsonl');
  assert.deepEqual(saved.columns, ['query']);
  assert.equal(saved.rowCount, 2);
  assert.equal(saved.raw, '{"query":"hi"}\n{"query":"bye"}\n');
});

check('I8', 'DatasetEditor imports a .csv file, fills the name and source, and saves it', async () => {
  const csv = 'query,label\nhello,greeting\nweather,weather\n';
  const saves = [];
  const app = mountApp(TEST.DatasetEditor, {
    initial: null,
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => saves.push(saved),
  });
  const fileInput = findWithin(app, (node) => node.tag === 'input' && node.props.type === 'file');
  assert.ok(fileInput, 'dataset file input missing');
  const file = {
    name: 'upload.csv',
    size: Buffer.byteLength(csv, 'utf8'),
    type: 'text/csv',
    async text() {
      return csv;
    },
  };
  await app.change(fileInput, { files: [file] });
  assert.equal(app.byPlaceholder(t('datasets.namePlaceholder')).props.value, 'upload');
  assert.ok(textOf(app.byClass('th-detected-format')[0]).includes(t('datasets.csv')));
  assert.ok(app.text().includes('upload.csv'));
  assert.equal(app.byClass('th-table').length, 1);
  assert.equal(formErrorText(app), '');

  await app.click(saveButton(app));
  assert.equal(saves.length, 1, `imported CSV should save; error=${formErrorText(app)}`);
  const saved = saves[0];
  assert.equal(saved.name, 'upload');
  assert.equal(saved.sourceName, 'upload.csv');
  assert.equal(saved.format, 'csv');
  assert.deepEqual(saved.columns, ['query', 'label']);
  assert.equal(saved.rowCount, 2);
  assert.equal(saved.raw, csv);
});

check('I9', 'DatasetEditor rejects unsupported and oversized files', async () => {
  const unsupportedSaves = [];
  const app = mountApp(TEST.DatasetEditor, {
    initial: null,
    t,
    saving: false,
    onClose() {},
    onSave: (saved) => unsupportedSaves.push(saved),
  });
  const fileInput = findWithin(app, (node) => node.tag === 'input' && node.props.type === 'file');
  await app.change(fileInput, {
    files: [{ name: 'notes.txt', size: 12, async text() { return 'hello'; } }],
  });
  assert.ok(formErrorText(app).includes(t('datasets.unsupported')), formErrorText(app));
  assert.equal(app.byPlaceholder(t('datasets.namePlaceholder')).props.value, '');
  assert.deepEqual(unsupportedSaves, []);

  const bigApp = mountApp(TEST.DatasetEditor, {
    initial: null,
    t,
    saving: false,
    onClose() {},
    onSave() {},
  });
  const bigInput = findWithin(bigApp, (node) => node.tag === 'input' && node.props.type === 'file');
  await bigApp.change(bigInput, {
    files: [{ name: 'huge.csv', size: 9 * 1024 * 1024, async text() { return ''; } }],
  });
  assert.ok(formErrorText(bigApp).includes(t('datasets.fileTooLarge')), formErrorText(bigApp));
});

check('I10', 'DatasetEditor blocks saving without a name, content or data rows', async () => {
  const emptyNameApp = mountApp(TEST.DatasetEditor, {
    initial: { name: '', description: '', raw: '{"a":1}\n', sourceName: 'x.jsonl' },
    t,
    saving: false,
    onClose() {},
    onSave() {},
  });
  await emptyNameApp.click(saveButton(emptyNameApp));
  assert.ok(formErrorText(emptyNameApp).includes(t('datasets.nameRequired')), formErrorText(emptyNameApp));

  const emptyRawApp = mountApp(TEST.DatasetEditor, {
    initial: { name: 'Empty raw', description: '', raw: '   ', sourceName: '' },
    t,
    saving: false,
    onClose() {},
    onSave() {},
  });
  await emptyRawApp.click(saveButton(emptyRawApp));
  assert.ok(formErrorText(emptyRawApp).includes(t('datasets.emptyRaw')), formErrorText(emptyRawApp));

  const noRowsApp = mountApp(TEST.DatasetEditor, {
    initial: { name: 'No rows', description: '', raw: 'a,b\n', sourceName: 'x.csv' },
    t,
    saving: false,
    onClose() {},
    onSave() {},
  });
  await noRowsApp.click(saveButton(noRowsApp));
  assert.ok(formErrorText(noRowsApp).includes(t('datasets.noRows')), formErrorText(noRowsApp));
});

// ---- J. run view & detail behavior ----------------------------------------

function completedRunFixture(overrides = {}) {
  const run = failedRunFixture(overrides);
  run.status = 'completed';
  run.failedStage = '';
  run.endedAt = BASE_TIME - 40_000;
  for (const group of run.groups) {
    group.status = 'completed';
    for (const stage of group.stages) {
      stage.status = 'completed';
      stage.exitCode = 0;
      stage.stderr = '';
      stage.stdout = `${stage.name} ok\n`;
      if (stage.startedAt === null || stage.startedAt === undefined) stage.startedAt = BASE_TIME - 50_000;
      if (stage.endedAt === null || stage.endedAt === undefined) stage.endedAt = BASE_TIME - 45_000;
    }
  }
  return run;
}

check('J1', 'RunView expands groups, opens stage logs, switches stdout/stderr and copies/exports logs', async ({ env }) => {
  const run = failedRunFixture();
  const calls = { folder: [] };
  const app = mountApp(TEST.RunView, { run, t, onOpenFolder: (...args) => calls.folder.push(args) });
  const summary = app.text();
  assert.ok(summary.includes(t('run.stageFailed', { name: 'Score responses' })));
  assert.ok(summary.includes(t('run.exportResults')));
  assert.equal(app.byClass('th-rungroup').length, 2);
  assert.ok(summary.includes(t('tasks.stagesProgress', { done: 3, total: 3 })));
  assert.ok(summary.includes(t('tasks.stagesProgress', { done: 2, total: 3 })));
  assert.equal(app.byClass('th-runstage').length, 0, 'groups should start collapsed');

  const treatment = app.byClass('th-rungroup')[1];
  assert.ok(textOf(treatment).includes('Treatment A'));
  await app.click(findWithin(treatment, (node) => node.tag === 'button' && hasClass(node, 'th-rungroup-head')));
  const stageRows = app.byClass('th-runstage');
  assert.equal(stageRows.length, 3, 'expanding a group should reveal its three stages');
  const scoreRow = stageRows.find((row) => textOf(row).includes('Score responses'));
  assert.ok(scoreRow, 'score stage row missing');
  const scoreText = textOf(scoreRow);
  assert.ok(scoreText.includes(`${t('run.exitCode')} 1`), 'failed exit code should be shown');
  assert.ok(scoreText.includes(stageFixtures()[1].command), 'stage command should be shown');

  await app.click(buttonByIcon(scoreRow, t('tasks.openStageFolder')));
  assert.deepEqual(calls.folder, [['run-eval-001', undefined, 'group-treatment:ts-score']]);
  assert.equal(app.modals().length, 0, 'folder action must not open the log modal');

  await app.click(buttonByText(scoreRow, t('run.log')));
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Score responses');
  const modal = () => app.modal();
  let modalText = textOf(modal());
  assert.ok(modalText.includes(t('run.stageLog')));
  assert.ok(modalText.includes(t('run.logStdout')));
  assert.ok(modalText.includes('score-start'), 'stdout should show by default');
  assert.ok(modalText.includes(`${t('run.exitCode')} 1`));

  await app.click(buttonByText(modal(), t('run.logStderr')));
  assert.ok(textOf(modal()).includes('Error: score threshold rejected'), 'stderr tab should show the error');

  await app.click(buttonByText(modal(), t('run.copyLog')));
  assert.equal(env.clipboardWrites.length, 1);
  const copiedLog = env.clipboardWrites[0];
  assert.ok(copiedLog.includes('score-start'));
  assert.ok(copiedLog.includes('Error: score threshold rejected'));
  assert.ok(copiedLog.includes(`[${t('run.logStdout')}]`), 'copied log should include the stdout section');
  assert.ok(buttonByText(modal(), t('run.copied')), 'copy button should switch to Copied');

  await app.click(buttonByText(modal(), t('run.exportLog')));
  assert.equal(env.downloads.length, 1, 'export log should trigger a download');
  assert.match(env.downloads[0].download, /^techhub-Score_responses-.+\.log$/);

  await app.click(buttonByText(modal(), t('common.close')));
  assert.equal(app.modals().length, 0);
});

check('J2', 'RunView output tab lists files, previews text content and renders download links', async ({ env }) => {
  const listing = outputListingFixture();
  const fileText = '{"count":3,"rows":[1,2,3]}';
  env.api = createApi(makeState(), {
    outputListings: { 'run-eval-001|group-control:ts-clean': listing },
    outputFiles: { 'run-eval-001|group-control:ts-clean|normalized.json': fileText },
  });
  const app = mountApp(TEST.RunView, { run: failedRunFixture(), t, onOpenFolder() {} });
  const control = app.byClass('th-rungroup')[0];
  assert.ok(textOf(control).includes('Control'));
  await app.click(findWithin(control, (node) => node.tag === 'button' && hasClass(node, 'th-rungroup-head')));
  const cleanRow = app.byClass('th-runstage').find((row) => textOf(row).includes('Clean and normalize'));
  assert.ok(cleanRow);
  await app.click(buttonByText(cleanRow, t('run.output')));
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), 'Clean and normalize');
  await app.settle();

  const modal = () => app.modal();
  let modalText = textOf(modal());
  assert.ok(modalText.includes(t('run.outputDir')));
  assert.ok(modalText.includes(listing.dir));
  assert.ok(modalText.includes('normalized.json'));
  assert.ok(modalText.includes('summary.txt'));
  assert.ok(modalText.includes(t('run.outputFiles')));
  const listingRequests = env.api.requests.filter((request) => request.path.endsWith('/output'));
  assert.equal(listingRequests.length, 1, 'opening the output tab should fetch the output listing');

  const fileButtons = within(modal(), (node) => node.tag === 'button' && hasClass(node, 'th-output-file'));
  assert.equal(fileButtons.length, 2);
  const fileLinks = within(
    modal(),
    (node) => node.tag === 'a' && typeof node.props.href === 'string' && node.props.href.includes('/output/file?path='),
  );
  assert.equal(fileLinks.length, 2);
  const summaryLink = fileLinks.find((link) => link.props.href.includes('summary.txt'));
  assert.ok(summaryLink);
  assert.equal(summaryLink.props.download, 'summary.txt');

  await app.click(fileButtons.find((button) => textOf(button).includes('normalized.json')));
  await app.settle();
  modalText = textOf(modal());
  assert.ok(modalText.includes(fileText), 'preview should show the fetched file content');
  const fileRequest = env.api.requests.find(
    (request) => request.path.endsWith('/output/file') && request.query.path === 'normalized.json',
  );
  assert.ok(fileRequest, 'file preview should fetch through the output/file endpoint');

  await app.click(buttonByText(modal(), t('common.back')));
  assert.ok(textOf(modal()).includes('summary.txt'), 'Back should restore the file list');
  await app.click(buttonByText(modal(), t('common.close')));
  assert.equal(app.modals().length, 0);
});

check('J3', 'TaskDetail switches run history, shows running state and exposes Stop run', async () => {
  const doneRun = completedRunFixture({ id: 'run-done' });
  const runningRun = runningRunFixture({ id: 'run-running' });
  const calls = { close: 0, edit: [], remove: [], run: [], stop: [], folder: [] };
  const app = mountApp(TEST.TaskDetail, {
    task: taskFixture(),
    datasets: [datasetFixture(), csvDatasetFixture()],
    templates: [templateFixture()],
    runs: [doneRun, runningRun],
    t,
    onClose: () => {
      calls.close += 1;
    },
    onEdit: (task) => calls.edit.push(task.id),
    onDelete: (task) => calls.remove.push(task.id),
    onRun: (task) => calls.run.push(task.id),
    onStop: (task, run) => calls.stop.push([task.id, run.id]),
    onOpenFolder: (...args) => calls.folder.push(args),
    busy: false,
    stopping: false,
    stoppingRunId: null,
  });
  assert.equal(app.modalTitle(), 'Query scoring A/B');
  assert.equal(
    textOf(app.byClass('th-run-message')[0]),
    t('run.completedMessage'),
    'the first (completed) run should be selected and rendered',
  );
  assert.equal(app.byClass('th-live-pill').length, 0, 'only the selected run should render');
  assert.ok(buttonByText(app, t('tasks.runAgain')), 'active running run should switch the run button to Run again');
  assert.equal(buttonByText(app, t('tasks.stop')), null, 'Stop run should not show for the completed selection');

  const runSelect = selectByAria(app, t('run.select'));
  assert.ok(runSelect, 'run history select missing');
  assert.equal(runSelect.props.value, 'run-done');
  assert.equal(within(runSelect, (node) => node.tag === 'option').length, 2);

  await app.change(runSelect, { value: 'run-running' });
  assert.equal(textOf(app.byClass('th-run-message')[0]), t('run.runningMessage'), 'running run should render');
  assert.equal(app.byClass('th-live-pill').length, 1, 'live pill missing');
  const stop = buttonByText(app, t('tasks.stop'));
  assert.ok(stop, 'Stop run button missing for running selection');
  await app.click(stop);
  assert.deepEqual(calls.stop, [['task-eval', 'run-running']]);
});

check('J4', 'TechHubPage polls a running run, shows Stop run, stops it and clears the interval', async ({ env }) => {
  env.api = createApi(makeState({ runs: [runningRunFixture()] }));
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  assert.ok(
    env.api.requestsFor('GET', `${API_BASE}/runs/run-eval-001`).length >= 1,
    'a running run should trigger an immediate poll',
  );
  assert.equal(env.intervals.size, 1, 'polling interval should be registered');
  const card = app.byClass('th-taskcard')[0];
  assert.equal(within(card, (node) => hasClass(node, 'th-badge-running')).length, 1);
  const stop = buttonByText(card, t('tasks.stop'));
  assert.ok(stop, 'Stop run button missing on the task card');

  await app.click(stop);
  const stopRequest = onlyRequest(env.api, 'POST', `${API_BASE}/runs/run-eval-001/stop`);
  assert.equal(stopRequest.method, 'POST');
  assert.equal(env.api.state.runs[0].status, 'stopped');
  assert.ok(app.text().includes(t('tasks.runStopped')), 'stop toast missing');
  assert.ok(app.byClass('th-taskcard')[0].props.className.includes('is-stopped'));
  assert.equal(env.intervals.size, 0, 'polling interval should be cleared once no run is running');
  assert.equal(buttonByText(app.byClass('th-taskcard')[0], t('tasks.stop')), null);
});

check('J5', 'RunView export triggers a download and the folder button calls onOpenFolder(runId)', async ({ env }) => {
  const run = failedRunFixture();
  const calls = { folder: [] };
  const app = mountApp(TEST.RunView, { run, t, onOpenFolder: (...args) => calls.folder.push(args) });
  await app.click(app.textButton(t('run.exportResults')));
  assert.equal(env.downloads.length, 1, 'export should trigger a download');
  assert.equal(env.downloads[0].href, `${API_BASE}/runs/${run.id}/export`);
  assert.equal(env.downloads[0].download, 'techhub-Query_scoring_A-B-run-eval-001.zip');

  const openFolder = app.textButton(t('tasks.openFolder'));
  assert.ok(openFolder, 'run folder button missing');
  await app.click(openFolder);
  assert.deepEqual(calls.folder, [['run-eval-001']]);
});

// ---- K. docs, theme, language, workspace & misc behavior ------------------

const DEFAULT_WORKSPACE = 'D:/smoke/default-workspace';

function workspaceSettingsFixture() {
  return {
    workspace: WORKSPACE,
    defaultWorkspace: DEFAULT_WORKSPACE,
    configured: 'D:/configured/ws',
    theme: 'default',
    language: 'en',
  };
}

check('K1', 'DocsPage loads the guide, cancels edits, saves via Ctrl+S and the Save button, and pushes toasts', async ({ env }) => {
  env.api = createApi(makeState());
  const toasts = [];
  const app = mountApp(TEST.DocsPage, { t, pushToast: (message, kind) => toasts.push({ message, kind }) });
  await app.settle();
  assert.equal(env.api.requestsFor('GET', `${API_BASE}/guide`).length, 1);
  assert.ok(app.text().includes('TechHub smoke guide'));
  assert.ok(app.text().includes(t('docs.readonly')));
  assert.equal(app.byTag('textarea').length, 0);

  await app.click(buttonByText(app, t('docs.edit')));
  let editor = app.byLabel(t('docs.editorLabel'));
  assert.ok(editor, 'docs editor textarea missing');
  assert.equal(editor.tag, 'textarea');
  assert.equal(editor.props.value, DEFAULT_GUIDE);
  assert.ok(app.text().includes(t('docs.savedHint')));

  await app.change(editor, { value: '# Changed\n\nnew text' });
  assert.ok(app.text().includes(t('docs.unsaved')));
  await app.click(buttonByText(app, t('common.cancel')));
  assert.equal(app.byTag('textarea').length, 0, 'cancel should leave edit mode');
  assert.equal(
    findNode(app, (node) => node.props?.['aria-label'] === t('docs.editorLabel')).tag,
    'div',
    'read-only container should return',
  );
  assert.ok(!app.text().includes('Changed'));
  assert.equal(env.api.requestsFor('PUT', `${API_BASE}/guide`).length, 0, 'cancel must not save');

  // Edit + Ctrl+S.
  await app.click(buttonByText(app, t('docs.edit')));
  await app.change(app.byLabel(t('docs.editorLabel')), { value: '# Updated guide\n\nSaved by Ctrl+S.' });
  const keyEvent = await app.keydown(app.byLabel(t('docs.editorLabel')), { key: 's', ctrlKey: true });
  assert.equal(keyEvent.defaultPrevented, true, 'Ctrl+S should prevent the default browser action');
  assert.equal(env.api.requestsFor('PUT', `${API_BASE}/guide`).length, 1);
  assert.deepEqual(parsedBody(env.api.lastRequest('PUT', `${API_BASE}/guide`)), {
    markdown: '# Updated guide\n\nSaved by Ctrl+S.',
  });
  assert.equal(toasts.length, 1);
  assert.deepEqual(toasts[0], { message: t('docs.saved'), kind: 'success' });
  assert.equal(app.byTag('textarea').length, 0, 'saving should return to read-only mode');
  assert.ok(app.text().includes('Updated guide'));

  // Edit + Save button.
  await app.click(buttonByText(app, t('docs.edit')));
  await app.change(app.byLabel(t('docs.editorLabel')), { value: '# Saved via button' });
  await app.click(buttonByText(app, t('docs.save')));
  assert.equal(env.api.requestsFor('PUT', `${API_BASE}/guide`).length, 2);
  assert.deepEqual(parsedBody(env.api.lastRequest('PUT', `${API_BASE}/guide`)), { markdown: '# Saved via button' });
  assert.equal(toasts.length, 2);
  assert.ok(app.text().includes('Saved via button'));
});

check('K2', 'ThemePicker renders all presets, marks the current one, disables while saving and dispatches selection', async () => {
  const calls = { close: 0, select: [] };
  const app = mountApp(TEST.ThemePicker, {
    value: 'default',
    t,
    onClose: () => {
      calls.close += 1;
    },
    onSelect: (id) => calls.select.push(id),
    saving: false,
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), t('theme.title'));
  const cards = app.byClass('th-theme-card');
  assert.equal(cards.length, 6);
  assert.equal(cards.filter((card) => card.props['aria-pressed'] === true).length, 1);
  const active = cards.find((card) => card.props['aria-pressed'] === true);
  assert.ok(textOf(active).includes(t('theme.default')));
  assert.ok(textOf(active).includes(t('theme.current')));
  for (const preset of TEST.THEME_PRESETS) {
    const card = cards.find((node) => textOf(node).includes(t(preset.label)));
    assert.ok(card, `theme card missing: ${preset.id}`);
    assert.ok(textOf(card).includes(t(preset.hint)), `theme hint missing: ${preset.id}`);
  }
  const blueCard = cards.find((node) => textOf(node).includes(t('theme.blue')));
  await app.click(blueCard);
  assert.deepEqual(calls.select, ['blue']);
  await app.click(buttonByText(app, t('common.close')));
  assert.equal(calls.close, 1);

  const savingApp = mountApp(TEST.ThemePicker, {
    value: 'blue',
    t,
    onClose() {},
    onSelect() {},
    saving: true,
  });
  assert.ok(savingApp.byClass('th-theme-card').every((card) => card.props.disabled === true));
  assert.equal(within(savingApp, (node) => hasClass(node, 'th-theme-check')).length, 1);
  assert.ok(
    textOf(savingApp.byClass('th-theme-card').find((card) => card.props['aria-pressed'] === true)).includes(t('theme.blue')),
  );
});

check('K3', 'TechHubPage theme picker persists the theme, closes and updates data-theme', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  assert.equal(app.byClass('th-root')[0].props['data-theme'], 'default');

  await app.click(app.iconButton(t('theme.title')));
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), t('theme.title'));
  const blueCard = app.byClass('th-theme-card').find((card) => textOf(card).includes(t('theme.blue')));
  assert.ok(blueCard, 'Ocean blue theme card missing');
  await app.click(blueCard);
  const put = onlyRequest(env.api, 'PUT', `${API_BASE}/theme`);
  assert.deepEqual(parsedBody(put), { theme: 'blue' });
  assert.equal(env.api.state.settings.theme, 'blue');
  assert.equal(app.modals().length, 0, 'theme picker should close after selection');
  assert.equal(app.byClass('th-root')[0].props['data-theme'], 'blue');
  assert.ok(app.text().includes(t('theme.saved')));
});

check('K4', 'TechHubPage language select persists the choice and re-renders labels in Chinese and back', async ({ env }) => {
  env.api = createApi(makeState());
  const app = mountApp(TEST.TechHubPage, { t });
  await app.settle();
  const findLanguage = () => findNode(app, (node) => node.tag === 'select' && hasClass(node, 'th-language-select'));
  assert.ok(findLanguage(), 'language select missing');
  assert.equal(findLanguage().props.value, 'en');

  await app.change(findLanguage(), { value: 'zh' });
  const put = onlyRequest(env.api, 'PUT', `${API_BASE}/language`);
  assert.deepEqual(parsedBody(put), { language: 'zh' });
  assert.equal(env.api.state.settings.language, 'zh');
  assert.equal(findLanguage().props.value, 'zh');
  assert.ok(app.tab(tZh('tab.stages')), 'ZH tab label should render');
  assert.ok(app.tab(tZh('tab.templates')));
  assert.ok(app.text().includes(tZh('tasks.title')));

  await app.change(findLanguage(), { value: 'en' });
  assert.equal(env.api.requestsFor('PUT', `${API_BASE}/language`).length, 2);
  assert.equal(findLanguage().props.value, 'en');
  assert.ok(app.tab(t('tab.stages')));
  assert.ok(app.text().includes(t('tasks.title')));
});

check('K5', 'WorkspaceSettings shows paths, resets to default and saves/fails with clear feedback', async () => {
  let closeCount = 0;
  const savedPaths = [];
  let saveResult = { ok: true };
  const app = mountApp(TEST.WorkspaceSettings, {
    settings: workspaceSettingsFixture(),
    t,
    onClose: () => {
      closeCount += 1;
    },
    onSave: async (pathValue) => {
      savedPaths.push(pathValue);
      return saveResult;
    },
    onReset: async () => ({ ok: true }),
    onImported: async () => {},
  });
  assert.equal(app.modals().length, 1);
  assert.equal(app.modalTitle(), t('workspace.title'));
  const text = app.text();
  assert.ok(text.includes('D:/configured/ws'), 'configured path should show as current');
  assert.ok(text.includes(t('workspace.defaultPath', { path: DEFAULT_WORKSPACE })));
  assert.ok(text.includes(t('workspace.bundleTitle')));
  const pathInput = () => findWithin(app, (node) => node.tag === 'input' && node.props.type !== 'checkbox');
  assert.ok(pathInput(), 'workspace path input missing');
  assert.equal(pathInput().props.value, 'D:/configured/ws');

  await app.click(buttonByText(app, t('workspace.useDefault')));
  assert.equal(pathInput().props.value, '');
  assert.ok(app.text().includes(DEFAULT_WORKSPACE));
  await app.change(pathInput(), { value: '  D:/new/workspace  ' });
  await app.click(saveButton(app));
  assert.deepEqual(savedPaths, ['D:/new/workspace'], 'onSave should receive the trimmed path');
  assert.equal(closeCount, 1, 'successful save should close the modal');

  let failingClose = 0;
  saveResult = { ok: false, message: 'disk full' };
  const failingApp = mountApp(TEST.WorkspaceSettings, {
    settings: workspaceSettingsFixture(),
    t,
    onClose: () => {
      failingClose += 1;
    },
    onSave: async () => saveResult,
    onReset: async () => ({ ok: true }),
    onImported: async () => {},
  });
  await failingApp.click(saveButton(failingApp));
  assert.equal(failingClose, 0, 'failed save should keep the modal open');
  assert.ok(formErrorText(failingApp).includes('disk full'), formErrorText(failingApp));
});

check('K6', 'WorkspaceSettings reset requires explicit confirmation before calling onReset', async () => {
  let resetCalls = 0;
  let closeCount = 0;
  const app = mountApp(TEST.WorkspaceSettings, {
    settings: workspaceSettingsFixture(),
    t,
    onClose: () => {
      closeCount += 1;
    },
    onSave: async () => ({ ok: true }),
    onReset: async () => {
      resetCalls += 1;
      return { ok: true };
    },
    onImported: async () => {},
  });
  assert.equal(app.byClass('th-danger-actions').length, 0);
  await app.click(buttonByText(app, t('workspace.resetTitle')));
  assert.equal(app.byClass('th-danger-actions').length, 1);
  const danger = app.byClass('th-danger-actions')[0];
  assert.ok(buttonByText(danger, t('workspace.resetConfirm')));
  await app.click(buttonByText(danger, t('common.cancel')));
  assert.equal(app.byClass('th-danger-actions').length, 0);
  assert.equal(resetCalls, 0, 'cancelling the inline reset must not reset');

  await app.click(buttonByText(app, t('workspace.resetTitle')));
  const confirm = buttonByText(app.byClass('th-danger-actions')[0], t('workspace.resetConfirm'));
  await app.click(confirm);
  assert.equal(resetCalls, 1);
  assert.equal(closeCount, 1);
});

check('K7', 'WorkspaceSettings exports with/without tasks and imports a bundle after confirmation', async ({ env }) => {
  env.api = createApi(makeState());
  const calls = { imported: [], closes: 0 };
  const app = mountApp(TEST.WorkspaceSettings, {
    settings: workspaceSettingsFixture(),
    t,
    onClose: () => {
      calls.closes += 1;
    },
    onSave: async () => ({ ok: true }),
    onReset: async () => ({ ok: true }),
    onImported: async (payload) => {
      calls.imported.push(payload);
    },
  });
  await app.click(app.textButton(t('workspace.export')));
  await app.settle();
  let exportRequests = env.api.requests.filter((request) => request.path === `${API_BASE}/workspace/export`);
  assert.equal(exportRequests.length, 1);
  assert.equal(exportRequests[0].query.includeTasks, '0');
  assert.equal(env.downloads.length, 1);
  assert.match(env.downloads[0].download, /^techhub-workspace-\d{8}T\d{6}\.zip$/);

  const checkbox = findWithin(app, (node) => node.tag === 'input' && node.props.type === 'checkbox');
  assert.ok(checkbox, 'includeTasks checkbox missing');
  await app.change(checkbox, { checked: true });
  await app.click(app.textButton(t('workspace.export')));
  await app.settle();
  exportRequests = env.api.requests.filter((request) => request.path === `${API_BASE}/workspace/export`);
  assert.equal(exportRequests.length, 2);
  assert.equal(exportRequests[1].query.includeTasks, '1');
  assert.equal(env.downloads.length, 2);

  const fileInput = findWithin(app, (node) => node.tag === 'input' && node.props.type === 'file');
  assert.ok(fileInput, 'workspace import file input missing');
  const bundle = { name: 'bundle.zip', size: 1234 };
  await app.change(fileInput, { files: [bundle] });
  await app.settle();
  const importRequest = onlyRequest(env.api, 'POST', `${API_BASE}/workspace/import`);
  assert.equal(importRequest.body, bundle, 'the import request should send the selected file');
  assert.equal(env.confirmMessages.length, 1);
  assert.equal(env.confirmMessages[0], t('workspace.importConfirm'));
  assert.equal(calls.imported.length, 1);
  assert.equal(calls.closes, 1, 'import should close the modal after onImported');
});

// ---- runner ----------------------------------------------------------------

const GROUP_TITLES = {
  A: 'module loading & plugin wiring',
  B: 'i18n dictionaries',
  C: 'rendering pages, editors & previews',
  D: 'stage command template validation',
  E: 'template bindings & typed globals',
  F: 'task group parameter validation',
  G: 'card actions, dialogs & folders',
  H: 'markdown renderer safety',
  I: 'dataset editor & parsing',
  J: 'run view & detail behavior',
  K: 'workspace, theme, language & docs behavior',
};

async function main() {
  console.log('TechHub client smoke harness');
  console.log(`source: ${CLI.source}`);
  let loaded;
  try {
    loaded = await loadClient();
  } catch (error) {
    console.error(`FATAL: could not load client.js: ${error.stack || error}`);
    process.exit(1);
  }
  PLUGIN = loaded.moduleExports;
  TEST = loaded.test;
  const translators = makeTranslators(TEST);
  t = translators.en;
  tZh = translators.zh;
  console.log(`sha256: ${loaded.sha256}`);
  console.log(`build:  ${loaded.buildPath}`);
  const missingExports = TEST_EXPORTS.filter((name) => TEST[name] === undefined);
  if (missingExports.length > 0) {
    console.error(`FATAL: __test is missing: ${missingExports.join(', ')}`);
    process.exit(1);
  }

  let selected = checks;
  if (CLI.filter) {
    const needle = CLI.filter.toLowerCase();
    const idPrefix = /^[a-z]\d*$/.test(needle);
    selected = checks.filter((entry) =>
      idPrefix
        ? entry.id.toLowerCase().startsWith(needle)
        : entry.id.toLowerCase().includes(needle) || entry.title.toLowerCase().includes(needle),
    );
  }
  if (CLI.list) {
    for (const entry of selected) console.log(`${entry.id}  ${entry.title}`);
    process.exit(0);
  }
  if (selected.length === 0) {
    console.error(`No checks matched filter ${JSON.stringify(CLI.filter)}.`);
    process.exit(1);
  }
  console.log(`checks: ${selected.length}${CLI.filter ? ` (filter: ${CLI.filter})` : ''}\n`);

  const failures = [];
  let passed = 0;
  let lastGroup = '';
  for (const entry of selected) {
    const group = entry.id.charAt(0);
    if (group !== lastGroup && GROUP_TITLES[group]) {
      console.log(`── ${GROUP_TITLES[group]} ──`);
      lastGroup = group;
    }
    const env = createEnv();
    const started = Date.now();
    try {
      await entry.run({ env });
      passed += 1;
      console.log(`[PASS] ${entry.id} ${entry.title} (${Date.now() - started}ms)`);
    } catch (error) {
      failures.push({ entry, error });
      console.log(`[FAIL] ${entry.id} ${entry.title}`);
      const message = error && error.message ? String(error.message) : String(error);
      for (const line of message.split(/\r?\n/).slice(0, 16)) console.log(`       ${line}`);
      if (CLI.verbose && error && error.stack) {
        for (const line of error.stack.split(/\r?\n/).slice(1, 18)) console.log(`       ${line}`);
      }
    }
  }

  console.log('\n── Summary ───────────────────────────────────────────────');
  console.log(`checks: ${selected.length}  passed: ${passed}  failed: ${failures.length}`);
  if (failures.length > 0) {
    console.log('failed checks:');
    for (const { entry, error } of failures) {
      const firstLine = String(error && error.message ? error.message : error).split(/\r?\n/)[0];
      console.log(`  - ${entry.id} ${entry.title}: ${firstLine}`);
    }
  }
  let afterSha = '';
  try {
    afterSha = crypto.createHash('sha256').update(fs.readFileSync(CLI.source, 'utf8'), 'utf8').digest('hex');
  } catch {
    afterSha = 'unreadable';
  }
  console.log(
    afterSha === loaded.sha256
      ? 'source file: unchanged (read-only harness)'
      : `WARNING: source hash changed during the run (${loaded.sha256.slice(0, 12)} -> ${afterSha.slice(0, 12)})`,
  );
  process.exit(failures.length > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
