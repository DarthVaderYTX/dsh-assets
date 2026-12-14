    const THEME_PRESETS = [
      { id: 'default', label: 'theme.default', hint: 'theme.defaultHint', colors: ['#64748b', '#94a3b8', '#cbd5e1'] },
      { id: 'blue', label: 'theme.blue', hint: 'theme.blueHint', colors: ['#2563eb', '#60a5fa', '#dbeafe'] },
      { id: 'emerald', label: 'theme.emerald', hint: 'theme.emeraldHint', colors: ['#059669', '#34d399', '#d1fae5'] },
      { id: 'amber', label: 'theme.amber', hint: 'theme.amberHint', colors: ['#b45309', '#f59e0b', '#fef3c7'] },
      { id: 'violet', label: 'theme.violet', hint: 'theme.violetHint', colors: ['#6d28d9', '#a78bfa', '#ede9fe'] },
      { id: 'rose', label: 'theme.rose', hint: 'theme.roseHint', colors: ['#be123c', '#fb7185', '#ffe4e6'] },
    ];

    const ICON_PATHS = {
      plus: ['M12 5v14', 'M5 12h14'],
      edit: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
      trash: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6'],
      play: ['M8 5.5v13L19 12Z'],
      stop: ['M7 6h10v12H7Z'],
      search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3'],
      refresh: ['M20 6v5h-5', 'M4 18v-5h5', 'M5.6 9A7.5 7.5 0 0 1 19 7l1 4', 'M18.4 15A7.5 7.5 0 0 1 5 17l-1-4'],
      upload: ['M12 16V4', 'm7 9 5-5 5 5', 'M5 20h14'],
      file: ['M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z', 'M14 3v5h5'],
      layers: ['m12 3 9 5-9 5-9-5Z', 'm3 12 9 5 9-5', 'm3 16 9 5 9-5'],
      database: ['M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3Z', 'M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6'],
      x: ['M6 6l12 12', 'M18 6 6 18'],
      'chevron-down': ['m6 9 6 6 6-6'],
      check: ['m5 12 4.5 4.5L19 7'],
      alert: ['M12 9v4', 'M12 17h.01', 'M10.3 3.9 2.4 18a2 2 0 0 0 1.8 3h15.6a2 2 0 0 0 1.8-3L13.7 3.9a2 2 0 0 0-3.4 0Z'],
      clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7v5l3 2'],
      'arrow-up': ['M12 19V5', 'm5 12 7-7 7 7'],
      'arrow-down': ['M12 5v14', 'm19 12-7 7-7-7'],
      terminal: ['m4 17 6-6-6-6', 'M12 19h8'],
      folder: ['M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z'],
      list: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
      cube: ['m12 3 9 5v8l-9 5-9-5V8Z', 'm3 8 9 5 9-5', 'M12 13v8'],
      save: ['M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z', 'M17 21v-8H7v8', 'M7 3v5h8'],
      download: ['M12 4v12', 'm7 11 5 5 5-5', 'M5 20h14'],
      palette: ['M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H13a2 2 0 0 1 0-4h4a4 4 0 0 0 0-8Z', 'M7.5 9h.01', 'M10.5 6.5h.01', 'M15 7h.01'],
      info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 11v5', 'M12 8h.01'],
      external: ['M14 4h6v6', 'M20 4 10 14', 'M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5'],
      grip: ['M9 6h.01', 'M15 6h.01', 'M9 12h.01', 'M15 12h.01', 'M9 18h.01', 'M15 18h.01'],
      copy: ['M9 9h10v10H9z', 'M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1'],
      settings: ['M4 7h16', 'M4 17h16', 'M8 4v6', 'M16 14v6'],
    };
    const FILLED_ICONS = new Set(['play', 'stop']);

    const CSS = `
.th-root {
  --th-radius: 13px;
  height: 100%;
  min-height: 520px;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.5;
  overflow: hidden;
}
.th-root[data-theme="blue"] { --dsw-alias-brand-primary: #2563eb; --th-theme-accent: #2563eb; }
.th-root[data-theme="emerald"] { --dsw-alias-brand-primary: #059669; --th-theme-accent: #059669; }
.th-root[data-theme="amber"] { --dsw-alias-brand-primary: #b45309; --th-theme-accent: #b45309; }
.th-root[data-theme="violet"] { --dsw-alias-brand-primary: #6d28d9; --th-theme-accent: #6d28d9; }
.th-root[data-theme="rose"] { --dsw-alias-brand-primary: #be123c; --th-theme-accent: #be123c; }
.th-root:not([data-theme="default"]) .th-topbar { background: linear-gradient(180deg, color-mix(in srgb, var(--th-theme-accent) 8%, var(--dsw-alias-bg-layer-1)), var(--dsw-alias-bg-layer-1) 62%); }
.th-root:not([data-theme="default"]) .th-tab.is-active { box-shadow: 0 1px 3px rgba(15, 23, 42, .10), inset 0 -2px 0 var(--th-theme-accent); }
.th-root:not([data-theme="default"]) .th-card:hover,
.th-root:not([data-theme="default"]) .th-taskcard:hover { border-color: color-mix(in srgb, var(--th-theme-accent) 38%, var(--dsw-alias-border-l2)); }
.th-root *, .th-root *::before, .th-root *::after { box-sizing: border-box; }
.th-root button, .th-root input, .th-root textarea, .th-root select { font: inherit; }
.th-nav-icon { display: block; }
.th-topbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 22px;
  min-height: 66px;
  padding: 12px 26px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.th-brand { display: flex; align-items: center; gap: 11px; min-width: 210px; }
.th-brandmark { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; flex: 0 0 auto; }
.th-logo-svg { display: block; }
.th-brandcopy { display: flex; flex-direction: column; gap: 1px; }
.th-brandcopy strong { font-size: 15px; letter-spacing: 0.01em; }
.th-brandcopy span { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.th-tabs { display: flex; align-items: center; gap: 3px; padding: 4px; border-radius: 11px; background: var(--dsw-alias-bg-layer-2); }
.th-tab {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 13px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 550;
  transition: background .15s ease, color .15s ease, border-color .15s ease;
}
.th-tab:hover { color: var(--dsw-alias-label-primary); }
.th-tab.is-active {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  border-color: var(--dsw-alias-border-l1);
  box-shadow: 0 1px 3px rgba(15, 23, 42, .10);
}
.th-tab-count { font-size: 11px; line-height: 1; padding: 2px 6px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.th-tab.is-active .th-tab-count { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, transparent); color: var(--dsw-alias-brand-primary); }
.th-top-actions { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.th-language-select { height: 29px; padding: 0 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 11px; cursor: pointer; }
.th-language-select:hover { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.th-language-select:disabled { opacity: .6; cursor: wait; }
.th-saving { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.th-main { flex: 1 1 auto; min-height: 0; overflow: auto; }
.th-page { width: min(1180px, calc(100% - 48px)); margin: 0 auto; padding: 30px 0 64px; }
.th-pagehead { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-bottom: 24px; }
.th-pagehead-copy { min-width: 0; }
.th-kicker { display: block; margin-bottom: 6px; font-size: 10px; font-weight: 750; letter-spacing: .16em; color: var(--dsw-alias-brand-primary); }
.th-pagehead h1 { margin: 0; font-size: 27px; line-height: 1.2; letter-spacing: -.02em; }
.th-pagehead p { margin: 7px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; max-width: 760px; }
.th-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
.th-stat { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: var(--th-radius); }
.th-stat-icon { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); flex: 0 0 auto; }
.th-stat-icon.is-running { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); color: var(--dsw-alias-state-warn-primary); }
.th-stat-icon.is-template { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 11%, transparent); color: var(--dsw-alias-state-success-primary); }
.th-stat-icon.is-dataset { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 10%, transparent); color: var(--dsw-alias-label-secondary); }
.th-stat div { display: flex; flex-direction: column; gap: 1px; }
.th-stat strong { font-size: 20px; line-height: 1.1; font-variant-numeric: tabular-nums; }
.th-stat span { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.th-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin: 20px 0 16px; }
.th-search { position: relative; flex: 1 1 320px; max-width: 430px; }
.th-search .th-icon { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--dsw-alias-label-secondary); pointer-events: none; }
.th-search .th-input { padding-left: 34px; }
.th-toolbar-count { font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.th-segmented { display: flex; align-items: center; gap: 2px; padding: 3px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 9px; overflow: auto; }
.th-segment { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); border-radius: 6px; padding: 5px 9px; font-size: 11.5px; cursor: pointer; white-space: nowrap; }
.th-segment:hover { color: var(--dsw-alias-label-primary); }
.th-segment.is-active { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); color: var(--dsw-alias-brand-primary); font-weight: 600; }
.th-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; border: 1px solid transparent; border-radius: 8px; padding: 7px 12px; font-size: 13px; font-weight: 560; line-height: 1.25; cursor: pointer; white-space: nowrap; transition: background .15s ease, border-color .15s ease, color .15s ease, opacity .15s ease; }
.th-btn:disabled { opacity: .55; cursor: not-allowed; }
.th-btn-sm { padding: 5px 9px; font-size: 11.5px; border-radius: 7px; }
.th-btn-primary { background: var(--dsw-alias-brand-primary); color: #fff; }
.th-btn-primary:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 88%, #000); }
.th-btn-secondary { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l1); color: var(--dsw-alias-label-primary); }
.th-btn-secondary:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.th-btn-ghost { background: transparent; color: var(--dsw-alias-label-secondary); }
.th-btn-ghost:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.th-btn-danger { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 25%, transparent); color: var(--dsw-alias-state-error-primary); }
.th-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 18%, transparent); }
.th-iconbtn { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 29px; height: 29px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; transition: background .15s ease, color .15s ease; }
.th-iconbtn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.th-iconbtn:disabled { opacity: .35; cursor: not-allowed; }
.th-danger-hover:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.th-input, .th-select, .th-textarea {
  width: 100%;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  padding: 8px 10px;
  font-size: 13px;
  outline: none;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.th-select { appearance: auto; }
.th-textarea { resize: vertical; min-height: 58px; }
.th-input::placeholder, .th-textarea::placeholder { color: color-mix(in srgb, var(--dsw-alias-label-secondary) 68%, transparent); }
.th-input:focus, .th-select:focus, .th-textarea:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 15%, transparent); }
.th-mono { font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; font-size: 12px; }
.th-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.th-field-label { font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); display: inline-flex; gap: 3px; }
.th-required { color: var(--dsw-alias-state-error-primary); }
.th-field-hint { font-size: 10.5px; color: var(--dsw-alias-label-secondary); line-height: 1.4; }
.th-form { display: flex; flex-direction: column; gap: 18px; }
.th-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; }
.th-span-2 { grid-column: span 2; }
.th-form-error { display: flex; align-items: flex-start; gap: 8px; padding: 9px 11px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color: var(--dsw-alias-state-error-primary); border-radius: 8px; font-size: 12px; }
.th-section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin: 4px 0 10px; }
.th-section-head-tight { margin-top: 2px; }
.th-section-head h3 { margin: 0; font-size: 14px; }
.th-section-head p { margin: 3px 0 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.th-section-subhint { opacity: .82; }
.th-hintline { display: flex; align-items: flex-start; gap: 7px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
.th-docs-page { max-width: 1100px; }
.th-docs-actions { display: flex; align-items: center; gap: 8px; }
.th-docs-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
.th-docs-state { color: var(--dsw-alias-label-secondary); }
.th-docs-state.is-dirty { color: #b7791f; font-weight: 600; }
.th-docs-hint { margin-left: auto; font-size: 10px; }
.th-docs-editor { width: 100%; min-height: 58vh; resize: vertical; box-sizing: border-box; padding: 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11.5px; line-height: 1.65; tab-size: 2; }
.th-docs-editor:focus { outline: none; border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); }
.th-docs-readonly { margin: 0; min-height: 58vh; max-height: 70vh; overflow: auto; box-sizing: border-box; padding: 18px 20px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12.5px; line-height: 1.7; }
.th-markdown { max-width: 900px; }
.th-markdown h1, .th-markdown h2, .th-markdown h3, .th-markdown h4, .th-markdown h5, .th-markdown h6 { margin: 1.2em 0 .5em; line-height: 1.3; color: var(--dsw-alias-label-primary); }
.th-markdown h1 { font-size: 24px; }
.th-markdown h2 { font-size: 19px; border-bottom: 1px solid var(--dsw-alias-border-l1); padding-bottom: 5px; }
.th-markdown h3 { font-size: 15.5px; }
.th-markdown h4 { font-size: 13.5px; }
.th-markdown p { margin: .65em 0; }
.th-markdown ul, .th-markdown ol { margin: .6em 0; padding-left: 1.7em; }
.th-markdown li { margin: .25em 0; }
.th-markdown li > p { margin: .2em 0; }
.th-markdown code { padding: 1px 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .9em; }
.th-markdown pre { margin: .8em 0; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); overflow: auto; }
.th-markdown pre code { padding: 0; background: transparent; font-size: 11px; line-height: 1.6; }
.th-markdown blockquote { margin: .8em 0; padding: 2px 0 2px 12px; border-left: 3px solid var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-secondary); }
.th-markdown hr { margin: 1.2em 0; border: 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.th-markdown a { color: var(--dsw-alias-brand-primary); text-decoration: none; }
.th-markdown a:hover { text-decoration: underline; }
.th-markdown table { width: 100%; margin: .8em 0; border-collapse: collapse; font-size: 11.5px; }
.th-markdown th, .th-markdown td { padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); text-align: left; vertical-align: top; }
.th-markdown th { background: var(--dsw-alias-bg-layer-2); font-weight: 650; }
.th-markdown > :first-child { margin-top: 0; }
.th-markdown > :last-child { margin-bottom: 0; }
.th-docs-loading { display: flex; align-items: center; justify-content: center; min-height: 220px; }
.th-workspace-bundle { display: flex; flex-direction: column; gap: 7px; padding: 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
.th-workspace-bundle-head { display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-primary); font-size: 11.5px; }
.th-workspace-bundle-head > .th-icon { color: var(--dsw-alias-brand-primary); }
.th-workspace-bundle p { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.5; }
.th-workspace-check { display: grid; grid-template-columns: 16px auto; align-items: center; gap: 3px 7px; color: var(--dsw-alias-label-primary); font-size: 11px; cursor: pointer; }
.th-workspace-check input { margin: 0; accent-color: var(--dsw-alias-brand-primary); }
.th-workspace-check em { grid-column: 2; color: var(--dsw-alias-label-secondary); font-style: normal; font-size: 10px; }
.th-workspace-bundle-actions { display: flex; flex-wrap: wrap; gap: 7px; }
.th-workspace-preview { display: flex; align-items: flex-start; gap: 8px; padding: 10px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.th-workspace-preview > .th-icon { color: var(--dsw-alias-brand-primary); flex: 0 0 auto; margin-top: 1px; }
.th-workspace-preview div { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.th-workspace-preview span { font-size: 10px; }
.th-workspace-preview code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.th-workspace-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.th-workspace-actions > span { color: var(--dsw-alias-label-secondary); font-size: 10.5px; overflow-wrap: anywhere; }
.th-danger-zone { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 11px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, var(--dsw-alias-border-l1)); border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, transparent); }
.th-danger-title { display: flex; align-items: center; gap: 7px; color: var(--dsw-alias-state-error-primary); font-size: 12px; }
.th-danger-zone p { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.55; }
.th-danger-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.th-groups { display: flex; flex-direction: column; gap: 12px; }
.th-group { border: 1px solid var(--dsw-alias-border-l1); border-left-width: 3px; border-radius: 11px; padding: 13px 14px; background: var(--dsw-alias-bg-layer-2); }
.th-group-control { border-left-color: var(--dsw-alias-brand-primary); }
.th-group-treatment { border-left-color: var(--dsw-alias-state-success-primary); }
.th-group-head { display: flex; align-items: center; gap: 10px; }
.th-group-id { display: inline-flex; align-items: center; gap: 7px; flex: 0 0 auto; }
.th-role-badge { display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; letter-spacing: .02em; }
.th-role-badge.is-control { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, transparent); color: var(--dsw-alias-brand-primary); }
.th-role-badge.is-treatment { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 13%, transparent); color: var(--dsw-alias-state-success-primary); }
.th-group-order { font-size: 10px; color: var(--dsw-alias-label-secondary); }
.th-group-name { max-width: 320px; background: var(--dsw-alias-bg-layer-1); }
.th-lock-note { font-size: 10px; color: var(--dsw-alias-label-secondary); }
.th-group-head .th-iconbtn { margin-left: auto; }
.th-group-template { margin-top: 10px; max-width: 520px; }
.th-group-dataset { display: inline-flex; align-items: center; gap: 5px; margin-top: 6px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.th-template-pick { display: flex; align-items: center; gap: 6px; }
.th-template-pick .th-select { flex: 1 1 auto; min-width: 0; }
.th-group-params { margin-top: 10px; display: flex; flex-direction: column; gap: 5px; }
.th-group-params-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.th-group-params-head strong { font-size: 11.5px; }
.th-group-params-head span { color: var(--dsw-alias-label-secondary); font-size: 10px; }
.th-task-params .th-param-labels, .th-task-params .th-param-row { grid-template-columns: minmax(110px, .65fr) minmax(130px, 1fr) minmax(150px, 1.25fr); }
.th-param-keycell { display: flex; align-items: center; gap: 5px; min-width: 0; }
.th-param-row .th-select.th-port-type { padding: 6px 6px; font-size: 10px; }
.th-preview-params .th-param-labels, .th-preview-params .th-param-row { grid-template-columns: minmax(100px, .6fr) 92px minmax(120px, .9fr) minmax(140px, 1.1fr); }
.th-template-parameters { display: flex; flex-direction: column; gap: 8px; }
.th-param-key { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-brand-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-param-default { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-param-description { font-size: 10px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-stagecfg-list { margin-top: 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.th-stagecfg-labels, .th-stagecfg { display: grid; grid-template-columns: 28px minmax(92px, .7fr) minmax(200px, 2fr); align-items: center; gap: 8px; padding: 7px 9px; }
.th-stagecfg-labels { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 650; }
.th-stagecfg + .th-stagecfg { border-top: 1px solid var(--dsw-alias-border-l1); }
.th-stagecfg-index { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.th-stagecfg-name { display: flex; flex-direction: column; min-width: 0; }
.th-stagecfg-name strong { font-size: 11.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-stagecfg .th-input { padding: 6px 8px; font-size: 11px; }
.th-group-hint { margin-top: 10px; padding: 12px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; color: var(--dsw-alias-label-secondary); font-size: 11px; text-align: center; }
.th-add-group { width: 100%; display: flex; align-items: center; justify-content: center; gap: 7px; padding: 11px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 12px; transition: border-color .15s ease, color .15s ease, background .15s ease; }
.th-add-group:hover { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 4%, transparent); }
.th-pipeline-add { position: relative; display: flex; flex-direction: column; gap: 6px; }
.th-pipeline-add .th-btn { width: 100%; justify-content: center; }
.th-stage-menu { display: flex; flex-direction: column; max-height: 260px; overflow: auto; padding: 4px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 12px 28px rgba(15, 23, 42, .18); }
.th-stage-menu-item { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 7px 9px; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-primary); cursor: pointer; text-align: left; }
.th-stage-menu-item:hover { background: var(--dsw-alias-bg-layer-2); }
.th-stage-menu-item strong { font-size: 11.5px; font-weight: 600; }
.th-stage-menu-item span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 9.5px; color: var(--dsw-alias-label-secondary); }
.th-stage-menu-empty { padding: 10px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); text-align: center; }
.th-commandarea { min-height: 88px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; line-height: 1.6; }
.th-stagecfg-command { min-height: 46px; padding: 6px 8px; font-size: 11px; }
.th-param-empty { padding: 11px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; color: var(--dsw-alias-label-secondary); font-size: 11px; text-align: center; }
.th-param-list { border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.th-param-labels, .th-param-row { display: grid; grid-template-columns: minmax(96px, .55fr) 92px minmax(110px, .9fr) minmax(140px, 1.2fr) 30px; align-items: center; gap: 8px; padding: 7px 9px; }
.th-param-labels { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 650; }
.th-param-row + .th-param-row { border-top: 1px solid var(--dsw-alias-border-l1); }
.th-param-row .th-input { padding: 6px 8px; font-size: 11px; }
.th-stagebuilder { list-style: none; display: flex; flex-direction: column; gap: 0; margin: 0; padding: 0; }
.th-stagebuilder-item { position: relative; display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 10px; padding-bottom: 12px; }
.th-stagebuilder-item:not(:last-child)::before { content: ""; position: absolute; left: 16px; top: 28px; bottom: -2px; width: 1px; background: var(--dsw-alias-border-l2); }
.th-stagebuilder-index { display: inline-flex; align-items: flex-start; justify-content: center; padding-top: 9px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-brand-primary); font-weight: 700; }
.th-stagebuilder-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); padding: 11px 12px; transition: border-color .15s ease, box-shadow .15s ease, opacity .15s ease; }
.th-stagebuilder-item.is-dragging .th-stagebuilder-card { opacity: .35; border-style: dashed; }
.th-stagebuilder-item.is-drag-over .th-stagebuilder-card { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 20%, transparent); }
.th-drag-ghost { position: fixed; z-index: 3000; opacity: .68; pointer-events: none; box-shadow: 0 18px 44px rgba(15, 23, 42, .26); background: var(--dsw-alias-bg-layer-1, #fff); }
.th-drag-handle { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; color: var(--dsw-alias-label-secondary); cursor: grab; flex: 0 0 auto; }
.th-drag-handle:hover { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-brand-primary); }
.th-drag-handle:active { cursor: grabbing; }
.th-drag-handle .th-icon { stroke-width: 2.8; }
.th-stagebuilder-top { display: flex; align-items: center; gap: 9px; }
.th-stagebuilder-tools { margin-left: auto; display: flex; align-items: center; gap: 1px; }
.th-stage-io { margin-top: 10px; display: flex; flex-direction: column; gap: 5px; }
.th-stage-io-head { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; color: var(--dsw-alias-label-secondary); font-size: 10px; }
.th-stage-io-head strong { font-size: 10.5px; color: var(--dsw-alias-label-primary); }
.th-stage-io-head span { font-size: 9.5px; line-height: 1.4; }
.th-stage-io-head .th-btn { margin-left: auto; }
.th-output-map-list { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.th-port-list { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.th-port-labels, .th-port-row { display: grid; grid-template-columns: minmax(110px, .9fr) minmax(150px, 1.3fr) 30px; gap: 8px; align-items: center; padding: 6px 8px; }
.th-port-labels.is-input, .th-port-row.is-input { grid-template-columns: minmax(110px, .9fr) 96px 58px minmax(120px, 1.1fr) 30px; }
.th-port-labels.is-parameter, .th-port-row.is-parameter { grid-template-columns: minmax(100px, .8fr) 96px minmax(96px, .85fr) minmax(110px, 1fr) 30px; }
.th-port-labels { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 9.5px; font-weight: 650; }
.th-port-row + .th-port-row { border-top: 1px solid var(--dsw-alias-border-l1); }
.th-port-row .th-input { padding: 6px 8px; font-size: 10.5px; }
.th-port-type { padding: 5px 6px; font-size: 10px; }
.th-port-required { display: inline-flex; align-items: center; justify-content: center; }
.th-port-required input { width: 13px; height: 13px; margin: 0; accent-color: var(--dsw-alias-brand-primary); }
.th-output-map-labels.is-output, .th-output-map-row.is-output { grid-template-columns: minmax(130px, 1.1fr) minmax(100px, .8fr) 96px 30px; }
.th-command-head { display: flex; align-items: flex-end; gap: 10px; }
.th-command-title { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; color: var(--dsw-alias-label-secondary); font-size: 10px; }
.th-command-title strong { color: var(--dsw-alias-label-primary); font-size: 10.5px; }
.th-command-timeout { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.th-command-timeout .th-input { width: 82px; padding: 5px 8px; font-size: 11px; }
.th-builtin-hint { display: flex; flex-direction: column; gap: 4px; margin-top: 2px; font-size: 9.5px; color: var(--dsw-alias-label-secondary); }
.th-builtin-hint > div:first-child { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.th-builtin-hint strong { color: var(--dsw-alias-label-primary); font-size: 10px; }
.th-builtin-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.th-builtin-chip { padding: 0 5px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; background: var(--dsw-alias-bg-layer-2); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 9px; color: var(--dsw-alias-label-secondary); }
.th-port-type-badge { font-style: normal; padding: 0 5px; border-radius: 5px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); font-size: 9px; font-weight: 600; }
.th-port-optional { font-style: normal; font-size: 9px; color: var(--dsw-alias-label-secondary); }
.th-binding-default.is-error { color: var(--dsw-alias-state-error-primary); }
.th-asset-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
.th-asset-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.th-asset-meta > span { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.th-asset-name { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-primary); }
.th-asset-kind { font-style: normal; padding: 0 5px; border-radius: 5px; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); color: var(--dsw-alias-state-success-primary); font-size: 9px; font-weight: 600; }
.th-asset-actions { margin-left: auto; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.th-asset-empty { font-size: 10px; color: var(--dsw-alias-label-secondary); }
.th-binding-list { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.th-binding-labels, .th-binding-row { display: grid; grid-template-columns: minmax(110px, .8fr) minmax(170px, 1.3fr) auto; gap: 8px; align-items: center; padding: 6px 8px; }
.th-binding-labels { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 9.5px; font-weight: 650; }
.th-binding-row + .th-binding-row { border-top: 1px solid var(--dsw-alias-border-l1); }
.th-binding-row .th-select { padding: 6px 8px; font-size: 10.5px; min-width: 0; }
.th-binding-name { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-binding-default { font-size: 9.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-binding-row.is-invalid .th-select { border-color: var(--dsw-alias-state-error-primary); }
.th-output-map-labels, .th-output-map-row { display: grid; grid-template-columns: minmax(150px, 1.25fr) minmax(120px, .8fr) 30px; gap: 8px; align-items: center; padding: 6px 8px; }
.th-output-map-labels { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 9.5px; font-weight: 650; }
.th-output-map-row + .th-output-map-row { border-top: 1px solid var(--dsw-alias-border-l1); }
.th-output-map-row .th-input { padding: 6px 8px; font-size: 10.5px; }
.th-input-source { display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 10px; cursor: pointer; }
.th-input-source-empty { font-size: 10px; color: var(--dsw-alias-label-secondary); }
.th-detected-format { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding-top: 2px; }
.th-dropzone { display: flex; align-items: center; gap: 12px; padding: 13px 16px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); cursor: pointer; transition: border-color .15s ease, background .15s ease; }
.th-dropzone:hover, .th-dropzone.is-dragging { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent); }
.th-dropzone > .th-icon { color: var(--dsw-alias-brand-primary); flex: 0 0 auto; }
.th-dropzone-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.th-dropzone-copy strong { color: var(--dsw-alias-label-primary); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-dropzone-copy span { font-size: 10.5px; }
.th-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; clip-path: inset(50%); }
.th-dataset-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.th-dataset-editor, .th-dataset-preview { min-width: 0; }
.th-codearea { min-height: 286px; max-height: 430px; font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; font-size: 11.5px; line-height: 1.6; tab-size: 2; white-space: pre; }
.th-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.th-preview-head h3 { margin: 0; font-size: 13px; }
.th-preview-head span { font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.th-table-wrap { border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; overflow: auto; max-height: 330px; background: var(--dsw-alias-bg-layer-1); }
.th-table { border-collapse: separate; border-spacing: 0; width: 100%; font-size: 11px; }
.th-table th { position: sticky; top: 0; z-index: 1; text-align: left; padding: 7px 9px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-weight: 650; white-space: nowrap; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.th-table td { padding: 6px 9px; border-bottom: 1px solid var(--dsw-alias-border-l1); max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
.th-table tr:last-child td { border-bottom: 0; }
.th-table tbody tr:hover td { background: var(--dsw-alias-bg-layer-2); }
.th-preview-empty { display: flex; align-items: center; justify-content: center; min-height: 180px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 9px; padding: 20px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; text-align: center; }
.th-parse-error { display: flex; align-items: flex-start; gap: 7px; padding: 9px 11px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color: var(--dsw-alias-state-error-primary); font-size: 11px; }
.th-card-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.th-card { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: var(--th-radius); padding: 15px 16px; min-width: 0; transition: border-color .15s ease, transform .15s ease, box-shadow .15s ease; }
.th-card:hover { border-color: var(--dsw-alias-border-l2); box-shadow: 0 12px 32px rgba(15, 23, 42, .07); }
.th-clickable-card { cursor: pointer; }
.th-card-head { display: flex; align-items: flex-start; gap: 12px; }
.th-card-title { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.th-card-glyph { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 10px; flex: 0 0 auto; }
.th-card-glyph.is-template { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); }
.th-card-glyph.is-dataset { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }
.th-card-glyph.is-stage { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); }
.th-stage-ref { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.th-stage-ref-name { font-size: 12.5px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-stage-ref-desc { font-size: 10px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-stage-ref-command { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-stage-output-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.th-stage-output-chip { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 9.5px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); }
.th-stage-no-output { font-size: 9.5px; color: var(--dsw-alias-label-secondary); font-style: italic; }
.th-card-title h3 { margin: 0; font-size: 14px; line-height: 1.35; overflow-wrap: anywhere; }
.th-card-title p { margin: 3px 0 0; font-size: 11px; color: var(--dsw-alias-label-secondary); line-height: 1.45; overflow-wrap: anywhere; }
.th-card-actions { margin-left: auto; display: flex; align-items: center; gap: 3px; flex: 0 0 auto; }
.th-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 13px; padding-top: 11px; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.th-template-preview { display: flex; flex-direction: column; gap: 14px; }
.th-preview-stage-list { list-style: none; display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; }
.th-preview-stage { display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 10px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.th-preview-stage-index { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; font-weight: 700; color: var(--dsw-alias-brand-primary); padding-top: 2px; }
.th-preview-stage-body { min-width: 0; }
.th-preview-stage-title { display: flex; flex-direction: column; gap: 2px; }
.th-preview-stage-title strong { font-size: 12.5px; }
.th-preview-stage-title span { font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.th-preview-command { display: flex; align-items: flex-start; gap: 6px; margin-top: 8px; color: var(--dsw-alias-label-secondary); }
.th-preview-command code { min-width: 0; padding: 3px 6px; border-radius: 5px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.th-preview-args { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 6px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.th-preview-args span { font-weight: 650; }
.th-preview-args code { padding: 2px 5px; border-radius: 5px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.th-preview-args em { font-style: normal; opacity: .7; }
.th-dataset-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 10px; margin-top: 12px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.th-format-pill { display: inline-flex; padding: 1px 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); font-size: 9.5px; font-weight: 700; letter-spacing: .03em; }
.th-source-name { display: inline-flex; align-items: center; gap: 3px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-column-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 10px; }
.th-column-chip { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 9.5px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
.th-column-chip.is-more { font-family: inherit; color: var(--dsw-alias-brand-primary); border-color: transparent; background: transparent; }
.th-task-grid { display: flex; flex-direction: column; gap: 11px; }
.th-taskcard { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: var(--th-radius); padding: 15px 16px; cursor: pointer; transition: border-color .15s ease, box-shadow .15s ease; }
.th-taskcard:hover { border-color: var(--dsw-alias-border-l2); box-shadow: 0 10px 28px rgba(15, 23, 42, .06); }
.th-taskcard-actions { cursor: default; }
.th-taskcard-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
.th-taskcard-title { appearance: none; border: 0; background: transparent; color: inherit; display: flex; align-items: flex-start; gap: 11px; padding: 0; text-align: left; cursor: pointer; min-width: 0; flex: 1 1 auto; }
.th-taskcard-glyph { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); flex: 0 0 auto; }
.th-taskcard-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.th-taskcard-copy strong { font-size: 15px; line-height: 1.35; overflow-wrap: anywhere; }
.th-taskcard-copy span { font-size: 11.5px; color: var(--dsw-alias-label-secondary); line-height: 1.45; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.th-taskcard-meta { display: flex; flex-wrap: wrap; gap: 7px 15px; margin-top: 11px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.th-taskcard-meta span { display: inline-flex; align-items: center; gap: 4px; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-taskcard-groups { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; }
.th-group-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); font-size: 9.5px; color: var(--dsw-alias-label-secondary); }
.th-group-chip em { font-style: normal; color: var(--dsw-alias-label-primary); max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-taskcard-params { margin-top: 9px; padding-top: 8px; border-top: 1px dashed var(--dsw-alias-border-l1); display: flex; flex-direction: column; gap: 5px; }
.th-taskcard-params-head { display: flex; align-items: center; gap: 5px; color: var(--dsw-alias-label-secondary); font-size: 9.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
.th-taskcard-param-groups { display: flex; flex-direction: column; gap: 4px; }
.th-taskcard-param-group { display: flex; align-items: flex-start; gap: 7px; min-width: 0; }
.th-taskcard-param-group-name { flex: 0 0 auto; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 9.5px; font-weight: 600; }
.th-param-value-list { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
.th-param-value-chip { display: inline-block; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 9.5px; line-height: 1.5; }
.th-role-dot { width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto; background: var(--dsw-alias-brand-primary); }
.th-group-chip.is-treatment .th-role-dot, .th-role-dot.is-treatment { background: var(--dsw-alias-state-success-primary); }
.th-role-dot.is-control { background: var(--dsw-alias-brand-primary); }
.th-taskcard-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); }
.th-taskcard-runmeta { font-size: 10.5px; color: var(--dsw-alias-label-secondary); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-taskcard-actions { display: flex; align-items: center; gap: 3px; flex: 0 0 auto; }
.th-badge { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 650; white-space: nowrap; }
.th-badge-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.th-badge-idle { color: var(--dsw-alias-label-secondary); background: color-mix(in srgb, var(--dsw-alias-label-secondary) 10%, transparent); }
.th-badge-pending { color: var(--dsw-alias-label-secondary); background: color-mix(in srgb, var(--dsw-alias-label-secondary) 9%, transparent); }
.th-badge-running { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); }
.th-badge-running .th-badge-dot { animation: th-pulse 1.2s ease-in-out infinite; }
.th-badge-completed { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 11%, transparent); }
.th-badge-failed { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.th-badge-stopped { color: var(--dsw-alias-label-secondary); background: color-mix(in srgb, var(--dsw-alias-label-secondary) 10%, transparent); }
.th-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 58px 22px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: var(--th-radius); background: var(--dsw-alias-bg-layer-1); }
.th-empty-icon { display: inline-flex; align-items: center; justify-content: center; width: 50px; height: 50px; border-radius: 14px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); margin-bottom: 13px; }
.th-empty h3 { margin: 0; font-size: 15px; }
.th-empty p { margin: 5px 0 16px; color: var(--dsw-alias-label-secondary); font-size: 12px; max-width: 450px; }
.th-theme-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.th-theme-card { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; transition: border-color .15s ease, background .15s ease; }
.th-theme-card:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.th-theme-card.is-active { border-color: var(--th-theme-accent, var(--dsw-alias-brand-primary)); background: color-mix(in srgb, var(--th-theme-accent, var(--dsw-alias-brand-primary)) 7%, var(--dsw-alias-bg-layer-1)); }
.th-theme-card:disabled { opacity: .65; cursor: wait; }
.th-theme-swatch { width: 46px; height: 34px; flex: 0 0 auto; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l1); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .25); }
.th-theme-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.th-theme-copy strong { font-size: 11.5px; }
.th-theme-copy span { color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.35; }
.th-theme-check { margin-left: auto; display: inline-flex; align-items: center; gap: 3px; color: var(--th-theme-accent, var(--dsw-alias-brand-primary)); font-size: 9.5px; font-weight: 650; white-space: nowrap; }
.th-modal-backdrop { position: fixed; inset: 0; z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15, 23, 42, .44); backdrop-filter: blur(2px); }
.th-modal { width: 100%; max-height: min(90vh, 960px); display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l2); border-radius: 15px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); box-shadow: 0 32px 90px rgba(15, 23, 42, .30); overflow: hidden; }
.th-modal-head { flex: 0 0 auto; display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 17px 20px 13px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.th-modal-title { min-width: 0; }
.th-modal-title h2 { margin: 0; font-size: 17px; line-height: 1.3; overflow-wrap: anywhere; }
.th-modal-title p { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.45; }
.th-modal-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 18px 20px; }
.th-modal-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 11px 20px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); }
.th-footer-spacer { flex: 1 1 auto; }
.th-confirm-note { display: flex; align-items: flex-start; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.th-detail { display: flex; flex-direction: column; gap: 16px; }
.th-detail-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.th-detail-stat { display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); border-radius: 9px; min-width: 0; }
.th-detail-stat span { font-size: 10px; color: var(--dsw-alias-label-secondary); }
.th-detail-stat strong { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-detail-groups { display: flex; flex-direction: column; gap: 7px; }
.th-detail-group { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-left-width: 3px; border-radius: 8px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.th-detail-group.is-control { border-left-color: var(--dsw-alias-brand-primary); }
.th-detail-group.is-treatment { border-left-color: var(--dsw-alias-state-success-primary); }
.th-detail-dataset { display: inline-flex; align-items: center; gap: 4px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.th-detail-group > strong { font-size: 12px; white-space: nowrap; }
.th-detail-group > span:not(.th-role-badge):not(.th-badge):not(.th-progressbar) { font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.th-detail-progress-text { font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.th-detail-progressbar { width: 96px; flex: 0 0 auto; }
.th-detail-commands { display: flex; gap: 5px; overflow: hidden; margin-left: auto; max-width: 42%; }
.th-detail-commands code { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9.5px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border-radius: 4px; padding: 2px 5px; }
.th-run-select { max-width: 250px; }
.th-run { display: flex; flex-direction: column; gap: 10px; }
.th-run-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 28px 16px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; color: var(--dsw-alias-label-secondary); font-size: 12px; text-align: center; }
.th-run-empty p { margin: 0; }
.th-run-summary { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 13px; }
.th-run-actions { margin-left: auto; display: flex; align-items: center; gap: 4px; }
.th-run-message { font-size: 12px; font-weight: 550; }
.th-run-meta { font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.th-run-cwd { display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; min-width: 0; }
.th-run-cwd code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.th-run-results-label { flex: 0 0 auto; font-size: 9px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; }
.th-live-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); font-size: 9.5px; font-weight: 650; }
.th-live-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; animation: th-pulse 1.1s ease-in-out infinite; }
.th-run-groups { display: flex; flex-direction: column; gap: 8px; }
.th-rungroup { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.th-rungroup-running { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, var(--dsw-alias-border-l1)); }
.th-rungroup-failed { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, var(--dsw-alias-border-l1)); }
.th-rungroup-head { display: flex; align-items: center; gap: 8px; width: 100%; padding: 9px 11px; border: 0; background: var(--dsw-alias-bg-layer-2); color: inherit; cursor: pointer; text-align: left; }
.th-rungroup-head:hover { background: var(--dsw-alias-bg-layer-1); }
.th-chevron { transition: transform .15s ease; color: var(--dsw-alias-label-secondary); }
.th-chevron.is-open { transform: rotate(180deg); }
.th-rungroup-name { font-size: 12px; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-role-chip { font-size: 9px; font-weight: 650; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; padding: 1px 6px; }
.th-rungroup-count { margin-left: auto; font-size: 9.5px; color: var(--dsw-alias-label-secondary); }
.th-progressbar { position: relative; height: 4px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--dsw-alias-label-secondary) 16%, transparent); }
.th-progressbar > span { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); transition: width .25s ease; }
.th-rungroup-progress { height: 3px; background: color-mix(in srgb, var(--dsw-alias-label-secondary) 12%, transparent); }
.th-rungroup-progress > span { display: block; height: 100%; background: var(--dsw-alias-brand-primary); transition: width .25s ease; }
.th-rungroup-completed .th-rungroup-progress > span { background: var(--dsw-alias-state-success-primary); }
.th-rungroup-failed .th-rungroup-progress > span { background: var(--dsw-alias-state-error-primary); }
.th-rungroup-body { padding: 0 11px 8px; }
.th-runstage { padding: 9px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.th-runstage-head { display: flex; align-items: flex-start; gap: 9px; }
.th-stage-state { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; flex: 0 0 auto; margin-top: 1px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.th-stage-state.is-running { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); color: var(--dsw-alias-brand-primary); }
.th-stage-state.is-completed { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 13%, transparent); color: var(--dsw-alias-state-success-primary); }
.th-stage-state.is-failed { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 13%, transparent); color: var(--dsw-alias-state-error-primary); }
.th-stage-state.is-stopped { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 11%, transparent); }
.th-runstage-main { flex: 1 1 auto; min-width: 0; }
.th-runstage-title { display: flex; align-items: baseline; gap: 8px; }
.th-runstage-title strong { font-size: 11.5px; font-weight: 600; }
.th-runstage-time { font-size: 9.5px; color: var(--dsw-alias-label-secondary); }
.th-command { display: block; margin-top: 2px; font-size: 10px; color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.th-runstage-actions { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.th-exit { font-size: 9.5px; color: var(--dsw-alias-label-secondary); padding: 2px 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); }
.th-exit.is-ok { color: var(--dsw-alias-state-success-primary); }
.th-exit.is-bad { color: var(--dsw-alias-state-error-primary); }
.th-log { display: flex; flex-direction: column; gap: 12px; }
.th-log-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.th-log-command { max-width: 100%; padding: 3px 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; overflow-wrap: anywhere; }
.th-log-tabs { display: inline-flex; align-self: flex-start; gap: 3px; padding: 3px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); }
.th-log-tab { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); padding: 4px 11px; border-radius: 5px; cursor: pointer; font-size: 10.5px; font-weight: 600; }
.th-log-tab:hover { color: var(--dsw-alias-label-primary); }
.th-log-tab.is-active { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-brand-primary); box-shadow: 0 1px 2px rgba(15, 23, 42, .14); }
.th-log-pre { margin: 0; min-height: 240px; max-height: 52vh; overflow: auto; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.th-output-panel { display: flex; flex-direction: column; gap: 9px; }
.th-output-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.th-output-dir { display: flex; align-items: flex-start; gap: 7px; min-width: 0; color: var(--dsw-alias-label-secondary); }
.th-output-dir > .th-icon { color: var(--dsw-alias-brand-primary); flex: 0 0 auto; margin-top: 1px; }
.th-output-dir div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.th-output-dir span { font-size: 9px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; }
.th-output-dir code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.th-output-dir em { font-style: normal; font-size: 10px; color: var(--dsw-alias-label-secondary); line-height: 1.45; }
.th-output-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; min-height: 180px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 9px; color: var(--dsw-alias-label-secondary); font-size: 11px; text-align: center; }
.th-output-list { border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; overflow: auto; max-height: 46vh; background: var(--dsw-alias-bg-layer-1); }
.th-output-row { display: flex; align-items: center; gap: 2px; padding-right: 7px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.th-output-row:last-child { border-bottom: 0; }
.th-output-row:hover { background: var(--dsw-alias-bg-layer-2); }
.th-output-file { flex: 1 1 auto; min-width: 0; display: grid; grid-template-columns: 16px minmax(0, 1fr) auto auto; align-items: center; gap: 8px; border: 0; background: transparent; color: var(--dsw-alias-label-primary); padding: 8px; text-align: left; cursor: pointer; }
.th-output-file > .th-icon { color: var(--dsw-alias-label-secondary); }
.th-output-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; }
.th-output-file em { font-style: normal; color: var(--dsw-alias-label-secondary); font-size: 9.5px; white-space: nowrap; }
.th-output-time { color: var(--dsw-alias-label-secondary); font-size: 9.5px; white-space: nowrap; }
.th-output-download { color: var(--dsw-alias-label-secondary); text-decoration: none; flex: 0 0 auto; }
.th-output-preview { display: flex; flex-direction: column; gap: 9px; }
.th-output-preview-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
.th-output-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.th-output-preview-head .th-output-download { margin-left: auto; }
.th-output-pre { margin: 0; min-height: 260px; max-height: 50vh; overflow: auto; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.th-mini-spinner { width: 11px; height: 11px; border: 1.5px solid color-mix(in srgb, currentColor 26%, transparent); border-top-color: currentColor; border-radius: 50%; animation: th-spin .8s linear infinite; display: inline-block; }
.th-mini-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; display: inline-block; }
.th-spinner { width: 22px; height: 22px; border: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); border-top-color: var(--dsw-alias-brand-primary); border-radius: 50%; animation: th-spin .8s linear infinite; }
.th-loading { display: inline-flex; align-items: center; gap: 9px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.th-root-loading { align-items: center; justify-content: center; }
.th-load-error { display: flex; flex-direction: column; align-items: center; gap: 8px; max-width: 440px; text-align: center; color: var(--dsw-alias-label-secondary); }
.th-load-error h2 { margin: 0; font-size: 17px; color: var(--dsw-alias-label-primary); }
.th-load-error p { margin: 0 0 8px; font-size: 12px; overflow-wrap: anywhere; }
.th-toasts { position: fixed; right: 20px; bottom: 20px; z-index: 1400; display: flex; flex-direction: column; gap: 7px; max-width: 380px; pointer-events: none; }
.th-toast { display: flex; align-items: flex-start; gap: 7px; padding: 9px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); box-shadow: 0 10px 30px rgba(15, 23, 42, .20); font-size: 11.5px; animation: th-toast-in .18s ease-out; }
.th-toast.is-error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1)); color: var(--dsw-alias-state-error-primary); }
.th-toast.is-success .th-icon { color: var(--dsw-alias-state-success-primary); }
.th-preview-detail { display: flex; flex-direction: column; gap: 13px; }
.th-preview-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.th-raw-details { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 9px; }
.th-raw-details summary { cursor: pointer; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.th-raw-details pre { margin: 8px 0 0; max-height: 250px; overflow: auto; padding: 9px; border-radius: 7px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
@keyframes th-spin { to { transform: rotate(360deg); } }
@keyframes th-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
@keyframes th-toast-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
@media (max-width: 980px) {
  .th-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .th-card-grid { grid-template-columns: minmax(0, 1fr); }
  .th-dataset-grid { grid-template-columns: minmax(0, 1fr); }
  .th-detail-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .th-brand { min-width: 0; }
  .th-brandcopy span { display: none; }
  .th-topbar { gap: 14px; padding-left: 18px; padding-right: 18px; }
}
@media (max-width: 720px) {
  .th-page { width: calc(100% - 28px); padding-top: 20px; }
  .th-pagehead { flex-direction: column; align-items: flex-start; gap: 12px; }
  .th-toolbar { flex-direction: column; align-items: stretch; }
  .th-search { max-width: none; }
  .th-segmented { overflow-x: auto; }
  .th-tabs { order: 3; width: 100%; justify-content: space-between; }
  .th-topbar { flex-wrap: wrap; }
  .th-top-actions { margin-left: auto; }
  .th-form-grid { grid-template-columns: minmax(0, 1fr); }
  .th-span-2 { grid-column: auto; }
  .th-stagecfg-labels { display: none; }
  .th-stagecfg { grid-template-columns: 24px minmax(0, 1fr); }
  .th-stagecfg .th-input { grid-column: span 2; }
  .th-taskcard-foot { flex-direction: column; align-items: flex-start; }
  .th-detail-commands { display: none; }
  .th-detail-grid { grid-template-columns: minmax(0, 1fr); }
  .th-modal-backdrop { padding: 8px; }
  .th-modal { max-height: 94vh; }
}
    `;
