/* ── shot editor panel ─────────────────────────────────────────────────
 * Right-hand editor for the selected shot: fields, bindings, reference media,
 * prompt preview, generation actions, versions and live job progress.
 * Also houses the asset picker and prompt-preview dialogs it opens.
 */
function PanelSection({ title, hint, actions, children }) {
  return h(
    'section',
    { className: 'avs-panel-section' },
    h(
      'div',
      { className: 'avs-panel-section-head' },
      h('div', null, h('h3', null, title), hint ? h('p', null, hint) : null),
      actions || null,
    ),
    children,
  );
}

function AssetBindingField({ t, label, hint, ids, assetsById, onPick, onRemove, onMove, pickLabel, emptyText, reorder = false, locked = false, assetVariants, onVariantChange }) {
  const entries = (Array.isArray(ids) ? ids : []).map((id) => ({ id, asset: assetsById[id] || null }));
  return h(
    'div',
    { className: 'avs-binding' },
    h(
      'div',
      { className: 'avs-binding-head' },
      h('span', { className: 'avs-field-label' }, label),
      h('button', { type: 'button', className: 'avs-linkbtn', onClick: () => { if (!locked) onPick(); }, disabled: Boolean(locked) }, h(Glyph, { name: 'plus', size: 12 }), pickLabel),
    ),
    entries.length
      ? h(
          'div',
          { className: 'avs-chips' },
          entries.map((entry, index) => {
            const asset = entry.asset;
            const archived = asset && asset.status === 'archived';
            return h(
              'span',
              { key: entry.id, className: 'avs-chip avs-binding-chip' + (archived ? ' is-archived' : '') },
              asset ? h(AssetThumb, { asset, size: 'xs' }) : null,
              h('span', { className: 'avs-binding-name', title: asset ? asset.name : entry.id }, asset ? asset.name || t('unknownAsset') : t('unknownAsset')),
              archived ? h('span', { className: 'avs-chip-tag' }, t('assetStatusArchived')) : null,
              asset && assetVariantList(asset).length
                ? h(
                    'select',
                    {
                      className: 'avs-select avs-binding-variant',
                      value: (assetVariants && assetVariants[entry.id]) || '',
                      'aria-label': tr(t, 'variantSelectAria', { name: asset.name || entry.id }),
                      title: t('variantSelectTitle'),
                      disabled: Boolean(locked),
                      'data-variant-select': entry.id,
                      onChange: (event) => {
                        if (!locked) onVariantChange(entry.id, event.target.value);
                      },
                    },
                    h('option', { value: '' }, t('variantDefault')),
                    assetVariantList(asset).map((variant) => h('option', { key: variant.id, value: variant.id }, variant.name || variant.id)),
                  )
                : null,
              reorder && entries.length > 1
                ? h(
                    'span',
                    { className: 'avs-chip-move' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'avs-chip-btn',
                        'aria-label': tr(t, 'moveUpLabel', { name: asset ? asset.name : entry.id }),
                        title: t('moveUp'),
                        disabled: locked || index === 0,
                        onClick: () => onMove(entry.id, -1),
                      },
                      h(Glyph, { name: 'arrowUp', size: 11 }),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'avs-chip-btn',
                        'aria-label': tr(t, 'moveDownLabel', { name: asset ? asset.name : entry.id }),
                        title: t('moveDown'),
                        disabled: locked || index === entries.length - 1,
                        onClick: () => onMove(entry.id, 1),
                      },
                      h(Glyph, { name: 'arrowDown', size: 11 }),
                    ),
                  )
                : null,
              h(
                'button',
                {
                  type: 'button',
                  className: 'avs-chip-btn avs-chip-remove',
                  'aria-label': tr(t, 'removeBindingLabel', { name: asset ? asset.name : entry.id }),
                  title: t('remove'),
                  disabled: locked,
                  onClick: () => {
                    if (!locked) onRemove(entry.id);
                  },
                },
                h(Glyph, { name: 'close', size: 11 }),
              ),
            );
          }),
        )
      : h('div', { className: 'avs-binding-empty' }, emptyText),
    hint ? h('div', { className: 'avs-field-hint' }, hint) : null,
  );
}

function AssetPickerModal({ t, title, kinds, multiple, selectedIds, assets, onClose, onConfirm, onCreateDraft }) {
  const kindList = Array.isArray(kinds) && kinds.length ? kinds : ['character'];
  const kindKey = kindList.join(',');
  const assetMap = useMemo(() => {
    const map = {};
    for (const asset of Array.isArray(assets) ? assets : []) if (asset && asset.id) map[asset.id] = asset;
    return map;
  }, [assets]);
  const [activeKind, setActiveKind] = useState(kindList[0]);
  const [query, setQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState([]);
  const [selection, setSelection] = useState(() =>
    (Array.isArray(selectedIds) ? selectedIds : []).filter((id) => Boolean(assetMap[id])),
  );
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const isSelectable = (asset) => Boolean(asset && kindList.indexOf(asset.kind) !== -1 && asset.status !== 'archived');
  const selectable = useMemo(() => (Array.isArray(assets) ? assets : []).filter(isSelectable), [assets, kindKey]);
  const tagCatalog = useMemo(() => tagCatalogFromAssets(selectable), [selectable]);
  const selectedTagKeys = useMemo(() => selectedTags.map((entry) => tagKey(entry)), [selectedTags]);
  const pinned = selection.map((id) => assetMap[id]).filter((asset) => asset && !isSelectable(asset));
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return selectable
      .filter((asset) => (kindList.length > 1 ? asset.kind === activeKind : true))
      .filter((asset) => {
        if (!selectedTagKeys.length) return true;
        const keys = new Set(normalizeTagList(asset.tags).map((tag) => tagKey(tag)));
        return selectedTagKeys.every((key) => keys.has(key));
      })
      .filter((asset) => {
        if (!needle) return true;
        const haystack = [asset.name || '', ...(asset.aliases || []), asset.summary || '', ...(asset.tags || [])].join('\n').toLowerCase();
        return haystack.indexOf(needle) !== -1;
      })
      .sort((a, b) => {
        const rankA = a.status === 'ready' ? 0 : 1;
        const rankB = b.status === 'ready' ? 0 : 1;
        if (rankA !== rankB) return rankA - rankB;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
  }, [selectable, activeKind, query, kindKey, selectedTagKeys]);

  const toggleTag = (name) => {
    const key = tagKey(name);
    setSelectedTags((previous) => (previous.some((entry) => tagKey(entry) === key) ? previous.filter((entry) => tagKey(entry) !== key) : previous.concat([name])));
  };
  const pickerFiltersActive = Boolean(query.trim()) || selectedTags.length > 0;
  const clearPickerFilters = () => {
    setQuery('');
    setSelectedTags([]);
  };

  const toggle = (asset) => {
    const id = asset.id;
    if (multiple) {
      setSelection((previous) => (previous.indexOf(id) !== -1 ? previous.filter((entry) => entry !== id) : previous.concat([id])));
    } else {
      setSelection([id]);
    }
  };

  const createDraft = async () => {
    const name = newName.trim();
    if (!name || creating || !onCreateDraft) return;
    setCreating(true);
    setCreateError('');
    try {
      const asset = await onCreateDraft(activeKind, name);
      if (asset && asset.id) {
        if (multiple) setSelection((previous) => (previous.indexOf(asset.id) !== -1 ? previous : previous.concat([asset.id])));
        else setSelection([asset.id]);
        setNewName('');
      }
    } catch (failure) {
      setCreateError(formatApiError(failure));
    } finally {
      setCreating(false);
    }
  };

  const apply = () => {
    const ids = selection.filter((id) => Boolean(assetMap[id]));
    if (multiple) {
      onConfirm(ids);
    } else {
      onConfirm(ids.length ? [ids[0]] : []);
    }
  };

  const kindCounts = {};
  for (const asset of selectable) kindCounts[asset.kind] = (kindCounts[asset.kind] || 0) + 1;

  return h(
    Modal,
    {
      title,
      subtitle: multiple ? t('pickerSubtitleMulti') : t('pickerSubtitleSingle'),
      size: 'wide',
      closeLabel: t('close'),
      onClose,
      footer: [
        h(
          'span',
          { key: 'count', className: 'avs-modal-foot-note' },
          tr(t, 'pickerSelectedCount', { n: selection.length }),
          selection.length
            ? h(Btn, { size: 'sm', variant: 'ghost', onClick: () => setSelection([]), disabled: creating }, t('clearSelection'))
            : null,
        ),
        h(Btn, { key: 'cancel', onClick: onClose }, t('cancel')),
        h(
          Btn,
          { key: 'apply', variant: 'primary', icon: 'check', onClick: apply, disabled: creating },
          multiple ? tr(t, 'pickerApplyCount', { n: selection.length }) : t('pickerApply'),
        ),
      ],
    },
    h(
      'div',
      { className: 'avs-picker-toolbar' },
      h(
        'div',
        { className: 'avs-search' },
        h(Glyph, { name: 'search', size: 14 }),
        h('input', {
          className: 'avs-input',
          type: 'search',
          value: query,
          placeholder: t('pickerSearchPlaceholder'),
          'aria-label': t('pickerSearchPlaceholder'),
          'data-autofocus': 'true',
          onChange: (event) => setQuery(event.target.value),
        }),
      ),
      kindList.length > 1
        ? h(
            'div',
            { className: 'avs-kindtabs', role: 'tablist', 'aria-label': t('pickerKindFilter') },
            kindList.map((kind) =>
              h(
                'button',
                {
                  key: kind,
                  type: 'button',
                  role: 'tab',
                  'aria-selected': activeKind === kind ? 'true' : 'false',
                  className: 'avs-kindtab' + (activeKind === kind ? ' is-active' : ''),
                  onClick: () => setActiveKind(kind),
                },
                assetKindLabel(t, kind),
                kindCounts[kind] ? h('span', { className: 'avs-kindtab-count' }, kindCounts[kind]) : null,
              ),
            ),
          )
        : null,
    ),
    pinned.length
      ? h(
          'div',
          { className: 'avs-picker-pinned' },
          h('span', { className: 'avs-hint' }, t('pickerPinnedHint')),
          pinned.map((asset) =>
            h(
              'span',
              { key: asset.id, className: 'avs-chip avs-binding-chip is-archived' },
              h(AssetThumb, { asset, size: 'xs' }),
              h('span', { className: 'avs-binding-name' }, asset.name || t('unknownAsset')),
              h('span', { className: 'avs-chip-tag' }, asset.status === 'archived' ? t('assetStatusArchived') : assetKindLabel(t, asset.kind)),
              h(
                'button',
                { type: 'button', className: 'avs-chip-btn', 'aria-label': t('remove'), title: t('remove'), onClick: () => setSelection((previous) => previous.filter((entry) => entry !== asset.id)) },
                h(Glyph, { name: 'close', size: 11 }),
              ),
            ),
          ),
        )
      : null,
    tagCatalog.length || selectedTags.length || pickerFiltersActive
      ? h(
          'div',
          { className: 'avs-picker-tagbar' },
          h(TagFilterBar, {
            t,
            catalog: tagCatalog,
            selected: selectedTags,
            onToggle: toggleTag,
            onClear: () => setSelectedTags([]),
          }),
          pickerFiltersActive ? h(Btn, { size: 'sm', variant: 'ghost', icon: 'close', onClick: clearPickerFilters }, t('clearFilters')) : null,
        )
      : null,
    h(
      'div',
      { className: 'avs-picker-list', role: 'list' },
      filtered.length
        ? filtered.map((asset) => {
            const checked = selection.indexOf(asset.id) !== -1;
            const order = multiple ? selection.indexOf(asset.id) + 1 : 0;
            return h(
              'button',
              {
                key: asset.id,
                type: 'button',
                role: multiple ? 'checkbox' : 'radio',
                'aria-checked': checked ? 'true' : 'false',
                className: 'avs-picker-row' + (checked ? ' is-checked' : ''),
                onClick: () => toggle(asset),
              },
              h('span', { className: 'avs-picker-check', 'aria-hidden': 'true' }, checked ? (multiple ? h('span', { className: 'avs-picker-order' }, order) : h(Glyph, { name: 'check', size: 11 })) : null),
              h(AssetThumb, { asset, size: 'sm' }),
              h(
                'span',
                { className: 'avs-picker-copy' },
                h('strong', null, asset.name || t('unknownAsset')),
                h('span', { className: 'avs-picker-meta' }, assetKindLabel(t, asset.kind), asset.status === 'draft' ? ' · ' + t('assetStatusDraft') : '', asset.summary ? ' · ' + asset.summary : ''),
                assetTagChips(t, asset.tags, 3),
              ),
            );
          })
        : h('div', { className: 'avs-picker-empty' }, query.trim() || selectedTags.length ? t('pickerNoMatch') : t('pickerEmpty')),
    ),
    onCreateDraft
      ? h(
          'div',
          { className: 'avs-picker-create' },
          h('div', { className: 'avs-picker-create-head' }, h('strong', null, t('pickerCreateTitle')), h('span', { className: 'avs-hint' }, t('pickerCreateHint'))),
          h(
            'div',
            { className: 'avs-picker-create-row' },
            h('input', {
              className: 'avs-input',
              value: newName,
              maxLength: 120,
              placeholder: tr(t, 'pickerCreatePlaceholder', { kind: assetKindLabel(t, activeKind) }),
              'aria-label': t('pickerCreateTitle'),
              onChange: (event) => setNewName(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void createDraft();
                }
              },
            }),
            h(
              Btn,
              { icon: 'plus', onClick: () => void createDraft(), disabled: creating || !newName.trim() },
              creating ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
              creating ? t('creating') : t('pickerCreateButton'),
            ),
          ),
          createError ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), createError) : null,
          h('p', { className: 'avs-hint' }, t('pickerDraftNote')),
        )
      : null,
  );
}

function PromptPreviewModal({ t, data, shotIndex, selections, onClose }) {
  const compiled = data && data.compiled ? data.compiled : {};
  const validator = data && data.validator ? data.validator : { canGenerate: false, errors: [], warnings: [] };
  const warnings = [];
  for (const entry of [...(compiled.warnings || []), ...(validator.warnings || [])]) {
    const text = typeof entry === 'string' ? entry : entry && (entry.message || entry.code) ? entry.message || entry.code : '';
    if (text && warnings.indexOf(text) === -1) warnings.push(text);
  }
  const references = Array.isArray(compiled.references) ? compiled.references : [];
  const layers = Array.isArray(compiled.layers) ? compiled.layers : [];
  const limits = compiled.limits || {};
  const mode = compiled.mode || 'keyframe';
  const prompts = compiled.prompts || {};
  const imagePrompt = prompts.image || '';
  const videoPrompt = prompts.video || '';
  const errors = Array.isArray(validator.errors) ? validator.errors : [];
  const rawSelections =
    data && Array.isArray(data.assetSelections) && data.assetSelections.length
      ? data.assetSelections
      : Array.isArray(selections)
        ? selections
        : [];
  const configSelections = rawSelections
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry, index) => {
      const assetId = entry.assetId || entry.id || 'asset_' + index;
      const isDefault = entry.isDefault === true || !entry.variantId || entry.variantId === 'default';
      return {
        key: assetId + ':' + index,
        assetName: entry.assetName || entry.name || assetId,
        isDefault,
        variantName: isDefault ? t('variantDefault') : entry.variantName || entry.name || entry.variantId || t('variantDefault'),
      };
    });
  return h(
    Modal,
    {
      title: t('promptModalTitle'),
      subtitle: shotIndex !== undefined && shotIndex !== null ? tr(t, 'promptModalSubtitle', { n: String(shotIndex + 1).padStart(2, '0') }) : undefined,
      size: 'xwide',
      closeLabel: t('close'),
      onClose,
      footer: h(Btn, { variant: 'primary', onClick: onClose }, t('close')),
    },
    h(
      'div',
      { className: 'avs-prompt-summary' },
      h(Badge, { tone: validator.canGenerate ? 'success' : 'error', icon: validator.canGenerate ? 'check' : 'warning' }, validator.canGenerate ? t('validatorCanGenerate') : t('validatorCannotGenerate')),
      h(Badge, { tone: 'brand' }, generationModeLabel(t, mode)),
      h(Badge, { tone: 'idle' }, tr(t, 'durationBadge', { n: compiled.durationSec || '—' })),
      h('span', { className: 'avs-hint' }, t('promptPriorityHint')),
      compiled.inputFingerprint ? h('code', { className: 'avs-fingerprint', title: t('fingerprintLabel') }, 'fp ' + String(compiled.inputFingerprint).slice(0, 12)) : null,
    ),
    errors.length
      ? h(
          'div',
          { className: 'avs-form-error', role: 'alert' },
          h('div', null, h('strong', null, t('validatorErrorsTitle')), h('ul', null, errors.map((entry, index) => h('li', { key: index }, entry)))),
        )
      : null,
    warnings.length
      ? h(
          'div',
          { className: 'avs-warningbox' },
          h('div', null, h('strong', null, t('warningsTitle')), h('ul', null, warnings.map((entry, index) => h('li', { key: index }, entry)))),
        )
      : null,
    h(
      'div',
      { className: 'avs-prompt-section' },
      h('h3', null, t('promptAssetConfigsTitle')),
      configSelections.length
        ? h(
            'ul',
            { className: 'avs-prompt-config-list' },
            configSelections.map((entry) =>
              h(
                'li',
                { key: entry.key, className: 'avs-prompt-config-item', 'data-asset-config': entry.assetName },
                h('span', { className: 'avs-prompt-config-asset' }, entry.assetName),
                h(Badge, { tone: entry.isDefault ? 'idle' : 'brand' }, entry.variantName),
              ),
            ),
          )
        : h('p', { className: 'avs-hint' }, t('promptAssetConfigsEmpty')),
      h('p', { className: 'avs-hint' }, t('promptAssetConfigsHint')),
    ),
    h(
      'div',
      { className: 'avs-prompt-section' },
      h('h3', null, t('promptLayersTitle')),
      layers.length
        ? layers.map((layer, index) =>
            h(
              'div',
              { key: layer.id || index, className: 'avs-layer' },
              h(
                'div',
                { className: 'avs-layer-head' },
                h('strong', null, layer.title || layer.id || tr(t, 'layerN', { n: index + 1 })),
                h(Badge, { tone: layer.id === 'shot' ? 'brand' : 'idle' }, tr(t, 'layerPriority', { n: layer.priority !== undefined ? layer.priority : '—' })),
                Array.isArray(layer.sources) && layer.sources.length ? h('span', { className: 'avs-layer-sources' }, layer.sources.join(' · ')) : null,
              ),
              h('pre', { className: 'avs-pre' }, layer.content || ''),
            ),
          )
        : h('p', { className: 'avs-hint' }, t('promptNoLayers')),
    ),
    h(
      'div',
      { className: 'avs-prompt-section' },
      h('h3', null, t('promptImageTitle')),
      mode === 'direct' ? h('p', { className: 'avs-hint' }, t('promptImageDirectNote')) : null,
      h('p', { className: 'avs-hint' }, limits.imagePromptMax ? tr(t, 'promptLength', { n: imagePrompt.length, max: limits.imagePromptMax }) : tr(t, 'promptLengthNoMax', { n: imagePrompt.length })),
      h('pre', { className: 'avs-pre avs-pre-prompt' }, imagePrompt || t('promptEmpty')),
    ),
    h(
      'div',
      { className: 'avs-prompt-section' },
      h('h3', null, t('promptVideoTitle')),
      h('p', { className: 'avs-hint' }, limits.videoPromptMax ? tr(t, 'promptLength', { n: videoPrompt.length, max: limits.videoPromptMax }) : tr(t, 'promptLengthNoMax', { n: videoPrompt.length })),
      h('pre', { className: 'avs-pre avs-pre-prompt' }, videoPrompt || t('promptEmpty')),
    ),
    h(
      'div',
      { className: 'avs-prompt-section' },
      h('h3', null, t('promptReferencesTitle')),
      references.length
        ? h(
            'ol',
            { className: 'avs-prompt-refs' },
            references.map((reference, index) =>
              h(
                'li',
                { key: (reference && reference.mediaId) || index, className: 'avs-prompt-ref' },
                reference && reference.url
                  ? h('a', { href: reference.url, target: '_blank', rel: 'noreferrer noopener', className: 'avs-prompt-ref-thumb', title: t('openImage') }, h('img', { src: reference.url, alt: '', loading: 'lazy' }))
                  : h('span', { className: 'avs-prompt-ref-thumb is-empty' }, h(Glyph, { name: 'image', size: 16 })),
                h(
                  'span',
                  { className: 'avs-prompt-ref-copy' },
                  h('strong', null, tr(t, 'referenceN', { n: reference && reference.index !== undefined ? reference.index : index + 1 }) + ' · ' + (reference && reference.assetName ? reference.assetName : t('unknownAsset'))),
                  h('span', { className: 'avs-hint' }, [reference && reference.assetKind ? assetKindLabel(t, reference.assetKind) : '', reference && reference.role ? reference.role : '', reference && reference.caption ? reference.caption : ''].filter(Boolean).join(' · ') || t('referenceNoCaption')),
                ),
              ),
            ),
          )
        : h('p', { className: 'avs-hint' }, t('promptNoReferences')),
      h('p', { className: 'avs-hint' }, t('promptRefOrderHint')),
    ),
    h(
      'div',
      { className: 'avs-prompt-section avs-prompt-limits' },
      h('h3', null, t('promptLimitsTitle')),
      h(
        'p',
        { className: 'avs-hint' },
        tr(t, 'promptLimits', {
          imageMax: limits.imagePromptMax || 32000,
          videoMax: limits.videoPromptMax || 7000,
          maxImageRefs: limits.maxImageReferences || 16,
          maxVideoRefs: limits.maxVideoReferences || 9,
        }),
      ),
      h('p', { className: 'avs-hint' }, t('promptSendHint')),
    ),
  );
}

function VersionRow({ t, generation, active, stale, previewing, busy, canDelete, deleteBlockedReason, locked, onPreview, onActivate, onDelete }) {
  const thumb = generationThumbUrl(generation);
  const params = generation.params || {};
  const meta = [generation.model || '', generationModeLabel(t, generation.mode || (generation.kind === 'keyframe' ? 'keyframe' : 'video')), params.durationSec ? params.durationSec + 's' : '', params.resolution || '']
    .filter(Boolean)
    .join(' · ');
  const isVideo = generation.kind === 'video';
  return h(
    'div',
    { className: 'avs-version-row' + (active ? ' is-active' : '') + (previewing ? ' is-previewing' : '') },
    h(
      'span',
      { className: 'avs-version-thumb' },
      thumb
        ? h('img', {
            src: thumb,
            alt: '',
            loading: 'lazy',
            onError: (event) => {
              event.currentTarget.style.display = 'none';
            },
          })
        : h(Glyph, { name: isVideo ? 'film' : 'image', size: 16 }),
    ),
    h(
      'span',
      { className: 'avs-version-copy' },
      h(
        'span',
        { className: 'avs-version-line' },
        h('strong', null, fmtDateTime(generation.createdAt)),
        active ? h(Badge, { tone: 'success' }, t('versionCurrent')) : null,
        stale ? h(Badge, { tone: 'warn', icon: 'warning' }, t('statusChanged')) : null,
      ),
      h('span', { className: 'avs-version-meta', title: meta }, meta || t('versionMetaUnknown')),
      !canDelete && deleteBlockedReason ? h('span', { className: 'avs-version-blocked', title: deleteBlockedReason }, deleteBlockedReason) : null,
    ),
    h(
      'span',
      { className: 'avs-version-actions' },
      h(Btn, { size: 'sm', variant: 'ghost', icon: 'eye', onClick: onPreview, disabled: previewing || Boolean(locked) }, previewing ? t('versionPreviewing') : t('preview')),
      active
        ? null
        : h(
            Btn,
            { size: 'sm', icon: 'check', onClick: onActivate, disabled: busy || Boolean(locked) },
            busy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
            busy ? t('activating') : t('setActiveVersion'),
          ),
      h(IconBtn, {
        name: 'trash',
        tone: 'danger',
        label: canDelete ? t('deleteVersion') : deleteBlockedReason || t('deleteVersion'),
        title: canDelete ? t('deleteVersion') : deleteBlockedReason,
        disabled: !canDelete || Boolean(locked),
        onClick: onDelete,
      }),
    ),
  );
}

function ShotPanel({
  t,
  project,
  shot,
  index,
  totalShots,
  assetsById,
  engineState,
  generations,
  jobs,
  preview,
  nowTick,
  onSelectShot,
  onPatchShot,
  onBeginTextEdit,
  onCommitTextEdit,
  onOpenPrompt,
  promptBusy,
  onGenerateShot,
  generateError,
  onCancelJob,
  onRetryJob,
  onActivate,
  activateBusyId,
  actionError,
  onCreateDraftAsset,
  onRecheckPreview,
  onReestimate,
  reestimating,
  planBusy,
  onDeleteVersion,
  locked,
}) {
  const [picker, setPicker] = useState(null);
  const [viewGenId, setViewGenId] = useState(null);
  // String draft for the duration input: clearing the field or typing an
  // intermediate value must not immediately clamp to 1/30; the numeric value is
  // committed only when the draft is a valid integer, and normalised on blur.
  const [durationDraft, setDurationDraft] = useState(() => String(shot.plannedDurationSec));
  const durationFocusedRef = useRef(false);
  const shotId = shot.id;

  useEffect(() => {
    setViewGenId(null);
  }, [shot.id]);

  useEffect(() => {
    // Keep the draft in sync with external changes (timeline drag-resize,
    // undo/redo, shot switch) unless the user is currently editing it.
    if (!durationFocusedRef.current) setDurationDraft(String(shot.plannedDurationSec));
  }, [shot.id, shot.plannedDurationSec]);

  useEffect(() => {
    // A previewed version can be deleted from the version list; fall back to
    // the current active preview when the viewed generation no longer exists.
    if (viewGenId && !shotGenerations(generations, shotId).some((entry) => entry.id === viewGenId)) setViewGenId(null);
  }, [viewGenId, generations, shotId]);

  const previewForShot = preview && preview.shotId === shotId ? preview : null;
  const allGens = shotGenerations(generations, shotId).slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const videoList = allGens.filter((entry) => entry.kind === 'video');
  const keyframeList = allGens.filter((entry) => entry.kind === 'keyframe');
  const activeVideo = activeGeneration(generations, shotId, 'video');
  const activeKeyframe = activeGeneration(generations, shotId, 'keyframe');
  const activeJob = activeJobForShot(jobs, shotId);
  const latestJob = latestJobForShot(jobs, shotId);
  const failedJob = !activeJob && latestJob && (latestJob.status === 'failed' || latestJob.status === 'cancelled') ? latestJob : null;
  const fingerprint = previewForShot && previewForShot.phase === 'ready' && previewForShot.compiled ? previewForShot.compiled.inputFingerprint : null;
  // Host computes stale with the right fingerprint scheme (resolved-v1 for new
  // records, legacy revision comparison for old ones); only fall back to the
  // local comparison when a mock/older payload has no boolean stale flag.
  const isStale = (generation) => {
    if (generation && typeof generation.stale === 'boolean') return generation.stale;
    return Boolean(fingerprint && generation && generation.inputFingerprint && generation.inputFingerprint !== fingerprint);
  };
  const assetVariants = shot.assetVariants && typeof shot.assetVariants === 'object' && !Array.isArray(shot.assetVariants) ? shot.assetVariants : {};
  const setAssetVariant = (assetId, variantId) => {
    if (locked) return;
    const next = Object.assign({}, assetVariants);
    if (variantId) next[assetId] = variantId;
    else delete next[assetId];
    onPatchShot(shotId, { assetVariants: next }, { history: true });
  };
  const namedSelections = shotAssetSelections(shot, assetsById).filter((entry) => !entry.isDefault && entry.variantName);
  const durationMode = shotDurationMode(shot);
  const activeJobsForShot = (Array.isArray(jobs) ? jobs : []).filter((job) => job && job.shotId === shotId && isActiveJob(job));
  const deleteInfoFor = (generation) => {
    if (generation.kind !== 'keyframe') return { canDelete: true, reason: '' };
    const reasons = [];
    if (allGens.some((entry) => entry.kind === 'video' && entry.parentId === generation.id)) reasons.push(t('versionDeleteBlockedVideo'));
    if (activeJobsForShot.some((job) => job.keyframeGenerationId === generation.id || job.videoGenerationId === generation.id)) reasons.push(t('versionDeleteBlockedJob'));
    return { canDelete: reasons.length === 0, reason: reasons.join(' / ') };
  };
  const viewGen = viewGenId ? allGens.find((entry) => entry.id === viewGenId) || null : null;
  const defaultPreviewGen = activeVideo || activeKeyframe || null;
  const previewGen = viewGen || defaultPreviewGen;
  const viewingNonDefault = Boolean(viewGen && (!defaultPreviewGen || viewGen.id !== defaultPreviewGen.id));

  const mode = shot.generationMode === 'direct' ? 'direct' : 'keyframe';
  const referenceOptions = boundReferenceOptions(shot, assetsById);
  const referenceState = effectiveReferenceIds(shot, assetsById);
  const refLimit = maxReferenceCount(previewForShot, mode, engineState);
  const legacyRefsBlocked = Boolean(
    referenceOptions.length &&
      referenceState.ids.length &&
      engineState &&
      engineState.capabilities &&
      ((mode === 'keyframe' && engineState.capabilities.image && engineState.capabilities.image.referenceImages === false) ||
        (mode === 'direct' && engineState.capabilities.video && engineState.capabilities.video.referenceImages === false)),
  );
  const legacyKeyframeOnlyNote = Boolean(
    mode === 'keyframe' &&
      engineState &&
      engineState.capabilities &&
      engineState.capabilities.image &&
      engineState.capabilities.image.referenceImages === true &&
      engineState.capabilities.video &&
      engineState.capabilities.video.referenceImages === false,
  );

  const issues = [];
  if (!(shot.description || '').trim()) issues.push({ key: 'desc', text: t('issueDescriptionRequired') });
  // AUTO shots are re-estimated right before generation and the server emits a
  // warning instead of blocking; only fixed durations are checked locally.
  if (durationMode === 'fixed' && !durationSupported(engineState, shot.plannedDurationSec)) {
    const caps = videoCapabilitiesOf(engineState);
    const min = caps && Number.isFinite(caps.minDuration) ? caps.minDuration : 4;
    const max = caps && Number.isFinite(caps.maxDuration) ? caps.maxDuration : 15;
    issues.push({ key: 'duration', text: tr(t, 'issueDurationUnsupported', { duration: shot.plannedDurationSec, min, max }) });
  }
  if (legacyRefsBlocked) issues.push({ key: 'legacy-refs', text: mode === 'direct' ? t('issueLegacyVideoRefs') : t('issueLegacyImageRefs') });
  if (refLimit > 0 && referenceState.ids.length > refLimit) {
    issues.push({ key: 'ref-limit', text: tr(t, 'issueRefOverLimit', { count: referenceState.ids.length, limit: refLimit }) });
  }
  const validatorReady = Boolean(previewForShot && previewForShot.phase === 'ready' && previewForShot.validator);
  const validatorErrors = validatorReady && Array.isArray(previewForShot.validator.errors) ? previewForShot.validator.errors : [];
  const validatorWarnings = validatorReady && Array.isArray(previewForShot.validator.warnings) ? previewForShot.validator.warnings : [];
  const compiledWarnings =
    validatorReady && previewForShot.compiled && Array.isArray(previewForShot.compiled.warnings)
      ? previewForShot.compiled.warnings
          .map((entry) => (typeof entry === 'string' ? entry : entry && (entry.message || entry.code) ? entry.message || entry.code : ''))
          .filter(Boolean)
      : [];
  const panelWarnings = [];
  for (const entry of validatorWarnings.concat(compiledWarnings)) {
    if (entry && panelWarnings.indexOf(entry) === -1) panelWarnings.push(entry);
  }
  const generateDisabled = Boolean(activeJob) || Boolean(planBusy) || Boolean(locked) || issues.length > 0 || (validatorReady && previewForShot.validator.canGenerate === false);
  const firstIssue = planBusy || locked
    ? t('planBusy')
    : (validatorReady && validatorErrors[0]) || (issues[0] && issues[0].text) || (previewForShot && previewForShot.phase === 'error' ? tr(t, 'validatorCheckFailedShort', { message: previewForShot.error || '' }) : '');
  const generateLabel = activeVideo ? t('regenerateShot') : t('generateShot');
  const elapsed = activeJob ? Math.max(0, nowTick - Date.parse(activeJob.startedAt || activeJob.createdAt)) : 0;
  const boundCharacters = (shot.characterIds || []).map((id) => assetsById[id]).filter(Boolean);
  const dialogue = Array.isArray(shot.dialogue) ? shot.dialogue : [];
  const canAddDialogue = dialogue.length < 20;
  const caps = videoCapabilitiesOf(engineState);
  const durationInvalid = !durationSupported(engineState, shot.plannedDurationSec);
  const canReestimate = durationMode === 'auto' && !activeJob && !planBusy && !locked;

  const openPicker = (config) => {
    if (locked) return;
    setPicker(config);
  };

  // Only local preview selection; blocked while the board is locked so no
  // version/preview state can drift during a plan merge.
  const previewVersion = (id) => {
    if (!locked) setViewGenId(id);
  };

  const confirmPicker = (config, ids) => {
    const current = shot[config.field];
    if (config.multiple) {
      const next = Array.isArray(current) ? current.slice() : [];
      if (config.ordered) {
        const selected = ids.filter((id) => id);
        onPatchShot(shotId, { [config.field]: selected }, { history: true });
      } else {
        for (const id of ids) if (next.indexOf(id) === -1) next.push(id);
        onPatchShot(shotId, { [config.field]: next }, { history: true });
      }
    } else {
      onPatchShot(shotId, { [config.field]: ids.length ? ids[0] : null }, { history: true });
    }
    setPicker(null);
  };

  const removeBinding = (field, id, multiple) => {
    if (multiple) {
      const current = Array.isArray(shot[field]) ? shot[field] : [];
      onPatchShot(shotId, { [field]: current.filter((entry) => entry !== id) }, { history: true });
    } else {
      onPatchShot(shotId, { [field]: null }, { history: true });
    }
  };

  const moveBinding = (field, id, delta) => {
    const current = Array.isArray(shot[field]) ? shot[field].slice() : [];
    const from = current.indexOf(id);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= current.length) return;
    const next = current.slice();
    const moved = next.splice(from, 1)[0];
    next.splice(to, 0, moved);
    onPatchShot(shotId, { [field]: next }, { history: true });
  };

  const patchText = (patch) => onPatchShot(shotId, patch, { history: false });

  const normalizeDurationDraft = () => {
    const raw = String(durationDraft).trim();
    const parsed = Number(raw);
    if (raw !== '' && Number.isFinite(parsed)) {
      const next = Math.min(AVS_SHOT_MAX, Math.max(AVS_SHOT_MIN, Math.round(parsed)));
      if (next !== shot.plannedDurationSec) patchText({ plannedDurationSec: next });
      setDurationDraft(String(next));
    } else {
      // Empty/invalid → restore the last committed value, never clamp to 1.
      setDurationDraft(String(shot.plannedDurationSec));
    }
  };

  const updateDialogue = (dialogueIndex, patch, history) => {
    const next = dialogue.map((entry, entryIndex) => (entryIndex === dialogueIndex ? Object.assign({}, entry, patch) : entry));
    onPatchShot(shotId, { dialogue: next }, { history: Boolean(history) });
  };

  const addDialogue = () => {
    if (locked) return;
    if (!canAddDialogue) return;
    onPatchShot(shotId, { dialogue: dialogue.concat([newDialogue()]) }, { history: true });
  };

  const removeDialogue = (dialogueIndex) => {
    if (locked) return;
    onPatchShot(shotId, { dialogue: dialogue.filter((entry, entryIndex) => entryIndex !== dialogueIndex) }, { history: true });
  };

  const toggleReference = (mediaId) => {
    if (locked) return;
    onPatchShot(shotId, { referenceMediaIds: toggleReferenceId(shot, assetsById, mediaId) }, { history: true });
  };

  const handleRetry = (job) => {
    if (locked) return;
    if (job) onRetryJob(job);
  };

  const stepDone = (step) => {
    if (!activeJob) return false;
    if (activeJob.status === 'queued') return false;
    if (step === 'keyframe') return activeJob.stage === 'video' || activeJob.stage === 'done';
    return activeJob.stage === 'done';
  };
  const stepActive = (step) => {
    if (!activeJob || activeJob.status === 'queued') return false;
    if (step === 'keyframe') return activeJob.stage === 'keyframe';
    return activeJob.stage === 'video';
  };

  return h(
    'div',
    { className: 'avs-shot-panel-inner' },
    h(
      'div',
      { className: 'avs-panel-head' },
      h(
        'div',
        { className: 'avs-panel-title' },
        h('span', { className: 'avs-panel-index' }, String(index + 1).padStart(2, '0')),
        h('div', null, h('strong', null, tr(t, 'shotPanelTitle', { n: index + 1 })), h('span', { className: 'avs-hint' }, tr(t, 'shotPanelOf', { n: totalShots }))),
      ),
      h(
        'div',
        { className: 'avs-panel-nav' },
        h(IconBtn, { name: 'chevronLeft', label: t('previousShot'), onClick: () => onSelectShot(shotId, -1), disabled: index <= 0 || Boolean(locked) }),
        h(IconBtn, { name: 'chevronRight', label: t('nextShot'), onClick: () => onSelectShot(shotId, 1), disabled: index >= totalShots - 1 || Boolean(locked) }),
      ),
    ),
    h(
      'div',
      { className: 'avs-panel-statusline' },
      h(Badge, { tone: shotStatusTone(deriveShotStatus(shot, jobs, generations).key), spin: Boolean(activeJob) }, shotStatusLabel(t, deriveShotStatus(shot, jobs, generations).key)),
      activeJob
        ? h('span', { className: 'avs-hint' }, tr(t, 'jobElapsed', { elapsed: fmtElapsed(elapsed) }))
        : null,
      previewForShot && previewForShot.phase === 'loading' ? h('span', { className: 'avs-hint' }, t('validatorChecking')) : null,
    ),
    h(
      PanelSection,
      { title: t('previewSectionTitle'), hint: t('previewSectionHint') },
      previewGen
        ? h(
            'div',
            { className: 'avs-preview-block' },
            h(
              'div',
              { className: 'avs-preview-head' },
              h('span', { className: 'avs-preview-label' }, previewGen.kind === 'video' ? t('videoPreviewLabel') : t('keyframePreviewLabel')),
              viewingNonDefault
                ? h(Badge, { tone: 'warn' }, viewGen.kind === 'keyframe' && viewGen.active ? t('previewingKeyframe') : t('previewingOldVersion'))
                : previewGen.active
                  ? h(Badge, { tone: 'success' }, t('versionCurrent'))
                  : null,
              viewingNonDefault
                ? h(Btn, { size: 'sm', variant: 'ghost', icon: 'undo', onClick: () => previewVersion(null), disabled: Boolean(locked) }, t('backToCurrent'))
                : null,
            ),
            previewGen.kind === 'video'
              ? generationVideoUrl(previewGen)
                ? h('video', {
                    key: previewGen.id,
                    className: 'avs-preview-video',
                    controls: true,
                    playsInline: true,
                    preload: 'metadata',
                    src: generationVideoUrl(previewGen),
                    poster: previewGen.posterUrl || undefined,
                  })
                : h('div', { className: 'avs-preview-empty' }, h(Glyph, { name: 'film', size: 20 }), h('span', null, t('previewNoFile')))
              : generationImageUrl(previewGen)
                ? h('img', {
                    key: previewGen.id,
                    className: 'avs-preview-image',
                    src: generationImageUrl(previewGen),
                    alt: t('keyframePreviewLabel'),
                    onError: (event) => {
                      event.currentTarget.style.display = 'none';
                    },
                  })
                : h('div', { className: 'avs-preview-empty' }, h(Glyph, { name: 'image', size: 20 }), h('span', null, t('previewNoFile'))),
            h(
              'div',
              { className: 'avs-preview-meta' },
              h('span', null, fmtDateTime(previewGen.createdAt)),
              previewGen.model ? h('span', null, previewGen.model) : null,
              previewGen.params && previewGen.params.durationSec ? h('span', null, previewGen.params.durationSec + 's') : null,
              previewGen.params && previewGen.params.resolution ? h('span', null, previewGen.params.resolution) : null,
              isStale(previewGen) ? h(Badge, { tone: 'warn', icon: 'warning' }, t('statusChanged')) : null,
            ),
            activeVideo && activeKeyframe
              ? h(
                  'div',
                  { className: 'avs-firstframe-row' },
                  h('span', { className: 'avs-hint' }, t('activeKeyframeLabel')),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'avs-firstframe-thumb' + (previewGen.id === activeKeyframe.id ? ' is-active' : ''),
                      title: t('previewKeyframe'),
                      disabled: Boolean(locked),
                      onClick: () => previewVersion(activeKeyframe.id),
                    },
                    generationImageUrl(activeKeyframe)
                      ? h('img', { src: generationImageUrl(activeKeyframe), alt: t('activeKeyframeLabel'), loading: 'lazy' })
                      : h(Glyph, { name: 'image', size: 14 }),
                  ),
                )
              : null,
          )
        : h(
            'div',
            { className: 'avs-preview-empty' },
            h(Glyph, { name: 'film', size: 22 }),
            h('span', null, t('noPreviewYet')),
            h('span', { className: 'avs-hint' }, t('noPreviewHint')),
          ),
    ),
    h(
      PanelSection,
      { title: tr(t, 'versionsTitle', { n: allGens.length }), hint: t('versionsHint') },
      videoList.length || keyframeList.length
        ? h(
            'div',
            { className: 'avs-versions' },
            videoList.length
              ? h(
                  'div',
                  { className: 'avs-version-group' },
                  h('div', { className: 'avs-version-group-title' }, h('strong', null, tr(t, 'videoVersions', { n: videoList.length }))),
                  videoList.map((generation) =>
                    (() => {
                      const del = deleteInfoFor(generation);
                      return h(VersionRow, {
                        key: generation.id,
                        t,
                        generation,
                        active: Boolean(generation.active),
                        stale: isStale(generation),
                        previewing: Boolean(previewGen && previewGen.id === generation.id),
                        busy: activateBusyId === generation.id,
                        canDelete: del.canDelete,
                        deleteBlockedReason: del.reason,
                        onPreview: () => previewVersion(generation.id),
                        onActivate: () => onActivate(generation),
                        onDelete: () => onDeleteVersion(generation),
                        locked: Boolean(locked),
                      });
                    })(),
                  ),
                )
              : null,
            keyframeList.length
              ? h(
                  'div',
                  { className: 'avs-version-group' },
                  h('div', { className: 'avs-version-group-title' }, h('strong', null, tr(t, 'keyframeVersions', { n: keyframeList.length }))),
                  keyframeList.map((generation) =>
                    (() => {
                      const del = deleteInfoFor(generation);
                      return h(VersionRow, {
                        key: generation.id,
                        t,
                        generation,
                        active: Boolean(generation.active),
                        stale: isStale(generation),
                        previewing: Boolean(previewGen && previewGen.id === generation.id),
                        busy: activateBusyId === generation.id,
                        canDelete: del.canDelete,
                        deleteBlockedReason: del.reason,
                        onPreview: () => previewVersion(generation.id),
                        onActivate: () => onActivate(generation),
                        onDelete: () => onDeleteVersion(generation),
                        locked: Boolean(locked),
                      });
                    })(),
                  ),
                )
              : null,
          )
        : h('div', { className: 'avs-hint' }, t('versionsEmpty')),
    ),
    activeJob
      ? h(
          'div',
          { className: 'avs-jobcard', role: 'status', 'aria-live': 'polite' },
          h(
            'div',
            { className: 'avs-jobcard-head' },
            h('span', { className: 'avs-spinner', 'aria-hidden': 'true' }),
            h('strong', null, jobStageLabel(t, activeJob)),
            h('span', { className: 'avs-jobcard-elapsed' }, tr(t, 'jobElapsed', { elapsed: fmtElapsed(elapsed) })),
            h(Btn, { size: 'sm', icon: 'close', onClick: () => onCancelJob(activeJob), disabled: Boolean(locked) }, t('cancelJob')),
          ),
          activeJob.mode === 'keyframe'
            ? h(
                'div',
                { className: 'avs-jobsteps' },
                h('span', { className: 'avs-jobstep' + (stepDone('keyframe') ? ' is-done' : stepActive('keyframe') ? ' is-active' : '') }, t('jobStepKeyframe')),
                h('span', { className: 'avs-jobstep-arrow', 'aria-hidden': 'true' }, '→'),
                h('span', { className: 'avs-jobstep' + (stepDone('video') ? ' is-done' : stepActive('video') ? ' is-active' : '') }, t('jobStepVideo')),
              )
            : h('div', { className: 'avs-jobsteps' }, h('span', { className: 'avs-jobstep' + (stepActive('video') ? ' is-active' : '') }, t('jobStepDirect'))),
          h('div', { className: 'avs-jobcard-progress', 'aria-hidden': 'true' }, h('span', null)),
          h('p', { className: 'avs-hint' }, t('jobCancelHint')),
        )
      : null,
    failedJob
      ? h(
          'div',
          { className: 'avs-form-error avs-joberror', role: 'alert' },
          h(
            'div',
            { className: 'avs-joberror-body' },
            h('strong', null, failedJob.status === 'cancelled' ? t('jobCancelledTitle') : t('jobFailedTitle')),
            h('p', null, jobErrorText(failedJob) || t('jobFailedNoMessage')),
            h('span', { className: 'avs-hint' }, tr(t, 'jobFailedMeta', { model: failedJob.model || '—', time: fmtDateTime(failedJob.finishedAt || failedJob.updatedAt) })),
          ),
          h(Btn, { size: 'sm', icon: 'refresh', onClick: () => handleRetry(failedJob), disabled: Boolean(locked) }, t('retryJob')),
        )
      : null,
    h(
      PanelSection,
      { title: t('contentSectionTitle'), hint: t('contentSectionHint') },
      h(
        Field,
        { id: 'avs-shot-title', label: t('fieldTitle') },
        h('input', {
          id: 'avs-shot-title',
          className: 'avs-input',
          value: shot.title || '',
          maxLength: 120,
          placeholder: t('fieldTitlePlaceholder'),
          disabled: Boolean(locked),
          onFocus: onBeginTextEdit,
          onBlur: onCommitTextEdit,
          onChange: (event) => patchText({ title: event.target.value }),
        }),
      ),
      h(
        Field,
        {
          id: 'avs-shot-description',
          label: t('fieldDescription'),
          required: true,
          hint: tr(t, 'charCount', { n: (shot.description || '').length, max: 4000 }),
          error: !(shot.description || '').trim() ? t('issueDescriptionRequired') : '',
        },
        h('textarea', {
          id: 'avs-shot-description',
          className: 'avs-textarea',
          rows: 5,
          maxLength: 4000,
          value: shot.description || '',
          placeholder: t('fieldDescriptionPlaceholder'),
          'aria-required': 'true',
          disabled: Boolean(locked),
          onFocus: onBeginTextEdit,
          onBlur: onCommitTextEdit,
          onChange: (event) => patchText({ description: event.target.value }),
        }),
      ),
      h(
        Field,
        { id: 'avs-shot-camera', label: t('fieldCamera'), hint: tr(t, 'charCount', { n: (shot.camera || '').length, max: 500 }) },
        h('textarea', {
          id: 'avs-shot-camera',
          className: 'avs-textarea',
          rows: 2,
          maxLength: 500,
          value: shot.camera || '',
          placeholder: t('fieldCameraPlaceholder'),
          disabled: Boolean(locked),
          onFocus: onBeginTextEdit,
          onBlur: onCommitTextEdit,
          onChange: (event) => patchText({ camera: event.target.value }),
        }),
      ),
      h(
        Field,
        {
          id: 'avs-shot-duration',
          label: t('fieldDuration'),
          hint:
            durationMode === 'auto'
              ? t('durationModeHint')
              : caps
                ? tr(t, 'durationAllowedHint', {
                    min: caps.minDuration !== undefined ? caps.minDuration : 4,
                    max: caps.maxDuration !== undefined ? caps.maxDuration : 15,
                  })
                : t('durationHint'),
        },
        h(
          'div',
          { className: 'avs-duration-modes', role: 'radiogroup', 'aria-label': t('fieldDurationMode') },
          ['auto', 'fixed'].map((entry) =>
            h(
              'button',
              {
                key: entry,
                type: 'button',
                role: 'radio',
                'aria-checked': durationMode === entry ? 'true' : 'false',
                className: 'avs-duration-mode' + (durationMode === entry ? ' is-active' : ''),
                'data-duration-mode': entry,
                disabled: Boolean(locked),
                onClick: () => {
                  if (!locked && durationMode !== entry) onPatchShot(shotId, { durationMode: entry }, { history: true });
                },
              },
              entry === 'auto' ? t('durationModeAutoShort') : t('durationModeFixedShort'),
            ),
          ),
        ),
        durationMode === 'auto'
          ? h(
              'div',
              { className: 'avs-auto-duration' },
              h(
                'div',
                { className: 'avs-auto-duration-head' },
                h(
                  'strong',
                  { className: 'avs-auto-duration-value', 'data-auto-estimate': String(shot.plannedDurationSec) },
                  tr(t, 'autoEstimateCurrent', { seconds: fmtSeconds(shot.plannedDurationSec) }),
                ),
                h(
                  Btn,
                  {
                    size: 'sm',
                    icon: 'refresh',
                    onClick: onReestimate,
                    disabled: !canReestimate,
                    title: activeJob ? t('reestimateBlockedActiveJob') : t('reestimate'),
                  },
                  reestimating ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
                  reestimating ? t('reestimating') : t('reestimate'),
                ),
              ),
              h('p', { className: 'avs-hint' }, t('autoEstimateHint')),
              durationInvalid
                ? h('p', { className: 'avs-hint avs-auto-invalid', role: 'note' }, h(Glyph, { name: 'warning', size: 13 }), t('autoDurationInvalidHint'))
                : null,
              activeJob ? h('p', { className: 'avs-hint avs-auto-blocked' }, t('reestimateBlockedActiveJob')) : null,
            )
          : h(
              'div',
              { className: 'avs-duration-row' },
              h('input', {
                id: 'avs-shot-duration',
                className: 'avs-input avs-input-narrow',
                type: 'number',
                min: AVS_SHOT_MIN,
                max: AVS_SHOT_MAX,
                step: 1,
                value: durationDraft,
                disabled: Boolean(locked),
                onFocus: () => {
                  durationFocusedRef.current = true;
                  onBeginTextEdit();
                },
                onBlur: () => {
                  durationFocusedRef.current = false;
                  normalizeDurationDraft();
                  onCommitTextEdit();
                },
                onChange: (event) => {
                  const raw = event.target.value;
                  setDurationDraft(raw);
                  const trimmed = String(raw).trim();
                  if (trimmed === '') return;
                  const parsed = Number(trimmed);
                  if (Number.isInteger(parsed) && parsed >= AVS_SHOT_MIN && parsed <= AVS_SHOT_MAX) {
                    patchText({ plannedDurationSec: parsed });
                  }
                },
              }),
              h('span', { className: 'avs-hint' }, t('secondsUnit')),
              durationInvalid ? h(Badge, { tone: 'warn', icon: 'warning' }, t('durationUnsupportedBadge')) : null,
            ),
      ),
    ),
    h(
      PanelSection,
      { title: t('dialogueSectionTitle'), hint: t('dialogueSectionHint') },
      dialogue.length
        ? h(
            'div',
            { className: 'avs-dialogues' },
            dialogue.map((entry, dialogueIndex) =>
              h(
                'div',
                { key: entry.id || dialogueIndex, className: 'avs-dialogue-row' },
                h(
                  'div',
                  { className: 'avs-dialogue-head' },
                  h('span', { className: 'avs-dialogue-n' }, tr(t, 'dialogueN', { n: dialogueIndex + 1 })),
          h(
            'select',
            {
              className: 'avs-select avs-select-grow',
              value: entry.speakerId || '',
              'aria-label': tr(t, 'dialogueSpeakerLabel', { n: dialogueIndex + 1 }),
              disabled: Boolean(locked),
              onChange: (event) => updateDialogue(dialogueIndex, { speakerId: event.target.value || null }, true),
                    },
                    h('option', { value: '' }, t('speakerNarration')),
                    boundCharacters.map((asset) => h('option', { key: asset.id, value: asset.id }, asset.name || t('unknownAsset'))),
                  ),
                h(IconBtn, { name: 'trash', label: tr(t, 'dialogueRemoveLabel', { n: dialogueIndex + 1 }), tone: 'danger', onClick: () => removeDialogue(dialogueIndex), disabled: Boolean(locked) }),
                ),
                h('textarea', {
                  className: 'avs-textarea',
                  rows: 2,
                  maxLength: 1000,
                  value: entry.text || '',
                  placeholder: t('dialogueTextPlaceholder'),
                  'aria-label': tr(t, 'dialogueTextLabel', { n: dialogueIndex + 1 }),
                  disabled: Boolean(locked),
                  onFocus: onBeginTextEdit,
                  onBlur: onCommitTextEdit,
                  onChange: (event) => updateDialogue(dialogueIndex, { text: event.target.value }, false),
                }),
                h('input', {
                  className: 'avs-input',
                  maxLength: 200,
                  value: entry.delivery || '',
                  placeholder: t('dialogueDeliveryPlaceholder'),
                  'aria-label': tr(t, 'dialogueDeliveryLabel', { n: dialogueIndex + 1 }),
                  disabled: Boolean(locked),
                  onFocus: onBeginTextEdit,
                  onBlur: onCommitTextEdit,
                  onChange: (event) => updateDialogue(dialogueIndex, { delivery: event.target.value }, false),
                }),
              ),
            ),
          )
        : h('div', { className: 'avs-hint avs-dialogue-empty' }, t('dialogueEmpty')),
      h(
        'div',
        { className: 'avs-dialogue-add' },
        h(Btn, { size: 'sm', icon: 'plus', onClick: addDialogue, disabled: !canAddDialogue || Boolean(locked), title: canAddDialogue ? t('addDialogueHint') : t('dialogueLimitHint') }, t('addDialogue')),
        h('span', { className: 'avs-hint' }, tr(t, 'dialogueCount', { n: dialogue.length, max: 20 })),
      ),
    ),
    h(
      PanelSection,
      { title: t('bindingSectionTitle'), hint: t('bindingSectionHint') },
      h(AssetBindingField, {
        t,
        locked: Boolean(locked),
        assetVariants,
        onVariantChange: setAssetVariant,
        label: t('fieldCharacters'),
        ids: shot.characterIds || [],
        assetsById,
        reorder: true,
        emptyText: t('noCharacters'),
        pickLabel: t('chooseCharacters'),
        onPick: () =>
          openPicker({
            field: 'characterIds',
            multiple: true,
            ordered: true,
            kinds: ['character'],
            title: t('pickerTitleCharacters'),
          }),
        onRemove: (id) => removeBinding('characterIds', id, true),
        onMove: (id, delta) => moveBinding('characterIds', id, delta),
        hint: t('charactersOrderHint'),
      }),
      h(AssetBindingField, {
        t,
        locked: Boolean(locked),
        assetVariants,
        onVariantChange: setAssetVariant,
        label: t('fieldScene'),
        ids: shot.sceneId ? [shot.sceneId] : [],
        assetsById,
        emptyText: t('noScene'),
        pickLabel: t('chooseScene'),
        onPick: () =>
          openPicker({
            field: 'sceneId',
            multiple: false,
            kinds: ['scene'],
            title: t('pickerTitleScene'),
          }),
        onRemove: () => removeBinding('sceneId', shot.sceneId, false),
      }),
      h(AssetBindingField, {
        t,
        locked: Boolean(locked),
        assetVariants,
        onVariantChange: setAssetVariant,
        label: t('fieldProps'),
        ids: shot.propIds || [],
        assetsById,
        reorder: true,
        emptyText: t('noProps'),
        pickLabel: t('chooseProps'),
        onPick: () =>
          openPicker({
            field: 'propIds',
            multiple: true,
            ordered: true,
            kinds: ['prop'],
            title: t('pickerTitleProps'),
          }),
        onRemove: (id) => removeBinding('propIds', id, true),
        onMove: (id, delta) => moveBinding('propIds', id, delta),
      }),
      h(AssetBindingField, {
        t,
        locked: Boolean(locked),
        assetVariants,
        onVariantChange: setAssetVariant,
        label: t('fieldExtras'),
        ids: shot.extraAssetIds || [],
        assetsById,
        reorder: true,
        emptyText: t('noExtras'),
        pickLabel: t('chooseExtras'),
        onPick: () =>
          openPicker({
            field: 'extraAssetIds',
            multiple: true,
            ordered: true,
            kinds: ['style', 'other'],
            title: t('pickerTitleExtras'),
          }),
        onRemove: (id) => removeBinding('extraAssetIds', id, true),
        onMove: (id, delta) => moveBinding('extraAssetIds', id, delta),
        hint: t('extrasHint'),
      }),
    ),
    h(
      PanelSection,
      { title: t('referenceSectionTitle'), hint: t('referenceSectionHint') },
      h(
        'div',
        { className: 'avs-ref-head' },
        h(
          'span',
          { className: 'avs-ref-mode' },
          h(Badge, { tone: referenceState.mode === 'none' ? 'idle' : referenceState.mode === 'auto' ? 'brand' : 'warn' }, referenceState.mode === 'auto' ? t('refModeAuto') : referenceState.mode === 'none' ? t('refModeNone') : t('refModeCustom')),
          h('span', { className: 'avs-hint' }, tr(t, 'refCountLabel', { n: referenceState.ids.length })),
          refLimit > 0 ? h('span', { className: 'avs-hint' }, tr(t, 'refLimitLabel', { n: refLimit })) : null,
        ),
        h(
          'div',
          { className: 'avs-ref-actions' },
          referenceOptions.length > 1
            ? h(
                Btn,
                {
                  size: 'sm',
                  variant: 'ghost',
                  icon: 'check',
                  onClick: () => onPatchShot(shotId, { referenceMediaIds: allReferenceIds(shot, assetsById) }, { history: true }),
                  disabled: Boolean(locked) || (referenceState.mode === 'custom' && referenceState.ids.length === referenceOptions.length),
                },
                t('refSelectAll'),
              )
            : null,
          h(
            Btn,
            { size: 'sm', variant: 'ghost', icon: 'undo', onClick: () => onPatchShot(shotId, { referenceMediaIds: null }, { history: true }), disabled: Boolean(locked) || referenceState.mode === 'auto' || shot.referenceMediaIds === null },
            t('refRestoreAuto'),
          ),
          h(
            Btn,
            { size: 'sm', variant: 'ghost', icon: 'close', onClick: () => onPatchShot(shotId, { referenceMediaIds: [] }, { history: true }), disabled: Boolean(locked) || referenceState.mode === 'none' },
            t('refUseNone'),
          ),
        ),
      ),
      referenceOptions.length
        ? h(
            'div',
            { className: 'avs-ref-list' },
            referenceOptions.map((option) =>
              h(
                'label',
                { key: option.mediaId, className: 'avs-ref-row' + (referenceState.ids.indexOf(option.mediaId) !== -1 ? ' is-checked' : '') },
                h('input', {
                  type: 'checkbox',
                  checked: referenceState.ids.indexOf(option.mediaId) !== -1,
                  disabled: Boolean(locked),
                  onChange: () => toggleReference(option.mediaId),
                }),
                option.url
                  ? h('img', { className: 'avs-ref-thumb', src: option.url, alt: '', loading: 'lazy' })
                  : h('span', { className: 'avs-ref-thumb is-empty' }, h(Glyph, { name: 'image', size: 14 })),
                h(
                  'span',
                  { className: 'avs-ref-copy' },
                  h('span', { className: 'avs-ref-name' }, option.assetName || t('unknownAsset')),
                  h('span', { className: 'avs-ref-sub' }, [assetKindLabel(t, option.assetKind), option.role || t('referenceNoRole'), option.caption || ''].filter(Boolean).join(' · ')),
                ),
              ),
            ),
          )
        : h('div', { className: 'avs-hint' }, t('refNoImages')),
      referenceState.mode === 'auto'
        ? h(
            'p',
            { className: 'avs-hint avs-ref-auto-note' },
            t('refAutoNote'),
            namedSelections.length
              ? ' ' + tr(t, 'refAutoConfigsNote', { list: namedSelections.map((entry) => entry.assetName + ' → ' + entry.variantName).join(t('listSeparator')) })
              : null,
          )
        : null,
      referenceState.mode === 'custom' ? h('p', { className: 'avs-hint avs-ref-custom-note' }, t('refCustomNote')) : null,
      referenceState.mode === 'none' ? h('p', { className: 'avs-hint avs-ref-none-note' }, t('refNoneNote')) : null,
      legacyKeyframeOnlyNote && referenceState.ids.length ? h('p', { className: 'avs-hint avs-ref-warn' }, t('legacyKeyframeRefNote')) : null,
      refLimit > 0 && referenceState.ids.length > refLimit
        ? h('p', { className: 'avs-warning-inline', role: 'alert' }, h(Glyph, { name: 'warning', size: 13 }), tr(t, 'refOverLimit', { count: referenceState.ids.length, limit: refLimit }))
        : null,
    ),
    h(
      PanelSection,
      { title: t('modeSectionTitle'), hint: t('modeSectionHint') },
      h(
        'div',
        { className: 'avs-mode-options', role: 'radiogroup', 'aria-label': t('fieldGenerationMode') },
        ['keyframe', 'direct'].map((entry) =>
          h(
            'button',
            {
              key: entry,
              type: 'button',
              role: 'radio',
              'aria-checked': mode === entry ? 'true' : 'false',
              className: 'avs-mode-option' + (mode === entry ? ' is-active' : ''),
              disabled: Boolean(locked),
              onClick: () => {
                if (!locked && mode !== entry) onPatchShot(shotId, { generationMode: entry }, { history: true });
              },
            },
            h('span', { className: 'avs-mode-radio', 'aria-hidden': 'true' }),
            h(
              'span',
              { className: 'avs-mode-copy' },
              h('strong', null, entry === 'keyframe' ? t('modeKeyframe') : t('modeDirect')),
              h('span', { className: 'avs-hint' }, entry === 'keyframe' ? t('modeKeyframeDesc') : t('modeDirectDesc')),
            ),
          ),
        ),
      ),
      mode === 'direct' ? h('p', { className: 'avs-hint avs-mode-note' }, t('modeDirectNote')) : null,
      h('p', { className: 'avs-hint avs-mode-note' }, t('modeKeyframePriorityNote')),
    ),
    h(
      PanelSection,
      { title: t('checkSectionTitle'), hint: t('checkSectionHint'), actions: h(Btn, { size: 'sm', variant: 'ghost', icon: 'refresh', onClick: onRecheckPreview, disabled: !onRecheckPreview || Boolean(locked) || (previewForShot && previewForShot.phase === 'loading') }, t('recheck')) },
      previewForShot && previewForShot.phase === 'loading'
        ? h('div', { className: 'avs-check-line' }, h('span', { className: 'avs-spinner', 'aria-hidden': 'true' }), h('span', { className: 'avs-hint' }, t('validatorChecking')))
        : previewForShot && previewForShot.phase === 'error'
          ? h(
              'div',
              { className: 'avs-form-error', role: 'alert' },
              h('div', null, h('strong', null, t('validatorCheckFailed')), h('p', null, previewForShot.error || '')),
              h(Btn, { size: 'sm', icon: 'refresh', onClick: onRecheckPreview, disabled: Boolean(locked) }, t('retry')),
            )
          : null,
      validatorReady
        ? h(
            'div',
            { className: 'avs-check-line' },
            h(Badge, { tone: previewForShot.validator.canGenerate ? 'success' : 'error', icon: previewForShot.validator.canGenerate ? 'check' : 'warning' }, previewForShot.validator.canGenerate ? t('validatorCanGenerate') : t('validatorCannotGenerate')),
            h('span', { className: 'avs-hint' }, t('validatorHint')),
          )
        : null,
      validatorReady && validatorErrors.length
        ? h(
            'div',
            { className: 'avs-form-error', role: 'alert' },
            h('div', null, h('strong', null, t('validatorErrorsTitle')), h('ul', null, validatorErrors.map((entry, errorIndex) => h('li', { key: errorIndex }, entry)))),
          )
        : null,
      !validatorReady && issues.length
        ? h(
            'div',
            { className: 'avs-warningbox', role: 'alert' },
            h('div', null, h('strong', null, t('localIssuesTitle')), h('ul', null, issues.map((issue) => h('li', { key: issue.key }, issue.text)))),
          )
        : null,
      validatorReady && panelWarnings.length
        ? h(
            'div',
            { className: 'avs-warningbox' },
            h('div', null, h('strong', null, t('warningsTitle')), h('ul', null, panelWarnings.map((entry, warningIndex) => h('li', { key: warningIndex }, entry)))),
          )
        : null,
      durationMode === 'auto' ? h('p', { className: 'avs-hint' }, t('generateAutoPlanHint')) : null,
      h('p', { className: 'avs-hint' }, mode === 'keyframe' ? t('generateCallsKeyframe') : t('generateCallsDirect')),
      h('p', { className: 'avs-hint' }, t('generateSaveFirstHint')),
    ),
    actionError || generateError
      ? h('div', { className: 'avs-form-error', role: 'alert', style: { margin: '0 14px 12px' } }, h(Glyph, { name: 'warning', size: 14 }), h('div', null, actionError || generateError))
      : null,
    h(
      'div',
      { className: 'avs-panel-foot' },
      h(
        'div',
        { className: 'avs-panel-foot-hint' },
        activeJob
          ? h('span', null, tr(t, 'footerJobHint', { stage: jobStageLabel(t, activeJob) }))
          : planBusy
            ? h('span', null, t('planBusy'))
          : generateDisabled
            ? h('span', { className: 'avs-foot-error', title: firstIssue }, firstIssue || t('generateDisabledHint'))
            : h('span', null, activeVideo ? t('footerRegenerateHint') : t('footerGenerateHint')),
      ),
      h(
        'div',
        { className: 'avs-panel-foot-actions' },
        h(
          Btn,
          { icon: 'doc', onClick: onOpenPrompt, disabled: promptBusy || Boolean(locked), title: t('openPromptHint') },
          promptBusy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          promptBusy ? t('promptLoading') : t('openPrompt'),
        ),
        h(
          Btn,
          {
            variant: 'primary',
            icon: 'spark',
            onClick: onGenerateShot,
            disabled: generateDisabled,
            title: generateDisabled ? firstIssue || t('generateDisabledHint') : t('generateShotHint'),
          },
          planBusy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          planBusy ? t('planBusy') : activeVideo ? t('regenerateShot') : t('generateShot'),
        ),
      ),
    ),
    picker
      ? h(AssetPickerModal, {
          t,
          title: picker.title,
          kinds: picker.kinds,
          multiple: picker.multiple,
          selectedIds: picker.multiple ? shot[picker.field] || [] : shot[picker.field] ? [shot[picker.field]] : [],
          assets: Object.values(assetsById),
          onClose: () => setPicker(null),
          onConfirm: (ids) => confirmPicker(picker, ids),
          onCreateDraft: onCreateDraftAsset,
        })
      : null,
  );
}
