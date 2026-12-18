/* ── engine settings ───────────────────────────────────────────────────
 * Configures the DSH breakdown model, MiniMax base URL, API key (write-only,
 * stored in DSH credentials), image/video models and generation parameters.
 * Never echoes or persists the key in the browser.
 */
const AVS_IMAGE_MODEL_HINTS = ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'];
const AVS_VIDEO_MODEL_HINTS = ['MiniMax-H3', 'MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3-Max'];
const AVS_BASE_URLS = [
  { url: 'https://api.minimax.cn', labelKey: 'baseUrlChina' },
  { url: 'https://api.minimax.io', labelKey: 'baseUrlIntl' },
];

function engineFormFromState(engineState) {
  const settings = engineState && engineState.settings ? engineState.settings : {};
  const engine = settings.engine || {};
  const model = settings.model || {};
  return {
    model: model.provider && model.model ? model.provider + '::' + model.model : '',
    baseUrl: engine.baseUrl || 'https://api.minimax.cn',
    imageModel: engine.imageModel || 'MiniMax-H3-Image',
    imageArea: engine.imageArea || '2K',
    videoModel: engine.videoModel || 'MiniMax-H3',
    videoResolution: engine.videoResolution || '768P',
    videoDurationSec: String(engine.videoDurationSec !== undefined ? engine.videoDurationSec : 6),
    videoGenerateAudio: Boolean(engine.videoGenerateAudio),
  };
}

function credentialSourceLabel(t, source) {
  switch (source) {
    case 'file':
      return t('keySourceFile');
    case 'env':
      return t('keySourceEnv');
    case 'process':
      return t('keySourceEnv');
    default:
      return source ? String(source) : t('keySourceUnknown');
  }
}

function EngineTab({ t, showToast }) {
  const [state, setState] = useState(null);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [form, setForm] = useState(() => engineFormFromState(null));
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setPhase('loading');
    setError('');
    try {
      const next = await api.engine();
      if (seq !== loadSeqRef.current || !mountedRef.current) return;
      setState(next);
      setForm(engineFormFromState(next));
      setApiKey('');
      setSaveError('');
      setPhase('ready');
    } catch (failure) {
      if (seq !== loadSeqRef.current || !mountedRef.current) return;
      setError(formatApiError(failure));
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
    };
  }, [load]);

  const update = (key) => (event) => setForm((previous) => Object.assign({}, previous, { [key]: event.target.value }));

  const applyField = (key, value) => setForm((previous) => Object.assign({}, previous, { [key]: value }));

  const save = async () => {
    if (saving || phase !== 'ready') return;
    setSaveError('');
    const baseUrl = form.baseUrl.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s/]+(?:\/[^\s]*)?$/i.test(baseUrl)) {
      setSaveError(t('engineBaseUrlInvalid'));
      return;
    }
    const imageModel = form.imageModel.trim();
    const videoModel = form.videoModel.trim();
    if (!imageModel || !videoModel) {
      setSaveError(t('engineModelRequired'));
      return;
    }
    const duration = Math.round(Number(form.videoDurationSec));
    if (!Number.isFinite(duration) || duration < 4 || duration > 15) {
      setSaveError(t('engineDurationInvalid'));
      return;
    }
    const parts = form.model ? form.model.split('::') : ['', ''];
    const payload = {
      model: form.model ? { provider: parts[0] || '', model: parts[1] || '' } : { provider: '', model: '' },
      engine: {
        baseUrl,
        imageModel,
        imageArea: form.imageArea,
        videoModel,
        videoResolution: form.videoResolution,
        videoDurationSec: duration,
        videoGenerateAudio: Boolean(form.videoGenerateAudio),
      },
    };
    const key = apiKey.trim();
    if (key) payload.apiKey = key;
    setSaving(true);
    try {
      const next = await api.saveEngine(payload);
      if (!mountedRef.current) return;
      setState(next);
      setForm(engineFormFromState(next));
      setApiKey('');
      setSaveError('');
      showToast(t('engineSavedToast'));
    } catch (failure) {
      if (mountedRef.current) setSaveError(formatApiError(failure));
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const removeKey = async () => {
    if (removing) return;
    setRemoving(true);
    setSaveError('');
    try {
      const next = await api.saveEngine({ removeApiKey: true });
      if (!mountedRef.current) return;
      setState(next);
      setForm(engineFormFromState(next));
      setApiKey('');
      setConfirmRemove(false);
      showToast(t('keyRemovedToast'));
    } catch (failure) {
      if (mountedRef.current) {
        setSaveError(formatApiError(failure));
        setConfirmRemove(false);
      }
    } finally {
      if (mountedRef.current) setRemoving(false);
    }
  };

  if (phase === 'loading' && !state) {
    return h('div', { className: 'avs-pane' }, h(Spinner, { label: t('engineLoading') }));
  }
  if (phase === 'error' && !state) {
    return h(
      'div',
      { className: 'avs-pane' },
      h(
        'div',
        { className: 'avs-errorbox', role: 'alert' },
        h('h2', null, t('loadFailed')),
        h('p', null, error),
        h(Btn, { variant: 'primary', icon: 'refresh', onClick: () => void load() }, t('retry')),
      ),
    );
  }
  if (!state) {
    return h('div', { className: 'avs-pane' }, h(Spinner, { label: t('engineLoading') }));
  }

  const settings = state.settings || {};
  const llm = state.llm || {};
  const providers = Array.isArray(llm.providers) ? llm.providers : [];
  const models = Array.isArray(llm.models) ? llm.models : [];
  const credential = state.credential || {};
  const capabilities = state.capabilities || {};
  const capsImage = capabilities.image || {};
  const capsVideo = capabilities.video || {};
  const keyWritable = credential.writable !== false;
  const configured = Boolean(credential.configured);
  const providerName = (providerId) => {
    const found = providers.find((entry) => entry.id === providerId);
    return found && found.name ? found.name : providerId;
  };
  const selectionLabel = (selection) => {
    if (!selection || !selection.provider || !selection.model) return t('none');
    return providerName(selection.provider) + ' / ' + selection.model;
  };
  const knownModels = new Set(models.map((entry) => entry.provider + '::' + entry.id));
  const modelOptions = [h('option', { key: '', value: '' }, t('modelUseDefault'))];
  const grouped = new Map();
  for (const model of models) {
    if (!grouped.has(model.provider)) grouped.set(model.provider, []);
    grouped.get(model.provider).push(model);
  }
  for (const provider of providers) {
    const entries = grouped.get(provider.id) || [];
    if (!entries.length) continue;
    modelOptions.push(
      h(
        'optgroup',
        { key: provider.id, label: provider.name || provider.id },
        entries.map((model) => {
          const value = provider.id + '::' + model.id;
          const label = model.name && model.name !== model.id ? model.name + ' (' + model.id + ')' : model.id;
          return h('option', { key: value, value }, label);
        }),
      ),
    );
  }
  if (form.model && !knownModels.has(form.model)) {
    modelOptions.push(h('option', { key: form.model, value: form.model }, form.model.replace('::', ' / ') + ' (' + t('modelUnavailable') + ')'));
  }
  const baseline = engineFormFromState(state);
  const formDirty = JSON.stringify(form) !== JSON.stringify(baseline) || apiKey.trim().length > 0;
  const legacyImage = form.imageModel.trim() && !/^MiniMax-H3-Image/i.test(form.imageModel.trim());
  const legacyVideo = form.videoModel.trim() && !/^MiniMax-H3/i.test(form.videoModel.trim());
  const durationOptions = [];
  for (let seconds = 4; seconds <= 15; seconds += 1) durationOptions.push(String(seconds));
  if (form.videoDurationSec && durationOptions.indexOf(String(form.videoDurationSec)) === -1) durationOptions.push(String(form.videoDurationSec));

  return h(
    'div',
    { className: 'avs-pane avs-engine-pane' },
    h(
      'div',
      { className: 'avs-pagehead' },
      h(
        'div',
        null,
        h('span', { className: 'avs-kicker' }, t('tabsEngine')),
        h('h1', { className: 'avs-title' }, t('engineTitle')),
        h('p', { className: 'avs-sub' }, t('engineSubtitle')),
      ),
      h('div', { className: 'avs-pagehead-actions' }, h(Btn, { icon: 'refresh', onClick: () => void load(), disabled: phase === 'loading' }, t('refresh'))),
    ),
    phase === 'error' && error
      ? h(
          'div',
          { className: 'avs-form-error', role: 'alert' },
          h(Glyph, { name: 'warning', size: 14 }),
          h('div', null, h('strong', null, t('engineLoadFailedTitle')), h('p', null, error)),
          h(Btn, { size: 'sm', icon: 'refresh', onClick: () => void load() }, t('retry')),
        )
      : null,
    h(
      'div',
      { className: 'avs-warningbox avs-engine-notice', role: 'note' },
      h('strong', null, t('engine402Title')),
      h('p', { className: 'avs-hint' }, t('engine402Hint')),
    ),
    h(
      'div',
      { className: 'avs-card' },
      h('div', { className: 'avs-card-head' }, h('div', null, h('h3', null, t('engineModelCardTitle')), h('p', { className: 'avs-hint' }, t('engineModelCardHint')))),
      h(
        Field,
        {
          id: 'avs-engine-model',
          label: t('breakdownModelLabel'),
          hint: !models.length ? t('noModelsAvailable') : t('breakdownModelHint'),
        },
        h('select', { id: 'avs-engine-model', className: 'avs-select avs-select-wide', value: form.model, onChange: update('model'), disabled: saving }, modelOptions),
      ),
      h(
        'div',
        { className: 'avs-kv avs-engine-kv' },
        h('div', null, h('span', null, t('defaultModelLabel')), h('strong', null, selectionLabel(llm.defaultSelection))),
        h('div', null, h('span', null, t('effectiveModelLabel')), h('strong', null, selectionLabel(llm.effective))),
      ),
      h('p', { className: 'avs-hint' }, t('breakdownModelNote')),
    ),
    h(
      'div',
      { className: 'avs-card' },
      h('div', { className: 'avs-card-head' }, h('div', null, h('h3', null, t('engineMinimaxCardTitle')), h('p', { className: 'avs-hint' }, t('engineMinimaxCardHint')))),
      h(
        Field,
        { id: 'avs-engine-base', label: t('baseUrlLabel'), hint: t('baseUrlHint') },
        h('input', {
          id: 'avs-engine-base',
          className: 'avs-input avs-mono',
          value: form.baseUrl,
          spellCheck: false,
          autoComplete: 'off',
          placeholder: 'https://api.minimax.cn',
          onChange: update('baseUrl'),
          disabled: saving,
        }),
      ),
      h(
        'div',
        { className: 'avs-quickrow' },
        h('span', { className: 'avs-hint' }, t('baseUrlQuickLabel')),
        AVS_BASE_URLS.map((entry) =>
          h(
            Btn,
            {
              key: entry.url,
              size: 'sm',
              icon: 'check',
              disabled: saving,
              onClick: () => applyField('baseUrl', entry.url),
            },
            t(entry.labelKey),
          ),
        ),
        h('code', { className: 'avs-quickcode' }, form.baseUrl || '—'),
      ),
      h(
        'div',
        { className: 'avs-keybox' },
        h(
          'div',
          { className: 'avs-keybox-head' },
          h('span', { className: 'avs-field-label' }, t('apiKeyLabel')),
          h(Badge, { tone: configured ? 'success' : 'warn', icon: configured ? 'check' : 'warning' }, configured ? t('keyConfigured') : t('keyMissing')),
          configured && credential.masked ? h('code', { className: 'avs-mono', title: t('apiKeyMaskedTitle') }, credential.masked) : null,
          configured ? h('span', { className: 'avs-hint' }, tr(t, 'keySourceLabel', { source: credentialSourceLabel(t, credential.source) })) : null,
          credential.ref ? h('span', { className: 'avs-hint' }, 'ref ' + credential.ref) : null,
        ),
        h(
          'div',
          { className: 'avs-keyrow' },
          h('input', {
            id: 'avs-engine-apikey',
            className: 'avs-input avs-mono',
            type: 'password',
            value: apiKey,
            autoComplete: 'new-password',
            spellCheck: false,
            placeholder: configured ? t('apiKeyPlaceholderUpdate') : t('apiKeyPlaceholderNew'),
            'aria-label': t('apiKeyInputLabel'),
            disabled: !keyWritable || saving || removing,
            onChange: (event) => setApiKey(event.target.value),
          }),
          h(
            Btn,
            {
              icon: 'key',
              onClick: () => setConfirmRemove(true),
              disabled: !configured || !keyWritable || saving || removing,
              title: !configured ? t('keyRemoveUnavailable') : !keyWritable ? t('keyNotWritable') : t('keyRemoveHint'),
            },
            t('removeKeyButton'),
          ),
        ),
        !keyWritable ? h('p', { className: 'avs-hint avs-field-error' }, t('keyNotWritable')) : null,
        configured ? null : h('p', { className: 'avs-hint' }, t('keyMissingHint')),
        h('p', { className: 'avs-hint' }, t('apiKeyNote')),
      ),
      h(
        'div',
        { className: 'avs-form-grid' },
        h(
          Field,
          { id: 'avs-engine-image-model', label: t('imageModelLabel'), hint: tr(t, 'modelHints', { list: AVS_IMAGE_MODEL_HINTS.join(' / ') }), error: legacyImage ? t('legacyImageHint') : '' },
          h(
            'div',
            { className: 'avs-input-with-hints' },
            h('input', {
              id: 'avs-engine-image-model',
              className: 'avs-input avs-mono',
              value: form.imageModel,
              list: 'avs-image-model-hints',
              spellCheck: false,
              autoComplete: 'off',
              onChange: update('imageModel'),
              disabled: saving,
            }),
            h(
              'div',
              { className: 'avs-suggestchips' },
              AVS_IMAGE_MODEL_HINTS.map((name) =>
                h('button', { key: name, type: 'button', className: 'avs-suggestchip' + (form.imageModel === name ? ' is-active' : ''), disabled: saving, onClick: () => applyField('imageModel', name) }, name),
              ),
            ),
            h('datalist', { id: 'avs-image-model-hints' }, AVS_IMAGE_MODEL_HINTS.map((name) => h('option', { key: name, value: name }))),
          ),
        ),
        h(
          Field,
          { id: 'avs-engine-image-area', label: t('imageAreaLabel'), hint: t('imageAreaHint') },
          h(
            'select',
            { id: 'avs-engine-image-area', className: 'avs-select', value: form.imageArea, onChange: update('imageArea'), disabled: saving },
            ['1K', '2K', '4K'].map((area) => h('option', { key: area, value: area }, area)),
          ),
        ),
        h(
          Field,
          { id: 'avs-engine-video-model', label: t('videoModelLabel'), hint: tr(t, 'modelHints', { list: AVS_VIDEO_MODEL_HINTS.join(' / ') }), error: legacyVideo ? t('legacyVideoHint') : '' },
          h(
            'div',
            { className: 'avs-input-with-hints' },
            h('input', {
              id: 'avs-engine-video-model',
              className: 'avs-input avs-mono',
              value: form.videoModel,
              list: 'avs-video-model-hints',
              spellCheck: false,
              autoComplete: 'off',
              onChange: update('videoModel'),
              disabled: saving,
            }),
            h(
              'div',
              { className: 'avs-suggestchips' },
              AVS_VIDEO_MODEL_HINTS.map((name) =>
                h('button', { key: name, type: 'button', className: 'avs-suggestchip' + (form.videoModel === name ? ' is-active' : ''), disabled: saving, onClick: () => applyField('videoModel', name) }, name),
              ),
            ),
            h('datalist', { id: 'avs-video-model-hints' }, AVS_VIDEO_MODEL_HINTS.map((name) => h('option', { key: name, value: name }))),
          ),
        ),
        h(
          Field,
          { id: 'avs-engine-video-res', label: t('videoResolutionLabel'), hint: t('videoResolutionHint') },
          h(
            'select',
            { id: 'avs-engine-video-res', className: 'avs-select', value: form.videoResolution, onChange: update('videoResolution'), disabled: saving },
            ['480P', '768P', '2K', '1080P'].map((resolution) => h('option', { key: resolution, value: resolution }, resolution)),
          ),
        ),
        h(
          Field,
          { id: 'avs-engine-duration', label: t('engineDurationLabel'), hint: t('engineDurationHint') },
          h(
            'select',
            { id: 'avs-engine-duration', className: 'avs-select', value: String(form.videoDurationSec), onChange: update('videoDurationSec'), disabled: saving },
            durationOptions.map((seconds) => h('option', { key: seconds, value: seconds }, seconds + ' s')),
          ),
        ),
      ),
      h(
        'div',
        { className: 'avs-switch-field' },
        h(Switch, {
          checked: Boolean(form.videoGenerateAudio),
          onChange: (next) => applyField('videoGenerateAudio', next),
          disabled: saving,
          label: t('nativeAudioLabel'),
          title: t('nativeAudioLabel'),
        }),
        h('p', { className: 'avs-hint' }, t('nativeAudioHint')),
      ),
      h('p', { className: 'avs-hint' }, t('legacyModelsNote')),
      saveError ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), h('div', null, h('strong', null, t('engineSaveFailedTitle')), h('p', null, saveError))) : null,
      h(
        'div',
        { className: 'avs-engine-actions' },
        h(
          Btn,
          { variant: 'primary', icon: 'check', onClick: () => void save(), disabled: saving || phase === 'loading' },
          saving ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          saving ? t('savingConfig') : t('saveConfig'),
        ),
        formDirty ? h('span', { className: 'avs-hint' }, t('engineUnsavedHint')) : h('span', { className: 'avs-hint' }, t('engineSavedHint')),
        h('span', { className: 'avs-hint' }, t('engineSaveNote')),
      ),
    ),
    h(
      'div',
      { className: 'avs-card' },
      h(
        'div',
        { className: 'avs-card-head' },
        h('div', null, h('h3', null, t('capabilitiesTitle')), h('p', { className: 'avs-hint' }, t('capabilitiesHint'))),
        h(Badge, { tone: 'idle' }, tr(t, 'capabilitiesModels', { image: settings.engine && settings.engine.imageModel ? settings.engine.imageModel : '—', video: settings.engine && settings.engine.videoModel ? settings.engine.videoModel : '—' })),
      ),
      h(
        'div',
        { className: 'avs-cap-grid' },
        h(
          'div',
          { className: 'avs-cap-card' },
          h('div', { className: 'avs-cap-title' }, h(Glyph, { name: 'image', size: 14 }), t('capImageTitle')),
          h(
            'div',
            { className: 'avs-kv avs-kv-single' },
            h('div', null, h('span', null, t('capImageRefs')), h('strong', null, h(Badge, { tone: capsImage.referenceImages ? 'success' : 'idle', icon: capsImage.referenceImages ? 'check' : 'close' }, capsImage.referenceImages ? t('supported') : t('unsupported')))),
            h('div', null, h('span', null, t('capImageAreas')), h('strong', null, Array.isArray(capsImage.areas) && capsImage.areas.length ? capsImage.areas.join(' / ') : '—')),
          ),
        ),
        h(
          'div',
          { className: 'avs-cap-card' },
          h('div', { className: 'avs-cap-title' }, h(Glyph, { name: 'film', size: 14 }), t('capVideoTitle')),
          h(
            'div',
            { className: 'avs-kv avs-kv-single' },
            h('div', null, h('span', null, t('capVideoRefs')), h('strong', null, h(Badge, { tone: capsVideo.referenceImages ? 'success' : 'idle', icon: capsVideo.referenceImages ? 'check' : 'close' }, capsVideo.referenceImages ? t('supported') : t('unsupported')))),
            h('div', null, h('span', null, t('capFirstFrame')), h('strong', null, h(Badge, { tone: capsVideo.firstFrame ? 'success' : 'idle', icon: capsVideo.firstFrame ? 'check' : 'close' }, capsVideo.firstFrame ? t('supported') : t('unsupported')))),
            h('div', null, h('span', null, t('capNativeAudio')), h('strong', null, h(Badge, { tone: capsVideo.nativeAudio ? 'success' : 'idle', icon: capsVideo.nativeAudio ? 'check' : 'close' }, capsVideo.nativeAudio ? t('supported') : t('unsupported')))),
            h('div', null, h('span', null, t('capDurationRange')), h('strong', null, Number.isFinite(capsVideo.minDuration) && Number.isFinite(capsVideo.maxDuration) ? capsVideo.minDuration + '–' + capsVideo.maxDuration + ' s' : '—')),
            h('div', null, h('span', null, t('capAllowedDurations')), h('strong', null, Array.isArray(capsVideo.allowedDurations) && capsVideo.allowedDurations.length ? capsVideo.allowedDurations.join(', ') + ' s' : '—')),
            h('div', null, h('span', null, t('capResolutions')), h('strong', null, Array.isArray(capsVideo.resolutions) && capsVideo.resolutions.length ? capsVideo.resolutions.join(' / ') : '—')),
          ),
        ),
        h(
          'div',
          { className: 'avs-cap-card' },
          h('div', { className: 'avs-cap-title' }, h(Glyph, { name: 'layers', size: 14 }), t('capAspectTitle')),
          h(
            'div',
            { className: 'avs-kv avs-kv-single' },
            h('div', null, h('span', null, t('capAspectRatios')), h('strong', null, Array.isArray(capabilities.aspectRatios) && capabilities.aspectRatios.length ? capabilities.aspectRatios.join(' / ') : '—')),
            h('div', null, h('span', null, t('capNativeAudioNoteLabel')), h('strong', null, t('capNativeAudioNote'))),
          ),
        ),
      ),
      h('p', { className: 'avs-hint' }, t('capabilitiesSaveHint')),
    ),
    h(
      'div',
      { className: 'avs-card' },
      h('div', { className: 'avs-card-head' }, h('div', null, h('h3', null, t('engineAboutTitle')), h('p', { className: 'avs-hint' }, t('engineAboutHint')))),
      h(
        'div',
        { className: 'avs-kv' },
        h('div', null, h('span', null, t('workspaceLabel')), h('strong', { className: 'avs-mono avs-break', title: state.workspace || '' }, state.workspace || '—')),
        h('div', null, h('span', null, t('pluginVersionLabel')), h('strong', null, state.version || '—')),
        h('div', null, h('span', null, t('credentialRefLabel')), h('strong', { className: 'avs-mono' }, credential.ref || 'MINIMAX_API_KEY')),
        h('div', null, h('span', null, t('engineProviderLabel')), h('strong', null, (settings.engine && settings.engine.provider) || 'minimax')),
      ),
    ),
    confirmRemove
      ? h(ConfirmDialog, {
          title: t('removeKeyTitle'),
          danger: true,
          busy: removing,
          error: '',
          confirmLabel: removing ? t('removingKey') : t('removeKeyConfirm'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => {
            if (!removing) setConfirmRemove(false);
          },
          onConfirm: () => void removeKey(),
          message: [h('p', { key: 'a' }, t('removeKeyMessage')), h('p', { key: 'b', className: 'avs-hint' }, t('removeKeyHint'))],
        })
      : null,
  );
}
