/* ── projects ──────────────────────────────────────────────────────────
 * Project list card grid, new-project dialog and delete confirmation.
 */
function NewProjectModal({ t, onClose, onCreated }) {
  const [title, setTitle] = useState('');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [duration, setDuration] = useState('6');
  const [style, setStyle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const durationTouchedRef = useRef(false);

  // Prefill the default shot duration from the saved engine settings. The
  // fetch is best-effort: on failure (or a missing/invalid value) the input
  // keeps its built-in 6s default, and a value the user already typed is
  // never overwritten when the request resolves late.
  useEffect(() => {
    let cancelled = false;
    api
      .engine()
      .then((engineState) => {
        if (cancelled || durationTouchedRef.current) return;
        const raw = engineState && engineState.settings && engineState.settings.engine ? engineState.settings.engine.videoDurationSec : undefined;
        const seconds = Math.round(Number(raw));
        if (Number.isFinite(seconds) && seconds >= AVS_SHOT_MIN && seconds <= AVS_SHOT_MAX) {
          setDuration(String(seconds));
        }
      })
      .catch(() => {
        /* keep the 6s fallback when engine settings cannot be read */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        title: title.trim(),
        aspectRatio,
        defaultDurationSec: clampNumber(Math.round(Number(duration) || 6), AVS_SHOT_MIN, AVS_SHOT_MAX),
        style: style.trim(),
      };
      const result = await api.createProject(payload);
      const project = result && result.project ? result.project : result;
      if (!project || !project.id) throw new Error(t('projectCreateFailed'));
      onCreated(project);
    } catch (failure) {
      setError(formatApiError(failure));
      setBusy(false);
    }
  };

  return h(
    Modal,
    {
      title: t('newProjectTitle'),
      subtitle: t('newProjectSubtitle'),
      closeLabel: t('close'),
      onClose,
      onRequestClose: busy ? () => {} : onClose,
      footer: [
        h(Btn, { key: 'cancel', onClick: onClose, disabled: busy }, t('cancel')),
        h(
          Btn,
          { key: 'create', variant: 'primary', icon: 'plus', onClick: () => void submit(), disabled: busy },
          busy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          busy ? t('creating') : t('createProject'),
        ),
      ],
    },
    error ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), error) : null,
    h(
      Field,
      { id: 'avs-new-project-title', label: t('projectTitle'), hint: t('projectTitleHint') },
      h('input', {
        id: 'avs-new-project-title',
        className: 'avs-input',
        value: title,
        maxLength: 120,
        placeholder: t('projectUntitled'),
        'data-autofocus': 'true',
        onChange: (event) => setTitle(event.target.value),
        onKeyDown: (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void submit();
          }
        },
      }),
    ),
    h(
      Field,
      { id: 'avs-new-project-ratio', label: t('projectAspectRatio'), hint: t('projectAspectRatioHint') },
      h(
        'select',
        { id: 'avs-new-project-ratio', className: 'avs-select', value: aspectRatio, onChange: (event) => setAspectRatio(event.target.value) },
        ['16:9', '9:16', '1:1'].map((ratio) => h('option', { key: ratio, value: ratio }, ratio)),
      ),
    ),
    h(
      Field,
      { id: 'avs-new-project-duration', label: t('projectDefaultDuration'), hint: t('newProjectDurationHint') },
      h('input', {
        id: 'avs-new-project-duration',
        className: 'avs-input',
        type: 'number',
        min: AVS_SHOT_MIN,
        max: AVS_SHOT_MAX,
        step: 1,
        value: duration,
        onChange: (event) => {
          durationTouchedRef.current = true;
          setDuration(event.target.value);
        },
      }),
    ),
    h(
      Field,
      { id: 'avs-new-project-style', label: t('projectStyle'), hint: t('projectStyleHint') },
      h('textarea', {
        id: 'avs-new-project-style',
        className: 'avs-textarea',
        rows: 3,
        maxLength: 3000,
        value: style,
        placeholder: t('projectStylePlaceholder'),
        onChange: (event) => setStyle(event.target.value),
      }),
    ),
    h('p', { className: 'avs-hint' }, t('newProjectFlowHint')),
  );
}

function ProjectCard({ t, project, onOpen, onDelete }) {
  const title = project.title || t('projectUntitled');
  const total = Number(project.shotCount) || 0;
  const done = Number(project.generatedCount) || 0;
  const percent = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return h(
    'article',
    { className: 'avs-project-card' },
    h(
      'button',
      {
        type: 'button',
        className: 'avs-project-main',
        onClick: () => onOpen(project.id),
        'aria-label': tr(t, 'projectOpenLabel', { title }),
      },
      h(
        'div',
        { className: 'avs-project-top' },
        h('h3', null, title),
        h('span', { className: 'avs-ratio-chip' }, project.aspectRatio || '16:9'),
      ),
      h('p', { className: 'avs-project-script' }, project.scriptPreview ? project.scriptPreview : t('projectNoScript')),
      h(
        'div',
        { className: 'avs-project-stats' },
        h('span', { className: 'avs-stat-chip' }, h(Glyph, { name: 'film', size: 12 }), tr(t, 'projectShotCount', { n: total })),
        h('span', { className: 'avs-stat-chip' }, h(Glyph, { name: 'play', size: 12 }), tr(t, 'projectGeneratedCount', { n: done })),
        h('span', { className: 'avs-project-time' }, h(Glyph, { name: 'clock', size: 12 }), fmtDateTime(project.updatedAt)),
      ),
      total
        ? h(
            'div',
            { className: 'avs-project-progress', 'aria-hidden': 'true' },
            h('span', { className: 'avs-project-progress-fill', style: { width: percent + '%' } }),
          )
        : null,
    ),
    h(
      'div',
      { className: 'avs-project-side' },
      h(IconBtn, { name: 'trash', label: tr(t, 'projectDeleteNamed', { title }), tone: 'danger', onClick: () => onDelete(project) }),
    ),
  );
}

function ProjectsTab({ t, overview, phase, error, onReload, onOpenProject, onChanged, showToast }) {
  const [newOpen, setNewOpen] = useState(false);
  const [deleteState, setDeleteState] = useState(null);
  const projects = overview && Array.isArray(overview.projects) ? overview.projects : [];

  const askDelete = (project) => setDeleteState({ project, busy: false, error: '' });

  const confirmDelete = async () => {
    if (!deleteState || deleteState.busy) return;
    const target = deleteState.project;
    setDeleteState({ project: target, busy: true, error: '' });
    try {
      await api.deleteProject(target.id);
      setDeleteState(null);
      showToast(tr(t, 'projectDeletedToast', { title: target.title || t('projectUntitled') }));
      if (onChanged) onChanged();
    } catch (failure) {
      setDeleteState({ project: target, busy: false, error: formatApiError(failure) });
    }
  };

  const handleCreated = (project) => {
    setNewOpen(false);
    if (onChanged) onChanged();
    if (onOpenProject) onOpenProject(project.id);
  };

  let body;
  if (!overview && phase === 'loading') {
    body = h('div', { className: 'avs-pane' }, h(Spinner, { label: t('projectsLoading') }));
  } else if (!overview && error) {
    body = h(
      'div',
      { className: 'avs-pane' },
      h(
        'div',
        { className: 'avs-errorbox', role: 'alert' },
        h('h2', null, t('loadFailed')),
        h('p', null, error),
        h(Btn, { variant: 'primary', icon: 'refresh', onClick: () => onReload() }, t('retry')),
      ),
    );
  } else {
    body = h(
      'div',
      { className: 'avs-pane' },
      h(
        'div',
        { className: 'avs-pagehead' },
        h(
          'div',
          null,
          h('span', { className: 'avs-kicker' }, t('tabsProjects')),
          h('h1', { className: 'avs-title' }, t('projectsTitle')),
          h('p', { className: 'avs-sub' }, t('projectsSubtitle')),
          overview && overview.workspace
            ? h('p', { className: 'avs-hint avs-mono avs-workspace-line', title: overview.workspace }, t('workspacePath') + ': ' + overview.workspace)
            : null,
        ),
        h(
          'div',
          { className: 'avs-pagehead-actions' },
          h(Btn, { icon: 'refresh', onClick: () => onReload(), disabled: phase === 'loading' }, t('refresh')),
          h(Btn, { variant: 'primary', icon: 'plus', onClick: () => setNewOpen(true) }, t('newProject')),
        ),
      ),
      error
        ? h(
            'div',
            { className: 'avs-form-error', role: 'alert' },
            h(Glyph, { name: 'warning', size: 14 }),
            tr(t, 'refreshFailed', { message: error }),
            h(Btn, { size: 'sm', variant: 'ghost', icon: 'refresh', onClick: () => onReload() }, t('retry')),
          )
        : null,
      projects.length
        ? h(
            'div',
            { className: 'avs-project-grid' },
            projects.map((project) =>
              h(ProjectCard, { key: project.id, t, project, onOpen: onOpenProject, onDelete: askDelete }),
            ),
          )
        : h(
            EmptyState,
            {
              icon: 'film',
              title: t('projectsEmptyTitle'),
              hint: t('projectsEmptyHint'),
              action: h(Btn, { variant: 'primary', icon: 'plus', onClick: () => setNewOpen(true) }, t('newProject')),
            },
          ),
    );
  }

  return h(
    'div',
    { className: 'avs-projects-tab' },
    body,
    newOpen ? h(NewProjectModal, { t, onClose: () => setNewOpen(false), onCreated: handleCreated }) : null,
    deleteState
      ? h(ConfirmDialog, {
          title: t('deleteProjectTitle'),
          danger: true,
          busy: deleteState.busy,
          error: deleteState.error,
          confirmLabel: deleteState.busy ? t('deleting') : t('deleteProjectConfirm'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => {
            if (!deleteState.busy) setDeleteState(null);
          },
          onConfirm: () => void confirmDelete(),
          message: [
            h('p', { key: 'a' }, tr(t, 'deleteProjectMessage', { title: deleteState.project.title || t('projectUntitled') })),
            h('p', { key: 'b', className: 'avs-hint' }, t('deleteProjectHint')),
          ],
        })
      : null,
  );
}
