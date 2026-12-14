    function RunGroupView({ group, t, runId, onOpenFolder }) {
      const [open, setOpen] = useState(false);
      const progress = groupProgress(group);
      return h(
        'section',
        { className: cx('th-rungroup', `th-rungroup-${group.status}`) },
        h(
          'button',
          {
            type: 'button',
            className: 'th-rungroup-head',
            onClick: () => setOpen((value) => !value),
            'aria-expanded': open,
          },
          h(Icon, { name: 'chevron-down', size: 15, className: cx('th-chevron', open && 'is-open') }),
          h('span', { className: cx('th-role-dot', `is-${group.role}`) }),
          h('span', { className: 'th-rungroup-name' }, group.name),
          h('span', { className: 'th-role-chip' }, group.role === 'control' ? 'Control' : 'Treatment'),
          h(StatusBadge, { status: group.status === 'pending' ? 'idle' : group.status, t }),
          h('span', { className: 'th-rungroup-count' }, t('tasks.stagesProgress', { done: progress.done, total: progress.total })),
        ),
        h(
          'div',
          { className: 'th-rungroup-progress', 'aria-hidden': 'true' },
          h('span', { style: { width: `${progress.percent}%` } }),
        ),
        open
          ? h(
              'div',
              { className: 'th-rungroup-body' },
              group.stages.map((stage) => h(RunStageView, { key: stage.id, stage, t, runId, onOpenFolder })),
            )
          : null,
      );
    }

    function StageLogModal({ stage, t, runId, initialTab, onClose }) {
      const outputUrl = runId
        ? `${API_BASE}/runs/${encodeURIComponent(runId)}/stages/${encodeURIComponent(stage.id)}/output`
        : '';
      const tabs = [
        ['stdout', t('run.logStdout')],
        ['stderr', t('run.logStderr')],
        ...(outputUrl && stage.outputDir ? [['output', t('run.outputFiles')]] : []),
      ];
      const [tab, setTab] = useState(initialTab || (stage.stderr && !stage.stdout ? 'stderr' : 'stdout'));
      const [copyState, setCopyState] = useState('idle');
      const [output, setOutput] = useState({ status: 'idle', dir: stage.outputDir || '', files: [], error: '' });
      const [preview, setPreview] = useState(null);
      const [refreshKey, setRefreshKey] = useState(0);
      const stdout = stage.stdout || '';
      const stderr = stage.stderr || '';
      const command = [stage.command, stage.args].filter(Boolean).join(' ');
      const body = tab === 'stderr' ? stderr : stdout;
      const logText = [
        `# ${stage.name}`,
        `${t('run.commandLine')}: ${command}`,
        '',
        `[${t('run.logStdout')}]`,
        stdout,
        '',
        `[${t('run.logStderr')}]`,
        stderr,
      ].join('\n');
      const fileUrl = (filePath) =>
        `${outputUrl}/file?path=${encodeURIComponent(filePath)}`;
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(logText);
          setCopyState('copied');
        } catch {
          setCopyState('failed');
        }
        window.setTimeout(() => setCopyState('idle'), 1600);
      };
      const exportLog = () => {
        const blob = new Blob([logText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        triggerDownload(url, `techhub-${safeFilename(stage.name)}-${safeFilename(stage.stageId)}.log`);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      useEffect(() => {
        if (tab !== 'output' || !outputUrl) return undefined;
        let cancelled = false;
        let timer;
        const loadOutput = async () => {
          if (!cancelled) {
            setOutput((current) => ({
              ...current,
              status: current.files.length === 0 ? 'loading' : 'refreshing',
            }));
          }
          try {
            const response = await fetch(outputUrl, { cache: 'no-store', credentials: 'same-origin' });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
            if (cancelled) return;
            setOutput({ status: 'ready', dir: payload.dir || stage.outputDir, files: payload.files || [], error: '' });
          } catch (error) {
            if (cancelled) return;
            setOutput((current) => ({
              ...current,
              status: 'error',
              error: t('run.outputLoadFailed', { message: error instanceof Error ? error.message : String(error) }),
            }));
          }
        };
        void loadOutput();
        if (stage.status === 'running') timer = window.setInterval(loadOutput, 2000);
        return () => {
          cancelled = true;
          if (timer) window.clearInterval(timer);
        };
      }, [tab, outputUrl, refreshKey, stage.status, stage.outputDir, t]);
      const previewFile = async (file) => {
        if (!isTextOutputFile(file.path)) {
          setPreview({ path: file.path, error: t('run.previewUnavailable'), loading: false });
          return;
        }
        if (file.size > 2 * 1024 * 1024) {
          setPreview({ path: file.path, error: t('run.fileTooLarge'), loading: false });
          return;
        }
        setPreview({ path: file.path, loading: true, text: '', error: '' });
        try {
          const response = await fetch(fileUrl(file.path), { cache: 'no-store', credentials: 'same-origin' });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const text = await response.text();
          setPreview({ path: file.path, loading: false, text, error: '' });
        } catch (error) {
          setPreview({
            path: file.path,
            loading: false,
            error: t('run.outputLoadFailed', { message: error instanceof Error ? error.message : String(error) }),
          });
        }
      };
      const renderOutput = () => {
        if (preview) {
          const downloadName = preview.path.split('/').pop() || 'output';
          return h(
            'div',
            { className: 'th-output-preview' },
            h(
              'div',
              { className: 'th-output-preview-head' },
              h(Button, { size: 'sm', variant: 'ghost', onClick: () => setPreview(null) }, t('common.back')),
              h('code', { className: 'th-output-path' }, preview.path),
              h(
                'a',
                {
                  className: 'th-iconbtn th-output-download',
                  href: fileUrl(preview.path),
                  download: downloadName,
                  title: t('run.downloadFile'),
                  'aria-label': t('run.downloadFile'),
                },
                h(Icon, { name: 'download', size: 16 }),
              ),
            ),
            preview.loading
              ? h(Spinner, { label: t('common.loading') })
              : preview.error
                ? h('div', { className: 'th-parse-error' }, h(Icon, { name: 'alert', size: 16 }), h('span', null, preview.error))
                : h('pre', { className: 'th-output-pre' }, preview.text || t('run.logEmpty')),
          );
        }
        return h(
          'div',
          { className: 'th-output-panel' },
          h(
            'div',
            { className: 'th-output-head' },
            h(
              'div',
              { className: 'th-output-dir' },
              h(Icon, { name: 'folder', size: 15 }),
              h(
                'div',
                null,
                h('span', null, t('run.outputDir')),
                h('code', null, output.dir || stage.outputDir || '—'),
                h('em', null, t('run.outputHint')),
              ),
            ),
            h(
              Button,
              {
                size: 'sm',
                variant: 'ghost',
                icon: 'refresh',
                disabled: output.status === 'loading',
                onClick: () => setRefreshKey((value) => value + 1),
              },
              t('common.refresh'),
            ),
          ),
          output.error ? h('div', { className: 'th-parse-error' }, h(Icon, { name: 'alert', size: 16 }), h('span', null, output.error)) : null,
          output.status === 'loading' ? h(Spinner, { label: t('common.loading') }) : null,
          output.files.length === 0
            ? h('div', { className: 'th-output-empty' }, h(Icon, { name: 'folder', size: 20 }), h('span', null, t('run.outputEmpty')))
            : h(
                'div',
                { className: 'th-output-list' },
                output.files.map((file) =>
                  h(
                    'div',
                    { key: file.path, className: 'th-output-row' },
                    h(
                      'button',
                      { type: 'button', className: 'th-output-file', onClick: () => previewFile(file) },
                      h(Icon, { name: 'file', size: 14 }),
                      h('span', { className: 'th-output-name' }, file.path),
                      h('em', null, formatBytes(file.size)),
                      h('span', { className: 'th-output-time' }, formatDate(file.mtime)),
                    ),
                    h(
                      'a',
                      {
                        className: 'th-iconbtn th-output-download',
                        href: fileUrl(file.path),
                        download: file.path.split('/').pop() || 'output',
                        title: t('run.downloadFile'),
                        'aria-label': t('run.downloadFile'),
                      },
                      h(Icon, { name: 'download', size: 15 }),
                    ),
                  ),
                ),
              ),
        );
      };
      return h(
        Modal,
        {
          title: stage.name,
          subtitle: `${t('run.stageLog')} · ${t(`run.${stage.status}`)}`,
          onClose,
          t,
          width: 'min(960px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'close', variant: 'ghost', onClick: onClose }, t('common.close')),
            h(Button, { key: 'export', variant: 'secondary', icon: 'download', onClick: exportLog }, t('run.exportLog')),
            h(
              Button,
              {
                key: 'copy',
                variant: 'secondary',
                icon: copyState === 'copied' ? 'check' : 'copy',
                onClick: copy,
              },
              copyState === 'copied' ? t('run.copied') : copyState === 'failed' ? t('run.copyFailed') : t('run.copyLog'),
            ),
          ],
        },
        h(
          'div',
          { className: 'th-log' },
          h(
            'div',
            { className: 'th-log-meta' },
            h(StatusBadge, { status: stage.status, t }),
            stage.exitCode !== null && stage.exitCode !== undefined
              ? h('span', { className: cx('th-exit', stage.exitCode === 0 ? 'is-ok' : 'is-bad') }, `${t('run.exitCode')} ${stage.exitCode}`)
              : null,
            h('span', null, `${t('run.duration')} ${formatDuration(stage.startedAt, stage.endedAt)}`),
            command ? h('code', { className: 'th-log-command' }, command) : null,
          ),
          h(
            'div',
            { className: 'th-log-tabs', role: 'tablist', 'aria-label': t('run.stageLog') },
            tabs.map(([value, label]) =>
              h(
                'button',
                {
                  key: value,
                  type: 'button',
                  role: 'tab',
                  'aria-selected': tab === value,
                  className: cx('th-log-tab', tab === value && 'is-active'),
                  onClick: () => {
                    setTab(value);
                    setPreview(null);
                  },
                },
                label,
              ),
            ),
          ),
          tab === 'output' ? renderOutput() : h('pre', { className: 'th-log-pre' }, body || t('run.logEmpty')),
        ),
      );
    }

    function RunStageView({ stage, t, runId, onOpenFolder }) {
      const [logOpen, setLogOpen] = useState(false);
      const [logTab, setLogTab] = useState('stdout');
      return h(
        'div',
        { className: cx('th-runstage', `is-${stage.status}`) },
        h(
          'div',
          { className: 'th-runstage-head' },
          h('span', { className: cx('th-stage-state', `is-${stage.status}`) }, h(StageStateIcon, { status: stage.status })),
          h(
            'div',
            { className: 'th-runstage-main' },
            h(
              'div',
              { className: 'th-runstage-title' },
              h('strong', null, stage.name),
              stage.status !== 'pending' ? h('span', { className: 'th-runstage-time' }, formatDuration(stage.startedAt, stage.endedAt)) : null,
            ),
            h('code', { className: 'th-command' }, [stage.command, stage.args].filter(Boolean).join(' ') || '—'),
          ),
          h(
            'div',
            { className: 'th-runstage-actions' },
            stage.exitCode !== null && stage.exitCode !== undefined
              ? h('span', { className: cx('th-exit', stage.exitCode === 0 ? 'is-ok' : 'is-bad') }, `${t('run.exitCode')} ${stage.exitCode}`)
              : null,
            stage.resultsDir
              ? h(IconButton, {
                  icon: 'folder',
                  label: t('tasks.openStageFolder'),
                  onClick: () => onOpenFolder(runId, undefined, stage.id),
                })
              : null,
            h(
              Button,
              {
                size: 'sm',
                variant: 'ghost',
                icon: 'terminal',
                onClick: () => {
                  setLogTab('stdout');
                  setLogOpen(true);
                },
              },
              t('run.log'),
            ),
            stage.outputDir && runId
              ? h(
                  Button,
                  {
                    size: 'sm',
                    variant: 'ghost',
                    icon: 'folder',
                    onClick: () => {
                      setLogTab('output');
                      setLogOpen(true);
                    },
                  },
                  t('run.output'),
                )
              : null,
          ),
        ),
        logOpen
          ? h(StageLogModal, {
              stage,
              t,
              runId,
              initialTab: logTab,
              onClose: () => setLogOpen(false),
            })
          : null,
      );
    }

    function StageStateIcon({ status }) {
      if (status === 'running') return h('span', { className: 'th-mini-spinner' });
      if (status === 'completed') return h(Icon, { name: 'check', size: 13 });
      if (status === 'failed') return h(Icon, { name: 'x', size: 13 });
      if (status === 'stopped') return h(Icon, { name: 'stop', size: 11 });
      return h('span', { className: 'th-mini-dot' });
    }

    function RunView({ run, t, onOpenFolder }) {
      if (!run) {
        return h(
          'div',
          { className: 'th-run-empty' },
          h(Icon, { name: 'clock', size: 22 }),
          h('p', null, t('tasks.noRun')),
        );
      }
      const failedStages = run.groups.flatMap((group) => group.stages || []);
      const timedOutStage = failedStages.find((stage) => stage.timedOut);
      // A stage failure names the stage; cwd/dataset failures only carry a host message.
      const genericMessage = run.message && run.message !== '任务执行失败' && run.message !== '正在执行';
      const message =
        run.status === 'failed'
          ? timedOutStage
            ? t('run.stageTimedOut', { name: timedOutStage.name })
            : run.failedStage
              ? t('run.stageFailed', { name: run.failedStage })
              : genericMessage
                ? run.message
                : t('run.failedMessage')
          : t(`run.${run.status}Message`);
      const exportRun = () =>
        triggerDownload(
          `${API_BASE}/runs/${encodeURIComponent(run.id)}/export`,
          `techhub-${safeFilename(run.taskName)}-${run.id}.zip`,
        );
      return h(
        'div',
        { className: 'th-run' },
        h(
          'div',
          { className: 'th-run-summary' },
          h(StatusBadge, { status: run.status, t }),
          h('span', { className: 'th-run-message' }, message),
          run.status === 'running' ? h('span', { className: 'th-live-pill' }, h('span', { className: 'th-live-dot' }), t('run.live')) : null,
          h('span', { className: 'th-run-meta' }, `${t('run.started')} ${formatDate(run.startedAt)}`),
          h('span', { className: 'th-run-meta' }, `${t('run.duration')} ${formatDuration(run.startedAt, run.endedAt)}`),
          h(
            'div',
            { className: 'th-run-actions' },
            run.resultsDir
              ? h(
                  Button,
                  { size: 'sm', variant: 'ghost', icon: 'folder', onClick: () => onOpenFolder(run.id) },
                  t('tasks.openFolder'),
                )
              : null,
            h(Button, { size: 'sm', variant: 'ghost', icon: 'download', onClick: exportRun }, t('run.exportResults')),
          ),
        ),
        run.cwd ? h('div', { className: 'th-run-cwd' }, h(Icon, { name: 'folder', size: 14 }), h('code', null, run.cwd)) : null,
        run.resultsDir
          ? h(
              'div',
              { className: 'th-run-cwd' },
              h(Icon, { name: 'folder', size: 14 }),
              h('span', { className: 'th-run-results-label' }, t('run.resultsDir')),
              h('code', null, run.resultsDir),
            )
          : null,
        h(
          'div',
          { className: 'th-run-groups' },
          run.groups.map((group) =>
            h(RunGroupView, {
              key: group.id,
              group,
              t,
              runId: run.id,
              onOpenFolder,
            }),
          ),
        ),
      );
    }
