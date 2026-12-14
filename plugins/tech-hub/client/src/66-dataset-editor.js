    function DatasetEditor({ initial, t, saving, onClose, onSave }) {
      const [draft, setDraft] = useState(() =>
        initial
          ? {
              name: initial.name,
              description: initial.description,
              raw: initial.raw,
              sourceName: initial.sourceName,
            }
          : { name: '', description: '', raw: '', sourceName: '' },
      );
      const [error, setError] = useState('');
      const [dragging, setDragging] = useState(false);
      const inputRef = useRef(null);
      const detectedFormat = useMemo(
        () => detectDatasetFormat(draft.raw, draft.sourceName, initial?.format || 'jsonl'),
        [draft.raw, draft.sourceName, initial?.format],
      );
      const hasContent = draft.raw.trim() !== '';
      const parsed = useMemo(
        () => parseDatasetText(draft.raw, detectedFormat, 20, t),
        [draft.raw, detectedFormat, t],
      );

      const readFile = async (file) => {
        if (!file) return;
        if (file.size > 8 * 1024 * 1024) {
          setError(t('datasets.fileTooLarge'));
          return;
        }
        const lower = file.name.toLowerCase();
        if (!lower.endsWith('.jsonl') && !lower.endsWith('.csv')) {
          setError(t('datasets.unsupported'));
          return;
        }
        try {
          const raw = await file.text();
          setDraft((current) => ({
            ...current,
            raw,
            sourceName: file.name,
            name: current.name || file.name.replace(/\.(jsonl|csv)$/i, ''),
          }));
          setError('');
        } catch {
          setError(t('datasets.readError'));
        }
      };

      const submit = () => {
        if (draft.name.trim() === '') {
          setError(t('datasets.nameRequired'));
          return;
        }
        if (draft.raw.trim() === '') {
          setError(t('datasets.emptyRaw'));
          return;
        }
        if (parsed.error) {
          setError(t('datasets.parseError', { message: parsed.error }));
          return;
        }
        if (parsed.rowCount === 0) {
          setError(t('datasets.noRows'));
          return;
        }
        const now = Date.now();
        onSave({
          id: initial?.id || uid('dataset'),
          name: draft.name.trim(),
          description: draft.description.trim(),
          format: detectedFormat,
          raw: draft.raw,
          columns: parsed.columns,
          rowCount: parsed.rowCount,
          sourceName: draft.sourceName,
          createdAt: initial?.createdAt || now,
          updatedAt: now,
        });
      };

      return h(
        Modal,
        {
          title: initial ? t('datasets.editTitle') : t('datasets.newTitle'),
          subtitle: t('datasets.subtitle'),
          onClose,
          t,
          width: 'min(980px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'cancel', variant: 'ghost', onClick: onClose, disabled: saving }, t('common.cancel')),
            h(Button, { key: 'save', variant: 'primary', icon: 'save', onClick: submit, disabled: saving }, saving ? t('common.saving') : t('common.save')),
          ],
        },
        h(
          'div',
          { className: 'th-form' },
          error ? h('div', { className: 'th-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 16 }), h('span', null, error)) : null,
          h(
            'div',
            { className: 'th-form-grid' },
            h(Field, { label: t('datasets.name'), required: true }, h('input', {
              className: 'th-input',
              value: draft.name,
              autoFocus: true,
              placeholder: t('datasets.namePlaceholder'),
              onChange: (event) => setDraft((current) => ({ ...current, name: event.target.value })),
            })),
            h(Field, { label: t('datasets.detectedFormat') }, h(
              'div',
              { className: 'th-detected-format' },
              h('span', { className: 'th-format-pill' }, hasContent ? t(`datasets.${detectedFormat}`) : t('datasets.autoDetectPending')),
              h('span', { className: 'th-field-hint' }, t('datasets.autoDetectHint')),
            )),
            h(Field, { label: t('datasets.description'), className: 'th-span-2' }, h('input', {
              className: 'th-input',
              value: draft.description,
              placeholder: t('datasets.descriptionPlaceholder'),
              onChange: (event) => setDraft((current) => ({ ...current, description: event.target.value })),
            })),
          ),
          h(
            'div',
            {
              className: cx('th-dropzone', dragging && 'is-dragging'),
              onClick: () => inputRef.current?.click(),
              onDragOver: (event) => {
                event.preventDefault();
                setDragging(true);
              },
              onDragLeave: () => setDragging(false),
              onDrop: (event) => {
                event.preventDefault();
                setDragging(false);
                void readFile(event.dataTransfer.files?.[0]);
              },
              role: 'button',
              tabIndex: 0,
              onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
              },
            },
            h(Icon, { name: 'upload', size: 22 }),
            h('div', { className: 'th-dropzone-copy' }, h('strong', null, draft.sourceName || t('datasets.import')), h('span', null, draft.sourceName ? t('datasets.replaceFile') : t('datasets.drop'))),
            h('input', {
              ref: inputRef,
              type: 'file',
              accept: '.jsonl,.csv,application/json,text/csv',
              className: 'th-visually-hidden',
              onChange: (event) => {
                void readFile(event.target.files?.[0]);
                event.target.value = '';
              },
            }),
          ),
          h(
            'div',
            { className: 'th-dataset-grid' },
            h(
              'div',
              { className: 'th-dataset-editor' },
              h('div', { className: 'th-section-head th-section-head-tight' }, h('div', null, h('h3', null, t('datasets.editor')), h('p', null, t('datasets.editorHint')))),
              h('textarea', {
                className: 'th-textarea th-codearea',
                value: draft.raw,
                placeholder: t(detectedFormat === 'csv' ? 'datasets.contentPlaceholderCsv' : 'datasets.contentPlaceholderJsonl'),
                spellCheck: false,
                onChange: (event) => setDraft((current) => ({ ...current, raw: event.target.value })),
              }),
            ),
            h(
              'div',
              { className: 'th-dataset-preview' },
              h(
                'div',
                { className: 'th-preview-head' },
                h('h3', null, t('datasets.preview')),
                h('span', null, `${t('common.rows', { n: parsed.rowCount })} · ${t('common.columns', { n: parsed.columns.length })}`),
              ),
              parsed.error
                ? h('div', { className: 'th-parse-error' }, h(Icon, { name: 'alert', size: 16 }), h('span', null, t('datasets.parseError', { message: parsed.error })))
                : h(PreviewTable, { columns: parsed.columns, rows: parsed.rows, emptyLabel: t('datasets.noPreview'), maxRows: 6 }),
            ),
          ),
        ),
      );
    }

    function DatasetPreview({ dataset, t, onClose, onEdit, onOpenFolder }) {
      const parsed = useMemo(
        () => parseDatasetText(dataset.raw, dataset.format, 200, t),
        [dataset.raw, dataset.format, t],
      );
      return h(
        Modal,
        {
          title: dataset.name,
          subtitle: dataset.description || t('datasets.previewTitle'),
          onClose,
          t,
          width: 'min(1040px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'close', variant: 'ghost', onClick: onClose }, t('common.close')),
            h(Button, { key: 'folder', variant: 'secondary', icon: 'folder', onClick: () => onOpenFolder(dataset.id) }, t('datasets.openFolder')),
            h(Button, { key: 'edit', variant: 'primary', icon: 'edit', onClick: onEdit }, t('common.edit')),
          ],
        },
        h(
          'div',
          { className: 'th-preview-detail' },
          h(
            'div',
            { className: 'th-preview-stats' },
            h('span', { className: 'th-format-pill' }, t(`datasets.${dataset.format}`)),
            h('span', null, `${t('datasets.rowsTotal')} ${dataset.rowCount}`),
            h('span', null, `${t('datasets.columnsTotal')} ${dataset.columns.length}`),
            h('span', null, `${t('common.updated')} ${formatDate(dataset.updatedAt)}`),
            dataset.sourceName ? h('span', { className: 'th-source-name' }, h(Icon, { name: 'file', size: 13 }), dataset.sourceName) : null,
          ),
          parsed.error
            ? h('div', { className: 'th-parse-error' }, t('datasets.parseError', { message: parsed.error }))
            : h(PreviewTable, { columns: parsed.columns, rows: parsed.rows, emptyLabel: t('datasets.noPreview'), maxRows: 20 }),
          h(
            'details',
            { className: 'th-raw-details' },
            h('summary', null, t('datasets.raw')),
            h('pre', null, dataset.raw.length > 20000 ? `${dataset.raw.slice(0, 20000)}\n…` : dataset.raw),
          ),
        ),
      );
    }
