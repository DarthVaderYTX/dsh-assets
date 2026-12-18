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
    className: 'avs-glyph' + (className ? ' ' + className : ''),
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
    split: [
      h('path', { d: 'M12 3.5v17', key: 'a' }),
      h('path', { d: 'M8.5 8 5 12l3.5 4M15.5 8 19 12l-3.5 4', key: 'b' }),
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
    film: [
      h('rect', { x: 3, y: 4.5, width: 18, height: 15, rx: 2.5, key: 'a' }),
      h('path', { d: 'M8 4.5v15M16 4.5v15M3 9.5h5M3 14.5h5M16 9.5h5M16 14.5h5', key: 'b' }),
    ],
    doc: [
      h('path', { d: 'M7 3.5h6.5L18 8v12.5H7z', key: 'a' }),
      h('path', { d: 'M13.5 3.5V8H18M9.5 12h6M9.5 16h6', key: 'b' }),
    ],
    spark: [
      h('path', { d: 'M12 3.2l1.7 4.6 4.6 1.7-4.6 1.7L12 15.8l-1.7-4.6L5.7 9.5l4.6-1.7L12 3.2Z', key: 'a' }),
      h('path', { d: 'M18.5 16.5l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7.7-1.9Z', key: 'b' }),
    ],
    play: [h('path', { d: 'M8 5.5v13l10-6.5-10-6.5Z', key: 'a' })],
    pause: [
      h('path', { d: 'M8.5 5.5v13M15.5 5.5v13', key: 'a' }),
    ],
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
    trash: [
      h('path', { d: 'M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7', key: 'a' }),
      h('path', { d: 'M6.5 7l.8 11.2A1.8 1.8 0 0 0 9.1 20h5.8a1.8 1.8 0 0 0 1.8-1.8L17.5 7M10 11v5M14 11v5', key: 'b' }),
    ],
    pencil: [
      h('path', { d: 'M4.5 19.5l.9-4.2L16.6 4.1a1.6 1.6 0 0 1 2.3 0l1 1a1.6 1.6 0 0 1 0 2.3L8.7 18.6l-4.2.9Z', key: 'a' }),
      h('path', { d: 'M14.8 5.9l3.3 3.3', key: 'b' }),
    ],
    chevronLeft: [h('path', { d: 'M14.5 6l-6 6 6 6', key: 'a' })],
    chevronRight: [h('path', { d: 'M9.5 6l6 6-6 6', key: 'a' })],
    chevronDown: [h('path', { d: 'M6 9.5l6 6 6-6', key: 'a' })],
    chevronUp: [h('path', { d: 'M6 14.5l6-6 6 6', key: 'a' })],
    arrowUp: [h('path', { d: 'M12 19V5M6 11l6-6 6 6', key: 'a' })],
    arrowDown: [h('path', { d: 'M12 5v14M6 13l6 6 6-6', key: 'a' })],
    undo: [
      h('path', { d: 'M9 14 4.5 9.5 9 5', key: 'a' }),
      h('path', { d: 'M4.5 9.5H14a5.5 5.5 0 0 1 0 11H9', key: 'b' }),
    ],
    redo: [
      h('path', { d: 'M15 14l4.5-4.5L15 5', key: 'a' }),
      h('path', { d: 'M19.5 9.5H10a5.5 5.5 0 0 0 0 11h5', key: 'b' }),
    ],
    zoomIn: [
      h('circle', { cx: 11, cy: 11, r: 7, key: 'a' }),
      h('path', { d: 'M20 20l-3.6-3.6M8 11h6M11 8v6', key: 'b' }),
    ],
    zoomOut: [
      h('circle', { cx: 11, cy: 11, r: 7, key: 'a' }),
      h('path', { d: 'M20 20l-3.6-3.6M8 11h6', key: 'b' }),
    ],
    dots: [
      h('circle', { cx: 5.5, cy: 12, r: 1.3, fill: 'currentColor', stroke: 'none', key: 'a' }),
      h('circle', { cx: 12, cy: 12, r: 1.3, fill: 'currentColor', stroke: 'none', key: 'b' }),
      h('circle', { cx: 18.5, cy: 12, r: 1.3, fill: 'currentColor', stroke: 'none', key: 'c' }),
    ],
    upload: [
      h('path', { d: 'M12 16V4.5M8 8l4-3.5 4 3.5', key: 'a' }),
      h('path', { d: 'M5 15.5v2A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5v-2', key: 'b' }),
    ],
    audio: [
      h('path', { d: 'M4 10v4M8 7v10M12 4.5v15M16 7.5v9M20 10v4', key: 'a' }),
    ],
    key: [
      h('circle', { cx: 8, cy: 15.5, r: 4, key: 'a' }),
      h('path', { d: 'M11 12.5 20 3.5M16.5 7l3 3M14 9.5l2 2', key: 'b' }),
    ],
    lock: [
      h('rect', { x: 5, y: 10.5, width: 14, height: 9.5, rx: 2, key: 'a' }),
      h('path', { d: 'M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2', key: 'b' }),
    ],
    clock: [
      h('circle', { cx: 12, cy: 12, r: 8.5, key: 'a' }),
      h('path', { d: 'M12 7.5V12l3 2', key: 'b' }),
    ],
    external: [
      h('path', { d: 'M14.5 4.5h5v5', key: 'a' }),
      h('path', { d: 'M19 5l-7.5 7.5', key: 'b' }),
      h('path', { d: 'M12 5.5H6.5A2 2 0 0 0 4.5 7.5v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5.5', key: 'c' }),
    ],
    grid: [
      h('rect', { x: 4, y: 4, width: 7, height: 7, rx: 1.6, key: 'a' }),
      h('rect', { x: 13, y: 4, width: 7, height: 7, rx: 1.6, key: 'b' }),
      h('rect', { x: 4, y: 13, width: 7, height: 7, rx: 1.6, key: 'c' }),
      h('rect', { x: 13, y: 13, width: 7, height: 7, rx: 1.6, key: 'd' }),
    ],
    list: [
      h('path', { d: 'M9 6.5h11M9 12h11M9 17.5h11', key: 'a' }),
      h('path', { d: 'M4.5 6.5h.1M4.5 12h.1M4.5 17.5h.1', key: 'b' }),
    ],
    eye: [
      h('path', { d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z', key: 'a' }),
      h('circle', { cx: 12, cy: 12, r: 2.8, key: 'b' }),
    ],
    star: [
      h('path', { d: 'M12 3.6l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.6Z', key: 'a' }),
    ],
    untitled: [
      h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3, key: 'a' }),
      h('path', { d: 'M8.5 9.5h7M8.5 13h7M8.5 16.5h4', key: 'b' }),
    ],
  };
  return h('svg', common, ...(paths[name] || []));
}

/** Sidebar entry mark: an original clapperboard with a play mark and spark. */
function AvsMark({ size = 20 }) {
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      'aria-hidden': 'true',
      focusable: 'false',
      className: 'avs-nav-icon',
    },
    h('rect', { x: 2, y: 8.6, width: 20, height: 11.9, rx: 3, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7 }),
    h('path', { d: 'M3.2 8.6 20.4 4.7l.8 3.1L4.4 11.7Z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
    h('path', { d: 'M9.7 12.4v5l4.6-2.5Z', fill: 'currentColor' }),
    h('path', { d: 'M17.4 2.5c.35 1.4.7 1.75 2.1 2.1-1.4.35-1.75.7-2.1 2.1-.35-1.4-.7-1.75-2.1-2.1 1.4-.35 2.1-.7 2.1-2.1Z', fill: 'currentColor' }),
  );
}
