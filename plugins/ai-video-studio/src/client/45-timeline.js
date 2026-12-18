/* ── timeline ──────────────────────────────────────────────────────────
 * Storyboard toolbar, the horizontal timeline (ruler, proportional cards,
 * drag reorder, edge resize, playhead scrub) and the batch-generation
 * confirmation dialog.
 */
function TimelineToolbar({
  t,
  shots,
  totalDuration,
  selectedShot,
  selectedIndex,
  canUndo,
  canRedo,
  onAdd,
  onDuplicate,
  onSplit,
  onDelete,
  onUndo,
  onRedo,
  onGenerateSelected,
  onGenerateAll,
  pxPerSec,
  onZoom,
  planning,
  planningMode,
}) {
  const hasSelection = Boolean(selectedShot);
  const hasShots = shots.length > 0;
  const busy = Boolean(planning);
  const selectedBusy = planningMode === 'selected';
  const allBusy = planningMode === 'all';
  return h(
    'div',
    { className: 'avs-toolbar', role: 'toolbar', 'aria-label': t('toolbarLabel') },
    h(
      'div',
      { className: 'avs-toolbar-group' },
      h(Btn, { size: 'sm', icon: 'plus', onClick: onAdd, disabled: busy, title: t('addShotHint') }, t('addShot')),
      h(Btn, { size: 'sm', icon: 'copy', onClick: onDuplicate, disabled: !hasSelection || busy, title: t('duplicateShotHint') }, t('duplicateShot')),
      h(Btn, { size: 'sm', icon: 'split', onClick: onSplit, disabled: !hasSelection || busy, title: t('splitShotHint') }, t('splitShot')),
      h(Btn, { size: 'sm', variant: 'ghost', icon: 'trash', onClick: onDelete, disabled: !hasSelection || busy, title: t('deleteShotHint') }, t('deleteShot')),
    ),
    h('span', { className: 'avs-toolbar-sep', 'aria-hidden': 'true' }),
    h(
      'div',
      { className: 'avs-toolbar-group' },
      h(Btn, { size: 'sm', variant: 'ghost', icon: 'undo', onClick: onUndo, disabled: !canUndo || busy, title: t('undoHint') }, t('undo')),
      h(Btn, { size: 'sm', variant: 'ghost', icon: 'redo', onClick: onRedo, disabled: !canRedo || busy, title: t('redoHint') }, t('redo')),
    ),
    h('span', { className: 'avs-toolbar-sep', 'aria-hidden': 'true' }),
    h(
      'div',
      { className: 'avs-toolbar-group' },
      h(
        Btn,
        { size: 'sm', variant: 'primary', icon: 'spark', onClick: onGenerateSelected, disabled: !hasSelection || busy, title: t('generateSelectedHint') },
        selectedBusy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
        selectedBusy ? t('planBusy') : t('generateSelected'),
      ),
      h(
        Btn,
        { size: 'sm', icon: 'spark', onClick: onGenerateAll, disabled: !hasShots || busy, title: t('generateAllHint') },
        allBusy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
        allBusy ? t('planBusy') : t('generateAll'),
      ),
    ),
    h(
      'div',
      { className: 'avs-toolbar-right' },
      h('span', { className: 'avs-toolbar-count' }, tr(t, 'timelineSummary', { n: shots.length, seconds: fmtSeconds(totalDuration) })),
      selectedShot
        ? h('span', { className: 'avs-toolbar-count avs-toolbar-selected' }, tr(t, 'selectedShot', { n: String(selectedIndex + 1).padStart(2, '0') }))
        : null,
      h(
        'div',
        { className: 'avs-zoom' },
        h(IconBtn, { name: 'zoomOut', label: t('zoomOut'), onClick: () => onZoom(Math.max(24, pxPerSec - 8)), disabled: pxPerSec <= 24, size: 14 }),
        h('input', {
          className: 'avs-zoom-range',
          type: 'range',
          min: 24,
          max: 80,
          step: 4,
          value: pxPerSec,
          'aria-label': t('zoomLabel'),
          title: t('zoomLabel'),
          onChange: (event) => onZoom(Number(event.target.value)),
        }),
        h(IconBtn, { name: 'zoomIn', label: t('zoomIn'), onClick: () => onZoom(Math.min(80, pxPerSec + 8)), disabled: pxPerSec >= 80, size: 14 }),
        h('span', { className: 'avs-zoom-value', title: t('zoomLabel') }, pxPerSec + ' px/s'),
      ),
    ),
  );
}

function ShotCard({
  t,
  shot,
  index,
  item,
  selected,
  status,
  assetNames,
  durationInfo,
  canResize,
  resizeDisabledReason,
  locked,
  dragState,
  resizing,
  onSelect,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onResizeStart,
  onResizeKey,
}) {
  const title = (shot.title || '').trim() || t('shotUntitled');
  const summary = (shot.description || '').trim() || t('shotNoDescription');
  // While a fixed shot without active video is being resized we preview the
  // draft duration; otherwise the effective duration (active video wins).
  const duration = resizing ? resizing.duration : durationInfo.effective;
  const thumb = (status.video && status.video.posterUrl) || (status.keyframe ? generationImageUrl(status.keyframe) : '');
  const spinning = status.key === 'queued' || status.key === 'keyframe' || status.key === 'video';
  let dragClass = '';
  if (dragState && dragState.overIndex === index) dragClass = ' is-drop-' + dragState.side;
  if (dragState && dragState.from === index) dragClass += ' is-dragging';
  const className =
    'avs-shot' + (selected ? ' is-selected' : '') + dragClass + (resizing ? ' is-resizing' : '') + (locked ? ' is-locked' : '') + ' is-tone-' + shotStatusTone(status.key);
  const auto = durationInfo.mode === 'auto';
  return h(
    'div',
    {
      className,
      role: 'button',
      tabIndex: locked ? -1 : 0,
      draggable: !locked,
      'aria-disabled': locked ? 'true' : undefined,
      'data-shot-id': shot.id,
      'data-shot-index': index,
      'data-status': status.key,
      'data-duration-mode': durationInfo.mode,
      'data-can-resize': canResize ? 'true' : 'false',
      'data-effective-duration': String(durationInfo.effective),
      'data-locked': locked ? 'true' : undefined,
      'aria-pressed': selected ? 'true' : 'false',
      'aria-label': tr(t, 'shotCardLabel', { n: index + 1, title, status: shotStatusLabel(t, status.key) }),
      style: { width: item.width + 'px' },
      onClick: () => {
        if (!locked) onSelect(shot.id);
      },
      onKeyDown: (event) => {
        if (locked) return;
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(shot.id);
        }
      },
      onDragStart: (event) => onDragStart(event, index),
      onDragOver: (event) => onDragOver(event, index),
      onDrop: (event) => onDrop(event, index),
      onDragEnd,
    },
    h(
      'div',
      { className: 'avs-shot-head' },
      h('span', { className: 'avs-shot-index' }, String(index + 1).padStart(2, '0')),
      h('span', { className: 'avs-shot-dur', title: durationInfo.differs ? tr(t, 'planActualBadge', { actual: fmtSeconds(durationInfo.actual), planned: fmtSeconds(durationInfo.planned) }) : undefined }, fmtSeconds(duration)),
      auto ? h(Badge, { tone: 'warn' }, t('durationModeAutoShort')) : null,
      h(Badge, { tone: shotStatusTone(status.key), spin: spinning }, shotStatusLabel(t, status.key)),
    ),
    h(
      'div',
      { className: 'avs-shot-body' },
      h(
        'span',
        { className: 'avs-shot-thumb' },
        h('span', { className: 'avs-shot-thumb-fallback' }, h(Glyph, { name: 'film', size: 16 })),
        thumb
          ? h('img', {
              src: thumb,
              alt: '',
              loading: 'lazy',
              draggable: false,
              onError: (event) => {
                event.currentTarget.style.display = 'none';
              },
            })
          : null,
      ),
      h(
        'span',
        { className: 'avs-shot-copy' },
        h('strong', { className: 'avs-shot-title', title }, title),
        h('span', { className: 'avs-shot-desc', title: summary }, summary),
      ),
    ),
    h(
      'div',
      { className: 'avs-shot-foot' },
      assetNames.length
        ? assetNames.slice(0, 4).map((name, nameIndex) =>
            h('span', { key: nameIndex, className: 'avs-shot-chip', title: name }, name),
          )
        : h('span', { className: 'avs-shot-chip is-empty' }, t('shotNoAssets')),
      assetNames.length > 4 ? h('span', { className: 'avs-shot-chip is-more' }, '+' + (assetNames.length - 4)) : null,
      durationInfo.differs
        ? h('span', { className: 'avs-shot-chip is-diff', title: t('planActualHint') }, tr(t, 'planActualBadge', { actual: fmtSeconds(durationInfo.actual), planned: fmtSeconds(durationInfo.planned) }))
        : null,
    ),
    canResize
      ? h(
          'div',
          {
            className: 'avs-shot-resize',
            role: 'slider',
            tabIndex: 0,
            'aria-label': tr(t, 'resizeHandleLabel', { n: index + 1 }),
            'aria-valuemin': AVS_SHOT_MIN,
            'aria-valuemax': AVS_SHOT_MAX,
            'aria-valuenow': duration,
            'aria-orientation': 'horizontal',
            title: t('resizeHandleTitle'),
            onClick: (event) => event.stopPropagation(),
            onMouseDown: (event) => onResizeStart(event, shot),
            onKeyDown: (event) => onResizeKey(event, shot),
          },
          h('span', { className: 'avs-shot-resize-grip', 'aria-hidden': 'true' }),
        )
      : h(
          'div',
          {
            className: 'avs-shot-resize is-disabled',
            role: 'slider',
            'aria-disabled': 'true',
            'aria-valuemin': AVS_SHOT_MIN,
            'aria-valuemax': AVS_SHOT_MAX,
            'aria-valuenow': duration,
            'aria-orientation': 'horizontal',
            'aria-label': tr(t, 'resizeHandleLabel', { n: index + 1 }) + ' — ' + resizeDisabledReason,
            title: resizeDisabledReason,
            'data-resize-disabled': 'true',
            onClick: (event) => event.stopPropagation(),
          },
          h('span', { className: 'avs-shot-resize-grip', 'aria-hidden': 'true' }),
        ),
  );
}

function Timeline({
  t,
  shots,
  assetsById,
  generations,
  jobs,
  selectedShotId,
  pxPerSec,
  playheadSec,
  showPlayhead,
  locked,
  onScrub,
  onSelect,
  onReorder,
  onResize,
}) {
  const containerRef = useRef(null);
  const [dragState, setDragState] = useState(null);
  const dragRef = useRef(null);
  const [resizing, setResizing] = useState(null);
  const resizeRef = useRef(null);
  const resizeCleanupRef = useRef(null);
  const scrubCleanupRef = useRef(null);
  const [scrubbing, setScrubbing] = useState(false);

  useEffect(
    () => () => {
      if (resizeCleanupRef.current) resizeCleanupRef.current();
      if (scrubCleanupRef.current) scrubCleanupRef.current();
    },
    [],
  );

  const durationInfos = useMemo(() => shots.map((shot) => shotDurationInfo(shot, generations)), [shots, generations]);
  const effectiveDurations = useMemo(() => durationInfos.map((info) => info.effective), [durationInfos]);
  const baseLayout = useMemo(() => computeLayout(shots, pxPerSec, { minWidth: 64, durations: effectiveDurations }), [shots, pxPerSec, effectiveDurations]);
  const previewDurations = useMemo(() => {
    if (!resizing) return effectiveDurations;
    return effectiveDurations.map((duration, index) => (shots[index] && shots[index].id === resizing.shotId ? resizing.duration : duration));
  }, [effectiveDurations, resizing, shots]);
  const layout = useMemo(() => computeLayout(shots, pxPerSec, { minWidth: 64, durations: previewDurations }), [shots, pxPerSec, previewDurations]);
  const ruler = useMemo(() => computeRuler(layout), [layout]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !selectedShotId) return;
    const item = baseLayout.items.find((entry) => entry.id === selectedShotId);
    if (!item) return;
    const left = item.start;
    const right = item.start + item.width;
    const viewLeft = el.scrollLeft;
    const viewRight = viewLeft + el.clientWidth;
    const target = left < viewLeft + 4 ? Math.max(0, left - 12) : right > viewRight - 4 ? right - el.clientWidth + 16 : null;
    if (target === null) return;
    try {
      el.scrollTo({ left: target, behavior: 'smooth' });
    } catch {
      el.scrollLeft = target;
    }
  }, [selectedShotId, baseLayout]);

  const updateDrag = (next) => {
    dragRef.current = next;
    setDragState(next);
  };

  const handleDragStart = (event, index) => {
    if (locked || resizeRef.current || scrubCleanupRef.current) {
      event.preventDefault();
      return;
    }
    const dataTransfer = event.dataTransfer;
    if (dataTransfer) {
      dataTransfer.effectAllowed = 'move';
      try {
        dataTransfer.setData('text/plain', String(index));
      } catch {
        /* some browsers restrict dataTransfer access */
      }
    }
    updateDrag({ from: index, overIndex: null, side: 'before' });
  };

  const handleDragOver = (event, index) => {
    if (locked || !dragRef.current || resizeRef.current) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const side = event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
    const current = dragRef.current;
    if (current.overIndex !== index || current.side !== side) updateDrag(Object.assign({}, current, { overIndex: index, side }));
  };

  const handleDrop = (event, index) => {
    event.preventDefault();
    if (locked) {
      dragRef.current = null;
      setDragState(null);
      return;
    }
    const current = dragRef.current;
    dragRef.current = null;
    setDragState(null);
    if (!current) return;
    onReorder(current.from, index, current.side);
  };

  const handleDragEnd = () => {
    dragRef.current = null;
    setDragState(null);
  };

  const handleResizeStart = (event, shot) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (locked || !canResizeShot(shot, generations)) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(shot.id);
    if (resizeCleanupRef.current) resizeCleanupRef.current();
    const startX = event.clientX;
    const startDuration = shot.plannedDurationSec;
    const pps = pxPerSec;
    let current = { shotId: shot.id, duration: startDuration };
    resizeRef.current = current;
    setResizing(current);
    const onMove = (moveEvent) => {
      const delta = Math.round((moveEvent.clientX - startX) / pps);
      const next = Math.min(AVS_SHOT_MAX, Math.max(AVS_SHOT_MIN, startDuration + delta));
      if (next !== current.duration) {
        current = { shotId: shot.id, duration: next };
        resizeRef.current = current;
        setResizing(current);
      }
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', onUp);
      resizeCleanupRef.current = null;
    };
    const onUp = () => {
      const finalState = resizeRef.current;
      cleanup();
      resizeRef.current = null;
      setResizing(null);
      if (finalState && finalState.duration !== startDuration) onResize(shot.id, finalState.duration);
    };
    resizeCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onUp);
  };

  const handleResizeKey = (event, shot) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (locked || !canResizeShot(shot, generations)) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const next = Math.min(AVS_SHOT_MAX, Math.max(AVS_SHOT_MIN, shot.plannedDurationSec + delta));
    if (next !== shot.plannedDurationSec) onResize(shot.id, next);
  };

  const timeFromClientX = (clientX, rect) => {
    const x = Number(clientX) - Number(rect.left);
    return xToTime(baseLayout, x);
  };

  const handleRulerMouseDown = (event) => {
    if (locked || !showPlayhead || typeof onScrub !== 'function') return;
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    if (scrubCleanupRef.current) scrubCleanupRef.current();
    const emit = (clientX) => onScrub(timeFromClientX(clientX, rect));
    emit(event.clientX);
    setScrubbing(true);
    const onMove = (moveEvent) => emit(moveEvent.clientX);
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', onUp);
      scrubCleanupRef.current = null;
    };
    const onUp = (upEvent) => {
      if (upEvent && Number.isFinite(upEvent.clientX)) emit(upEvent.clientX);
      cleanup();
      setScrubbing(false);
    };
    scrubCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onUp);
  };

  const handleRulerKey = (event) => {
    if (locked || !showPlayhead || typeof onScrub !== 'function') return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const next = Math.min(baseLayout.totalDuration, Math.max(0, (Number(playheadSec) || 0) + delta));
    onScrub(next);
  };

  const itemById = new Map(layout.items.map((item) => [item.id, item]));
  const playheadX = showPlayhead ? timeToX(layout, playheadSec) : 0;

  return h(
    'div',
    {
      className: 'avs-timeline-scroll' + (resizing ? ' is-resizing' : '') + (dragState ? ' is-dragging' : '') + (scrubbing ? ' is-scrubbing' : ''),
      ref: containerRef,
      'aria-label': t('timelineLabel'),
      role: 'group',
    },
    h(
      'div',
      { className: 'avs-timeline-track', style: { width: Math.max(layout.contentWidth, 0) + 'px' } },
      h(
        'div',
        {
          className: 'avs-ruler' + (showPlayhead && !locked ? ' is-scrubbable' : ''),
          role: 'slider',
          tabIndex: showPlayhead && !locked ? 0 : -1,
          'aria-label': t('timelineScrubLabel'),
          'aria-valuemin': 0,
          'aria-valuemax': Math.round((baseLayout.totalDuration || 0) * 10) / 10,
          'aria-valuenow': Math.round((Number(playheadSec) || 0) * 10) / 10,
          'aria-valuetext': fmtClock(playheadSec) + ' / ' + fmtClock(baseLayout.totalDuration || 0),
          'aria-disabled': showPlayhead && !locked ? 'false' : 'true',
          title: showPlayhead && !locked ? t('playerScrubHint') : undefined,
          onMouseDown: handleRulerMouseDown,
          onKeyDown: handleRulerKey,
        },
        ruler.ticks.map((tick) =>
          h(
            'span',
            { key: tick.time, className: 'avs-ruler-tick' + (tick.major ? ' is-major' : '') + (tick.time === 0 ? ' is-zero' : ''), style: { left: tick.x + 'px' } },
            tick.major ? h('em', null, tick.label || fmtClock(tick.time)) : null,
          ),
        ),
      ),
      h(
        'div',
        { className: 'avs-shots' },
        shots.map((shot, index) => {
          const item = itemById.get(shot.id) || layout.items[index];
          const status = deriveShotStatus(shot, jobs, generations);
          const names = boundAssetsInOrder(shot, assetsById)
            .map((entry) => entry.asset && entry.asset.name)
            .filter(Boolean);
          const durationInfo = durationInfos[index] || shotDurationInfo(shot, generations);
          const canResize = !locked && canResizeShot(shot, generations);
          let resizeDisabledReason = '';
          if (!canResize) {
            if (locked) resizeDisabledReason = t('resizeDisabledPlanHint');
            else if (durationInfo.mode === 'auto' && durationInfo.hasActiveVideo) resizeDisabledReason = t('resizeDisabledAutoVideoHint');
            else if (durationInfo.hasActiveVideo) resizeDisabledReason = t('resizeDisabledVideoHint');
            else resizeDisabledReason = t('resizeDisabledAutoHint');
          }
          return h(ShotCard, {
            key: shot.id,
            t,
            shot,
            index,
            item,
            selected: shot.id === selectedShotId,
            status,
            assetNames: names,
            durationInfo,
            canResize,
            resizeDisabledReason,
            locked,
            dragState,
            resizing: resizing && resizing.shotId === shot.id ? resizing : null,
            onSelect,
            onDragStart: handleDragStart,
            onDragOver: handleDragOver,
            onDrop: handleDrop,
            onDragEnd: handleDragEnd,
            onResizeStart: handleResizeStart,
            onResizeKey: handleResizeKey,
          });
        }),
      ),
      showPlayhead
        ? h(
            'div',
            { className: 'avs-playhead' + (scrubbing ? ' is-scrubbing' : ''), style: { left: playheadX + 'px' }, 'aria-hidden': 'true' },
            h('span', { className: 'avs-playhead-handle' }),
          )
        : null,
    ),
  );
}

function BatchGenerateModal({ t, shots, targetIds, engineState, mode, busy, error, onClose, onConfirm }) {
  const ids = Array.isArray(targetIds) ? targetIds : [];
  const entries = [];
  let calls = 0;
  let keyframeCount = 0;
  let directCount = 0;
  let autoCount = 0;
  let fixedCount = 0;
  const issues = [];
  const capabilities = videoCapabilitiesOf(engineState);
  for (const id of ids) {
    const index = shots.findIndex((shot) => shot.id === id);
    if (index === -1) continue;
    const shot = shots[index];
    const genMode = shot.generationMode === 'direct' ? 'direct' : 'keyframe';
    const durationMode = shotDurationMode(shot);
    const shotCalls = genMode === 'keyframe' ? 2 : 1;
    calls += shotCalls;
    if (genMode === 'keyframe') keyframeCount += 1;
    else directCount += 1;
    if (durationMode === 'auto') autoCount += 1;
    else fixedCount += 1;
    entries.push({ shot, index, genMode, durationMode, calls: shotCalls });
    if (!(shot.description || '').trim()) {
      issues.push({ key: 'description-' + shot.id, text: tr(t, 'batchIssueNoDescription', { n: index + 1 }) });
    } else if (durationMode === 'fixed' && !durationSupported(engineState, shot.plannedDurationSec)) {
      // AUTO shots must never be blocked just because the current estimate is
      // outside the model range: they are re-estimated right before generation
      // (and the server emits a warning instead of a blocking error).
      const min = capabilities && Number.isFinite(capabilities.minDuration) ? capabilities.minDuration : 4;
      const max = capabilities && Number.isFinite(capabilities.maxDuration) ? capabilities.maxDuration : 15;
      issues.push({
        key: 'duration-' + shot.id,
        text: tr(t, 'batchIssueDuration', { n: index + 1, duration: shot.plannedDurationSec, min, max }),
      });
    }
  }
  const blocked = busy || !entries.length || issues.length > 0;
  return h(
    Modal,
    {
      title: t('batchTitle'),
      subtitle: mode === 'all' ? t('batchSubtitleAll') : t('batchSubtitleSelected'),
      size: 'wide',
      closeLabel: t('close'),
      onClose,
      onRequestClose: busy ? () => {} : onClose,
      footer: [
        h(Btn, { key: 'cancel', onClick: onClose, disabled: busy }, t('cancel')),
        h(
          Btn,
          { key: 'confirm', variant: 'primary', icon: 'spark', onClick: () => onConfirm(ids), disabled: blocked },
          busy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          busy ? t('batchSubmitting') : tr(t, 'batchConfirmButton', { n: entries.length }),
        ),
      ],
    },
    error ? h('div', { className: 'avs-form-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), error) : null,
    h(
      'div',
      { className: 'avs-batch-summary' },
      h('div', { className: 'avs-batch-summary-head' }, h('strong', null, tr(t, 'batchTotals', { shots: entries.length, keyframe: keyframeCount, direct: directCount, calls }))),
      h('p', { className: 'avs-hint' }, t('batchFeeHint')),
      autoCount
        ? h('p', { className: 'avs-hint avs-batch-auto-hint' }, tr(t, 'batchAutoCount', { n: autoCount }), ' ', t('batchAutoHint'))
        : null,
    ),
    h(
      'ul',
      { className: 'avs-batch-list' },
      entries.map((entry) =>
        h(
          'li',
          { key: entry.shot.id, className: 'avs-batch-item', 'data-duration-mode': entry.durationMode },
          h('span', { className: 'avs-batch-index' }, String(entry.index + 1).padStart(2, '0')),
          h('span', { className: 'avs-batch-name' }, (entry.shot.title || '').trim() || t('shotUntitled')),
          h(Badge, { tone: entry.genMode === 'direct' ? 'brand' : 'idle' }, generationModeLabel(t, entry.genMode)),
          h(
            Badge,
            { tone: entry.durationMode === 'auto' ? 'warn' : 'idle' },
            entry.durationMode === 'auto' ? t('durationModeAutoShort') : t('durationModeFixedShort'),
          ),
          h('span', { className: 'avs-batch-duration', title: t('batchDurationTitle') }, fmtSeconds(entry.shot.plannedDurationSec)),
          h('span', { className: 'avs-batch-calls' }, entry.genMode === 'keyframe' ? t('callsTwo') : t('callsOne')),
        ),
      ),
    ),
    issues.length
      ? h(
          'div',
          { className: 'avs-warningbox', role: 'alert' },
          h('strong', null, t('batchIssuesTitle')),
          h('ul', null, issues.map((issue) => h('li', { key: issue.key }, issue.text))),
        )
      : null,
    h('p', { className: 'avs-hint' }, t('batchNote')),
  );
}
