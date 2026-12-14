    function Icon({ name, size = 16, className }) {
      const paths = ICON_PATHS[name] ?? ICON_PATHS.cube;
      const filled = FILLED_ICONS.has(name);
      return h(
        'svg',
        {
          className: cx('th-icon', className),
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: filled ? 'currentColor' : 'none',
          stroke: filled ? 'none' : 'currentColor',
          strokeWidth: filled ? 0 : 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          focusable: 'false',
        },
        paths.map((d, index) => h('path', { key: index, d })),
      );
    }

    function TechHubLogo({ size = 34 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 64 64',
          'aria-hidden': 'true',
          className: 'th-logo-svg',
        },
        h(
          'defs',
          null,
          h(
            'clipPath',
            { id: 'th-header-flask-clip' },
            h('path', { d: 'M26 12h12v12l15 24c2 3.2-.3 7-4 7H15c-3.7 0-6-3.8-4-7l15-24V12Z' }),
          ),
        ),
        h('rect', {
          x: 4,
          y: 4,
          width: 56,
          height: 56,
          rx: 16,
          fill: '#ffffff',
          stroke: '#111827',
          strokeWidth: 2.5,
        }),
        h('rect', {
          x: 12,
          y: 36,
          width: 40,
          height: 24,
          fill: '#1565c0',
          clipPath: 'url(#th-header-flask-clip)',
        }),
        h('path', {
          d: 'M26 12h12v12l15 24c2 3.2-.3 7-4 7H15c-3.7 0-6-3.8-4-7l15-24V12Z',
          fill: 'none',
          stroke: '#111827',
          strokeWidth: 3.2,
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M24 12h16',
          fill: 'none',
          stroke: '#111827',
          strokeWidth: 3.2,
          strokeLinecap: 'round',
        }),
        h('circle', { cx: 29.5, cy: 29, r: 1.9, fill: '#111827' }),
        h('circle', { cx: 35, cy: 33, r: 1.1, fill: '#111827' }),
      );
    }

    function Button({ variant = 'secondary', size = 'md', icon, iconSize, children, className, ...rest }) {
      return h(
        'button',
        {
          type: 'button',
          className: cx('th-btn', `th-btn-${variant}`, `th-btn-${size}`, className),
          ...rest,
        },
        icon ? h(Icon, { name: icon, size: iconSize ?? (size === 'sm' ? 14 : 15) }) : null,
        children === undefined || children === null ? null : h('span', { className: 'th-btn-label' }, children),
      );
    }

    function IconButton({ icon, label, className, ...rest }) {
      return h(
        'button',
        {
          type: 'button',
          className: cx('th-iconbtn', className),
          'aria-label': label,
          title: label,
          ...rest,
        },
        h(Icon, { name: icon, size: 16 }),
      );
    }

    function StatusBadge({ status, t }) {
      return h(
        'span',
        { className: cx('th-badge', `th-badge-${status}`) },
        h('span', { className: 'th-badge-dot' }),
        t(`status.${status}`),
      );
    }

    function Field({ label, hint, required, children, className }) {
      return h(
        'label',
        { className: cx('th-field', className) },
        h(
          'span',
          { className: 'th-field-label' },
          label,
          required ? h('span', { className: 'th-required' }, '*') : null,
        ),
        children,
        hint ? h('span', { className: 'th-field-hint' }, hint) : null,
      );
    }

    function EmptyState({ icon, title, hint, actionLabel, onAction }) {
      return h(
        'div',
        { className: 'th-empty' },
        h('span', { className: 'th-empty-icon' }, h(Icon, { name: icon, size: 26 })),
        h('h3', null, title),
        hint ? h('p', null, hint) : null,
        actionLabel
          ? h(Button, { variant: 'primary', icon: 'plus', onClick: onAction }, actionLabel)
          : null,
      );
    }

    function Spinner({ label }) {
      return h(
        'div',
        { className: 'th-loading', role: 'status' },
        h('span', { className: 'th-spinner' }),
        h('span', null, label),
      );
    }

    /** Open modal ids, innermost last; only the topmost one reacts to Escape. */
    const MODAL_STACK = [];
    let modalSequence = 0;

    function Modal({ title, subtitle, onClose, children, footer, width = 'min(880px, calc(100vw - 32px))', t, className }) {
      const modalIdRef = useRef(null);
      if (modalIdRef.current === null) {
        modalSequence += 1;
        modalIdRef.current = modalSequence;
      }
      useEffect(() => {
        const id = modalIdRef.current;
        MODAL_STACK.push(id);
        return () => {
          const index = MODAL_STACK.lastIndexOf(id);
          if (index >= 0) MODAL_STACK.splice(index, 1);
        };
      }, []);
      useEffect(() => {
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return;
          // A confirmation/log dialog stacked above another modal owns the key.
          if (MODAL_STACK[MODAL_STACK.length - 1] !== modalIdRef.current) return;
          event.preventDefault();
          event.stopPropagation();
          if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
          onClose();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
      }, [onClose]);

      return h(
        'div',
        {
          className: 'th-modal-backdrop',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) onClose();
          },
        },
        h(
          'section',
          {
            className: cx('th-modal', className),
            style: { maxWidth: width },
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': title,
          },
          h(
            'header',
            { className: 'th-modal-head' },
            h(
              'div',
              { className: 'th-modal-title' },
              h('h2', null, title),
              subtitle ? h('p', null, subtitle) : null,
            ),
            h(IconButton, { icon: 'x', label: t('common.close'), onClick: onClose }),
          ),
          h('div', { className: 'th-modal-body' }, children),
          footer ? h('footer', { className: 'th-modal-foot' }, footer) : null,
        ),
      );
    }

    function ConfirmDialog({ state, onClose, t }) {
      const [busy, setBusy] = useState(false);
      if (!state) return null;
      const confirm = async () => {
        if (busy) return;
        setBusy(true);
        let ok = false;
        try {
          ok = await state.onConfirm();
        } finally {
          setBusy(false);
        }
        if (ok) onClose();
      };
      return h(
        Modal,
        {
          title: state.title,
          subtitle: state.body,
          onClose: busy ? () => {} : onClose,
          width: 'min(440px, calc(100vw - 32px))',
          t,
          footer: [
            h(Button, { key: 'cancel', variant: 'ghost', onClick: onClose, disabled: busy }, t('common.cancel')),
            h(
              Button,
              { key: 'confirm', variant: 'danger', onClick: confirm, disabled: busy, icon: 'trash' },
              busy ? t('common.saving') : state.confirmLabel || t('confirm.delete'),
            ),
          ],
        },
        h('div', { className: 'th-confirm-note' }, h(Icon, { name: 'alert', size: 18 }), h('span', null, t('common.deleteIrreversible'))),
      );
    }
