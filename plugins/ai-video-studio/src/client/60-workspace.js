/* ── project workspace ─────────────────────────────────────────────────
 * Owns the project state machine: loading, auto-save queue with 409 handling,
 * auto-preview/validator, polling of /status while jobs run, undo/redo,
 * breakdown/restore/delete, and the script/storyboard composition.
 */
function ScriptTab({ t, project, shotsCount, breakdown, onFieldChange, onBreakdown }) {
  const script = project.script || '';
  const length = script.length;
  const tooLong = length > 12000;
  const empty = script.trim().length === 0;
  const disabled = breakdown.busy || empty || tooLong;
  const locked = Boolean(breakdown.busy);
  const projectDuration = clampNumber(Math.round(Number(project.defaultDurationSec) || 6), AVS_SHOT_MIN, AVS_SHOT_MAX);
  // String draft for the duration input (same pattern as the shot panel):
  // '' and intermediate values are allowed, valid integers commit, blur
  // normalises without turning an empty field into 1.
  const [durationDraft, setDurationDraft] = useState(() => String(projectDuration));
  const durationFocusedRef = useRef(false);

  useEffect(() => {
    if (!durationFocusedRef.current) setDurationDraft(String(projectDuration));
  }, [projectDuration]);

  const changeDurationDraft = (raw) => {
    setDurationDraft(raw);
    const trimmed = String(raw).trim();
    if (trimmed === '') return;
    const parsed = Number(trimmed);
    if (Number.isInteger(parsed) && parsed >= AVS_SHOT_MIN && parsed <= AVS_SHOT_MAX) onFieldChange('defaultDurationSec', parsed);
  };

  const normalizeDurationDraft = () => {
    const raw = String(durationDraft).trim();
    const parsed = Number(raw);
    if (raw !== '' && Number.isFinite(parsed)) {
      const next = Math.min(AVS_SHOT_MAX, Math.max(AVS_SHOT_MIN, Math.round(parsed)));
      onFieldChange('defaultDurationSec', next);
      setDurationDraft(String(next));
    } else {
      setDurationDraft(String(projectDuration));
    }
  };
  return h(
    'div',
    { className: 'avs-script-layout' },
    h(
      'div',
      { className: 'avs-card avs-script-card' },
      h(
        'div',
        { className: 'avs-card-head' },
        h('div', null, h('h3', null, t('scriptTitle')), h('p', { className: 'avs-hint' }, t('scriptSubtitle'))),
        h('span', { className: 'avs-hint avs-mono' }, tr(t, 'scriptCount', { n: length, max: 30000 })),
      ),
      h('textarea', {
        id: 'avs-script-input',
        className: 'avs-textarea avs-script-input',
        rows: 18,
        maxLength: 30000,
        value: script,
        placeholder: t('scriptPlaceholder'),
        'aria-label': t('scriptTitle'),
        disabled: locked,
        onChange: (event) => onFieldChange('script', event.target.value),
      }),
      tooLong
        ? h('p', { className: 'avs-warning-inline', role: 'alert' }, h(Glyph, { name: 'warning', size: 13 }), tr(t, 'scriptTooLongForBreakdown', { n: length, max: 12000 }))
        : h('p', { className: 'avs-hint' }, tr(t, 'scriptLengthHint', { n: length, max: 30000, limit: 12000 })),
      breakdown.error
        ? h(
            'div',
            { className: 'avs-form-error', role: 'alert' },
            h(Glyph, { name: 'warning', size: 14 }),
            h('div', null, h('strong', null, t('breakdownErrorTitle')), h('p', null, breakdown.error)),
            h(Btn, { size: 'sm', icon: 'refresh', onClick: onBreakdown, disabled: breakdown.busy }, t('retry')),
          )
        : null,
    ),
    h(
      'div',
      { className: 'avs-card avs-script-side' },
      h('h3', null, t('breakdownSettingsTitle')),
      h(
        Field,
        { id: 'avs-script-ratio', label: t('projectAspectRatio'), hint: t('projectAspectRatioHint') },
        h(
          'select',
          { id: 'avs-script-ratio', className: 'avs-select', value: project.aspectRatio || '16:9', disabled: locked, onChange: (event) => onFieldChange('aspectRatio', event.target.value) },
          ['16:9', '9:16', '1:1'].map((ratio) => h('option', { key: ratio, value: ratio }, ratio)),
        ),
      ),
      h(
        Field,
        { id: 'avs-script-duration', label: t('projectDefaultDuration'), hint: t('projectDefaultDurationHint') },
        h('input', {
          id: 'avs-script-duration',
          className: 'avs-input avs-input-narrow',
          type: 'number',
          min: AVS_SHOT_MIN,
          max: AVS_SHOT_MAX,
          step: 1,
          value: durationDraft,
          disabled: locked,
          onFocus: () => {
            durationFocusedRef.current = true;
          },
          onBlur: () => {
            durationFocusedRef.current = false;
            normalizeDurationDraft();
          },
          onChange: (event) => changeDurationDraft(event.target.value),
        }),
      ),
      h(
        Field,
        { id: 'avs-script-style', label: t('projectStyle'), hint: t('projectStyleHint') },
        h('textarea', {
          id: 'avs-script-style',
          className: 'avs-textarea',
          rows: 4,
          maxLength: 3000,
          value: project.style || '',
          placeholder: t('projectStylePlaceholder'),
          disabled: locked,
          onChange: (event) => onFieldChange('style', event.target.value),
        }),
      ),
      h('p', { className: 'avs-hint' }, t('breakdownSettingsAutoSaveHint')),
      h(
        'div',
        { className: 'avs-breakdown-actions' },
        h(
          Btn,
          {
            variant: 'primary',
            icon: 'spark',
            onClick: onBreakdown,
            disabled,
            title: empty ? t('breakdownEmptyScript') : tooLong ? t('breakdownScriptTooLong') : t('breakdownButtonHint'),
          },
          breakdown.busy ? h('span', { className: 'avs-btn-spinner', 'aria-hidden': 'true' }) : null,
          breakdown.busy ? t('breakdownRunning') : t('breakdownButton'),
        ),
        breakdown.busy ? h('p', { className: 'avs-hint' }, t('breakdownRunningHint')) : null,
        empty && !breakdown.busy ? h('p', { className: 'avs-hint avs-field-error' }, t('breakdownEmptyScript')) : null,
        tooLong && !breakdown.busy ? h('p', { className: 'avs-hint avs-field-error' }, t('breakdownScriptTooLong')) : null,
        shotsCount > 0
          ? h('p', { className: 'avs-hint' }, tr(t, 'breakdownReplaceHint', { n: shotsCount }))
          : null,
      ),
      h(
        'div',
        { className: 'avs-script-notes' },
        h('p', { className: 'avs-hint' }, t('breakdownInfoNote')),
        h('p', { className: 'avs-hint' }, t('breakdownStepsHint')),
      ),
    ),
  );
}

function ProjectWorkspace({ t, projectId, showToast, setLeaveGuard, onExit, onProjectDeleted }) {
  const [phase, setPhase] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [project, setProject] = useState(null);
  const [assets, setAssets] = useState([]);
  const [generations, setGenerations] = useState({});
  const [jobs, setJobs] = useState([]);
  const [backup, setBackup] = useState(null);
  const [engineState, setEngineState] = useState(null);
  const [subtab, setSubtabState] = useState('script');
  const [selectedShotId, setSelectedShotId] = useState(null);
  const [saveStatus, setSaveStatus] = useState('saved');
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(null);
  const [reloading, setReloading] = useState(false);
  const [savedTick, setSavedTick] = useState(0);
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const [preview, setPreview] = useState(null);
  const [promptBusy, setPromptBusy] = useState(false);
  const [promptModal, setPromptModal] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [breakdown, setBreakdown] = useState({ busy: false, error: '' });
  const [breakdownConfirm, setBreakdownConfirm] = useState(false);
  const [deleteShot, setDeleteShot] = useState(null);
  const [restoreDialog, setRestoreDialog] = useState(null);
  const [deleteProjectDialog, setDeleteProjectDialog] = useState(null);
  const [batch, setBatch] = useState(null);
  const [player, setPlayer] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [activateBusyId, setActivateBusyId] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [pxPerSec, setPxPerSec] = useState(40);
  const [menuOpen, setMenuOpen] = useState(false);
  const [leavePrompt, setLeavePrompt] = useState(null);

  const mountedRef = useRef(true);
  const projectRef = useRef(null);
  const assetsRef = useRef([]);
  const assetsByIdRef = useRef({});
  const baseRevisionRef = useRef(0);
  const jobsRef = useRef([]);
  const selectedShotIdRef = useRef(null);
  const subtabRef = useRef('script');
  const dataEpochRef = useRef(0);
  const previewSeqRef = useRef(0);
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const textEditRef = useRef(null);
  const loadSeqRef = useRef(0);
  const saveHandlerRef = useRef(null);
  const statusHandlerRef = useRef(null);
  const refreshStatusRef = useRef(null);
  const refreshAssetsRef = useRef(null);
  const cleanedSavePendingRef = useRef(false);
  const menuRef = useRef(null);
  const leaveResolverRef = useRef(null);

  const assetsById = useMemo(() => indexAssets(assets), [assets]);
  assetsByIdRef.current = assetsById;
  jobsRef.current = jobs;
  selectedShotIdRef.current = selectedShotId;
  subtabRef.current = subtab;

  const saveQueue = useMemo(
    () =>
      createSaveQueue({
        debounceMs: AVS_SAVE_DEBOUNCE_MS,
        save: () => (saveHandlerRef.current ? saveHandlerRef.current() : undefined),
        onStatus: (status, extra) => {
          if (statusHandlerRef.current) statusHandlerRef.current(status, extra);
        },
      }),
    [],
  );

  const setAssetList = useCallback((list) => {
    const next = Array.isArray(list) ? list : [];
    assetsRef.current = next;
    assetsByIdRef.current = indexAssets(next);
    setAssets(next);
  }, []);

  const refreshStatus = useCallback(async () => {
    const epoch = dataEpochRef.current;
    try {
      const status = await api.projectStatus(projectId);
      if (!mountedRef.current || epoch !== dataEpochRef.current) return;
      if (status && status.generations && typeof status.generations === 'object') setGenerations(status.generations);
      if (status && Array.isArray(status.jobs)) setJobs(status.jobs);
      if (status && status.backup !== undefined) setBackup(status.backup || null);
      setStatusError('');
    } catch (error) {
      if (!mountedRef.current || epoch !== dataEpochRef.current) return;
      setStatusError(formatApiError(error));
    }
  }, [projectId]);
  refreshStatusRef.current = refreshStatus;

  const refreshAssets = useCallback(async () => {
    try {
      const result = await api.assets();
      if (mountedRef.current && result && Array.isArray(result.assets)) setAssetList(result.assets);
    } catch {
      /* best-effort: keep the asset snapshot from the project state */
    }
  }, [setAssetList]);
  refreshAssetsRef.current = refreshAssets;

  const applyFullState = useCallback(
    (state, options) => {
      const opts = options || {};
      const nextProject = state && state.project && Array.isArray(state.project.shots) ? state.project : null;
      if (!nextProject) throw new Error('Project state is missing project data');
      dataEpochRef.current += 1;
      // Defensive clean-up of dangling references: a deleted asset media item
      // (or an unbound asset) may still be listed in referenceMediaIds/dialogue.
      // Sanitising here keeps every follow-up save valid even if the server
      // still carries old data; cleaned shots are persisted right away.
      const assetMap = Array.isArray(state.assets) ? indexAssets(state.assets) : null;
      let cleanedCount = 0;
      let projectToApply = nextProject;
      if (assetMap) {
        const cleanedShots = nextProject.shots.map((shot) => {
          const cleaned = sanitizeShotBindings(shot, assetMap);
          if (cleaned !== shot) cleanedCount += 1;
          return cleaned;
        });
        if (cleanedCount) projectToApply = Object.assign({}, nextProject, { shots: cleanedShots });
      }
      cleanedSavePendingRef.current = cleanedCount > 0;
      projectRef.current = projectToApply;
      setProject(projectToApply);
      baseRevisionRef.current = Number(projectToApply.revision) || 1;
      if (Array.isArray(state.assets)) setAssetList(state.assets);
      if (state.generations && typeof state.generations === 'object') setGenerations(state.generations);
      setJobs(Array.isArray(state.jobs) ? state.jobs : []);
      setBackup(state.backup || null);
      setPreview(null);
      previewSeqRef.current += 1;
      undoRef.current = [];
      redoRef.current = [];
      setUndoStack([]);
      setRedoStack([]);
      textEditRef.current = null;
      saveQueue.reset();
      setSaveStatus('saved');
      setSaveError('');
      setConflict(null);
      setActionError(null);
      setStatusError('');
      setPromptModal(null);
      setPromptBusy(false);
      setDeleteShot(null);
      setBatch(null);
      setPlayer(null);
      setBreakdownConfirm(false);
      setRestoreDialog(null);
      if (opts.subtab) {
        subtabRef.current = opts.subtab;
        setSubtabState(opts.subtab);
      }
      if (opts.warnings !== undefined) setWarnings(Array.isArray(opts.warnings) ? opts.warnings : []);
      else if (opts.clearWarnings) setWarnings([]);
      const currentSel = selectedShotIdRef.current;
      const nextSel = currentSel && projectToApply.shots.some((shot) => shot.id === currentSel) ? currentSel : projectToApply.shots[0] ? projectToApply.shots[0].id : null;
      selectedShotIdRef.current = nextSel;
      setSelectedShotId(nextSel);
      // Re-run the auto validator check even if the selection did not change
      // (e.g. restore-storyboard / reload after a 409 kept the same shot id).
      setSavedTick((value) => value + 1);
      setPhase('ready');
      if (cleanedCount) {
        // Persist the cleaned shots (same revision base) and refresh asset usage
        // so the library reflects the healed references.
        void refreshAssets();
        saveQueue.schedule();
      }
    },
    [refreshAssets, saveQueue, setAssetList],
  );

  const ensureSaved = useCallback(async () => {
    try {
      await saveQueue.flush();
      return { ok: true, error: '' };
    } catch (error) {
      const message = formatApiError(error);
      showToast(tr(t, 'saveBeforeActionFailed', { message }), 'error');
      return { ok: false, error: message };
    }
  }, [saveQueue, showToast, t]);

  const askLeaveDiscard = useCallback(
    (message) =>
      new Promise((resolve) => {
        leaveResolverRef.current = resolve;
        setLeavePrompt({ message: message || '' });
      }),
    [],
  );

  const settleLeavePrompt = useCallback((accepted) => {
    const resolve = leaveResolverRef.current;
    leaveResolverRef.current = null;
    setLeavePrompt(null);
    if (resolve) resolve(Boolean(accepted));
  }, []);

  const guardLeave = useCallback(async () => {
    if (breakdown.busy) {
      showToast(t('leaveBlockedBreakdown'), 'error');
      return false;
    }
    const saved = await ensureSaved();
    if (saved.ok) return true;
    // A 409 conflict keeps the existing reload/overwrite flow: stay on the
    // project until the user resolves it.
    if (saveQueue.isBlocked() || isConflictError(saveQueue.getError())) return false;
    // Non-conflict save failure: offer an explicit "discard and leave" path so
    // the user is never trapped in the project by a failing save.
    const accepted = await askLeaveDiscard(saved.error);
    if (!accepted) return false;
    saveQueue.reset();
    return true;
  }, [askLeaveDiscard, breakdown.busy, ensureSaved, saveQueue, showToast, t]);

  /* ── save pipeline ── */
  async function doSave() {
    const current = projectRef.current;
    if (!current) return;
    const payload = {
      baseRevision: baseRevisionRef.current,
      title: (current.title || '').trim() || t('projectUntitled'),
      script: current.script || '',
      aspectRatio: current.aspectRatio || '16:9',
      style: current.style || '',
      defaultDurationSec: clampNumber(Math.round(Number(current.defaultDurationSec) || 6), AVS_SHOT_MIN, AVS_SHOT_MAX),
      shots: current.shots || [],
    };
    const result = await api.updateProject(projectId, payload);
    if (!mountedRef.current) return;
    const savedProject = result && result.project ? result.project : null;
    if (savedProject) {
      baseRevisionRef.current = Number(savedProject.revision) || baseRevisionRef.current + 1;
      const latest = projectRef.current;
      if (latest) {
        const next = Object.assign({}, latest, {
          revision: savedProject.revision !== undefined ? savedProject.revision : latest.revision,
          updatedAt: savedProject.updatedAt || latest.updatedAt,
        });
        projectRef.current = next;
        setProject(next);
      }
    }
    const hasStatusPayload = Boolean(
      result && typeof result === 'object' && (result.generations !== undefined || Array.isArray(result.jobs) || result.backup !== undefined),
    );
    if (hasStatusPayload) {
      dataEpochRef.current += 1;
      if (result.generations && typeof result.generations === 'object') setGenerations(result.generations);
      if (Array.isArray(result.jobs)) setJobs(result.jobs);
      if (result.backup !== undefined) setBackup(result.backup || null);
    } else {
      void refreshStatusRef.current();
    }
    if (cleanedSavePendingRef.current) {
      // The sanitised shots are now on the server; refresh asset usage so the
      // library no longer counts the removed references.
      cleanedSavePendingRef.current = false;
      void refreshAssetsRef.current();
    }
    setSavedTick((value) => value + 1);
  }

  function handleSaveStatus(status, extra) {
    if (!mountedRef.current) return;
    if (status === 'dirty') {
      setSaveStatus('dirty');
      setSaveError('');
      setConflict(null);
    } else if (status === 'saving') {
      setSaveStatus('saving');
      setSaveError('');
    } else if (status === 'saved') {
      setSaveStatus('saved');
      setSaveError('');
      setConflict(null);
    } else if (status === 'error') {
      setSaveStatus('error');
      setSaveError(formatApiError(extra && extra.error));
    } else if (status === 'conflict') {
      const error = extra && extra.error;
      const details = error && error.details ? error.details : null;
      let currentRevision;
      if (details) {
        if (Number.isFinite(details.currentRevision)) currentRevision = details.currentRevision;
        else if (details.current && Number.isFinite(details.current.revision)) currentRevision = details.current.revision;
      }
      setSaveStatus('conflict');
      setConflict({ message: formatApiError(error), currentRevision });
    }
  }
  saveHandlerRef.current = doSave;
  statusHandlerRef.current = handleSaveStatus;

  /* ── loading ── */
  const loadProject = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setPhase('loading');
    setLoadError('');
    setWarnings([]);
    setBreakdown({ busy: false, error: '' });
    setBreakdownConfirm(false);
    setDeleteShot(null);
    setRestoreDialog(null);
    setDeleteProjectDialog(null);
    setBatch(null);
    setPlayer(null);
    setPromptModal(null);
    setPromptBusy(false);
    setActionError(null);
    setStatusError('');
    setMenuOpen(false);
    setSelectedShotId(null);
    selectedShotIdRef.current = null;
    try {
      const results = await Promise.all([api.project(projectId), api.engine().catch(() => null)]);
      if (seq !== loadSeqRef.current || !mountedRef.current) return;
      if (results[1]) setEngineState(results[1]);
      const state = results[0];
      const initialSubtab = state && state.project && Array.isArray(state.project.shots) && state.project.shots.length ? 'storyboard' : 'script';
      applyFullState(state, { subtab: initialSubtab });
    } catch (error) {
      if (seq !== loadSeqRef.current || !mountedRef.current) return;
      setLoadError(formatApiError(error));
      setPhase('error');
    }
  }, [applyFullState, projectId]);

  const reloadProject = useCallback(async () => {
    if (reloading) return;
    setReloading(true);
    try {
      const state = await api.project(projectId);
      if (!mountedRef.current) return;
      applyFullState(state, { subtab: subtabRef.current, clearWarnings: false });
      setRestoreDialog(null);
      setDeleteProjectDialog(null);
      setBreakdownConfirm(false);
      setBreakdown({ busy: false, error: '' });
      showToast(t('projectReloadedToast'));
    } catch (error) {
      if (mountedRef.current) showToast(tr(t, 'reloadFailed', { message: formatApiError(error) }), 'error');
    } finally {
      if (mountedRef.current) setReloading(false);
    }
  }, [applyFullState, projectId, reloading, showToast, t]);

  async function overwriteConflict() {
    if (!conflict) return;
    if (!Number.isFinite(conflict.currentRevision)) {
      showToast(t('conflictNoRevision'), 'error');
      return;
    }
    baseRevisionRef.current = conflict.currentRevision;
    setConflict(null);
    try {
      await saveQueue.flush();
      showToast(t('overwriteSavedToast'));
    } catch (error) {
      showToast(tr(t, 'overwriteFailed', { message: formatApiError(error) }), 'error');
    }
  }

  /* ── preview / validator ── */
  const loadPreviewFor = useCallback(
    async (shotId) => {
      if (!shotId) return null;
      const seq = ++previewSeqRef.current;
      if (mountedRef.current) setPreview({ shotId, phase: 'loading', compiled: null, validator: null, error: '' });
      try {
        const result = await api.promptPreview(projectId, shotId);
        if (!mountedRef.current || seq !== previewSeqRef.current) return null;
        const next = {
          shotId,
          phase: 'ready',
          compiled: result && result.compiled ? result.compiled : {},
          validator: result && result.validator ? result.validator : { canGenerate: false, errors: [], warnings: [] },
          error: '',
        };
        setPreview(next);
        return next;
      } catch (error) {
        if (!mountedRef.current || seq !== previewSeqRef.current) return null;
        const next = { shotId, phase: 'error', compiled: null, validator: null, error: formatApiError(error) };
        setPreview(next);
        return next;
      }
    },
    [projectId],
  );

  async function recheckPreview() {
    const shotId = selectedShotIdRef.current;
    if (!shotId) return;
    const saved = await ensureSaved();
    if (!saved.ok) return;
    await loadPreviewFor(shotId);
  }

  async function openPromptPreview() {
    const shotId = selectedShotIdRef.current;
    if (!shotId || promptBusy) return;
    setPromptBusy(true);
    try {
      const saved = await ensureSaved();
      if (!saved.ok) return;
      const result = await api.promptPreview(projectId, shotId);
      if (!mountedRef.current) return;
      const compiled = result && result.compiled ? result.compiled : {};
      const validator = result && result.validator ? result.validator : { canGenerate: false, errors: [], warnings: [] };
      previewSeqRef.current += 1;
      setPreview({ shotId, phase: 'ready', compiled, validator, error: '' });
      setPromptModal({ shotId, compiled, validator });
    } catch (error) {
      if (!mountedRef.current) return;
      const message = formatApiError(error);
      setPreview({ shotId, phase: 'error', compiled: null, validator: null, error: message });
      showToast(tr(t, 'promptFailed', { message }), 'error');
    } finally {
      if (mountedRef.current) setPromptBusy(false);
    }
  }

  /* ── local edits + undo/redo ── */
  function invalidatePreview() {
    previewSeqRef.current += 1;
    setPreview(null);
  }

  function updateProjectField(key, value) {
    // Script/settings editing is locked while a breakdown is running; this
    // guard is the last line of defence behind the disabled inputs.
    if (breakdown.busy) return;
    const current = projectRef.current;
    if (!current || current[key] === value) return;
    const next = Object.assign({}, current, { [key]: value });
    projectRef.current = next;
    setProject(next);
    invalidatePreview();
    saveQueue.schedule();
  }

  function pushUndoSnapshot(beforeShots) {
    const nextUndo = pushHistoryStack(undoRef.current, beforeShots);
    undoRef.current = nextUndo;
    redoRef.current = [];
    setUndoStack(nextUndo);
    setRedoStack([]);
  }

  function commitShots(updater, options) {
    const current = projectRef.current;
    if (!current) return;
    const opts = options || {};
    const before = current.shots;
    const after = typeof updater === 'function' ? updater(before) : updater;
    if (!after || after === before) return;
    const sanitized = after.map((shot) => sanitizeShotBindings(shot, assetsByIdRef.current || {}));
    if (opts.history) pushUndoSnapshot(before);
    const nextProject = Object.assign({}, current, { shots: sanitized });
    projectRef.current = nextProject;
    setProject(nextProject);
    invalidatePreview();
    saveQueue.schedule();
    if (opts.selectId !== undefined) {
      selectedShotIdRef.current = opts.selectId;
      setSelectedShotId(opts.selectId);
    }
  }

  function patchShot(shotId, patch, options) {
    const current = projectRef.current;
    if (!current) return;
    const index = current.shots.findIndex((shot) => shot.id === shotId);
    if (index === -1) return;
    const before = current.shots;
    let nextShot = Object.assign({}, before[index], patch, { updatedAt: nowIso() });
    nextShot = sanitizeShotBindings(nextShot, assetsByIdRef.current || {});
    if (options && options.history) pushUndoSnapshot(before);
    const nextShots = before.slice();
    nextShots[index] = nextShot;
    const nextProject = Object.assign({}, current, { shots: nextShots });
    projectRef.current = nextProject;
    setProject(nextProject);
    invalidatePreview();
    saveQueue.schedule();
  }

  function beginTextEdit() {
    if (!textEditRef.current && projectRef.current) textEditRef.current = clone(projectRef.current.shots);
  }

  function commitTextEdit() {
    const start = textEditRef.current;
    textEditRef.current = null;
    if (!start || !projectRef.current) return;
    if (JSON.stringify(start) === JSON.stringify(projectRef.current.shots)) return;
    pushUndoSnapshot(start);
  }

  function applyHistoryShots(nextShots, nextUndo, nextRedo) {
    const current = projectRef.current;
    if (!current) return;
    undoRef.current = nextUndo;
    redoRef.current = nextRedo;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    const sanitized = nextShots.map((shot) => sanitizeShotBindings(shot, assetsByIdRef.current || {}));
    const nextProject = Object.assign({}, current, { shots: sanitized });
    projectRef.current = nextProject;
    setProject(nextProject);
    saveQueue.schedule();
    textEditRef.current = null;
    previewSeqRef.current += 1;
    setPreview(null);
    const currentSel = selectedShotIdRef.current;
    const nextSel = currentSel && sanitized.some((shot) => shot.id === currentSel) ? currentSel : sanitized[0] ? sanitized[0].id : null;
    selectedShotIdRef.current = nextSel;
    setSelectedShotId(nextSel);
  }

  function undo() {
    const stack = undoRef.current;
    if (!stack.length || !projectRef.current) return;
    const previous = stack[stack.length - 1];
    const nextUndo = stack.slice(0, -1);
    const nextRedo = pushHistoryStack(redoRef.current, projectRef.current.shots);
    applyHistoryShots(clone(previous), nextUndo, nextRedo);
  }

  function redo() {
    const stack = redoRef.current;
    if (!stack.length || !projectRef.current) return;
    const nextShots = stack[stack.length - 1];
    const nextRedo = stack.slice(0, -1);
    const nextUndo = pushHistoryStack(undoRef.current, projectRef.current.shots);
    applyHistoryShots(clone(nextShots), nextUndo, nextRedo);
  }

  /* ── storyboard operations ── */
  function selectShotById(id) {
    selectedShotIdRef.current = id;
    setSelectedShotId(id);
    setActionError(null);
  }

  function selectRelativeShot(id, delta) {
    const current = projectRef.current;
    if (!current) return;
    const index = current.shots.findIndex((shot) => shot.id === id);
    if (index === -1) return;
    const target = current.shots[index + delta];
    if (target) selectShotById(target.id);
  }

  function changeSubtab(next) {
    subtabRef.current = next;
    setSubtabState(next);
    setMenuOpen(false);
    if (next === 'storyboard') {
      const current = projectRef.current;
      if (current && current.shots.length && !selectedShotIdRef.current) selectShotById(current.shots[0].id);
    }
  }

  function addShot() {
    const current = projectRef.current;
    if (!current) return;
    const shot = newShot(current.defaultDurationSec || 6);
    const selected = selectedShotIdRef.current;
    commitShots(
      (shots) => {
        const index = shots.findIndex((entry) => entry.id === selected);
        const at = index === -1 ? shots.length : index + 1;
        return shots.slice(0, at).concat([shot], shots.slice(at));
      },
      { history: true, selectId: shot.id },
    );
    setActionError(null);
  }

  function duplicateSelectedShot() {
    const current = projectRef.current;
    if (!current) return;
    const selected = selectedShotIdRef.current;
    const index = current.shots.findIndex((entry) => entry.id === selected);
    if (index === -1) return;
    const copy = duplicateShot(current.shots[index]);
    commitShots(
      (shots) => {
        const at = shots.findIndex((entry) => entry.id === selected);
        return shots.slice(0, at + 1).concat([copy], shots.slice(at + 1));
      },
      { history: true, selectId: copy.id },
    );
    showToast(t('shotDuplicatedToast'));
  }

  function splitSelectedShot() {
    const current = projectRef.current;
    if (!current) return;
    const selected = selectedShotIdRef.current;
    const index = current.shots.findIndex((entry) => entry.id === selected);
    if (index === -1) return;
    const parts = splitShot(current.shots[index]);
    commitShots(
      (shots) => {
        const at = shots.findIndex((entry) => entry.id === selected);
        return shots.slice(0, at).concat(parts, shots.slice(at + 1));
      },
      { history: true, selectId: parts[0].id },
    );
    showToast(t('shotSplitToast'));
  }

  function requestDeleteShot() {
    const current = projectRef.current;
    if (!current) return;
    const selected = selectedShotIdRef.current;
    const index = current.shots.findIndex((entry) => entry.id === selected);
    if (index === -1) return;
    const shot = current.shots[index];
    setDeleteShot({
      shot,
      index,
      hasActive: Boolean(activeJobForShot(jobsRef.current, selected)),
      generationCount: shotGenerations(generations, selected).length,
    });
  }

  function confirmDeleteShot() {
    const target = deleteShot;
    if (!target) return;
    const current = projectRef.current;
    if (!current) {
      setDeleteShot(null);
      return;
    }
    const index = current.shots.findIndex((entry) => entry.id === target.shot.id);
    if (index === -1) {
      setDeleteShot(null);
      return;
    }
    const next = current.shots.filter((entry) => entry.id !== target.shot.id);
    const nextSelected = next[Math.min(index, next.length - 1)] || null;
    setDeleteShot(null);
    commitShots(() => next, { history: true, selectId: nextSelected ? nextSelected.id : null });
    showToast(t('shotDeletedToast'));
  }

  function resizeShot(shotId, duration) {
    const nextDuration = clampNumber(Math.round(Number(duration) || 1), AVS_SHOT_MIN, AVS_SHOT_MAX);
    const current = projectRef.current;
    if (!current) return;
    const shot = current.shots.find((entry) => entry.id === shotId);
    if (!shot || shot.plannedDurationSec === nextDuration) return;
    commitShots(
      (shots) => shots.map((entry) => (entry.id === shotId ? Object.assign({}, entry, { plannedDurationSec: nextDuration, updatedAt: nowIso() }) : entry)),
      { history: true },
    );
  }

  function reorderShots(fromIndex, overIndex, side) {
    commitShots((shots) => reorderByDrop(shots, fromIndex, overIndex, side), { history: true });
  }

  /* ── generation ── */
  function openBatch(mode) {
    const current = projectRef.current;
    if (!current || !current.shots.length) return;
    if (mode === 'all') {
      setBatch({ mode: 'all', targetIds: current.shots.map((shot) => shot.id), busy: false, error: '' });
      return;
    }
    const selected = selectedShotIdRef.current;
    if (!selected || !current.shots.some((shot) => shot.id === selected)) return;
    setBatch({ mode: 'selected', targetIds: [selected], busy: false, error: '' });
  }

  async function confirmBatch() {
    const current = batch;
    if (!current || current.busy || !current.targetIds.length) return;
    setBatch(Object.assign({}, current, { busy: true, error: '' }));
    const saved = await ensureSaved();
    if (!saved.ok) {
      if (mountedRef.current) setBatch((previous) => (previous ? Object.assign({}, previous, { busy: false, error: saved.error }) : previous));
      return;
    }
    try {
      const result = await api.createGenerations(projectId, current.targetIds);
      if (!mountedRef.current) return;
      const incoming = result && Array.isArray(result.jobs) ? result.jobs : [];
      setJobs((previous) => mergeJobs(previous, incoming));
      setBatch(null);
      setActionError(null);
      if (!incoming.length) void refreshStatusRef.current();
      showToast(t('batchStartedToast'));
    } catch (error) {
      if (!mountedRef.current) return;
      setBatch((previous) => (previous ? Object.assign({}, previous, { busy: false, error: formatApiError(error) }) : previous));
    }
  }

  async function generateShot() {
    const current = projectRef.current;
    const shotId = selectedShotIdRef.current;
    if (!current || !shotId) return;
    if (activeJobForShot(jobsRef.current, shotId)) return;
    setActionError(null);
    const saved = await ensureSaved();
    if (!saved.ok) {
      setActionError({ shotId, message: saved.error });
      return;
    }
    try {
      const result = await api.createGenerations(projectId, [shotId]);
      if (!mountedRef.current) return;
      const incoming = result && Array.isArray(result.jobs) ? result.jobs : [];
      setJobs((previous) => mergeJobs(previous, incoming));
      if (!incoming.length) void refreshStatusRef.current();
    } catch (error) {
      if (!mountedRef.current) return;
      const message = formatApiError(error);
      setActionError({ shotId, message });
      showToast(tr(t, 'generateFailed', { message }), 'error');
    }
  }

  async function cancelJob(job) {
    if (!job) return;
    try {
      const result = await api.cancelJob(job.id);
      if (!mountedRef.current) return;
      const updated = result && result.job ? result.job : result;
      setJobs((previous) => mergeJobs(previous, updated ? [updated] : []));
      void refreshStatusRef.current();
      showToast(t('cancelRequestedToast'));
    } catch (error) {
      if (mountedRef.current) showToast(tr(t, 'cancelFailed', { message: formatApiError(error) }), 'error');
    }
  }

  async function retryJob(job) {
    if (!job) return;
    setActionError(null);
    try {
      const result = await api.retryJob(job.id);
      if (!mountedRef.current) return;
      const updated = result && result.job ? result.job : result;
      setJobs((previous) => mergeJobs(previous, updated ? [updated] : []));
      void refreshStatusRef.current();
      showToast(t('retryRequestedToast'));
    } catch (error) {
      if (!mountedRef.current) return;
      const message = formatApiError(error);
      setActionError({ shotId: selectedShotIdRef.current, message });
      showToast(tr(t, 'retryFailed', { message }), 'error');
    }
  }

  async function activateGeneration(generation) {
    if (!generation || activateBusyId) return;
    const shotId = generation.shotId || selectedShotIdRef.current;
    if (!shotId) return;
    setActivateBusyId(generation.id);
    setActionError(null);
    try {
      const saved = await ensureSaved();
      if (!saved.ok) {
        if (mountedRef.current) setActionError({ shotId, message: saved.error });
        return;
      }
      const result = await api.activateGeneration(projectId, shotId, generation.id, generation.kind);
      if (!mountedRef.current) return;
      if (result && result.generations && typeof result.generations === 'object') setGenerations(result.generations);
      if (result && Array.isArray(result.jobs)) setJobs(result.jobs);
      if (!result || !result.generations) void refreshStatusRef.current();
      showToast(t('versionActivatedToast'));
    } catch (error) {
      if (!mountedRef.current) return;
      const message = formatApiError(error);
      setActionError({ shotId, message });
      showToast(tr(t, 'activateFailed', { message }), 'error');
    } finally {
      if (mountedRef.current) setActivateBusyId(null);
    }
  }

  /* ── breakdown / restore / delete ── */
  async function runBreakdown() {
    if (breakdown.busy) return;
    setBreakdown({ busy: true, error: '' });
    setBreakdownConfirm(false);
    const saved = await ensureSaved();
    if (!saved.ok) {
      if (mountedRef.current) setBreakdown({ busy: false, error: saved.error });
      return;
    }
    try {
      const result = await api.breakdown(projectId);
      if (!mountedRef.current) return;
      const nextWarnings = result && Array.isArray(result.warnings) ? result.warnings : [];
      applyFullState(result, { subtab: 'storyboard', warnings: nextWarnings });
      setBreakdown({ busy: false, error: '' });
      showToast(tr(t, 'breakdownDoneToast', { n: result && result.project && Array.isArray(result.project.shots) ? result.project.shots.length : 0 }));
    } catch (error) {
      if (!mountedRef.current) return;
      const message = formatApiError(error);
      setBreakdown({ busy: false, error: message });
      showToast(tr(t, 'breakdownFailed', { message }), 'error');
    }
  }

  function requestBreakdown() {
    if (breakdown.busy) return;
    const current = projectRef.current;
    if (!current) return;
    const script = (current.script || '').trim();
    if (!script) {
      setBreakdown({ busy: false, error: t('breakdownEmptyScript') });
      return;
    }
    if (script.length > 12000) {
      setBreakdown({ busy: false, error: t('breakdownScriptTooLong') });
      return;
    }
    if (current.shots.length > 0) {
      setBreakdownConfirm(true);
      return;
    }
    void runBreakdown();
  }

  function openRestoreDialog() {
    if (!backup || !backup.available) return;
    setRestoreDialog({ busy: false, error: '' });
  }

  async function confirmRestore() {
    if (!restoreDialog || restoreDialog.busy) return;
    setRestoreDialog({ busy: true, error: '' });
    const saved = await ensureSaved();
    if (!saved.ok) {
      if (mountedRef.current) setRestoreDialog({ busy: false, error: saved.error });
      return;
    }
    try {
      const result = await api.restoreStoryboard(projectId);
      if (!mountedRef.current) return;
      applyFullState(result, { subtab: 'storyboard', clearWarnings: true });
      setRestoreDialog(null);
      setBreakdown({ busy: false, error: '' });
      showToast(tr(t, 'restoreDoneToast', { n: result && result.project && Array.isArray(result.project.shots) ? result.project.shots.length : 0 }));
    } catch (error) {
      if (mountedRef.current) setRestoreDialog({ busy: false, error: formatApiError(error) });
    }
  }

  async function confirmDeleteProject() {
    if (!deleteProjectDialog || deleteProjectDialog.busy) return;
    setDeleteProjectDialog({ busy: true, error: '' });
    saveQueue.reset();
    try {
      await api.deleteProject(projectId);
      if (!mountedRef.current) return;
      setDeleteProjectDialog(null);
      showToast(t('projectDeletedToast'));
      if (onProjectDeleted) onProjectDeleted();
    } catch (error) {
      if (mountedRef.current) setDeleteProjectDialog({ busy: false, error: formatApiError(error) });
    }
  }

  async function handleBack() {
    const ok = await guardLeave();
    if (ok && onExit) onExit();
  }

  async function createDraftAsset(kind, name) {
    const result = await api.createAsset({ kind, name, status: 'draft' });
    const asset = result && result.asset ? result.asset : result;
    if (!asset || !asset.id) throw new Error(t('assetCreateFailed'));
    const normalized = Object.assign({ aliases: [], summary: '', description: '', facets: [], media: [], tags: [], usage: [], status: 'draft' }, asset);
    const next = assetsRef.current.filter((entry) => entry.id !== normalized.id).concat([normalized]);
    setAssetList(next);
    return normalized;
  }

  /* ── effects ── */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      saveQueue.flushNow();
    };
  }, [saveQueue]);

  // Warn before closing/reloading the browser tab while a save is pending or in flight.
  useEffect(() => {
    const onBeforeUnload = (event) => {
      if (!saveQueue.isDirty() && !saveQueue.isSaving()) return undefined;
      if (event) {
        event.preventDefault();
        event.returnValue = '';
      }
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveQueue]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  useEffect(() => {
    if (typeof setLeaveGuard !== 'function') return undefined;
    setLeaveGuard(guardLeave);
    return () => setLeaveGuard(null);
  }, [guardLeave, setLeaveGuard]);

  useEffect(() => {
    if (!project) return;
    if (selectedShotId && !project.shots.some((shot) => shot.id === selectedShotId)) {
      const next = project.shots[0] ? project.shots[0].id : null;
      selectedShotIdRef.current = next;
      setSelectedShotId(next);
    }
  }, [project, selectedShotId]);

  useEffect(() => {
    setActionError(null);
  }, [selectedShotId]);

  const hasActiveJobs = jobs.some((job) => isActiveJob(job));

  useEffect(() => {
    if (!hasActiveJobs) return undefined;
    setNowTick(Date.now());
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasActiveJobs]);

  useEffect(() => {
    if (!hasActiveJobs || phase !== 'ready') return undefined;
    let cancelled = false;
    let timer = null;
    const tick = async () => {
      if (cancelled) return;
      await refreshStatus();
      if (!cancelled) timer = setTimeout(tick, AVS_POLL_MS);
    };
    timer = setTimeout(tick, 600);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [hasActiveJobs, phase, refreshStatus]);

  useEffect(() => {
    if (phase !== 'ready' || !selectedShotId) return undefined;
    if (saveStatus === 'saving' || saveStatus === 'dirty' || saveStatus === 'error' || saveStatus === 'conflict') return undefined;
    if (saveQueue.isDirty() || saveQueue.isSaving()) return undefined;
    const shotId = selectedShotId;
    const timer = setTimeout(() => {
      if (saveQueue.isDirty() || saveQueue.isSaving()) return;
      void loadPreviewFor(shotId);
    }, 300);
    return () => clearTimeout(timer);
  }, [phase, selectedShotId, savedTick, saveStatus, loadPreviewFor, saveQueue]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  /* ── render ── */
  if (phase === 'loading') {
    return h('div', { className: 'avs-pane' }, h(Spinner, { label: t('projectLoading') }));
  }
  if (phase === 'error' || !project) {
    return h(
      'div',
      { className: 'avs-pane' },
      h(
        'div',
        { className: 'avs-errorbox', role: 'alert' },
        h('h2', null, t('loadFailed')),
        h('p', null, loadError || t('projectLoadFailed')),
        h(
          'div',
          { className: 'avs-errorbox-actions' },
          h(Btn, { variant: 'primary', icon: 'refresh', onClick: () => void loadProject() }, t('retry')),
          h(Btn, { icon: 'chevronLeft', onClick: () => { if (onExit) onExit(); } }, t('backToProjects')),
        ),
      ),
    );
  }

  const shots = project.shots;
  const selectedIndex = shots.findIndex((shot) => shot.id === selectedShotId);
  const selectedShot = selectedIndex !== -1 ? shots[selectedIndex] : null;
  const totalDuration = shots.reduce((sum, shot) => sum + (Number(shot.plannedDurationSec) || 0), 0);
  const backupAvailable = Boolean(backup && backup.available);
  const selectedActionError = actionError && actionError.shotId === selectedShotId ? actionError.message : '';
  const promptShotIndex = promptModal ? shots.findIndex((shot) => shot.id === promptModal.shotId) : -1;

  return h(
    'div',
    { className: 'avs-workspace' },
    h(
      'div',
      { className: 'avs-projecthead' },
      h(
        'div',
        { className: 'avs-projecthead-top' },
        h(Btn, { variant: 'ghost', icon: 'chevronLeft', onClick: () => void handleBack(), className: 'avs-backbtn', title: t('backToProjectsHint') }, t('backToProjects')),
        h(
          'div',
          { className: 'avs-projecthead-title' },
          h('input', {
            className: 'avs-projtitle-input',
            value: project.title || '',
            maxLength: 120,
            placeholder: t('projectUntitled'),
            'aria-label': t('projectTitle'),
            disabled: breakdown.busy,
            onChange: (event) => updateProjectField('title', event.target.value),
            onBlur: () => {
              const current = projectRef.current;
              if (current && !(current.title || '').trim()) updateProjectField('title', t('projectUntitled'));
            },
          }),
          h(
            'span',
            { className: 'avs-savestate is-' + saveStatus, role: 'status', 'aria-live': 'polite', title: saveError || undefined },
            saveStatus === 'saving' ? h('span', { className: 'avs-spinner avs-spinner-xs', 'aria-hidden': 'true' }) : h(Glyph, { name: saveStatus === 'saved' ? 'check' : saveStatus === 'dirty' ? 'pencil' : 'warning', size: 12 }),
            saveStatusLabel(t, saveStatus),
          ),
        ),
        h(
          'div',
          { className: 'avs-projecthead-actions' },
          h('span', { className: 'avs-project-meta' }, tr(t, 'projectMeta', { shots: shots.length, seconds: totalDuration, ratio: project.aspectRatio || '16:9' })),
          h(
            'div',
            { className: 'avs-menu-wrap', ref: menuRef },
            h(
              'button',
              {
                type: 'button',
                className: 'avs-iconbtn',
                'aria-label': t('projectMenu'),
                'aria-haspopup': 'menu',
                'aria-expanded': menuOpen ? 'true' : 'false',
                disabled: breakdown.busy,
                title: t('projectMenu'),
                onClick: () => setMenuOpen((value) => !value),
              },
              h(Glyph, { name: 'dots', size: 15 }),
            ),
            menuOpen
              ? h(
                  'div',
                  { className: 'avs-menu', role: 'menu', 'aria-label': t('projectMenu') },
                  h(
                    'button',
                    {
                      type: 'button',
                      role: 'menuitem',
                      className: 'avs-menuitem',
                      disabled: !backupAvailable,
                      title: backupAvailable
                        ? tr(t, 'restoreMenuItemHint', { n: backup.shotCount || 0, time: fmtDateTime(backup.createdAt) })
                        : t('noBackupHint'),
                      onClick: () => {
                        setMenuOpen(false);
                        openRestoreDialog();
                      },
                    },
                    h(Glyph, { name: 'undo', size: 14 }),
                    h('span', null, t('restoreMenuItem')),
                    backupAvailable ? h('span', { className: 'avs-menu-meta' }, tr(t, 'backupShots', { n: backup.shotCount || 0 })) : null,
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      role: 'menuitem',
                      className: 'avs-menuitem is-danger',
                      onClick: () => {
                        setMenuOpen(false);
                        setDeleteProjectDialog({ busy: false, error: '' });
                      },
                    },
                    h(Glyph, { name: 'trash', size: 14 }),
                    h('span', null, t('deleteProject')),
                  ),
                )
              : null,
          ),
        ),
      ),
      h(
        'div',
        { className: 'avs-subtabs', role: 'tablist', 'aria-label': t('projectTabsLabel') },
        [
          { id: 'script', label: t('subtabsScript'), icon: 'doc' },
          { id: 'storyboard', label: t('subtabsStoryboard'), icon: 'film', count: shots.length },
        ].map((entry) =>
          h(
            'button',
            {
              key: entry.id,
              type: 'button',
              role: 'tab',
              'aria-selected': subtab === entry.id ? 'true' : 'false',
              className: 'avs-subtab' + (subtab === entry.id ? ' is-active' : ''),
              disabled: breakdown.busy,
              onClick: () => changeSubtab(entry.id),
            },
            h(Glyph, { name: entry.icon, size: 14 }),
            entry.label,
            entry.count !== undefined ? h('span', { className: 'avs-count' }, entry.count) : null,
          ),
        ),
      ),
    ),
    conflict
      ? h(
          'div',
          { className: 'avs-form-error avs-banner', role: 'alert' },
          h(Glyph, { name: 'warning', size: 14 }),
          h(
            'div',
            { className: 'avs-banner-copy' },
            h('strong', null, t('conflictBannerTitle')),
            h('p', null, tr(t, 'conflictBannerMessage', { message: conflict.message })),
            h('p', { className: 'avs-hint' }, t('conflictBannerHint')),
          ),
          h(
            'div',
            { className: 'avs-banner-actions' },
            h(Btn, { size: 'sm', icon: 'refresh', onClick: () => void reloadProject(), disabled: reloading }, reloading ? t('reloading') : t('reloadFromServer')),
            h(
              Btn,
              {
                size: 'sm',
                variant: 'primary',
                icon: 'check',
                onClick: () => void overwriteConflict(),
                disabled: !Number.isFinite(conflict.currentRevision),
                title: Number.isFinite(conflict.currentRevision) ? t('overwriteWithLocalHint') : t('conflictNoRevision'),
              },
              t('overwriteWithLocal'),
            ),
          ),
        )
      : null,
    saveStatus === 'error'
      ? h(
          'div',
          { className: 'avs-form-error avs-banner', role: 'alert' },
          h(Glyph, { name: 'warning', size: 14 }),
          h('div', { className: 'avs-banner-copy' }, h('strong', null, t('saveErrorTitle')), h('p', null, saveError || t('saveFailed'))),
          h('div', { className: 'avs-banner-actions' }, h(Btn, { size: 'sm', icon: 'refresh', onClick: () => void ensureSaved() }, t('retrySave'))),
        )
      : null,
    statusError
      ? h(
          'div',
          { className: 'avs-form-error avs-banner', role: 'alert' },
          h(Glyph, { name: 'warning', size: 14 }),
          h('div', { className: 'avs-banner-copy' }, h('strong', null, t('statusRefreshTitle')), h('p', null, tr(t, 'statusRefreshFailed', { message: statusError }))),
          h('div', { className: 'avs-banner-actions' }, h(Btn, { size: 'sm', icon: 'refresh', onClick: () => void refreshStatus() }, t('retry'))),
        )
      : null,
    warnings.length
      ? h(
          'div',
          { className: 'avs-warningbox avs-banner', role: 'status' },
          h(
            'div',
            { className: 'avs-warning-body' },
            h(
              'div',
              { className: 'avs-warning-head' },
              h('strong', null, tr(t, 'breakdownWarningsTitle', { n: warnings.length })),
              h(Btn, { size: 'sm', variant: 'ghost', icon: 'close', onClick: () => setWarnings([]) }, t('dismiss')),
            ),
            h('ul', null, warnings.map((entry, index) => h('li', { key: index }, entry))),
          ),
        )
      : null,
    h(
      'div',
      { className: 'avs-workspace-body' },
      subtab === 'script'
        ? h(
            'div',
            { className: 'avs-script-scroll' },
            h(ScriptTab, {
              t,
              project,
              shotsCount: shots.length,
              breakdown,
              onFieldChange: updateProjectField,
              onBreakdown: requestBreakdown,
            }),
          )
        : h(
            'div',
            { className: 'avs-storyboard' },
            h(
              'div',
              { className: 'avs-timeline-col' },
              h(TimelineToolbar, {
                t,
                shots,
                totalDuration,
                selectedShot,
                selectedIndex,
                canUndo: undoStack.length > 0,
                canRedo: redoStack.length > 0,
                onAdd: addShot,
                onDuplicate: duplicateSelectedShot,
                onSplit: splitSelectedShot,
                onDelete: requestDeleteShot,
                onUndo: undo,
                onRedo: redo,
                onGenerateSelected: () => openBatch('selected'),
                onGenerateAll: () => openBatch('all'),
                onPreview: () => setPlayer({ startIndex: selectedIndex >= 0 ? selectedIndex : 0 }),
                pxPerSec,
                onZoom: (value) => setPxPerSec(clampNumber(Math.round(value), 24, 80)),
              }),
              shots.length
                ? h(Timeline, {
                    t,
                    shots,
                    assetsById,
                    generations,
                    jobs,
                    selectedShotId,
                    pxPerSec,
                    onSelect: selectShotById,
                    onReorder: reorderShots,
                    onResize: resizeShot,
                  })
                : h(
                    'div',
                    { className: 'avs-timeline-empty' },
                    h(EmptyState, {
                      icon: 'film',
                      title: t('noShotsTitle'),
                      hint: t('noShotsHint'),
                      action: [
                        h(Btn, { key: 'script', variant: 'primary', icon: 'doc', onClick: () => changeSubtab('script') }, t('goToScript')),
                        h(Btn, { key: 'add', icon: 'plus', onClick: addShot }, t('addShot')),
                      ],
                    }),
                  ),
            ),
            h(
              'aside',
              { className: 'avs-shot-panel' + (selectedShot ? '' : ' is-empty'), 'aria-label': t('shotPanelAria') },
              selectedShot
                ? h(ShotPanel, {
                    t,
                    project,
                    shot: selectedShot,
                    index: selectedIndex,
                    totalShots: shots.length,
                    assetsById,
                    engineState,
                    generations,
                    jobs,
                    preview,
                    nowTick,
                    onSelectShot: selectRelativeShot,
                    onPatchShot: patchShot,
                    onBeginTextEdit: beginTextEdit,
                    onCommitTextEdit: commitTextEdit,
                    onOpenPrompt: () => void openPromptPreview(),
                    promptBusy,
                    onGenerateShot: () => void generateShot(),
                    generateError: '',
                    onCancelJob: (job) => void cancelJob(job),
                    onRetryJob: (job) => void retryJob(job),
                    onActivate: (generation) => void activateGeneration(generation),
                    activateBusyId,
                    actionError: selectedActionError,
                    onCreateDraftAsset: createDraftAsset,
                    onRecheckPreview: () => void recheckPreview(),
                  })
                : h(EmptyState, { icon: 'film', title: t('selectShotTitle'), hint: t('selectShotHint') }),
            ),
          ),
    ),
    breakdownConfirm
      ? h(ConfirmDialog, {
          title: t('breakdownConfirmTitle'),
          confirmLabel: t('breakdownConfirmButton'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => setBreakdownConfirm(false),
          onConfirm: () => {
            setBreakdownConfirm(false);
            void runBreakdown();
          },
          message: [
            h('p', { key: 'a' }, tr(t, 'breakdownConfirmMessage', { n: shots.length })),
            h('p', { key: 'b', className: 'avs-hint' }, t('breakdownConfirmHint')),
          ],
        })
      : null,
    deleteShot
      ? h(ConfirmDialog, {
          title: t('deleteShotTitle'),
          danger: true,
          confirmLabel: t('deleteShotConfirm'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => setDeleteShot(null),
          onConfirm: confirmDeleteShot,
          message: [
            h('p', { key: 'a' }, tr(t, 'deleteShotMessage', { n: deleteShot.index + 1, title: (deleteShot.shot.title || '').trim() || t('shotUntitled') })),
            deleteShot.hasActive ? h('p', { key: 'b', className: 'avs-hint avs-field-error' }, t('deleteShotActiveJobWarning')) : null,
            deleteShot.generationCount
              ? h('p', { key: 'c', className: 'avs-hint' }, tr(t, 'deleteShotGenerationsHint', { n: deleteShot.generationCount }))
              : null,
            h('p', { key: 'd', className: 'avs-hint' }, t('deleteShotUndoHint')),
          ],
        })
      : null,
    restoreDialog
      ? h(ConfirmDialog, {
          title: t('restoreTitle'),
          danger: true,
          busy: restoreDialog.busy,
          error: restoreDialog.error,
          confirmLabel: restoreDialog.busy ? t('restoring') : t('restoreConfirm'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => {
            if (!restoreDialog.busy) setRestoreDialog(null);
          },
          onConfirm: () => void confirmRestore(),
          message: [
            h('p', { key: 'a' }, tr(t, 'restoreMessage', { n: (backup && backup.shotCount) || 0, time: fmtDateTime(backup && backup.createdAt) })),
            shots.length
              ? h('p', { key: 'b', className: 'avs-hint avs-field-error' }, tr(t, 'restoreCurrentShotsWarning', { n: shots.length }))
              : h('p', { key: 'b', className: 'avs-hint' }, t('restoreEmptyCurrentHint')),
            h('p', { key: 'c', className: 'avs-hint' }, t('restoreHint')),
          ],
        })
      : null,
    deleteProjectDialog
      ? h(ConfirmDialog, {
          title: t('deleteProjectTitle'),
          danger: true,
          busy: deleteProjectDialog.busy,
          error: deleteProjectDialog.error,
          confirmLabel: deleteProjectDialog.busy ? t('deleting') : t('deleteProjectConfirm'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => {
            if (!deleteProjectDialog.busy) setDeleteProjectDialog(null);
          },
          onConfirm: () => void confirmDeleteProject(),
          message: [
            h('p', { key: 'a' }, tr(t, 'deleteProjectMessage', { title: project.title || t('projectUntitled') })),
            h('p', { key: 'b', className: 'avs-hint' }, t('deleteProjectHint')),
          ],
        })
      : null,
    batch
      ? h(BatchGenerateModal, {
          t,
          shots,
          targetIds: batch.targetIds,
          engineState,
          mode: batch.mode,
          busy: batch.busy,
          error: batch.error,
          onClose: () => {
            if (!batch.busy) setBatch(null);
          },
          onConfirm: () => void confirmBatch(),
        })
      : null,
    promptModal
      ? h(PromptPreviewModal, {
          t,
          data: promptModal,
          shotIndex: promptShotIndex >= 0 ? promptShotIndex : undefined,
          onClose: () => setPromptModal(null),
        })
      : null,
    player
      ? h(SequentialPreviewModal, {
          t,
          shots,
          generations,
          startIndex: player.startIndex,
          onClose: () => setPlayer(null),
        })
      : null,
    leavePrompt
      ? h(ConfirmDialog, {
          title: t('leaveDiscardTitle'),
          danger: true,
          confirmLabel: t('leaveDiscardConfirm'),
          cancelLabel: t('stayHere'),
          closeLabel: t('close'),
          onCancel: () => settleLeavePrompt(false),
          onConfirm: () => settleLeavePrompt(true),
          message: [
            h('p', { key: 'a' }, t('leaveDiscardMessage')),
            leavePrompt.message ? h('p', { key: 'b', className: 'avs-hint avs-field-error' }, leavePrompt.message) : null,
          ],
        })
      : null,
  );
}
