/* ── ui primitives ─────────────────────────────────────────────────────
 * Buttons, badges, fields, toggles, modals and the asset thumbnail shared by
 * every tab. Modals form a stack: only the topmost one reacts to Escape/Tab.
 */
const AVS_MODAL_STACK = [];

function Btn({ variant = 'secondary', size = '', icon = '', onClick, disabled = false, title, children, type = 'button', className = '', ariaLabel }) {
  const classes = 'avs-btn avs-btn-' + variant + (size === 'sm' ? ' avs-btn-sm' : '') + (className ? ' ' + className : '');
  return h(
    'button',
    {
      type,
      className: classes,
      onClick,
      disabled,
      title: title || undefined,
      'aria-label': ariaLabel || undefined,
    },
    icon ? h(Glyph, { name: icon, size: size === 'sm' ? 13 : 14 }) : null,
    children,
  );
}

function IconBtn({ name, label, onClick, disabled = false, tone = '', className = '', size = 15 }) {
  return h(
    'button',
    {
      type: 'button',
      className: 'avs-iconbtn' + (tone ? ' is-' + tone : '') + (className ? ' ' + className : ''),
      onClick,
      disabled,
      'aria-label': label,
      title: label,
    },
    h(Glyph, { name, size }),
  );
}

function Badge({ tone = '', children, title, icon = '', spin = false }) {
  return h(
    'span',
    { className: 'avs-badge' + (tone ? ' avs-badge-' + tone : ''), title: title || undefined },
    icon ? h(Glyph, { name: icon, size: 11 }) : spin ? h('span', { className: 'avs-badge-spin', 'aria-hidden': 'true' }) : null,
    children,
  );
}

function Spinner({ label }) {
  return h(
    'div',
    { className: 'avs-loading', role: 'status', 'aria-live': 'polite' },
    h('span', { className: 'avs-spinner', 'aria-hidden': 'true' }),
    label ? h('span', null, label) : null,
  );
}

function EmptyState({ icon = 'spark', title, hint, action, children }) {
  return h(
    'div',
    { className: 'avs-empty' },
    h('span', { className: 'avs-empty-icon' }, h(Glyph, { name: icon, size: 18 })),
    h('h3', null, title),
    hint ? h('p', null, hint) : null,
    action || null,
    children || null,
  );
}

function Field({ id, label, hint, error, required = false, children, className = '' }) {
  return h(
    'div',
    { className: 'avs-field' + (className ? ' ' + className : '') },
    label
      ? h(
          'label',
          { htmlFor: id || undefined, className: 'avs-field-label' },
          label,
          required ? h('span', { className: 'avs-required', 'aria-hidden': 'true' }, '*') : null,
        )
      : null,
    children,
    error ? h('div', { className: 'avs-field-error', role: 'alert' }, error) : null,
    hint ? h('div', { className: 'avs-field-hint' }, hint) : null,
  );
}

function Switch({ checked, onChange, label, disabled = false, id, title }) {
  return h(
    'button',
    {
      type: 'button',
      id: id || undefined,
      role: 'switch',
      'aria-checked': checked ? 'true' : 'false',
      className: 'avs-switch-row' + (checked ? ' is-on' : ''),
      onClick: () => onChange(!checked),
      disabled,
      title: title || undefined,
    },
    h('span', { className: 'avs-switch-track', 'aria-hidden': 'true' }, h('span', { className: 'avs-switch-knob' })),
    label ? h('span', { className: 'avs-switch-label' }, label) : null,
  );
}

function AssetThumb({ asset, size = 'md' }) {
  const cover = assetCover(asset);
  const kind = asset && asset.kind ? asset.kind : 'other';
  let icon = 'untitled';
  if (kind === 'scene') icon = 'image';
  else if (kind === 'prop') icon = 'layers';
  else if (kind === 'style') icon = 'spark';
  else if (kind === 'other') icon = 'doc';
  return h(
    'span',
    { className: 'avs-asset-thumb avs-asset-thumb-' + size + ' is-kind-' + kind, 'aria-hidden': 'true' },
    cover
      ? h('img', {
          src: cover.url,
          alt: '',
          loading: 'lazy',
          draggable: false,
          onError: (event) => {
            event.currentTarget.style.display = 'none';
          },
        })
      : null,
    h('span', { className: 'avs-asset-thumb-fallback' }, h(Glyph, { name: icon, size: size === 'sm' ? 14 : size === 'lg' ? 26 : 20 })),
  );
}

function Modal({ title, subtitle, onClose, onRequestClose, footer, size = 'md', closeLabel = 'Close', children, className = '', bodyClassName = '' }) {
  const containerRef = useRef(null);
  const tokenRef = useRef(null);
  if (!tokenRef.current) tokenRef.current = {};
  const close = onRequestClose || onClose;
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    const previous = document.activeElement;
    const token = tokenRef.current;
    AVS_MODAL_STACK.push(token);
    const container = containerRef.current;
    let first = container ? container.querySelector('[data-autofocus]') : null;
    if (!first && container) {
      first = container.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])');
    }
    if (first && typeof first.focus === 'function') {
      try {
        first.focus();
      } catch {
        /* focus is best effort */
      }
    }
    const onKey = (event) => {
      if (AVS_MODAL_STACK[AVS_MODAL_STACK.length - 1] !== token) return;
      if (event.key === 'Escape') {
        const handler = closeRef.current;
        if (handler) handler();
        return;
      }
      if (event.key !== 'Tab') return;
      const host = containerRef.current;
      if (!host) return;
      const nodes = Array.from(
        host.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((node) => node.offsetParent !== null || node === document.activeElement);
      if (!nodes.length) {
        event.preventDefault();
        return;
      }
      const firstNode = nodes[0];
      const lastNode = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === firstNode || !host.contains(active))) {
        event.preventDefault();
        lastNode.focus();
      } else if (!event.shiftKey && (active === lastNode || !host.contains(active))) {
        event.preventDefault();
        firstNode.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const index = AVS_MODAL_STACK.indexOf(token);
      if (index !== -1) AVS_MODAL_STACK.splice(index, 1);
      if (previous && typeof previous.focus === 'function') {
        try {
          previous.focus();
        } catch {
          /* focus is best effort */
        }
      }
    };
  }, []);

  return h(
    'div',
    {
      className: 'avs-modal-backdrop',
      role: 'presentation',
      onMouseDown: (event) => {
        if (event.target === event.currentTarget) {
          const handler = closeRef.current;
          if (handler) handler();
        }
      },
    },
    h(
      'div',
      {
        className: 'avs-modal' + (size === 'wide' ? ' is-wide' : size === 'xwide' ? ' is-xwide' : '') + (className ? ' ' + className : ''),
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': title || undefined,
        ref: containerRef,
        tabIndex: -1,
      },
      h(
        'div',
        { className: 'avs-modal-head' },
        h('div', { className: 'avs-modal-headcopy' }, h('h2', null, title), subtitle ? h('p', null, subtitle) : null),
        close
          ? h(IconBtn, { name: 'close', label: closeLabel, onClick: () => close() })
          : null,
      ),
      h('div', { className: 'avs-modal-body' + (bodyClassName ? ' ' + bodyClassName : '') }, children),
      footer ? h('div', { className: 'avs-modal-foot' }, footer) : null,
    ),
  );
}

function ConfirmDialog({ title, message, confirmLabel, cancelLabel, danger = false, busy = false, error = '', onConfirm, onCancel, closeLabel = 'Close', size = 'md' }) {
  return h(
    Modal,
    {
      title,
      size,
      closeLabel,
      onClose: onCancel,
      onRequestClose: busy ? () => {} : onCancel,
      footer: [
        h(Btn, { key: 'cancel', onClick: onCancel, disabled: busy }, cancelLabel),
        h(
          Btn,
          { key: 'ok', variant: danger ? 'danger' : 'primary', icon: busy ? '' : danger ? 'trash' : 'check', onClick: onConfirm, disabled: busy },
          busy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          confirmLabel,
        ),
      ],
    },
    error ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), error) : null,
    h('div', { className: 'avs-confirm-copy' }, message),
  );
}

/** Reusable tag filter bar (AND multi-select): used by the asset library and the shot asset picker. */
function TagFilterBar({ t, catalog, selected, onToggle, onClear, onManage }) {
  const list = Array.isArray(catalog) ? catalog : [];
  const selectedKeys = new Set((Array.isArray(selected) ? selected : []).map((entry) => tagKey(entry)));
  if (!list.length && !selectedKeys.size && !onManage) return null;
  return h(
    'div',
    { className: 'avs-tagfilter', role: 'group', 'aria-label': t('tagFilterLabel') },
    h('span', { className: 'avs-tagfilter-label' }, h(Glyph, { name: 'layers', size: 13 }), t('tagFilterLabel')),
    h(
      'div',
      { className: 'avs-tagfilter-chips' },
      list.length
        ? list.map((entry) => {
        const key = tagKey(entry.name);
        const active = selectedKeys.has(key);
        return h(
          'button',
          {
            key,
            type: 'button',
            className: 'avs-tagfilter-chip' + (active ? ' is-active' : ''),
            'aria-pressed': active ? 'true' : 'false',
            'data-tag-key': key,
            onClick: () => onToggle(entry.name),
          },
          entry.name,
          h('span', { className: 'avs-tagfilter-count' }, entry.count),
        );
          })
        : h('span', { className: 'avs-hint' }, t('tagFilterEmpty')),
    ),
    selectedKeys.size && onClear ? h(Btn, { size: 'sm', variant: 'ghost', icon: 'close', onClick: onClear }, t('clearTagFilter')) : null,
    onManage ? h(Btn, { size: 'sm', variant: 'ghost', icon: 'folder', onClick: onManage }, t('manageTags')) : null,
  );
}
