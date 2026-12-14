    function TasksPage({
      data,
      t,
      query,
      setQuery,
      filter,
      setFilter,
      onNew,
      onOpen,
      onEdit,
      onDelete,
      onRun,
      onStop,
      onOpenFolder,
      busyTaskId,
      stoppingRunId,
    }) {
      const tasks = data.tasks;
      const runs = data.runs;
      const datasets = data.datasets;
      const templates = data.templates;
      const runningCount = runs.filter((run) => run.status === 'running').length;
      const rows = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return tasks
          .filter((task) => {
            const run = latestRunOf(task.id, runs);
            const status = run ? run.status : 'idle';
            if (filter !== 'all' && filter !== status) return false;
            if (needle === '') return true;
            const datasetNames = taskDatasetNames(task, templates, datasets);
            return (
              task.name.toLowerCase().includes(needle) ||
              task.description.toLowerCase().includes(needle) ||
              datasetNames.some((name) => name.toLowerCase().includes(needle)) ||
              task.groups.some((group) => group.name.toLowerCase().includes(needle))
            );
          })
          .sort((left, right) => right.updatedAt - left.updatedAt);
      }, [tasks, runs, datasets, templates, query, filter]);
      const filters = [
        ['all', t('common.all')],
        ['running', t('status.running')],
        ['completed', t('status.completed')],
        ['failed', t('status.failed')],
        ['idle', t('status.idle')],
      ];

      return h(
        'div',
        { className: 'th-page' },
        h(
          'div',
          { className: 'th-pagehead' },
          h(
            'div',
            { className: 'th-pagehead-copy' },
            h('span', { className: 'th-kicker' }, t('tasks.kicker')),
            h('h1', null, t('tasks.title')),
            h('p', null, t('tasks.subtitle')),
          ),
          h(Button, { variant: 'primary', icon: 'plus', onClick: onNew }, t('tasks.new')),
        ),
        h(
          'div',
          { className: 'th-stats' },
          h(
            'div',
            { className: 'th-stat' },
            h('span', { className: 'th-stat-icon' }, h(Icon, { name: 'list', size: 18 })),
            h('div', null, h('strong', null, tasks.length), h('span', null, t('tasks.total'))),
          ),
          h(
            'div',
            { className: 'th-stat' },
            h('span', { className: 'th-stat-icon is-running' }, h(Icon, { name: 'play', size: 16 })),
            h('div', null, h('strong', null, runningCount), h('span', null, t('tasks.running'))),
          ),
          h(
            'div',
            { className: 'th-stat' },
            h('span', { className: 'th-stat-icon is-template' }, h(Icon, { name: 'layers', size: 18 })),
            h('div', null, h('strong', null, data.templates.length), h('span', null, t('tasks.templates'))),
          ),
          h(
            'div',
            { className: 'th-stat' },
            h('span', { className: 'th-stat-icon is-dataset' }, h(Icon, { name: 'database', size: 18 })),
            h('div', null, h('strong', null, data.datasets.length), h('span', null, t('tasks.datasets'))),
          ),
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
              placeholder: t('tasks.search'),
              'aria-label': t('tasks.search'),
              onChange: (event) => setQuery(event.target.value),
            }),
          ),
          h(
            'div',
            { className: 'th-segmented', role: 'group', 'aria-label': t('tasks.runStatus') },
            filters.map(([value, label]) =>
              h(
                'button',
                {
                  key: value,
                  type: 'button',
                  className: cx('th-segment', filter === value && 'is-active'),
                  'aria-pressed': filter === value,
                  onClick: () => setFilter(value),
                },
                label,
              ),
            ),
          ),
        ),
        rows.length === 0
          ? h(EmptyState, {
              icon: 'list',
              title: tasks.length === 0 ? t('tasks.empty') : t('common.none'),
              hint: tasks.length === 0 ? t('tasks.emptyHint') : t('tasks.search'),
              actionLabel: tasks.length === 0 ? t('tasks.emptyAction') : undefined,
              onAction: onNew,
            })
          : h(
              'div',
              { className: 'th-task-grid' },
              rows.map((task) => {
                const run = latestRunOf(task.id, runs);
                const status = run ? run.status : 'idle';
                const activeRun = runs.find((candidate) => candidate.taskId === task.id && candidate.status === 'running') ?? null;
                const datasetNames = taskDatasetNames(task, templates, datasets);
                const stageCount = task.groups.reduce((total, group) => total + group.stageConfigs.length, 0);
                const parameterGroups = task.groups
                  .map((group) => ({ group, parameters: parameterRowsForGroup(group, templates) }))
                  .filter((entry) => entry.parameters.length > 0);
                const busy = busyTaskId === task.id;
                return h(
                  'article',
                  {
                    key: task.id,
                    className: cx('th-taskcard', `is-${status}`),
                    onClick: () => onOpen(task),
                  },
                  h(
                    'div',
                    { className: 'th-taskcard-top' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'th-taskcard-title',
                        onClick: (event) => {
                          event.stopPropagation();
                          onOpen(task);
                        },
                      },
                      h('span', { className: 'th-taskcard-glyph' }, h(Icon, { name: 'cube', size: 18 })),
                      h(
                        'span',
                        { className: 'th-taskcard-copy' },
                        h('strong', null, task.name),
                        h('span', null, task.description || t('common.noDescription')),
                      ),
                    ),
                    h(StatusBadge, { status, t }),
                  ),
                  h(
                    'div',
                    { className: 'th-taskcard-meta' },
                    h('span', null, h(Icon, { name: 'database', size: 14 }), datasetNames.length > 0 ? datasetNames.join(' / ') : t('tasks.noDataset')),
                    h('span', null, h(Icon, { name: 'layers', size: 14 }), t('tasks.groups', { n: task.groups.length })),
                    h('span', null, h(Icon, { name: 'terminal', size: 14 }), t('tasks.stages', { n: stageCount })),
                    h('span', null, h(Icon, { name: 'clock', size: 14 }), formatDate(task.updatedAt)),
                  ),
                  h(
                    'div',
                    { className: 'th-taskcard-groups' },
                    task.groups.map((group) =>
                      h(
                        'span',
                        { key: group.id, className: cx('th-group-chip', `is-${group.role}`) },
                        h('span', { className: 'th-role-dot' }),
                        group.role === 'control' ? 'Control' : 'Treatment',
                        h('em', null, group.name),
                      ),
                    ),
                  ),
                  parameterGroups.length > 0
                    ? h(
                        'div',
                        { className: 'th-taskcard-params' },
                        h(
                          'div',
                          { className: 'th-taskcard-params-head' },
                          h(Icon, { name: 'settings', size: 12 }),
                          t('tasks.parameters'),
                        ),
                        h(
                          'div',
                          { className: 'th-taskcard-param-groups' },
                          parameterGroups.map((entry) =>
                            h(
                              'div',
                              { key: entry.group.id, className: 'th-taskcard-param-group' },
                              h('span', { className: 'th-taskcard-param-group-name' }, entry.group.name),
                              h(
                                'div',
                                { className: 'th-param-value-list' },
                                entry.parameters.map((parameter) =>
                                  h(
                                    'span',
                                    {
                                      key: parameter.key,
                                      className: 'th-param-value-chip',
                                      title: `${parameter.key}=${parameter.value}`,
                                    },
                                    `${parameter.key}=${parameter.value === '' ? '—' : parameter.value}`,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      )
                    : null,
                  h(
                    'div',
                    { className: 'th-taskcard-foot' },
                    h(
                      'div',
                      { className: 'th-taskcard-runmeta' },
                      run
                        ? h('span', null, `${t('tasks.latestRun')} · ${formatDate(run.startedAt)}`)
                        : h('span', null, t('tasks.noRun')),
                    ),
                    h(
                      'div',
                      { className: 'th-taskcard-actions', onClick: (event) => event.stopPropagation() },
                      h(Button, { size: 'sm', variant: 'ghost', onClick: () => onOpen(task) }, t('tasks.detail')),
                      run?.resultsDir
                        ? h(IconButton, { icon: 'folder', label: t('tasks.openTaskFolder'), onClick: () => onOpenFolder(run.id) })
                        : null,
                      h(
                        Button,
                        {
                          size: 'sm',
                          variant: 'primary',
                          icon: 'play',
                          disabled: busy,
                          onClick: () => onRun(task),
                        },
                        busy ? t('common.loading') : activeRun ? t('tasks.runAgain') : t('common.run'),
                      ),
                      activeRun
                        ? h(
                            Button,
                            {
                              size: 'sm',
                              variant: 'danger',
                              icon: 'stop',
                              disabled: stoppingRunId === activeRun.id,
                              onClick: () => onStop(task, activeRun),
                            },
                            t('tasks.stop'),
                          )
                        : null,
                      h(IconButton, { icon: 'edit', label: t('common.edit'), onClick: () => onEdit(task) }),
                      h(IconButton, { icon: 'trash', label: t('common.delete'), onClick: () => onDelete(task), className: 'th-danger-hover' }),
                    ),
                  ),
                );
              }),
            ),
      );
    }
