/**
 * Thumbnail cache for the reference browser.
 *
 * The Desktop Host runs as a Node-mode Electron process where `nativeImage` is
 * not loadable, so the default generator falls back to ffmpeg (the same binary
 * the skill already uses for EDL assembly). When neither is available the
 * caller serves the stored original instead, so the panel never breaks.
 */
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const WORK_ID = /^\d{6,32}$/;
const GENERATE_CONCURRENCY = 2;

const requireFromHere = createRequire(import.meta.url);
let electronFactoryCache;

/** Electron's nativeImage when running inside the full Electron runtime. */
export function electronImageFactory() {
  if (electronFactoryCache !== undefined) return electronFactoryCache;
  try {
    const electron = requireFromHere('electron');
    electronFactoryCache = electron && electron.nativeImage ? electron.nativeImage : null;
  } catch {
    electronFactoryCache = null;
  }
  return electronFactoryCache;
}

function ffmpegExecutable() {
  return (process.env.FFMPEG_PATH || '').trim() || 'ffmpeg';
}

function run(command, args, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let child;
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch {
      resolve({ code: -1 });
      return;
    }
    let stderr = '';
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stderr });
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* already gone */
      }
      finish(-1);
    }, timeoutMs);
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 4096) stderr += chunk.toString();
    });
    child.on('error', () => finish(-1));
    child.on('close', (code) => finish(typeof code === 'number' ? code : -1));
  });
}

async function ffmpegGenerate(file, width) {
  const target = path.join(os.tmpdir(), `ai-creator-thumb-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
  try {
    const result = await run(
      ffmpegExecutable(),
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vf', `scale=${width}:-2`, '-frames:v', '1', '-q:v', '4', target],
      20000,
    );
    if (result.code !== 0) return null;
    const bytes = await fs.readFile(target);
    return bytes && bytes.length ? bytes : null;
  } catch {
    return null;
  } finally {
    await fs.rm(target, { force: true }).catch(() => {});
  }
}

async function electronGenerate(imageFactory, file, width) {
  try {
    const bitmap = imageFactory.createFromPath(file);
    if (!bitmap || bitmap.isEmpty()) return null;
    const size = bitmap.getSize();
    const targetWidth = Math.min(width, size.width || width);
    const jpeg = bitmap.resize({ width: targetWidth, quality: 'good' }).toJPEG(80);
    return jpeg && jpeg.length ? Buffer.from(jpeg) : null;
  } catch {
    return null;
  }
}

/** Default generator: full Electron runtime first, then ffmpeg. */
export function createDefaultGenerator({ imageFactory = electronImageFactory } = {}) {
  return async (file, width) => {
    const factory = imageFactory();
    if (factory) {
      const fromElectron = await electronGenerate(factory, file, width);
      if (fromElectron) return fromElectron;
    }
    return ffmpegGenerate(file, width);
  };
}

/**
 * Cache thumbnails on disk and generate each one at most once.
 *
 * `ensure(id, { generate: false })` only serves a fresh cache entry, so a HEAD
 * request cannot spawn an ffmpeg process.
 *
 * @param {object} options
 * @param {(id: string) => ({file: string} | null)} options.resolveImage
 * @param {() => string} options.cacheDirectory
 * @param {number} [options.width]
 * @param {(file: string, width: number) => Promise<Buffer | null>} options.generate
 * @param {number} [options.concurrency]
 */
export function createThumbnailService({ resolveImage, cacheDirectory, width = 480, generate, concurrency = GENERATE_CONCURRENCY }) {
  const inflight = new Map();
  let active = 0;
  const queue = [];

  function withSlot(task) {
    return new Promise((resolve, reject) => {
      queue.push({ task, resolve, reject });
      pump();
    });
  }

  function pump() {
    while (active < concurrency && queue.length) {
      const job = queue.shift();
      active += 1;
      job
        .task()
        .then(job.resolve, job.reject)
        .finally(() => {
          active -= 1;
          pump();
        });
    }
  }

  async function cached(id, targetWidth) {
    const directory = path.resolve(cacheDirectory());
    const target = path.join(directory, `${id}-w${targetWidth}.jpg`);
    if (path.dirname(target) !== directory) return null;
    try {
      const stat = await fs.stat(target);
      if (!stat.isFile() || stat.size <= 0) return null;
      return { file: target, mime: 'image/jpeg', size: stat.size, mtimeMs: stat.mtimeMs };
    } catch {
      return null;
    }
  }

  async function build(id, allowGenerate, targetWidth) {
    if (typeof id !== 'string' || !WORK_ID.test(id)) return null;
    const directory = path.resolve(cacheDirectory());
    const target = path.join(directory, `${id}-w${targetWidth}.jpg`);
    if (path.dirname(target) !== directory) return null;

    const hit = await cached(id, targetWidth);
    const source = resolveImage(id);
    if (!source) return null;
    if (hit) {
      let fresh = true;
      try {
        const sourceStat = await fs.stat(source.file);
        fresh = hit.mtimeMs >= sourceStat.mtimeMs;
      } catch {
        fresh = true;
      }
      if (fresh) return { file: hit.file, mime: hit.mime, size: hit.size };
    }
    if (!allowGenerate) return null;

    const jpeg = await withSlot(() => generate(source.file, targetWidth));
    if (!jpeg || !jpeg.length) return null;
    try {
      await fs.mkdir(directory, { recursive: true });
      const staging = `${target}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(staging, jpeg);
      await fs.rename(staging, target);
    } catch {
      return null;
    }
    return { file: target, mime: 'image/jpeg', size: jpeg.length };
  }

  return {
    /** @param {{generate?: boolean, width?: number}} [options] */
    async ensure(id, options = {}) {
      const requested = Number(options.width);
      const targetWidth = Number.isInteger(requested) && requested >= 160 && requested <= 1280 ? requested : width;
      const key = `${id}:w${targetWidth}`;
      if (options.generate === false) return build(id, false, targetWidth);
      const pending = inflight.get(key);
      if (pending) return pending;
      const task = build(id, true, targetWidth).finally(() => inflight.delete(key));
      inflight.set(key, task);
      return task;
    },
  };
}
