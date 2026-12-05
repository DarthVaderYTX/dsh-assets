#!/usr/bin/env node
/**
 * Check the Jimeng explore source and the image sub-tabs the collector uses.
 *
 * Prints the category tree, flags image tabs (item_type 9/109), and can sample
 * one page from a tab to confirm prompts, models and original image URLs are
 * still returned. Useful when the collector starts failing after a site change.
 *
 * Usage:
 *   node scripts/check-source.mjs
 *   node scripts/check-source.mjs --scene 海报 --json
 */

import { fileURLToPath } from "node:url";
import path from "node:path";

const API = "https://jimeng.jianying.com/mweb/v1";
const REFERER = "https://jimeng.jianying.com/ai-tool/explore";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const QUERY = "?web_entry=aigc-hub&aid=513695&web_version=7.5.0&da_version=3.3.40&aigc_features=app_lip_sync";
const IMAGE_TYPES = new Set([9, 109]);

const args = parseArgs(process.argv.slice(2));
const SCENE = args.scene ? String(args.scene) : "";
const JSON_OUT = Boolean(args.json);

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

async function post(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      Referer: REFERER,
      Origin: "https://jimeng.jianying.com",
      "Accept-Language": "zh-CN,zh;q=0.9",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function ratioOf(width, height) {
  if (!width || !height) return "";
  const common = [["1:1", 1], ["4:3", 4 / 3], ["3:4", 3 / 4], ["16:9", 16 / 9], ["9:16", 9 / 16],
    ["3:2", 3 / 2], ["2:3", 2 / 3], ["21:9", 21 / 9], ["5:4", 5 / 4], ["4:5", 4 / 5]];
  const value = width / height;
  let best = null;
  for (const [label, target] of common) {
    const diff = Math.abs(value - target) / target;
    if (!best || diff < best.diff) best = { label, diff };
  }
  return best && best.diff <= 0.03 ? best.label : `${width}:${height}`;
}

async function main() {
  const tree = await post(`${API}/get_explore_category_list`, { page: "explore" });
  if (tree.ret !== "0") throw new Error(`category list: ${tree.errmsg}`);

  const categories = tree.data.category_list.map((category) => ({
    id: category.id,
    name: category.category_name,
    scenes: (category.scene_list ?? []).map((scene) => ({
      id: scene.id,
      name: scene.scene_name,
      image: (scene.item_type_list ?? []).some((type) => IMAGE_TYPES.has(type)),
    })),
  }));
  const imageTabs = categories.flatMap((category) =>
    category.scenes.filter((scene) => scene.image).map((scene) => ({ category: category.name, ...scene })),
  );

  const report = { categories, imageTabs, sample: null };

  if (SCENE) {
    const tab = imageTabs.find((item) => item.name === SCENE || String(item.id) === SCENE);
    if (!tab) throw new Error(`没有名为「${SCENE}」的图片子 tab`);
    const page = await post(`${API}/get_explore${QUERY}`, {
      offset: 0, count: 20, category_id: tab.id, feed_refer: "feed_enterauto",
    });
    if (page.ret !== "0") throw new Error(`get_explore: ${page.errmsg}`);
    const items = page.data.item_list ?? [];
    report.sample = {
      tab,
      total: items.length,
      items: items.map((item) => {
        const p = item.aigc_image_params?.text2image_params ?? {};
        const img = item.image?.large_images?.[0] ?? {};
        return {
          id: String(item.common_attr?.id ?? ""),
          model: p.model_config?.model_name ?? "",
          ratio: ratioOf(img.width, img.height),
          width: img.width ?? null,
          height: img.height ?? null,
          promptChars: (p.prompt ?? "").length,
          hasOriginal: Boolean(img.image_url),
          author: item.author?.name ?? "",
        };
      }),
    };
  }

  if (JSON_OUT) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`source: ${REFERER}`);
  console.log(`image tabs (${imageTabs.length}):`);
  for (const tab of imageTabs) console.log(`  · ${tab.category}/${tab.name} (id ${tab.id})`);
  console.log("\nall tabs:");
  for (const category of categories) {
    const scenes = category.scenes.map((scene) => `${scene.name}${scene.image ? " [图]" : ""}`).join("、");
    console.log(`  · ${category.name}: ${scenes || "—"}`);
  }
  if (report.sample) {
    const { tab, total, items } = report.sample;
    console.log(`\nsample ${tab.category}/${tab.name}: ${total} items`);
    for (const item of items.slice(0, 8)) {
      console.log(
        `  ${item.id} ${item.model || "?"} ${item.ratio} prompt=${item.promptChars}字 ` +
        `original=${item.hasOriginal ? "yes" : "no"} @${item.author || "?"}`,
      );
    }
    const missing = items.filter((item) => !item.hasOriginal).length;
    if (missing) console.log(`  ! ${missing} items lack an original URL`);
  }
  console.log("\n✓ source reachable");
}

main().catch((error) => {
  console.error(`failed: ${error.message}`);
  process.exit(2);
});
