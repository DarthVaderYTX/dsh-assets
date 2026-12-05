/* ── projects tab ──────────────────────────────────────────────────────
 * Read-only project workbench: the panel lists projects, shows the current
 * stage brief from the skill, renders each stage deliverable with its version
 * and previews, and prints recent changes. All production happens through the
 * conversation with the agent plus the skill's scripts — the panel never
 * creates artifacts itself.
 */
function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-._]+/, '')
    .replace(/[-._]+$/, '')
    .slice(0, 64);
}

function ProjectRow({ project, active, onSelect, onContext, t }) {
  return h(
    'button',
    {
      type: 'button',
      className: 'ac-project' + (active ? ' is-active' : ''),
      onClick: onSelect,
      onContextMenu: onContext,
      title: t('projectContextHint'),
      'aria-current': active ? 'true' : undefined,
    },
    h(
      'div',
      { className: 'ac-project-top' },
      h('strong', { className: 'ac-project-name' }, project.name),
      h(Badge, { tone: 'brand' }, project.typeLabel || project.type),
    ),
    h(
      'div',
      { className: 'ac-project-progress' },
      h(Progress, { value: stagePercent(project) }),
      h('span', null, project.stageIndex + 1 + '/' + project.stages.length),
    ),
    h(
      'div',
      { className: 'ac-project-meta' },
      h('span', null, project.stageLabel || project.stage),
      h('span', null, project.artifacts.length + ' ' + t('projectArtifacts')),
    ),
  );
}

const KIND_META = {
  text: { icon: 'doc', labelKey: 'kindText' },
  media: { icon: 'image', labelKey: 'kindMedia' },
  collection: { icon: 'layers', labelKey: 'kindCollection' },
};

function previewKind(extension) {
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(extension)) return 'image';
  if (['mp4', 'mov', 'webm'].includes(extension)) return 'video';
  if (['mp3', 'wav', 'm4a', 'ogg'].includes(extension)) return 'audio';
  return 'other';
}

function ProjectFilePreview({ summary, stage, output, t, showToast, onClose, onSaved }) {
  const artifact = output.registered;
  const file = artifact ? artifact.file : '';
  const extension = (file.split('.').pop() || '').toLowerCase();
  const mediaKind = output.kind === 'media' ? previewKind(extension) : 'other';
  const [text, setText] = useState({ phase: 'idle', text: '', error: '' });
  const [listing, setListing] = useState({ phase: 'idle', entries: [], error: '' });
  const [manifest, setManifest] = useState(null);

  useEffect(() => {
    if (output.kind !== 'text' || !file) return undefined;
    let cancelled = false;
    setText({ phase: 'loading', text: '', error: '' });
    api
      .text(summary.dir, file)
      .then((payload) => {
        if (!cancelled) {
        setText({ phase: 'ready', text: payload.text, error: '' });
        setDraft(payload.text);
      }
      })
      .catch((failure) => {
        if (!cancelled) setText({ phase: 'error', text: '', error: failure instanceof Error ? failure.message : String(failure) });
      });
    return () => {
      cancelled = true;
    };
  }, [summary.dir, file, output.kind]);

  useEffect(() => {
    if (output.kind !== 'collection') return undefined;
    let cancelled = false;
    const collectionPath = `${stage.dir}/${output.id}`;
    setListing({ phase: 'loading', entries: [], error: '' });
    api
      .listDirectory(summary.dir, collectionPath)
      .then((payload) => {
        if (!cancelled) setListing({ phase: 'ready', entries: payload.entries || [], error: '' });
      })
      .catch((failure) => {
        if (!cancelled) setListing({ phase: 'error', entries: [], error: failure instanceof Error ? failure.message : String(failure) });
      });
    if (artifact && extension === 'json') {
      api
        .text(summary.dir, file)
        .then((payload) => {
          if (!cancelled) {
            try {
              setManifest(JSON.parse(payload.text));
            } catch {
              setManifest(null);
            }
          }
        })
        .catch(() => {
          if (!cancelled) setManifest(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [summary.dir, stage.dir, output.id, output.kind, file, extension, artifact && artifact.version]);

  const manifestFiles = manifest && Array.isArray(manifest.files) ? manifest.files : [];
  const editableExtension = artifact ? String(artifact.ext || '').toLowerCase() : '';
  const canEdit = output.kind === 'text' && Boolean(artifact) && ['md', 'txt', 'srt'].includes(editableExtension);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState(PLUGIN_SETTINGS.defaultTextSaveMode === 'new' ? 'new' : 'update');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const save = async () => {
    if (!artifact || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const saved = await api.saveText({
        dir: summary.dir,
        artifact: `${stage.dir}/${output.id}`,
        text: draft,
        mode,
        note,
        baseVersion: artifact.version,
        baseRevision: artifact.revision,
      });
      setEditing(false);
      if (onSaved) onSaved(saved);
    } catch (failure) {
      setSaveError(tr(t, 'saveFailed', { message: failure instanceof Error ? failure.message : String(failure) }));
    } finally {
      setSaving(false);
    }
  };

  return h(
    Modal,
    {
      title: output.title,
      subtitle: artifact ? artifact.file : `${stage.dir}/${output.id}`,
      onClose,
      closeLabel: t('close'),
      wide: true,
      footer: editing
        ? [
            h(
              'div',
              { key: 'editor-bar', className: 'ac-editor-bar' },
              h(
                'select',
                { className: 'ac-select', value: mode, onChange: (event) => setMode(event.target.value), 'aria-label': t('saveText') },
                h('option', { value: 'update' }, t('saveAsUpdate')),
                h('option', { value: 'new' }, t('saveAsNew')),
              ),
              h('input', {
                className: 'ac-input',
                value: note,
                placeholder: t('saveNotePlaceholder'),
                onChange: (event) => setNote(event.target.value),
                'aria-label': t('saveNotePlaceholder'),
              }),
            ),
            h(Btn, { key: 'cancel', variant: 'ghost', onClick: () => { setEditing(false); setSaveError(''); } }, t('createCancel')),
            h(Btn, { key: 'save', variant: 'primary', icon: 'check', onClick: () => void save(), disabled: saving }, saving ? t('savingText') : t('saveText')),
          ]
        : [
            canEdit && !editing
              ? h(Btn, { key: 'edit', size: 'sm', icon: 'doc', onClick: () => { setEditing(true); setSaveError(''); } }, t('editText'))
              : null,
            h(Btn, { key: 'close', variant: 'ghost', onClick: onClose }, t('close')),
          ],
    },
    h(
      'div',
      { className: 'ac-preview-body' },
      saveError ? h('div', { className: 'ac-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), saveError) : null,
      output.kind === 'text'
        ? text.phase === 'ready'
          ? editing
            ? h(
                'div',
                { className: 'ac-editor-wrap' },
                h('textarea', {
                  className: 'ac-editor',
                  value: draft,
                  spellCheck: false,
                  onChange: (event) => setDraft(event.target.value),
                  'aria-label': output.title,
                }),
                h('p', { className: 'ac-hint' }, t('editorHint')),
              )
            : h('pre', { className: 'ac-docpre' }, text.text)
          : text.phase === 'error'
            ? h('p', { className: 'ac-hint' }, text.error)
            : h(Spinner, { label: t('loading') })
      : output.kind === 'media' && file
        ? h(
            'div',
            { className: 'ac-media-preview' },
            mediaKind === 'image'
              ? h('img', { src: api.fileUrl(summary.dir, file), alt: output.title })
              : mediaKind === 'video'
                ? h('video', { src: api.fileUrl(summary.dir, file), controls: true, preload: 'metadata' })
                : mediaKind === 'audio'
                  ? h('audio', { src: api.fileUrl(summary.dir, file), controls: true, preload: 'metadata' })
                  : h('p', { className: 'ac-hint' }, t('previewUnsupported') + ' ' + file),
            h(
              'div',
              { className: 'ac-kv' },
              h('div', null, h('span', null, t('field.file')), h('strong', null, file)),
              artifact ? h('div', null, h('span', null, t('field.version')), h('strong', null, 'v' + artifact.version + '.r' + artifact.revision)) : null,
              h('div', null, h('span', null, t('projectUpdated')), h('strong', null, fmtDate(artifact ? artifact.updated : ''))),
            ),
          )
        : output.kind === 'collection'
          ? h(
              'div',
              { className: 'ac-collection-preview' },
              h(
                'div',
                { className: 'ac-kv' },
                h('div', null, h('span', null, t('field.version')), h('strong', null, artifact ? 'v' + artifact.version + '.r' + artifact.revision : '—')),
                h('div', null, h('span', null, t('collectionDir')), h('strong', null, `${stage.dir}/${output.id}/`)),
                h('div', null, h('span', null, t('collectionCount')), h('strong', null, String(output.fileCount || manifestFiles.length || 0))),
              ),
              manifestFiles.length
                ? h(
                    'table',
                    { className: 'ac-table' },
                    h('thead', null, h('tr', null, h('th', null, t('field.file')), h('th', null, t('collectionBytes')), h('th', null, t('collectionModified')))),
                    h(
                      'tbody',
                      null,
                      manifestFiles.slice(0, 300).map((row) =>
                        h('tr', { key: row.file }, h('td', null, h('code', null, row.file)), h('td', null, fmtBytes(row.bytes)), h('td', null, fmtDate(row.modified))),
                      ),
                    ),
                  )
                : null,
              h(
                'div',
                { className: 'ac-section', style: { marginTop: 12 } },
                h(SectionHead, { title: t('collectionLive'), hint: t('collectionLiveHint') }),
                listing.phase === 'loading'
                  ? h(Spinner, { label: t('loading') })
                  : listing.phase === 'error'
                    ? h('p', { className: 'ac-hint' }, listing.error)
                    : listing.entries.length
                      ? h(
                          'div',
                          { className: 'ac-stage-files' },
                          listing.entries.map((entry) =>
                            h(
                              'span',
                              { className: 'ac-chip', key: entry.name, title: entry.name },
                              h(Glyph, { name: entry.kind === 'directory' ? 'folder' : 'doc', size: 12 }),
                              entry.name,
                            ),
                          ),
                        )
                      : h('p', { className: 'ac-hint' }, t('stageDirEmpty')),
              ),
            )
          : h('p', { className: 'ac-hint' }, t('previewUnsupported')),
    ),
  );
}

function OutputRow({ stage, output, t, showToast, onPreview, onOpen }) {
  const meta = KIND_META[output.kind] || KIND_META.text;
  const artifact = output.registered;
  const registered = Boolean(artifact);
  const status = registered
    ? h(Badge, { tone: 'success' }, 'v' + artifact.version + '.r' + artifact.revision)
    : output.kind === 'collection' && output.fileCount
      ? h(Badge, { tone: 'warn' }, tr(t, 'collectionPending', { n: output.fileCount }))
      : h(Badge, null, t('outputMissing'));
  const hint = registered
    ? artifact.kind === 'manifest'
      ? tr(t, 'outputManifestHint', { n: artifact.count || output.fileCount || 0 })
      : artifact.kind === 'external'
        ? t('outputExternalHint')
        : t('outputGeneratedHint')
    : output.kind === 'text'
      ? t('outputTextHint')
      : output.kind === 'media'
        ? t('outputMediaHint')
        : t('outputCollectionHint');

  const copyPath = async () => {
    const value = registered ? artifact.file : `${stage.dir}/${output.id}`;
    const ok = await copyText(value);
    showToast(ok ? t('toastCopied') : t('copyFailed'), ok ? 'success' : 'error');
  };

  return h(
    'div',
    { className: 'ac-output' + (registered ? ' is-registered' : '') },
    h('span', { className: 'ac-output-icon' }, h(Glyph, { name: meta.icon, size: 15 })),
    h(
      'div',
      { className: 'ac-output-main' },
      h(
        'div',
        { className: 'ac-output-title' },
        h('strong', null, output.title),
        h('code', null, output.id),
        h(Badge, { tone: output.required ? 'brand' : '' }, output.required ? t('outputRequired') : t('outputOptional')),
        h(Badge, null, t(meta.labelKey)),
        status,
      ),
      h('p', { className: 'ac-hint' }, hint),
      registered
        ? h('p', { className: 'ac-hint ac-mono', style: { marginTop: 2, overflowWrap: 'anywhere' } }, artifact.file)
        : null,
    ),
    h(
      'div',
      { className: 'ac-output-actions' },
      registered
        ? h(Btn, { key: 'preview', size: 'sm', icon: output.kind === 'collection' ? 'layers' : 'play', onClick: () => onPreview(output) }, t('preview'))
        : null,
      h(Btn, { key: 'open', size: 'sm', variant: 'ghost', icon: 'folder', onClick: () => onOpen(output) }, t('openFolder')),
      h(Btn, { key: 'copy', size: 'sm', variant: 'ghost', icon: 'copy', onClick: () => void copyPath() }, t('copyPath')),
    ),
  );
}

function ProjectDetail({ summary, detail, t, showToast, onRefresh }) {
  const brief = detail.data ? detail.data.brief : null;
  const changelog = detail.data ? detail.data.changelog : '';
  const active = detail.data ? detail.data.active : null;
  const stages = brief ? brief.stages : (summary.stages || []).map((stage) => ({ ...stage, outputs: [], requiredDone: 0, requiredTotal: 0 }));
  const [stageFilter, setStageFilter] = useState(summary.stage);
  const [preview, setPreview] = useState(null);
  const [opening, setOpening] = useState(false);

  const selectedStage = stages.find((stage) => stage.dir === stageFilter) || stages.find((stage) => stage.dir === summary.stage) || stages[0] || null;
  const suggestions = brief ? brief.suggestions : [];
  const currentStage = brief && brief.stage ? brief.stage.dir : summary.stage;

  const openDirectory = async (relativePath) => {
    if (opening) return;
    setOpening(true);
    try {
      await api.openDirectory(relativePath);
      showToast(t('projectOpened'), 'success');
    } catch (failure) {
      showToast(tr(t, 'openFailed', { message: failure instanceof Error ? failure.message : String(failure) }), 'error');
    } finally {
      setOpening(false);
    }
  };

  const openOutput = (output) => {
    const relative = selectedStage
      ? `${summary.dir}/${selectedStage.dir}${output.kind === 'collection' ? '/' + output.id : ''}`
      : summary.dir;
    void openDirectory(relative);
  };

  return h(
    'div',
    null,
    h(
      'div',
      { className: 'ac-detail-head' },
      h(
        'div',
        { style: { minWidth: 0 } },
        h('span', { className: 'ac-kicker' }, summary.typeLabel || summary.type),
        h('h2', null, summary.name),
        h('p', { className: 'ac-sub', title: summary.dir }, summary.dir),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' } },
        active && active.dir === summary.dir ? h(Badge, { tone: 'brand' }, t('activeProjectBadge')) : null,
        h(Badge, { tone: 'brand' }, summary.stageLabel || summary.stage),
        h(Badge, null, summary.artifacts.length + ' ' + t('projectArtifacts')),
        h(Btn, { key: 'open', size: 'sm', variant: 'ghost', icon: 'folder', onClick: () => void openDirectory(summary.dir) }, t('openFolder')),
        h(Btn, { key: 'refresh', size: 'sm', variant: 'ghost', icon: 'refresh', onClick: () => onRefresh() }, t('refresh')),
      ),
    ),
    detail.phase !== 'ready' && detail.phase !== 'error'
      ? h(Spinner, { label: t('loading') })
      : detail.phase === 'error'
        ? h(
            'div',
            { className: 'ac-form-error', role: 'alert' },
            h(Glyph, { name: 'warning', size: 14 }),
            tr(t, 'detailFailed', { message: detail.error }),
            h(Btn, { size: 'sm', variant: 'ghost', icon: 'refresh', onClick: () => onRefresh() }, t('retry')),
          )
        : h(
            'div',
            null,
            h(
              'div',
              { className: 'ac-meta-grid' },
              h('div', { className: 'ac-meta' }, h('span', null, t('projectStage')), h('strong', null, summary.stage)),
              h('div', { className: 'ac-meta' }, h('span', null, t('projectGate')), h('strong', null, summary.gate || '—')),
              h('div', { className: 'ac-meta' }, h('span', null, t('projectUpdated')), h('strong', null, fmtDate(summary.updated))),
            ),
            suggestions.length
              ? h(
                  'div',
                  { className: 'ac-suggestions' },
                  h('div', { className: 'ac-suggestions-head' }, h(Glyph, { name: 'spark', size: 14 }), h('strong', null, t('suggestionsTitle'))),
                  h(
                    'ul',
                    null,
                    suggestions.map((suggestion, index) => h('li', { key: index }, suggestion)),
                  ),
                  h('p', { className: 'ac-hint' }, t('suggestionsHint')),
                )
              : null,
            h(
              'div',
              { className: 'ac-section' },
              h(SectionHead, { title: t('projectStages'), hint: t('stageSelectHint') }),
              h(
                'div',
                { className: 'ac-stage-route' },
                stages.map((stage) => {
                  const isCurrent = stage.dir === currentStage;
                  const isSelected = stage.dir === stageFilter;
                  const state = stage.dir === currentStage ? 'is-current' : stage.reached ? 'is-done' : '';
                  return h(
                    'button',
                    {
                      type: 'button',
                      key: stage.dir,
                      className: 'ac-stage is-clickable ' + state + (isSelected ? ' is-selected' : ''),
                      onClick: () => setStageFilter(stage.dir),
                      'aria-pressed': isSelected ? 'true' : 'false',
                      title: t('stageViewArtifacts'),
                    },
                    h('span', { className: 'ac-stage-dot' }),
                    h('span', { className: 'ac-stage-dir' }, stage.dir),
                    h('span', { className: 'ac-stage-label' }, stage.label || ''),
                    h(
                      'span',
                      { className: 'ac-stage-badges' },
                      stage.requiredTotal
                        ? h(Badge, { tone: stage.requiredDone === stage.requiredTotal ? 'success' : '' }, stage.requiredDone + '/' + stage.requiredTotal)
                        : null,
                      isCurrent ? h(Badge, { tone: 'brand' }, t('projectStage')) : stage.reached ? h(Glyph, { name: 'check', size: 13 }) : h(Badge, null, t('stageNotReached')),
                    ),
                  );
                }),
              ),
            ),
            selectedStage
              ? h(
                  'div',
                  { className: 'ac-section' },
                  h(SectionHead, {
                    title: (selectedStage.label || selectedStage.dir) + ' · ' + t('outputsTitle'),
                    hint: selectedStage.dir + (selectedStage.dir === currentStage ? ' · ' + t('currentStageHint') : ''),
                    actions: h(
                      Btn,
                      { key: 'stage-open', size: 'sm', variant: 'ghost', icon: 'folder', onClick: () => void openDirectory(`${summary.dir}/${selectedStage.dir}`) },
                      t('openStageFolder'),
                    ),
                  }),
                  selectedStage.outputs.length
                    ? h(
                        'div',
                        { className: 'ac-output-list' },
                        selectedStage.outputs.map((output) =>
                          h(OutputRow, {
                            key: output.id,
                            stage: selectedStage,
                            output,
                            t,
                            showToast,
                            onPreview: (item) => setPreview({ stage: selectedStage, output: item }),
                            onOpen: openOutput,
                          }),
                        ),
                      )
                    : h('p', { className: 'ac-hint' }, t('outputsUnavailable')),
                )
              : null,
            changelog
              ? h(
                  'div',
                  { className: 'ac-section' },
                  h(SectionHead, { title: t('recentChanges'), hint: t('recentChangesHint') }),
                  h('pre', { className: 'ac-changelog' }, changelog),
                )
              : null,
            h('p', { className: 'ac-hint', style: { marginTop: 18 } }, t('projectAgentHint')),
          ),
    preview
      ? h(ProjectFilePreview, {
          summary,
          stage: preview.stage,
          output: preview.output,
          t,
          showToast,
          onClose: () => setPreview(null),
          onSaved: (saved) => {
            showToast(tr(t, 'saveSuccess', { file: saved.file }), 'success');
            setPreview(null);
            onRefresh();
          },
        })
      : null,
  );
}

function CreateProjectModal({ types, t, onClose, onCreated, showToast }) {
  const [type, setType] = useState(types.length ? types[0].id : 'ugc-short');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const autoSlug = slugify(name);
  const effectiveSlug = slugTouched ? slug.trim() : autoSlug;
  const canSubmit = Boolean(name.trim() || effectiveSlug) && !busy;

  const submit = async () => {
    if (!canSubmit) {
      setError(t('createNameRequired'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = await api.createProject({ type, name: name.trim(), slug: effectiveSlug || undefined });
      showToast(t('toastCreated'), 'success');
      onCreated(payload.project);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return h(
    Modal,
    {
      title: t('createTitle'),
      subtitle: t('createIntro'),
      onClose,
      closeLabel: t('close'),
      footer: [
        h(Btn, { key: 'cancel', variant: 'ghost', onClick: onClose, disabled: busy }, t('createCancel')),
        h(
          Btn,
          { key: 'submit', variant: 'primary', icon: 'plus', onClick: submit, disabled: !canSubmit },
          busy ? t('creating') : t('createSubmit'),
        ),
      ],
    },
    error ? h('div', { className: 'ac-form-error' }, h(Glyph, { name: 'warning', size: 14 }), error) : null,
    h(
      Field,
      { id: 'ac-create-type', label: t('createType') },
      h(
        'select',
        { id: 'ac-create-type', className: 'ac-select', value: type, onChange: (event) => setType(event.target.value), style: { width: '100%' } },
        types.map((entry) => h('option', { key: entry.id, value: entry.id }, entry.label)),
      ),
    ),
    h(
      Field,
      { id: 'ac-create-name', label: t('createName') },
      h('input', {
        id: 'ac-create-name',
        className: 'ac-input',
        value: name,
        placeholder: t('createNamePlaceholder'),
        onChange: (event) => setName(event.target.value),
        style: { width: '100%' },
      }),
    ),
    h(
      Field,
      { id: 'ac-create-slug', label: t('createSlug'), hint: t('createSlugHint') + ' ' + t('createSlugAuto') },
      h('input', {
        id: 'ac-create-slug',
        className: 'ac-input ac-mono',
        value: effectiveSlug,
        onChange: (event) => {
          setSlugTouched(true);
          setSlug(slugify(event.target.value) || event.target.value.toLowerCase());
        },
        style: { width: '100%' },
      }),
    ),
  );
}

function DeleteProjectModal({ project, t, onClose, onDeleted, showToast }) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!checked || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteProject({ dir: project.dir, confirm: true });
      showToast(t('deleteSuccess'), 'success');
      onDeleted();
      onClose();
    } catch (failure) {
      setError(tr(t, 'deleteFailed', { message: failure instanceof Error ? failure.message : String(failure) }));
    } finally {
      setBusy(false);
    }
  };

  return h(
    Modal,
    {
      title: t('deleteTitle'),
      subtitle: project.name,
      onClose,
      closeLabel: t('close'),
      footer: [
        h(Btn, { key: 'cancel', variant: 'ghost', onClick: onClose, disabled: busy }, t('createCancel')),
        h(
          Btn,
          { key: 'delete', variant: 'danger', icon: 'warning', onClick: () => void submit(), disabled: !checked || busy },
          busy ? t('deleting') : t('deleteConfirmButton'),
        ),
      ],
    },
    h(
      'div',
      { className: 'ac-delete-warning' },
      h(Glyph, { name: 'warning', size: 16 }),
      h(
        'div',
        null,
        h('strong', null, t('deleteWarningTitle')),
        h('p', null, t('deleteWarningBody')),
      ),
    ),
    h('p', { className: 'ac-hint ac-mono', style: { overflowWrap: 'anywhere' } }, project.dir),
    h('p', { className: 'ac-hint' }, tr(t, 'deleteStats', { n: project.artifacts.length })),
    error ? h('div', { className: 'ac-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), error) : null,
    h(
      'label',
      { className: 'ac-check' },
      h('input', { type: 'checkbox', checked, onChange: (event) => setChecked(event.target.checked) }),
      t('deleteCheckbox'),
    ),
  );
}

function ProjectContextMenu({ x, y, project, t, showToast, onClose, onDelete }) {
  const menuRef = useRef(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) onClose();
    };
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('contextmenu', onPointerDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('contextmenu', onPointerDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  useEffect(() => {
    const first = menuRef.current ? menuRef.current.querySelector('button') : null;
    if (first && typeof first.focus === 'function') first.focus();
  }, []);

  const openFolder = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.openDirectory(project.dir);
      showToast(t('projectOpened'), 'success');
    } catch (failure) {
      showToast(tr(t, 'openFailed', { message: failure instanceof Error ? failure.message : String(failure) }), 'error');
    } finally {
      setBusy(false);
      onClose();
    }
  };

  const copyPath = async () => {
    const ok = await copyText(project.dir);
    showToast(ok ? t('toastCopied') : t('copyFailed'), ok ? 'success' : 'error');
    onClose();
  };

  return h(
    'div',
    { className: 'ac-contextmenu', style: { left: x + 'px', top: y + 'px' }, role: 'menu', ref: menuRef },
    h(
      'button',
      { type: 'button', className: 'ac-contextitem', role: 'menuitem', onClick: () => void openFolder(), disabled: busy },
      h(Glyph, { name: 'folder', size: 14 }),
      t('projectOpenFolder'),
    ),
    h(
      'button',
      { type: 'button', className: 'ac-contextitem', role: 'menuitem', onClick: () => void copyPath() },
      h(Glyph, { name: 'copy', size: 14 }),
      t('projectCopyPath'),
    ),
    h(
      'button',
      {
        type: 'button',
        className: 'ac-contextitem is-danger',
        role: 'menuitem',
        onClick: () => {
          onClose();
          onDelete(project);
        },
      },
      h(Glyph, { name: 'warning', size: 14 }),
      t('deleteProject'),
    ),
  );
}

function ProjectsTab({ state, t, showToast, onRefresh, refreshToken }) {
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [detail, setDetail] = useState({ phase: 'idle', dir: '', data: null, error: '' });
  const projects = state.projects;
  const active = projects.find((project) => project.dir === selected) || projects[0] || null;
  const activeDir = active ? active.dir : '';

  useEffect(() => {
    if (!activeDir) {
      setDetail({ phase: 'idle', dir: '', data: null, error: '' });
      return undefined;
    }
    let cancelled = false;
    setDetail((previous) => (previous.dir === activeDir && previous.phase === 'ready' ? previous : { phase: 'loading', dir: activeDir, data: null, error: '' }));
    api
      .detail(activeDir)
      .then((payload) => {
        if (cancelled) return;
        setDetail({ phase: 'ready', dir: activeDir, data: payload, error: '' });
        api.setActiveProject(activeDir).catch(() => {});
      })
      .catch((failure) => {
        if (!cancelled) {
          setDetail({ phase: 'error', dir: activeDir, data: null, error: failure instanceof Error ? failure.message : String(failure) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeDir, refreshToken]);

  const openContextMenu = (event, project) => {
    event.preventDefault();
    event.stopPropagation();
    setSelected(project.dir);
    const width = 220;
    const height = 96;
    const viewportWidth = typeof window === 'undefined' ? 0 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight;
    setMenu({
      project,
      x: Math.max(8, Math.min(event.clientX, viewportWidth - width - 8)),
      y: Math.max(8, Math.min(event.clientY, viewportHeight - height - 8)),
    });
  };

  return h(
    'div',
    { className: 'ac-pane ac-pane-stack' },
    h(
      'div',
      { className: 'ac-stats' },
      h('div', { className: 'ac-stat' }, h('span', { className: 'ac-stat-icon' }, h(Glyph, { name: 'layers', size: 15 })), h('div', null, h('strong', null, projects.length), h('span', null, t('statProjects')))),
      h('div', { className: 'ac-stat is-warn' }, h('span', { className: 'ac-stat-icon' }, h(Glyph, { name: 'play', size: 15 })), h('div', null, h('strong', null, projects.filter((project) => project.stageIndex < project.stages.length - 1).length), h('span', null, t('statActive')))),
      h('div', { className: 'ac-stat is-success' }, h('span', { className: 'ac-stat-icon' }, h(Glyph, { name: 'check', size: 15 })), h('div', null, h('strong', null, projects.filter((project) => project.stageIndex >= project.stages.length - 1).length), h('span', null, t('statDone')))),
      h('div', { className: 'ac-stat is-idle' }, h('span', { className: 'ac-stat-icon' }, h(Glyph, { name: 'doc', size: 15 })), h('div', null, h('strong', null, projects.reduce((sum, project) => sum + project.artifacts.length, 0)), h('span', null, t('statArtifacts')))),
    ),
    state.projectsError
      ? h(
          'div',
          { className: 'ac-form-error', role: 'alert', style: { marginBottom: 12 } },
          h(Glyph, { name: 'warning', size: 14 }),
          tr(t, 'projectsRootError', { message: state.projectsError }),
        )
      : null,
    h(
      'div',
      { className: 'ac-pane-split ac-split-inset' },
      h(
        'div',
        { className: 'ac-split-list' },
        h(
          'div',
          { className: 'ac-split-list-head' },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
            h('strong', { style: { fontSize: 12 } }, t('projectsRoot')),
            h(Btn, { variant: 'primary', size: 'sm', icon: 'plus', onClick: () => setCreating(true) }, t('newProject')),
          ),
          h(
            'div',
            { className: 'ac-rootpath', style: { maxWidth: '100%' }, title: state.projectsRoot },
            h(Glyph, { name: 'folder', size: 12 }),
            h('code', null, shortPath(state.projectsRoot, 40)),
          ),
        ),
        h(
          'div',
          { className: 'ac-split-list-body' },
          projects.length
            ? projects.map((project) =>
                h(ProjectRow, {
                  key: project.dir,
                  project,
                  active: active ? project.dir === active.dir : false,
                  onSelect: () => setSelected(project.dir),
                  onContext: (event) => openContextMenu(event, project),
                  t,
                }),
              )
            : h('p', { className: 'ac-hint', style: { padding: '14px 8px' } }, t('noProjects')),
        ),
      ),
      h(
        'div',
        { className: 'ac-split-detail' },
        active
          ? h(ProjectDetail, { key: active.dir, summary: active, detail, t, showToast, onRefresh })
          : h(EmptyState, {
              icon: 'folder',
              title: t('noProjects'),
              hint: tr(t, 'noProjectsHint', { path: state.projectsRoot }),
              action: h(Btn, { variant: 'primary', icon: 'plus', onClick: () => setCreating(true) }, t('newProject')),
            }),
      ),
    ),
    menu
      ? h(ProjectContextMenu, {
          x: menu.x,
          y: menu.y,
          project: menu.project,
          t,
          showToast,
          onClose: () => setMenu(null),
          onDelete: (project) => setDeleteTarget(project),
        })
      : null,
    deleteTarget
      ? h(DeleteProjectModal, {
          project: deleteTarget,
          t,
          showToast,
          onClose: () => setDeleteTarget(null),
          onDeleted: () => {
            setSelected('');
            setDeleteTarget(null);
            if (onRefresh) void onRefresh();
          },
        })
      : null,
    creating
      ? h(CreateProjectModal, {
          types: state.types,
          t,
          onClose: () => setCreating(false),
          onCreated: (project) => {
            setSelected(project ? project.dir : '');
            setCreating(false);
            if (onRefresh) void onRefresh();
          },
          showToast,
        })
      : null,
  );
}
