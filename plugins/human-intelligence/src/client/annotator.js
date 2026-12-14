/* Annotation workspace: the data rail and the task-scoped annotation app. */

function ItemRail(props) {
  const ui = props.ui;
  const t = props.t;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('default');
  const total = props.items.length;
  const reviewed = props.reviewed;
  const normalizedSearch = search.trim().toLowerCase();
  const entries = props.items.map((item, index) => ({
    item,
    index,
    status: props.statusOf(item.id, item),
  }));
  const isReviewed = (status) => status === 'done' || status === 'skipped';
  const viewOf = (item, index) => {
    if (typeof props.itemView === 'function') {
      try {
        const view = props.itemView(item, index);
        if (view && typeof view === 'object') {
          return {
            title: view.title !== undefined && view.title !== null ? String(view.title) : itemDisplayName(item, index),
            meta: view.meta !== undefined && view.meta !== null ? String(view.meta) : '',
          };
        }
        if (typeof view === 'string') return { title: view, meta: '' };
      } catch {
        // Fall through to the generic label.
      }
    }
    return { title: itemDisplayName(item, index), meta: '' };
  };
  const filtered = entries.filter((entry) => {
    if (filter === 'done' && !isReviewed(entry.status)) return false;
    if (filter === 'todo' && isReviewed(entry.status)) return false;
    if (!normalizedSearch) return true;
    return itemSearchText(entry.item).includes(normalizedSearch);
  });
  const sorted = [...filtered].sort((left, right) => {
    if (sort === 'todoFirst') {
      return Number(isReviewed(left.status)) - Number(isReviewed(right.status)) || left.index - right.index;
    }
    if (sort === 'doneFirst') {
      return Number(isReviewed(right.status)) - Number(isReviewed(left.status)) || left.index - right.index;
    }
    if (sort === 'name') {
      return viewOf(left.item, left.index).title.localeCompare(viewOf(right.item, right.index).title, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }
    return left.index - right.index;
  });
  const filterOptions = [
    ['all', t('annotate.filter.all'), total],
    ['done', t('annotate.filter.done'), reviewed],
    ['todo', t('annotate.filter.todo'), total - reviewed],
  ];
  const sortOptions = [
    ['default', t('annotate.sort.default')],
    ['todoFirst', t('annotate.sort.todoFirst')],
    ['doneFirst', t('annotate.sort.doneFirst')],
    ['name', t('annotate.sort.name')],
  ];

  return h(
    'aside',
    { className: 'hi-rail', style: { width: `${props.width}px` }, 'aria-label': t('annotate.rail') },
    h(
      'div',
      { className: 'hi-rail-head' },
      h('span', null, t('annotate.rail')),
      h('span', null, `${reviewed}/${total}`),
    ),
    total > 0
      ? h(
          'div',
          { className: 'hi-rail-tools' },
          h(
            'div',
            { className: 'hi-rail-search-row' },
            h('input', {
              type: 'search',
              className: 'hi-input hi-rail-search',
              value: search,
              placeholder: t('annotate.search'),
              'aria-label': t('annotate.search'),
              onChange: (event) => setSearch(event.target.value),
            }),
            h(
              'select',
              {
                className: 'hi-select hi-rail-sort',
                value: sort,
                'aria-label': t('annotate.sort'),
                onChange: (event) => setSort(event.target.value),
              },
              sortOptions.map(([value, label]) => h('option', { key: value, value }, label)),
            ),
          ),
          h(
            'div',
            { className: 'hi-segmented hi-rail-filters', role: 'group', 'aria-label': t('annotate.filter') },
            filterOptions.map(([value, label, count]) =>
              h(
                'button',
                {
                  key: value,
                  type: 'button',
                  className: cx('hi-segment', filter === value && 'is-active'),
                  'aria-pressed': filter === value,
                  title: `${label} (${count})`,
                  onClick: () => setFilter(value),
                },
                label,
              ),
            ),
          ),
        )
      : null,
    h(
      'div',
      { className: 'hi-rail-list' },
      total === 0
        ? h('div', { className: 'hi-rail-empty' }, t('annotate.noItems'))
        : sorted.length === 0
          ? h(
              'div',
              { className: 'hi-rail-empty' },
              h('span', null, t('annotate.noMatch')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'hi-backlink',
                  onClick: () => {
                    setSearch('');
                    setFilter('all');
                  },
                },
                t('annotate.clearFilters'),
              ),
            )
          : sorted.map((entry) => {
              const view = viewOf(entry.item, entry.index);
              return h(
                'button',
                {
                  key: entry.item.id,
                  type: 'button',
                  className: cx('hi-rail-item', entry.index === props.index && 'is-active'),
                  title: `${itemSummary(entry.item)} · ${t(`status.${entry.status}`)}`,
                  onClick: () => props.onSelect(entry.index),
                },
                h('span', { className: `hi-status-dot is-${entry.status}` }),
                h('span', { className: 'hi-rail-index' }, entry.index + 1),
                h(
                  'span',
                  { className: 'hi-rail-name' },
                  h('span', { className: 'hi-rail-title' }, view.title),
                  view.meta ? h('span', { className: 'hi-rail-meta' }, view.meta) : null,
                ),
              );
            }),
    ),
  );
}

/*
 * Annotation app.
 *
 * This component reads and writes a task only through its task-scoped API
 * (`AnnotationApi.forTask`): dataset reads, annotation result saves, and
 * status transitions. It never calls fetch or touches storage.
 */
function Annotator(props) {
  const ui = props.ui;
  const t = props.t;
  const registry = props.registry;
  const projectId = props.projectId;
  const taskApi = useMemo(() => AnnotationApi.forTask(projectId), [projectId]);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [project, setProject] = useState(null);
  const [items, setItems] = useState([]);
  const [annotations, setAnnotations] = useState({});
  const [index, setIndex] = useState(0);
  const [saveState, setSaveState] = useState('idle');
  const [saveError, setSaveError] = useState('');
  const [railWidth, setRailWidth] = useState(initialRailWidth);
  const [resizing, setResizing] = useState(false);
  const railWidthRef = useRef(railWidth);
  railWidthRef.current = railWidth;
  const bodyRef = useRef(null);
  const resizeRef = useRef(null);

  function maxRailWidth() {
    const body = bodyRef.current;
    const width = body ? body.getBoundingClientRect().width : 0;
    if (width <= 0) return RAIL_WIDTH_MAX;
    return Math.max(RAIL_WIDTH_MIN, Math.min(RAIL_WIDTH_MAX, width - 320));
  }

  function persistRailWidth(value) {
    try {
      window.localStorage.setItem(RAIL_WIDTH_KEY, String(Math.round(value)));
    } catch {
      // Remembering the split width is best effort.
    }
  }

  function startRailResize(event) {
    if (event.button !== undefined && event.button !== 0) return;
    const body = bodyRef.current;
    resizeRef.current = {
      startX: event.clientX,
      startWidth: railWidth,
      bodyWidth: body ? body.getBoundingClientRect().width : 0,
    };
    setResizing(true);
    if (event.currentTarget.setPointerCapture) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort.
      }
    }
    event.preventDefault();
  }

  function moveRailResize(event) {
    if (!resizeRef.current) return;
    const max = Math.max(
      RAIL_WIDTH_MIN,
      Math.min(RAIL_WIDTH_MAX, resizeRef.current.bodyWidth - 320),
    );
    const next = clamp(
      resizeRef.current.startWidth + (event.clientX - resizeRef.current.startX),
      RAIL_WIDTH_MIN,
      max,
    );
    railWidthRef.current = next;
    setRailWidth(next);
  }

  function endRailResize(event) {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    setResizing(false);
    persistRailWidth(railWidthRef.current);
    if (event.currentTarget.releasePointerCapture) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort.
      }
    }
  }

  function nudgeRail(delta) {
    const next = clamp(railWidth + delta, RAIL_WIDTH_MIN, maxRailWidth());
    railWidthRef.current = next;
    setRailWidth(next);
    persistRailWidth(next);
  }

  const pendingRef = useRef(new Map());
  const timerRef = useRef(null);
  const flushRef = useRef(null);
  const mountedRef = useRef(true);
  const translateRef = useRef(t);
  translateRef.current = t;

  const load = useCallback(async () => {
    setPhase('loading');
    try {
      const detail = await taskApi.get();
      const nextDataset = detail.dataset && typeof detail.dataset === 'object' ? detail.dataset : {};
      const nextItems = Array.isArray(nextDataset.items) ? nextDataset.items : [];
      const nextAnnotations =
        nextDataset.annotations && typeof nextDataset.annotations === 'object' ? nextDataset.annotations : {};
      const task = registry.taskOf(detail.task.modality, detail.task.task);
      const options = task ? registry.resolveOptions(task, detail.task.taskOptions) : {};
      const firstUnhandled = nextItems.findIndex((item) => {
        const annotation = nextAnnotations[item.id];
        if (!annotation) return true;
        if (annotation.status === 'skipped') return false;
        if (annotation.status !== 'done') return true;
        return validationProblem(task, annotation.value, options, item) !== null;
      });
      setProject(detail.task);
      setItems(nextItems);
      setAnnotations(nextAnnotations);
      setIndex(firstUnhandled >= 0 ? firstUnhandled : 0);
      setPhase('ready');
      setError('');
    } catch (failure) {
      setError(
        failure && failure.message === 'NETWORK'
          ? translateRef.current('common.networkError')
          : translateRef.current('error.loadProject', {
              message: failure && failure.message ? failure.message : '',
            }),
      );
      setPhase('error');
    }
  }, [registry, taskApi]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (pendingRef.current.size > 0) {
        const entries = [...pendingRef.current.entries()];
        pendingRef.current.clear();
        for (const [itemId, payload] of entries) {
          void taskApi
            .saveAnnotation(
              itemId,
              payload.value,
              payload.status,
              payloadFitsKeepalive(payload.value) ? { keepalive: true } : undefined,
            )
            .catch(() => {});
        }
      }
    };
  }, [load, taskApi]);

  const flushNow = useCallback((keepalive) => {
    if (flushRef.current) return flushRef.current;
    const run = (async () => {
      while (pendingRef.current.size > 0) {
        const entries = [...pendingRef.current.entries()];
        pendingRef.current.clear();
        if (mountedRef.current) setSaveState('saving');
        for (let entryIndex = 0; entryIndex < entries.length; entryIndex += 1) {
          const [itemId, payload] = entries[entryIndex];
          try {
            const result = await taskApi.saveAnnotation(
              itemId,
              payload.value,
              payload.status,
              keepalive && payloadFitsKeepalive(payload.value) ? { keepalive: true } : undefined,
            );
            if (!mountedRef.current) continue;
            if (pendingRef.current.has(itemId)) continue;
            setAnnotations((current) => ({ ...current, [itemId]: result.annotation }));
          } catch (failure) {
            for (const [failedId, failedPayload] of entries.slice(entryIndex)) {
              if (!pendingRef.current.has(failedId)) pendingRef.current.set(failedId, failedPayload);
            }
            if (mountedRef.current) {
              setSaveState('error');
              setSaveError(
                failure && failure.message === 'NETWORK'
                  ? translateRef.current('common.networkError')
                  : translateRef.current('annotate.saveFailed', {
                      message: failure && failure.message ? failure.message : '',
                    }),
              );
            }
            return false;
          }
        }
        if (mountedRef.current) {
          setSaveState('saved');
          setSaveError('');
        }
      }
      return true;
    })();
    flushRef.current = run.finally(() => {
      flushRef.current = null;
    });
    return flushRef.current;
  }, [taskApi]);

  const flushAll = useCallback(async (keepalive) => {
    if (flushRef.current) {
      const ok = await flushRef.current;
      if (!ok) return false;
    }
    if (pendingRef.current.size === 0) return true;
    let ok = await flushNow(keepalive);
    if (ok && pendingRef.current.size > 0) ok = await flushNow(keepalive);
    return ok;
  }, [flushNow]);

  const queueSave = useCallback(
    (itemId, payload, immediate) => {
      pendingRef.current.set(itemId, payload);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (immediate) {
        void flushAll();
      } else {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          void flushAll();
        }, 700);
      }
    },
    [flushAll],
  );

  useEffect(() => {
    const flushOnHide = () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (pendingRef.current.size > 0) void flushAll(true);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushOnHide();
    };
    window.addEventListener('pagehide', flushOnHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushOnHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushAll]);

  const modality = project ? registry.modalityOf(project.modality) : null;
  const task = project ? registry.taskOf(project.modality, project.task) : null;
  const options = project && task ? registry.resolveOptions(task, project.taskOptions) : {};
  const currentItem = items.length > 0 ? items[Math.min(index, items.length - 1)] : null;
  const currentAnnotation = currentItem ? annotations[currentItem.id] : null;
  const currentValue = currentItem && task ? (currentAnnotation ? currentAnnotation.value : task.initial(options, currentItem)) : null;
  const currentProblem =
    currentItem && task ? validationProblem(task, currentValue, options, currentItem) : 'annotate.annotationError';
  const canComplete = currentItem !== null && currentProblem === null;
  const reviewed = items.reduce((count, item) => {
    const status = statusOf(item.id, item);
    return count + (status === 'done' || status === 'skipped' ? 1 : 0);
  }, 0);
  const progressPercent = items.length === 0 ? 0 : Math.floor((reviewed / items.length) * 100);

  function statusOf(itemId, item) {
    const annotation = annotations[itemId];
    if (!annotation) return 'todo';
    if (annotation.status === 'skipped') return 'skipped';
    if (annotation.status === 'done') {
      const problem = task ? validationProblem(task, annotation.value, options, item) : null;
      return problem === null ? 'done' : 'draft';
    }
    return 'draft';
  }

  function itemView(item, itemIndex) {
    if (task && typeof task.itemView === 'function') {
      try {
        const view = task.itemView(item, itemIndex, options, t);
        if (view && typeof view === 'object') {
          return {
            title: view.title !== undefined && view.title !== null ? String(view.title) : itemDisplayName(item, itemIndex),
            meta: view.meta !== undefined && view.meta !== null ? String(view.meta) : '',
          };
        }
        if (typeof view === 'string') return { title: view, meta: '' };
      } catch {
        // Fall through to the generic label.
      }
    }
    return { title: itemDisplayName(item, itemIndex), meta: '' };
  }

  function handleChange(nextValue) {
    if (!currentItem) return;
    const status = 'draft';
    setAnnotations((current) => ({
      ...current,
      [currentItem.id]: { value: nextValue, status, updatedAt: Date.now() },
    }));
    queueSave(currentItem.id, { value: nextValue, status });
  }

  function findNext(fromIndex, includeCurrent) {
    const size = items.length;
    if (size === 0) return -1;
    for (let offset = includeCurrent ? 0 : 1; offset < size; offset += 1) {
      const candidate = (fromIndex + offset) % size;
      const status = statusOf(items[candidate].id, items[candidate]);
      if (status !== 'done' && status !== 'skipped') return candidate;
    }
    return -1;
  }

  async function commit(status) {
    if (!currentItem || !task) return;
    if (status === 'done' && typeof task.validate === 'function') {
      const problem = validationProblem(task, currentValue, options, currentItem);
      if (problem) {
        props.pushToast(t(problem), 'error');
        return;
      }
    }
    setAnnotations((current) => ({
      ...current,
      [currentItem.id]: { value: currentValue, status, updatedAt: Date.now() },
    }));
    queueSave(currentItem.id, { value: currentValue, status }, true);
    const saved = await flushAll();
    if (!saved) return;
    const next = findNext(index, false);
    if (next < 0) {
      props.pushToast(t('annotate.allDone'), 'success');
    } else {
      setIndex(next);
    }
  }

  async function go(nextIndex) {
    if (nextIndex < 0 || nextIndex >= items.length) return;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const saved = await flushAll();
    if (!saved) return;
    setIndex(nextIndex);
  }

  async function goBack() {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const saved = await flushAll();
    if (!saved) return;
    props.onChanged();
    props.onBack();
  }

  if (phase === 'loading') {
    return h(
      'div',
      { className: 'hi-annotator' },
      h('div', { className: 'hi-annotator-head' }, h(ui.IconButton, { icon: 'arrowLeft', label: t('annotate.back'), onClick: props.onBack })),
      h('div', { style: { flex: 1, display: 'grid', placeItems: 'center' } }, h(ui.Spinner, { label: t('common.loading') })),
    );
  }

  if (phase === 'error') {
    return h(
      'div',
      { className: 'hi-annotator' },
      h(
        'div',
        { className: 'hi-annotator-head' },
        h(ui.IconButton, { icon: 'arrowLeft', label: t('annotate.back'), onClick: props.onBack }),
      ),
      h(
        'div',
        { style: { flex: 1, display: 'grid', placeItems: 'center' } },
        h(
          'div',
          { className: 'hi-load-error' },
          h(ui.Icon, { name: 'alert', size: 24 }),
          h('p', null, error),
          h(ui.Button, { variant: 'primary', icon: 'refresh', onClick: () => void load() }, t('common.retry')),
        ),
      ),
    );
  }

  if (!project || !modality || !task) {
    return h(
      'div',
      { className: 'hi-annotator' },
      h('div', { className: 'hi-annotator-head' }, h(ui.IconButton, { icon: 'arrowLeft', label: t('annotate.back'), onClick: props.onBack })),
      h(
        'div',
        { style: { flex: 1, display: 'grid', placeItems: 'center', padding: 20 } },
        h(ui.EmptyState, { icon: 'alert', title: t('common.networkError'), body: null }),
      ),
    );
  }

  const saveStatusNode =
    saveState === 'saving'
      ? h(ui.Spinner, { label: t('annotate.saving') })
      : saveState === 'saved'
        ? h('span', { className: 'hi-save-status is-saved' }, h(ui.Icon, { name: 'check', size: 13 }), t('annotate.saved'))
        : saveState === 'error'
          ? h('span', { className: 'hi-save-status is-error', title: saveError }, h(ui.Icon, { name: 'alert', size: 13 }), saveError)
          : null;

  return h(
    'div',
    { className: 'hi-annotator' },
    h(
      'div',
      { className: 'hi-annotator-head' },
      h(ui.IconButton, { icon: 'arrowLeft', label: t('annotate.back'), onClick: () => void goBack() }),
      h(
        'div',
        { className: 'hi-annotator-title' },
        h('strong', null, project.name),
        h(
          'span',
          null,
          h(ui.Badge, { tone: 'brand' }, t(modality.titleKey)),
          h(ui.Badge, null, t(task.titleKey)),
          h('span', null, t('annotate.progress', { done: reviewed, total: items.length })),
        ),
      ),
      h(
        'div',
        { className: 'hi-annotator-progress' },
        h(
          'div',
          { className: 'hi-progress-boundary' },
          h(ui.ProgressBar, { value: items.length === 0 ? 0 : reviewed / items.length }),
          h('span', { className: 'hi-progress-percent', 'aria-hidden': 'true' }, `${progressPercent}%`),
        ),
        h('span', null, `${reviewed}/${items.length}`),
      ),
      h(
        'div',
        { className: 'hi-annotator-actions' },
        h(
          'a',
          {
            className: 'hi-btn hi-btn-secondary hi-btn-sm',
            href: taskApi.exportUrl(),
            download: '',
            title: t('annotate.export'),
          },
          h(ui.Icon, { name: 'download', size: 14 }),
          h('span', null, t('annotate.export')),
        ),
      ),
    ),
    h(
      'div',
      { ref: bodyRef, className: cx('hi-annotator-body', resizing && 'is-resizing') },
      h(ItemRail, {
        ui,
        t,
        items,
        index,
        width: railWidth,
        reviewed,
        statusOf,
        itemView,
        onSelect: (next) => void go(next),
      }),
      h(
        'div',
        {
          className: cx('hi-splitter', resizing && 'is-active'),
          role: 'separator',
          'aria-orientation': 'vertical',
          'aria-label': t('annotate.resizeRail'),
          'aria-valuemin': RAIL_WIDTH_MIN,
          'aria-valuemax': RAIL_WIDTH_MAX,
          'aria-valuenow': Math.round(railWidth),
          tabIndex: 0,
          onPointerDown: startRailResize,
          onPointerMove: moveRailResize,
          onPointerUp: endRailResize,
          onPointerCancel: endRailResize,
          onKeyDown: (event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              nudgeRail(-16);
            } else if (event.key === 'ArrowRight') {
              event.preventDefault();
              nudgeRail(16);
            }
          },
        },
        h('span', { className: 'hi-splitter-grip' }),
      ),
      h(
        'div',
        { className: 'hi-editor' },
        items.length === 0
          ? h(
              'div',
              { style: { flex: 1, display: 'grid', placeItems: 'center', padding: 22, overflow: 'auto' } },
              h(ui.EmptyState, {
                icon: modality.icon || 'database',
                title: t('annotate.emptyTitle'),
                body: t('annotate.emptyBody'),
              }),
            )
          : h(
              'div',
              { style: { display: 'contents' } },
              h(
                'div',
                { className: 'hi-editor-scroll' },
                h(
                  'div',
                  { className: 'hi-editor-inner' },
                  h(
                    'div',
                    { className: 'hi-editor-head' },
                    h(
                      'div',
                      null,
                      h('h2', null, itemDisplayName(currentItem, index)),
                      h(
                        'p',
                        null,
                        t('annotate.itemIndex', { index: index + 1, total: items.length }),
                        currentAnnotation && currentAnnotation.status !== 'draft'
                          ? ` · ${t(`status.${currentAnnotation.status}`)}`
                          : '',
                      ),
                    ),
                    currentValue
                      ? h(
                          'span',
                          { className: 'hi-editor-index' },
                          typeof task.summary === 'function' ? task.summary(currentValue, options, t) : '',
                        )
                      : null,
                  ),
                  project.description
                    ? h('div', { className: 'hi-task-instruction', style: { marginBottom: 14 } }, project.description)
                    : null,
                  h(
                    'div',
                    { className: 'hi-tool-surface' },
                    h(task.Editor, {
                      key: currentItem.id,
                      item: currentItem,
                      value: currentValue,
                      options,
                      onChange: handleChange,
                      t,
                      ui,
                    }),
                  ),
                ),
              ),
              h(
                'div',
                { className: 'hi-editor-foot' },
                saveStatusNode,
                h(
                  ui.Button,
                  {
                    size: 'sm',
                    variant: 'ghost',
                    icon: 'chevron-left',
                    disabled: index <= 0,
                    onClick: () => void go(index - 1),
                  },
                  t('annotate.prev'),
                ),
                h(
                  ui.Button,
                  {
                    size: 'sm',
                    variant: 'ghost',
                    icon: 'chevron-right',
                    disabled: index >= items.length - 1,
                    onClick: () => void go(index + 1),
                  },
                  t('annotate.next'),
                ),
                h(ui.Button, { size: 'sm', variant: 'secondary', icon: 'skip', onClick: () => void commit('skipped') }, t('annotate.skip')),
                h(
                  ui.Button,
                  {
                    size: 'sm',
                    variant: 'primary',
                    icon: 'check',
                    disabled: !canComplete,
                    title: currentProblem ? t(currentProblem) : undefined,
                    onClick: () => void commit('done'),
                  },
                  t('annotate.done'),
                ),
              ),
            ),
      ),
    ),
  );
}
