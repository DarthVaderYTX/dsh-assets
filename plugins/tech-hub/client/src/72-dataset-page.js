    function DatasetsPage({ data, t, query, setQuery, onNew, onPreview, onEdit, onDelete, onOpenFolder }) {
      const rows = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return data.datasets
          .filter(
            (dataset) =>
              needle === '' ||
              dataset.name.toLowerCase().includes(needle) ||
              dataset.description.toLowerCase().includes(needle) ||
              dataset.columns.some((column) => column.toLowerCase().includes(needle)),
          )
          .sort((left, right) => right.updatedAt - left.updatedAt);
      }, [data.datasets, query]);

      return h(
        'div',
        { className: 'th-page' },
        h(
          'div',
          { className: 'th-pagehead' },
          h(
            'div',
            { className: 'th-pagehead-copy' },
            h('span', { className: 'th-kicker' }, t('datasets.kicker')),
            h('h1', null, t('datasets.title')),
            h('p', null, t('datasets.subtitle')),
          ),
          h(Button, { variant: 'primary', icon: 'plus', onClick: onNew }, t('datasets.new')),
        ),
        h(
          'div',
          { className: 'th-toolbar' },
          h(
            'div',
            { className: 'th-search' },
            h(Icon, { name: 'search', size: 16 }),
            h('input', {
              className: 'th-input',
              type: 'search',
              value: query,
              placeholder: t('datasets.search'),
              'aria-label': t('datasets.search'),
              onChange: (event) => setQuery(event.target.value),
            }),
          ),
          h('span', { className: 'th-toolbar-count' }, t('datasets.count', { n: rows.length })),
        ),
        rows.length === 0
          ? h(EmptyState, {
              icon: 'database',
              title: data.datasets.length === 0 ? t('datasets.empty') : t('common.none'),
              hint: data.datasets.length === 0 ? t('datasets.emptyHint') : t('datasets.search'),
              actionLabel: data.datasets.length === 0 ? t('datasets.emptyAction') : undefined,
              onAction: onNew,
            })
          : h(
              'div',
              { className: 'th-card-grid' },
              rows.map((dataset) =>
                h(
                  'article',
                  { key: dataset.id, className: 'th-card th-dataset-card' },
                  h(
                    'div',
                    { className: 'th-card-head' },
                    h(
                      'div',
                      { className: 'th-card-title' },
                      h('span', { className: 'th-card-glyph is-dataset' }, h(Icon, { name: 'database', size: 18 })),
                      h('div', null, h('h3', null, dataset.name), h('p', null, dataset.description || t('common.noDescription'))),
                    ),
                    h(
                      'div',
                      { className: 'th-card-actions' },
                      h(Button, { size: 'sm', variant: 'ghost', onClick: () => onPreview(dataset) }, t('common.preview')),
                      h(IconButton, { icon: 'folder', label: t('datasets.openFolder'), onClick: () => onOpenFolder(dataset.id) }),
                      h(IconButton, { icon: 'edit', label: t('common.edit'), onClick: () => onEdit(dataset) }),
                      h(IconButton, { icon: 'trash', label: t('common.delete'), onClick: () => onDelete(dataset), className: 'th-danger-hover' }),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'th-dataset-meta' },
                    h('span', { className: 'th-format-pill' }, t(`datasets.${dataset.format}`)),
                    h('span', null, t('common.rows', { n: dataset.rowCount })),
                    h('span', null, t('common.columns', { n: dataset.columns.length })),
                    dataset.sourceName ? h('span', { className: 'th-source-name' }, h(Icon, { name: 'file', size: 13 }), dataset.sourceName) : null,
                  ),
                  h(
                    'div',
                    { className: 'th-column-chips' },
                    dataset.columns.slice(0, 8).map((column) => h('span', { key: column, className: 'th-column-chip' }, column)),
                    dataset.columns.length > 8 ? h('span', { className: 'th-column-chip is-more' }, `+${dataset.columns.length - 8}`) : null,
                  ),
                  h(
                    'div',
                    { className: 'th-card-foot' },
                    h('span', null, `${t('common.updated')} ${formatDate(dataset.updatedAt)}`),
                    h(Button, { size: 'sm', variant: 'ghost', icon: 'edit', onClick: () => onEdit(dataset) }, t('common.edit')),
                  ),
                ),
              ),
            ),
      );
    }
