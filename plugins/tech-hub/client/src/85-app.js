    function TechHubPage(props) {
      const [data, setData] = useState(null);
      const [phase, setPhase] = useState('loading');
      const [loadError, setLoadError] = useState('');
      const [tab, setTab] = useState(() => {
        const tabs = ['tasks', 'templates', 'stages', 'datasets', 'docs'];
        try {
          const stored = localStorage.getItem(TAB_KEY) || '';
          return tabs.includes(stored) ? stored : 'tasks';
        } catch {
          return 'tasks';
        }
      });
      const [taskQuery, setTaskQuery] = useState('');
      const [templateQuery, setTemplateQuery] = useState('');
      const [stageQuery, setStageQuery] = useState('');
      const [datasetQuery, setDatasetQuery] = useState('');
      const [taskFilter, setTaskFilter] = useState('all');
      const [saving, setSaving] = useState(false);
      const [busyTaskId, setBusyTaskId] = useState(null);
      const [stoppingRunId, setStoppingRunId] = useState(null);
      const [taskEditor, setTaskEditor] = useState(null);
      const [templateEditor, setTemplateEditor] = useState(null);
      const [stageEditor, setStageEditor] = useState(null);
      const [datasetEditor, setDatasetEditor] = useState(null);
      const [workspaceOpen, setWorkspaceOpen] = useState(false);
      const [themeOpen, setThemeOpen] = useState(false);
      const [themeOverride, setThemeOverride] = useState(null);
      const [themeSaving, setThemeSaving] = useState(false);
      const [languageOverride, setLanguageOverride] = useState(null);
      const [languageSaving, setLanguageSaving] = useState(false);
      const [previewTemplateId, setPreviewTemplateId] = useState(null);
      const [previewStageId, setPreviewStageId] = useState(null);
      const [previewDatasetId, setPreviewDatasetId] = useState(null);
      const [detailTaskId, setDetailTaskId] = useState(null);
      const [confirm, setConfirm] = useState(null);
      const [toasts, setToasts] = useState([]);
      const dataRef = useRef(data);
      dataRef.current = data;
      const tRef = useRef(null);
      const loadSeqRef = useRef(0);
      const activeLanguage = languageOverride || data?.settings?.language || 'auto';
      const t = useMemo(() => makeTranslate(props, activeLanguage), [props.t, activeLanguage]);
      tRef.current = t;

      useEffect(() => {
        try {
          localStorage.setItem(TAB_KEY, tab);
        } catch {
          // Persisting the active tab is best effort.
        }
      }, [tab]);

      const pushToast = useCallback((message, kind = 'success') => {
        const id = uid('toast');
        setToasts((current) => [...current, { id, message, kind }]);
        window.setTimeout(() => {
          setToasts((current) => current.filter((toast) => toast.id !== id));
        }, 4400);
      }, []);

      const loadState = useCallback(async (silent = false) => {
        const sequence = loadSeqRef.current + 1;
        loadSeqRef.current = sequence;
        if (!silent) setPhase('loading');
        try {
          const response = await fetch(`${API_BASE}/state`, { cache: 'no-store', credentials: 'same-origin' });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const next = await response.json();
          if (sequence !== loadSeqRef.current) return;
          setData({ ...next, stages: Array.isArray(next.stages) ? next.stages : [] });
          setPhase('ready');
          setLoadError('');
        } catch (error) {
          if (sequence !== loadSeqRef.current) return;
          const message = error instanceof Error ? error.message : String(error);
          if (silent && dataRef.current) {
            // Keep the current view; a silent refresh failure should not blank the page.
            pushToast(tRef.current('toast.loadFailed', { message }), 'error');
            return;
          }
          setLoadError(message);
          setPhase('error');
        }
      }, [pushToast]);

      useEffect(() => {
        void loadState(false);
      }, [loadState]);

      const runningSignature = data
        ? data.runs
            .filter((run) => run.status === 'running')
            .map((run) => run.id)
            .join(',')
        : '';

      useEffect(() => {
        if (!runningSignature) return undefined;
        let cancelled = false;
        const ids = runningSignature.split(',');
        const tick = async () => {
          for (const id of ids) {
            try {
              const response = await fetch(`${API_BASE}/runs/${encodeURIComponent(id)}`, { cache: 'no-store', credentials: 'same-origin' });
              if (!response.ok) continue;
              const run = await response.json();
              if (cancelled) return;
              setData((current) =>
                current
                  ? { ...current, runs: current.runs.map((candidate) => (candidate.id === run.id ? run : candidate)) }
                  : current,
              );
            } catch {
              // The next poll retries; transient errors should not clear the view.
            }
          }
        };
        const timer = window.setInterval(tick, 1200);
        void tick();
        return () => {
          cancelled = true;
          window.clearInterval(timer);
        };
      }, [runningSignature]);

      const saveModel = useCallback(
        async (patch, successMessage) => {
          const base = dataRef.current;
          if (!base) return false;
          setSaving(true);
          try {
            const body = {
              datasets: patch.datasets ?? base.datasets,
              stages: patch.stages ?? base.stages ?? [],
              templates: patch.templates ?? base.templates,
              tasks: patch.tasks ?? base.tasks,
            };
            const response = await fetch(`${API_BASE}/state`, {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify(body),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
            setData(payload);
            if (payload?.saveError) {
              // The in-memory model changed but the durable write failed: keep the
              // editor open and tell the user instead of claiming success.
              pushToast(t('toast.saveFailed', { message: payload.saveError }), 'error');
              return false;
            }
            if (successMessage) pushToast(successMessage, 'success');
            return true;
          } catch (error) {
            pushToast(t('toast.saveFailed', { message: error instanceof Error ? error.message : String(error) }), 'error');
            return false;
          } finally {
            setSaving(false);
          }
        },
        [pushToast, t],
      );

      const saveWorkspace = useCallback(
        async (pathValue) => {
          try {
            const response = await fetch(`${API_BASE}/workspace`, {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ path: pathValue }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
            if (payload && Array.isArray(payload.datasets)) {
              // Switching to another TechHub workspace replaces the catalogue; drop
              // any preview/editor state that pointed at the previous project.
              setData(payload);
              setPreviewTemplateId(null);
              setPreviewStageId(null);
              setPreviewDatasetId(null);
              setDetailTaskId(null);
              setTaskEditor(null);
              setTemplateEditor(null);
              setStageEditor(null);
              setDatasetEditor(null);
            } else {
              setData((current) => (current ? { ...current, settings: payload.settings } : current));
            }
            if (payload?.saveError) pushToast(t('toast.saveFailed', { message: payload.saveError }), 'error');
            else pushToast(t('workspace.saved'), 'success');
            return { ok: true };
          } catch (error) {
            return {
              ok: false,
              message: t('workspace.saveFailed', { message: error instanceof Error ? error.message : String(error) }),
            };
          }
        },
        [pushToast, t],
      );

      const resetWorkspace = useCallback(async () => {
        try {
          const response = await fetch(`${API_BASE}/workspace/reset`, {
            method: 'POST',
            credentials: 'same-origin',
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
          setData(payload);
          setDetailTaskId(null);
          setTaskEditor(null);
          setBusyTaskId(null);
          setStoppingRunId(null);
          pushToast(t('workspace.resetDone'), 'success');
          if (payload.saveError) {
            pushToast(t('toast.saveFailed', { message: payload.saveError }), 'error');
          }
          if (payload.cleanupError) {
            pushToast(t('workspace.cleanupFailed', { message: payload.cleanupError }), 'error');
          }
          return { ok: true };
        } catch (error) {
          return {
            ok: false,
            message: t('workspace.resetFailed', { message: error instanceof Error ? error.message : String(error) }),
          };
        }
      }, [pushToast, t]);

      /** Shared "open in file manager" call; returns true when the host opened it. */
      const openFolder = useCallback(
        async (payload, openedKey, failedKey) => {
          try {
            const response = await fetch(`${API_BASE}/open-folder`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify(payload),
            });
            const result = await response.json().catch(() => null);
            if (!response.ok) throw new Error(result?.error?.message || `HTTP ${response.status}`);
            pushToast(t(openedKey), 'success');
            return true;
          } catch (error) {
            pushToast(t(failedKey, { message: error instanceof Error ? error.message : String(error) }), 'error');
            return false;
          }
        },
        [pushToast, t],
      );

      const openResultsFolder = useCallback(
        (runId, groupId, stageId) => {
          if (!runId) {
            pushToast(t('tasks.noResultFolder'), 'error');
            return Promise.resolve(false);
          }
          return openFolder({ runId, groupId, stageId }, 'tasks.folderOpened', 'tasks.folderOpenFailed');
        },
        [openFolder, pushToast, t],
      );
      const openDatasetFolder = useCallback(
        (datasetId) => openFolder({ datasetId }, 'datasets.folderOpened', 'datasets.folderOpenFailed'),
        [openFolder],
      );
      const openStageFolder = useCallback(
        (stageId) => openFolder({ libraryStageId: stageId }, 'stages.folderOpened', 'stages.folderOpenFailed'),
        [openFolder],
      );
      const openTemplateFolder = useCallback(
        (templateId) => openFolder({ templateId }, 'templates.folderOpened', 'templates.folderOpenFailed'),
        [openFolder],
      );

      const chooseLanguage = useCallback(
        async (language) => {
          setLanguageOverride(language);
          setLanguageSaving(true);
          try {
            const response = await fetch(`${API_BASE}/language`, {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ language }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
            setData((current) =>
              current ? { ...current, settings: { ...(current.settings || {}), ...(payload.settings || {}) } } : current,
            );
            setLanguageOverride(null);
            // Use the newly selected language for the confirmation toast.
            pushToast(makeTranslate(props, language)('language.saved'), 'success');
          } catch (error) {
            setLanguageOverride(null);
            pushToast(t('language.saveFailed', { message: error instanceof Error ? error.message : String(error) }), 'error');
          } finally {
            setLanguageSaving(false);
          }
        },
        [pushToast, t],
      );

      const chooseTheme = useCallback(
        async (themeId) => {
          setThemeOverride(themeId);
          setThemeSaving(true);
          try {
            const response = await fetch(`${API_BASE}/theme`, {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ theme: themeId }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
            setData((current) =>
              current ? { ...current, settings: { ...(current.settings || {}), ...(payload.settings || {}) } } : current,
            );
            setThemeOverride(null);
            setThemeOpen(false);
            pushToast(t('theme.saved'), 'success');
          } catch (error) {
            setThemeOverride(null);
            pushToast(t('theme.saveFailed', { message: error instanceof Error ? error.message : String(error) }), 'error');
          } finally {
            setThemeSaving(false);
          }
        },
        [pushToast, t],
      );

      const startTask = useCallback(
        async (task) => {
          setBusyTaskId(task.id);
          try {
            const response = await fetch(`${API_BASE}/runs`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ taskId: task.id }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
            setData((current) =>
              current ? { ...current, runs: [payload, ...current.runs.filter((run) => run.id !== payload.id)] } : current,
            );
            pushToast(t('tasks.runStarted'), 'success');
          } catch (error) {
            pushToast(t('toast.runFailed', { message: error instanceof Error ? error.message : String(error) }), 'error');
          } finally {
            setBusyTaskId(null);
          }
        },
        [pushToast, t],
      );

      const stopTask = useCallback(
        async (task, targetRun) => {
          const current = dataRef.current;
          const run =
            targetRun ??
            (current
              ? current.runs.find((candidate) => candidate.taskId === task.id && candidate.status === 'running') ?? null
              : null);
          if (!run) return;
          setStoppingRunId(run.id);
          try {
            const response = await fetch(`${API_BASE}/runs/${encodeURIComponent(run.id)}/stop`, {
              method: 'POST',
              credentials: 'same-origin',
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
            setData((value) =>
              value ? { ...value, runs: value.runs.map((candidate) => (candidate.id === payload.id ? payload : candidate)) } : value,
            );
            pushToast(t('tasks.runStopped'), 'success');
          } catch (error) {
            pushToast(t('toast.stopFailed', { message: error instanceof Error ? error.message : String(error) }), 'error');
          } finally {
            setStoppingRunId(null);
          }
        },
        [pushToast, t],
      );

      const openTaskEditor = (task) => {
        setDetailTaskId(null);
        setTaskEditor({ task: task ?? null });
      };

      const openTemplateEditor = (template) => {
        setPreviewTemplateId(null);
        setTemplateEditor({ template: template ?? null });
      };
      const openStageEditor = (stage) => {
        setPreviewStageId(null);
        setStageEditor({ stage: stage ?? null });
      };
      const openDatasetEditor = (dataset) => {
        setPreviewDatasetId(null);
        setDatasetEditor({ dataset: dataset ?? null });
      };

      const askDeleteTask = (task) => {
        setConfirm({
          title: t('tasks.deleteTitle'),
          body: t('tasks.deleteBody'),
          onConfirm: async () => {
            const current = dataRef.current;
            if (!current) return false;
            const ok = await saveModel({ tasks: current.tasks.filter((item) => item.id !== task.id) }, t('tasks.deleted'));
            if (ok) setDetailTaskId((id) => (id === task.id ? null : id));
            return ok;
          },
        });
      };

      const askDeleteTemplate = (template) => {
        setConfirm({
          title: t('templates.deleteTitle'),
          body: t('templates.deleteBody'),
          onConfirm: async () => {
            const current = dataRef.current;
            if (!current) return false;
            return saveModel(
              { templates: current.templates.filter((item) => item.id !== template.id) },
              t('templates.deleted'),
            );
          },
        });
      };

      const askDeleteDataset = (dataset) => {
        const current = dataRef.current;
        const usedBy = (current?.templates || []).filter((template) => template.datasetId === dataset.id);
        setConfirm({
          title: t('datasets.deleteTitle'),
          body:
            usedBy.length > 0
              ? t('datasets.deleteUsedBody', { n: usedBy.length })
              : t('datasets.deleteBody'),
          onConfirm: async () => {
            const latest = dataRef.current;
            if (!latest) return false;
            return saveModel(
              {
                datasets: latest.datasets.filter((item) => item.id !== dataset.id),
                templates: latest.templates.map((template) =>
                  template.datasetId === dataset.id ? { ...template, datasetId: '' } : template,
                ),
              },
              t('datasets.deleted'),
            );
          },
        });
      };

      const askDeleteStage = (stage) => {
        const current = dataRef.current;
        if (!current) return;
        const usedBy = current.templates.filter((template) =>
          (template.stages || []).some((entry) => entry.stageId === stage.id),
        );
        setConfirm({
          title: t('stages.deleteTitle'),
          body:
            usedBy.length > 0
              ? t('stages.deleteUsedBody', { n: usedBy.length })
              : t('stages.deleteBody'),
          onConfirm: async () => {
            const latest = dataRef.current;
            if (!latest) return false;
            const ok = await saveModel(
              {
                stages: latest.stages.filter((item) => item.id !== stage.id),
                templates: latest.templates.map((template) => ({
                  ...template,
                  stages: (template.stages || []).filter((entry) => entry.stageId !== stage.id),
                })),
              },
              t('stages.deleted'),
            );
            if (ok) setPreviewStageId((id) => (id === stage.id ? null : id));
            return ok;
          },
        });
      };

      if (phase === 'loading' && !data) {
        return h(
          'div',
          { className: 'th-root th-root-loading' },
          h('style', null, CSS),
          h(Spinner, { label: t('common.loading') }),
        );
      }

      if (phase === 'error' && !data) {
        return h(
          'div',
          { className: 'th-root th-root-loading' },
          h('style', null, CSS),
          h(
            'div',
            { className: 'th-load-error' },
            h(Icon, { name: 'alert', size: 26 }),
            h('h2', null, t('common.networkError')),
            h('p', null, loadError || t('common.networkError')),
            h(Button, { variant: 'primary', icon: 'refresh', onClick: () => void loadState(false) }, t('common.retry')),
          ),
        );
      }

      const detailTask = data.tasks.find((task) => task.id === detailTaskId) ?? null;
      const previewTemplate = data.templates.find((template) => template.id === previewTemplateId) ?? null;
      const previewStage = (data.stages || []).find((stage) => stage.id === previewStageId) ?? null;
      const previewDataset = data.datasets.find((dataset) => dataset.id === previewDatasetId) ?? null;
      const activeTheme = themeOverride || data.settings?.theme || 'default';
      const tabs = [
        ['tasks', t('tab.tasks'), data.tasks.length],
        ['templates', t('tab.templates'), data.templates.length],
        ['stages', t('tab.stages'), (data.stages || []).length],
        ['datasets', t('tab.datasets'), data.datasets.length],
        ['docs', t('tab.docs'), null],
      ];
      const usage = (templateId) => data.tasks.filter((task) => task.groups.some((group) => group.templateId === templateId)).length;
      const stageUsage = (stageId) =>
        data.templates.filter((template) => (template.stages || []).some((entry) => entry.stageId === stageId)).length;

      return h(
        'div',
        { className: 'th-root', 'data-theme': activeTheme },
        h('style', null, CSS),
        h(
          'header',
          { className: 'th-topbar' },
          h(
            'div',
            { className: 'th-brand' },
            h('span', { className: 'th-brandmark' }, h(TechHubLogo, { size: 34 })),
            h('div', { className: 'th-brandcopy' }, h('strong', null, t('title')), h('span', null, t('subtitle'))),
          ),
          h(
            'nav',
            { className: 'th-tabs', role: 'tablist', 'aria-label': t('title') },
            tabs.map(([value, label, count]) =>
              h(
                'button',
                {
                  key: value,
                  type: 'button',
                  role: 'tab',
                  'aria-selected': tab === value,
                  className: cx('th-tab', tab === value && 'is-active'),
                  onClick: () => setTab(value),
                },
                h('span', null, label),
                count === null || count === undefined ? null : h('span', { className: 'th-tab-count' }, count),
              ),
            ),
          ),
          h(
            'div',
            { className: 'th-top-actions' },
            saving ? h('span', { className: 'th-saving' }, h('span', { className: 'th-mini-spinner' }), t('common.saving')) : null,
            h(
              'select',
              {
                className: 'th-language-select',
                value: activeLanguage,
                disabled: languageSaving,
                'aria-label': t('language.title'),
                onChange: (event) => void chooseLanguage(event.target.value),
              },
              h('option', { value: 'auto' }, t('language.auto')),
              h('option', { value: 'zh' }, t('language.zh')),
              h('option', { value: 'en' }, t('language.en')),
            ),
            h(IconButton, { icon: 'palette', label: t('theme.title'), onClick: () => setThemeOpen(true) }),
            h(IconButton, { icon: 'settings', label: t('workspace.title'), onClick: () => setWorkspaceOpen(true) }),
            h(IconButton, { icon: 'refresh', label: t('common.refresh'), onClick: () => void loadState(true) }),
          ),
        ),
        h(
          'div',
          { className: 'th-main' },
          tab === 'tasks'
            ? h(TasksPage, {
                data,
                t,
                query: taskQuery,
                setQuery: setTaskQuery,
                filter: taskFilter,
                setFilter: setTaskFilter,
                onNew: () => openTaskEditor(null),
                onOpen: (task) => setDetailTaskId(task.id),
                onEdit: (task) => openTaskEditor(task),
                onDelete: askDeleteTask,
                onRun: startTask,
                onStop: stopTask,
                onOpenFolder: openResultsFolder,
                busyTaskId,
                stoppingRunId,
              })
            : null,
          tab === 'templates'
            ? h(TemplatesPage, {
                data,
                t,
                query: templateQuery,
                setQuery: setTemplateQuery,
                onNew: () => openTemplateEditor(null),
                onPreview: (template) => setPreviewTemplateId(template.id),
                onEdit: openTemplateEditor,
                onDelete: askDeleteTemplate,
                onOpenFolder: openTemplateFolder,
                usage,
              })
            : null,
          tab === 'datasets'
            ? h(DatasetsPage, {
                data,
                t,
                query: datasetQuery,
                setQuery: setDatasetQuery,
                onNew: () => openDatasetEditor(null),
                onPreview: (dataset) => setPreviewDatasetId(dataset.id),
                onEdit: openDatasetEditor,
                onDelete: askDeleteDataset,
                onOpenFolder: openDatasetFolder,
              })
            : null,
          tab === 'stages'
            ? h(StagesPage, {
                data,
                t,
                query: stageQuery,
                setQuery: setStageQuery,
                onNew: () => openStageEditor(null),
                onPreview: (stage) => setPreviewStageId(stage.id),
                onEdit: openStageEditor,
                onDelete: askDeleteStage,
                onOpenFolder: openStageFolder,
                usage: stageUsage,
              })
            : null,
          tab === 'docs' ? h(DocsPage, { t, pushToast }) : null,
        ),
        workspaceOpen
          ? h(WorkspaceSettings, {
              settings: data.settings || {},
              t,
              onClose: () => setWorkspaceOpen(false),
              onSave: saveWorkspace,
              onReset: resetWorkspace,
              onImported: async (payload) => {
                await loadState(true);
                if (payload?.saveError) {
                  pushToast(t('toast.saveFailed', { message: payload.saveError }), 'error');
                }
                pushToast(t('workspace.imported'), 'success');
              },
            })
          : null,
        themeOpen
          ? h(ThemePicker, {
              value: activeTheme,
              t,
              saving: themeSaving,
              onSelect: chooseTheme,
              onClose: () => {
                if (!themeSaving) setThemeOpen(false);
              },
            })
          : null,
        taskEditor
          ? h(TaskEditor, {
              initial: taskEditor.task,
              templates: data.templates,
              stages: data.stages || [],
              datasets: data.datasets,
              t,
              saving,
              onClose: () => setTaskEditor(null),
              onSave: async (task) => {
                const current = dataRef.current;
                if (!current) return;
                const exists = current.tasks.some((item) => item.id === task.id);
                const tasks = exists ? current.tasks.map((item) => (item.id === task.id ? task : item)) : [task, ...current.tasks];
                const ok = await saveModel({ tasks }, t('tasks.saved'));
                if (ok) setTaskEditor(null);
              },
            })
          : null,
        templateEditor
          ? h(TemplateEditor, {
              initial: templateEditor.template,
              stages: data.stages || [],
              datasets: data.datasets || [],
              t,
              saving,
              onClose: () => setTemplateEditor(null),
              onSave: async (template) => {
                const current = dataRef.current;
                if (!current) return;
                const exists = current.templates.some((item) => item.id === template.id);
                const templates = exists
                  ? current.templates.map((item) => (item.id === template.id ? template : item))
                  : [template, ...current.templates];
                const ok = await saveModel({ templates }, t('templates.saved'));
                if (ok) setTemplateEditor(null);
              },
            })
          : null,
        stageEditor
          ? h(StageEditor, {
              initial: stageEditor.stage,
              stages: data.stages || [],
              t,
              saving,
              onClose: () => setStageEditor(null),
              onSave: async (stage) => {
                const current = dataRef.current;
                if (!current) return;
                const exists = current.stages.some((item) => item.id === stage.id);
                const stages = exists
                  ? current.stages.map((item) => (item.id === stage.id ? stage : item))
                  : [stage, ...current.stages];
                const ok = await saveModel({ stages }, t('stages.saved'));
                if (ok) setStageEditor(null);
              },
            })
          : null,
        datasetEditor
          ? h(DatasetEditor, {
              initial: datasetEditor.dataset,
              t,
              saving,
              onClose: () => setDatasetEditor(null),
              onSave: async (dataset) => {
                const current = dataRef.current;
                if (!current) return;
                const exists = current.datasets.some((item) => item.id === dataset.id);
                const datasets = exists
                  ? current.datasets.map((item) => (item.id === dataset.id ? dataset : item))
                  : [dataset, ...current.datasets];
                const ok = await saveModel({ datasets }, t('datasets.saved'));
                if (ok) setDatasetEditor(null);
              },
            })
          : null,
        // Only one dialog per object: an open editor always wins over its preview,
        // so a stray re-open of the preview can never stack a second modal on top.
        previewTemplate && !templateEditor
          ? h(TemplatePreview, {
              template: previewTemplate,
              stages: data.stages || [],
              datasets: data.datasets || [],
              usageCount: usage(previewTemplate.id),
              t,
              onClose: () => setPreviewTemplateId(null),
              onEdit: () => openTemplateEditor(previewTemplate),
              onOpenFolder: openTemplateFolder,
            })
          : null,
        previewStage && !stageEditor
          ? h(StagePreview, {
              stage: previewStage,
              templates: data.templates,
              t,
              onClose: () => setPreviewStageId(null),
              onEdit: () => openStageEditor(previewStage),
              onOpenFolder: openStageFolder,
            })
          : null,
        previewDataset && !datasetEditor
          ? h(DatasetPreview, {
              dataset: previewDataset,
              t,
              onClose: () => setPreviewDatasetId(null),
              onOpenFolder: openDatasetFolder,
              onEdit: () => openDatasetEditor(previewDataset),
            })
          : null,
        detailTask && !taskEditor
          ? h(TaskDetail, {
              task: detailTask,
              datasets: data.datasets || [],
              templates: data.templates || [],
              runs: data.runs,
              t,
              onClose: () => setDetailTaskId(null),
              onEdit: openTaskEditor,
              onDelete: askDeleteTask,
              onRun: startTask,
              onStop: stopTask,
              onOpenFolder: openResultsFolder,
              busy: busyTaskId === detailTask.id,
              stoppingRunId,
            })
          : null,
        h(ConfirmDialog, {
          state: confirm,
          onClose: () => setConfirm(null),
          t,
        }),
        toasts.length > 0
          ? h(
              'div',
              { className: 'th-toasts', role: 'status', 'aria-live': 'polite' },
              toasts.map((toast) =>
                h(
                  'div',
                  { key: toast.id, className: cx('th-toast', `is-${toast.kind}`) },
                  h(Icon, { name: toast.kind === 'error' ? 'alert' : 'check', size: 16 }),
                  h('span', null, toast.message),
                ),
              ),
            )
          : null,
      );
    }

    function TechHubNavIcon({ size = 20 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          className: 'th-nav-icon',
        },
        h('path', { d: 'M9 3h6v5.8l5 8.2a2.4 2.4 0 0 1-2.05 3.7H6.05A2.4 2.4 0 0 1 4 17l5-8.2V3Z' }),
        h('path', { d: 'M8 3h8' }),
        h('path', { d: 'M6.5 14h11' }),
        h('circle', { cx: 10, cy: 16.4, r: 1, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 14, cy: 13.6, r: 0.55, fill: 'currentColor', stroke: 'none' }),
      );
    }
