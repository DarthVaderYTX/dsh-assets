/**
 * Design tokens shared by the chart options, the page CSS and the tables.
 *
 * The palette is deliberately document-first: one accent per series, a quiet
 * grey ink ramp, hairline grids, no shadows on data. Light and dark variants
 * resolve to the same semantic names so a single option can be recolored.
 */

export const FONT_STACK =
  '"Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

export const TOKENS = {
  light: {
    bg: "#FFFFFF",
    card: "#FFFFFF",
    ink: "#0F172A",
    muted: "#5B667A",
    faint: "#8A94A6",
    grid: "#E9EDF4",
    axis: "#D6DCE6",
    zero: "#C2CAD6",
    chip: "#F1F5F9",
    chipInk: "#334155",
    tipBg: "#0F172A",
    tipInk: "#F8FAFC",
    tipMuted: "#A8B3C4",
    focus: "#2563EB",
    annot: "#7C8798",
    band: "#64748B",
    negative: "#E55E55",
    border: "#E9EDF4",
  },
  dark: {
    bg: "#0B1220",
    card: "#111A2B",
    ink: "#E9EEF7",
    muted: "#A3AFC2",
    faint: "#7C8798",
    grid: "#1F2A3D",
    axis: "#2A3750",
    zero: "#3A4A66",
    chip: "#1B2740",
    chipInk: "#D3DCEA",
    tipBg: "#F8FAFC",
    tipInk: "#0F172A",
    tipMuted: "#5B667A",
    focus: "#60A5FA",
    annot: "#93A1B7",
    band: "#94A3B8",
    negative: "#F58B87",
    border: "#1F2A3D",
  },
};

/**
 * Categorical palettes. `feishu` is the default and follows Feishu's official
 * data-visualization design guide (数据可视化设计指南): its DS default
 * categorical palette has 14 slots that alternate light and dark hues, so
 * neighbouring series stay distinguishable for readers with colour-vision
 * deficiency. Slots 1-10 are the default series order; 11-14 are
 * near-neighbours kept for charts with more than ten series (the guide suggests
 * cycling after 14). Dark slots are the same hues lifted for the dark card.
 * `frost`, `editorial` and `vivid` remain as alternatives.
 *
 * Reference:
 * https://open.feishu.cn/document/design-specification/data-visualization/data-visualization-design-guide
 */
export const PALETTES = {
  feishu: {
    light: [
      "#3370EB", "#25B2E5", "#1BCEBF", "#27AD8E", "#BF78E9",
      "#8F61D1", "#DCA1E4", "#6DCDEB", "#288FCB", "#008280",
      "#7BC335", "#409E34", "#94B5F5", "#5D8FFF",
    ],
    dark: [
      "#769FF2", "#6DCBEE", "#66DED4", "#6EC8B3", "#D4A5F0",
      "#B495E0", "#E8C0ED", "#9DDEF2", "#6FB4DC", "#54ABAA",
      "#A7D778", "#7FBE77", "#B7CDF8", "#92B4FF",
    ],
  },
  frost: {
    light: [
      "#7CA6F2", "#5CC4B4", "#F0C264", "#F0979B", "#B79AE8",
      "#6FC6E4", "#A5CF7C", "#F0AE86", "#9AA7BB", "#E9A0C0",
    ],
    dark: [
      "#A6C4FF", "#7FDCCD", "#F6D389", "#F7B4B7", "#CBB6F5",
      "#8FD8F0", "#BEE09B", "#F6C3A5", "#B5C0D2", "#F2BBD6",
    ],
  },
  editorial: {
    light: [
      "#3D5A80", "#B65A3C", "#2F7D6F", "#A97B12", "#7A5C8E",
      "#5B7F3F", "#B0736A", "#4C7A8C", "#9C6B8E", "#6F7C8C",
    ],
    dark: [
      "#86A9CE", "#E0917A", "#6FC3B2", "#DDB55F", "#B79BCB",
      "#A3C47E", "#E0A79B", "#86B7C9", "#C99DBD", "#A9B6C6",
    ],
  },
  vivid: {
    light: [
      "#2563EB", "#0D9488", "#F59E0B", "#E11D48", "#7C3AED",
      "#0891B2", "#65A30D", "#C2410C", "#475569", "#DB2777",
    ],
    dark: [
      "#60A5FA", "#2DD4BF", "#FBBF24", "#FB7185", "#A78BFA",
      "#22D3EE", "#A3E635", "#FB923C", "#94A3B8", "#F9A8D4",
    ],
  },
};

export const DEFAULT_PALETTE = "feishu";

export function paletteNames() {
  return Object.keys(PALETTES);
}

/**
 * Sequential ramps from the same guide (10 steps, light end first): six hues
 * for single-series magnitude — funnel, colour-block and heat-like charts.
 */
export const SEQUENTIAL_RAMPS = {
  blue: ["#B5C9FE", "#9DB6F6", "#85A4EE", "#6D90E3", "#597FD7", "#436BC5", "#355BB0", "#264B9A", "#183981", "#0D2C6F"],
  plainBlue: ["#B6CBF3", "#A2B9E3", "#8EA7D3", "#7A95C1", "#6784B0", "#53719A", "#446287", "#355172", "#273F58", "#1D3145"],
  wathet: ["#A0D4F2", "#8AC3E7", "#75B1DD", "#649DCB", "#578BB9", "#4776A2", "#3C648D", "#315378", "#264463", "#1D3854"],
  green: ["#9BD8B4", "#85C99F", "#6FBA8A", "#62AC7B", "#519665", "#428151", "#386E42", "#2E5B33", "#254926", "#1E3C1D"],
  purple: ["#CCC1F2", "#BCAFE6", "#AB9DDA", "#9C8FCD", "#8479B9", "#6F66A3", "#5E5890", "#4D497C", "#3A3964", "#2C2E53"],
  gray: ["#B7CCDA", "#A6BCCB", "#94ACBC", "#869EAE", "#718897", "#5E7382", "#4F616F", "#3F505D", "#30404C", "#25343F"],
};

/** Sequential ramp used by heatmaps and data bars (7 ordered steps of blue). */
export const SEQUENTIAL = {
  light: ["#B5C9FE", "#9DB6F6", "#85A4EE", "#6D90E3", "#436BC5", "#264B9A", "#0D2C6F"],
  dark: ["#1B2534", "#273F58", "#264B9A", "#436BC5", "#6D90E3", "#9DB6F6", "#B5C9FE"],
};

/** Diverging ramp for variances and growth tables: negative red → 0 → positive blue. */
export const DIVERGING = {
  light: ["#B02500", "#CD4841", "#F2A9A3", "#F2F3F5", "#B9CDFB", "#4275E0", "#0029AD"],
  dark: ["#F58B87", "#F2A9A3", "#F5C7C3", "#2E3A4C", "#9FB9F0", "#7E9DFC", "#C3D4FB"],
};

/**
 * Function colours from the same guide — element (fill), text and the tint
 * behind it. Reserved for state; never reused as a categorical slot.
 */
export const STATUS = {
  light: {
    danger: { element: "#E55E55", text: "#CD4841", tint: "#FEF0F0" },
    warning: { element: "#E57A3C", text: "#C75F1C", tint: "#FBF4DF" },
    success: { element: "#4BA254", text: "#2D8639", tint: "#E4FAE1" },
    info: { element: "#4275E0", text: "#2C5CC5", tint: "#F0F4FF" },
  },
  dark: {
    danger: { element: "#F07A73", text: "#F5A19C", tint: "#3A2426" },
    warning: { element: "#F09A63", text: "#F5B98F", tint: "#392E22" },
    success: { element: "#6FBF79", text: "#9AD5A2", tint: "#22372A" },
    info: { element: "#6C9BFA", text: "#A8C2FF", tint: "#1D2946" },
  },
};

export const TYPE = {
  title: 17,
  subtitle: 12,
  axis: 11,
  tick: 11,
  legend: 12,
  value: 10.5,
  annot: 10.5,
  note: 11.5,
};

export const METRICS = {
  radius: 14,
  pad: 18,
  lineWidth: 2,
  symbolSize: 6,
  barRadius: 3,
  maxBarWidth: 46,
};

/** Motion is deliberately restrained: one entrance, no decorative loops. */
export const MOTION = {
  duration: 700,
  easing: "cubicOut",
  updateDuration: 300,
  updateEasing: "cubicInOut",
  barStagger: 18,
  barStaggerMax: 260,
  pointStagger: 22,
  pointStaggerMax: 300,
  pieDuration: 750,
};

export function tokens(mode) {
  return TOKENS[mode === "dark" ? "dark" : "light"];
}

export function palette(mode, name = DEFAULT_PALETTE) {
  const scheme = PALETTES[name] || PALETTES[DEFAULT_PALETTE];
  return scheme[mode === "dark" ? "dark" : "light"];
}

export function seriesColor(mode, index, explicit, name = DEFAULT_PALETTE) {
  if (explicit) return explicit;
  const colors = palette(mode, name);
  return colors[index % colors.length];
}

export function sequential(mode) {
  return SEQUENTIAL[mode === "dark" ? "dark" : "light"];
}

export function diverging(mode) {
  return DIVERGING[mode === "dark" ? "dark" : "light"];
}

export function readableInk(hex) {
  const text = String(hex).replace("#", "");
  const full =
    text.length === 3
      ? text
          .split("")
          .map((char) => char + char)
          .join("")
      : text;
  const channel = (offset) => {
    const value = parseInt(full.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  // Threshold tuned for 11–12px labels on pastel and saturated palettes.
  return luminance > 0.28 ? "#0B1220" : "#FFFFFF";
}
