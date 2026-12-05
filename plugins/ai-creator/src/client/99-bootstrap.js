/* ── bootstrap ─────────────────────────────────────────────────────────
 * Composes the panel, registers the locale dictionaries, and claims the left
 * sidebar entry plus its matching main panel.
 */
function AiCreatorApp({ t }) {
  const [state, setState] = useState(null);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [stateVersion, setStateVersion] = useState(0);
  const [tab, setTab] = useState('projects');
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, kind) => {
    setToast({ message, kind: kind === 'error' ? 'error' : 'success', id: Date.now() });
  }, []);

  const load = useCallback(async () => {
    setPhase('loading');
    setError('');
    try {
      const payload = await api.state();
      setState(payload);
      applyPluginSettings(payload.settings ? payload.settings.values : null);
      setStateVersion((version) => version + 1);
      setRefreshError('');
      setPhase('ready');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setError(message);
      setRefreshError(message);
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const copy = async (value) => {
    const ok = await copyText(value);
    showToast(ok ? t('toastCopied') : t('copyFailed'), ok ? 'success' : 'error');
  };

  const tabs = [
    { id: 'projects', label: t('tabsProjects'), icon: 'layers', count: state ? state.projects.length : 0 },
    { id: 'references', label: t('tabsReferences'), icon: 'image', count: state ? state.dataset.total : 0 },
    { id: 'settings', label: t('tabsSettings'), icon: 'gear', count: 0 },
  ];

  return h(
    'div',
    { className: 'ac-root' },
    h('style', null, CSS),
    h(
      'div',
      { className: 'ac-topbar' },
      h(
        'div',
        { className: 'ac-brand' },
        h('span', { className: 'ac-brandmark' }, h(AiCreatorMark, { size: 19 })),
        h(
          'div',
          { className: 'ac-brandcopy' },
          h('strong', null, t('brandTitle')),
          h('span', null, t('brandSubtitle')),
        ),
      ),
      h(
        'div',
        { className: 'ac-top-actions' },
        state
          ? h(
              'span',
              { className: 'ac-rootpath', title: state.projectsRoot },
              h(Glyph, { name: 'folder', size: 12 }),
              h('code', null, shortPath(state.projectsRoot, 42)),
              h(
                'button',
                {
                  type: 'button',
                  className: 'ac-iconbtn',
                  style: { width: 24, height: 24 },
                  title: t('copyPath'),
                  'aria-label': t('copyPath'),
                  onClick: () => copy(state.projectsRoot),
                },
                h(Glyph, { name: 'copy', size: 13 }),
              ),
            )
          : null,
        h(Btn, { icon: 'refresh', onClick: () => void load(), disabled: phase === 'loading' }, t('refresh')),
      ),
    ),
    h(
      'div',
      { className: 'ac-tabs', role: 'tablist' },
      tabs.map((entry) =>
        h(
          'button',
          {
            key: entry.id,
            type: 'button',
            role: 'tab',
            'aria-selected': tab === entry.id ? 'true' : 'false',
            className: 'ac-tab' + (tab === entry.id ? ' is-active' : ''),
            onClick: () => setTab(entry.id),
          },
          h(Glyph, { name: entry.icon, size: 14 }),
          entry.label,
          entry.count ? h('span', { className: 'ac-count' }, entry.count) : null,
        ),
      ),
    ),
    state && refreshError
      ? h(
          'div',
          { className: 'ac-form-error', role: 'alert', style: { margin: '10px 18px 0' } },
          h(Glyph, { name: 'warning', size: 14 }),
          tr(t, 'refreshFailed', { message: refreshError }),
          h(Btn, { size: 'sm', variant: 'ghost', icon: 'refresh', onClick: () => void load() }, t('retry')),
        )
      : null,
    h(
      'div',
      { className: 'ac-main' },
      !state && phase === 'loading'
        ? h('div', { className: 'ac-pane' }, h(Spinner, { label: t('loading') }))
        : !state && phase === 'error'
          ? h(
              'div',
              { className: 'ac-pane' },
              h(
                'div',
                { className: 'ac-errorbox', role: 'alert' },
                h('h2', null, t('loadFailed')),
                h('p', null, error),
                h(Btn, { variant: 'primary', icon: 'refresh', onClick: () => void load() }, t('retry')),
              ),
            )
          : state && tab === 'projects'
            ? h(ProjectsTab, { state, t, showToast, onRefresh: load, refreshToken: stateVersion })
            : state && tab === 'references'
              ? h(ReferencesTab, { state, t, showToast, refreshToken: stateVersion })
              : state && tab === 'settings'
                ? h(SettingsTab, { state, t, showToast, onRefresh: load })
                : null,
    ),
    toast
      ? h(
          'div',
          { className: 'ac-toast is-' + toast.kind, role: toast.kind === 'error' ? 'alert' : 'status' },
          h(Glyph, { name: toast.kind === 'error' ? 'warning' : 'check', size: 14 }),
          h('span', null, toast.message),
        )
      : null,
  );
}

return {
  inject: ['slots', 'locale'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(NS, MESSAGES), 'ai-creator: dictionaries');
    const t = ctx.locale.bind(NS);

    ctx.slots.inject('sidebar.panellist', () =>
      ctx.slots.register(
        {
          name: 'sidebar.panellist',
          id: 'ai-creator',
          order: 28,
          locale: NS,
          label: () => t('panel'),
        },
        (props) => h(AiCreatorMark, { size: props && props.size ? props.size : 20 }),
      ),
    );

    ctx.slots.inject('main', () =>
      ctx.slots.register(
        {
          name: 'main',
          key: 'ai-creator',
          locale: NS,
        },
        (props) => h(AiCreatorApp, Object.assign({}, props, { t })),
      ),
    );
  },
};
