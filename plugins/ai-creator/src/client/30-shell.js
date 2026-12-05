/* ── shell ─────────────────────────────────────────────────────────────
 * Small presentational primitives shared by the panel tabs.
 */
function Btn({ variant = 'secondary', size = '', icon = '', onClick, disabled = false, title, children, type = 'button' }) {
  const className = 'ac-btn ac-btn-' + variant + (size === 'sm' ? ' ac-btn-sm' : '');
  return h(
    'button',
    { type, className, onClick, disabled, title: title || undefined },
    icon ? h(Glyph, { name: icon, size: size === 'sm' ? 13 : 14 }) : null,
    children,
  );
}

function IconBtn({ name, label, onClick, disabled = false }) {
  return h(
    'button',
    { type: 'button', className: 'ac-iconbtn', onClick, disabled, 'aria-label': label, title: label },
    h(Glyph, { name, size: 15 }),
  );
}

function Badge({ tone = '', children, title }) {
  return h('span', { className: 'ac-badge' + (tone ? ' ac-badge-' + tone : ''), title: title || undefined }, children);
}

function Progress({ value }) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  return h(
    'div',
    { className: 'ac-progress', role: 'progressbar', 'aria-valuenow': percent, 'aria-valuemin': 0, 'aria-valuemax': 100 },
    h('span', { className: 'ac-progress-fill' + (percent >= 100 ? ' is-done' : ''), style: { width: percent + '%' } }),
  );
}

function Field({ id, label, hint, children }) {
  return h(
    'div',
    { className: 'ac-field' },
    label ? h('label', { htmlFor: id || undefined }, label) : null,
    children,
    hint ? h('div', { className: 'ac-field-hint' }, hint) : null,
  );
}

function SectionHead({ title, hint, actions }) {
  return h(
    'div',
    { className: 'ac-section-head' },
    h('div', null, h('h3', null, title), hint ? h('p', null, hint) : null),
    actions || null,
  );
}

function EmptyState({ icon = 'spark', title, hint, action }) {
  return h(
    'div',
    { className: 'ac-empty' },
    h('span', { className: 'ac-empty-icon' }, h(Glyph, { name: icon, size: 18 })),
    h('h3', null, title),
    hint ? h('p', null, hint) : null,
    action || null,
  );
}

function Spinner({ label }) {
  return h('div', { className: 'ac-loading', role: 'status', 'aria-live': 'polite' }, h('span', { className: 'ac-spinner' }), label ? h('span', null, label) : null);
}

function Modal({ title, subtitle, onClose, onRequestClose, footer, wide = false, closeLabel = 'Close', children }) {
  const containerRef = useRef(null);
  const close = onRequestClose || onClose;

  useEffect(() => {
    const previous = document.activeElement;
    const container = containerRef.current;
    const first = container ? container.querySelector('input, select, textarea, button, [tabindex]') : null;
    if (first && typeof first.focus === 'function') first.focus();
    return () => {
      if (previous && typeof previous.focus === 'function') previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  return h(
    'div',
    {
      className: 'ac-modal-backdrop',
      onMouseDown: (event) => {
        if (event.target === event.currentTarget) close();
      },
      role: 'presentation',
    },
    h(
      'div',
      {
        className: 'ac-modal' + (wide ? ' is-wide' : ''),
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': title,
        ref: containerRef,
        tabIndex: -1,
      },
      h(
        'div',
        { className: 'ac-modal-head' },
        h('div', { style: { minWidth: 0 } }, h('h2', null, title), subtitle ? h('p', null, subtitle) : null),
        h(IconBtn, { name: 'close', label: closeLabel, onClick: close }),
      ),
      h('div', { className: 'ac-modal-body' }, children),
      footer ? h('div', { className: 'ac-modal-foot' }, footer) : null,
    ),
  );
}

async function copyText(value) {
  const text = String(value ?? '');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall back to a selection copy */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function fmtBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
  return (value / (1024 * 1024)).toFixed(1) + ' MB';
}

function fmtDate(value) {
  const text = String(value || '').trim();
  if (!text) return '—';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text.slice(0, 10);
  try {
    return date.toLocaleString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function shortPath(value, limit = 46) {
  const text = String(value || '');
  if (text.length <= limit) return text;
  return '…' + text.slice(text.length - limit + 1);
}

/** Latest settings from /state, mirrored for defaults in other tabs. */
const PLUGIN_SETTINGS = {
  referencePageSize: 18,
  defaultTextSaveMode: 'update',
  thumbnailWidth: 480,
};

function applyPluginSettings(settings) {
  if (!settings || typeof settings !== 'object') return;
  if (Number.isInteger(settings.referencePageSize)) PLUGIN_SETTINGS.referencePageSize = settings.referencePageSize;
  if (settings.defaultTextSaveMode === 'new' || settings.defaultTextSaveMode === 'update') {
    PLUGIN_SETTINGS.defaultTextSaveMode = settings.defaultTextSaveMode;
  }
  if (Number.isInteger(settings.thumbnailWidth)) PLUGIN_SETTINGS.thumbnailWidth = settings.thumbnailWidth;
}

function stagePercent(project) {
  const total = project.stages && project.stages.length ? project.stages.length : 7;
  return ((project.stageIndex + 1) / total) * 100;
}
