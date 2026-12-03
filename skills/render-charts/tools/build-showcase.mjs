/**
 * Build the grouped showcase page (`charts-showcase.html` inside this skill).
 *
 * Everything the skill ships lives inside its own directory, so the demo page
 * is written next to SKILL.md rather than into the repo root. This is a
 * demo/documentation artifact, not part of the rendering pipeline: every card
 * is produced by the normal build + figure path. Run from anywhere:
 *
 *     node skills/render-charts/tools/build-showcase.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSpec } from "../src/spec.mjs";
import { buildChart } from "../src/build-chart.mjs";
import { figureHtml, styles } from "../src/html.mjs";
import { DIVERGING, PALETTES, SEQUENTIAL, SEQUENTIAL_RAMPS, STATUS } from "../src/theme.mjs";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SECTIONS = [
  ["trend", "趋势与时间", "看一个指标随时间怎么变。时间轴会按跨度自动选择日期粒度，折线可以平滑但不允许过冲。", [
    ["line", "折线图", "line", "多系列、目标线、缺失值断线"],
    ["area", "面积图", "area", "强调体量，默认从 0 起"],
    ["time-series", "时间轴折线", "x.type: time", "ISO 日期自动分档，区间标注"],
  ]],
  ["compare", "对比与构成", "分类之间比大小、看总量由什么组成、把两个量纲放在一起。", [
    ["bar", "分组柱状图", "bar", "同一指标多个系列并排"],
    ["stacked-bar", "堆叠柱状图", "bar + stack", "看每个分类的构成"],
    ["ranking", "排名柱状图", "bar + sort: desc", "排序 + 直接标数值"],
    ["combo", "双轴组合图", "bar + line + axis: y2", "两个量纲，两侧都标口径"],
  ]],
  ["distribute", "分布与关系", "两个指标是否相关、密度集中在哪里。", [
    ["scatter", "气泡图", "bubble", "x、y 之外用面积编码第三维"],
    ["heatmap", "热力图", "heatmap", "两个维度的强度，7 档离散色阶"],
  ]],
  ["share", "占比与拆解", "单一时点的构成，以及一个总量如何被各项变化推到另一个总量。", [
    ["donut", "环形图", "donut", "中心放合计，适合 ≤6 类"],
    ["pie", "饼图", "pie", "分类少、加总等于整体时使用"],
    ["waterfall", "瀑布图", "waterfall", "期初 → 增减 → 期末"],
  ]],
  ["data", "数据与明细", "精确数值、多列对比、需要排序筛选时用表格；图表也可以把底层数据表一起展开。", [
    ["table", "交互表格", "table", "排序、搜索、分页、合计、条件着色、CSV"],
    ["attached-table", "图 + 数据表", "data_table: true", "同一张卡片里，图下面直接列出数据"],
    ["csv", "CSV 直出折线", "data.csv", "路径相对配置文件"],
  ]],
];

const CSS = `
.sc-page { max-width: 940px; margin: 0 auto; padding: 56px 28px 88px; }
.sc-page a { color: var(--rc-focus); text-decoration-color: color-mix(in srgb, var(--rc-focus) 45%, transparent); text-underline-offset: 2px; }
.sc-page a:hover { text-decoration-color: currentColor; }
.sc-topline { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.sc-title { margin: 16px 0 14px; font-size: 34px; line-height: 1.18; letter-spacing: -0.025em; font-weight: 650; }
.sc-lede { margin: 0; max-width: 640px; font-size: 15px; line-height: 1.65; color: var(--rc-muted); }
.sc-facts { display: flex; gap: 18px; flex-wrap: wrap; margin-top: 18px; font-size: 12px; color: var(--rc-faint); }
.sc-facts b { color: var(--rc-chip-ink); font-weight: 600; }
.sc-cta { appearance: none; border: 1px solid var(--rc-grid); background: var(--rc-card); color: var(--rc-chip-ink); font: inherit; font-size: 12.5px; padding: 7px 13px; border-radius: 999px; cursor: pointer; flex: none; }
.sc-cta:hover { background: var(--rc-chip); }
.sc-nav { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 26px; }
.sc-nav a { font-size: 12px; padding: 6px 11px; border-radius: 999px; background: var(--rc-chip); color: var(--rc-chip-ink); text-decoration: none; }
.sc-nav a:hover { background: var(--rc-grid); }
.sc-section { margin-top: 46px; padding-top: 24px; border-top: 1px solid var(--rc-grid); scroll-margin-top: 24px; }
.sc-sechead { display: flex; align-items: baseline; gap: 10px; }
.sc-num { font-size: 11px; font-variant-numeric: tabular-nums; letter-spacing: 0.06em; color: var(--rc-faint); }
.sc-section h2 { margin: 0; font-size: 15px; letter-spacing: 0.01em; color: var(--rc-ink); font-weight: 600; }
.sc-section > p { margin: 6px 0 22px; font-size: 13.5px; color: var(--rc-muted); max-width: 640px; }
.sc-item { margin-bottom: 30px; }
.sc-type { display: flex; align-items: baseline; gap: 8px; margin: 0 0 8px; font-size: 12px; color: var(--rc-muted); }
.sc-type code { font-size: 11.5px; padding: 1px 6px; border-radius: 5px; background: var(--rc-chip); color: var(--rc-chip-ink); }
.sc-type span { color: var(--rc-faint); }
.sc-footer { margin-top: 66px; padding-top: 20px; border-top: 1px solid var(--rc-grid); font-size: 12px; line-height: 1.9; color: var(--rc-faint); }
.sc-footer code { font-size: 11.5px; color: var(--rc-chip-ink); }
.pf-block { margin: 24px 0 6px; }
.sc-section h3 { margin: 0 0 4px; font-size: 13px; font-weight: 600; color: var(--rc-ink); }
.sc-section h3 span { margin-left: 8px; font-size: 11.5px; font-weight: 400; color: var(--rc-faint); }
.pf-note { margin: 0 0 12px; font-size: 12.5px; line-height: 1.6; color: var(--rc-muted); max-width: 680px; }
.pf-row { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 5px; margin-bottom: 6px; }
.pf-cell { border: 1px solid var(--rc-grid); border-radius: 8px; overflow: hidden; background: var(--rc-card); }
.pf-chip { height: 52px; }
.pf-meta { display: flex; flex-direction: column; gap: 1px; padding: 5px 6px; }
.pf-idx { font-size: 9.5px; letter-spacing: 0.06em; color: var(--rc-faint); }
.pf-hex { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 9.5px; color: var(--rc-chip-ink); }
.pf-sub { margin: 16px 0 8px; font-size: 11.5px; letter-spacing: 0.04em; color: var(--rc-faint); }
.pf-ramprow { display: grid; grid-template-columns: 132px 1fr; gap: 12px; align-items: center; margin-bottom: 7px; }
.pf-rampname { font-size: 12px; color: var(--rc-chip-ink); }
.pf-rampname em { font-style: normal; font-size: 11px; color: var(--rc-faint); margin-left: 5px; }
.pf-ramp { display: grid; grid-template-columns: repeat(10, 1fr); gap: 3px; }
.pf-ramp .pf-cell { border-radius: 4px; }
.pf-ramp .pf-chip { height: 28px; }
.pf-ends { display: flex; justify-content: space-between; margin: 2px 1px 0; font-size: 11px; color: var(--rc-faint); }
.pf-alt { display: grid; grid-template-columns: 132px 1fr; gap: 12px; align-items: center; margin-top: 9px; }
.pf-altname { font-size: 12px; color: var(--rc-chip-ink); }
.pf-status { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 6px; }
.pf-status .pf-card { border: 1px solid var(--rc-grid); border-radius: 10px; overflow: hidden; background: var(--rc-card); }
.pf-status .pf-big { height: 54px; display: flex; align-items: center; justify-content: center; font-size: 12.5px; font-weight: 600; color: #FFFFFF; }
.pf-status .pf-body { padding: 9px 10px 10px; font-size: 11px; color: var(--rc-muted); display: grid; gap: 5px; }
.pf-status .pf-body code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--rc-chip-ink); }
.pf-tint { padding: 4px 7px; border-radius: 6px; color: var(--rc-chip-ink); }
`;

const TOGGLE = `
<script>
(function () {
  var button = document.querySelector("[data-sc-theme]");
  if (!button) return;
  function setTheme(mode) {
    document.documentElement.dataset.theme = mode;
    var figures = document.querySelectorAll(".rc-figure");
    for (var i = 0; i < figures.length; i++) {
      figures[i].dataset.theme = mode;
      if (figures[i].__rcRecolor) figures[i].__rcRecolor();
    }
    document.querySelectorAll("[data-rc-action='theme']").forEach(function (btn) {
      btn.textContent = mode === "dark" ? "浅色" : "深色";
    });
    button.textContent = mode === "dark" ? "切换浅色" : "切换深色";
  }
  button.addEventListener("click", function () {
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });
  if (/[?&]theme=dark/.test(window.location.search)) setTheme("dark");
})();
</script>
`;

const PALETTE_SOURCE = "https://open.feishu.cn/document/design-specification/data-visualization/data-visualization-design-guide";
const STATUS_LABELS = { danger: "Danger 危险", warning: "Warning 警告", success: "Success 成功", info: "Info 信息" };
const RAMP_LABELS = {
  blue: ["Blue", "蓝色"],
  plainBlue: ["Plain Blue", "浅蓝"],
  wathet: ["Wathet", "水蓝"],
  green: ["Green", "绿色"],
  purple: ["Purple", "紫色"],
  gray: ["Gray", "灰色"],
};

function swatchRow(colors, prefix = "") {
  return `<div class="pf-row">${colors
    .map((hex, position) => {
      const slot = String(position + 1).padStart(2, "0");
      return `<div class="pf-cell" title="${prefix}${slot} ${hex}"><div class="pf-chip" style="background:${hex}"></div><div class="pf-meta"><span class="pf-idx">${slot}</span><code class="pf-hex">${hex}</code></div></div>`;
    })
    .join("")}</div>`;
}

function rampChips(colors) {
  return `<div class="pf-ramp">${colors.map((hex) => `<div class="pf-cell" title="${hex}"><div class="pf-chip" style="background:${hex}"></div></div>`).join("")}</div>`;
}

const paletteSection = `
<section class="sc-section" id="palette">
  <div class="sc-sechead"><span class="sc-num">00</span><h2>色板与图例</h2></div>
  <p>色板取自飞书<a href="${PALETTE_SOURCE}" target="_blank" rel="noreferrer">《数据可视化设计指南》</a>：分类色只做区分、顺序色表达大小、发散色表达正负、功能色只表示状态。默认分类色板 <code>feishu</code> 按序取色、超过 14 类循环，下面每张图的系列色都来自它。</p>

  <div class="pf-block">
    <h3>分类色板 · Categorical<span>feishu（默认）· 14 个色位 · 明暗交替</span></h3>
    <p class="pf-note">第一行浅色主题、第二行深色主题。单系列用 01，多系列按 02、03… 顺序取；相邻色位一亮一暗，色弱读者也能分开。另外三套备选色板只换系列色。</p>
    ${swatchRow(PALETTES.feishu.light, "cat")}
    ${swatchRow(PALETTES.feishu.dark, "cat")}
    ${["frost", "editorial", "vivid"].map((name) => `<div class="pf-alt"><span class="pf-altname">${name}</span>${rampChips(PALETTES[name].light)}</div>`).join("")}
  </div>

  <div class="pf-block">
    <h3>顺序色板 · Sequential<span>6 条 × 10 档，浅 → 深</span></h3>
    <p class="pf-note">同一色相由浅到深表示单一量的大小，用于热力图、数据条、漏斗与色块图。悬停色块可看十六进制。</p>
    ${Object.entries(SEQUENTIAL_RAMPS)
      .map(([key, steps]) => `<div class="pf-ramprow"><span class="pf-rampname">${RAMP_LABELS[key][0]}<em>${RAMP_LABELS[key][1]}</em></span>${rampChips(steps)}</div>`)
      .join("")}
    <p class="pf-sub">热力图与数据条实际使用的 7 档（Blue）：第一行浅色主题，第二行深色主题（深底上由暗到亮）。</p>
    ${swatchRow(SEQUENTIAL.light, "seq")}
    ${swatchRow(SEQUENTIAL.dark, "seq")}
  </div>

  <div class="pf-block">
    <h3>发散色板 · Diverging<span>负向 → 0 → 正向，以 0 为中心</span></h3>
    <p class="pf-note">表格条件格式与瀑布图的语义色：负值红、零为中性灰、正值蓝；不按 min–max 铺满，避免把 +3% 染成「差」。</p>
    ${swatchRow(DIVERGING.light, "div")}
    ${swatchRow(DIVERGING.dark, "div")}
    <div class="pf-ends"><span>− 负向</span><span>0</span><span>正向 +</span></div>
  </div>

  <div class="pf-block">
    <h3>功能色 · Function<span>只表示状态，不进分类色序</span></h3>
    <p class="pf-note">填充用于图元，文字色用于小字与标签，底色用于提示与卡片背景。</p>
    <div class="pf-status">
      ${Object.entries(STATUS.light)
        .map(([name, color]) => `<div class="pf-card"><div class="pf-big" style="background:${color.element}">${STATUS_LABELS[name]}</div><div class="pf-body"><span>填充 <code>${color.element}</code></span><span>文字 <code>${color.text}</code></span><span class="pf-tint" style="background:${color.tint}">底色 <code>${color.tint}</code></span></div></div>`)
        .join("")}
    </div>
  </div>
</section>`;

const figures = {};
let index = 0;
for (const [, , , items] of SECTIONS) {
  for (const [name] of items) {
    index += 1;
    figures[name] = figureHtml(buildChart(loadSpec(path.join(SKILL, "templates", `${name}.yaml`))), { index });
  }
}

const cards = SECTIONS.map(([anchor, title, note, items], position) => {
  const blocks = items
    .map(([name, label, code, hint]) => `<div class="sc-item"><p class="sc-type">${label} <code>${code}</code> <span>${hint}</span></p>${figures[name]}</div>`)
    .join("");
  return `<section class="sc-section" id="${anchor}"><div class="sc-sechead"><span class="sc-num">${String(position + 1).padStart(2, "0")}</span><h2>${title}</h2></div><p>${note}</p>${blocks}</section>`;
}).join("\n");

const nav = ["#palette", ...SECTIONS.map(([anchor]) => `#${anchor}`)]
  .map((href, position) => `<a href="${href}">${position === 0 ? "色板与图例" : SECTIONS[position - 1][1]}</a>`)
  .join("");
const css = fs.readFileSync(path.join(SKILL, "assets/page.css"), "utf8");
const runtime = fs.readFileSync(path.join(SKILL, "assets/runtime.js"), "utf8");
const echarts = fs.readFileSync(path.join(SKILL, "vendor/echarts.min.cjs"), "utf8");

const html = `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>render-charts · 图表与表格总览</title>
<style>
${styles()}
${css}
${CSS}
</style>
</head>
<body class="rc-page">
<main class="sc-page">
  <header>
    <div class="sc-topline">
      <p class="rc-eyebrow">render-charts · 样式总览</p>
      <button type="button" class="sc-cta" data-sc-theme>切换深色</button>
    </div>
    <h1 class="sc-title">一套文档视觉语言，<br>${index} 种图表与表格表达</h1>
    <p class="sc-lede">下面每一项都由同一份 YAML 配置、同一套色板与排版规则渲染，引擎是 Apache ECharts 6；分类、顺序、发散与功能色取自飞书《数据可视化设计指南》。图表有入场与悬停动画，悬浮看数值、点图例开关系列；表格可以排序、搜索、分页、导出 CSV。</p>
    <div class="sc-facts">
      <span><b>${index}</b> 项</span>
      <span><b>6</b> 组主题</span>
      <span><b>飞书</b> 数据可视化色板</span>
      <span>静态 HTML · 可离线打开</span>
      <span>ECharts 6 · 无外部请求</span>
    </div>
    <nav class="sc-nav">${nav}</nav>
  </header>
  ${paletteSection}
  ${cards}
  <footer class="sc-footer">
    生成：<code>node tools/build-showcase.mjs</code>（分组展示版）或 <code>node bin/render-charts.mjs --gallery templates -o gallery.html</code>（平铺版）。<br>
    配置在 <code>templates/</code>，字段与规则见 <code>references/spec.md</code>、<code>references/chart-selection.md</code>。
  </footer>
</main>
<script>
${echarts}
</script>
<script>
${runtime}
</script>
${TOGGLE}
</body>
</html>
`;

const target = path.join(SKILL, "charts-showcase.html");
fs.writeFileSync(target, html, "utf8");
console.log("written", target, fs.statSync(target).size);
