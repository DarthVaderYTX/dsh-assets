#!/usr/bin/env node
/**
 * Collect AI image references from Jimeng's public explore feed.
 *
 * Each item is stored in its own folder:
 *   data/images/<item-id>/
 *     image.<ext>    the ORIGINAL uploaded image (not a thumbnail)
 *     meta.json      prompt, model, params, author, stats, source links
 *     README.md      human-readable summary
 *
 * Politeness: API pages are fetched one at a time with a fixed minimum
 * interval plus jitter; image downloads run in a small pool with a global
 * rate limit, retry with exponential backoff, and stop on risk-control
 * responses instead of hammering the service.
 *
 * Usage:
 *   node scripts/collect-images.mjs --category 平面设计 --screens 2
 *   node scripts/collect-images.mjs --category all --screens 1 --concurrency 3
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://jimeng.jianying.com/mweb/v1";
const REFERER = "https://jimeng.jianying.com/ai-tool/explore";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const QUERY = "?web_entry=aigc-hub&aid=513695&web_version=7.5.0&da_version=3.3.40&aigc_features=app_lip_sync";

const MAX_SCREENS = 10;
const MAX_CONCURRENCY = 6;
const API_MIN_INTERVAL = 900; // one API page at a time, >= 0.9s apart
const IMAGE_MIN_INTERVAL = 350; // <= ~3 image requests per second
const RETRIES = 3;

const args = parseArgs(process.argv.slice(2));
const OUT = path.resolve(args.out ?? path.join(SKILL_DIR, "data/images"));
const requestedScreens = Number(args.screens ?? args.pages ?? 1);
const SCREENS = Math.min(Math.max(Math.trunc(requestedScreens) || 1, 1), MAX_SCREENS);
const requestedConcurrency = Number(args.concurrency ?? 3);
const CONCURRENCY = Math.min(Math.max(Math.trunc(requestedConcurrency) || 3, 1), MAX_CONCURRENCY);
const LIMIT = Number(args.limit ?? 0);
const DELAY = Number(args.delay ?? 400);
const CATEGORY = String(args.category ?? "平面设计");
const DRY = Boolean(args["dry-run"]);
const FORCE = Boolean(args.force);

let cookie = "";
let lastRequestAt = 0;
let lastImageAt = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const jitter = (base) => Math.round(base * (0.8 + Math.random() * 0.45));

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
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

class RiskControlError extends Error {}

async function pace(kind) {
  const now = Date.now();
  const last = kind === "image" ? lastImageAt : lastRequestAt;
  const interval = kind === "image" ? IMAGE_MIN_INTERVAL : API_MIN_INTERVAL;
  const wait = Math.max(0, last + jitter(interval) - now);
  if (wait) await sleep(wait);
  if (kind === "image") lastImageAt = Date.now();
  else lastRequestAt = Date.now();
}

async function request(url, options = {}, kind = "api") {
  await pace(kind);
  const response = await fetch(url, {
    ...options,
    headers: {
      "User-Agent": UA,
      Referer: REFERER,
      Origin: "https://jimeng.jianying.com",
      "Accept-Language": "zh-CN,zh;q=0.9",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers ?? {}),
    },
  });
  const setCookie = response.headers.getSetCookie?.() ?? [];
  if (setCookie.length) cookie = setCookie.map((line) => line.split(";")[0]).join("; ");
  return response;
}

async function retryable(url, options, kind, label) {
  let lastError;
  for (let attempt = 1; attempt <= RETRIES; attempt += 1) {
    try {
      const response = await request(url, options, kind);
      if (response.status === 403 || response.status === 412) {
        throw new RiskControlError(`HTTP ${response.status} on ${label} — 可能触发风控，已停止`);
      }
      if (response.status === 429) {
        throw new Error("HTTP 429（请求过快）");
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      lastError = error;
      if (error instanceof RiskControlError) throw error;
      if (attempt === RETRIES) break;
      const backoff = Math.min(8000, 800 * 2 ** (attempt - 1)) + Math.random() * 400;
      console.warn(`  … ${label} 失败（${error.message}），${Math.round(backoff)}ms 后重试 ${attempt + 1}/${RETRIES}`);
      await sleep(backoff);
    }
  }
  throw lastError;
}

async function bootstrap() {
  await retryable(REFERER, {}, "api", "bootstrap").catch(() => null);
}

async function categories() {
  const response = await retryable(`${API}/get_explore_category_list`, {
    method: "POST",
    body: JSON.stringify({ page: "explore" }),
  }, "api", "category list");
  const json = await response.json();
  if (json.ret !== "0") throw new Error(`category list failed: ${json.errmsg}`);
  return json.data.category_list.map((c) => ({ id: c.id, name: c.category_name }));
}

async function page(categoryId, offset) {
  const response = await retryable(`${API}/get_explore${QUERY}`, {
    method: "POST",
    body: JSON.stringify({ offset, count: 20, category_id: categoryId, feed_refer: "feed_enterauto" }),
  }, "api", `explore offset ${offset}`);
  const json = await response.json();
  if (json.ret !== "0") {
    if (/频繁|风控|blocked|too many/i.test(json.errmsg ?? "")) {
      throw new RiskControlError(`get_explore 返回 ${json.errmsg}，已停止采集`);
    }
    throw new Error(`get_explore failed: ${json.errmsg}`);
  }
  return json.data;
}

function originalImage(item) {
  // Only the original upload counts; never fall back to a resized thumbnail.
  return item.image?.large_images?.[0]?.image_url ?? "";
}

function ratioOf(width, height) {
  if (!width || !height) return "";
  const common = [
    ["1:1", 1], ["4:3", 4 / 3], ["3:4", 3 / 4], ["16:9", 16 / 9], ["9:16", 9 / 16],
    ["3:2", 3 / 2], ["2:3", 2 / 3], ["21:9", 21 / 9], ["5:4", 5 / 4], ["4:5", 4 / 5],
  ];
  const value = width / height;
  let best = null;
  for (const [label, target] of common) {
    const diff = Math.abs(value - target) / target;
    if (!best || diff < best.diff) best = { label, diff };
  }
  if (best && best.diff <= 0.03) return best.label;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const g = gcd(width, height);
  return `${width / g}:${height / g}`;
}

function toRecord(item) {
  const p = item.aigc_image_params?.text2image_params ?? {};
  const img = item.image?.large_images?.[0] ?? {};
  const cover = item.common_attr?.cover_url_map ?? {};
  const author = item.author ?? {};
  const stats = item.statistic ?? {};
  const refs = item.ref_item
    ? [{
        id: item.ref_item.common_attr?.id ?? "",
        cover: item.ref_item.common_attr?.cover_url ?? "",
        author: item.ref_item.author?.name ?? "",
        author_uid: item.ref_item.author?.uid ?? "",
      }]
    : [];
  return {
    id: String(item.common_attr?.id ?? ""),
    source_page: REFERER,
    source_url: `https://jimeng.jianying.com/ai-tool/explore?item=${item.common_attr?.id ?? ""}`,
    created_at: item.common_attr?.create_time
      ? new Date(item.common_attr.create_time * 1000).toISOString()
      : "",
    title: item.common_attr?.title || "",
    prompt: p.prompt || "",
    reference_prompt: item.aigc_image_params?.reference_prompt || "",
    model: {
      name: p.model_config?.model_name ?? "",
      req_key: p.model_config?.model_req_key ?? "",
      tip: p.model_config?.model_tip ?? "",
    },
    params: {
      ratio_code: p.image_ratio ?? null,
      ratio: ratioOf(img.width, img.height),
      width: img.width ?? null,
      height: img.height ?? null,
      steps: p.sample_steps ?? p.model_config?.sample_steps?.steps ?? null,
      sample_strength: p.sample_strength ?? null,
      format: img.format || item.image?.format || "",
    },
    author: {
      name: author.name ?? "",
      uid: author.uid ?? "",
      profile: author.sec_uid ? `https://jimeng.jianying.com/user/${author.sec_uid}` : "",
    },
    stats: {
      favorites: stats.favorite_num ?? 0,
      uses: stats.usage_num ?? 0,
      likes: stats.like_num ?? 0,
    },
    image: {
      bytes: img.size ?? null,
      original_url: img.image_url ?? "",
      urls: { ...cover },
    },
    references: refs,
    categories: item.category_id_list ?? [],
  };
}

function itemReadme(record, file) {
  const params = record.params;
  const refs = record.references.length
    ? record.references.map((r) => `- 参考图：${r.cover}${r.author ? `（作者 ${r.author}）` : ""}`).join("\n")
    : "- 参考图：无";
  return `# ${record.title || `即梦作品 ${record.id}`}

> 来源：[即梦探索](${record.source_page}) · 作品 ID ${record.id} · 作者 ${record.author.name || "未知"}
> 抓取用途：创作参考。图片与提示词版权归原作者，转载或商用请先获得授权。

## 提示词

\`\`\`text
${record.prompt || "（接口未返回提示词）"}
\`\`\`

${record.reference_prompt && record.reference_prompt !== record.prompt ? `## 参考提示词\n\n\`\`\`text\n${record.reference_prompt}\n\`\`\`\n` : ""}
## 参数

| 项 | 值 |
| --- | --- |
| 模型 | ${record.model.name || "未知"}${record.model.req_key ? `（${record.model.req_key}）` : ""} |
| 比例 | ${params.ratio || "未知"}（code ${params.ratio_code ?? "—"}） |
| 尺寸 | ${params.width ?? "?"} × ${params.height ?? "?"} |
| 步数 | ${params.steps ?? "—"} |
| 参考强度 | ${params.sample_strength ?? "—"} |
| 点赞 / 收藏 / 使用 | ${record.stats.likes} / ${record.stats.favorites} / ${record.stats.uses} |
| 发布时间 | ${record.created_at || "未知"} |

${refs}

## 文件

- 图片：${file}
- 元数据：meta.json
- 原图链接：${record.image.original_url || "—"}
`;
}

function imageFormat(buffer) {
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return "jpg";
  return "bin";
}

async function downloadOriginal(url, dir, label) {
  const response = await retryable(url, {}, "image", label);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length) throw new Error("empty image body");
  const ext = imageFormat(buffer);
  if (ext === "bin") throw new Error("unexpected image format");
  const file = `image.${ext}`;
  fs.writeFileSync(path.join(dir, file), buffer);
  return { file, bytes: buffer.length };
}

function existingImage(dir) {
  for (const ext of ["webp", "png", "jpg"]) {
    const file = path.join(dir, `image.${ext}`);
    if (fs.existsSync(file)) return `image.${ext}`;
  }
  return "";
}

async function pool(items, limit, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index], index);
    }
  });
  await Promise.all(runners);
}

function collectRecords(records, data) {
  for (const item of data.item_list ?? []) {
    if (!item.image?.large_images?.length || !item.aigc_image_params?.text2image_params) continue;
    const record = toRecord(item);
    if (record.id && !records.has(record.id)) records.set(record.id, record);
  }
}

async function gather(targets) {
  const records = new Map();
  for (const category of targets) {
    let offset = 0;
    for (let screen = 0; screen < SCREENS; screen += 1) {
      if (LIMIT && records.size >= LIMIT) return [...records.values()];
      const data = await page(category.id, offset);
      const before = records.size;
      collectRecords(records, data);
      console.log(`· ${category.name} 第 ${screen + 1}/${SCREENS} 屏：新增 ${records.size - before} 条`);
      if (!data.has_more) break;
      offset = data.next_offset ?? offset + 20;
    }
  }
  return [...records.values()];
}

async function main() {
  console.log(`source: ${REFERER}`);
  console.log(`output: ${OUT}`);
  console.log(`screens: ${SCREENS}/${MAX_SCREENS} · concurrency: ${CONCURRENCY}/${MAX_CONCURRENCY} · retries: ${RETRIES}`);

  await bootstrap();
  const all = await categories();
  if (requestedScreens > MAX_SCREENS) {
    console.warn(`! --screens ${requestedScreens} 超过上限，使用 ${MAX_SCREENS}`);
  }
  if (requestedConcurrency > MAX_CONCURRENCY) {
    console.warn(`! --concurrency ${requestedConcurrency} 超过上限，使用 ${MAX_CONCURRENCY}`);
  }

  const targets = CATEGORY === "all" ? all : all.filter((c) => String(c.id) === CATEGORY || c.name === CATEGORY);
  if (!targets.length) {
    throw new Error(`unknown category "${CATEGORY}"; choose: ${all.map((c) => c.name).join(" / ")} / all`);
  }

  let records;
  try {
    records = await gather(targets);
  } catch (error) {
    if (error instanceof RiskControlError) {
      console.error(`\n已停止：${error.message}\n建议降低并发或提高 --delay，稍后再试。`);
      process.exit(2);
    }
    throw error;
  }
  if (LIMIT) records = records.slice(0, LIMIT);
  console.log(`共 ${records.length} 条待处理`);

  if (DRY) {
    for (const record of records) {
      console.log(`  [dry] ${record.id} ${record.model.name} ${record.params.ratio} | ${record.prompt.slice(0, 40)}`);
    }
    return;
  }

  fs.mkdirSync(OUT, { recursive: true });
  const indexPath = path.join(OUT, "index.json");
  const index = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, "utf8")) : [];
  const byId = new Map(index.map((row) => [row.id, row]));
  const stats = { downloaded: 0, skipped: 0, failed: 0 };

  await pool(records, CONCURRENCY, async (record) => {
    const dir = path.join(OUT, record.id);
    const existing = fs.existsSync(dir) ? existingImage(dir) : "";
    if (existing && !FORCE) {
      stats.skipped += 1;
      return;
    }
    const url = record.image.original_url || "";
    if (!url) {
      stats.failed += 1;
      console.warn(`  ! ${record.id}: 没有原图地址`);
      return;
    }
    fs.mkdirSync(dir, { recursive: true });
    try {
      const saved = await downloadOriginal(url, dir, record.id);
      record.image.downloaded = { ...saved, url, original: true };
      fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(record, null, 2));
      fs.writeFileSync(path.join(dir, "README.md"), itemReadme(record, saved.file));
      byId.set(record.id, {
        id: record.id,
        dir: record.id,
        prompt: record.prompt.slice(0, 120),
        model: record.model.name,
        ratio: record.params.ratio,
        size: `${record.params.width}×${record.params.height}`,
        author: record.author.name,
        source: record.source_page,
        created_at: record.created_at,
      });
      fs.writeFileSync(indexPath, JSON.stringify([...byId.values()], null, 2));
      stats.downloaded += 1;
      console.log(`  + ${record.id} ${record.model.name} ${record.params.ratio} ${Math.round(saved.bytes / 1024)}KB`);
    } catch (error) {
      stats.failed += 1;
      console.warn(`  ! ${record.id}: ${error.message}`);
    }
    await sleep(jitter(DELAY));
  });

  console.log(`done: 新增 ${stats.downloaded} · 跳过 ${stats.skipped} · 失败 ${stats.failed} · 索引 ${byId.size}`);
}

main().catch((error) => {
  console.error(`failed: ${error.message}`);
  process.exit(1);
});
