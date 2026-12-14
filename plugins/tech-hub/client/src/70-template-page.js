    function TemplatesPage({ data, t, query, setQuery, onNew, onPreview, onEdit, onDelete, onOpenFolder, usage }) {
      const stageById = useMemo(() => new Map((data.stages || []).map((stage) => [stage.id, stage])), [data.stages]);
      const rows = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return data.templates
          .filter((template) => {
            if (needle === '') return true;
            if (template.name.toLowerCase().includes(needle) || template.description.toLowerCase().includes(needle)) return true;
            return template.stages.some((entry) => {
              const stage = stageById.get(entry.stageId);
              return Boolean(stage) && (stage.name.toLowerCase().includes(needle) || stage.command.toLowerCase().includes(needle));
            });
          })
          .sort((left, right) => right.updatedAt - left.updatedAt);
      }, [data.templates, query, stageById]);

      return h(
        'div',
        { className: 'th-page' },
        h(
          'div',
          { className: 'th-pagehead' },
          h(
            'div',
            { className: 'th-pagehead-copy' },
            h('span', { className: 'th-kicker' }, t('templates.kicker')),
            h('h1', null, t('templates.title')),
            h('p', null, t('templates.subtitle')),
          ),
          h(Button, { variant: 'primary', icon: 'plus', onClick: onNew }, t('templates.new')),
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
              placeholder: t('templates.search'),
              'aria-label': t('templates.search'),
              onChange: (event) => setQuery(event.target.value),
            }),
          ),
          h('span', { className: 'th-toolbar-count' }, t('templates.count', { n: rows.length })),
        ),
        rows.length === 0
          ? h(EmptyState, {
              icon: 'layers',
              title: data.templates.length === 0 ? t('templates.empty') : t('common.none'),
              hint: data.templates.length === 0 ? t('templates.emptyHint') : t('templates.search'),
              actionLabel: data.templates.length === 0 ? t('templates.emptyAction') : undefined,
              onAction: onNew,
            })
          : h(
              'div',
              { className: 'th-card-grid' },
              rows.map((template) =>
                h(
                  'article',
                  {
                    key: template.id,
                    className: 'th-card th-template-card th-clickable-card',
                    onClick: () => onPreview(template),
                  },
                  h(
                    'div',
                    { className: 'th-card-head' },
                    h(
                      'div',
                      { className: 'th-card-title' },
                      h('span', { className: 'th-card-glyph is-template' }, h(Icon, { name: 'layers', size: 18 })),
                      h('div', null, h('h3', null, template.name), h('p', null, template.description || t('common.noDescription'))),
                    ),
                    h(
                      'div',
                      { className: 'th-card-actions', onClick: (event) => event.stopPropagation() },
                      h(Button, { size: 'sm', variant: 'ghost', onClick: () => onPreview(template) }, t('common.preview')),
                      h(IconButton, { icon: 'folder', label: t('templates.openFolder'), onClick: () => onOpenFolder(template.id) }),
                      h(IconButton, { icon: 'edit', label: t('common.edit'), onClick: () => onEdit(template) }),
                      h(IconButton, { icon: 'trash', label: t('common.delete'), onClick: () => onDelete(template), className: 'th-danger-hover' }),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'th-card-foot' },
                    h(
                      'span',
                      null,
                      `${t('templates.stageCount', { n: template.stages.length })}${
                        template.parameters?.length ? ` · ${t('templates.parameterCount', { n: template.parameters.length })}` : ''
                      }`,
                    ),
                    h(
                      'span',
                      { className: 'th-card-dataset' },
                      h(Icon, { name: 'database', size: 12 }),
                      ' ',
                      (template.datasetId && (data.datasets || []).find((item) => item.id === template.datasetId)?.name)
                        || (template.datasetId ? t('templates.datasetMissing') : t('templates.noDataset')),
                    ),
                    h('span', null, usage(template.id) > 0 ? t('templates.usedBy', { n: usage(template.id) }) : t('common.updated') + ' ' + formatDate(template.updatedAt)),
                  ),
                ),
              ),
            ),
      );
    }
