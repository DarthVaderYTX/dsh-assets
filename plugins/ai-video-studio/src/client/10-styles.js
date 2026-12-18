/* ── styles ────────────────────────────────────────────────────────────
 * Scoped stylesheet. Surfaces, text, borders, brand, and states read the host
 * theme tokens (with sensible light/dark fallbacks); the panel adds only
 * layout and its own spacing scale. Every rule is scoped under .avs-root.
 */
const CSS = `
.avs-root {
  /* Fallback palette (Feishu-like) scoped to the panel only; host tokens win when defined. */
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
  --avs-bg-hover: #f2f3f5;
  --avs-bg-pressed: #eff0f1;
  --avs-brand-hover: #0f47c7;
  --avs-brand-soft: #e8f0fe;
  --avs-shadow-rgb: 31 35 41;
  --avs-control: #d0d3d6;
  --avs-radius-modal: 16px;
  --avs-radius: 12px;
  --avs-radius-control: 6px;
  --avs-track: #f2f3f5;
  height: 100%;
  min-height: 520px;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 1.5;
  overflow: hidden;
  position: relative;
}
body[data-ds-dark-theme] .avs-root {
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
  --avs-bg-hover: #2b2f36;
  --avs-bg-pressed: #31363d;
  --avs-brand-hover: #4a80ff;
  --avs-brand-soft: rgba(51, 109, 244, 0.18);
  --avs-shadow-rgb: 0 0 0;
  --avs-control: #51565d;
  --avs-track: #15181c;
}
.avs-root *, .avs-root *::before, .avs-root *::after { box-sizing: border-box; }
.avs-root button, .avs-root input, .avs-root select, .avs-root textarea { font: inherit; }
.avs-glyph, .avs-nav-icon { display: block; flex: 0 0 auto; }
.avs-root button:focus-visible, .avs-root a:focus-visible, .avs-root input:focus-visible, .avs-root select:focus-visible, .avs-root textarea:focus-visible, .avs-root [tabindex]:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}

/* ── shell ── */
.avs-topbar { flex: 0 0 auto; display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 9px 22px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.avs-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.avs-brandmark { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; flex: 0 0 auto; border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); }
.avs-brandcopy { display: flex; flex-direction: column; min-width: 0; }
.avs-brandcopy strong { font-size: 14.5px; letter-spacing: -.005em; white-space: nowrap; }
.avs-brandcopy span { font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-top-tabs { display: flex; align-items: center; gap: 2px; margin-left: 8px; }
.avs-toptab { appearance: none; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); display: inline-flex; align-items: center; gap: 6px; padding: 7px 11px; cursor: pointer; font-size: 12.5px; font-weight: 550; white-space: nowrap; }
.avs-toptab:hover { color: var(--dsw-alias-label-primary); background: var(--avs-bg-hover); }
.avs-toptab.is-active { color: var(--dsw-alias-brand-primary); background: var(--avs-brand-soft); }
.avs-count { font-size: 10px; line-height: 1; padding: 2px 6px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.avs-toptab.is-active .avs-count, .avs-subtab.is-active .avs-count { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); color: var(--dsw-alias-brand-primary); }
.avs-top-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; min-width: 0; }
.avs-rootpath { display: inline-flex; align-items: center; gap: 6px; max-width: 320px; padding: 4px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font-size: 11px; min-width: 0; }
.avs-rootpath code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-main { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.avs-pane { flex: 1 1 auto; min-width: 0; min-height: 0; overflow-y: auto; padding: 20px 22px 36px; }
.avs-projects-tab { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.avs-projects-tab > .avs-pane { flex: 1 1 auto; }

/* ── typography + helpers ── */
.avs-kicker { display: block; margin-bottom: 4px; font-size: 10px; font-weight: 750; letter-spacing: .14em; color: var(--dsw-alias-brand-primary); text-transform: uppercase; }
.avs-title { margin: 0; font-size: 20px; letter-spacing: -.015em; }
.avs-sub { margin: 5px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; max-width: 760px; overflow-wrap: anywhere; }
.avs-hint { color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.55; margin: 0; }
.avs-mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; }
.avs-break { overflow-wrap: anywhere; word-break: break-all; }
.avs-pagehead { display: flex; align-items: flex-end; justify-content: space-between; gap: 18px; margin-bottom: 16px; flex-wrap: wrap; }
.avs-pagehead-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.avs-workspace-line { margin-top: 5px; overflow-wrap: anywhere; }
.avs-card { padding: 14px 15px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--avs-radius); background: var(--dsw-alias-bg-layer-1); box-shadow: 0 1px 2px rgb(var(--avs-shadow-rgb) / 5%); }
.avs-card + .avs-card { margin-top: 12px; }
.avs-card > h3 { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
.avs-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 10px; flex-wrap: wrap; }
.avs-card-head h3 { margin: 0; font-size: 13px; font-weight: 600; }
.avs-card-head p { margin: 3px 0 0; }

/* ── buttons ── */
.avs-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 1px solid transparent; border-radius: var(--avs-radius-control); padding: 6px 12px; font-size: 12.5px; font-weight: 560; line-height: 1.25; cursor: pointer; white-space: nowrap; transition: background .15s ease, border-color .15s ease, color .15s ease, opacity .15s ease; background: transparent; color: var(--dsw-alias-label-primary); }
.avs-btn:disabled { opacity: .5; cursor: not-allowed; }
.avs-btn-primary { background: var(--dsw-alias-brand-primary); color: #fff; }
.avs-btn-primary:hover:not(:disabled) { background: var(--avs-brand-hover); }
.avs-btn-secondary { background: var(--dsw-alias-bg-layer-1); border-color: var(--avs-control); color: var(--dsw-alias-label-primary); }
.avs-btn-secondary:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-brand-primary); background: var(--avs-bg-hover); }
.avs-btn-danger { background: var(--dsw-alias-state-error-primary); color: #fff; }
.avs-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 86%, #000); }
.avs-btn-ghost { background: transparent; color: var(--dsw-alias-label-secondary); border-color: transparent; padding: 5px 8px; }
.avs-btn-ghost:hover:not(:disabled) { background: var(--avs-bg-hover); color: var(--dsw-alias-label-primary); }
.avs-btn-sm { padding: 4px 9px; font-size: 11.5px; }
.avs-btn-spinner { width: 12px; height: 12px; border-radius: 50%; border: 2px solid color-mix(in srgb, currentColor 30%, transparent); border-top-color: currentColor; animation: avs-spin .8s linear infinite; display: inline-block; flex: 0 0 auto; }
.avs-iconbtn { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex: 0 0 auto; border: 1px solid transparent; border-radius: var(--avs-radius-control); background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.avs-iconbtn:hover:not(:disabled) { background: var(--avs-bg-hover); color: var(--dsw-alias-label-primary); }
.avs-iconbtn:disabled { opacity: .45; cursor: not-allowed; }
.avs-iconbtn.is-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color: var(--dsw-alias-state-error-primary); }
.avs-iconbtn.is-active { background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent); }
.avs-linkbtn { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font-size: 11.5px; font-weight: 550; cursor: pointer; display: inline-flex; align-items: center; gap: 3px; padding: 1px 3px; border-radius: 4px; }
.avs-linkbtn:hover { background: var(--avs-brand-soft); }

/* ── badges / spinner / states ── */
.avs-badge { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 550; line-height: 1.7; white-space: nowrap; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); max-width: 100%; }
.avs-badge-brand { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); color: var(--dsw-alias-brand-primary); }
.avs-badge-success { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); color: var(--dsw-alias-state-success-primary); }
.avs-badge-warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 13%, transparent); color: var(--dsw-alias-state-warn-primary); }
.avs-badge-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent); color: var(--dsw-alias-state-error-primary); }
.avs-badge-idle { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.avs-badge-spin { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid color-mix(in srgb, currentColor 30%, transparent); border-top-color: currentColor; animation: avs-spin .8s linear infinite; display: inline-block; }
.avs-spinner { width: 15px; height: 15px; border-radius: 50%; border: 2px solid color-mix(in srgb, var(--dsw-alias-label-secondary) 28%, transparent); border-top-color: var(--dsw-alias-brand-primary); animation: avs-spin .8s linear infinite; display: inline-block; flex: 0 0 auto; }
.avs-spinner-xs { width: 11px; height: 11px; border-width: 1.5px; }
.avs-loading { display: flex; align-items: center; justify-content: center; gap: 9px; padding: 60px 20px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.avs-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 38px 20px; text-align: center; border: 1px dashed var(--dsw-alias-border-l2); border-radius: var(--avs-radius); background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 55%, transparent); }
.avs-empty-icon { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: 11px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); margin-bottom: 2px; }
.avs-empty h3 { margin: 0; font-size: 14px; }
.avs-empty p { margin: 0; max-width: 460px; font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.55; overflow-wrap: anywhere; }
.avs-empty .avs-btn { margin-top: 6px; }
.avs-errorbox { display: flex; flex-direction: column; align-items: center; gap: 8px; margin: 48px auto; max-width: 480px; text-align: center; }
.avs-errorbox h2 { margin: 0; font-size: 15px; }
.avs-errorbox p { margin: 0 0 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.avs-errorbox-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }

/* ── form controls ── */
.avs-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; min-width: 0; }
.avs-field-label, .avs-field > label { font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); display: inline-flex; align-items: center; gap: 3px; }
.avs-required { color: var(--dsw-alias-state-error-primary); }
.avs-field-hint { font-size: 10.5px; color: var(--dsw-alias-label-secondary); line-height: 1.5; }
.avs-field-error { font-size: 11px; color: var(--dsw-alias-state-error-primary); line-height: 1.5; margin: 0; }
.avs-input, .avs-select { min-height: 32px; border: 1px solid var(--avs-control); border-radius: var(--avs-radius-control); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 0 9px; font-size: 12px; outline: none; max-width: 100%; }
.avs-select { padding-right: 24px; }
.avs-textarea { width: 100%; border: 1px solid var(--avs-control); border-radius: var(--avs-radius-control); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 7px 9px; font-size: 12.5px; line-height: 1.55; outline: none; resize: vertical; min-height: 56px; }
.avs-input:focus, .avs-select:focus, .avs-textarea:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
.avs-input:disabled, .avs-select:disabled, .avs-textarea:disabled { opacity: .6; cursor: not-allowed; }
.avs-input::placeholder, .avs-textarea::placeholder { color: color-mix(in srgb, var(--dsw-alias-label-secondary) 75%, transparent); }
.avs-input-narrow { width: 92px; }
.avs-select-wide, .avs-select-grow { width: 100%; }
.avs-select-grow { flex: 1 1 auto; min-width: 0; }
.avs-file-input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.avs-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 14px; }
.avs-input-with-hints { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.avs-suggestchips { display: flex; flex-wrap: wrap; gap: 5px; }
.avs-suggestchip { appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); border-radius: 999px; padding: 2px 8px; font-size: 10.5px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; cursor: pointer; }
.avs-suggestchip:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.avs-suggestchip.is-active { background: var(--avs-brand-soft); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); color: var(--dsw-alias-brand-primary); }
.avs-switch-row { appearance: none; display: inline-flex; align-items: center; gap: 8px; border: 0; background: transparent; padding: 0; color: var(--dsw-alias-label-primary); cursor: pointer; font-size: 12.5px; font-weight: 550; }
.avs-switch-row:disabled { opacity: .6; cursor: not-allowed; }
.avs-switch-track { position: relative; width: 34px; height: 19px; border-radius: 999px; background: var(--avs-control); transition: background .15s ease; flex: 0 0 auto; }
.avs-switch-knob { position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / 24%); transition: transform .15s ease; }
.avs-switch-row.is-on .avs-switch-track { background: var(--dsw-alias-brand-primary); }
.avs-switch-row.is-on .avs-switch-knob { transform: translateX(15px); }
.avs-switch-field { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 12px; }

/* ── forms / banners ── */
.avs-form-error { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; margin-bottom: 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color: var(--dsw-alias-state-error-primary); border-radius: 8px; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.avs-form-error > .avs-glyph { margin-top: 2px; flex: 0 0 auto; }
.avs-form-error strong { font-weight: 600; }
.avs-form-error p { margin: 2px 0 0; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.avs-form-error ul { margin: 4px 0 0; padding-left: 17px; color: var(--dsw-alias-label-primary); }
.avs-form-error .avs-btn { flex: 0 0 auto; }
.avs-warningbox { padding: 8px 10px; margin-bottom: 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent); border-radius: 8px; font-size: 12px; line-height: 1.55; }
.avs-warningbox strong { font-weight: 600; font-size: 11.5px; }
.avs-warningbox ul { margin: 4px 0 0; padding-left: 17px; overflow-wrap: anywhere; }
.avs-warningbox li { margin: 1px 0; }
.avs-warning-inline { display: flex; align-items: flex-start; gap: 5px; margin: 6px 0 0; font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-state-warn-primary); }
.avs-warning-inline > .avs-glyph { flex: 0 0 auto; margin-top: 2px; }
.avs-warning-body { min-width: 0; }
.avs-warning-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 2px; }
.avs-banner { flex: 0 0 auto; margin: 10px 22px 0; }
.avs-banner-copy { min-width: 0; flex: 1 1 auto; }
.avs-banner-copy p { margin: 2px 0 0; }
.avs-banner-actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; flex-wrap: wrap; }
.avs-planbusy { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-border-l1)); border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-primary); }
.avs-planbusy .avs-banner-copy { min-width: 0; flex: 1 1 auto; }
.avs-planbusy strong { font-size: 12px; font-weight: 600; }
.avs-planbusy .avs-hint { margin: 1px 0 0; }

/* ── projects ── */
.avs-project-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.avs-project-card { display: flex; align-items: stretch; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--avs-radius); background: var(--dsw-alias-bg-layer-1); box-shadow: 0 1px 2px rgb(var(--avs-shadow-rgb) / 5%); overflow: hidden; transition: border-color .15s ease, box-shadow .15s ease; }
.avs-project-card:hover { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1)); box-shadow: 0 4px 14px rgb(var(--avs-shadow-rgb) / 9%); }
.avs-project-main { appearance: none; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 7px; padding: 12px 13px; flex: 1 1 auto; min-width: 0; }
.avs-project-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.avs-project-top h3 { margin: 0; font-size: 13.5px; font-weight: 600; overflow-wrap: anywhere; }
.avs-ratio-chip { flex: 0 0 auto; font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 4px; background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); font-variant-numeric: tabular-nums; }
.avs-project-script { margin: 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); line-height: 1.55; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 35px; overflow-wrap: anywhere; }
.avs-project-stats { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-top: auto; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.avs-stat-chip { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.avs-project-time { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; white-space: nowrap; font-variant-numeric: tabular-nums; }
.avs-project-progress { height: 4px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.avs-project-progress-fill { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-state-success-primary); }
.avs-project-side { display: flex; align-items: flex-start; padding: 6px 6px 0 0; flex: 0 0 auto; }

/* ── workspace header ── */
.avs-workspace { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.avs-projecthead { flex: 0 0 auto; padding: 9px 22px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.avs-projecthead-top { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.avs-backbtn { flex: 0 0 auto; padding-left: 4px; }
.avs-projecthead-title { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 240px; }
.avs-projtitle-input { flex: 1 1 auto; min-width: 90px; max-width: 460px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font-size: 15px; font-weight: 600; padding: 3px 6px; outline: none; }
.avs-projtitle-input:hover { border-color: var(--dsw-alias-border-l1); }
.avs-projtitle-input:focus { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-base); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
.avs-savestate { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; font-size: 10.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.avs-savestate.is-saved .avs-glyph { color: var(--dsw-alias-state-success-primary); }
.avs-savestate.is-saving, .avs-savestate.is-dirty { color: var(--dsw-alias-label-secondary); }
.avs-savestate.is-error, .avs-savestate.is-conflict { color: var(--dsw-alias-state-error-primary); font-weight: 600; }
.avs-projecthead-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.avs-project-meta { font-size: 10.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.avs-menu-wrap { position: relative; flex: 0 0 auto; }
.avs-menu { position: absolute; top: calc(100% + 4px); right: 0; z-index: 40; min-width: 230px; padding: 4px; display: flex; flex-direction: column; gap: 1px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 10px 28px rgb(var(--avs-shadow-rgb) / 18%); }
.avs-menuitem { appearance: none; display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 9px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; text-align: left; cursor: pointer; }
.avs-menuitem:hover:not(:disabled) { background: var(--avs-bg-hover); }
.avs-menuitem:disabled { opacity: .5; cursor: not-allowed; }
.avs-menuitem .avs-glyph { color: var(--dsw-alias-label-secondary); }
.avs-menuitem.is-danger { color: var(--dsw-alias-state-error-primary); }
.avs-menuitem.is-danger .avs-glyph { color: currentColor; }
.avs-menuitem.is-danger:hover { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }
.avs-menu-meta { margin-left: auto; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.avs-subtabs { display: flex; align-items: center; gap: 2px; margin-top: 6px; }
.avs-subtab { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); display: inline-flex; align-items: center; gap: 6px; padding: 7px 11px 8px; border-bottom: 2px solid transparent; cursor: pointer; font-size: 12.5px; font-weight: 550; white-space: nowrap; border-radius: 6px 6px 0 0; }
.avs-subtab:hover { color: var(--dsw-alias-label-primary); background: var(--avs-bg-hover); }
.avs-subtab.is-active { color: var(--dsw-alias-brand-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
.avs-workspace-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }

/* ── script tab ── */
.avs-script-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 22px 32px; }
.avs-script-layout { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 14px; align-items: start; }
.avs-script-card { min-width: 0; }
.avs-script-input { width: 100%; min-height: 340px; font-size: 13px; line-height: 1.7; resize: vertical; }
.avs-script-side { min-width: 0; }
.avs-engine-actions, .avs-breakdown-actions { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.avs-breakdown-actions { align-items: flex-start; }
.avs-script-notes { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; gap: 5px; }

/* ── storyboard layout ── */
.avs-storyboard { flex: 1 1 auto; min-height: 0; display: flex; overflow: hidden; }
.avs-timeline-col { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.avs-toolbar { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 9px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.avs-toolbar-group { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; }
.avs-toolbar-sep { width: 1px; height: 18px; background: var(--dsw-alias-border-l1); flex: 0 0 auto; }
.avs-toolbar-right { margin-left: auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.avs-toolbar-count { font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.avs-toolbar-selected { padding: 1px 6px; border-radius: 4px; background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); font-weight: 550; }
.avs-zoom { display: inline-flex; align-items: center; gap: 3px; }
.avs-zoom-range { width: 92px; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.avs-zoom-value { font-size: 10px; color: var(--dsw-alias-label-secondary); min-width: 46px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.avs-timeline-scroll { flex: 1 1 auto; min-height: 0; overflow-x: auto; overflow-y: hidden; padding: 10px 30px 18px 16px; }
.avs-timeline-scroll.is-resizing, .avs-timeline-scroll.is-resizing * { cursor: ew-resize !important; user-select: none; }
.avs-timeline-scroll.is-dragging { cursor: grabbing; }
.avs-timeline-track { position: relative; }
.avs-ruler { position: relative; height: 26px; border-bottom: 1px solid var(--dsw-alias-border-l1); margin-bottom: 8px; }
.avs-ruler-tick { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1px solid var(--dsw-alias-border-l1); }
.avs-ruler-tick.is-major { border-left-color: var(--dsw-alias-border-l2); }
.avs-ruler-tick.is-zero { border-left-color: var(--dsw-alias-brand-primary); }
.avs-ruler-tick em { position: absolute; top: 3px; left: 4px; font-style: normal; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.avs-ruler-tick.is-zero em { left: 0; }
.avs-ruler.is-scrubbable { cursor: pointer; touch-action: none; }
.avs-ruler.is-scrubbable:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent); outline-offset: -2px; border-radius: 4px; }
.avs-ruler.is-scrubbable[aria-disabled='true'] { cursor: default; }
.avs-playhead { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--dsw-alias-brand-primary); pointer-events: none; z-index: 6; box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
.avs-playhead-handle { position: absolute; top: -1px; left: 50%; transform: translateX(-50%); width: 12px; height: 12px; border-radius: 3px; background: var(--dsw-alias-brand-primary); box-shadow: 0 1px 3px rgb(var(--avs-shadow-rgb) / 28%); }
.avs-timeline-scroll.is-scrubbing { cursor: grabbing; user-select: none; }
.avs-shots { display: flex; align-items: stretch; gap: 6px; }
.avs-shot { position: relative; flex: 0 0 auto; min-height: 118px; display: flex; flex-direction: column; gap: 5px; padding: 7px 13px 7px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); color: inherit; cursor: pointer; text-align: left; user-select: none; box-shadow: 0 1px 2px rgb(var(--avs-shadow-rgb) / 5%); transition: border-color .12s ease, box-shadow .12s ease, opacity .12s ease; overflow: hidden; }
.avs-shot:hover { border-color: var(--dsw-alias-border-l2); }
.avs-shot.is-selected { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); }
.avs-shot.is-locked { cursor: default; }
.avs-shot.is-dragging { opacity: .45; }
.avs-shot.is-drop-before::before, .avs-shot.is-drop-after::after { content: ''; position: absolute; top: 2px; bottom: 2px; width: 3px; border-radius: 3px; background: var(--dsw-alias-brand-primary); z-index: 2; }
.avs-shot.is-drop-before::before { left: -1px; }
.avs-shot.is-drop-after::after { right: -1px; }
.avs-shot.is-tone-failed { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l1)); }
.avs-shot.is-tone-changed { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, var(--dsw-alias-border-l1)); }
.avs-shot-head { display: flex; align-items: center; gap: 5px; min-width: 0; }
.avs-shot-index { font-size: 10.5px; font-weight: 700; color: var(--dsw-alias-brand-primary); font-variant-numeric: tabular-nums; flex: 0 0 auto; }
.avs-shot-dur { font-size: 10px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; flex: 0 0 auto; }
.avs-shot-head .avs-badge { margin-left: auto; overflow: hidden; text-overflow: ellipsis; }
.avs-shot-body { display: flex; align-items: flex-start; gap: 6px; min-width: 0; flex: 1 1 auto; }
.avs-shot-thumb { position: relative; width: 42px; height: 42px; flex: 0 0 auto; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); }
.avs-shot-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.avs-shot-thumb-fallback { display: flex; align-items: center; justify-content: center; }
.avs-shot-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }
.avs-shot-title { font-size: 11.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-shot-desc { font-size: 10.5px; color: var(--dsw-alias-label-secondary); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.avs-shot-foot { display: flex; align-items: center; gap: 3px; overflow: hidden; min-width: 0; }
.avs-shot-chip { font-size: 9.5px; line-height: 1.6; padding: 0 5px; border-radius: 3px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 90px; flex: 0 1 auto; }
.avs-shot-chip.is-empty { background: transparent; padding: 0; font-style: italic; }
.avs-shot-chip.is-more { flex: 0 0 auto; }
.avs-shot-chip.is-diff { flex: 0 0 auto; max-width: none; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); color: var(--dsw-alias-state-warn-primary); font-weight: 600; }
.avs-shot-resize { position: absolute; top: 0; right: 0; bottom: 0; width: 11px; display: flex; align-items: center; justify-content: center; cursor: ew-resize; touch-action: none; z-index: 3; }
.avs-shot-resize-grip { width: 3px; height: 26px; border-radius: 2px; background: var(--dsw-alias-border-l2); opacity: .65; transition: background .12s ease, opacity .12s ease, height .12s ease; }
.avs-shot:hover .avs-shot-resize-grip, .avs-shot.is-selected .avs-shot-resize-grip, .avs-shot.is-resizing .avs-shot-resize-grip { background: var(--dsw-alias-brand-primary); opacity: 1; height: 38px; }
.avs-shot.is-resizing { border-color: var(--dsw-alias-brand-primary); }
.avs-shot-resize.is-disabled { cursor: not-allowed; }
.avs-shot .avs-shot-resize.is-disabled .avs-shot-resize-grip { background: var(--dsw-alias-border-l2); opacity: .28; height: 26px; }
.avs-timeline-empty { flex: 1 1 auto; display: flex; align-items: center; justify-content: center; padding: 26px 18px; overflow-y: auto; }
.avs-timeline-empty .avs-empty { width: 100%; max-width: 560px; }

/* ── shot panel ── */
.avs-shot-panel { flex: 0 0 400px; width: 400px; min-height: 0; overflow-y: auto; border-left: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; }
.avs-shot-panel.is-empty { align-items: center; justify-content: center; padding: 20px; overflow: hidden; }
.avs-shot-panel.is-empty .avs-empty { border: 0; background: transparent; }
.avs-shot-panel-inner { display: flex; flex-direction: column; min-height: 100%; }
.avs-panel-head { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 11px 14px 7px; }
.avs-panel-title { display: flex; align-items: center; gap: 9px; min-width: 0; }
.avs-panel-index { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 8px; background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; flex: 0 0 auto; }
.avs-panel-title > div { display: flex; flex-direction: column; min-width: 0; }
.avs-panel-title strong { font-size: 13px; font-weight: 600; }
.avs-panel-title .avs-hint { font-size: 10px; }
.avs-panel-nav { display: flex; align-items: center; gap: 1px; }
.avs-panel-statusline { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; padding: 0 14px 8px; }
.avs-panel-section { padding: 11px 14px; border-top: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.avs-panel-section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.avs-panel-section-head h3 { margin: 0; font-size: 12px; font-weight: 650; letter-spacing: .01em; }
.avs-panel-section-head p { margin: 2px 0 0; font-size: 10.5px; color: var(--dsw-alias-label-secondary); line-height: 1.5; }
.avs-panel-section .avs-field { margin-bottom: 10px; }
.avs-panel-section .avs-field:last-child { margin-bottom: 0; }
.avs-panel-section .avs-input, .avs-panel-section .avs-select { width: 100%; }
.avs-preview-block { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; background: var(--dsw-alias-bg-base); }
.avs-preview-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 6px 9px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); }
.avs-preview-label { font-size: 11px; font-weight: 600; }
.avs-preview-head .avs-btn { margin-left: auto; }
.avs-preview-video { display: block; width: 100%; max-height: 260px; background: #000; }
.avs-preview-image { display: block; width: 100%; max-height: 240px; object-fit: contain; background: var(--dsw-alias-bg-layer-2); }
.avs-preview-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 22px 12px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; text-align: center; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; }
.avs-preview-block .avs-preview-empty { border: 0; border-radius: 0; }
.avs-preview-meta { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; padding: 6px 9px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); border-top: 1px solid var(--dsw-alias-border-l1); }
.avs-firstframe-row { display: flex; align-items: center; gap: 8px; padding: 6px 9px; border-top: 1px solid var(--dsw-alias-border-l1); }
.avs-firstframe-thumb { width: 44px; height: 30px; border-radius: 5px; overflow: hidden; padding: 0; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); cursor: pointer; display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); }
.avs-firstframe-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.avs-firstframe-thumb.is-active { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary); }
.avs-versions { display: flex; flex-direction: column; gap: 8px; }
.avs-version-group { display: flex; flex-direction: column; gap: 4px; }
.avs-version-group-title { font-size: 10.5px; color: var(--dsw-alias-label-secondary); font-weight: 600; }
.avs-version-row { display: flex; align-items: center; gap: 7px; padding: 6px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); min-width: 0; }
.avs-version-row.is-active { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 4%, var(--dsw-alias-bg-base)); }
.avs-version-row.is-previewing { box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent); }
.avs-version-thumb { width: 42px; height: 30px; flex: 0 0 auto; border-radius: 5px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); }
.avs-version-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.avs-version-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }
.avs-version-line { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; min-width: 0; }
.avs-version-line strong { font-size: 11px; font-weight: 600; white-space: nowrap; }
.avs-version-meta { font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-version-blocked { font-size: 9.5px; color: var(--dsw-alias-state-warn-primary); line-height: 1.35; }
.avs-version-actions { display: flex; align-items: center; gap: 1px; flex: 0 0 auto; flex-wrap: wrap; justify-content: flex-end; }
.avs-version-actions .avs-btn { padding: 3px 5px; font-size: 10.5px; }
.avs-jobcard { margin: 0 14px 10px; padding: 9px 10px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1)); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, var(--dsw-alias-bg-layer-1)); display: flex; flex-direction: column; gap: 6px; }
.avs-jobcard-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.avs-jobcard-head strong { font-size: 12px; font-weight: 600; }
.avs-jobcard-elapsed { font-size: 10.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.avs-jobcard-head .avs-btn { margin-left: auto; }
.avs-jobsteps { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 10.5px; }
.avs-jobstep { padding: 1px 7px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.avs-jobstep.is-active { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-brand-primary); font-weight: 600; }
.avs-jobstep.is-done { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 13%, transparent); color: var(--dsw-alias-state-success-primary); }
.avs-jobstep-arrow { color: var(--dsw-alias-label-secondary); font-size: 10px; }
.avs-jobcard-progress { height: 4px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.avs-jobcard-progress span { display: block; width: 38%; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); animation: avs-indeterminate 1.4s ease-in-out infinite; }
.avs-joberror { margin: 0 14px 10px; align-items: flex-start; }
.avs-joberror-body { flex: 1 1 auto; min-width: 0; }
.avs-joberror-body p { margin: 3px 0 2px; font-size: 11.5px; }
.avs-joberror-body strong { font-size: 12px; }
.avs-duration-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.avs-duration-modes { display: inline-flex; gap: 3px; padding: 2px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); width: fit-content; margin-bottom: 7px; }
.avs-duration-mode { appearance: none; border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 11px; padding: 3px 13px; border-radius: 6px; cursor: pointer; font-family: inherit; }
.avs-duration-mode:hover { color: var(--dsw-alias-label-primary); }
.avs-duration-mode.is-active { background: var(--dsw-alias-bg-base); border-color: var(--dsw-alias-border-l1); color: var(--dsw-alias-label-primary); font-weight: 600; }
.avs-auto-duration { display: flex; flex-direction: column; gap: 5px; padding: 8px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.avs-auto-duration-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.avs-auto-duration-value { font-size: 12px; font-variant-numeric: tabular-nums; }
.avs-auto-duration .avs-hint { margin: 0; }
.avs-auto-invalid, .avs-auto-blocked { display: flex; align-items: flex-start; gap: 5px; color: var(--dsw-alias-state-warn-primary); }
.avs-dialogues { display: flex; flex-direction: column; gap: 7px; }
.avs-dialogue-row { display: flex; flex-direction: column; gap: 4px; padding: 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.avs-dialogue-head { display: flex; align-items: center; gap: 5px; min-width: 0; }
.avs-dialogue-n { font-size: 10.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); flex: 0 0 auto; white-space: nowrap; }
.avs-dialogue-head .avs-select { height: 28px; font-size: 11.5px; }
.avs-dialogue-row .avs-textarea { min-height: 48px; font-size: 12px; }
.avs-dialogue-row .avs-input { font-size: 11.5px; min-height: 28px; }
.avs-dialogue-empty { padding: 2px 0 6px; }
.avs-dialogue-add { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.avs-binding { margin-bottom: 10px; }
.avs-binding:last-child { margin-bottom: 0; }
.avs-binding-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 5px; }
.avs-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.avs-chip { display: inline-flex; align-items: center; gap: 3px; max-width: 100%; padding: 2px 5px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 11px; }
.avs-binding-chip.is-archived { opacity: .8; border-style: dashed; }
.avs-binding-name { max-width: 170px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-chip-tag { font-size: 9px; padding: 0 4px; border-radius: 3px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.avs-chip-move { display: inline-flex; align-items: center; gap: 0; }
.avs-chip-btn { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; padding: 1px; border-radius: 3px; display: inline-flex; align-items: center; justify-content: center; }
.avs-chip-btn:hover:not(:disabled) { background: var(--avs-bg-hover); color: var(--dsw-alias-label-primary); }
.avs-chip-btn:disabled { opacity: .35; cursor: default; }
.avs-chip-remove:hover { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.avs-binding-empty { font-size: 11px; color: var(--dsw-alias-label-secondary); padding: 4px 0; }
.avs-ref-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
.avs-ref-mode { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.avs-ref-actions { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
.avs-ref-actions .avs-btn { padding: 3px 5px; font-size: 10.5px; }
.avs-ref-list { display: flex; flex-direction: column; gap: 4px; }
.avs-ref-row { display: flex; align-items: center; gap: 7px; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); cursor: pointer; min-width: 0; }
.avs-ref-row.is-checked { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 36%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 4%, var(--dsw-alias-bg-base)); }
.avs-ref-row input { margin: 0; flex: 0 0 auto; accent-color: var(--dsw-alias-brand-primary); }
.avs-ref-thumb { width: 38px; height: 28px; flex: 0 0 auto; border-radius: 5px; object-fit: cover; background: var(--dsw-alias-bg-layer-2); display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); overflow: hidden; }
.avs-ref-copy { display: flex; flex-direction: column; gap: 0; min-width: 0; }
.avs-ref-name { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 11.5px; font-weight: 600; }
.avs-ref-sub { font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.avs-primary-tag { display: inline-flex; align-items: center; gap: 2px; font-size: 9px; font-weight: 550; padding: 0 4px; border-radius: 3px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 13%, transparent); color: var(--dsw-alias-state-warn-primary); }
.avs-ref-none-note { margin-top: 5px; }
.avs-ref-warn { margin-top: 5px; color: var(--dsw-alias-state-warn-primary); }
.avs-mode-options { display: flex; flex-direction: column; gap: 5px; }
.avs-mode-option { appearance: none; display: flex; align-items: flex-start; gap: 8px; width: 100%; text-align: left; padding: 7px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: inherit; cursor: pointer; }
.avs-mode-option:hover { border-color: var(--dsw-alias-border-l2); }
.avs-mode-option.is-active { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, var(--dsw-alias-bg-base)); }
.avs-mode-radio { width: 14px; height: 14px; margin-top: 2px; flex: 0 0 auto; border-radius: 50%; border: 1.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); position: relative; }
.avs-mode-option.is-active .avs-mode-radio { border-color: var(--dsw-alias-brand-primary); }
.avs-mode-option.is-active .avs-mode-radio::after { content: ''; position: absolute; inset: 2px; border-radius: 50%; background: var(--dsw-alias-brand-primary); }
.avs-mode-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.avs-mode-copy strong { font-size: 12px; font-weight: 600; }
.avs-mode-note { margin-top: 6px; }
.avs-check-line { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-bottom: 6px; }
.avs-panel-section .avs-warningbox, .avs-panel-section .avs-form-error { margin-bottom: 8px; }
.avs-panel-foot { position: sticky; bottom: 0; z-index: 4; margin-top: auto; padding: 9px 14px 11px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); box-shadow: 0 -6px 18px rgb(var(--avs-shadow-rgb) / 8%); display: flex; flex-direction: column; gap: 6px; }
.avs-panel-foot-hint { font-size: 10.5px; color: var(--dsw-alias-label-secondary); line-height: 1.45; min-height: 15px; overflow-wrap: anywhere; }
.avs-foot-error { color: var(--dsw-alias-state-error-primary); }
.avs-panel-foot-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.avs-panel-foot-actions .avs-btn { flex: 1 1 auto; }

/* ── modal ── */
.avs-modal-backdrop { position: fixed; inset: 0; z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 22px; background: rgb(var(--avs-shadow-rgb) / 46%); }
.avs-modal { display: flex; flex-direction: column; width: 100%; max-width: 660px; max-height: 90vh; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--avs-radius-modal); background: var(--dsw-alias-bg-overlay); box-shadow: 0 24px 60px rgb(var(--avs-shadow-rgb) / 28%); overflow: hidden; }
.avs-modal.is-wide { max-width: 880px; }
.avs-modal.is-xwide { max-width: 1040px; }
.avs-modal-head { flex: 0 0 auto; display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 13px 18px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.avs-modal-headcopy { min-width: 0; }
.avs-modal-head h2 { margin: 0; font-size: 15px; overflow-wrap: anywhere; }
.avs-modal-head p { margin: 3px 0 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.avs-modal-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 15px 18px 18px; }
.avs-modal-foot { flex: 0 0 auto; display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding: 10px 18px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); }
.avs-modal-foot-note { margin-right: auto; display: inline-flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.avs-confirm-copy { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; line-height: 1.6; }
.avs-confirm-copy p { margin: 0; overflow-wrap: anywhere; }

/* ── prompt preview ── */
.avs-prompt-summary { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-bottom: 10px; }
.avs-fingerprint { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-label-secondary); padding: 1px 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); }
.avs-prompt-section { margin-top: 12px; }
.avs-prompt-section h3 { margin: 0 0 5px; font-size: 12px; font-weight: 650; }
.avs-layer { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; margin-bottom: 6px; overflow: hidden; background: var(--dsw-alias-bg-base); }
.avs-layer-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 6px 9px; background: var(--dsw-alias-bg-layer-2); border-bottom: 1px solid var(--dsw-alias-border-l1); }
.avs-layer-head strong { font-size: 11.5px; font-weight: 600; }
.avs-layer-sources { font-size: 9.5px; color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow-wrap: anywhere; }
.avs-pre { margin: 0; padding: 9px 10px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; max-height: 260px; overflow-y: auto; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
.avs-pre-prompt { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); max-height: 300px; }
.avs-prompt-refs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.avs-prompt-ref { display: flex; align-items: center; gap: 8px; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); min-width: 0; }
.avs-prompt-ref-thumb { width: 44px; height: 32px; flex: 0 0 auto; border-radius: 5px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); }
.avs-prompt-ref-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.avs-prompt-ref-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.avs-prompt-ref-copy strong { font-size: 11.5px; font-weight: 600; overflow-wrap: anywhere; }
.avs-prompt-limits { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 9px; }

/* ── asset picker ── */
.avs-picker-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.avs-search { position: relative; flex: 1 1 220px; min-width: 160px; }
.avs-search .avs-glyph { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); color: var(--dsw-alias-label-secondary); pointer-events: none; }
.avs-search .avs-input { padding-left: 29px; width: 100%; height: 32px; }
.avs-kindtabs { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
.avs-kindtab { appearance: none; border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 6px; cursor: pointer; font-size: 11.5px; font-weight: 550; white-space: nowrap; }
.avs-kindtab:hover { background: var(--avs-bg-hover); color: var(--dsw-alias-label-primary); }
.avs-kindtab.is-active { background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent); }
.avs-kindtab-count { font-size: 9.5px; padding: 0 4px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.avs-kindtab.is-active .avs-kindtab-count { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-brand-primary); }
.avs-picker-pinned { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; padding: 7px 8px; margin-bottom: 8px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); }
.avs-picker-list { display: flex; flex-direction: column; gap: 4px; max-height: 42vh; overflow-y: auto; padding-right: 2px; }
.avs-picker-row { appearance: none; display: flex; align-items: center; gap: 9px; width: 100%; padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: inherit; text-align: left; cursor: pointer; min-width: 0; }
.avs-picker-row:hover { border-color: var(--dsw-alias-border-l2); background: var(--avs-bg-hover); }
.avs-picker-row.is-checked { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, var(--dsw-alias-bg-base)); }
.avs-picker-check { width: 18px; height: 18px; flex: 0 0 auto; border-radius: 5px; border: 1.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); display: inline-flex; align-items: center; justify-content: center; color: #fff; font-size: 10px; font-weight: 700; }
.avs-picker-row.is-checked .avs-picker-check { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.avs-picker-order { line-height: 1; font-variant-numeric: tabular-nums; }
.avs-picker-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.avs-picker-copy strong { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-picker-meta { font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-picker-empty { padding: 22px 12px; text-align: center; font-size: 12px; color: var(--dsw-alias-label-secondary); border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; }
.avs-picker-create { margin-top: 12px; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.avs-picker-create-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.avs-picker-create-head strong { font-size: 12px; }
.avs-picker-create-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.avs-picker-create-row .avs-input { flex: 1 1 200px; }
.avs-picker-create .avs-form-error { margin: 8px 0 0; }

/* ── asset library ── */
.avs-asset-toolbar { padding: 9px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); margin-bottom: 14px; background: transparent; }
.avs-asset-toolbar .avs-search { max-width: 340px; }
.avs-asset-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }
.avs-asset-card { appearance: none; display: flex; flex-direction: column; text-align: left; padding: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--avs-radius); background: var(--dsw-alias-bg-layer-1); color: inherit; cursor: pointer; overflow: hidden; transition: border-color .15s ease, box-shadow .15s ease; min-width: 0; }
.avs-asset-card:hover { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, var(--dsw-alias-border-l1)); box-shadow: 0 4px 14px rgb(var(--avs-shadow-rgb) / 9%); }
.avs-asset-cover { position: relative; aspect-ratio: 4 / 3; display: flex; align-items: center; justify-content: center; background: var(--dsw-alias-bg-layer-2); overflow: hidden; color: var(--dsw-alias-label-secondary); }
.avs-asset-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.avs-asset-cover-fallback { display: flex; align-items: center; justify-content: center; }
.avs-asset-cover-badges { position: absolute; top: 6px; left: 6px; display: flex; gap: 4px; flex-wrap: wrap; z-index: 1; }
.avs-asset-cover-badges .avs-badge { background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 88%, transparent); backdrop-filter: blur(2px); }
.avs-asset-body { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px 10px; min-width: 0; flex: 1 1 auto; }
.avs-asset-name { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-asset-summary { font-size: 11px; color: var(--dsw-alias-label-secondary); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 33px; overflow-wrap: anywhere; }
.avs-asset-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: auto; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.avs-asset-meta > span { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
.avs-asset-updated { margin-left: auto; font-variant-numeric: tabular-nums; }
.avs-asset-list { display: flex; flex-direction: column; gap: 4px; }
.avs-asset-row { appearance: none; display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: inherit; text-align: left; cursor: pointer; min-width: 0; }
.avs-asset-row:hover { border-color: var(--dsw-alias-border-l2); background: var(--avs-bg-hover); }
.avs-asset-row-head { cursor: default; background: var(--avs-bg-hover); border-color: transparent; font-size: 10px; font-weight: 650; letter-spacing: .03em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); padding: 5px 9px; }
.avs-asset-row-head:hover { background: var(--avs-bg-hover); border-color: transparent; }
.avs-asset-row-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 220px; }
.avs-asset-row-copy strong { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-asset-row-copy .avs-hint { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-asset-row-cell { flex: 0 0 auto; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.avs-asset-row-cell:nth-last-child(2) { min-width: 62px; }
.avs-asset-row-time { min-width: 116px; text-align: right; font-variant-numeric: tabular-nums; }
.avs-asset-empty { padding: 8px 0; }
.avs-kindpicker { display: flex; flex-wrap: wrap; gap: 6px; }
.avs-kindpick { appearance: none; display: inline-flex; align-items: center; gap: 5px; padding: 6px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 12px; cursor: pointer; }
.avs-kindpick:hover { border-color: var(--dsw-alias-border-l2); }
.avs-kindpick.is-active { border-color: var(--dsw-alias-brand-primary); background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); font-weight: 600; }

/* ── asset editor ── */
.avs-editor-state { font-size: 11px; }
.avs-editor-state.is-saved { color: var(--dsw-alias-state-success-primary); }
.avs-editor-state.is-error { color: var(--dsw-alias-state-error-primary); }
.avs-editor-rev { font-size: 10px; color: var(--dsw-alias-label-secondary); padding-left: 5px; margin-left: 3px; border-left: 1px solid var(--dsw-alias-border-l1); }
.avs-editor-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.avs-editor-headcopy { display: flex; align-items: center; gap: 9px; min-width: 0; }
.avs-editor-name { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.avs-editor-badges { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 3px; }
.avs-editor-headactions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.avs-editor-state.is-dirty { color: var(--dsw-alias-state-warn-primary); }
.avs-facets-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin: 4px 0 3px; }
.avs-facets-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.avs-facet-rows { display: flex; flex-direction: column; gap: 5px; margin: 6px 0 12px; }
.avs-facet-row { display: grid; grid-template-columns: minmax(90px, 160px) minmax(0, 1fr) auto; gap: 6px; align-items: start; }
.avs-facet-row .avs-textarea { min-height: 32px; height: 32px; resize: vertical; }
.avs-facet-row .avs-input, .avs-facet-row .avs-textarea { width: 100%; }
.avs-switch-label { font-size: 12.5px; font-weight: 550; }
.avs-editor-state.is-saving { color: var(--dsw-alias-label-secondary); }
.avs-assets-pane { padding-bottom: 36px; }
.avs-upload-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-bottom: 9px; position: relative; }
.avs-media-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 8px; }
.avs-media-item { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); padding: 8px 9px; display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.avs-media-head { display: flex; align-items: flex-start; gap: 9px; min-width: 0; flex-wrap: wrap; }
.avs-media-thumb { width: 64px; height: 48px; flex: 0 0 auto; border-radius: 7px; overflow: hidden; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); padding: 0; cursor: pointer; display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); }
.avs-media-thumb.is-audio { cursor: default; background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); }
.avs-media-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.avs-media-copy { flex: 1 1 200px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.avs-media-title { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; min-width: 0; }
.avs-media-title strong { font-size: 11.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.avs-media-meta { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.avs-media-audio { width: 100%; max-width: 320px; height: 30px; margin-top: 3px; }
.avs-media-actions { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; margin-left: auto; flex: 0 0 auto; }
.avs-media-actions .avs-btn { padding: 3px 6px; font-size: 10.5px; }
.avs-media-fullwrap { border: 0; padding: 0; background: transparent; cursor: zoom-out; border-radius: 8px; overflow: hidden; }
.avs-media-full { display: block; width: 100%; max-height: 46vh; object-fit: contain; background: var(--dsw-alias-bg-layer-2); border-radius: 8px; }
.avs-media-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: 6px; align-items: end; }
.avs-media-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.avs-media-field .avs-input { width: 100%; }
.avs-media-empty { padding: 4px 0 8px; }
.avs-usage-list { display: flex; flex-direction: column; gap: 4px; margin-bottom: 6px; }
.avs-usage-row { display: flex; align-items: center; gap: 7px; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); font-size: 11.5px; }
.avs-usage-row strong { font-weight: 600; overflow-wrap: anywhere; }
.avs-usage-row .avs-hint { margin-left: auto; white-space: nowrap; }
.avs-delete-blocked { display: flex; align-items: flex-start; gap: 8px; padding: 9px 10px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-2); font-size: 11.5px; }
.avs-delete-blocked > .avs-glyph { flex: 0 0 auto; margin-top: 2px; color: var(--dsw-alias-label-secondary); }
.avs-delete-blocked > div { flex: 1 1 auto; min-width: 0; }
.avs-delete-blocked strong { display: block; font-weight: 600; font-size: 12px; margin-bottom: 2px; }
.avs-delete-confirm { padding: 9px 10px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, transparent); border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, transparent); }
.avs-delete-confirm p { margin: 0 0 3px; font-size: 12px; overflow-wrap: anywhere; }
.avs-delete-confirm-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 7px; }
.avs-delete-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* ── engine ── */
.avs-engine-pane > .avs-card + .avs-card { margin-top: 12px; }
.avs-engine-pane .avs-input, .avs-engine-pane .avs-select { width: 100%; }
.avs-engine-pane .avs-input-narrow { width: 92px; }
.avs-quickrow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.avs-engine-notice { margin-bottom: 12px; }
.avs-engine-notice p { margin: 3px 0 0; font-size: 11.5px; color: var(--dsw-alias-label-primary); line-height: 1.6; }
.avs-quickcode { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-label-secondary); padding: 2px 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); overflow-wrap: anywhere; }
.avs-keybox { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); padding: 9px 10px; margin-bottom: 12px; }
.avs-keybox-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-bottom: 7px; }
.avs-keybox-head code { font-size: 11px; }
.avs-keyrow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
.avs-keyrow .avs-input { flex: 1 1 240px; width: auto; }
.avs-keybox .avs-hint { margin-top: 5px; }
.avs-engine-kv { margin: 2px 0 8px; }
.avs-kv { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; font-size: 11.5px; }
.avs-kv > div { display: flex; gap: 6px; min-width: 0; align-items: baseline; }
.avs-kv span { color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
.avs-kv strong { font-weight: 550; overflow-wrap: anywhere; }
.avs-kv-single { grid-template-columns: minmax(0, 1fr); }
.avs-kv-single > div { justify-content: space-between; align-items: center; gap: 8px; }
.avs-kv-single strong { text-align: right; }
.avs-engine-actions { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--dsw-alias-border-l1); }
.avs-cap-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 8px; }
.avs-cap-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); padding: 9px 10px; min-width: 0; }
.avs-cap-title { display: flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 650; margin-bottom: 6px; }
.avs-cap-card .avs-kv > div { align-items: center; }
.avs-cap-card .avs-kv span { font-size: 10.5px; }

/* ── player ── */
/* ── inline timeline player ── */
.avs-tplayer { flex: 0 0 auto; margin: 10px 14px 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); overflow: hidden; }
.avs-tplayer-main { display: flex; align-items: stretch; gap: 12px; padding: 9px; }
.avs-tplayer-stage { position: relative; flex: 0 0 auto; width: min(42%, 320px); aspect-ratio: 16 / 9; max-height: 176px; border-radius: 8px; overflow: hidden; background: #000; display: flex; align-items: center; justify-content: center; }
.avs-tplayer-stage.is-missing { background: var(--dsw-alias-bg-layer-2); border: 1px dashed var(--dsw-alias-border-l2); }
.avs-tplayer-video { width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
.avs-tplayer-keyframe { width: 100%; height: 100%; object-fit: cover; display: block; opacity: .5; }
.avs-tplayer-placeholder { color: var(--dsw-alias-label-secondary); }
.avs-tplayer-missing-tag { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); font-size: 10.5px; padding: 2px 8px; border-radius: 999px; background: rgba(0, 0, 0, .62); color: #fff; white-space: nowrap; max-width: 92%; overflow: hidden; text-overflow: ellipsis; }
.avs-tplayer-stage.is-missing .avs-tplayer-missing-tag { background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l1); }
.avs-tplayer-error { position: absolute; left: 6px; right: 6px; bottom: 6px; display: flex; align-items: center; gap: 6px; padding: 5px 7px; border-radius: 6px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 70%, #000); color: #fff; font-size: 10.5px; line-height: 1.35; }
.avs-tplayer-side { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.avs-tplayer-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.avs-tplayer-index { font-size: 10.5px; font-weight: 700; color: var(--dsw-alias-brand-primary); font-variant-numeric: tabular-nums; }
.avs-tplayer-title { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.avs-tplayer-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 10.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.avs-tplayer-dur.is-diff { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }
.avs-tplayer-controls { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.avs-tplayer-time { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.avs-tplayer-spacer { flex: 1 1 auto; }
.avs-tplayer-hint { margin: 0; font-size: 10px; }
.avs-tplayer.is-locked .avs-tplayer-stage { opacity: .92; }

/* ── batch dialog ── */
.avs-batch-summary { padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-2); margin-bottom: 9px; }
.avs-batch-summary-head { margin-bottom: 3px; }
.avs-batch-summary-head strong { font-size: 12px; font-weight: 600; }
.avs-batch-list { list-style: none; margin: 0 0 9px; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 36vh; overflow-y: auto; }
.avs-batch-item { display: flex; align-items: center; gap: 7px; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); font-size: 11.5px; min-width: 0; }
.avs-batch-index { font-weight: 700; color: var(--dsw-alias-brand-primary); font-variant-numeric: tabular-nums; flex: 0 0 auto; }
.avs-batch-name { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-batch-duration { flex: 0 0 auto; font-size: 10.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.avs-batch-auto-hint { margin-top: 4px; }
.avs-batch-calls { font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; flex: 0 0 auto; }

/* ── toast ── */
.avs-toast { position: fixed; right: 20px; bottom: 20px; z-index: 1500; display: flex; align-items: flex-start; gap: 7px; max-width: 420px; padding: 9px 10px 9px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--avs-radius); background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); box-shadow: 0 10px 30px rgb(var(--avs-shadow-rgb) / 20%); font-size: 11.5px; line-height: 1.5; }
.avs-toast > span { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; padding-top: 1px; }
.avs-toast > .avs-glyph { margin-top: 2px; flex: 0 0 auto; }
.avs-toast.is-error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1)); color: var(--dsw-alias-state-error-primary); }
.avs-toast.is-success .avs-glyph { color: var(--dsw-alias-state-success-primary); }
.avs-toast .avs-iconbtn { width: 22px; height: 22px; flex: 0 0 auto; }

/* ── asset thumbnails ── */
.avs-asset-thumb { position: relative; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; border-radius: 7px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); overflow: hidden; }
.avs-asset-thumb-xs { width: 20px; height: 20px; border-radius: 5px; }
.avs-asset-thumb-sm { width: 38px; height: 38px; }
.avs-asset-thumb-md { width: 46px; height: 46px; }
.avs-asset-thumb-lg { width: 72px; height: 72px; border-radius: 10px; }
.avs-asset-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.avs-asset-thumb-fallback { display: flex; align-items: center; justify-content: center; color: inherit; }
.avs-asset-thumb-xs .avs-asset-thumb-fallback { display: none; }
.avs-asset-thumb.is-kind-character { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-2)); }
.avs-asset-thumb.is-kind-scene { color: #0f7b6c; background: color-mix(in srgb, #0f7b6c 10%, var(--dsw-alias-bg-layer-2)); }
.avs-asset-thumb.is-kind-prop { color: #b45a12; background: color-mix(in srgb, #b45a12 10%, var(--dsw-alias-bg-layer-2)); }
.avs-asset-thumb.is-kind-style { color: #7c5cff; background: color-mix(in srgb, #7c5cff 10%, var(--dsw-alias-bg-layer-2)); }
.avs-asset-thumb.is-kind-other { color: var(--dsw-alias-label-secondary); }

/* ── M1.6 tags, configurations & prompt metadata ── */
.avs-asset-tags { display: flex; flex-wrap: wrap; gap: 3px; min-width: 0; }
.avs-asset-tag { font-size: 9.5px; line-height: 1.6; padding: 0 5px; border-radius: 3px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); color: var(--dsw-alias-brand-primary); max-width: 82px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-asset-tag.is-more { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.avs-tagbar-row { padding: 0 0 8px; }
.avs-tagfilter { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.avs-tagfilter-label { display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.avs-tagfilter-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.avs-tagfilter-chip { appearance: none; display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 10.5px; cursor: pointer; font-family: inherit; }
.avs-tagfilter-chip:hover { border-color: var(--dsw-alias-border-l2); }
.avs-tagfilter-chip.is-active { border-color: var(--dsw-alias-brand-primary); background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); font-weight: 600; }
.avs-tagfilter-count { font-size: 9.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.avs-tagfilter-chip.is-active .avs-tagfilter-count { color: inherit; }
.avs-tag-editor { display: flex; flex-direction: column; gap: 6px; }
.avs-tag-chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; padding: 5px 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); min-height: 34px; }
.avs-tag-chip { display: inline-flex; align-items: center; gap: 3px; padding: 2px 4px 2px 7px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent); color: var(--dsw-alias-brand-primary); font-size: 10.5px; max-width: 180px; }
.avs-tag-chip-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.avs-tag-remove { appearance: none; border: 0; background: transparent; color: inherit; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 50%; cursor: pointer; padding: 0; }
.avs-tag-remove:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
.avs-tag-input { flex: 1 1 120px; min-width: 100px; border: 0; outline: none; background: transparent; color: inherit; font-size: 11.5px; padding: 3px 2px; font-family: inherit; }
.avs-tag-suggestions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.avs-tag-suggestion { appearance: none; display: inline-flex; align-items: center; gap: 3px; padding: 2px 7px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 10.5px; cursor: pointer; font-family: inherit; }
.avs-tag-suggestion:hover { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.avs-tag-suggestion-count { font-size: 9px; opacity: .7; }
.avs-tag-notice { color: var(--dsw-alias-state-warn-primary); }
.avs-tagmanager-list { display: flex; flex-direction: column; gap: 4px; }
.avs-tagmanager-row { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); }
.avs-tagmanager-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 550; }
.avs-picker-tagbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 7px; }
.avs-variant-tabs { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; margin-bottom: 7px; }
.avs-variant-tab { appearance: none; display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font-size: 11px; cursor: pointer; font-family: inherit; }
.avs-variant-tab:hover { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.avs-variant-tab.is-active { border-color: var(--dsw-alias-brand-primary); background: var(--avs-brand-soft); color: var(--dsw-alias-brand-primary); font-weight: 600; }
.avs-variant-tab-usage { display: inline-flex; align-items: center; justify-content: center; min-width: 15px; height: 15px; padding: 0 3px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent); color: var(--dsw-alias-state-warn-primary); font-size: 9px; font-weight: 700; }
.avs-variant-toolbar { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-bottom: 7px; }
.avs-variant-toolbar .avs-btn { padding: 3px 5px; font-size: 10.5px; }
.avs-variant-usage { margin-left: auto; }
.avs-config-refs { margin-top: 9px; padding: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); display: flex; flex-direction: column; gap: 5px; }
.avs-config-refs-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.avs-config-refs-head strong { font-size: 11.5px; font-weight: 600; }
.avs-config-refs-head .avs-btn { margin-left: auto; }
.avs-config-ref-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 4px; }
.avs-config-ref { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); cursor: pointer; min-width: 0; }
.avs-config-ref.is-checked { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, var(--dsw-alias-bg-base)); }
.avs-config-ref input { margin: 0; flex: 0 0 auto; accent-color: var(--dsw-alias-brand-primary); }
.avs-config-ref-thumb { width: 34px; height: 26px; border-radius: 4px; object-fit: cover; flex: 0 0 auto; background: var(--dsw-alias-bg-layer-2); display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); }
.avs-config-ref-copy { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.avs-config-ref-name { font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-config-ref-copy .avs-hint { font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.avs-config-ref-order { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-brand-primary); color: #fff; font-size: 9px; font-weight: 700; }
.avs-config-refs-empty { padding: 2px 0; }
.avs-binding-variant { height: 22px; font-size: 10px; padding: 0 4px; max-width: 118px; flex: 0 1 auto; }
.avs-prompt-config-list { list-style: none; margin: 0 0 4px; padding: 0; display: flex; flex-wrap: wrap; gap: 5px; }
.avs-prompt-config-item { display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); font-size: 11px; }
.avs-prompt-config-asset { font-weight: 600; }
.avs-ref-auto-note, .avs-ref-custom-note { margin-top: 5px; }

/* ── animation ── */
@keyframes avs-spin { to { transform: rotate(360deg); } }
@keyframes avs-indeterminate { 0% { transform: translateX(-110%); } 100% { transform: translateX(300%); } }

/* ── responsive ── */
@media (max-width: 1180px) {
  .avs-shot-panel { flex-basis: 360px; width: 360px; }
  .avs-cap-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .avs-script-layout { grid-template-columns: minmax(0, 1fr) 270px; }
}
@media (max-width: 980px) {
  .avs-storyboard { flex-direction: column; overflow-y: auto; }
  .avs-timeline-col { flex: 0 0 auto; min-height: 0; overflow: visible; }
  .avs-timeline-scroll { flex: 0 0 auto; overflow-x: auto; overflow-y: hidden; }
  .avs-tplayer-main { flex-direction: column; }
  .avs-tplayer-stage { width: 100%; max-height: 220px; }
  .avs-shot-panel { flex: 0 0 auto; width: auto; border-left: 0; border-top: 1px solid var(--dsw-alias-border-l1); overflow: visible; }
  .avs-shot-panel.is-empty { min-height: 180px; }
  .avs-panel-foot { position: static; box-shadow: none; }
  .avs-script-layout { grid-template-columns: minmax(0, 1fr); }
  .avs-cap-grid { grid-template-columns: minmax(0, 1fr); }
  .avs-rootpath { display: none; }
  .avs-brandcopy span { display: none; }
  .avs-project-meta { display: none; }
  .avs-banner { margin-left: 14px; margin-right: 14px; }
  .avs-projecthead { padding-left: 14px; padding-right: 14px; }
  .avs-script-scroll { padding: 14px 14px 28px; }
  .avs-pane { padding: 16px 14px 30px; }
  .avs-asset-row-time { display: none; }
  .avs-media-fields { grid-template-columns: minmax(0, 1fr); }
  .avs-asset-row-head { display: none; }
  .avs-asset-row { flex-wrap: wrap; }
}
@media (max-width: 760px) {
  .avs-topbar { padding: 8px 12px; gap: 8px; }
  .avs-top-tabs { margin-left: 0; }
  .avs-brandcopy { display: none; }
  .avs-form-grid { grid-template-columns: minmax(0, 1fr); }
  .avs-kv { grid-template-columns: minmax(0, 1fr); }
  .avs-asset-grid { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); }
  .avs-facet-row { grid-template-columns: minmax(0, 1fr); }
  .avs-toolbar-right { width: 100%; margin-left: 0; }
  .avs-modal-backdrop { padding: 10px; }
  .avs-projecthead-title { flex-basis: 100%; }
  .avs-asset-row-cell { font-size: 10px; }
}
`;
