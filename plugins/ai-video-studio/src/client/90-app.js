/* ── app shell ─────────────────────────────────────────────────────────
 * Top bar, top-level tabs (projects / assets / engine), overview loading,
 * the shared toast, and the leave guard that flushes pending saves before a
 * project workspace is closed.
 */
function AiVideoStudioApp({ t }) {
  const [tab, setTab] = useState('projects');
  const [overview, setOverview] = useState(null);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [openProjectId, setOpenProjectId] = useState(null);
  const [assetCount, setAssetCount] = useState(null);
  const [toast, setToast] = useState(null);
  const leaveGuardRef = useRef(null);
  const mountedRef = useRef(true);
  const overviewSeqRef = useRef(0);
  const tabRef = useRef('projects');
  tabRef.current = tab;
  const openProjectIdRef = useRef(null);
  openProjectIdRef.current = openProjectId;

  const showToast = useCallback((message, kind) => {
    if (!message) return;
    setToast({ message, kind: kind === 'error' ? 'error' : 'success', id: Date.now() + Math.random() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadOverview = useCallback(async (silent) => {
    const seq = ++overviewSeqRef.current;
    if (!silent) setPhase('loading');
    setError('');
    try {
      const payload = await api.overview();
      if (seq !== overviewSeqRef.current || !mountedRef.current) return;
      setOverview(payload || { projects: [] });
      if (payload && Number.isFinite(payload.assetCount)) setAssetCount(payload.assetCount);
      setPhase('ready');
    } catch (failure) {
      if (seq !== overviewSeqRef.current || !mountedRef.current) return;
      setError(formatApiError(failure));
      setPhase((previous) => (previous === 'ready' ? 'ready' : 'error'));
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const setLeaveGuard = useCallback((guard) => {
    leaveGuardRef.current = guard;
  }, []);

  const runLeaveGuard = useCallback(async () => {
    const guard = leaveGuardRef.current;
    if (!guard) return true;
    try {
      return Boolean(await guard());
    } catch {
      return false;
    }
  }, []);

  const changeTab = useCallback(
    async (next) => {
      if (next === 'projects') {
        if (tabRef.current === 'projects' && openProjectIdRef.current) {
          const ok = await runLeaveGuard();
          if (!ok) return;
          setOpenProjectId(null);
          void loadOverview(true);
          return;
        }
        if (tabRef.current !== 'projects') {
          const ok = await runLeaveGuard();
          if (!ok) return;
          setTab('projects');
          void loadOverview(true);
          return;
        }
        void loadOverview(true);
        return;
      }
      if (tabRef.current === 'projects' && openProjectIdRef.current) {
        const ok = await runLeaveGuard();
        if (!ok) return;
        setOpenProjectId(null);
      }
      setTab(next);
    },
    [loadOverview, runLeaveGuard],
  );

  const openProject = useCallback((projectId) => {
    setTab('projects');
    setOpenProjectId(projectId);
  }, []);

  const exitProject = useCallback(() => {
    setOpenProjectId(null);
    void loadOverview(true);
  }, [loadOverview]);

  const projectDeleted = useCallback(() => {
    setOpenProjectId(null);
    setTab('projects');
    void loadOverview(true);
  }, [loadOverview]);

  const handleAssetCount = useCallback((count) => {
    if (Number.isFinite(count)) setAssetCount(count);
  }, []);

  const tabs = [
    { id: 'projects', label: t('tabsProjects'), icon: 'folder', count: overview && Array.isArray(overview.projects) ? overview.projects.length : null },
    { id: 'assets', label: t('tabsAssets'), icon: 'layers', count: assetCount !== null ? assetCount : overview && Number.isFinite(overview.assetCount) ? overview.assetCount : null },
    { id: 'engine', label: t('tabsEngine'), icon: 'gear', count: null },
  ];

  let main;
  if (tab === 'projects') {
    if (openProjectId) {
      main = h(ProjectWorkspace, {
        key: openProjectId,
        t,
        projectId: openProjectId,
        showToast,
        setLeaveGuard,
        onExit: exitProject,
        onProjectDeleted: projectDeleted,
      });
    } else {
      main = h(ProjectsTab, {
        key: 'projects',
        t,
        overview,
        phase,
        error,
        onReload: () => void loadOverview(false),
        onOpenProject: openProject,
        onChanged: () => void loadOverview(true),
        showToast,
      });
    }
  } else if (tab === 'assets') {
    main = h(AssetsTab, { key: 'assets', t, showToast, onCountChange: handleAssetCount });
  } else {
    main = h(EngineTab, { key: 'engine', t, showToast });
  }

  return h(
    'div',
    { className: 'avs-root' },
    h('style', null, CSS),
    h(
      'div',
      { className: 'avs-topbar' },
      h(
        'div',
        { className: 'avs-brand' },
        h('span', { className: 'avs-brandmark' }, h(AvsMark, { size: 20 })),
        h(
          'div',
          { className: 'avs-brandcopy' },
          h('strong', null, t('brandTitle')),
          h('span', null, t('brandSubtitle')),
        ),
      ),
      h(
        'div',
        { className: 'avs-top-tabs', role: 'tablist', 'aria-label': t('topTabsLabel') },
        tabs.map((entry) =>
          h(
            'button',
            {
              key: entry.id,
              type: 'button',
              role: 'tab',
              'aria-selected': tab === entry.id ? 'true' : 'false',
              className: 'avs-toptab' + (tab === entry.id ? ' is-active' : ''),
              onClick: () => void changeTab(entry.id),
            },
            h(Glyph, { name: entry.icon, size: 15 }),
            h('span', null, entry.label),
            entry.count !== null && entry.count !== undefined ? h('span', { className: 'avs-count' }, entry.count) : null,
          ),
        ),
      ),
      h(
        'div',
        { className: 'avs-top-actions' },
        overview && overview.workspace
          ? h('span', { className: 'avs-rootpath', title: t('workspacePath') + ': ' + overview.workspace }, h(Glyph, { name: 'folder', size: 12 }), h('code', null, overview.workspace))
          : null,
      ),
    ),
    h('div', { className: 'avs-main' }, main),
    toast
      ? h(
          'div',
          { className: 'avs-toast is-' + toast.kind, role: toast.kind === 'error' ? 'alert' : 'status', 'aria-live': toast.kind === 'error' ? 'assertive' : 'polite' },
          h(Glyph, { name: toast.kind === 'error' ? 'warning' : 'check', size: 14 }),
          h('span', null, toast.message),
          h(IconBtn, { name: 'close', label: t('dismiss'), onClick: () => setToast(null), size: 13 }),
        )
      : null,
  );
}
