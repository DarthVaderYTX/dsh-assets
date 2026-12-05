/* ── references tab ────────────────────────────────────────────────────
 * Browses the sampled Jimeng corpus: filters come from the dataset summary,
 * cards render a host-resized thumbnail, and the detail view reads meta.json
 * for prompts, parameters, author, and source.
 */
function ReferenceCard({ item, t, onOpen }) {
  const [failed, setFailed] = useState(false);
  return h(
    'button',
    { type: 'button', className: 'ac-ref', onClick: onOpen, title: item.prompt || item.id },
    h(
      'div',
      { className: 'ac-ref-thumb' },
      failed
        ? h(
            'span',
            { className: 'ac-ref-placeholder' },
            h(Glyph, { name: 'image', size: 18 }),
            h('span', null, t('refsMissingImage')),
          )
        : h('img', {
            src: api.imageUrl(item.id, true),
            alt: '',
            loading: 'lazy',
            onError: () => setFailed(true),
          }),
    ),
    h(
      'div',
      { className: 'ac-ref-body' },
      h('div', { className: 'ac-ref-prompt' }, item.prompt || '—'),
      item.author ? h('div', { className: 'ac-ref-author' }, t('refsAuthorPrefix') + ' · ' + item.author) : null,
      h(
        'div',
        { className: 'ac-ref-meta' },
        item.model ? h(Badge, { tone: 'brand' }, item.model) : null,
        item.ratio ? h(Badge, null, item.ratio) : null,
        item.scene ? h(Badge, null, item.scene.split('/').pop() || item.scene) : null,
      ),
    ),
  );
}

function ReferenceModal({ id, t, onClose, showToast }) {
  const [detail, setDetail] = useState(null);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    (async () => {
      try {
        const payload = await api.reference(id);
        if (!cancelled) {
          setDetail(payload);
          setPhase('ready');
        }
      } catch (failure) {
        if (!cancelled) {
          setError(failure instanceof Error ? failure.message : String(failure));
          setPhase('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, retry]);

  const copy = async (value) => {
    const ok = await copyText(value);
    showToast(ok ? t('toastCopied') : t('copyFailed'), ok ? 'success' : 'error');
  };

  const item = detail ? detail.item : null;
  const meta = detail ? detail.meta : null;
  const params = meta && meta.params && typeof meta.params === 'object' ? meta.params : {};
  const author = meta && meta.author && typeof meta.author === 'object' ? meta.author : null;
  const stats = meta && meta.stats && typeof meta.stats === 'object' ? meta.stats : null;
  const sourceUrl = (meta && meta.source_url) || (item && item.source) || '';

  /** One button copies every generation parameter as a stable, pasteable block. */
  const parameterText = () => {
    const lines = [];
    const model = meta && meta.model && typeof meta.model === 'object' ? meta.model : null;
    const modelName = (model && model.name) || item.model || '';
    const reqKey = model && model.req_key ? model.req_key : '';
    if (modelName) lines.push(t('refsModel') + ': ' + modelName + (reqKey ? ' (' + reqKey + ')' : ''));
    const ratio = params.ratio || item.ratio || '';
    const ratioCode = params.ratio_code === undefined ? '' : ' (code ' + params.ratio_code + ')';
    if (ratio || ratioCode) lines.push(t('refsRatio') + ': ' + (ratio + ratioCode).trim());
    const size = item.size || (params.width && params.height ? params.width + ' × ' + params.height : '');
    if (size) lines.push(t('refsSize') + ': ' + size);
    if (params.steps !== undefined) lines.push(t('refsSteps') + ': ' + params.steps);
    if (params.sample_strength !== undefined) lines.push(t('refsStrength') + ': ' + params.sample_strength);
    if (params.format) lines.push(t('refsFormat') + ': ' + params.format);
    if (params.seed !== undefined) lines.push(t('refsSeed') + ': ' + params.seed);
    const consumed = new Set(['ratio', 'ratio_code', 'width', 'height', 'steps', 'sample_strength', 'format', 'seed']);
    for (const [key, value] of Object.entries(params)) {
      if (consumed.has(key) || value === undefined || value === null || value === '') continue;
      lines.push(key + ': ' + (typeof value === 'object' ? JSON.stringify(value) : String(value)));
    }
    return lines.join('\n');
  };

  return h(
    Modal,
    {
      title: t('refsDetail'),
      subtitle: item ? item.id : id,
      onClose,
      closeLabel: t('close'),
      wide: true,
      footer: h(Btn, { variant: 'ghost', onClick: onClose }, t('close')),
    },
    phase === 'loading'
      ? h(Spinner, { label: t('loading') })
      : phase === 'error'
        ? h(
            'div',
            { className: 'ac-errorbox', style: { margin: '10px auto' }, role: 'alert' },
            h('p', null, error),
            h(Btn, { icon: 'refresh', onClick: () => setRetry(retry + 1) }, t('retry')),
          )
        : h(
            'div',
            { className: 'ac-refdetail' },
            h(
              'div',
              { className: 'ac-refdetail-media' },
              failed
                ? h(EmptyState, { icon: 'image', title: t('refsMissingImage') })
                : h('img', {
                    src: api.imageUrl(item.id),
                    alt: item.id,
                    onError: () => setFailed(true),
                  }),
              h(
                'div',
                { className: 'ac-promptblock' },
                h(
                  'div',
                  { className: 'ac-promptblock-head' },
                  h('strong', null, t('refsParams')),
                  h(
                    Btn,
                    { size: 'sm', variant: 'ghost', icon: 'copy', onClick: () => copy(parameterText()), title: t('refsCopyParams') },
                    t('refsCopyParams'),
                  ),
                ),
                h(
                  'div',
                  { className: 'ac-kv' },
                  h('div', null, h('span', null, t('refsModel')), h('strong', null, item.model || '—')),
                  h('div', null, h('span', null, t('refsRatio')), h('strong', null, params.ratio || item.ratio || '—')),
                  h('div', null, h('span', null, t('refsSize')), h('strong', null, item.size || '—')),
                  h('div', null, h('span', null, t('refsSteps')), h('strong', null, params.steps === undefined ? '—' : String(params.steps))),
                  h('div', null, h('span', null, t('refsStrength')), h('strong', null, params.sample_strength === undefined ? '—' : String(params.sample_strength))),
                ),
              ),
              meta && meta.local_image
                ? h('p', { className: 'ac-hint' }, t('refsLocal') + ': ' + meta.local_image.file + ' · ' + fmtBytes(meta.local_image.bytes))
                : null,
            ),
            h(
              'div',
              { className: 'ac-refdetail-copy' },
              h(
                'div',
                { className: 'ac-promptblock' },
                h(
                  'div',
                  { className: 'ac-promptblock-head' },
                  h('strong', null, t('refsPrompt')),
                  h(Btn, { size: 'sm', variant: 'ghost', icon: 'copy', onClick: () => copy(item.prompt) }, t('refsCopyPrompt')),
                ),
                h('p', null, item.prompt || '—'),
              ),
              meta && meta.reference_prompt
                ? h(
                    'div',
                    { className: 'ac-promptblock' },
                    h(
                      'div',
                      { className: 'ac-promptblock-head' },
                      h('strong', null, t('refsReferencePrompt')),
                      h(Btn, { size: 'sm', variant: 'ghost', icon: 'copy', onClick: () => copy(meta.reference_prompt) }, t('refsCopyReferencePrompt')),
                    ),
                    h('p', null, meta.reference_prompt),
                  )
                : null,
              h(
                'div',
                { className: 'ac-kv' },
                author ? h('div', null, h('span', null, t('refsAuthor')), h('strong', null, author.name || author.uid || '—')) : null,
                h('div', null, h('span', null, t('refsScene')), h('strong', null, item.scene || t('refsUnlabeled'))),
                h('div', null, h('span', null, t('refsCreatedAt')), h('strong', null, fmtDate(item.createdAt))),
                stats
                  ? h(
                      'div',
                      null,
                      h('span', null, t('refsStats')),
                      h('strong', null, '♥ ' + (stats.likes ?? 0) + ' · ★ ' + (stats.favorites ?? 0) + ' · ⚡ ' + (stats.uses ?? 0)),
                    )
                  : null,
                sourceUrl
                  ? h(
                      'div',
                      null,
                      h('span', null, t('refsSource')),
                      h('a', { href: sourceUrl, target: '_blank', rel: 'noreferrer', style: { color: 'inherit' } }, t('refsOpenSource'), ' ', h(Glyph, { name: 'external', size: 11 })),
                    )
                  : null,
              ),
              !meta ? h('p', { className: 'ac-hint' }, t('refsNoMeta')) : null,
            ),
          ),
  );
}

function ReferencesTab({ state, t, showToast, refreshToken }) {
  const [query, setQuery] = useState('');
  const [model, setModel] = useState('');
  const [ratio, setRatio] = useState('');
  const [scene, setScene] = useState('');
  const [limit, setLimit] = useState(PLUGIN_SETTINGS.referencePageSize || 18);
  const [result, setResult] = useState(null);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [detailId, setDetailId] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const payload = await api.references({ q: query, model, ratio, scene, limit });
        if (!cancelled) {
          setResult(payload);
          setPhase('ready');
          setError('');
          setBusy(false);
        }
      } catch (failure) {
        if (!cancelled) {
          setError(failure instanceof Error ? failure.message : String(failure));
          setPhase('error');
          setBusy(false);
        }
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, model, ratio, scene, limit, reloadToken, refreshToken]);

  const models = state.dataset.models || [];
  const ratios = state.dataset.ratios || [];
  const scenes = state.dataset.scenes || [];
  const datasetError = state.datasetError || '';

  return h(
    'div',
    { className: 'ac-pane' },
    h(
      'div',
      { className: 'ac-pagehead' },
      h(
        'div',
        null,
        h('span', { className: 'ac-kicker' }, t('tabsReferences')),
        h('h1', { className: 'ac-title' }, t('statReferences')),
        h('p', { className: 'ac-sub' }, state.dataset.total + ' ' + t('statReferences') + ' · ' + t('refsSub')),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: 6 } },
        h(Badge, null, 'Seedream'),
        h(Badge, null, 'Jimeng'),
      ),
    ),
    datasetError
      ? h(
          'div',
          { className: 'ac-form-error', role: 'alert', style: { marginBottom: 12 } },
          h(Glyph, { name: 'warning', size: 14 }),
          tr(t, 'refsDatasetError', { message: datasetError }),
        )
      : null,
    h(
      'div',
      { className: 'ac-toolbar' },
      h(
        'div',
        { className: 'ac-search' },
        h(Glyph, { name: 'search', size: 14 }),
        h('input', {
          className: 'ac-input',
          value: query,
          placeholder: t('refsSearch'),
          onChange: (event) => setQuery(event.target.value),
          'aria-label': t('refsSearch'),
        }),
      ),
      h(
        'select',
        { className: 'ac-select', value: model, onChange: (event) => setModel(event.target.value), 'aria-label': t('refsModel') },
        h('option', { value: '' }, t('refsAllModels')),
        models.map((entry) => h('option', { key: entry.name, value: entry.name }, entry.name + ' (' + entry.count + ')')),
      ),
      h(
        'select',
        { className: 'ac-select', value: ratio, onChange: (event) => setRatio(event.target.value), 'aria-label': t('refsRatio') },
        h('option', { value: '' }, t('refsAllRatios')),
        ratios.map((entry) => h('option', { key: entry.name, value: entry.name }, entry.name + ' (' + entry.count + ')')),
      ),
      h(
        'select',
        { className: 'ac-select', value: scene, onChange: (event) => setScene(event.target.value), 'aria-label': t('refsScene') },
        h('option', { value: '' }, t('refsAllScenes')),
        scenes.map((entry) =>
          h(
            'option',
            { key: entry.name || '__none__', value: entry.name || '__none__' },
            (entry.name || t('refsUnlabeled')) + ' (' + entry.count + ')',
          ),
        ),
      ),
      busy ? h('span', { className: 'ac-spinner', style: { marginLeft: 4 } }) : null,
      result ? h('span', { className: 'ac-toolbar-count' }, tr(t, 'refsCount', { n: result.total })) : null,
    ),
    error
      ? h(
          'div',
          { className: 'ac-form-error', role: 'alert', style: { marginBottom: 12 } },
          h(Glyph, { name: 'warning', size: 14 }),
          error,
          h(Btn, { size: 'sm', variant: 'ghost', icon: 'refresh', onClick: () => setReloadToken(reloadToken + 1) }, t('retry')),
        )
      : null,
    !result && phase === 'loading'
      ? h(Spinner, { label: t('loading') })
      : result && result.items.length === 0
        ? h(EmptyState, { icon: 'image', title: t('refsEmpty'), hint: t('refsEmptyHint') })
        : h(
            'div',
            null,
            h(
              'div',
              { className: 'ac-ref-grid' },
              (result ? result.items : []).map((item) => h(ReferenceCard, { key: item.id, item, t, onOpen: () => setDetailId(item.id) })),
            ),
            result && result.total > result.items.length
              ? h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'center', marginTop: 16 } },
                  h(Btn, { icon: 'chevron', onClick: () => setLimit(limit + 24) }, tr(t, 'refsLoadMore', { shown: result.items.length, total: result.total })),
                )
              : null,
          ),
    detailId
      ? h(ReferenceModal, {
          id: detailId,
          t,
          showToast,
          onClose: () => setDetailId(''),
        })
      : null,
  );
}
