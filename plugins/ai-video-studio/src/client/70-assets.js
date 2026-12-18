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
  const normalized = Object.assign(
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
      facets: Array.isArray(source.facets)
        ? source.facets.map((facet) => ({
            key: String((facet && facet.key) || ''),
            label: String((facet && facet.label) || ''),
            value: String((facet && facet.value) || ''),
          }))
        : [],
      media: Array.isArray(source.media) ? source.media : [],
      tags: normalizeTagList(source.tags),
      usage: Array.isArray(source.usage) ? source.usage : [],
    },
  );
  normalized.variants = Array.isArray(source.variants)
    ? source.variants
        .filter((variant) => variant && typeof variant.id === 'string' && variant.id)
        .map((variant) =>
          Object.assign(
            {
              id: variant.id,
              name: String(variant.name || ''),
              description: String(variant.description || ''),
              facetValues:
                variant.facetValues && typeof variant.facetValues === 'object' && !Array.isArray(variant.facetValues)
                  ? Object.assign({}, variant.facetValues)
                  : {},
            },
            Array.isArray(variant.referenceImageMediaIds) ? { referenceImageMediaIds: variant.referenceImageMediaIds.slice() } : {},
          ),
        )
    : [];
  normalized.variantUsage =
    source.variantUsage && typeof source.variantUsage === 'object' && !Array.isArray(source.variantUsage) ? Object.assign({}, source.variantUsage) : {};
  normalized.defaultReferenceImageMediaIdsManual = source.defaultReferenceImageMediaIdsManual === true;
  if (Array.isArray(source.defaultReferenceImageMediaIds)) normalized.defaultReferenceImageMediaIds = source.defaultReferenceImageMediaIds.slice();
  else delete normalized.defaultReferenceImageMediaIds;
  return normalized;
}

function splitTagList(text) {
  return String(text || '')
    .split(/[,，、\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function makeAssetDraft(asset) {
  const normalized = normalizeAsset(asset);
  const defaultReferenceImageMediaIds = effectiveDefaultReferenceImageMediaIds(normalized).slice();
  return {
    name: normalized.name || '',
    aliases: (normalized.aliases || []).join(', '),
    summary: normalized.summary || '',
    description: normalized.description || '',
    facets: (normalized.facets || []).map((facet, index) => ({
      key: facet.key || 'facet_' + index,
      label: facet.label || '',
      value: facet.value || '',
    })),
    tags: normalized.tags.slice(),
    status: normalized.status || 'ready',
    defaultReferenceImageMediaIds,
    defaultReferenceImageMediaIdsManual: Boolean(normalized.defaultReferenceImageMediaIdsManual),
    variants: normalized.variants.map((variant) => {
      const values = variant.facetValues || {};
      const facetValues = {};
      for (const facet of normalized.facets) {
        facetValues[facet.key] = values[facet.key] !== undefined ? String(values[facet.key]) : facet.value || '';
      }
      return {
        id: variant.id,
        name: variant.name || '',
        description: variant.description || '',
        facetValues,
        referenceImageMediaIds: effectiveVariantReferenceImageMediaIds(normalized, variant).slice(),
      };
    }),
  };
}

function assetTagChips(t, tags, limit) {
  const list = normalizeTagList(tags);
  if (!list.length) return null;
  const max = limit || 3;
  const shown = list.slice(0, max);
  const more = list.length - shown.length;
  return h(
    'span',
    { className: 'avs-asset-tags' },
    shown.map((tag, index) => h('span', { key: index, className: 'avs-asset-tag', title: tag }, tag)),
    more > 0 ? h('span', { className: 'avs-asset-tag is-more', title: list.slice(max).join(' · ') }, '+' + more) : null,
  );
}

function variantNameKey(name) {
  return normalizeTagName(name).toLowerCase();
}

function isReservedVariantName(name) {
  const key = variantNameKey(name);
  return key === '默认' || key === 'default';
}

function uniqueVariantId(existing) {
  const used = new Set((existing || []).map((variant) => variant.id));
  let id = newVariantId();
  while (used.has(id)) id = newVariantId();
  return id;
}

/** Unique, non-reserved variant name derived from base (append 2, 3, ...). */
function uniqueVariantName(base, variants, ignoreId) {
  const used = new Set((variants || []).filter((variant) => !ignoreId || variant.id !== ignoreId).map((variant) => variantNameKey(variant.name)));
  const rawBase = normalizeTagName(base) || 'variant';
  let candidate = rawBase;
  let index = 2;
  while (used.has(variantNameKey(candidate)) || isReservedVariantName(candidate)) {
    candidate = rawBase + ' ' + index;
    index += 1;
  }
  return candidate.slice(0, AVS_MAX_VARIANT_NAME);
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
      assetTagChips(t, asset.tags, 3),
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
      assetTagChips(t, asset.tags, 3),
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
          media.primary && !isImage ? h(Badge, { tone: 'brand', icon: 'star' }, t('primaryReference')) : null,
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
        isImage
          ? null
          : h(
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

function AssetEditorModal({ t, asset, showToast, tagCatalog, onClose, onSaved, onDeleted }) {
  const [serverAsset, setServerAsset] = useState(() => normalizeAsset(asset));
  const [draft, setDraft] = useState(() => makeAssetDraft(normalizeAsset(asset)));
  const [activeVariantId, setActiveVariantId] = useState('default');
  const [tagInput, setTagInput] = useState('');
  const [tagFocused, setTagFocused] = useState(false);
  const [tagNotice, setTagNotice] = useState('');
  const tagComposingRef = useRef(false);
  const [configError, setConfigError] = useState('');
  const [renameState, setRenameState] = useState(null);
  const [deleteVariantTarget, setDeleteVariantTarget] = useState(null);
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
  const images = assetImageList(serverAsset).filter((media) => media && media.id);
  const activeVariant = activeVariantId && activeVariantId !== 'default' ? draft.variants.find((variant) => variant.id === activeVariantId) || null : null;
  const activeUsage = activeVariant ? variantUsageInfo(serverAsset, activeVariant.id) : { shots: 0, projects: 0 };
  const activeDescription = activeVariant ? activeVariant.description : draft.description;
  const activeRefs = activeVariant ? activeVariant.referenceImageMediaIds : draft.defaultReferenceImageMediaIds;
  const catalogEntries = useMemo(() => normalizeTagCatalog(tagCatalog || []), [tagCatalog]);
  const suggestionNeedle = tagKey(tagInput);
  const tagSuggestions =
    tagFocused || tagInput.trim()
      ? catalogEntries
          .filter((entry) => !draft.tags.some((tag) => tagKey(tag) === tagKey(entry.name)) && (!suggestionNeedle || tagKey(entry.name).indexOf(suggestionNeedle) !== -1))
          .slice(0, 8)
      : [];

  useEffect(() => {
    if (activeVariantId !== 'default' && !draft.variants.some((variant) => variant.id === activeVariantId)) setActiveVariantId('default');
  }, [activeVariantId, draft.variants]);

  const setServer = (next, options) => {
    const normalized = normalizeAsset(next);
    serverRef.current = normalized;
    setServerAsset(normalized);
    if (options && options.resetDraft) {
      setDraft(makeAssetDraft(normalized));
      setActiveVariantId('default');
      setTagInput('');
      setConfigError('');
    }
    if (onSaved) onSaved(normalized);
  };

  /* ── tags (chip input) ── */
  const addTagValues = (rawList) => {
    const names = [];
    for (const raw of rawList) {
      const name = normalizeTagName(raw);
      if (!name) continue;
      if (name.length > AVS_MAX_TAG_LENGTH) {
        setTagNotice(t('assetTagTooLong'));
        continue;
      }
      names.push(name);
    }
    if (!names.length) return;
    if (draft.tags.length >= AVS_MAX_ASSET_TAGS) {
      setTagNotice(t('assetTagLimit'));
      return;
    }
    setTagNotice('');
    setDraft((previous) => {
      let next = previous.tags.slice();
      for (const name of names) {
        const key = tagKey(name);
        if (next.some((tag) => tagKey(tag) === key)) continue;
        if (next.length >= AVS_MAX_ASSET_TAGS) break;
        next = next.concat([name]);
      }
      return next.length === previous.tags.length ? previous : Object.assign({}, previous, { tags: next });
    });
  };

  const addTagValue = (raw) => addTagValues([raw]);

  const removeTagValue = (name) => {
    setTagNotice('');
    setDraft((previous) => {
      const key = tagKey(name);
      const next = previous.tags.filter((tag) => tagKey(tag) !== key);
      return next.length === previous.tags.length ? previous : Object.assign({}, previous, { tags: next });
    });
  };

  const isImeComposing = (event) =>
    Boolean(
      (event && (event.isComposing || event.keyCode === 229 || (event.nativeEvent && event.nativeEvent.isComposing))) || tagComposingRef.current,
    );

  const handleTagInputChange = (raw, event) => {
    setTagNotice('');
    // Never split/commit comma-separated text while an IME composition is active.
    if (isImeComposing(event)) {
      setTagInput(raw);
      return;
    }
    if (/[,，]/.test(raw)) {
      const parts = raw.split(/[,，]/);
      const tail = parts.pop();
      addTagValues(parts);
      setTagInput(tail || '');
    } else {
      setTagInput(raw);
    }
  };

  const handleTagKeyDown = (event) => {
    // Enter/Comma during IME composition selects/commits candidates; it must not
    // create a tag from the pre-edit (e.g. pinyin) string.
    if (isImeComposing(event)) return;
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      event.preventDefault();
      addTagValue(tagInput);
      setTagInput('');
      return;
    }
    if (event.key === 'Backspace' && !tagInput && draft.tags.length) {
      removeTagValue(draft.tags[draft.tags.length - 1]);
    }
  };

  const handleTagCompositionStart = () => {
    tagComposingRef.current = true;
  };

  const handleTagCompositionEnd = (event) => {
    tagComposingRef.current = false;
    // Real DOM compositionend fires before the browser's final input event; if it
    // already carries the committed value, apply it immediately. Synthetic test
    // events without a DOM target value simply rely on the following onChange.
    const target = event && (event.target || (event.nativeEvent && event.nativeEvent.target));
    const value = target && typeof target.value === 'string' ? target.value : null;
    if (value !== null) handleTagInputChange(value, null);
  };

  /* ── named variants (configuration tabs) ── */
  const facetKey = (facet, index) => {
    const key = String((facet && facet.key) || '').trim();
    return key || 'facet_' + index;
  };

  const setActiveVariant = (id) => {
    setActiveVariantId(id || 'default');
    setConfigError('');
  };

  const updateVariant = (patch) => {
    if (!activeVariant) return;
    setDraft((previous) =>
      Object.assign({}, previous, {
        variants: previous.variants.map((variant) => (variant.id === activeVariant.id ? Object.assign({}, variant, patch) : variant)),
      }),
    );
  };

  const updateVariantFacet = (key, value) => {
    if (!activeVariant) return;
    setDraft((previous) =>
      Object.assign({}, previous, {
        variants: previous.variants.map((variant) =>
          variant.id === activeVariant.id
            ? Object.assign({}, variant, { facetValues: Object.assign({}, variant.facetValues, { [key]: value }) })
            : variant,
        ),
      }),
    );
  };

  const addVariant = (mode) => {
    if (draft.variants.length >= AVS_MAX_VARIANTS) {
      setConfigError(t('variantLimit'));
      return;
    }
    const source = mode === 'copy' && activeVariant ? activeVariant : null;
    const nextNumber = draft.variants.length + 1;
    const base = source ? tr(t, 'variantCopyName', { name: source.name || t('variantDefault') }) : tr(t, 'variantAutoName', { n: nextNumber });
    const name = uniqueVariantName(base, draft.variants);
    const facetValues = {};
    draft.facets.forEach((facet, index) => {
      const key = facetKey(facet, index);
      facetValues[key] = source && source.facetValues && source.facetValues[key] !== undefined ? source.facetValues[key] : facet.value || '';
    });
    const variant = {
      id: uniqueVariantId(draft.variants),
      name,
      description: source ? source.description : draft.description,
      facetValues,
      referenceImageMediaIds: (source ? source.referenceImageMediaIds : draft.defaultReferenceImageMediaIds).slice(),
    };
    setDraft((previous) => Object.assign({}, previous, { variants: previous.variants.concat([variant]) }));
    setActiveVariantId(variant.id);
    setConfigError('');
  };

  const openRename = () => {
    if (!activeVariant) return;
    setRenameState({ id: activeVariant.id, value: activeVariant.name || '', error: '' });
  };

  const submitRename = () => {
    if (!renameState) return;
    const name = normalizeTagName(renameState.value);
    if (!name) {
      setRenameState(Object.assign({}, renameState, { error: t('variantNameRequired') }));
      return;
    }
    if (name.length > AVS_MAX_VARIANT_NAME) {
      setRenameState(Object.assign({}, renameState, { error: t('variantNameTooLong') }));
      return;
    }
    if (isReservedVariantName(name)) {
      setRenameState(Object.assign({}, renameState, { error: t('variantNameReserved') }));
      return;
    }
    if (draft.variants.some((variant) => variant.id !== renameState.id && variantNameKey(variant.name) === variantNameKey(name))) {
      setRenameState(Object.assign({}, renameState, { error: tr(t, 'variantNameDuplicate', { name }) }));
      return;
    }
    setDraft((previous) =>
      Object.assign({}, previous, {
        variants: previous.variants.map((variant) => (variant.id === renameState.id ? Object.assign({}, variant, { name }) : variant)),
      }),
    );
    setRenameState(null);
    setConfigError('');
  };

  const requestDeleteVariant = () => {
    if (!activeVariant) return;
    if (activeUsage.shots > 0 || activeUsage.projects > 0) {
      setConfigError(tr(t, 'variantDeleteInUseHint', { shots: activeUsage.shots, projects: activeUsage.projects }));
      return;
    }
    setDeleteVariantTarget(activeVariant.id);
  };

  const confirmDeleteVariant = () => {
    const id = deleteVariantTarget;
    if (!id) return;
    setDraft((previous) => Object.assign({}, previous, { variants: previous.variants.filter((variant) => variant.id !== id) }));
    if (activeVariantId === id) setActiveVariantId('default');
    setDeleteVariantTarget(null);
    setConfigError('');
  };

  /* ── facets (shared property table; values per config) ── */
  const updateFacetLabel = (index, label) => {
    setDraft((previous) => {
      const next = previous.facets.slice();
      next[index] = Object.assign({}, next[index], { label });
      return Object.assign({}, previous, { facets: next });
    });
  };

  const updateDefaultFacetValue = (index, value) => {
    setDraft((previous) => {
      const next = previous.facets.slice();
      next[index] = Object.assign({}, next[index], { value });
      return Object.assign({}, previous, { facets: next });
    });
  };

  const addFacet = () => {
    setDraft((previous) => {
      if (previous.facets.length >= 30) return previous;
      const used = new Set(previous.facets.map((facet, index) => facetKey(facet, index)));
      let key = 'custom_' + Math.random().toString(36).slice(2, 10);
      while (used.has(key)) key = 'custom_' + Math.random().toString(36).slice(2, 10);
      const facet = { key, label: '', value: '' };
      return Object.assign({}, previous, {
        facets: previous.facets.concat([facet]),
        variants: previous.variants.map((variant) => Object.assign({}, variant, { facetValues: Object.assign({}, variant.facetValues, { [key]: '' }) })),
      });
    });
  };

  const addDefaultFacets = () => {
    setDraft((previous) => {
      const existing = new Set(previous.facets.map((facet, index) => facetKey(facet, index)));
      const additions = defaultFacetRows(t, kind).filter((row) => !existing.has(row.key));
      if (!additions.length) return previous;
      const nextFacets = previous.facets.concat(additions).slice(0, 30);
      const addedKeys = nextFacets.slice(previous.facets.length).map((facet, index) => ({ key: facetKey(facet, previous.facets.length + index), value: facet.value || '' }));
      const variants = previous.variants.map((variant) => {
        const facetValues = Object.assign({}, variant.facetValues);
        for (const entry of addedKeys) if (facetValues[entry.key] === undefined) facetValues[entry.key] = entry.value;
        return Object.assign({}, variant, { facetValues });
      });
      return Object.assign({}, previous, { facets: nextFacets, variants });
    });
  };

  const removeFacet = (index) => {
    setDraft((previous) => {
      const key = facetKey(previous.facets[index], index);
      const facets = previous.facets.filter((entry, entryIndex) => entryIndex !== index);
      const variants = previous.variants.map((variant) => {
        const facetValues = Object.assign({}, variant.facetValues);
        delete facetValues[key];
        return Object.assign({}, variant, { facetValues });
      });
      return Object.assign({}, previous, { facets, variants });
    });
  };

  /* ── configurable auto reference sets ── */
  const toggleConfigReference = (mediaId) => {
    if (activeVariant) {
      setDraft((previous) =>
        Object.assign({}, previous, {
          variants: previous.variants.map((variant) => {
            if (variant.id !== activeVariant.id) return variant;
            const current = Array.isArray(variant.referenceImageMediaIds) ? variant.referenceImageMediaIds : [];
            const next = current.indexOf(mediaId) !== -1 ? current.filter((id) => id !== mediaId) : current.concat([mediaId]);
            return Object.assign({}, variant, { referenceImageMediaIds: next });
          }),
        }),
      );
      return;
    }
    // Toggling a default-config reference fixes it as an explicit set (manual=true).
    setDraft((previous) => {
      const current = previous.defaultReferenceImageMediaIds || [];
      const next = current.indexOf(mediaId) !== -1 ? current.filter((id) => id !== mediaId) : current.concat([mediaId]);
      return Object.assign({}, previous, { defaultReferenceImageMediaIds: next, defaultReferenceImageMediaIdsManual: true });
    });
  };

  const restoreDefaultFollow = () => {
    const fallback = legacyPrimaryReferenceIds(serverAsset).slice();
    setDraft((previous) => Object.assign({}, previous, { defaultReferenceImageMediaIds: fallback, defaultReferenceImageMediaIdsManual: false }));
  };

  /* ── validation / save ── */
  const validateDraft = (target) => {
    const name = normalizeTagName(target.name);
    if (!name) return { error: t('assetNameRequired') };
    if (name.length > 120) return { error: t('assetNameTooLong') };
    if (target.facets.length > 30) return { error: t('assetFacetsLimit') };
    for (const facet of target.facets) {
      if (String(facet.label || '').length > 2000 || String(facet.value || '').length > 2000) return { error: t('assetFacetTooLong') };
    }
    if (normalizeTagList(target.tags).length > AVS_MAX_ASSET_TAGS) return { error: t('assetTagLimit') };
    const variants = Array.isArray(target.variants) ? target.variants : [];
    if (variants.length > AVS_MAX_VARIANTS) return { error: t('variantLimit') };
    const ids = new Set();
    const names = new Set();
    for (const variant of variants) {
      if (!variant || typeof variant.id !== 'string' || !/^var_[A-Za-z0-9_-]{1,80}$/.test(variant.id)) return { error: t('variantIdInvalid') };
      if (ids.has(variant.id)) return { error: t('variantIdDuplicate') };
      ids.add(variant.id);
      const vname = normalizeTagName(variant.name);
      if (!vname) return { error: t('variantNameRequired') };
      if (vname.length > AVS_MAX_VARIANT_NAME) return { error: t('variantNameTooLong') };
      if (isReservedVariantName(vname)) return { error: t('variantNameReserved') };
      const key = variantNameKey(vname);
      if (names.has(key)) return { error: tr(t, 'variantNameDuplicate', { name: vname }) };
      names.add(key);
      if (String(variant.description || '').length > AVS_MAX_VARIANT_DESCRIPTION) return { error: t('variantDescriptionTooLong') };
      if (variant.facetValues && typeof variant.facetValues === 'object') {
        for (const value of Object.values(variant.facetValues)) {
          if (String(value == null ? '' : value).length > 2000) return { error: t('assetFacetTooLong') };
        }
      }
    }
    return { error: '' };
  };

  const saveDraft = async (override) => {
    let target = override || draft;
    if (!override) {
      const pending = normalizeTagName(tagInput);
      if (pending) {
        if (pending.length > AVS_MAX_TAG_LENGTH) {
          setSaveError(t('assetTagTooLong'));
          return false;
        }
        const key = tagKey(pending);
        if (!target.tags.some((tag) => tagKey(tag) === key)) {
          if (target.tags.length >= AVS_MAX_ASSET_TAGS) {
            setSaveError(t('assetTagLimit'));
            return false;
          }
          target = Object.assign({}, target, { tags: target.tags.concat([pending]) });
          setDraft(target);
        }
        setTagInput('');
      }
    }
    if (savingRef.current) return false;
    const check = validateDraft(target);
    if (check.error) {
      setSaveError(check.error);
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    const targetSnapshot = JSON.stringify(target);
    try {
      const facets = [];
      const usedKeys = new Set();
      target.facets.forEach((facet, index) => {
        const label = String(facet.label || '').trim();
        const value = String(facet.value || '');
        let key = String(facet.key || '').trim() || 'custom_' + index;
        while (usedKeys.has(key)) key = key + '_' + index;
        const variantValue = target.variants.some((variant) => {
          const raw = variant.facetValues ? variant.facetValues[key] : '';
          return String(raw == null ? '' : raw).trim() !== '';
        });
        if (!label && !value && !variantValue) return;
        usedKeys.add(key);
        facets.push({ key, label: label.slice(0, 2000), value: value.slice(0, 2000) });
      });
      const variants = target.variants.map((variant) => {
        const facetValues = {};
        for (const facet of facets) {
          const raw = variant.facetValues && Object.prototype.hasOwnProperty.call(variant.facetValues, facet.key) ? variant.facetValues[facet.key] : undefined;
          facetValues[facet.key] = String(raw === undefined || raw === null ? facet.value || '' : raw).slice(0, 2000);
        }
        return {
          id: variant.id,
          name: normalizeTagName(variant.name).slice(0, AVS_MAX_VARIANT_NAME),
          description: String(variant.description || '').slice(0, AVS_MAX_VARIANT_DESCRIPTION),
          facetValues,
          referenceImageMediaIds: filterAssetImageIds(serverRef.current, variant.referenceImageMediaIds),
        };
      });
      const serverManual = Boolean(serverRef.current.defaultReferenceImageMediaIdsManual);
      const defaultRefs = filterAssetImageIds(serverRef.current, target.defaultReferenceImageMediaIds);
      const payload = {
        name: normalizeTagName(target.name),
        aliases: splitTagList(target.aliases),
        summary: (target.summary || '').trim(),
        description: target.description || '',
        facets,
        tags: normalizeTagList(target.tags),
        status: target.status || 'ready',
        variants,
        baseRevision: serverRef.current.revision,
      };
      // Default reference images stay on "follow legacy primary" unless the user
      // fixed them (or explicitly restores follow after they were fixed).
      if (target.defaultReferenceImageMediaIdsManual) payload.defaultReferenceImageMediaIds = defaultRefs;
      else if (serverManual) payload.defaultReferenceImageMediaIds = null;
      const result = await api.updateAsset(serverAsset.id, payload);
      const updated = normalizeAsset(result && result.asset ? result.asset : result);
      setServer(updated);
      setDraft((previous) => (JSON.stringify(previous) === targetSnapshot ? makeAssetDraft(updated) : previous));
      setConfigError('');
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
      setActiveVariantId('default');
      setTagInput('');
      setConfigError('');
      setDeleteError('');
      showToast(t('assetReloadedToast'));
    } catch (failure) {
      setSaveError(formatApiError(failure));
    } finally {
      setReloadBusy(false);
    }
  };

  const updateDraft = (key, value) => setDraft((previous) => Object.assign({}, previous, { [key]: value }));

  /** Keep draft reference sets in sync with server media changes (upload/delete). */
  const syncDraftAfterMedia = (updated, removedId) => {
    const known = new Set(assetImageIds(updated));
    const fallback = effectiveDefaultReferenceImageMediaIds(updated);
    setDraft((previous) => {
      const manual = previous.defaultReferenceImageMediaIdsManual;
      const defaultRefs = manual
        ? previous.defaultReferenceImageMediaIds.filter((id) => known.has(id) && id !== removedId)
        : fallback.slice();
      const variants = previous.variants.map((variant) =>
        Object.assign({}, variant, {
          referenceImageMediaIds: variant.referenceImageMediaIds.filter((id) => known.has(id) && id !== removedId),
        }),
      );
      return Object.assign({}, previous, { defaultReferenceImageMediaIds: defaultRefs, variants });
    });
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
        syncDraftAfterMedia(normalizeAsset(updated), null);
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
    // Which configuration reference sets currently include this image? Deleting
    // it also removes it from those sets (Host cleans them); tell the user.
    const before = serverRef.current;
    const configRefs = [];
    const addConfigRef = (name) => {
      const label = String(name == null ? '' : name).trim();
      if (label && configRefs.indexOf(label) === -1) configRefs.push(label);
    };
    if (effectiveDefaultReferenceImageMediaIds(before).indexOf(mediaId) !== -1) addConfigRef(t('variantDefault'));
    for (const variant of Array.isArray(before.variants) ? before.variants : []) {
      if (effectiveVariantReferenceImageMediaIds(before, variant).indexOf(mediaId) !== -1) addConfigRef(variant.name || t('variantDefault'));
    }
    try {
      const result = await api.deleteAssetMedia(serverAsset.id, mediaId);
      const updated = result && result.asset ? result.asset : result;
      if (updated) {
        setServer(updated);
        syncDraftAfterMedia(normalizeAsset(updated), mediaId);
      }
      if (expandedMediaId === mediaId) setExpandedMediaId(null);
      showToast(configRefs.length ? tr(t, 'mediaDeletedFromConfigsToast', { configs: configRefs.join(t('listSeparator')) }) : t('mediaDeletedToast'));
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

  const configTabs = [{ id: 'default', name: t('variantDefault'), usage: null }].concat(
    draft.variants.map((variant) => ({
      id: variant.id,
      name: variant.name || tr(t, 'variantAutoName', { n: '?' }),
      usage: variantUsageInfo(serverAsset, variant.id),
    })),
  );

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
        { id: 'avs-asset-tags', label: t('assetTags'), hint: t('assetTagsHint') },
        h(
          'div',
          { className: 'avs-tag-editor' },
          h(
            'div',
            { className: 'avs-tag-chips' },
            draft.tags.map((tag) =>
              h(
                'span',
                { key: tagKey(tag), className: 'avs-tag-chip', 'data-tag-chip': tagKey(tag) },
                h('span', { className: 'avs-tag-chip-text' }, tag),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'avs-tag-remove',
                    'aria-label': tr(t, 'assetTagRemoveAria', { name: tag }),
                    title: t('remove'),
                    onClick: () => removeTagValue(tag),
                  },
                  h(Glyph, { name: 'close', size: 10 }),
                ),
              ),
            ),
            h('input', {
              id: 'avs-asset-tags',
              className: 'avs-tag-input',
              value: tagInput,
              maxLength: AVS_MAX_TAG_LENGTH,
              placeholder: draft.tags.length ? t('assetTagsAddPlaceholder') : t('assetTagsPlaceholder'),
              'aria-label': t('assetTags'),
              onFocus: () => setTagFocused(true),
              onBlur: () => {
                setTagFocused(false);
                tagComposingRef.current = false;
              },
              onCompositionStart: handleTagCompositionStart,
              onCompositionEnd: handleTagCompositionEnd,
              onChange: (event) => handleTagInputChange(event.target.value, event),
              onKeyDown: handleTagKeyDown,
            }),
          ),
          tagSuggestions.length
            ? h(
                'div',
                { className: 'avs-tag-suggestions' },
                h('span', { className: 'avs-hint' }, t('tagSuggestionsLabel')),
                tagSuggestions.map((entry) =>
                  h(
                    'button',
                    {
                      key: tagKey(entry.name),
                      type: 'button',
                      className: 'avs-tag-suggestion',
                      'data-tag-suggestion': tagKey(entry.name),
                      onMouseDown: (event) => event.preventDefault(),
                      onClick: () => {
                        addTagValue(entry.name);
                        setTagInput('');
                      },
                    },
                    entry.name,
                    h('span', { className: 'avs-tag-suggestion-count' }, entry.count),
                  ),
                ),
              )
            : null,
          tagNotice ? h('p', { className: 'avs-hint avs-tag-notice', role: 'alert' }, tagNotice) : null,
          h('p', { className: 'avs-hint' }, tr(t, 'assetTagsLimitHint', { n: draft.tags.length, max: AVS_MAX_ASSET_TAGS })),
        ),
      ),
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
      { title: t('assetConfigSectionTitle'), hint: t('assetConfigSectionHint') },
      h(
        'div',
        { className: 'avs-variant-tabs', role: 'tablist', 'aria-label': t('variantTabsAria') },
        configTabs.map((tab) => {
          const isActive = activeVariant ? activeVariant.id === tab.id : tab.id === 'default';
          return h(
            'button',
            {
              key: tab.id,
              type: 'button',
              role: 'tab',
              'aria-selected': isActive ? 'true' : 'false',
              className: 'avs-variant-tab' + (isActive ? ' is-active' : ''),
              'data-variant-id': tab.id,
              onClick: () => setActiveVariant(tab.id),
            },
            h('span', { className: 'avs-variant-tab-name' }, tab.name),
            tab.usage && (tab.usage.shots > 0 || tab.usage.projects > 0) ? h('span', { className: 'avs-variant-tab-usage', title: t('variantUsageBadge') }, tab.usage.shots) : null,
          );
        }),
      ),
      h(
        'div',
        { className: 'avs-variant-toolbar' },
        h(Btn, { size: 'sm', icon: 'plus', onClick: () => addVariant('new'), disabled: saving || draft.variants.length >= AVS_MAX_VARIANTS, title: t('variantNewHint') }, t('variantNew')),
        h(Btn, { size: 'sm', icon: 'copy', onClick: () => addVariant('copy'), disabled: saving || draft.variants.length >= AVS_MAX_VARIANTS, title: t('variantCopyHint') }, t('variantCopy')),
        h(Btn, { size: 'sm', icon: 'pencil', onClick: openRename, disabled: saving || !activeVariant, title: t('variantRenameHint') }, t('variantRename')),
        h(
          Btn,
          {
            size: 'sm',
            variant: 'ghost',
            icon: 'trash',
            onClick: requestDeleteVariant,
            disabled: saving || !activeVariant || activeUsage.shots > 0 || activeUsage.projects > 0,
            title: !activeVariant
              ? t('variantDeleteDefaultHint')
              : activeUsage.shots > 0 || activeUsage.projects > 0
                ? tr(t, 'variantDeleteInUseHint', { shots: activeUsage.shots, projects: activeUsage.projects })
                : t('variantDeleteHint'),
          },
          t('variantDelete'),
        ),
        h(
          'span',
          { className: 'avs-hint avs-variant-usage' },
          activeVariant
            ? activeUsage.shots > 0 || activeUsage.projects > 0
              ? tr(t, 'variantUsageLabel', { shots: activeUsage.shots, projects: activeUsage.projects })
              : t('variantUnused')
            : t('variantDefaultHint'),
        ),
      ),
      configError ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), configError) : null,
      h(
        Field,
        {
          id: 'avs-asset-description',
          label: activeVariant ? t('variantDescription') : t('assetDescription'),
          hint: tr(t, 'charCount', { n: (activeDescription || '').length, max: AVS_MAX_VARIANT_DESCRIPTION }),
        },
        h('textarea', {
          id: 'avs-asset-description',
          className: 'avs-textarea',
          rows: 4,
          maxLength: activeVariant ? AVS_MAX_VARIANT_DESCRIPTION : 10000,
          value: activeDescription,
          placeholder: activeVariant ? t('variantDescriptionPlaceholder') : t('assetDescriptionPlaceholder'),
          onChange: (event) => {
            if (activeVariant) updateVariant({ description: event.target.value });
            else updateDraft('description', event.target.value);
          },
        }),
      ),
      h(
        'div',
        { className: 'avs-facets-head' },
        h(
          'div',
          null,
          h('span', { className: 'avs-field-label' }, t('assetFacets')),
          h('span', { className: 'avs-hint' }, ' · ' + tr(t, 'facetCount', { n: draft.facets.length, max: 30 })),
        ),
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
            draft.facets.map((facet, index) => {
              const key = facetKey(facet, index);
              const value = activeVariant ? (activeVariant.facetValues && activeVariant.facetValues[key] !== undefined ? activeVariant.facetValues[key] : '') : facet.value;
              return h(
                'div',
                { key: key + ':' + index, className: 'avs-facet-row' },
                h('input', {
                  className: 'avs-input avs-facet-label',
                  value: facet.label,
                  maxLength: 2000,
                  placeholder: t('facetLabelPlaceholder'),
                  'aria-label': tr(t, 'facetLabelAria', { n: index + 1 }),
                  onChange: (event) => updateFacetLabel(index, event.target.value),
                }),
                h('textarea', {
                  className: 'avs-textarea avs-facet-value',
                  rows: 1,
                  maxLength: 2000,
                  value,
                  placeholder: t('facetValuePlaceholder'),
                  'aria-label': tr(t, 'facetValueAria', { n: index + 1 }),
                  onChange: (event) => {
                    if (activeVariant) updateVariantFacet(key, event.target.value);
                    else updateDefaultFacetValue(index, event.target.value);
                  },
                }),
                h(IconBtn, { name: 'trash', label: tr(t, 'facetRemoveAria', { n: index + 1 }), tone: 'danger', onClick: () => removeFacet(index), disabled: saving }),
              );
            }),
          )
        : h('div', { className: 'avs-hint' }, t('assetFacetsEmpty')),
      h(
        'div',
        { className: 'avs-config-refs' },
        h(
          'div',
          { className: 'avs-config-refs-head' },
          h('strong', null, t('configRefsTitle')),
          h('span', { className: 'avs-hint' }, tr(t, 'configRefsCount', { n: activeRefs.length })),
          activeVariant
            ? null
            : h(
                Badge,
                { tone: draft.defaultReferenceImageMediaIdsManual ? 'brand' : 'idle' },
                draft.defaultReferenceImageMediaIdsManual ? t('configRefsManual') : t('configRefsFollow'),
              ),
          !activeVariant && draft.defaultReferenceImageMediaIdsManual
            ? h(Btn, { size: 'sm', variant: 'ghost', icon: 'undo', onClick: restoreDefaultFollow, disabled: saving }, t('configRefsRestoreFollow'))
            : null,
        ),
        h(
          'p',
          { className: 'avs-hint' },
          activeVariant
            ? t('configRefsVariantHint')
            : draft.defaultReferenceImageMediaIdsManual
              ? t('configRefsManualHint')
              : tr(t, 'configRefsFollowHint', { n: activeRefs.length }),
        ),
        images.length
          ? h(
              'div',
              { className: 'avs-config-ref-list' },
              images.map((media) => {
                const order = activeRefs.indexOf(media.id);
                const checked = order !== -1;
                return h(
                  'label',
                  { key: media.id, className: 'avs-config-ref' + (checked ? ' is-checked' : ''), 'data-ref-media': media.id },
                  h('input', {
                    type: 'checkbox',
                    checked,
                    'aria-label': tr(t, 'configRefsItemAria', { name: media.originalName || media.role || media.id }),
                    onChange: () => toggleConfigReference(media.id),
                  }),
                  media.url
                    ? h('img', { className: 'avs-config-ref-thumb', src: media.url, alt: '', loading: 'lazy' })
                    : h('span', { className: 'avs-config-ref-thumb is-empty' }, h(Glyph, { name: 'image', size: 14 })),
                  h(
                    'span',
                    { className: 'avs-config-ref-copy' },
                    h('span', { className: 'avs-config-ref-name' }, media.originalName || media.role || media.id),
                    media.role ? h('span', { className: 'avs-hint' }, media.role) : null,
                  ),
                  checked ? h('span', { className: 'avs-config-ref-order', title: t('configRefsOrderHint') }, String(order + 1)) : null,
                );
              }),
            )
          : h('div', { className: 'avs-hint avs-config-refs-empty' }, t('configRefsNoImages')),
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
    renameState
      ? h(
          Modal,
          {
            title: t('variantRenameTitle'),
            size: 'md',
            closeLabel: t('close'),
            onClose: () => setRenameState(null),
            footer: [
              h(Btn, { key: 'cancel', onClick: () => setRenameState(null) }, t('cancel')),
              h(Btn, { key: 'save', variant: 'primary', icon: 'check', onClick: submitRename }, t('variantRenameSave')),
            ],
          },
          h(
            Field,
            { id: 'avs-variant-rename-input', label: t('variantName'), hint: t('variantNameHint') },
            h('input', {
              id: 'avs-variant-rename-input',
              className: 'avs-input',
              value: renameState.value,
              maxLength: AVS_MAX_VARIANT_NAME,
              placeholder: t('variantNamePlaceholder'),
              onChange: (event) => setRenameState(Object.assign({}, renameState, { value: event.target.value, error: '' })),
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submitRename();
                }
              },
            }),
          ),
          renameState.error ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), renameState.error) : null,
        )
      : null,
    deleteVariantTarget
      ? h(ConfirmDialog, {
          title: t('variantDeleteTitle'),
          danger: true,
          confirmLabel: t('variantDeleteConfirm'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => setDeleteVariantTarget(null),
          onConfirm: confirmDeleteVariant,
          message: [
            h('p', { key: 'a' }, tr(t, 'variantDeleteMessage', { name: (draft.variants.find((variant) => variant.id === deleteVariantTarget) || {}).name || t('variantDefault') })),
            h('p', { key: 'b', className: 'avs-hint' }, t('variantDeleteDraftHint')),
          ],
        })
      : null,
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

function TagManagerModal({ t, catalog, onClose, onRemove }) {
  const [confirmTag, setConfirmTag] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = Array.isArray(catalog) ? catalog : [];

  const submit = async () => {
    if (!confirmTag || busy) return;
    setBusy(true);
    setError('');
    const result = await onRemove(confirmTag.name);
    setBusy(false);
    if (result && result.ok) setConfirmTag(null);
    else setError((result && result.error) || t('tagDeleteFailedGeneric'));
  };

  return h(
    Modal,
    {
      title: t('tagManagerTitle'),
      subtitle: t('tagManagerSubtitle'),
      size: 'md',
      closeLabel: t('close'),
      onClose,
      onRequestClose: busy ? () => {} : onClose,
      footer: h(Btn, { variant: 'primary', onClick: onClose }, t('close')),
    },
    error && !confirmTag ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), error) : null,
    list.length
      ? h(
          'div',
          { className: 'avs-tagmanager-list' },
          list.map((entry) =>
            h(
              'div',
              { key: tagKey(entry.name), className: 'avs-tagmanager-row', 'data-tag-key': tagKey(entry.name) },
              h('span', { className: 'avs-tagmanager-name' }, entry.name),
              h('span', { className: 'avs-hint' }, tr(t, 'tagManagerCount', { n: entry.count })),
              h(IconBtn, {
                name: 'trash',
                tone: 'danger',
                label: tr(t, 'tagDeleteAria', { name: entry.name }),
                onClick: () => {
                  setError('');
                  setConfirmTag({ name: entry.name, count: entry.count });
                },
              }),
            ),
          ),
        )
      : h('div', { className: 'avs-hint' }, t('tagManagerEmpty')),
    confirmTag
      ? h(ConfirmDialog, {
          title: tr(t, 'tagDeleteTitle', { name: confirmTag.name }),
          danger: true,
          busy,
          error,
          confirmLabel: busy ? t('deleting') : t('tagDeleteConfirm'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => {
            if (!busy) {
              setConfirmTag(null);
              setError('');
            }
          },
          onConfirm: () => void submit(),
          message: [
            h('p', { key: 'a' }, tr(t, 'tagDeleteMessage', { name: confirmTag.name, n: confirmTag.count })),
            h('p', { key: 'b', className: 'avs-hint' }, t('tagDeleteHint')),
          ],
        })
      : null,
  );
}

function AssetsTab({ t, showToast, onCountChange }) {
  const [assets, setAssets] = useState([]);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [selectedTags, setSelectedTags] = useState([]);
  const [tagCatalog, setTagCatalog] = useState([]);
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [view, setView] = useState('grid');
  const [createOpen, setCreateOpen] = useState(false);
  const [editorId, setEditorId] = useState(null);
  const mountedRef = useRef(true);
  const countRef = useRef(null);
  countRef.current = onCountChange;

  const refreshTagCatalog = useCallback(async (fallbackAssets) => {
    try {
      const result = await api.tags();
      if (mountedRef.current && result && Array.isArray(result.tags)) {
        setTagCatalog(normalizeTagCatalog(result.tags));
        return;
      }
    } catch {
      /* older hosts may not expose /tags; derive from the asset list */
    }
    if (mountedRef.current) setTagCatalog(tagCatalogFromAssets(fallbackAssets || []));
  }, []);

  const load = useCallback(async (silent) => {
    if (!silent) setPhase('loading');
    setError('');
    try {
      const [assetsResult, tagsResult] = await Promise.all([api.assets(), api.tags().catch(() => null)]);
      if (!mountedRef.current) return;
      const list = (assetsResult && Array.isArray(assetsResult.assets) ? assetsResult.assets : []).map(normalizeAsset);
      setAssets(list);
      setTagCatalog(tagsResult && Array.isArray(tagsResult.tags) ? normalizeTagCatalog(tagsResult.tags) : tagCatalogFromAssets(list));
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

  useEffect(() => {
    // Selected tags that disappeared from the global catalog (deleted or renamed
    // elsewhere) drop out of the filter state automatically.
    setSelectedTags((previous) => {
      const known = new Set(tagCatalog.map((entry) => tagKey(entry.name)));
      const next = previous.filter((entry) => known.has(tagKey(entry)));
      return next.length === previous.length ? previous : next;
    });
  }, [tagCatalog]);

  const kindCounts = useMemo(() => {
    const counts = { all: assets.length };
    for (const kind of AVS_ASSET_KINDS) counts[kind] = 0;
    for (const asset of assets) if (counts[asset.kind] !== undefined) counts[asset.kind] += 1;
    return counts;
  }, [assets]);

  const selectedKeys = useMemo(() => selectedTags.map((entry) => tagKey(entry)), [selectedTags]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return assets
      .filter((asset) => kindFilter === 'all' || asset.kind === kindFilter)
      .filter((asset) => {
        if (!selectedKeys.length) return true;
        const keys = new Set(normalizeTagList(asset.tags).map((tag) => tagKey(tag)));
        return selectedKeys.every((key) => keys.has(key));
      })
      .filter((asset) => {
        if (!needle) return true;
        const haystack = [asset.name || '', ...(asset.aliases || []), asset.summary || '', asset.description || '', ...(asset.tags || [])].join('\n').toLowerCase();
        return haystack.indexOf(needle) !== -1;
      })
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }, [assets, kindFilter, query, selectedKeys]);

  const hasActiveFilters = Boolean(query.trim()) || kindFilter !== 'all' || selectedTags.length > 0;
  const clearFilters = () => {
    setQuery('');
    setKindFilter('all');
    setSelectedTags([]);
  };

  const toggleTag = (name) => {
    const key = tagKey(name);
    setSelectedTags((previous) => (previous.some((entry) => tagKey(entry) === key) ? previous.filter((entry) => tagKey(entry) !== key) : previous.concat([name])));
  };

  const handleCreated = (asset) => {
    setCreateOpen(false);
    setAssets((previous) => {
      const next = previous.some((entry) => entry.id === asset.id) ? previous.map((entry) => (entry.id === asset.id ? asset : entry)) : previous.concat([asset]);
      void refreshTagCatalog(next);
      if (countRef.current) countRef.current(next.length);
      return next;
    });
    setEditorId(asset.id);
    showToast(t('assetCreatedToast'));
  };

  const handleSaved = useCallback(
    (updated) => {
      setAssets((previous) => {
        const exists = previous.some((entry) => entry.id === updated.id);
        const next = exists ? previous.map((entry) => (entry.id === updated.id ? updated : entry)) : previous.concat([updated]);
        void refreshTagCatalog(next);
        return next;
      });
    },
    [refreshTagCatalog],
  );

  const handleDeleted = useCallback((assetId) => {
    setAssets((previous) => {
      const next = previous.filter((entry) => entry.id !== assetId);
      void refreshTagCatalog(next);
      if (countRef.current) countRef.current(next.length);
      return next;
    });
    setEditorId(null);
  }, [refreshTagCatalog]);

  const handleRemoveTag = useCallback(async (name) => {
    try {
      const result = await api.removeTag(name);
      if (!mountedRef.current) return { ok: true };
      const removedName = result && result.tag ? result.tag : name;
      const removedFrom = result && Number.isFinite(Number(result.removedFrom)) ? Number(result.removedFrom) : 0;
      const nextAssets = result && Array.isArray(result.assets) ? result.assets.map(normalizeAsset) : null;
      if (nextAssets) {
        setAssets(nextAssets);
        if (countRef.current) countRef.current(nextAssets.length);
        setTagCatalog(tagCatalogFromAssets(nextAssets));
        void refreshTagCatalog(nextAssets);
      } else {
        await load(true);
      }
      setSelectedTags((previous) => previous.filter((entry) => tagKey(entry) !== tagKey(removedName)));
      showToast(tr(t, 'tagRemovedToast', { n: removedFrom, name: removedName }));
      return { ok: true };
    } catch (failure) {
      return { ok: false, error: formatApiError(failure) };
    }
  }, [load, refreshTagCatalog, showToast, t]);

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
          hasActiveFilters ? h(Btn, { size: 'sm', variant: 'ghost', icon: 'close', onClick: clearFilters }, t('clearFilters')) : null,
          h('span', { className: 'avs-toolbar-count' }, tr(t, 'assetFilterCount', { n: filtered.length, total: assets.length })),
          h(IconBtn, { name: 'grid', label: t('viewGrid'), onClick: () => setView('grid'), className: view === 'grid' ? 'is-active' : '' }),
          h(IconBtn, { name: 'list', label: t('viewList'), onClick: () => setView('list'), className: view === 'list' ? 'is-active' : '' }),
        ),
      ),
      h(
        'div',
        { key: 'tagbar', className: 'avs-tagbar-row' },
        h(TagFilterBar, {
          t,
          catalog: tagCatalog,
          selected: selectedTags,
          onToggle: toggleTag,
          onClear: () => setSelectedTags([]),
          onManage: () => setTagManagerOpen(true),
        }),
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
              icon: hasActiveFilters ? 'search' : 'layers',
              title: hasActiveFilters ? t('assetsNoMatchTitle') : t('assetsEmptyTitle'),
              hint: hasActiveFilters ? t('assetsNoMatchHint') : t('assetsEmptyHint'),
              action: hasActiveFilters
                ? h(Btn, { icon: 'refresh', onClick: clearFilters }, t('clearFilters'))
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
    tagManagerOpen ? h(TagManagerModal, { t, catalog: tagCatalog, onClose: () => setTagManagerOpen(false), onRemove: handleRemoveTag }) : null,
    editorAsset
      ? h(AssetEditorModal, {
          key: editorAsset.id,
          t,
          asset: editorAsset,
          tagCatalog,
          showToast,
          onClose: () => setEditorId(null),
          onSaved: handleSaved,
          onDeleted: handleDeleted,
        })
      : null,
  );
}
