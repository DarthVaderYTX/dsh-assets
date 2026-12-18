/* ── asset library ─────────────────────────────────────────────────────
 * Shared digital asset library: search/filter/list, create, and the full asset
 * editor (text fields, facets, tags, status, reference media, usage, delete).
 */
function assetKindGlyph(kind) {
  if (kind === 'scene') return 'image';
  if (kind === 'prop') return 'layers';
  if (kind === 'style') return 'spark';
  if (kind === 'other') return 'doc';
  return 'untitled';
}

function normalizeAsset(asset) {
  const source = asset && typeof asset === 'object' ? asset : {};
  return Object.assign(
    {
      id: '',
      kind: 'other',
      name: '',
      aliases: [],
      summary: '',
      description: '',
      facets: [],
      media: [],
      tags: [],
      status: 'ready',
      revision: 1,
      usage: [],
      createdAt: '',
      updatedAt: '',
    },
    source,
    {
      aliases: Array.isArray(source.aliases) ? source.aliases : [],
      facets: Array.isArray(source.facets) ? source.facets : [],
      media: Array.isArray(source.media) ? source.media : [],
      tags: Array.isArray(source.tags) ? source.tags : [],
      usage: Array.isArray(source.usage) ? source.usage : [],
    },
  );
}

function splitTagList(text) {
  return String(text || '')
    .split(/[,，、\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function makeAssetDraft(asset) {
  return {
    name: asset.name || '',
    aliases: (asset.aliases || []).join(', '),
    summary: asset.summary || '',
    description: asset.description || '',
    facets: (asset.facets || []).map((facet, index) => ({
      key: facet.key || 'facet_' + index,
      label: facet.label || '',
      value: facet.value || '',
    })),
    tags: (asset.tags || []).join(', '),
    status: asset.status || 'ready',
  };
}

function assetSaveLabel(t, key) {
  switch (key) {
    case 'saving':
      return t('saveSaving');
    case 'error':
      return t('saveFailed');
    case 'dirty':
      return t('assetUnsaved');
    default:
      return t('saveSaved');
  }
}

function AssetCard({ t, asset, onOpen }) {
  const cover = assetCover(asset);
  const refs = assetRefCount(asset);
  return h(
    'button',
    {
      type: 'button',
      className: 'avs-asset-card',
      onClick: () => onOpen(asset.id),
      'aria-label': tr(t, 'assetOpenLabel', { name: asset.name || t('unknownAsset') }),
    },
    h(
      'span',
      { className: 'avs-asset-cover' },
      cover
        ? h('img', {
            src: cover.url,
            alt: '',
            loading: 'lazy',
            onError: (event) => {
              event.currentTarget.style.display = 'none';
            },
          })
        : null,
      h('span', { className: 'avs-asset-cover-fallback' }, h(Glyph, { name: assetKindGlyph(asset.kind), size: 26 })),
      h(
        'span',
        { className: 'avs-asset-cover-badges' },
        h(Badge, { tone: 'idle' }, assetKindLabel(t, asset.kind)),
        asset.status && asset.status !== 'ready' ? h(Badge, { tone: asset.status === 'archived' ? 'idle' : 'warn' }, assetStatusLabel(t, asset.status)) : null,
      ),
    ),
    h(
      'span',
      { className: 'avs-asset-body' },
      h('span', { className: 'avs-asset-name', title: asset.name || '' }, asset.name || t('unknownAsset')),
      h('span', { className: 'avs-asset-summary' }, asset.summary || asset.description || t('assetNoSummary')),
      h(
        'span',
        { className: 'avs-asset-meta' },
        h('span', null, h(Glyph, { name: 'film', size: 11 }), tr(t, 'assetRefs', { n: refs })),
        h('span', { className: 'avs-asset-updated' }, fmtDateTime(asset.updatedAt)),
      ),
    ),
  );
}

function AssetRow({ t, asset, onOpen }) {
  const refs = assetRefCount(asset);
  return h(
    'button',
    {
      type: 'button',
      className: 'avs-asset-row',
      onClick: () => onOpen(asset.id),
      'aria-label': tr(t, 'assetOpenLabel', { name: asset.name || t('unknownAsset') }),
    },
    h(AssetThumb, { asset, size: 'sm' }),
    h(
      'span',
      { className: 'avs-asset-row-copy' },
      h('strong', null, asset.name || t('unknownAsset')),
      h('span', { className: 'avs-hint' }, asset.summary || asset.description || t('assetNoSummary')),
    ),
    h('span', { className: 'avs-asset-row-cell' }, h(Badge, { tone: 'idle' }, assetKindLabel(t, asset.kind))),
    asset.status && asset.status !== 'ready'
      ? h('span', { className: 'avs-asset-row-cell' }, h(Badge, { tone: asset.status === 'archived' ? 'idle' : 'warn' }, assetStatusLabel(t, asset.status)))
      : h('span', { className: 'avs-asset-row-cell' }, h('span', { className: 'avs-hint' }, assetStatusLabel(t, asset.status || 'ready'))),
    h('span', { className: 'avs-asset-row-cell' }, tr(t, 'assetRefs', { n: refs })),
    h('span', { className: 'avs-asset-row-cell avs-asset-row-time' }, fmtDateTime(asset.updatedAt)),
  );
}

function CreateAssetModal({ t, initialKind, onClose, onCreated }) {
  const [kind, setKind] = useState(AVS_ASSET_KINDS.indexOf(initialKind) !== -1 ? initialKind : 'character');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.createAsset({ kind, name: trimmed, status: 'ready' });
      const asset = result && result.asset ? result.asset : result;
      if (!asset || !asset.id) throw new Error(t('assetCreateFailed'));
      onCreated(normalizeAsset(asset));
    } catch (failure) {
      setError(formatApiError(failure));
      setBusy(false);
    }
  };

  return h(
    Modal,
    {
      title: t('newAssetTitle'),
      subtitle: t('newAssetSubtitle'),
      closeLabel: t('close'),
      onClose,
      onRequestClose: busy ? () => {} : onClose,
      footer: [
        h(Btn, { key: 'cancel', onClick: onClose, disabled: busy }, t('cancel')),
        h(
          Btn,
          { key: 'create', variant: 'primary', icon: 'plus', onClick: () => void submit(), disabled: busy || !name.trim() },
          busy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          busy ? t('creating') : t('createAssetButton'),
        ),
      ],
    },
    error ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), error) : null,
    h(
      Field,
      { id: 'avs-new-asset-kind', label: t('assetKind'), hint: t('assetKindImmutableHint') },
      h(
        'div',
        { className: 'avs-kindpicker', role: 'radiogroup', 'aria-label': t('assetKind') },
        AVS_ASSET_KINDS.map((entry) =>
          h(
            'button',
            {
              key: entry,
              type: 'button',
              role: 'radio',
              'aria-checked': kind === entry ? 'true' : 'false',
              className: 'avs-kindpick' + (kind === entry ? ' is-active' : ''),
              onClick: () => setKind(entry),
            },
            h(Glyph, { name: assetKindGlyph(entry), size: 15 }),
            assetKindLabel(t, entry),
          ),
        ),
      ),
    ),
    h(
      Field,
      { id: 'avs-new-asset-name', label: t('assetName'), required: true, hint: t('assetNameHint') },
      h('input', {
        id: 'avs-new-asset-name',
        className: 'avs-input',
        value: name,
        maxLength: 120,
        placeholder: t('assetNamePlaceholder'),
        'data-autofocus': 'true',
        onChange: (event) => setName(event.target.value),
        onKeyDown: (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void submit();
          }
        },
      }),
    ),
    h('p', { className: 'avs-hint' }, t('newAssetAfterCreateHint')),
  );
}

function MediaItem({ t, media, expanded, onToggleExpand, onUpdate, onSetPrimary, onDelete, deleteBusy, busy }) {
  const [role, setRole] = useState(media.role || '');
  const [caption, setCaption] = useState(media.caption || '');
  const [metaBusy, setMetaBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setRole(media.role || '');
    setCaption(media.caption || '');
  }, [media.role, media.caption]);

  const metaDirty = role !== (media.role || '') || caption !== (media.caption || '');
  const isImage = media.kind === 'image';

  const saveMeta = async () => {
    if (!metaDirty || metaBusy) return;
    setMetaBusy(true);
    await onUpdate(media.id, { role: role.trim(), caption: caption.trim() });
    setMetaBusy(false);
  };

  return h(
    'div',
    { className: 'avs-media-item' + (isImage ? ' is-image' : ' is-audio') },
    h(
      'div',
      { className: 'avs-media-head' },
      isImage
        ? h(
            'button',
            {
              type: 'button',
              className: 'avs-media-thumb',
              title: expanded ? t('collapseImage') : t('expandImage'),
              'aria-expanded': expanded ? 'true' : 'false',
              onClick: onToggleExpand,
            },
            media.url
              ? h('img', {
                  src: media.url,
                  alt: media.caption || media.role || media.originalName || t('mediaImage'),
                  loading: 'lazy',
                  onError: (event) => {
                    event.currentTarget.style.display = 'none';
                  },
                })
              : h(Glyph, { name: 'image', size: 18 }),
          )
        : h('span', { className: 'avs-media-thumb is-audio' }, h(Glyph, { name: 'audio', size: 18 })),
      h(
        'div',
        { className: 'avs-media-copy' },
        h(
          'div',
          { className: 'avs-media-title' },
          h('strong', null, media.originalName || media.file || media.id),
          isImage ? null : h(Badge, { tone: 'idle', icon: 'audio' }, t('mediaAudio')),
          media.primary ? h(Badge, { tone: 'brand', icon: 'star' }, t('primaryReference')) : null,
        ),
        h(
          'div',
          { className: 'avs-media-meta' },
          h('span', null, fmtBytes(media.bytes)),
          media.createdAt ? h('span', null, fmtDateTime(media.createdAt)) : null,
          isImage ? null : h('span', null, t('audioPreviewHint')),
        ),
        isImage
          ? null
          : media.url
            ? h('audio', { className: 'avs-media-audio', controls: true, preload: 'none', src: media.url })
            : h('span', { className: 'avs-hint' }, t('mediaNoUrl')),
      ),
      h(
        'div',
        { className: 'avs-media-actions' },
        h(
          Btn,
          { size: 'sm', variant: 'ghost', icon: 'star', onClick: () => onSetPrimary(media, !media.primary), disabled: busy || deleteBusy },
          media.primary ? t('unsetPrimary') : t('setPrimary'),
        ),
        confirmDelete
          ? [
              h(Btn, { key: 'ok', size: 'sm', variant: 'danger', icon: 'trash', onClick: () => onDelete(media.id), disabled: deleteBusy }, deleteBusy ? t('deleting') : t('confirmDeleteMedia')),
              h(Btn, { key: 'cancel', size: 'sm', variant: 'ghost', onClick: () => setConfirmDelete(false), disabled: deleteBusy }, t('cancel')),
            ]
          : h(Btn, { size: 'sm', variant: 'ghost', icon: 'trash', onClick: () => setConfirmDelete(true), disabled: busy || deleteBusy }, t('deleteMedia')),
      ),
    ),
    expanded && isImage && media.url
      ? h('button', { type: 'button', className: 'avs-media-fullwrap', title: t('collapseImage'), onClick: onToggleExpand }, h('img', { className: 'avs-media-full', src: media.url, alt: media.caption || media.originalName || t('mediaImage') }))
      : null,
    h(
      'div',
      { className: 'avs-media-fields' },
      h(
        'label',
        { className: 'avs-media-field' },
        h('span', null, t('mediaRole')),
        h('input', {
          className: 'avs-input',
          value: role,
          maxLength: 200,
          placeholder: t('mediaRolePlaceholder'),
          onChange: (event) => setRole(event.target.value),
          disabled: busy,
        }),
      ),
      h(
        'label',
        { className: 'avs-media-field' },
        h('span', null, t('mediaCaption')),
        h('input', {
          className: 'avs-input',
          value: caption,
          maxLength: 1000,
          placeholder: t('mediaCaptionPlaceholder'),
          onChange: (event) => setCaption(event.target.value),
          disabled: busy,
        }),
      ),
      h(
        Btn,
        { size: 'sm', icon: 'check', onClick: () => void saveMeta(), disabled: !metaDirty || metaBusy || busy },
        metaBusy ? t('saving') : t('saveMediaMeta'),
      ),
    ),
  );
}

function AssetEditorModal({ t, asset, showToast, onClose, onSaved, onDeleted }) {
  const [serverAsset, setServerAsset] = useState(() => normalizeAsset(asset));
  const [draft, setDraft] = useState(() => makeAssetDraft(normalizeAsset(asset)));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [uploading, setUploading] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [mediaBusyId, setMediaBusyId] = useState(null);
  const [deleteBusyId, setDeleteBusyId] = useState(null);
  const [expandedMediaId, setExpandedMediaId] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [reloadConfirm, setReloadConfirm] = useState(false);
  const [reloadBusy, setReloadBusy] = useState(false);
  const imageInputRef = useRef(null);
  const audioInputRef = useRef(null);
  const serverRef = useRef(serverAsset);
  serverRef.current = serverAsset;
  const savingRef = useRef(false);

  const baseline = useMemo(() => makeAssetDraft(serverAsset), [serverAsset]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const statusKey = saving ? 'saving' : saveError ? 'error' : dirty ? 'dirty' : 'saved';
  const usage = serverAsset.usage || [];
  const refCount = assetRefCount(serverAsset);
  const kind = serverAsset.kind;

  const setServer = (next, options) => {
    const normalized = normalizeAsset(next);
    serverRef.current = normalized;
    setServerAsset(normalized);
    if (options && options.resetDraft) setDraft(makeAssetDraft(normalized));
    if (onSaved) onSaved(normalized);
  };

  const validateDraft = (target) => {
    const name = (target.name || '').trim();
    if (!name) return { error: t('assetNameRequired') };
    if (name.length > 120) return { error: t('assetNameTooLong') };
    if (target.facets.length > 30) return { error: t('assetFacetsLimit') };
    for (const facet of target.facets) {
      if (String(facet.label || '').length > 2000 || String(facet.value || '').length > 2000) return { error: t('assetFacetTooLong') };
    }
    return { error: '' };
  };

  const saveDraft = async (override) => {
    const target = override || draft;
    if (savingRef.current) return false;
    const check = validateDraft(target);
    if (check.error) {
      setSaveError(check.error);
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    // Snapshot of what is being saved: if the user keeps typing while the
    // request is in flight, the response must not overwrite those newer edits.
    const targetSnapshot = JSON.stringify(target);
    try {
      const facets = [];
      const usedKeys = new Set();
      target.facets.forEach((facet, index) => {
        const label = String(facet.label || '').trim();
        const value = String(facet.value || '');
        if (!label && !value) return;
        let key = String(facet.key || '').trim() || 'custom_' + index;
        while (usedKeys.has(key)) key = key + '_' + index;
        usedKeys.add(key);
        facets.push({ key, label: label.slice(0, 2000), value: value.slice(0, 2000) });
      });
      const payload = {
        name: (target.name || '').trim(),
        aliases: splitTagList(target.aliases),
        summary: (target.summary || '').trim(),
        description: target.description || '',
        facets,
        tags: splitTagList(target.tags),
        status: target.status || 'ready',
        baseRevision: serverRef.current.revision,
      };
      const result = await api.updateAsset(serverAsset.id, payload);
      const updated = normalizeAsset(result && result.asset ? result.asset : result);
      setServer(updated);
      setDraft((previous) => (JSON.stringify(previous) === targetSnapshot ? makeAssetDraft(updated) : previous));
      return true;
    } catch (failure) {
      setSaveError(formatApiError(failure));
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const reloadAsset = async () => {
    if (reloadBusy) return;
    setReloadBusy(true);
    setSaveError('');
    try {
      const result = await api.asset(serverAsset.id);
      const updated = normalizeAsset(result && result.asset ? result.asset : result);
      setServer(updated, { resetDraft: true });
      setDraft(makeAssetDraft(updated));
      setDeleteError('');
      showToast(t('assetReloadedToast'));
    } catch (failure) {
      setSaveError(formatApiError(failure));
    } finally {
      setReloadBusy(false);
    }
  };

  const updateDraft = (key, value) => setDraft((previous) => Object.assign({}, previous, { [key]: value }));

  const updateFacet = (index, key, value) => {
    setDraft((previous) => {
      const next = previous.facets.slice();
      next[index] = Object.assign({}, next[index], { [key]: value });
      return Object.assign({}, previous, { facets: next });
    });
  };

  const addFacet = () => {
    setDraft((previous) => {
      if (previous.facets.length >= 30) return previous;
      const used = new Set(previous.facets.map((facet) => facet.key));
      let key = 'custom_' + uid('').slice(0, 8);
      while (used.has(key)) key = 'custom_' + uid('').slice(0, 8);
      return Object.assign({}, previous, { facets: previous.facets.concat([{ key, label: '', value: '' }]) });
    });
  };

  const addDefaultFacets = () => {
    setDraft((previous) => {
      const existing = new Set(previous.facets.map((facet) => facet.key));
      const additions = defaultFacetRows(t, kind).filter((row) => !existing.has(row.key));
      if (!additions.length) return previous;
      return Object.assign({}, previous, { facets: previous.facets.concat(additions).slice(0, 30) });
    });
  };

  const removeFacet = (index) => {
    setDraft((previous) => Object.assign({}, previous, { facets: previous.facets.filter((entry, entryIndex) => entryIndex !== index) }));
  };

  const toggleArchive = async () => {
    const nextStatus = draft.status === 'archived' ? 'ready' : 'archived';
    const previousDraft = draft;
    const nextDraft = Object.assign({}, draft, { status: nextStatus });
    setDraft(nextDraft);
    const ok = await saveDraft(nextDraft);
    if (!ok) setDraft(previousDraft);
    else showToast(nextStatus === 'archived' ? t('assetArchivedToast') : t('assetUnarchivedToast'));
  };

  const upload = async (mediaKind, file) => {
    if (!file || uploading) return;
    setUploadError('');
    const ext = String(file.name || '').toLowerCase().split('.').pop();
    const allowed = mediaKind === 'image' ? ['png', 'jpg', 'jpeg', 'webp', 'gif'] : ['mp3', 'wav', 'm4a'];
    if (allowed.indexOf(ext) === -1) {
      setUploadError(mediaKind === 'image' ? t('uploadImageTypeError') : t('uploadAudioTypeError'));
      return;
    }
    const maxBytes = mediaKind === 'image' ? 25 * 1024 * 1024 : 30 * 1024 * 1024;
    if (file.size > maxBytes) {
      setUploadError(mediaKind === 'image' ? tr(t, 'uploadTooLarge', { size: '25 MB' }) : tr(t, 'uploadTooLarge', { size: '30 MB' }));
      return;
    }
    setUploading(mediaKind);
    try {
      const result = await api.uploadAssetMedia(serverAsset.id, file, {
        mediaKind,
        filename: file.name || 'upload.' + ext,
        contentType: file.type || guessMime(file.name),
        role: '',
        caption: '',
        primary: false,
      });
      const updated = result && result.asset ? result.asset : null;
      if (updated) {
        setServer(updated);
        showToast(mediaKind === 'image' ? t('imageUploadedToast') : t('audioUploadedToast'));
      } else {
        await reloadAsset();
      }
    } catch (failure) {
      setUploadError(formatApiError(failure));
    } finally {
      setUploading(null);
    }
  };

  const updateMedia = async (mediaId, patch) => {
    setMediaError('');
    setMediaBusyId(mediaId);
    try {
      const result = await api.updateAssetMedia(serverAsset.id, mediaId, Object.assign({}, patch, { baseRevision: serverRef.current.revision }));
      const updated = result && result.asset ? result.asset : result;
      setServer(updated);
      return true;
    } catch (failure) {
      setMediaError(formatApiError(failure));
      return false;
    } finally {
      setMediaBusyId(null);
    }
  };

  const setPrimary = async (media, primary) => {
    setMediaError('');
    setMediaBusyId(media.id);
    try {
      const result = await api.updateAssetMedia(serverAsset.id, media.id, { primary: Boolean(primary), baseRevision: serverRef.current.revision });
      const updated = result && result.asset ? result.asset : result;
      setServer(updated);
    } catch (failure) {
      setMediaError(formatApiError(failure));
    } finally {
      setMediaBusyId(null);
    }
  };

  const deleteMedia = async (mediaId) => {
    setMediaError('');
    setDeleteBusyId(mediaId);
    try {
      const result = await api.deleteAssetMedia(serverAsset.id, mediaId);
      const updated = result && result.asset ? result.asset : result;
      if (updated) setServer(updated);
      if (expandedMediaId === mediaId) setExpandedMediaId(null);
      showToast(t('mediaDeletedToast'));
    } catch (failure) {
      setMediaError(formatApiError(failure));
    } finally {
      setDeleteBusyId(null);
    }
  };

  const deleteAsset = async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api.deleteAsset(serverAsset.id);
      showToast(t('assetDeletedToast'));
      if (onDeleted) onDeleted(serverAsset.id);
    } catch (failure) {
      setDeleteError(formatApiError(failure));
      setDeleteConfirm(false);
      setDeleteBusy(false);
    }
  };

  const requestClose = () => {
    if (dirty) setCloseConfirm(true);
    else onClose();
  };

  const requestReload = () => {
    if (dirty) setReloadConfirm(true);
    else void reloadAsset();
  };

  const saveAndClose = async () => {
    const ok = await saveDraft();
    if (ok) {
      setCloseConfirm(false);
      onClose();
    } else {
      setCloseConfirm(false);
    }
  };

  const mediaBusy = uploading !== null || mediaBusyId !== null;
  const canDelete = refCount === 0 && !dirty && !saving && !mediaBusy;
  const mediaList = serverAsset.media || [];

  return h(
    Modal,
    {
      title: tr(t, 'assetEditorTitle', { kind: assetKindLabel(t, kind) }),
      subtitle: tr(t, 'assetEditorSubtitle', { name: serverAsset.name || t('unknownAsset'), revision: serverAsset.revision }),
      size: 'xwide',
      closeLabel: t('close'),
      onClose: requestClose,
      onRequestClose: requestClose,
      footer: [
        h(
          'span',
          { key: 'state', className: 'avs-modal-foot-note avs-editor-state is-' + statusKey },
          h(Glyph, { name: statusKey === 'saved' ? 'check' : statusKey === 'saving' ? 'clock' : 'warning', size: 12 }),
          assetSaveLabel(t, statusKey),
          h('span', { className: 'avs-editor-rev' }, tr(t, 'revisionLabel', { n: serverAsset.revision })),
        ),
        h(Btn, { key: 'reload', icon: 'refresh', onClick: requestReload, disabled: saving || reloadBusy || mediaBusy, title: t('reloadAssetHint') }, reloadBusy ? t('reloading') : t('reloadAsset')),
        h(Btn, { key: 'close', onClick: requestClose, disabled: saving || mediaBusy }, t('close')),
        h(
          Btn,
          { key: 'save', variant: 'primary', icon: 'check', onClick: () => void saveDraft(), disabled: saving || !dirty || mediaBusy },
          saving ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          saving ? t('saving') : t('saveAsset'),
        ),
      ],
    },
    saveError
      ? h(
          'div',
          { className: 'avs-form-error', role: 'alert' },
          h(Glyph, { name: 'warning', size: 14 }),
          h('div', null, h('strong', null, t('assetSaveErrorTitle')), h('p', null, saveError)),
          h(Btn, { size: 'sm', icon: 'refresh', onClick: requestReload, disabled: reloadBusy }, t('reloadAsset')),
        )
      : null,
    h(
      'div',
      { className: 'avs-editor-head' },
      h(
        'div',
        { className: 'avs-editor-headcopy' },
        h(AssetThumb, { asset: serverAsset, size: 'md' }),
        h(
          'div',
          null,
          h('strong', { className: 'avs-editor-name' }, serverAsset.name || t('unknownAsset')),
          h(
            'div',
            { className: 'avs-editor-badges' },
            h(Badge, { tone: 'idle' }, assetKindLabel(t, kind)),
            h(Badge, { tone: draft.status === 'archived' ? 'idle' : draft.status === 'draft' ? 'warn' : 'success' }, assetStatusLabel(t, draft.status)),
            h(Badge, { tone: 'idle' }, tr(t, 'assetRefs', { n: refCount })),
          ),
        ),
      ),
      h(
        'div',
        { className: 'avs-editor-headactions' },
        h(
          Btn,
          { icon: draft.status === 'archived' ? 'undo' : 'folder', onClick: () => void toggleArchive(), disabled: saving || mediaBusy },
          draft.status === 'archived' ? t('unarchiveAsset') : t('archiveAsset'),
        ),
      ),
    ),
    h(
      PanelSection,
      { title: t('assetTextSectionTitle'), hint: t('assetTextSectionHint') },
      h(
        'div',
        { className: 'avs-form-grid' },
        h(
          Field,
          { id: 'avs-asset-name', label: t('assetName'), required: true },
          h('input', {
            id: 'avs-asset-name',
            className: 'avs-input',
            value: draft.name,
            maxLength: 120,
            placeholder: t('assetNamePlaceholder'),
            onChange: (event) => updateDraft('name', event.target.value),
          }),
        ),
        h(
          Field,
          { id: 'avs-asset-aliases', label: t('assetAliases'), hint: t('assetAliasesHint') },
          h('input', {
            id: 'avs-asset-aliases',
            className: 'avs-input',
            value: draft.aliases,
            placeholder: t('assetAliasesPlaceholder'),
            onChange: (event) => updateDraft('aliases', event.target.value),
          }),
        ),
      ),
      h(
        Field,
        { id: 'avs-asset-summary', label: t('assetSummary'), hint: t('assetSummaryHint') },
        h('input', {
          id: 'avs-asset-summary',
          className: 'avs-input',
          value: draft.summary,
          maxLength: 2000,
          placeholder: t('assetSummaryPlaceholder'),
          onChange: (event) => updateDraft('summary', event.target.value),
        }),
      ),
      h(
        Field,
        { id: 'avs-asset-description', label: t('assetDescription'), hint: tr(t, 'charCount', { n: (draft.description || '').length, max: 10000 }) },
        h('textarea', {
          id: 'avs-asset-description',
          className: 'avs-textarea',
          rows: 4,
          maxLength: 10000,
          value: draft.description,
          placeholder: t('assetDescriptionPlaceholder'),
          onChange: (event) => updateDraft('description', event.target.value),
        }),
      ),
      h(
        Field,
        { id: 'avs-asset-tags', label: t('assetTags'), hint: t('assetTagsHint') },
        h('input', {
          id: 'avs-asset-tags',
          className: 'avs-input',
          value: draft.tags,
          placeholder: t('assetTagsPlaceholder'),
          onChange: (event) => updateDraft('tags', event.target.value),
        }),
      ),
      h(
        'div',
        { className: 'avs-facets-head' },
        h('div', null, h('span', { className: 'avs-field-label' }, t('assetFacets')), h('span', { className: 'avs-hint' }, ' · ' + tr(t, 'facetCount', { n: draft.facets.length, max: 30 }))),
        h(
          'div',
          { className: 'avs-facets-actions' },
          h(Btn, { size: 'sm', variant: 'ghost', icon: 'plus', onClick: addDefaultFacets, disabled: saving }, t('addDefaultFacets')),
          h(Btn, { size: 'sm', icon: 'plus', onClick: addFacet, disabled: saving || draft.facets.length >= 30 }, t('addFacet')),
        ),
      ),
      h('p', { className: 'avs-hint' }, t('assetFacetsHint')),
      draft.facets.length
        ? h(
            'div',
            { className: 'avs-facet-rows' },
            draft.facets.map((facet, index) =>
              h(
                'div',
                { key: facet.key + ':' + index, className: 'avs-facet-row' },
                h('input', {
                  className: 'avs-input avs-facet-label',
                  value: facet.label,
                  maxLength: 2000,
                  placeholder: t('facetLabelPlaceholder'),
                  'aria-label': tr(t, 'facetLabelAria', { n: index + 1 }),
                  onChange: (event) => updateFacet(index, 'label', event.target.value),
                }),
                h('textarea', {
                  className: 'avs-textarea avs-facet-value',
                  rows: 1,
                  maxLength: 2000,
                  value: facet.value,
                  placeholder: t('facetValuePlaceholder'),
                  'aria-label': tr(t, 'facetValueAria', { n: index + 1 }),
                  onChange: (event) => updateFacet(index, 'value', event.target.value),
                }),
                h(IconBtn, { name: 'trash', label: tr(t, 'facetRemoveAria', { n: index + 1 }), tone: 'danger', onClick: () => removeFacet(index), disabled: saving }),
              ),
            ),
          )
        : h('div', { className: 'avs-hint' }, t('assetFacetsEmpty')),
      h(
        Field,
        { id: 'avs-asset-status', label: t('assetStatus'), hint: t('assetStatusHint') },
        h(
          'select',
          { id: 'avs-asset-status', className: 'avs-select', value: draft.status, onChange: (event) => updateDraft('status', event.target.value) },
          ['ready', 'draft', 'archived'].map((entry) => h('option', { key: entry, value: entry }, assetStatusLabel(t, entry))),
        ),
      ),
    ),
    h(
      PanelSection,
      { title: tr(t, 'assetMediaSectionTitle', { n: mediaList.length }), hint: t('assetMediaSectionHint') },
      h(
        'div',
        { className: 'avs-upload-row' },
        h('input', {
          ref: imageInputRef,
          type: 'file',
          accept: '.png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif',
          className: 'avs-file-input',
          tabIndex: -1,
          'aria-hidden': 'true',
          onChange: (event) => {
            const file = event.target.files && event.target.files[0];
            event.target.value = '';
            if (file) void upload('image', file);
          },
        }),
        h('input', {
          ref: audioInputRef,
          type: 'file',
          accept: '.mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4',
          className: 'avs-file-input',
          tabIndex: -1,
          'aria-hidden': 'true',
          onChange: (event) => {
            const file = event.target.files && event.target.files[0];
            event.target.value = '';
            if (file) void upload('audio', file);
          },
        }),
        h(
          Btn,
          { icon: 'upload', onClick: () => imageInputRef.current && imageInputRef.current.click(), disabled: uploading !== null || saving || mediaBusyId !== null },
          uploading === 'image' ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          uploading === 'image' ? t('uploading') : t('uploadImage'),
        ),
        h(
          Btn,
          { icon: 'upload', onClick: () => audioInputRef.current && audioInputRef.current.click(), disabled: uploading !== null || saving || mediaBusyId !== null },
          uploading === 'audio' ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          uploading === 'audio' ? t('uploading') : t('uploadAudio'),
        ),
        h('span', { className: 'avs-hint' }, t('uploadLimitsHint')),
      ),
      uploadError ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), uploadError) : null,
      mediaError ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), mediaError) : null,
      mediaList.length
        ? h(
            'div',
            { className: 'avs-media-list' },
            mediaList.map((media) =>
              h(MediaItem, {
                key: media.id,
                t,
                media,
                expanded: expandedMediaId === media.id,
                // Serialise media mutations: while any media request or text save is
                // in flight, disable the other media actions to avoid stale-revision races.
                busy: mediaBusyId !== null || uploading !== null || saving,
                deleteBusy: deleteBusyId === media.id,
                onToggleExpand: () => setExpandedMediaId((previous) => (previous === media.id ? null : media.id)),
                onUpdate: (mediaId, patch) => updateMedia(mediaId, patch),
                onSetPrimary: (entry, primary) => {
                  void setPrimary(entry, primary);
                },
                onDelete: (mediaId) => {
                  void deleteMedia(mediaId);
                },
              }),
            ),
          )
        : h('div', { className: 'avs-hint avs-media-empty' }, t('assetMediaEmpty')),
      h('p', { className: 'avs-hint' }, t('primaryHint')),
    ),
    h(
      PanelSection,
      { title: t('assetUsageSectionTitle'), hint: t('assetUsageSectionHint') },
      usage.length
        ? h(
            'div',
            { className: 'avs-usage-list' },
            usage.map((entry) => {
              const shotsInProject = Array.isArray(entry.shotIds) ? entry.shotIds.length : 0;
              return h(
                'div',
                { key: entry.projectId || entry.projectTitle, className: 'avs-usage-row' },
                h(Glyph, { name: 'film', size: 14 }),
                h('strong', null, entry.projectTitle || entry.projectId || t('unknownProject')),
                h('span', { className: 'avs-hint' }, tr(t, 'assetUsageShots', { n: shotsInProject })),
              );
            }),
            h('p', { className: 'avs-hint' }, tr(t, 'assetUsageTotal', { projects: usage.length, shots: refCount })),
          )
        : h('div', { className: 'avs-hint' }, t('assetUsageEmpty')),
      h('p', { className: 'avs-hint' }, t('assetArchiveNote')),
    ),
    h(
      PanelSection,
      { title: t('assetDangerSectionTitle'), hint: t('assetDangerSectionHint') },
      deleteError ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), deleteError) : null,
      refCount > 0
        ? h(
            'div',
            { className: 'avs-delete-blocked', role: 'note' },
            h(Glyph, { name: 'lock', size: 15 }),
            h('div', null, h('strong', null, tr(t, 'assetDeleteBlockedTitle', { n: refCount })), h('p', { className: 'avs-hint' }, t('assetDeleteBlockedHint'))),
            h(Btn, { size: 'sm', icon: 'folder', onClick: () => void toggleArchive(), disabled: saving || mediaBusy }, draft.status === 'archived' ? t('unarchiveAsset') : t('archiveAsset')),
          )
        : deleteConfirm
          ? h(
              'div',
              { className: 'avs-delete-confirm' },
              h('p', null, tr(t, 'assetDeleteConfirmMessage', { name: serverAsset.name || t('unknownAsset') })),
              h('p', { className: 'avs-hint' }, t('assetDeleteConfirmHint')),
              h(
                'div',
                { className: 'avs-delete-confirm-actions' },
                h(Btn, { size: 'sm', onClick: () => setDeleteConfirm(false), disabled: deleteBusy }, t('cancel')),
                h(Btn, { size: 'sm', variant: 'danger', icon: 'trash', onClick: () => void deleteAsset(), disabled: deleteBusy }, deleteBusy ? t('deleting') : t('deleteAssetConfirm')),
              ),
            )
          : h(
              'div',
              { className: 'avs-delete-row' },
              h(Btn, { variant: 'ghost', icon: 'trash', onClick: () => setDeleteConfirm(true), disabled: !canDelete, title: dirty ? t('assetDeleteDirtyHint') : saving ? t('assetDeleteDirtyHint') : '' }, t('deleteAsset')),
              dirty ? h('span', { className: 'avs-hint' }, t('assetDeleteDirtyHint')) : null,
            ),
    ),
    closeConfirm
      ? h(
          Modal,
          {
            title: t('assetUnsavedTitle'),
            size: 'md',
            closeLabel: t('close'),
            onClose: () => setCloseConfirm(false),
            footer: [
              h(Btn, { key: 'cancel', onClick: () => setCloseConfirm(false) }, t('cancel')),
              h(
                Btn,
                {
                  key: 'discard',
                  variant: 'danger',
                  icon: 'trash',
                  onClick: () => {
                    setCloseConfirm(false);
                    onClose();
                  },
                },
                t('discardChanges'),
              ),
              h(
                Btn,
                { key: 'save', variant: 'primary', icon: 'check', onClick: () => void saveAndClose(), disabled: saving },
                saving ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
                saving ? t('saving') : t('saveAndClose'),
              ),
            ],
          },
          h('p', null, t('assetUnsavedMessage')),
        )
      : null,
    reloadConfirm
      ? h(
          Modal,
          {
            title: t('reloadDiscardTitle'),
            size: 'md',
            closeLabel: t('close'),
            onClose: () => setReloadConfirm(false),
            footer: [
              h(Btn, { key: 'cancel', onClick: () => setReloadConfirm(false) }, t('cancel')),
              h(
                Btn,
                {
                  key: 'discard',
                  variant: 'danger',
                  icon: 'refresh',
                  onClick: () => {
                    setReloadConfirm(false);
                    void reloadAsset();
                  },
                },
                t('reloadDiscardConfirm'),
              ),
            ],
          },
          h('p', null, t('reloadDiscardMessage')),
        )
      : null,
  );
}

function AssetsTab({ t, showToast, onCountChange }) {
  const [assets, setAssets] = useState([]);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [view, setView] = useState('grid');
  const [createOpen, setCreateOpen] = useState(false);
  const [editorId, setEditorId] = useState(null);
  const mountedRef = useRef(true);
  const countRef = useRef(null);
  countRef.current = onCountChange;

  const load = useCallback(async (silent) => {
    if (!silent) setPhase('loading');
    setError('');
    try {
      const result = await api.assets();
      if (!mountedRef.current) return;
      const list = result && Array.isArray(result.assets) ? result.assets : [];
      setAssets(list);
      if (countRef.current) countRef.current(list.length);
      setPhase('ready');
    } catch (failure) {
      if (!mountedRef.current) return;
      setError(formatApiError(failure));
      setPhase((previous) => (previous === 'ready' ? 'ready' : 'error'));
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load(false);
    return () => {
      mountedRef.current = false;
    };
  }, [load]);

  const kindCounts = useMemo(() => {
    const counts = { all: assets.length };
    for (const kind of AVS_ASSET_KINDS) counts[kind] = 0;
    for (const asset of assets) if (counts[asset.kind] !== undefined) counts[asset.kind] += 1;
    return counts;
  }, [assets]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return assets
      .filter((asset) => kindFilter === 'all' || asset.kind === kindFilter)
      .filter((asset) => {
        if (!needle) return true;
        const haystack = [asset.name || '', ...(asset.aliases || []), asset.summary || '', asset.description || '', ...(asset.tags || [])].join('\n').toLowerCase();
        return haystack.indexOf(needle) !== -1;
      })
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }, [assets, kindFilter, query]);

  const handleCreated = (asset) => {
    setCreateOpen(false);
    setAssets((previous) => (previous.some((entry) => entry.id === asset.id) ? previous.map((entry) => (entry.id === asset.id ? asset : entry)) : previous.concat([asset])));
    if (countRef.current) countRef.current(assets.length + 1);
    setEditorId(asset.id);
    showToast(t('assetCreatedToast'));
  };

  const handleSaved = useCallback((updated) => {
    setAssets((previous) => {
      const exists = previous.some((entry) => entry.id === updated.id);
      return exists ? previous.map((entry) => (entry.id === updated.id ? updated : entry)) : previous.concat([updated]);
    });
  }, []);

  const handleDeleted = useCallback(
    (assetId) => {
      setAssets((previous) => {
        const next = previous.filter((entry) => entry.id !== assetId);
        if (countRef.current) countRef.current(next.length);
        return next;
      });
      setEditorId(null);
    },
    [],
  );

  const editorAsset = editorId ? assets.find((entry) => entry.id === editorId) || null : null;

  let body;
  if (phase === 'loading' && !assets.length) {
    body = h(Spinner, { label: t('assetsLoading') });
  } else if (phase === 'error' && !assets.length) {
    body = h(
      'div',
      { className: 'avs-errorbox', role: 'alert' },
      h('h2', null, t('loadFailed')),
      h('p', null, error),
      h(Btn, { variant: 'primary', icon: 'refresh', onClick: () => void load(false) }, t('retry')),
    );
  } else {
    body = [
      h(
        'div',
        { key: 'toolbar', className: 'avs-toolbar avs-asset-toolbar' },
        h(
          'div',
          { className: 'avs-search' },
          h(Glyph, { name: 'search', size: 14 }),
          h('input', {
            className: 'avs-input',
            type: 'search',
            value: query,
            placeholder: t('assetSearchPlaceholder'),
            'aria-label': t('assetSearchPlaceholder'),
            onChange: (event) => setQuery(event.target.value),
          }),
        ),
        h(
          'div',
          { className: 'avs-kindtabs', role: 'tablist', 'aria-label': t('assetKindFilter') },
          [{ id: 'all', label: t('kindAll') }].concat(AVS_ASSET_KINDS.map((kind) => ({ id: kind, label: assetKindLabel(t, kind) }))).map((entry) =>
            h(
              'button',
              {
                key: entry.id,
                type: 'button',
                role: 'tab',
                'aria-selected': kindFilter === entry.id ? 'true' : 'false',
                className: 'avs-kindtab' + (kindFilter === entry.id ? ' is-active' : ''),
                onClick: () => setKindFilter(entry.id),
              },
              entry.label,
              kindCounts[entry.id] ? h('span', { className: 'avs-kindtab-count' }, kindCounts[entry.id]) : null,
            ),
          ),
        ),
        h(
          'div',
          { className: 'avs-toolbar-right' },
          h('span', { className: 'avs-toolbar-count' }, tr(t, 'assetFilterCount', { n: filtered.length, total: assets.length })),
          h(IconBtn, { name: 'grid', label: t('viewGrid'), onClick: () => setView('grid'), className: view === 'grid' ? 'is-active' : '' }),
          h(IconBtn, { name: 'list', label: t('viewList'), onClick: () => setView('list'), className: view === 'list' ? 'is-active' : '' }),
        ),
      ),
      error
        ? h(
            'div',
            { key: 'error', className: 'avs-form-error', role: 'alert', style: { margin: '0 22px 12px' } },
            h(Glyph, { name: 'warning', size: 14 }),
            tr(t, 'refreshFailed', { message: error }),
            h(Btn, { size: 'sm', variant: 'ghost', icon: 'refresh', onClick: () => void load(true) }, t('retry')),
          )
        : null,
      filtered.length
        ? view === 'grid'
          ? h(
              'div',
              { key: 'grid', className: 'avs-asset-grid' },
              filtered.map((asset) => h(AssetCard, { key: asset.id, t, asset, onOpen: setEditorId })),
            )
          : h(
              'div',
              { key: 'list', className: 'avs-asset-list' },
              h(
                'div',
                { className: 'avs-asset-row avs-asset-row-head', 'aria-hidden': 'true' },
                h('span', { className: 'avs-asset-row-cell' }, ''),
                h('span', { className: 'avs-asset-row-copy' }, t('assetColName')),
                h('span', { className: 'avs-asset-row-cell' }, t('assetColKind')),
                h('span', { className: 'avs-asset-row-cell' }, t('assetColStatus')),
                h('span', { className: 'avs-asset-row-cell' }, t('assetColRefs')),
                h('span', { className: 'avs-asset-row-cell' }, t('assetColUpdated')),
              ),
              filtered.map((asset) => h(AssetRow, { key: asset.id, t, asset, onOpen: setEditorId })),
            )
        : h(
            'div',
            { key: 'empty', className: 'avs-asset-empty' },
            h(EmptyState, {
              icon: query.trim() || kindFilter !== 'all' ? 'search' : 'layers',
              title: query.trim() || kindFilter !== 'all' ? t('assetsNoMatchTitle') : t('assetsEmptyTitle'),
              hint: query.trim() || kindFilter !== 'all' ? t('assetsNoMatchHint') : t('assetsEmptyHint'),
              action:
                query.trim() || kindFilter !== 'all'
                  ? h(Btn, { icon: 'refresh', onClick: () => { setQuery(''); setKindFilter('all'); } }, t('clearFilters'))
                  : h(Btn, { variant: 'primary', icon: 'plus', onClick: () => setCreateOpen(true) }, t('newAsset')),
            }),
          ),
    ];
  }

  return h(
    'div',
    { className: 'avs-pane avs-assets-pane' },
    h(
      'div',
      { className: 'avs-pagehead' },
      h(
        'div',
        null,
        h('span', { className: 'avs-kicker' }, t('tabsAssets')),
        h('h1', { className: 'avs-title' }, t('assetsTitle')),
        h('p', { className: 'avs-sub' }, t('assetsSubtitle')),
      ),
      h(
        'div',
        { className: 'avs-pagehead-actions' },
        h(Btn, { icon: 'refresh', onClick: () => void load(true), disabled: phase === 'loading' }, t('refresh')),
        h(Btn, { variant: 'primary', icon: 'plus', onClick: () => setCreateOpen(true) }, t('newAsset')),
      ),
    ),
    body,
    createOpen ? h(CreateAssetModal, { t, initialKind: kindFilter === 'all' ? 'character' : kindFilter, onClose: () => setCreateOpen(false), onCreated: handleCreated }) : null,
    editorAsset
      ? h(AssetEditorModal, {
          key: editorAsset.id,
          t,
          asset: editorAsset,
          showToast,
          onClose: () => setEditorId(null),
          onSaved: handleSaved,
          onDeleted: handleDeleted,
        })
      : null,
  );
}
