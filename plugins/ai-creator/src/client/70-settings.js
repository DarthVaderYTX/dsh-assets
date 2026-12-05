/* ── config center ─────────────────────────────────────────────────────
 * Global plugin settings: where projects and the reference dataset live,
 * thumbnail/page sizing, the default text-save mode, the media generation
 * sub-agent routes/engines, and runtime info.
 * Stored in $DSH_HOME/ai-creator/settings.json; env variables win.
 */
const MEDIA_ENGINE_HINTS = {
  image: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed', 'image-01'],
  audio: ['speech-2.6-hd', 'speech-2.6-turbo', 'speech-02-hd', 'speech-02-turbo'],
  video: ['MiniMax-Hailuo-2.3', 'MiniMax-Hailuo-02', 'T2V-01-Director', 'T2V-01'],
};

function ModelSelect({ id, value, providers, loading, fallbackLabel, t, onChange }) {
  const options = [];
  const [provider = '', model = ''] = value ? String(value).split('::') : [];
  options.push(h('option', { key: '', value: '' }, fallbackLabel || t('mediaFallbackModel')));
  let found = false;
  for (const entry of providers) {
    if (!entry.models.length) continue;
    options.push(
      h(
        'optgroup',
        { key: entry.id, label: entry.name || entry.id },
        entry.models.map((item) => {
          const optionValue = `${entry.id}::${item.id}`;
          if (optionValue === value) found = true;
          return h('option', { key: optionValue, value: optionValue }, `${item.name || item.id}（${item.id}）`);
        }),
      ),
    );
  }
  if (value && !found) options.push(h('option', { key: value, value }, value));
  return h(
    'select',
    {
      id,
      className: 'ac-select',
      value,
      onChange: (event) => onChange(event.target.value),
      style: { width: '100%' },
      disabled: loading,
    },
    options,
  );
}

function SettingsTab({ state, t, showToast, onRefresh }) {
  const settings = state.settings || {};
  const values = settings.values || {};
  const defaults = settings.defaults || {};
  const effective = settings.effective || {};
  const env = settings.env || {};
  const [form, setForm] = useState(() => ({
    projectsRoot: values.projectsRoot || '',
    datasetDirectory: values.datasetDirectory || '',
    thumbnailWidth: String(values.thumbnailWidth ?? 480),
    referencePageSize: String(values.referencePageSize ?? 18),
    defaultTextSaveMode: values.defaultTextSaveMode || 'update',
    mediaEnabled: values.mediaEnabled !== false,
    mediaBaseURL: values.mediaBaseURL || defaults.mediaBaseURL || 'https://api.minimax.cn',
    mediaImageAgentProvider: values.mediaImageAgentProvider || '',
    mediaImageAgentModel: values.mediaImageAgentModel || '',
    mediaAudioAgentProvider: values.mediaAudioAgentProvider || '',
    mediaAudioAgentModel: values.mediaAudioAgentModel || '',
    mediaVideoAgentProvider: values.mediaVideoAgentProvider || '',
    mediaVideoAgentModel: values.mediaVideoAgentModel || '',
    mediaImageEngine: values.mediaImageEngine || defaults.mediaImageEngine || 'MiniMax-H3-Image',
    mediaAudioEngine: values.mediaAudioEngine || defaults.mediaAudioEngine || 'speech-2.6-hd',
    mediaVideoEngine: values.mediaVideoEngine || defaults.mediaVideoEngine || 'MiniMax-Hailuo-2.3',
    mediaImageAspect: values.mediaImageAspect || '1:1',
    mediaAudioVoice: values.mediaAudioVoice || defaults.mediaAudioVoice || 'Chinese (Mandarin)_Lyrical_Voice',
    mediaVideoDuration: String(values.mediaVideoDuration ?? 6),
    mediaVideoResolution: values.mediaVideoResolution || '768P',
    mediaOutputDir: values.mediaOutputDir || '',
  }));
  const [models, setModels] = useState({ phase: 'loading', providers: [], credential: null, error: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .models()
      .then((payload) => {
        if (!cancelled) {
          setModels({ phase: 'ready', providers: payload.providers || [], credential: payload.credential || null, error: '' });
        }
      })
      .catch((failure) => {
        if (!cancelled) {
          setModels({ phase: 'error', providers: [], credential: null, error: failure instanceof Error ? failure.message : String(failure) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const update = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }));
  const updateAgent = (kind) => (value) => {
    const [provider = '', model = ''] = String(value).split('::');
    setForm((previous) => ({ ...previous, [`media${kind}AgentProvider`]: provider, [`media${kind}AgentModel`]: model }));
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const view = await api.saveSettings({
        projectsRoot: form.projectsRoot.trim(),
        datasetDirectory: form.datasetDirectory.trim(),
        thumbnailWidth: Number(form.thumbnailWidth),
        referencePageSize: Number(form.referencePageSize),
        defaultTextSaveMode: form.defaultTextSaveMode,
        mediaEnabled: form.mediaEnabled,
        mediaBaseURL: form.mediaBaseURL.trim(),
        mediaImageAgentProvider: form.mediaImageAgentProvider,
        mediaImageAgentModel: form.mediaImageAgentModel,
        mediaAudioAgentProvider: form.mediaAudioAgentProvider,
        mediaAudioAgentModel: form.mediaAudioAgentModel,
        mediaVideoAgentProvider: form.mediaVideoAgentProvider,
        mediaVideoAgentModel: form.mediaVideoAgentModel,
        mediaImageEngine: form.mediaImageEngine.trim(),
        mediaAudioEngine: form.mediaAudioEngine.trim(),
        mediaVideoEngine: form.mediaVideoEngine.trim(),
        mediaImageAspect: form.mediaImageAspect,
        mediaAudioVoice: form.mediaAudioVoice.trim(),
        mediaVideoDuration: Number(form.mediaVideoDuration),
        mediaVideoResolution: form.mediaVideoResolution,
        mediaOutputDir: form.mediaOutputDir.trim(),
      });
      applyPluginSettings(view.values);
      showToast(t('settingsSaved'), 'success');
      if (onRefresh) onRefresh();
    } catch (failure) {
      setError(tr(t, 'settingsFailed', { message: failure instanceof Error ? failure.message : String(failure) }));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setForm({
      projectsRoot: '',
      datasetDirectory: '',
      thumbnailWidth: String(defaults.thumbnailWidth ?? 480),
      referencePageSize: String(defaults.referencePageSize ?? 18),
      defaultTextSaveMode: defaults.defaultTextSaveMode || 'update',
      mediaEnabled: true,
      mediaBaseURL: defaults.mediaBaseURL || 'https://api.minimax.cn',
      mediaImageAgentProvider: '',
      mediaImageAgentModel: '',
      mediaAudioAgentProvider: '',
      mediaAudioAgentModel: '',
      mediaVideoAgentProvider: '',
      mediaVideoAgentModel: '',
      mediaImageEngine: defaults.mediaImageEngine || 'MiniMax-H3-Image',
      mediaAudioEngine: defaults.mediaAudioEngine || 'speech-2.6-hd',
      mediaVideoEngine: defaults.mediaVideoEngine || 'MiniMax-Hailuo-2.3',
      mediaImageAspect: defaults.mediaImageAspect || '1:1',
      mediaAudioVoice: defaults.mediaAudioVoice || 'Chinese (Mandarin)_Lyrical_Voice',
      mediaVideoDuration: String(defaults.mediaVideoDuration ?? 6),
      mediaVideoResolution: defaults.mediaVideoResolution || '768P',
      mediaOutputDir: '',
    });
    setError('');
    showToast(t('settingsResetHint'), 'success');
  };

  const envLine = (value, name) =>
    value
      ? h('p', { className: 'ac-hint', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, tr(t, 'settingsEnvOverride', { name }))
      : null;

  const modelValue = (kind) => {
    const provider = form[`media${kind}AgentProvider`];
    const model = form[`media${kind}AgentModel`];
    return provider && model ? `${provider}::${model}` : '';
  };

  const credential = models.credential;
  const credentialHint =
    credential && credential.configured
      ? h('span', { className: 'ac-badge is-success' }, `${credential.name} ${t('mediaCredentialConfigured')}`)
      : h('span', { className: 'ac-badge' }, `${t('mediaCredentialMissing')} ${credential ? credential.name : 'MINIMAX_API_KEY'}`);

  const engineRow = (kind, label) =>
    h(
      'div',
      { className: 'ac-media-row', key: kind },
      h('div', { className: 'ac-media-kind' }, h('strong', null, label)),
      h(
        Field,
        { id: `ac-set-${kind}-agent`, label: t('mediaAgentModel'), hint: t('mediaAgentModelHint') },
        h(ModelSelect, {
          id: `ac-set-${kind}-agent`,
          value: modelValue(kind),
          providers: models.providers,
          loading: models.phase === 'loading',
          t,
          onChange: updateAgent(kind),
        }),
      ),
      h(
        Field,
        { id: `ac-set-${kind}-engine`, label: t('mediaEngineModel'), hint: t('mediaEngineModelHint') },
        h('input', {
          id: `ac-set-${kind}-engine`,
          className: 'ac-input ac-mono',
          value: form[`media${kind}Engine`],
          list: `ac-engine-${kind}`,
          onChange: update(`media${kind}Engine`),
          style: { width: '100%' },
        }),
        h(
          'datalist',
          { id: `ac-engine-${kind}` },
          (MEDIA_ENGINE_HINTS[kind] || []).map((name) => h('option', { key: name, value: name })),
        ),
      ),
    );

  return h(
    'div',
    { className: 'ac-pane' },
    h(
      'div',
      { className: 'ac-pagehead' },
      h(
        'div',
        null,
        h('span', { className: 'ac-kicker' }, t('tabsSettings')),
        h('h1', { className: 'ac-title' }, t('settingsTitle')),
        h('p', { className: 'ac-sub' }, t('settingsIntro')),
      ),
      h('div', { style: { display: 'flex', gap: 6 } }, h(Btn, { icon: 'refresh', onClick: () => onRefresh() }, t('refresh'))),
    ),
    error ? h('div', { className: 'ac-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), error) : null,
    h(
      'div',
      { className: 'ac-card' },
      h('div', { className: 'ac-group-title', style: { marginTop: 0 } }, t('settingsDataSection')),
      h(
        Field,
        { id: 'ac-set-projects-root', label: t('settingsProjectsRoot'), hint: tr(t, 'settingsProjectsRootHint', { path: defaults.projectsRoot || '—' }) },
        h('input', {
          id: 'ac-set-projects-root',
          className: 'ac-input ac-mono',
          value: form.projectsRoot,
          placeholder: defaults.projectsRoot || '',
          onChange: update('projectsRoot'),
          style: { width: '100%' },
        }),
      ),
      envLine(env.projectsRoot, 'AI_CREATOR_PROJECTS_ROOT'),
      h('p', { className: 'ac-hint ac-mono', style: { overflowWrap: 'anywhere', marginBottom: 14 } }, t('settingsEffective') + ': ' + (effective.projectsRoot || '—')),
      h(
        Field,
        { id: 'ac-set-dataset-root', label: t('settingsDatasetRoot'), hint: tr(t, 'settingsDatasetRootHint', { path: defaults.datasetDirectory || '—' }) },
        h('input', {
          id: 'ac-set-dataset-root',
          className: 'ac-input ac-mono',
          value: form.datasetDirectory,
          placeholder: defaults.datasetDirectory || '',
          onChange: update('datasetDirectory'),
          style: { width: '100%' },
        }),
      ),
      envLine(env.datasetDirectory, 'AI_CREATOR_DATA_DIR'),
      h(
        'p',
        { className: 'ac-hint ac-mono', style: { overflowWrap: 'anywhere' } },
        t('settingsEffective') + ': ' + (effective.datasetDirectory || '—') + ' · ' + tr(t, 'settingsDatasetCount', { n: state.dataset.total }),
      ),
    ),
    h(
      'div',
      { className: 'ac-card' },
      h('div', { className: 'ac-group-title', style: { marginTop: 0 } }, t('settingsDisplaySection')),
      h(
        'div',
        { className: 'ac-settings-grid' },
        h(
          Field,
          { id: 'ac-set-thumb-width', label: t('settingsThumbnailWidth'), hint: t('settingsThumbnailHint') },
          h('input', {
            id: 'ac-set-thumb-width',
            className: 'ac-input',
            type: 'number',
            min: 160,
            max: 1280,
            value: form.thumbnailWidth,
            onChange: update('thumbnailWidth'),
            style: { width: '100%' },
          }),
        ),
        h(
          Field,
          { id: 'ac-set-page-size', label: t('settingsPageSize'), hint: t('settingsPageSizeHint') },
          h('input', {
            id: 'ac-set-page-size',
            className: 'ac-input',
            type: 'number',
            min: 6,
            max: 60,
            value: form.referencePageSize,
            onChange: update('referencePageSize'),
            style: { width: '100%' },
          }),
        ),
      ),
    ),
    h(
      'div',
      { className: 'ac-card' },
      h('div', { className: 'ac-group-title', style: { marginTop: 0 } }, t('settingsEditorSection')),
      h(
        Field,
        { id: 'ac-set-save-mode', label: t('settingsSaveMode'), hint: t('settingsSaveModeHint') },
        h(
          'select',
          { id: 'ac-set-save-mode', className: 'ac-select', value: form.defaultTextSaveMode, onChange: update('defaultTextSaveMode'), style: { width: '100%' } },
          h('option', { value: 'update' }, t('saveAsUpdate')),
          h('option', { value: 'new' }, t('saveAsNew')),
        ),
      ),
    ),
    h(
      'div',
      { className: 'ac-card' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
        h('div', { className: 'ac-group-title', style: { marginTop: 0 } }, t('mediaSection')),
        h(
          'label',
          { className: 'ac-check', style: { marginTop: 0 } },
          h('input', { type: 'checkbox', checked: form.mediaEnabled, onChange: (event) => setForm((previous) => ({ ...previous, mediaEnabled: event.target.checked })) }),
          t('mediaEnabled'),
        ),
      ),
      h('p', { className: 'ac-hint', style: { marginTop: 0 } }, t('mediaIntro')),
      models.phase === 'error'
        ? h('div', { className: 'ac-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), tr(t, 'mediaModelsFailed', { message: models.error }))
        : models.phase === 'loading'
          ? h('p', { className: 'ac-hint' }, t('mediaModelsLoading'))
          : null,
      engineRow('Image', t('mediaImageKind')),
      engineRow('Audio', t('mediaAudioKind')),
      engineRow('Video', t('mediaVideoKind')),
      h(
        'div',
        { className: 'ac-settings-grid' },
        h(
          Field,
          { id: 'ac-set-media-base', label: t('mediaBaseURL'), hint: t('mediaBaseURLHint') },
          h('input', {
            id: 'ac-set-media-base',
            className: 'ac-input ac-mono',
            value: form.mediaBaseURL,
            onChange: update('mediaBaseURL'),
            style: { width: '100%' },
          }),
        ),
        h(
          Field,
          { id: 'ac-set-media-output', label: t('mediaOutputDir'), hint: t('mediaOutputDirHint') },
          h('input', {
            id: 'ac-set-media-output',
            className: 'ac-input ac-mono',
            value: form.mediaOutputDir,
            placeholder: defaults.mediaOutputDir || '',
            onChange: update('mediaOutputDir'),
            style: { width: '100%' },
          }),
        ),
        h(
          Field,
          { id: 'ac-set-media-aspect', label: t('mediaImageAspect') },
          h(
            'select',
            { id: 'ac-set-media-aspect', className: 'ac-select', value: form.mediaImageAspect, onChange: update('mediaImageAspect'), style: { width: '100%' } },
            ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '21:9', '3:2', '2:3'].map((ratio) => h('option', { key: ratio, value: ratio }, ratio)),
          ),
        ),
        h(
          Field,
          { id: 'ac-set-media-voice', label: t('mediaAudioVoice') },
          h('input', {
            id: 'ac-set-media-voice',
            className: 'ac-input ac-mono',
            value: form.mediaAudioVoice,
            onChange: update('mediaAudioVoice'),
            style: { width: '100%' },
          }),
        ),
        h(
          Field,
          { id: 'ac-set-media-duration', label: t('mediaVideoDuration') },
          h(
            'select',
            { id: 'ac-set-media-duration', className: 'ac-select', value: form.mediaVideoDuration, onChange: update('mediaVideoDuration'), style: { width: '100%' } },
            ['6', '10'].map((seconds) => h('option', { key: seconds, value: seconds }, seconds + ' s')),
          ),
        ),
        h(
          Field,
          { id: 'ac-set-media-resolution', label: t('mediaVideoResolution') },
          h(
            'select',
            { id: 'ac-set-media-resolution', className: 'ac-select', value: form.mediaVideoResolution, onChange: update('mediaVideoResolution'), style: { width: '100%' } },
            ['768P', '1080P', '720P'].map((value) => h('option', { key: value, value }, value)),
          ),
        ),
      ),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 } }, credentialHint, h('span', { className: 'ac-hint' }, t('mediaCredentialHint'))),
    ),
    h(
      'div',
      { className: 'ac-card' },
      h('div', { className: 'ac-group-title', style: { marginTop: 0 } }, t('settingsAboutSection')),
      h(
        'div',
        { className: 'ac-kv' },
        h('div', null, h('span', null, t('settingsPluginVersion')), h('strong', null, settings.pluginVersion || '—')),
        h('div', null, h('span', null, t('settingsProfile')), h('strong', null, settings.profile || '—')),
        h('div', null, h('span', null, t('settingsFile')), h('strong', { className: 'ac-mono', style: { overflowWrap: 'anywhere' } }, settings.file || '—')),
        h('div', null, h('span', null, t('settingsDataDir')), h('strong', { className: 'ac-mono', style: { overflowWrap: 'anywhere' } }, settings.dataDirectory || '—')),
        h('div', null, h('span', null, t('settingsSkillDir')), h('strong', { className: 'ac-mono', style: { overflowWrap: 'anywhere' } }, settings.skillDirectory || '—')),
      ),
    ),
    h(
      'div',
      { className: 'ac-settings-actions' },
      h(Btn, { variant: 'primary', icon: 'check', onClick: () => void save(), disabled: busy }, busy ? t('settingsSaving') : t('settingsSave')),
      h(Btn, { icon: 'refresh', onClick: reset, disabled: busy }, t('settingsReset')),
    ),
    h('p', { className: 'ac-hint', style: { marginTop: 10 } }, t('settingsEnvHint')),
  );
}
