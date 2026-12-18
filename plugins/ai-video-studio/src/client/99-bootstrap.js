/* ── bootstrap ─────────────────────────────────────────────────────────
 * Composes the panel, registers the locale dictionaries, and claims the left
 * sidebar entry plus its matching main panel. `__test` exposes the pure
 * helpers to the Node smoke suite only; Harness ignores extra fields.
 */
return {
  inject: ['slots', 'locale'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(NS, MESSAGES), 'ai-video-studio: dictionaries');
    const t = ctx.locale.bind(NS);

    ctx.slots.inject('sidebar.panellist', () =>
      ctx.slots.register(
        {
          name: 'sidebar.panellist',
          id: 'ai-video-studio',
          order: 32,
          locale: NS,
          label: () => t('panel'),
        },
        (props) => h(AvsMark, { size: props && props.size ? props.size : 20 }),
      ),
    );

    ctx.slots.inject('main', () =>
      ctx.slots.register(
        {
          name: 'main',
          key: 'ai-video-studio',
          locale: NS,
        },
        (props) => h(AiVideoStudioApp, Object.assign({}, props, { t })),
      ),
    );
  },
  __test: {
    limits: { shotMin: AVS_SHOT_MIN, shotMax: AVS_SHOT_MAX, undoLimit: AVS_UNDO_LIMIT },
    api,
    apiRequest,
    createSaveQueue,
    deriveShotStatus,
    activeJobForShot,
    latestJobForShot,
    mergeJobs,
    boundReferenceOptions,
    autoReferenceIds,
    effectiveReferenceIds,
    toggleReferenceId,
    allReferenceIds,
    sanitizeShotBindings,
    newShot,
    duplicateShot,
    splitShot,
    reorderByDrop,
    pushHistoryStack,
    computeLayout,
    timeToX,
    computeRuler,
    formatApiError,
    fmtClock,
    fmtElapsed,
    fmtBytes,
    durationSupported,
    maxReferenceCount,
    assetRefCount,
    assetCover,
    indexAssets,
    normalizeTagName,
    tagKey,
    normalizeTagList,
    tagCatalogFromAssets,
    normalizeTagCatalog,
    effectiveDefaultReferenceImageMediaIds,
    effectiveVariantReferenceImageMediaIds,
    legacyPrimaryReferenceIds,
    assetVariantList,
    findAssetVariant,
    resolveAssetConfig,
    newVariantId,
    normalizeShotAssetVariants,
    variantUsageInfo,
    shotAssetSelections,
    filterAssetImageIds,
    shotStatusLabel,
    saveStatusLabel,
    isConflictError,
    shotDurationMode,
    normalizeShotDurationMode,
    shotDurationInfo,
    timelineDurationSec,
    computeTimelineSegments,
    segmentAtTime,
    nextPlayableSegment,
    canResizeShot,
    fmtSeconds,
    xToTime,
  },
};
