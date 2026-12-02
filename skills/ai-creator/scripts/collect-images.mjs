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
 * Scrolling: the explore feed paginates one screen (20 items) at a time.
 * `--screens` simulates scrolling that many screens, capped at 10.
 *
 * Usage:
 *   node scripts/collect-images.mjs --category 平面设计 --screens 3
 *   node scripts/collect-images.mjs --category all --screens 10 --limit 40 --dry-run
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

const args = parseArgs(process.argv.slice(2));
const OUT = path.resolve(args.out ?? path.join(SKILL_DIR, "data/images"));
const MAX_SCREENS = 10;
const requestedScreens = Number(args.screens ?? args.pages ?? 1);
const SCREENS = Math.min(Math.max(Math.trunc(requestedScreens) || 1, 1), MAX_SCREENS);
const LIMIT = Number(args.limit ?? 0);
const DELAY = Number(args.delay ?? 400);
const CATEGORY = String(args.category ?? "平面设计");
const DRY = Boolean(args["dry-run"]);
const FORCE = Boolean(args.force);

let cookie = "";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function request(url, options = {}) {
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
  if (setCookie.length) {
    cookie = setCookie.map((line) => line.split(";")[0]).join("; ");
  }
  return response;
}

async function bootstrap() {
  await request(REFERER).catch(() => null);
}

async function categories() {
  const response = await request(`${API}/get_explore_category_list`, {
    method: "POST",
    body: JSON.stringify({ page: "explore" }),
  });
  const json = await response.json();
  if (json.ret !== "0") throw new Error(`category list failed: ${json.errmsg}`);
  return json.data.category_list.map((c) => ({ id: c.id, name: c.category_name }));
}

async function page(categoryId, offset, count = 20) {
  const response = await request(`${API}/get_explore${QUERY}`, {
    method: "POST",
    body: JSON.stringify({ offset, count, category_id: categoryId, feed_refer: "feed_enterauto" }),
  });
  const json = await response.json();
  if (json.ret !== "0") throw new Error(`get_explore failed: ${json.errmsg}`);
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
      profile: author.sec_uid
        ? `https://jimeng.jianying.com/user/${author.sec_uid}`
        : "",
    },
    stats: {
      favorites: stats.favorite_num ?? 0,
      uses: stats.usage_num ?? 0,
      likes: stats.like_num ?? 0,
    },
    image: {
      bytes: img.size ?? null,
      original_url: img.image_url ?? "",
      urls: Object.fromEntries(Object.entries(cover).map(([k, v]) => [k, v])),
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

async function download(url, dir) {
  const response = await request(url);
  if (!response.ok) throw new Error(`image ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  const ext = imageFormat(buffer);
  const file = `image.${ext}`;
  fs.writeFileSync(path.join(dir, file), buffer);
  return { bytes: buffer.length, file };
}

async function main() {
  console.log(`source: ${REFERER}`);
  console.log(`output: ${OUT}`);
  await bootstrap();

  const all = await categories();
  if (requestedScreens > MAX_SCREENS) {
    console.warn(`! --screens ${requestedScreens} exceeds the limit; using ${MAX_SCREENS} screens`);
  }
  console.log(`screens: ${SCREENS} (max ${MAX_SCREENS}, ${SCREENS * 20} items per category)`);

  const targets =
    CATEGORY === "all"
      ? all
      : all.filter((c) => String(c.id) === CATEGORY || c.name === CATEGORY);
  if (!targets.length) {
    throw new Error(`unknown category "${CATEGORY}"; choose: ${all.map((c) => c.name).join(" / ")} / all`);
  }

  fs.mkdirSync(OUT, { recursive: true });
  const indexPath = path.join(OUT, "index.json");
  const index = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, "utf8")) : [];
  const byId = new Map(index.map((row) => [row.id, row]));
  let collected = 0;

  for (const category of targets) {
    let offset = 0;
    for (let screen = 0; screen < SCREENS; screen += 1) {
      if (LIMIT && collected >= LIMIT) break;
      let data;
      try {
        data = await page(category.id, offset);
      } catch (error) {
        console.warn(`! ${category.name} offset ${offset}: ${error.message}`);
        break;
      }
      const items = (data.item_list ?? []).filter(
        (item) => item.image?.large_images?.length && item.aigc_image_params?.text2image_params,
      );
      console.log(`· ${category.name} offset ${offset}: ${items.length} images`);

      for (const item of items) {
        if (LIMIT && collected >= LIMIT) break;
        const record = toRecord(item);
        if (!record.id) continue;
        const dir = path.join(OUT, record.id);
        const existing = ["webp", "png", "jpg"].some((ext) => fs.existsSync(path.join(dir, `image.${ext}`)));
        if (existing && !FORCE) {
          collected += 1;
          continue;
        }
        if (DRY) {
          console.log(`  [dry] ${record.id} ${record.model.name} ${record.params.ratio} | ${record.prompt.slice(0, 40)}`);
          collected += 1;
          continue;
        }

        const url = originalImage(item);
        if (!url) {
          console.warn(`  ! ${record.id}: no original image url`);
          continue;
        }
        fs.mkdirSync(dir, { recursive: true });
        try {
          const saved = await download(url, dir);
          const file = saved.file;
          const bytes = saved.bytes;
          record.image.downloaded = { file, bytes, url, original: true };
          record.readme = "README.md";
          fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(record, null, 2));
          fs.writeFileSync(path.join(dir, "README.md"), itemReadme(record, file));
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
          collected += 1;
          console.log(`  + ${record.id} ${record.model.name} ${record.params.ratio} ${Math.round(bytes / 1024)}KB`);
        } catch (error) {
          console.warn(`  ! ${record.id}: ${error.message}`);
        }
        await sleep(DELAY);
      }
      if (!data.has_more) break;
      offset = data.next_offset ?? offset + 20;
      await sleep(DELAY);
    }
  }

  if (!DRY) {
    const rows = [...byId.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
    fs.writeFileSync(indexPath, JSON.stringify(rows, null, 2));
    console.log(`done: ${collected} processed, ${rows.length} in ${indexPath}`);
  }
}

main().catch((error) => {
  console.error(`failed: ${error.message}`);
  process.exit(1);
});
