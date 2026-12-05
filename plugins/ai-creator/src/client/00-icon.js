/* ── icons ─────────────────────────────────────────────────────────────
 * A small original glyph set plus the sidebar mark. All stroke icons inherit
 * currentColor so host theme tokens drive them.
 */
function Glyph({ name, size = 16, className = '' }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
    className: 'ac-glyph' + (className ? ' ' + className : ''),
  };
  const paths = {
    refresh: [
      h('path', { d: 'M20.5 12a8.5 8.5 0 1 1-2.6-6.1', key: 'a' }),
      h('path', { d: 'M20.5 4.5v5h-5', key: 'b' }),
    ],
    plus: [h('path', { d: 'M12 5v14M5 12h14', key: 'a' })],
    close: [h('path', { d: 'M6 6l12 12M18 6L6 18', key: 'a' })],
    search: [
      h('circle', { cx: 11, cy: 11, r: 7, key: 'a' }),
      h('path', { d: 'M20 20l-3.6-3.6', key: 'b' }),
    ],
    copy: [
      h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2, key: 'a' }),
      h('path', { d: 'M5 15V6a2 2 0 0 1 2-2h9', key: 'b' }),
    ],
    check: [h('path', { d: 'M5 13l4 4L19 7', key: 'a' })],
    folder: [
      h('path', { d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2l2 2h7.8A2.5 2.5 0 0 1 21 9.5v8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-10Z', key: 'a' }),
    ],
    image: [
      h('rect', { x: 3, y: 4.5, width: 18, height: 15, rx: 2.5, key: 'a' }),
      h('circle', { cx: 9, cy: 10, r: 1.6, key: 'b' }),
      h('path', { d: 'M4.5 17.5 9.5 13l3.6 3.4 2.7-2.4 3.7 3.5', key: 'c' }),
    ],
    doc: [
      h('path', { d: 'M7 3.5h6.5L18 8v12.5H7z', key: 'a' }),
      h('path', { d: 'M13.5 3.5V8H18M9.5 12h6M9.5 16h6', key: 'b' }),
    ],
    terminal: [
      h('path', { d: 'M4.5 6.5 10 12l-5.5 5.5', key: 'a' }),
      h('path', { d: 'M12 18h7.5', key: 'b' }),
    ],
    chevron: [h('path', { d: 'M9.5 6l6 6-6 6', key: 'a' })],
    spark: [
      h('path', { d: 'M12 3.2l1.7 4.6 4.6 1.7-4.6 1.7L12 15.8l-1.7-4.6L5.7 9.5l4.6-1.7L12 3.2Z', key: 'a' }),
      h('path', { d: 'M18.5 16.5l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7.7-1.9Z', key: 'b' }),
    ],
    external: [
      h('path', { d: 'M14.5 4.5h5v5', key: 'a' }),
      h('path', { d: 'M19 5l-7.5 7.5', key: 'b' }),
      h('path', { d: 'M12 5.5H6.5A2 2 0 0 0 4.5 7.5v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5.5', key: 'c' }),
    ],
    play: [h('path', { d: 'M8 5.5v13l10-6.5-10-6.5Z', key: 'a' })],
    warning: [
      h('path', { d: 'M12 4.5 21 19.5H3L12 4.5Z', key: 'a' }),
      h('path', { d: 'M12 10v4.5M12 17.2v.1', key: 'b' }),
    ],
    info: [
      h('circle', { cx: 12, cy: 12, r: 8.5, key: 'a' }),
      h('path', { d: 'M12 11v5.5M12 7.8v.1', key: 'b' }),
    ],
    gear: [
      h('circle', { cx: 12, cy: 12, r: 3.1, key: 'a' }),
      h('path', { d: 'M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.9 1.9M16.7 16.7l1.9 1.9M5.4 18.6l1.9-1.9M16.7 7.3l1.9-1.9', key: 'b' }),
    ],
    layers: [
      h('path', { d: 'M12 3.5 21 8l-9 4.5L3 8l9-4.5Z', key: 'a' }),
      h('path', { d: 'M4.5 12.2 12 16l7.5-3.8M4.5 16.2 12 20l7.5-3.8', key: 'b' }),
    ],
  };
  return h('svg', common, ...(paths[name] || []));
}

/** Sidebar entry mark: a framed canvas with a spark. */
function AiCreatorMark({ size = 20 }) {
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      'aria-hidden': 'true',
      focusable: 'false',
      className: 'ac-nav-icon',
    },
    h('rect', { x: 1.5, y: 1.5, width: 21, height: 21, rx: 5.5, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
    h('rect', { x: 5.2, y: 7.6, width: 10.6, height: 8.8, rx: 1.8, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 }),
    h('path', { d: 'M6.4 15.6 9 12.8l2 2.1 1.5-1.4 1.8 2.1', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    h('path', { d: 'M18.4 4.2c.35 1.5.75 1.9 2.25 2.25-1.5.35-1.9.75-2.25 2.25-.35-1.5-.75-1.9-2.25-2.25 1.5-.35 1.9-.75 2.25-2.25Z', fill: 'currentColor' }),
    h('circle', { cx: 18.3, cy: 12.6, r: 1, fill: 'currentColor' }),
  );
}
