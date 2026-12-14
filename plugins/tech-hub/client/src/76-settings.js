    function WorkspaceSettings({ settings, t, onClose, onSave, onReset, onImported }) {
      const defaultWorkspace = settings?.defaultWorkspace || settings?.workspace || '';
      const [pathValue, setPathValue] = useState(settings?.configured || '');
      const [error, setError] = useState('');
      const [busy, setBusy] = useState(false);
      const [resetConfirming, setResetConfirming] = useState(false);
      const [resetBusy, setResetBusy] = useState(false);
      const [resetError, setResetError] = useState('');
      const [includeTasks, setIncludeTasks] = useState(false);
      const [exportBusy, setExportBusy] = useState(false);
      const [importBusy, setImportBusy] = useState(false);
      const [bundleError, setBundleError] = useState('');
      const fileInputRef = useRef(null);
      const effective = pathValue.trim() || defaultWorkspace;
      const locked = busy || resetBusy || exportBusy || importBusy;
      const submit = async () => {
        setBusy(true);
        setError('');
        const result = await onSave(pathValue.trim());
        setBusy(false);
        if (result.ok) onClose();
        else setError(result.message || t('workspace.saveFailed', { message: '' }));
      };
      const reset = async () => {
        setResetBusy(true);
        setResetError('');
        const result = await onReset();
        setResetBusy(false);
        if (result.ok) onClose();
        else setResetError(result.message || t('workspace.resetFailed', { message: '' }));
      };
      const exportBundle = async () => {
        setExportBusy(true);
        setBundleError('');
        try {
          const response = await fetch(
            `${API_BASE}/workspace/export?includeTasks=${includeTasks ? '1' : '0'}`,
            { cache: 'no-store', credentials: 'same-origin' },
          );
          if (!response.ok) {
            const payload = await response.json().catch(() => null);
            throw new Error(payload?.error?.message || `HTTP ${response.status}`);
          }
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
          triggerDownload(url, `techhub-workspace-${stamp}.zip`);
          window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        } catch (caught) {
          setBundleError(t('workspace.exportFailed', { message: caught instanceof Error ? caught.message : String(caught) }));
        } finally {
          setExportBusy(false);
        }
      };
      const importBundle = async (file) => {
        if (!file) return;
        if (!window.confirm(t('workspace.importConfirm'))) {
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }
        setImportBusy(true);
        setBundleError('');
        try {
          const response = await fetch(`${API_BASE}/workspace/import`, {
            method: 'POST',
            headers: { 'content-type': 'application/zip' },
            credentials: 'same-origin',
            body: file,
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
          if (onImported) await onImported(payload);
          onClose();
        } catch (caught) {
          setBundleError(t('workspace.importFailed', { message: caught instanceof Error ? caught.message : String(caught) }));
        } finally {
          setImportBusy(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      };
      return h(
        Modal,
        {
          title: t('workspace.title'),
          subtitle: t('workspace.subtitle'),
          onClose: locked ? () => {} : onClose,
          t,
          width: 'min(640px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'cancel', variant: 'ghost', onClick: onClose, disabled: locked }, t('common.cancel')),
            h(Button, { key: 'save', variant: 'primary', icon: 'save', onClick: submit, disabled: locked }, busy ? t('common.saving') : t('common.save')),
          ],
        },
        h(
          'div',
          { className: 'th-form' },
          error ? h('div', { className: 'th-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 16 }), h('span', null, error)) : null,
          h(
            Field,
            { label: t('workspace.path'), hint: t('workspace.hint') },
            h('input', {
              className: 'th-input th-mono',
              value: pathValue,
              placeholder: defaultWorkspace || t('workspace.placeholder'),
              autoFocus: true,
              onChange: (event) => setPathValue(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter' && !locked) submit();
              },
            }),
          ),
          h(
            'div',
            { className: 'th-workspace-preview' },
            h(Icon, { name: 'folder', size: 16 }),
            h(
              'div',
              null,
              h('span', null, t('workspace.current')),
              h('code', null, effective || '—'),
            ),
          ),
          h(
            'div',
            { className: 'th-workspace-actions' },
            h(
              Button,
              {
                variant: 'ghost',
                size: 'sm',
                onClick: () => {
                  setPathValue('');
                  setError('');
                },
              },
              t('workspace.useDefault'),
            ),
            h('span', null, t('workspace.defaultPath', { path: defaultWorkspace || '—' })),
          ),
          h(
            'div',
            { className: 'th-workspace-bundle' },
            h(
              'div',
              { className: 'th-workspace-bundle-head' },
              h(Icon, { name: 'cube', size: 16 }),
              h('strong', null, t('workspace.bundleTitle')),
            ),
            h('p', null, t('workspace.bundleHint')),
            h(
              'label',
              { className: 'th-workspace-check' },
              h('input', {
                type: 'checkbox',
                checked: includeTasks,
                disabled: locked,
                onChange: (event) => setIncludeTasks(event.target.checked),
              }),
              h('span', null, t('workspace.includeTasks')),
              h('em', null, t('workspace.includeTasksHint')),
            ),
            bundleError ? h('div', { className: 'th-form-error', role: 'alert' }, h('span', null, bundleError)) : null,
            h(
              'div',
              { className: 'th-workspace-bundle-actions' },
              h(
                Button,
                {
                  size: 'sm',
                  variant: 'secondary',
                  icon: 'download',
                  disabled: locked,
                  onClick: exportBundle,
                },
                exportBusy ? t('workspace.exporting') : t('workspace.export'),
              ),
              h(
                Button,
                {
                  size: 'sm',
                  variant: 'ghost',
                  icon: 'upload',
                  disabled: locked,
                  onClick: () => fileInputRef.current?.click(),
                },
                importBusy ? t('workspace.importing') : t('workspace.import'),
              ),
              h('input', {
                ref: fileInputRef,
                type: 'file',
                accept: '.zip,application/zip',
                style: { display: 'none' },
                onChange: (event) => {
                  const file = event.target.files?.[0];
                  if (file) void importBundle(file);
                },
              }),
            ),
          ),
          h(
            'div',
            { className: 'th-danger-zone' },
            h(
              'div',
              { className: 'th-danger-title' },
              h(Icon, { name: 'alert', size: 16 }),
              h('strong', null, t('workspace.resetTitle')),
            ),
            h('p', null, t('workspace.resetHint')),
            resetError ? h('div', { className: 'th-form-error', role: 'alert' }, h('span', null, resetError)) : null,
            resetConfirming
              ? h(
                  'div',
                  { className: 'th-danger-actions' },
                  h(
                    Button,
                    {
                      variant: 'ghost',
                      size: 'sm',
                      disabled: resetBusy,
                      onClick: () => {
                        setResetConfirming(false);
                        setResetError('');
                      },
                    },
                    t('common.cancel'),
                  ),
                  h(
                    Button,
                    { variant: 'danger', size: 'sm', icon: 'trash', disabled: resetBusy, onClick: reset },
                    resetBusy ? t('workspace.resetBusy') : t('workspace.resetConfirm'),
                  ),
                )
              : h(
                  Button,
                  { variant: 'danger', size: 'sm', icon: 'trash', onClick: () => setResetConfirming(true), disabled: locked },
                  t('workspace.resetTitle'),
                ),
          ),
        ),
      );
    }

    function ThemePicker({ value, t, onClose, onSelect, saving }) {
      return h(
        Modal,
        {
          title: t('theme.title'),
          subtitle: t('theme.subtitle'),
          onClose,
          t,
          width: 'min(620px, calc(100vw - 24px))',
          footer: [h(Button, { key: 'close', variant: 'ghost', onClick: onClose }, t('common.close'))],
        },
        h(
          'div',
          { className: 'th-theme-grid' },
          THEME_PRESETS.map((preset) =>
            h(
              'button',
              {
                key: preset.id,
                type: 'button',
                className: cx('th-theme-card', value === preset.id && 'is-active'),
                'aria-pressed': value === preset.id,
                disabled: saving,
                onClick: () => onSelect(preset.id),
              },
              h('span', {
                className: 'th-theme-swatch',
                style: {
                  background: `linear-gradient(135deg, ${preset.colors[0]} 0 38%, ${preset.colors[1]} 38% 70%, ${preset.colors[2]} 70%)`,
                },
              }),
              h(
                'span',
                { className: 'th-theme-copy' },
                h('strong', null, t(preset.label)),
                h('span', null, t(preset.hint)),
              ),
              value === preset.id
                ? h('span', { className: 'th-theme-check' }, h(Icon, { name: 'check', size: 15 }), t('theme.current'))
                : null,
            ),
          ),
        ),
      );
    }
