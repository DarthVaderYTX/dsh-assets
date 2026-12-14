/* Workbench page: top bar, tab routing, and catalog composition. */

function WorkbenchPage(props) {
  const ui = props.ui;
  const registry = props.registry;
  const [pluginLanguage, setPluginLanguage] = useState(() => initialPluginLanguage(props));
  const t = useMemo(
    () => makeLocalTranslator(pluginLanguage, DICTIONARIES, pluginLanguage === 'zh' ? 'en' : 'zh'),
    [pluginLanguage],
  );
  const [phase, setPhase] = useState('loading');
  const [projects, setProjects] = useState([]);
  const [datasets, setDatasets] = useState([]);
  const [customTools, setCustomTools] = useState([]);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const stored = window.localStorage.getItem(ACTIVE_TAB_KEY);
      if (stored === 'tasks' || stored === 'datasets' || stored === 'tools') return stored;
    } catch {
      // A blocked storage API falls back to the task overview.
    }
    return 'tasks';
  });
  const [createToolOpen, setCreateToolOpen] = useState(false);
  const [createDatasetOpen, setCreateDatasetOpen] = useState(false);
  const [datasetDetailId, setDatasetDetailId] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [taskTool, setTaskTool] = useState(null);
  const [annotating, setAnnotating] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [toasts, setToasts] = useState([]);
  const toastTimers = useRef(new Map());
  const translateRef = useRef(t);
  translateRef.current = t;

  const languageOptions = useMemo(
    () => [
      { id: 'zh', label: t('language.zh') },
      { id: 'en', label: t('language.en') },
    ],
    [t],
  );
  const languageValue = pluginLanguage;

  useEffect(() => {
    try {
      window.localStorage.setItem(LANGUAGE_KEY, pluginLanguage);
    } catch {
      // Remembering the plugin language is best effort.
    }
  }, [pluginLanguage]);

  function chooseLocale(next) {
    if (next !== 'zh' && next !== 'en') return;
    setPluginLanguage(next);
  }

  const allTools = useMemo(() => buildToolViews(registry, customTools), [registry, customTools]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_TAB_KEY, activeTab);
    } catch {
      // Remembering the active tab is best effort.
    }
  }, [activeTab]);

  const pushToast = useCallback((message, kind) => {
    const id = uid('toast');
    setToasts((current) => [...current, { id, message, kind: kind || 'success' }]);
    const timer = window.setTimeout(() => {
      toastTimers.current.delete(id);
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4200);
    toastTimers.current.set(id, timer);
  }, []);

  useEffect(
    () => () => {
      for (const timer of toastTimers.current.values()) window.clearTimeout(timer);
      toastTimers.current.clear();
    },
    [],
  );

  const loadState = useCallback(async (silent) => {
    if (!silent) setPhase('loading');
    try {
      const state = await AnnotationApi.state();
      setProjects(Array.isArray(state.tasks) ? state.tasks : []);
      setDatasets(Array.isArray(state.datasets) ? state.datasets : []);
      setCustomTools(Array.isArray(state.tools) ? state.tools : []);
      setPhase('ready');
      setError('');
    } catch (failure) {
      const message =
        failure && failure.message === 'NETWORK'
          ? translateRef.current('common.networkError')
          : failure && failure.message
            ? failure.message
            : '';
      setError(message);
      setPhase('error');
      if (silent) pushToast(message || translateRef.current('common.networkError'), 'error');
    }
  }, [pushToast]);

  useEffect(() => {
    void loadState(false);
  }, [loadState]);

  function askDeleteProject(project) {
    setConfirm({
      title: t('project.deleteTitle'),
      body: t('project.deleteBody', { n: project.stats ? project.stats.total : 0 }),
      confirmLabel: t('project.delete'),
      onConfirm: async () => {
        await AnnotationApi.tasks.remove(project.id);
        pushToast(t('toast.projectDeleted'), 'success');
        await loadState(true);
      },
    });
  }

  function askDeleteTool(tool) {
    setConfirm({
      title: t('tools.deleteTitle'),
      body: t('tools.deleteBody', { name: toolTitle(tool, registry, t) }),
      confirmLabel: t('tools.deleteAction'),
      onConfirm: async () => {
        await AnnotationApi.tools.remove(tool.id);
        pushToast(t('tools.deleted'), 'success');
        await loadState(true);
      },
    });
  }

  function askDeleteDataset(dataset) {
    if (dataset.taskCount > 0) {
      pushToast(t('datasets.inUse', { n: dataset.taskCount }), 'error');
      return;
    }
    setConfirm({
      title: t('datasets.deleteTitle'),
      body: t('datasets.deleteBody', { n: dataset.itemCount || 0 }),
      confirmLabel: t('datasets.delete'),
      onConfirm: async () => {
        await AnnotationApi.datasets.remove(dataset.id);
        pushToast(t('datasets.deleted'), 'success');
        if (datasetDetailId === dataset.id) setDatasetDetailId(null);
        await loadState(true);
      },
    });
  }

  function openCreateDataset() {
    setCreateDatasetOpen(true);
  }

  function onDatasetCreated(dataset) {
    setCreateDatasetOpen(false);
    pushToast(t('datasets.created'), 'success');
    void loadState(true);
    setActiveTab('datasets');
    setDatasetDetailId(dataset.id);
  }

  function openTaskCreator(tool) {
    setPickerOpen(false);
    setTaskTool(tool);
  }

  function onToolCreated(tool) {
    setCreateToolOpen(false);
    pushToast(t('tools.created'), 'success');
    void loadState(true);
    setTaskTool(tool);
  }

  function onTaskCreated(project) {
    setTaskTool(null);
    pushToast(t('toast.projectCreated'), 'success');
    void loadState(true);
    setAnnotating(project.id);
  }

  function openCreateTool() {
    setPickerOpen(false);
    setCreateToolOpen(true);
  }

  const css = props.css;

  if (phase === 'loading' && projects.length === 0 && datasets.length === 0 && customTools.length === 0) {
    return h(
      'div',
      { className: 'hi-root hi-root-loading' },
      h('style', null, css),
      h(ui.Spinner, { label: t('common.loading') }),
    );
  }

  if (phase === 'error' && projects.length === 0 && datasets.length === 0 && customTools.length === 0) {
    return h(
      'div',
      { className: 'hi-root hi-root-loading' },
      h('style', null, css),
      h(
        'div',
        { className: 'hi-load-error' },
        h(ui.Icon, { name: 'alert', size: 25 }),
        h('h2', null, t('common.networkError')),
        h('p', null, error),
        h(ui.Button, { variant: 'primary', icon: 'refresh', onClick: () => void loadState(false) }, t('common.retry')),
      ),
    );
  }

  const tabs = [
    { id: 'tasks', label: t('tasks.tab'), icon: 'layers', count: projects.length },
    { id: 'datasets', label: t('datasets.tab'), icon: 'database', count: datasets.length },
    { id: 'tools', label: t('tools.tab'), icon: 'grid', count: allTools.length },
  ];

  const home = datasetDetailId
    ? h(DatasetDetail, {
        key: `dataset-${datasetDetailId}`,
        datasetId: datasetDetailId,
        ui,
        t,
        registry,
        pushToast,
        onBack: () => setDatasetDetailId(null),
        onChanged: () => void loadState(true),
        onDelete: askDeleteDataset,
      })
    : activeTab === 'tasks'
      ? h(TasksHome, {
          key: 'home-tasks',
          ui,
          t,
          registry,
          projects,
          query,
          onPickTool: () => setPickerOpen(true),
          onOpen: setAnnotating,
          onDelete: askDeleteProject,
        })
      : activeTab === 'datasets'
        ? h(DatasetsHome, {
            key: 'home-datasets',
            ui,
            t,
            registry,
            datasets,
            query,
            onCreate: openCreateDataset,
            onOpen: (dataset) => setDatasetDetailId(dataset.id),
            onDelete: askDeleteDataset,
          })
        : h(ToolsHome, {
            key: 'home-tools',
            ui,
            t,
            registry,
            tools: allTools,
            projects,
            query,
            onCreateTool: openCreateTool,
            onCreateTask: openTaskCreator,
            onDeleteTool: askDeleteTool,
          });

  return h(
    'div',
    { className: 'hi-root' },
    h('style', null, css),
    annotating !== null
      ? h(Annotator, {
          key: annotating,
          projectId: annotating,
          ui,
          t,
          registry,
          onBack: () => {
            setAnnotating(null);
            void loadState(true);
          },
          onChanged: () => void loadState(true),
          pushToast,
        })
      : [
          h(
            'header',
            { key: 'topbar', className: 'hi-topbar' },
            h(
              'div',
              { className: 'hi-brand' },
              h('span', { className: 'hi-brandmark' }, h(HumanIntelligenceLogo, { size: 32 })),
              h(
                'div',
                { className: 'hi-brandcopy' },
                h('strong', null, t('title')),
                h('span', null, t('subtitle')),
              ),
            ),
            h(
              'nav',
              { className: 'hi-top-tabs', role: 'tablist', 'aria-label': t('catalog.tabsLabel') },
              tabs.map((tab) =>
                h(
                  'button',
                  {
                    key: tab.id,
                    type: 'button',
                    role: 'tab',
                    'aria-selected': tab.id === activeTab,
                    className: cx('hi-top-tab', tab.id === activeTab && 'is-active'),
                    onClick: () => {
                      setActiveTab(tab.id);
                      setDatasetDetailId(null);
                    },
                  },
                  h(ui.Icon, { name: tab.icon || 'grid', size: 14 }),
                  h('span', null, tab.label),
                  h('span', { className: 'hi-top-tab-count' }, tab.count),
                ),
              ),
            ),
            h(
              'div',
              { className: 'hi-top-search' },
              h(ui.Icon, { name: 'search', size: 15 }),
              h('input', {
                className: 'hi-input',
                type: 'search',
                value: query,
                placeholder:
                  activeTab === 'tasks'
                    ? t('nav.searchTasks')
                    : activeTab === 'datasets'
                      ? t('nav.searchDatasets')
                      : t('nav.searchTools'),
                'aria-label': t('nav.search'),
                onChange: (event) => setQuery(event.target.value),
              }),
            ),
            h(
              'div',
              { className: 'hi-top-actions' },
              h(
                'select',
                {
                  className: 'hi-language-select',
                  value: languageValue,
                  title: t('language.title'),
                  'aria-label': t('language.title'),
                  onChange: (event) => chooseLocale(event.target.value),
                },
                languageOptions.map((option) =>
                  h('option', { key: option.id, value: option.id }, option.label),
                ),
              ),
              h(ui.IconButton, {
                icon: 'refresh',
                label: t('nav.refresh'),
                onClick: () => void loadState(true),
              }),
              h(
                ui.Button,
                {
                  variant: 'primary',
                  icon: 'plus',
                  onClick:
                    activeTab === 'tools'
                      ? openCreateTool
                      : activeTab === 'datasets'
                        ? openCreateDataset
                        : () => setPickerOpen(true),
                },
                activeTab === 'tools'
                  ? t('tools.new')
                  : activeTab === 'datasets'
                    ? t('datasets.new')
                    : t('nav.newProject'),
              ),
            ),
          ),
          home,
        ],
    createToolOpen
      ? h(CreateToolDialog, {
          ui,
          registry,
          t,
          onClose: () => setCreateToolOpen(false),
          onCreated: onToolCreated,
        })
      : null,
    createDatasetOpen
      ? h(CreateDatasetDialog, {
          ui,
          registry,
          t,
          onClose: () => setCreateDatasetOpen(false),
          onCreated: onDatasetCreated,
        })
      : null,
    pickerOpen
      ? h(ToolPickerDialog, {
          ui,
          t,
          registry,
          projects,
          tools: allTools,
          onPick: openTaskCreator,
          onClose: () => setPickerOpen(false),
          onCreateTool: openCreateTool,
        })
      : null,
    taskTool
      ? h(CreateTaskDialog, {
          ui,
          t,
          registry,
          tool: taskTool,
          datasets,
          onClose: () => setTaskTool(null),
          onCreated: onTaskCreated,
        })
      : null,
    confirm
      ? h(ConfirmDialog, {
          ui,
          t,
          title: confirm.title,
          body: confirm.body,
          confirmLabel: confirm.confirmLabel,
          onConfirm: confirm.onConfirm,
          onClose: () => setConfirm(null),
        })
      : null,
    h(ToastStack, { h, Icon: ui.Icon, toasts }),
  );
}
