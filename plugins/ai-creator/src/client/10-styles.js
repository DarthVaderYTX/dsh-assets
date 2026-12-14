/* ── styles ────────────────────────────────────────────────────────────
 * Scoped stylesheet. Surfaces, text, borders, brand, and states read the host
 * theme tokens; the panel adds only layout and its own spacing scale.
 */
const CSS = `
.ac-root {
  /*
   * Feishu design-language solid palette, scoped to the panel so the host keeps
   * its own theme: https://open.feishu.cn/document/design-specification/design-language/color
   * Neutrals N1–N6 (#1F2329 / #646A73 / #8F959E / #DEE0E3 / #F2F3F5 / #F5F6F7),
   * brand #1456F0, success/warning/danger #32A645 / #ED6D0C / #F54A45.
   */
  --dsw-alias-bg-base: #ffffff;
  --dsw-alias-bg-layer-1: #ffffff;
  --dsw-alias-bg-layer-2: #f5f6f7;
  --dsw-alias-bg-overlay: #ffffff;
  --dsw-alias-border-l1: #dee0e3;
  --dsw-alias-border-l2: #d0d3d6;
  --dsw-alias-brand-primary: #1456f0;
  --dsw-alias-label-primary: #1f2329;
  --dsw-alias-label-secondary: #646a73;
  --dsw-alias-state-success-primary: #32a645;
  --dsw-alias-state-warn-primary: #ed6d0c;
  --dsw-alias-state-error-primary: #f54a45;
  --dsw-alias-state-idle-primary: #8f959e;
  --dsw-specific-sidebar-fill: #f5f6f7;
  --ac-bg-hover: #f2f3f5;
  --ac-bg-pressed: #eff0f1;
  --ac-brand-hover: #0f47c7;
  --ac-brand-soft: #e8f0fe;
  --ac-shadow-rgb: 31 35 41;
  --ac-radius-modal: 16px;
  --ac-radius-lg: 12px;
  --ac-radius: 12px;
  --ac-radius-control: 6px;
  --ac-control: #d0d3d6;
  --ac-gap: 16px;
  height: 100%;
  min-height: 520px;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 1.5;
  overflow: hidden;
}
body[data-ds-dark-theme] .ac-root {
  --dsw-alias-bg-base: #0f1114;
  --dsw-alias-bg-layer-1: #1f2329;
  --dsw-alias-bg-layer-2: #2b2f36;
  --dsw-alias-bg-overlay: #2b2f36;
  --dsw-alias-border-l1: #373c43;
  --dsw-alias-border-l2: #51565d;
  --dsw-alias-brand-primary: #336df4;
  --dsw-alias-label-primary: #f5f6f7;
  --dsw-alias-label-secondary: #bbbfc4;
  --dsw-alias-state-success-primary: #35bd4b;
  --dsw-alias-state-warn-primary: #ff811a;
  --dsw-alias-state-error-primary: #f54a45;
  --dsw-alias-state-idle-primary: #8f959e;
  --dsw-specific-sidebar-fill: #1f2329;
  --ac-bg-hover: #2b2f36;
  --ac-bg-pressed: #31363d;
  --ac-brand-hover: #4a80ff;
  --ac-brand-soft: rgba(51, 109, 244, 0.18);
  --ac-shadow-rgb: 0 0 0;
  --ac-control: #51565d;
}
.ac-root *, .ac-root *::before, .ac-root *::after { box-sizing: border-box; }
.ac-root button, .ac-root input, .ac-root select, .ac-root textarea { font: inherit; }
.ac-glyph, .ac-nav-icon { display: block; flex: 0 0 auto; }

/* top bar */
.ac-topbar { flex: 0 0 auto; display: flex; align-items: center; gap: 16px; min-height: 62px; padding: 10px 22px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.ac-brand { display: flex; align-items: center; gap: 10px; min-width: 200px; }
.ac-brandmark { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; flex: 0 0 auto; border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); }
.ac-brandcopy { display: flex; flex-direction: column; min-width: 0; }
.ac-brandcopy strong { font-size: 14.5px; letter-spacing: -.005em; }
.ac-brandcopy span { font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ac-top-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; min-width: 0; }
.ac-rootpath { display: inline-flex; align-items: center; gap: 6px; max-width: 340px; padding: 4px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font-size: 11px; min-width: 0; }
.ac-rootpath code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ac-tabs { flex: 0 0 auto; display: flex; align-items: center; gap: 2px; padding: 6px 22px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.ac-tab { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px 9px; border-bottom: 2px solid transparent; cursor: pointer; font-size: 12.5px; font-weight: 550; white-space: nowrap; }
.ac-tab { border-radius: 6px 6px 0 0; }
.ac-tab:hover { color: var(--dsw-alias-label-primary); background: var(--ac-bg-hover); }
.ac-tab.is-active { color: var(--dsw-alias-brand-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
.ac-tab .ac-count { font-size: 10px; line-height: 1; padding: 2px 6px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.ac-tab.is-active .ac-count { background: var(--ac-brand-soft); color: var(--dsw-alias-brand-primary); }
.ac-main { flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; }
.ac-pane { flex: 1 1 auto; min-width: 0; min-height: 0; overflow: auto; padding: 20px 22px 36px; }
.ac-pane-stack { display: flex; flex-direction: column; overflow: hidden; padding: 16px 18px 0; }
.ac-split-inset { border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); overflow: hidden; margin-bottom: 18px; background: var(--dsw-alias-bg-layer-1); }
.ac-pane-split { display: flex; flex: 1 1 auto; min-height: 0; overflow: hidden; }
.ac-split-list { flex: 0 0 320px; min-width: 0; border-right: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; min-height: 0; background: var(--dsw-alias-bg-layer-1); }
.ac-split-list-head { flex: 0 0 auto; padding: 12px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; gap: 8px; }
.ac-split-list-body { flex: 1 1 auto; overflow: auto; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.ac-split-detail { flex: 1 1 auto; min-width: 0; min-height: 0; overflow: auto; padding: 20px 22px 36px; }

/* text */
.ac-kicker { display: block; margin-bottom: 4px; font-size: 10px; font-weight: 750; letter-spacing: .14em; color: var(--dsw-alias-brand-primary); text-transform: uppercase; }
.ac-title { margin: 0; font-size: 20px; letter-spacing: -.015em; }
.ac-sub { margin: 5px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; max-width: 720px; overflow-wrap: anywhere; }
.ac-hint { color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.55; }
.ac-mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11.5px; }
.ac-pagehead { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; margin-bottom: 18px; }
.ac-section { margin-top: 22px; }
.ac-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.ac-section-head h3 { margin: 0; font-size: 14px; letter-spacing: -.005em; display: inline-flex; align-items: center; gap: 7px; }
.ac-section-head p { margin: 3px 0 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }

/* stats */
.ac-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 20px; }
.ac-stat { display: flex; align-items: center; gap: 11px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); background: var(--dsw-alias-bg-layer-1); box-shadow: 0 1px 2px rgb(var(--ac-shadow-rgb) / 5%); min-width: 0; }
.ac-stat-icon { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); }
.ac-stat.is-success .ac-stat-icon { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 11%, transparent); color: var(--dsw-alias-state-success-primary); }
.ac-stat.is-warn .ac-stat-icon { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); color: var(--dsw-alias-state-warn-primary); }
.ac-stat.is-idle .ac-stat-icon { background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 11%, transparent); color: var(--dsw-alias-state-idle-primary); }
.ac-stat div { display: flex; flex-direction: column; min-width: 0; }
.ac-stat strong { font-size: 18px; line-height: 1.15; font-variant-numeric: tabular-nums; }
.ac-stat span { font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* buttons */
.ac-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 1px solid transparent; border-radius: var(--ac-radius-control); padding: 6px 12px; font-size: 12.5px; font-weight: 560; line-height: 1.25; cursor: pointer; white-space: nowrap; transition: background .15s ease, border-color .15s ease, color .15s ease, opacity .15s ease; }
.ac-btn:disabled { opacity: .55; cursor: not-allowed; }
.ac-btn-primary { background: var(--dsw-alias-brand-primary); color: #fff; }
.ac-btn-primary:hover:not(:disabled) { background: var(--ac-brand-hover); }
.ac-btn-primary:active:not(:disabled) { background: color-mix(in srgb, var(--ac-brand-hover) 88%, #000); }
.ac-btn-secondary { background: var(--dsw-alias-bg-layer-1); border-color: var(--ac-control); color: var(--dsw-alias-label-primary); }
.ac-btn-secondary:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-brand-primary); background: var(--ac-bg-hover); }
.ac-btn-danger { background: var(--dsw-alias-state-error-primary); color: #fff; }
.ac-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 86%, #000); }
.ac-btn-ghost { background: transparent; color: var(--dsw-alias-label-secondary); border-color: transparent; padding: 5px 8px; }
.ac-btn-ghost:hover:not(:disabled) { background: var(--ac-bg-hover); color: var(--dsw-alias-label-primary); }
.ac-btn-sm { padding: 4px 9px; font-size: 11.5px; border-radius: var(--ac-radius-control); }
.ac-iconbtn { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 1px solid transparent; border-radius: var(--ac-radius-control); background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.ac-iconbtn:hover:not(:disabled) { background: var(--ac-bg-hover); color: var(--dsw-alias-label-primary); }

/* badges + progress */
.ac-badge { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 550; line-height: 1.7; white-space: nowrap; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.ac-badge-brand { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); }
.ac-badge-success { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 11%, transparent); color: var(--dsw-alias-state-success-primary); }
.ac-badge-warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); color: var(--dsw-alias-state-warn-primary); }
.ac-badge-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color: var(--dsw-alias-state-error-primary); }
.ac-progress { position: relative; height: 6px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.ac-progress-fill { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); transition: width .25s ease; }
.ac-progress-fill.is-done { background: var(--dsw-alias-state-success-primary); }

/* project list */
.ac-project { display: flex; flex-direction: column; gap: 7px; width: 100%; text-align: left; padding: 10px 11px; border: 1px solid transparent; border-radius: 10px; background: transparent; color: inherit; cursor: pointer; }
.ac-project:hover { background: var(--ac-bg-hover); }
.ac-project.is-active { background: var(--ac-brand-soft); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, transparent); }
.ac-project-top { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ac-project-name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.ac-project-meta { display: flex; align-items: center; gap: 6px; justify-content: space-between; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.ac-project-progress { display: grid; grid-template-columns: minmax(0, 1fr) 32px; align-items: center; gap: 7px; }
.ac-project-progress span { font-size: 10px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; text-align: right; }

/* project detail */
.ac-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 8px; }
.ac-detail-head h2 { margin: 0; font-size: 19px; letter-spacing: -.015em; overflow-wrap: anywhere; }
.ac-meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 14px 0 0; }
.ac-meta { display: flex; flex-direction: column; gap: 2px; padding: 9px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.ac-meta span { font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.ac-meta strong { font-size: 12.5px; font-weight: 600; overflow-wrap: anywhere; }
.ac-stage-route { display: flex; flex-direction: column; gap: 2px; margin-top: 10px; }
.ac-stage { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px; border: 1px solid transparent; }
.ac-stage.is-done { color: var(--dsw-alias-label-secondary); }
button.ac-stage { appearance: none; width: 100%; font: inherit; text-align: left; color: inherit; cursor: pointer; background: transparent; }
.ac-stage.is-clickable:hover { background: var(--ac-bg-hover); }
.ac-stage.is-selected { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, transparent); background: var(--ac-brand-soft); }
.ac-stage-badges { margin-left: auto; display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.ac-stage-preview { display: flex; flex-direction: column; gap: 9px; margin: 2px 0 14px; padding: 12px 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); background: var(--dsw-alias-bg-layer-1); }
.ac-stage-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ac-stage-preview-title { font-size: 12.5px; font-weight: 600; }
.ac-stage-outputs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ac-stage-files-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ac-stage-files { display: flex; flex-wrap: wrap; gap: 6px; max-height: 160px; overflow: auto; }
.ac-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 2px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 4px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ac-stage.is-current { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent); }
.ac-stage-dot { width: 9px; height: 9px; border-radius: 50%; flex: 0 0 auto; background: var(--dsw-alias-border-l2); }
.ac-stage.is-done .ac-stage-dot { background: var(--dsw-alias-state-success-primary); }
.ac-stage.is-current .ac-stage-dot { background: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
.ac-stage-dir { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); width: 100px; flex: 0 0 auto; }
.ac-stage-label { font-size: 12px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ac-stage-badge { margin-left: auto; }
.ac-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.ac-table th { text-align: left; font-size: 10.5px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); padding: 7px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--ac-bg-hover); }
.ac-table td { padding: 7px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: middle; }
.ac-table tr:last-child td { border-bottom: 0; }
.ac-table code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; }
.ac-history { display: flex; flex-direction: column; gap: 5px; }
.ac-history-row { display: flex; align-items: center; gap: 8px; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.ac-history-row strong { color: var(--dsw-alias-label-primary); font-weight: 550; font-size: 11.5px; }
.ac-history-row time { margin-left: auto; font-size: 10.5px; white-space: nowrap; }

/* reference toolbar + grid */
.ac-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.ac-search { position: relative; flex: 1 1 260px; min-width: 180px; max-width: 380px; }
.ac-search .ac-glyph { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); color: var(--dsw-alias-label-secondary); pointer-events: none; }
.ac-input, .ac-select { height: 32px; border: 1px solid var(--ac-control); border-radius: var(--ac-radius-control); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 0 9px; font-size: 12px; outline: none; }
.ac-search .ac-input { padding-left: 30px; width: 100%; }
.ac-select { max-width: 200px; }
.ac-input:focus, .ac-select:focus, .ac-textarea:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
.ac-textarea { width: 100%; border: 1px solid var(--ac-control); border-radius: var(--ac-radius-control); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 8px 10px; font-size: 12.5px; outline: none; resize: vertical; min-height: 64px; }
.ac-toolbar-count { font-size: 11.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; margin-left: auto; }
.ac-ref-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(184px, 1fr)); gap: 12px; }
.ac-ref { display: flex; flex-direction: column; text-align: left; padding: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); background: var(--dsw-alias-bg-layer-1); color: inherit; cursor: pointer; overflow: hidden; transition: border-color .15s ease, transform .15s ease; }
.ac-ref:hover { border-color: var(--dsw-alias-brand-primary); }
.ac-ref-thumb { position: relative; aspect-ratio: 3 / 4; background: var(--dsw-alias-bg-layer-2); overflow: hidden; display: flex; align-items: center; justify-content: center; }
.ac-ref-thumb img { width: 100%; height: 100%; object-fit: contain; display: block; }
.ac-ref-placeholder { display: flex; flex-direction: column; align-items: center; gap: 5px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; text-align: center; padding: 10px; }
.ac-ref-body { display: flex; flex-direction: column; gap: 6px; padding: 9px 10px 10px; min-height: 84px; }
.ac-ref-prompt { font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.ac-ref-author { font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ac-ref-meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: auto; }

/* document + command rows */
.ac-doclist { display: flex; flex-direction: column; gap: 4px; }
.ac-docrow { display: flex; align-items: center; gap: 2px; border-radius: 8px; }
.ac-docrow:hover { background: var(--ac-bg-hover); }
.ac-doc { flex: 1 1 auto; }
.ac-doc { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 9px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); cursor: pointer; text-align: left; }
.ac-doc:hover { background: var(--ac-bg-hover); border-color: var(--dsw-alias-border-l1); }
.ac-doc-icon { color: var(--dsw-alias-label-secondary); }
.ac-doc-copy { display: flex; flex-direction: column; min-width: 0; }
.ac-doc-copy strong { font-size: 12px; font-weight: 550; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ac-doc-copy span { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ac-doc-size { margin-left: auto; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.ac-group-title { margin: 14px 0 5px; font-size: 10.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.ac-command { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); margin-bottom: 5px; }
.ac-command code { flex: 1 1 auto; min-width: 0; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ac-card { padding: 14px 15px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); background: var(--dsw-alias-bg-layer-1); box-shadow: 0 1px 2px rgb(var(--ac-shadow-rgb) / 5%); }
.ac-card + .ac-card { margin-top: 10px; }
.ac-card-title { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: 13px; font-weight: 600; }

/* project workbench */
.ac-suggestions { margin: 14px 0 0; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); background: var(--ac-bg-hover); }
.ac-suggestions-head { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--dsw-alias-brand-primary); }
.ac-suggestions ul { margin: 8px 0 0; padding-left: 18px; font-size: 12px; line-height: 1.7; color: var(--dsw-alias-label-primary); }
.ac-suggestions li { margin: 0; }
.ac-suggestions .ac-hint { margin: 8px 0 0; }
.ac-output-list { display: flex; flex-direction: column; gap: 8px; }
.ac-output { display: flex; align-items: flex-start; gap: 11px; padding: 11px 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); background: var(--dsw-alias-bg-layer-1); }
.ac-output.is-registered { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, var(--dsw-alias-border-l1)); }
.ac-output-icon { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; flex: 0 0 auto; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent); color: var(--dsw-alias-brand-primary); }
.ac-output-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ac-output-title { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
.ac-output-title strong { font-size: 12.5px; }
.ac-output-title code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.ac-output-actions { display: flex; align-items: center; gap: 3px; flex: 0 0 auto; flex-wrap: wrap; justify-content: flex-end; }
.ac-changelog { margin: 0; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); background: var(--dsw-alias-bg-layer-2); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; }
.ac-media-preview { display: flex; flex-direction: column; gap: 12px; }
.ac-media-preview img, .ac-media-preview video { max-width: 100%; max-height: 60vh; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); display: block; margin: 0 auto; }
.ac-media-preview audio { width: 100%; }
.ac-collection-preview { display: flex; flex-direction: column; gap: 10px; }

/* config center */
.ac-settings-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.ac-settings-actions { display: flex; align-items: center; gap: 8px; margin-top: 14px; }
.ac-media-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.ac-media-block { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
.ac-media-block-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.ac-media-step { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 18px; height: 18px; border-radius: 50%; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); color: var(--dsw-alias-brand-primary); font-size: 10.5px; font-weight: 700; }
.ac-media-block-head strong { font-size: 12.5px; }
.ac-media-table { display: flex; flex-direction: column; gap: 6px; }
.ac-media-thead, .ac-media-trow { display: grid; gap: 10px; align-items: center; }
.ac-media-table.is-agent .ac-media-thead, .ac-media-table.is-agent .ac-media-trow { grid-template-columns: 92px minmax(0, 1fr); }
.ac-media-table.is-engine .ac-media-thead, .ac-media-table.is-engine .ac-media-trow { grid-template-columns: 92px minmax(0, 1.15fr) minmax(0, 1fr); }
.ac-media-thead { padding: 0 10px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.ac-media-trow { padding: 7px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); }
.ac-media-kind-label { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.ac-media-table .ac-select, .ac-media-table .ac-input { width: 100%; max-width: none; }
.ac-mini { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.ac-mini > span { flex: 0 0 auto; }
.ac-mini > .ac-select, .ac-mini > .ac-input { flex: 1 1 auto; min-width: 0; height: 30px; }
.ac-mini-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.ac-media-conn { margin-top: 2px; }
.ac-media-conn .ac-field { margin-bottom: 0; }
.ac-media-cred { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
@media (max-width: 900px) {
  .ac-media-table.is-agent .ac-media-thead, .ac-media-table.is-agent .ac-media-trow,
  .ac-media-table.is-engine .ac-media-thead, .ac-media-table.is-engine .ac-media-trow { grid-template-columns: 1fr; }
  .ac-media-thead { display: none; }
}

/* context menu */
.ac-contextmenu {
  position: fixed;
  z-index: 1300;
  min-width: 200px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--ac-radius);
  background: var(--dsw-alias-bg-overlay);
  box-shadow: 0 8px 24px rgb(var(--ac-shadow-rgb) / 18%);
}
.ac-contextitem {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-radius: var(--ac-radius-control);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.ac-contextitem:hover:not(:disabled) { background: var(--ac-bg-hover); }
.ac-contextitem:disabled { opacity: .55; cursor: default; }
.ac-contextitem .ac-glyph { color: var(--dsw-alias-label-secondary); }
.ac-contextitem.is-danger { color: var(--dsw-alias-state-error-primary); }
.ac-contextitem.is-danger .ac-glyph { color: currentColor; }
.ac-contextitem.is-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }
.ac-delete-warning { display: flex; align-items: flex-start; gap: 9px; margin-bottom: 10px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent); }
.ac-delete-warning > .ac-glyph { color: var(--dsw-alias-state-error-primary); flex: 0 0 auto; margin-top: 1px; }
.ac-delete-warning strong { font-size: 12.5px; }
.ac-delete-warning p { margin: 3px 0 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); line-height: 1.6; }
.ac-check { display: flex; align-items: flex-start; gap: 7px; margin-top: 10px; font-size: 12px; line-height: 1.5; cursor: pointer; }
.ac-check input { margin: 2px 0 0; flex: 0 0 auto; }

/* modal */
.ac-modal-backdrop { position: fixed; inset: 0; z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 22px; background: rgb(var(--ac-shadow-rgb) / 46%); }
.ac-modal { display: flex; flex-direction: column; width: 100%; max-width: 720px; max-height: 88vh; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius-modal); background: var(--dsw-alias-bg-overlay); box-shadow: 0 24px 60px rgb(var(--ac-shadow-rgb) / 28%); overflow: hidden; }
.ac-modal.is-wide { max-width: 920px; }
.ac-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 14px 18px 11px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.ac-modal-head h2 { margin: 0; font-size: 15px; }
.ac-modal-head p { margin: 3px 0 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.ac-modal-body { padding: 16px 18px; overflow: auto; }
.ac-modal-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding: 11px 18px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); }
.ac-editor-bar { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; margin-right: auto; }
.ac-editor-bar .ac-select { max-width: 220px; height: 30px; }
.ac-editor-bar .ac-input { flex: 1 1 auto; min-width: 120px; height: 30px; }
.ac-preview-body { display: flex; flex-direction: column; gap: 10px; }
.ac-editor-wrap { display: flex; flex-direction: column; gap: 8px; }
.ac-editor { width: 100%; min-height: 52vh; resize: vertical; padding: 12px; border: 1px solid var(--ac-control); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11.5px; line-height: 1.6; outline: none; }
.ac-editor:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
.ac-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 13px; min-width: 0; }
.ac-field > label { font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.ac-field-hint { font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.ac-form-error { display: flex; align-items: flex-start; gap: 7px; padding: 8px 10px; margin-bottom: 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color: var(--dsw-alias-state-error-primary); border-radius: 8px; font-size: 12px; }
.ac-docpre { margin: 0; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.ac-refdetail { display: grid; grid-template-columns: minmax(0, 320px) minmax(0, 1fr); gap: 18px; }
.ac-refdetail-media { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.ac-refdetail-media .ac-kv { grid-template-columns: minmax(0, 1fr); }
.ac-refdetail-media img { width: 100%; max-height: 62vh; object-fit: contain; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); display: block; }
.ac-refdetail-copy { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ac-promptblock { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); padding: 10px 11px; }
.ac-promptblock-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
.ac-promptblock-head strong { font-size: 11.5px; }
.ac-promptblock p { margin: 0; font-size: 12px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
.ac-kv { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; font-size: 11.5px; }
.ac-kv div { display: flex; gap: 6px; min-width: 0; }
.ac-kv span { color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
.ac-kv strong { font-weight: 550; overflow-wrap: anywhere; }

.ac-root button:focus-visible, .ac-root a:focus-visible, .ac-root input:focus-visible, .ac-root select:focus-visible, .ac-root [tabindex]:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}

/* states */
.ac-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 40px 20px; text-align: center; border: 1px dashed var(--dsw-alias-border-l2); border-radius: var(--ac-radius); background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 55%, transparent); }
.ac-empty-icon { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: 11px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); margin-bottom: 2px; }
.ac-empty h3 { margin: 0; font-size: 14px; }
.ac-empty p { margin: 0; max-width: 460px; font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.55; overflow-wrap: anywhere; }
.ac-empty .ac-btn { margin-top: 6px; }
.ac-loading { display: flex; align-items: center; justify-content: center; gap: 9px; padding: 60px 20px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.ac-spinner { width: 15px; height: 15px; border-radius: 50%; border: 2px solid color-mix(in srgb, var(--dsw-alias-label-secondary) 28%, transparent); border-top-color: var(--dsw-alias-brand-primary); animation: ac-spin .8s linear infinite; }
.ac-errorbox { display: flex; flex-direction: column; align-items: center; gap: 8px; margin: 40px auto; max-width: 460px; text-align: center; }
.ac-errorbox h2 { margin: 0; font-size: 15px; }
.ac-errorbox p { margin: 0 0 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.ac-toast { position: fixed; right: 20px; bottom: 20px; z-index: 1400; display: flex; align-items: flex-start; gap: 7px; max-width: 380px; padding: 9px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ac-radius); background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); box-shadow: 0 10px 30px rgb(var(--ac-shadow-rgb) / 20%); font-size: 11.5px; }
.ac-toast.is-error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1)); color: var(--dsw-alias-state-error-primary); }
.ac-toast.is-success .ac-glyph { color: var(--dsw-alias-state-success-primary); }

@keyframes ac-spin { to { transform: rotate(360deg); } }

@media (max-width: 1080px) {
  .ac-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ac-refdetail { grid-template-columns: minmax(0, 1fr); }
  .ac-refdetail-media img { max-height: 42vh; }
}
@media (max-width: 860px) {
  .ac-pagehead { flex-direction: column; align-items: flex-start; gap: 10px; }
  .ac-pane { padding: 16px 14px 30px; }
  .ac-toolbar .ac-search { flex-basis: 100%; max-width: none; }
  .ac-pane-split { flex-direction: column; }
  .ac-split-list { flex: 0 0 auto; max-height: 42%; border-right: 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }
  .ac-meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ac-rootpath { display: none; }
  .ac-brandcopy span { display: none; }
}
`;
