    function TaskDetail({ task, datasets, templates, runs, t, onClose, onEdit, onDelete, onRun, onStop, onOpenFolder, busy, stoppingRunId }) {
      const taskRuns = useMemo(() => runs.filter((run) => run.taskId === task.id), [runs, task.id]);
      const [selectedRunId, setSelectedRunId] = useState(taskRuns[0]?.id ?? null);
      const previousCount = useRef(taskRuns.length);
      useEffect(() => {
        if (taskRuns.length > previousCount.current) setSelectedRunId(taskRuns[0]?.id ?? null);
        previousCount.current = taskRuns.length;
      }, [taskRuns]);
      useEffect(() => {
        if (selectedRunId && taskRuns.some((run) => run.id === selectedRunId)) return;
        setSelectedRunId(taskRuns[0]?.id ?? null);
      }, [selectedRunId, taskRuns]);
      const selectedRun = taskRuns.find((run) => run.id === selectedRunId) ?? taskRuns[0] ?? null;
      const activeRun = taskRuns.find((run) => run.status === 'running') ?? null;
      const selectedRunning = selectedRun?.status === 'running';
      const stageCount = task.groups.reduce((total, group) => total + group.stageConfigs.length, 0);
      const datasetNames = taskDatasetNames(task, templates, datasets);

      return h(
        Modal,
        {
          title: task.name,
          subtitle: task.description || t('tasks.detail'),
          onClose,
          t,
          width: 'min(1080px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'delete', variant: 'ghost', icon: 'trash', onClick: () => onDelete(task), className: 'th-danger-hover' }, t('common.delete')),
            h('span', { key: 'spacer', className: 'th-footer-spacer' }),
            h(Button, { key: 'close', variant: 'ghost', onClick: onClose }, t('common.close')),
            h(Button, { key: 'edit', variant: 'secondary', icon: 'edit', onClick: () => onEdit(task) }, t('common.edit')),
            selectedRunning
              ? h(Button, { key: 'stop', variant: 'danger', icon: 'stop', disabled: stoppingRunId === selectedRun?.id, onClick: () => onStop(task, selectedRun) }, t('tasks.stop'))
              : null,
            h(
              Button,
              { key: 'run', variant: 'primary', icon: 'play', disabled: busy, onClick: () => onRun(task) },
              busy ? t('common.loading') : activeRun ? t('tasks.runAgain') : t('tasks.run'),
            ),
          ],
        },
        h(
          'div',
          { className: 'th-detail' },
          h(
            'div',
            { className: 'th-detail-grid' },
            h(
              'div',
              { className: 'th-detail-stat' },
              h('span', null, t('tasks.dataset')),
              h('strong', null, datasetNames.length > 0 ? datasetNames.join(' / ') : t('tasks.noDataset')),
            ),
            h(
              'div',
              { className: 'th-detail-stat' },
              h('span', null, t('tasks.groupsTitle')),
              h('strong', null, t('tasks.groups', { n: task.groups.length })),
            ),
            h(
              'div',
              { className: 'th-detail-stat' },
              h('span', null, t('tasks.stagesLabel')),
              h('strong', null, t('tasks.stages', { n: stageCount })),
            ),
            h(
              'div',
              { className: 'th-detail-stat' },
              h('span', null, t('common.updated')),
              h('strong', null, formatDate(task.updatedAt)),
            ),
          ),
          task.cwd ? h('div', { className: 'th-run-cwd' }, h(Icon, { name: 'folder', size: 14 }), h('code', null, task.cwd)) : null,
          h(
            'div',
            { className: 'th-detail-groups' },
            task.groups.map((group) => {
              const runGroup = selectedRun?.groups.find((candidate) => candidate.id === group.id);
              const progress = groupProgress(runGroup, group.stageConfigs);
              const status = runGroup?.status ?? 'idle';
              const datasetId = groupDatasetId(group, task, templates);
              const datasetName = datasetId
                ? (datasets || []).find((item) => item.id === datasetId)?.name || t('templates.datasetMissing')
                : t('tasks.noDataset');
              return h(
                'div',
                { key: group.id, className: cx('th-detail-group', `is-${group.role}`) },
                h('span', { className: cx('th-role-badge', `is-${group.role}`) }, group.role === 'control' ? 'Control' : 'Treatment'),
                h('strong', null, group.name),
                h(StatusBadge, { status, t }),
                h('span', { className: 'th-detail-dataset' }, h(Icon, { name: 'database', size: 12 }), ' ', datasetName),
                h('span', { className: 'th-detail-progress-text' }, t('tasks.stagesProgress', { done: progress.done, total: progress.total })),
                h(
                  'div',
                  { className: 'th-progressbar th-detail-progressbar', 'aria-hidden': 'true' },
                  h('span', { style: { width: `${progress.percent}%` } }),
                ),
                h(
                  'div',
                  { className: 'th-detail-commands' },
                  group.stageConfigs.map((stage) => h('code', { key: stage.stageId }, [stage.command, stage.args].filter(Boolean).join(' '))),
                ),
                selectedRun && runGroup?.resultsDir
                  ? h(IconButton, {
                      icon: 'folder',
                      label: t('tasks.openGroupFolder'),
                      onClick: (event) => {
                        event.stopPropagation();
                        onOpenFolder(selectedRun.id, group.id);
                      },
                    })
                  : null,
              );
            }),
          ),
          h(
            'div',
            { className: 'th-section-head th-section-head-tight' },
            h('div', null, h('h3', null, t('tasks.history')), h('p', null, selectedRun ? `${t('run.started')} ${formatDate(selectedRun.startedAt)}` : t('tasks.noRun'))),
            taskRuns.length > 1
              ? h(
                  'select',
                  {
                    className: 'th-select th-run-select',
                    value: selectedRun?.id ?? '',
                    'aria-label': t('run.select'),
                    onChange: (event) => setSelectedRunId(event.target.value),
                  },
                  taskRuns.map((run) => h('option', { key: run.id, value: run.id }, `${formatDate(run.startedAt)} · ${t(`run.${run.status}`)}`)),
                )
              : null,
          ),
          h(RunView, { run: selectedRun, t, onOpenFolder }),
        ),
      );
    }
