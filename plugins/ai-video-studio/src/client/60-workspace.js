/* ── project workspace ─────────────────────────────────────────────────
 * Owns the project state machine: loading, auto-save queue with 409 handling,
 * auto-preview/validator, polling of /status while jobs run, undo/redo,
 * breakdown/restore/delete, and the script/storyboard composition.
 */
function ScriptTab({ t, project, shotsCount, breakdown, onFieldChange, onBreakdown, locked }) {
  const script = project.script || '';
  const length = script.length;
  const tooLong = length > 12000;
  const empty = script.trim().length === 0;
  const editLocked = Boolean(breakdown.busy) || Boolean(locked);
  const disabled = editLocked || empty || tooLong;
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
        disabled: editLocked,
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
            h(Btn, { size: 'sm', icon: 'refresh', onClick: onBreakdown, disabled: editLocked }, t('retry')),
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
          { id: 'avs-script-ratio', className: 'avs-select', value: project.aspectRatio || '16:9', disabled: editLocked, onChange: (event) => onFieldChange('aspectRatio', event.target.value) },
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
          disabled: editLocked,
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
          disabled: editLocked,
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

/** "镜 1 → 6s，镜 2 → 5s" summary for auto-duration toasts. */
function summarizeAutoPlan(t, plan, project) {
  const shots = project && Array.isArray(project.shots) ? project.shots : [];
  const parts = [];
  for (const entry of Array.isArray(plan) ? plan : []) {
    if (!entry) continue;
    const index = shots.findIndex((shot) => shot.id === entry.shotId);
    const n = index >= 0 ? index + 1 : '?';
    const skipped = entry.skipped === 'active-job';
    const seconds = fmtSeconds(skipped ? entry.previousDurationSec : entry.durationSec);
    parts.push(
      skipped
        ? tr(t, 'autoDurationEntrySkipped', { n, seconds })
        : tr(t, 'autoDurationEntry', { n, seconds }),
    );
  }
  return parts.join(t('listSeparator'));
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
  const [actionError, setActionError] = useState(null);
  const [activateBusyId, setActivateBusyId] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [pxPerSec, setPxPerSec] = useState(40);
  const [menuOpen, setMenuOpen] = useState(false);
  const [leavePrompt, setLeavePrompt] = useState(null);
  const [planning, setPlanning] = useState(null);
  const [planWarnings, setPlanWarnings] = useState([]);
  const [deleteVersion, setDeleteVersion] = useState(null);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [playerPlaying, setPlayerPlaying] = useState(false);
  const [playerMuted, setPlayerMuted] = useState(false);
  const [playerError, setPlayerError] = useState('');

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
  const planningRef = useRef(null);
  const playheadRef = useRef(0);
  const playingRef = useRef(false);
  const segmentsRef = useRef([]);
  const generationsRef = useRef({});
  const currentSegmentRef = useRef(null);
  const currentVideoIdRef = useRef('');

  const assetsById = useMemo(() => indexAssets(assets), [assets]);
  assetsByIdRef.current = assetsById;
  jobsRef.current = jobs;
  selectedShotIdRef.current = selectedShotId;
  subtabRef.current = subtab;

  // M1.5: effective timeline durations (active video actual length wins over
  // planned), plus derived player state. Memoised before any early return.
  const timelineData = useMemo(
    () => computeTimelineSegments(project && Array.isArray(project.shots) ? project.shots : [], generations),
    [project, generations],
  );
  const segments = timelineData.segments;
  const totalDuration = timelineData.totalDuration;
  const playerVisible = useMemo(() => segments.some((segment) => segment.info.hasActiveVideo), [segments]);
  const currentSegment = segmentAtTime(segments, playheadSec);
  const currentVideo = currentSegment ? activeGeneration(generations, currentSegment.shot.id, 'video') : null;
  const currentKeyframe = currentSegment ? activeGeneration(generations, currentSegment.shot.id, 'keyframe') : null;
  const currentVideoId = currentVideo ? currentVideo.id : '';
  currentSegmentRef.current = currentSegment;
  currentVideoIdRef.current = currentVideoId;
  playheadRef.current = playheadSec;
  playingRef.current = playerPlaying;
  segmentsRef.current = segments;
  generationsRef.current = generations;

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
      const preparedShots = nextProject.shots.map((rawShot) => {
        const withMode = normalizeShotDurationMode(rawShot);
        if (!assetMap) return withMode;
        const cleaned = sanitizeShotBindings(withMode, assetMap);
        if (cleaned !== withMode) cleanedCount += 1;
        return cleaned;
      });
      if (preparedShots.some((shot, index) => shot !== nextProject.shots[index])) {
        projectToApply = Object.assign({}, nextProject, { shots: preparedShots });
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
      setPlayerPlaying(false);
      setPlayerError('');
      setPlanWarnings([]);
      setDeleteVersion(null);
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
      // Always send an explicit durationMode; old shots (missing field) are
      // persisted as 'fixed' so the server never has to guess.
      shots: (current.shots || []).map((shot) => normalizeShotDurationMode(shot)),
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
    setPlanning(null);
    planningRef.current = null;
    setPlanWarnings([]);
    setDeleteVersion(null);
    setPlayheadSec(0);
    setPlayerPlaying(false);
    setPlayerError('');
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
          assetSelections: result && Array.isArray(result.assetSelections) ? result.assetSelections : [],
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
    if (planningRef.current) return;
    const shotId = selectedShotIdRef.current;
    if (!shotId) return;
    const saved = await ensureSaved();
    if (!saved.ok) return;
    await loadPreviewFor(shotId);
  }

  async function openPromptPreview() {
    const shotId = selectedShotIdRef.current;
    if (!shotId || promptBusy || planningRef.current) return;
    setPromptBusy(true);
    try {
      const saved = await ensureSaved();
      if (!saved.ok) return;
      const result = await api.promptPreview(projectId, shotId);
      if (!mountedRef.current) return;
      const compiled = result && result.compiled ? result.compiled : {};
      const validator = result && result.validator ? result.validator : { canGenerate: false, errors: [], warnings: [] };
      const assetSelections =
        result && Array.isArray(result.assetSelections)
          ? result.assetSelections
          : compiled && Array.isArray(compiled.assetSelections)
            ? compiled.assetSelections
            : [];
      previewSeqRef.current += 1;
      setPreview({ shotId, phase: 'ready', compiled, validator, assetSelections, error: '' });
      setPromptModal({ shotId, compiled, validator, assetSelections });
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

  // True while the project/version state must not be edited: an AI breakdown
  // or an auto-duration estimate is in flight. `planningRef` is set
  // synchronously so guards work even before React re-renders the disabled UI.
  function isEditLocked() {
    return Boolean(breakdown.busy) || Boolean(planningRef.current);
  }

  function updateProjectField(key, value) {
    // Script/settings editing is locked while a breakdown is running; this
    // guard is the last line of defence behind the disabled inputs.
    if (isEditLocked()) return;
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
    if (isEditLocked()) return;
    const current = projectRef.current;
    if (!current) return;
    const opts = options || {};
    const before = current.shots;
    const after = typeof updater === 'function' ? updater(before) : updater;
    if (!after || after === before) return;
    const sanitized = after.map((shot) => normalizeShotDurationMode(sanitizeShotBindings(shot, assetsByIdRef.current || {})));
    // Structural changes pause playback; the playhead is clamped and aligned
    // with the selected shot by the player effects.
    setPlayerPlaying(false);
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
    if (isEditLocked()) return;
    const current = projectRef.current;
    if (!current) return;
    const index = current.shots.findIndex((shot) => shot.id === shotId);
    if (index === -1) return;
    const before = current.shots;
    let nextShot = Object.assign({}, before[index], patch, { updatedAt: nowIso() });
    nextShot = normalizeShotDurationMode(sanitizeShotBindings(nextShot, assetsByIdRef.current || {}));
    if (Object.prototype.hasOwnProperty.call(patch, 'plannedDurationSec')) setPlayerPlaying(false);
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
    if (isEditLocked()) return;
    const current = projectRef.current;
    if (!current) return;
    undoRef.current = nextUndo;
    redoRef.current = nextRedo;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    const sanitized = nextShots.map((shot) => normalizeShotDurationMode(sanitizeShotBindings(shot, assetsByIdRef.current || {})));
    setPlayerPlaying(false);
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
    if (isEditLocked()) return;
    const stack = undoRef.current;
    if (!stack.length || !projectRef.current) return;
    const previous = stack[stack.length - 1];
    const nextUndo = stack.slice(0, -1);
    const nextRedo = pushHistoryStack(redoRef.current, projectRef.current.shots);
    applyHistoryShots(clone(previous), nextUndo, nextRedo);
  }

  function redo() {
    if (isEditLocked()) return;
    const stack = redoRef.current;
    if (!stack.length || !projectRef.current) return;
    const nextShots = stack[stack.length - 1];
    const nextRedo = stack.slice(0, -1);
    const nextUndo = pushHistoryStack(undoRef.current, projectRef.current.shots);
    applyHistoryShots(clone(nextShots), nextUndo, nextRedo);
  }

  /* ── storyboard operations ── */
  function selectShotById(id) {
    if (isEditLocked()) return;
    selectedShotIdRef.current = id;
    setSelectedShotId(id);
    setActionError(null);
    // Selecting a shot (timeline card, panel prev/next) pauses playback and
    // moves the playhead to that shot's start so selection and playhead stay
    // in sync.
    setPlayerPlaying(false);
    const segment = segmentsRef.current.find((entry) => entry.shot.id === id);
    if (segment) setPlayheadSec(segment.start);
  }

  function selectRelativeShot(id, delta) {
    if (isEditLocked()) return;
    const current = projectRef.current;
    if (!current) return;
    const index = current.shots.findIndex((shot) => shot.id === id);
    if (index === -1) return;
    const target = current.shots[index + delta];
    if (target) selectShotById(target.id);
  }

  /* ── timeline player controls ── */
  function stepPlayerShot(delta) {
    if (planningRef.current) return;
    const list = segmentsRef.current;
    if (!list.length) return;
    const at = segmentAtTime(list, playheadRef.current);
    const index = at ? at.index : 0;
    const targetIndex = Math.min(list.length - 1, Math.max(0, index + delta));
    const target = list[targetIndex];
    if (target) selectShotById(target.shot.id);
  }

  function handleTogglePlay() {
    if (planningRef.current) return;
    if (playingRef.current) {
      setPlayerPlaying(false);
      return;
    }
    const list = segmentsRef.current;
    const gens = generationsRef.current;
    const from = playheadRef.current;
    // Play from the current playhead. If the current segment has no active
    // video, jump to the next shot that has one; if the playhead is at/after
    // the last video, restart from the first playable segment.
    let hit = nextPlayableSegment(list, gens, from);
    if (!hit) hit = nextPlayableSegment(list, gens, -1e-6);
    if (!hit) return;
    const targetTime = hit.segment.start + hit.offset;
    if (Math.abs(targetTime - from) > 0.02) setPlayheadSec(targetTime);
    if (selectedShotIdRef.current !== hit.segment.shot.id) {
      selectedShotIdRef.current = hit.segment.shot.id;
      setSelectedShotId(hit.segment.shot.id);
    }
    setPlayerError('');
    setPlayerPlaying(true);
  }

  function handlePlayerTime(absTime, shotId, videoId) {
    if (!playingRef.current) return;
    // Ignore stale timeupdate events fired by a previous shot's media element
    // after the playhead already moved to another shot.
    if (shotId && currentSegmentRef.current && currentSegmentRef.current.shot.id !== shotId) return;
    if (videoId && currentVideoIdRef.current !== videoId) return;
    const list = segmentsRef.current;
    const total = list.length ? list[list.length - 1].end : 0;
    const next = Math.min(Math.max(Number(absTime) || 0, 0), total);
    setPlayheadSec(next);
  }

  function handleVideoEnded(shotId, videoId) {
    if (planningRef.current) return;
    const list = segmentsRef.current;
    const gens = generationsRef.current;
    const at = segmentAtTime(list, playheadRef.current);
    if (!at) {
      setPlayerPlaying(false);
      return;
    }
    if (shotId && at.shot.id !== shotId) return;
    if (videoId && currentVideoIdRef.current !== videoId) return;
    // Continuously play the next shot that has an active video, skipping
    // shots without one. After the last video, stop at its end.
    const next = nextPlayableSegment(list, gens, at.end + 1e-6);
    if (next) {
      const targetTime = next.segment.start + next.offset;
      setPlayheadSec(targetTime);
      selectedShotIdRef.current = next.segment.shot.id;
      setSelectedShotId(next.segment.shot.id);
      setPlayerPlaying(true);
      return;
    }
    setPlayheadSec(Math.max(0, at.end - 0.01));
    setPlayerPlaying(false);
  }

  function handleScrub(sec) {
    if (planningRef.current) return;
    const list = segmentsRef.current;
    if (!list.length) return;
    const total = list[list.length - 1].end;
    const target = Math.min(Math.max(Number(sec) || 0, 0), total);
    // Dragging pauses playback and synchronises the selected shot with the
    // playhead so the right panel follows.
    setPlayerPlaying(false);
    setPlayheadSec(target);
    const segment = segmentAtTime(list, target);
    if (segment && selectedShotIdRef.current !== segment.shot.id) {
      selectedShotIdRef.current = segment.shot.id;
      setSelectedShotId(segment.shot.id);
    }
  }

  function handleToggleMute() {
    if (planningRef.current) return;
    setPlayerMuted((value) => !value);
  }

  function handlePlayerError(videoId) {
    if (videoId && currentVideoIdRef.current && currentVideoIdRef.current !== videoId) return;
    setPlayerPlaying(false);
    setPlayerError(t('playerVideoError'));
  }

  function changeSubtab(next) {
    if (isEditLocked()) return;
    if (next !== 'storyboard') setPlayerPlaying(false);
    subtabRef.current = next;
    setSubtabState(next);
    setMenuOpen(false);
    if (next === 'storyboard') {
      const current = projectRef.current;
      if (current && current.shots.length && !selectedShotIdRef.current) selectShotById(current.shots[0].id);
    }
  }

  function addShot() {
    if (isEditLocked()) return;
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
    if (isEditLocked()) return;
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
    if (isEditLocked()) return;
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
    if (isEditLocked()) return;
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
    if (isEditLocked()) return;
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
    if (isEditLocked()) return;
    const nextDuration = clampNumber(Math.round(Number(duration) || 1), AVS_SHOT_MIN, AVS_SHOT_MAX);
    const current = projectRef.current;
    if (!current) return;
    const shot = current.shots.find((entry) => entry.id === shotId);
    if (!shot || shot.plannedDurationSec === nextDuration) return;
    // Only fixed-duration shots without an active video may be resized; the
    // timeline handle is already disabled/explained, this is defence in depth.
    if (!canResizeShot(shot, generationsRef.current)) return;
    commitShots(
      (shots) => shots.map((entry) => (entry.id === shotId ? Object.assign({}, entry, { plannedDurationSec: nextDuration, updatedAt: nowIso() }) : entry)),
      { history: true },
    );
  }

  function reorderShots(fromIndex, overIndex, side) {
    if (isEditLocked()) return;
    commitShots((shots) => reorderByDrop(shots, fromIndex, overIndex, side), { history: true });
  }

  /* ── generation ── */
  function beginPlanning(kind) {
    planningRef.current = kind;
    setPlanning(kind);
    // Planning is a brief locked state: pause view-only playback and close the
    // project menu so selection/playhead cannot drift while the plan is in
    // flight. Edit interactions are blocked by the `locked` props/guards.
    setPlayerPlaying(false);
    setMenuOpen(false);
  }

  function endPlanning() {
    planningRef.current = null;
    if (mountedRef.current) setPlanning(null);
  }

  function applyPlanResult(result) {
    if (!mountedRef.current) return [];
    const nextProject = result && result.project;
    if (!nextProject || !Array.isArray(nextProject.shots)) throw new Error('Project state is missing project data');
    // Plan returns a full ProjectState plus plan/warnings: merge it like any
    // other full state (new revision, updated shots, stale generations), then
    // surface the plan-specific extras.
    applyFullState(result, { subtab: subtabRef.current });
    const plan = Array.isArray(result.plan) ? result.plan : [];
    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    setPlanWarnings(warnings);
    return plan;
  }

  function announcePlan(plan) {
    const list = summarizeAutoPlan(t, plan, projectRef.current);
    if (list) showToast(tr(t, 'autoDurationToast', { list }));
  }

  function handlePlanFailure(error, shotId) {
    if (!mountedRef.current) return;
    const message = formatApiError(error);
    if (isConflictError(error)) {
      // The plan ran against a stale revision (e.g. another tab changed the
      // project). Local edits were flushed before planning, so reloading is
      // safe; the user can retry or switch the shot to fixed.
      showToast(t('planConflictReloaded'), 'error');
      void reloadProject();
      return;
    }
    if (shotId) setActionError({ shotId, message });
    showToast(tr(t, 'planFailed', { message }), 'error');
  }

  async function openBatch(mode) {
    if (planningRef.current || batch || breakdown.busy) return;
    const current = projectRef.current;
    if (!current || !current.shots.length) return;
    let targetIds;
    if (mode === 'all') {
      targetIds = current.shots.map((shot) => shot.id);
    } else {
      const selected = selectedShotIdRef.current;
      if (!selected || !current.shots.some((shot) => shot.id === selected)) return;
      targetIds = [selected];
    }
    const autoTargets = targetIds.filter((id) => {
      const shot = current.shots.find((entry) => entry.id === id);
      return shot && shotDurationMode(shot) === 'auto';
    });
    if (!autoTargets.length) {
      // Fixed-only batch: no estimate call and no pre-flush; the confirmation
      // opens directly (it flushes when the user confirms).
      setBatch({ mode, targetIds, busy: false, error: '' });
      return;
    }
    // Batch = estimate first, confirm second. Flush pending edits so the plan
    // runs on the current revision, then open the confirmation with the
    // updated durations/modes.
    setActionError(null);
    beginPlanning(mode);
    try {
      const saved = await ensureSaved();
      if (!mountedRef.current) return;
      if (!saved.ok) {
        setActionError({ shotId: selectedShotIdRef.current, message: saved.error });
        return;
      }
      let result;
      try {
        result = await api.planDurations(projectId, targetIds);
      } catch (error) {
        if (mountedRef.current) handlePlanFailure(error, selectedShotIdRef.current);
        return;
      }
      if (!mountedRef.current) return;
      const plan = applyPlanResult(result);
      announcePlan(plan);
      const updated = projectRef.current;
      const validIds = targetIds.filter((id) => updated && updated.shots.some((shot) => shot.id === id));
      if (!validIds.length) return;
      setBatch({ mode, targetIds: validIds, busy: false, error: '' });
    } catch (error) {
      if (mountedRef.current) handlePlanFailure(error, selectedShotIdRef.current);
    } finally {
      endPlanning();
    }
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
    if (planningRef.current || breakdown.busy) return;
    const current = projectRef.current;
    const shotId = selectedShotIdRef.current;
    if (!current || !shotId) return;
    if (activeJobForShot(jobsRef.current, shotId)) return;
    const shot = current.shots.find((entry) => entry.id === shotId);
    if (!shot) return;
    const auto = shotDurationMode(shot) === 'auto';
    setActionError(null);

    const createTask = async () => {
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
    };

    if (!auto) {
      // Fixed single generation has no duration estimate: keep the M1 flow
      // (flush, then create) without entering the planning lock.
      const saved = await ensureSaved();
      if (!mountedRef.current) return;
      if (!saved.ok) {
        setActionError({ shotId, message: saved.error });
        return;
      }
      await createTask();
      return;
    }

    // Auto shots are re-estimated right before the task is created; a failed
    // estimate aborts generation without creating any job. All edit
    // interactions are locked while planning so the full-state merge below can
    // never overwrite edits made in flight.
    beginPlanning('shot');
    try {
      const saved = await ensureSaved();
      if (!mountedRef.current) return;
      if (!saved.ok) {
        setActionError({ shotId, message: saved.error });
        return;
      }
      let planResult;
      try {
        planResult = await api.planDurations(projectId, [shotId]);
      } catch (error) {
        if (mountedRef.current) handlePlanFailure(error, shotId);
        return;
      }
      if (!mountedRef.current) return;
      const plan = applyPlanResult(planResult);
      announcePlan(plan);
      await createTask();
    } finally {
      endPlanning();
    }
  }

  async function reestimateShot() {
    if (planningRef.current || breakdown.busy) return;
    const shotId = selectedShotIdRef.current;
    const current = projectRef.current;
    if (!shotId || !current) return;
    const shot = current.shots.find((entry) => entry.id === shotId);
    if (!shot || shotDurationMode(shot) !== 'auto') return;
    if (activeJobForShot(jobsRef.current, shotId)) {
      showToast(t('reestimateBlockedActiveJob'), 'error');
      return;
    }
    setActionError(null);
    beginPlanning('reestimate');
    try {
      const saved = await ensureSaved();
      if (!mountedRef.current) return;
      if (!saved.ok) {
        setActionError({ shotId, message: saved.error });
        return;
      }
      let result;
      try {
        result = await api.planDurations(projectId, [shotId]);
      } catch (error) {
        if (mountedRef.current) handlePlanFailure(error, shotId);
        return;
      }
      if (!mountedRef.current) return;
      const plan = applyPlanResult(result);
      announcePlan(plan);
    } finally {
      endPlanning();
    }
  }

  /* ── version deletion ── */
  function requestDeleteGeneration(generation) {
    if (!generation || deleteVersion || isEditLocked()) return;
    const current = projectRef.current;
    if (!current) return;
    const shotId = generation.shotId || selectedShotIdRef.current;
    if (!shotId) return;
    const shot = current.shots.find((entry) => entry.id === shotId);
    if (!shot) return;
    const gens = shotGenerations(generations, shotId);
    const sameKind = gens.filter((entry) => entry.kind === generation.kind);
    const videos = gens.filter((entry) => entry.kind === 'video');
    setDeleteVersion({
      generation,
      shotId,
      shotIndex: current.shots.findIndex((entry) => entry.id === shotId),
      shotTitle: (shot.title || '').trim() || t('shotUntitled'),
      wasActive: Boolean(generation.active),
      lastOfKind: sameKind.length <= 1,
      lastVideoForShot: generation.kind === 'video' && videos.length <= 1,
      busy: false,
      error: '',
    });
  }

  async function confirmDeleteVersion() {
    if (isEditLocked()) return;
    const dialog = deleteVersion;
    if (!dialog || dialog.busy) return;
    const { generation, shotId } = dialog;
    const beforeSegments = segmentsRef.current;
    const beforePlayhead = playheadRef.current;
    const beforeSeg = segmentAtTime(beforeSegments, beforePlayhead);
    const affected = Boolean(beforeSeg && beforeSeg.shot.id === shotId);
    const playheadShotId = beforeSeg ? beforeSeg.shot.id : null;
    // Removing an active video changes effective timeline durations; pause and
    // re-anchor the playhead inside the shot that was at the playhead (even if
    // the deleted video belonged to another shot). Deleting any version of the
    // playhead shot also pauses it.
    const handlePlayer = affected || (generation.kind === 'video' && Boolean(generation.active));
    const offset = beforeSeg ? Math.max(0, beforePlayhead - beforeSeg.start) : 0;
    if (handlePlayer) setPlayerPlaying(false);
    setDeleteVersion(Object.assign({}, dialog, { busy: true, error: '' }));
    try {
      const result = await api.deleteGeneration(projectId, shotId, generation.id);
      if (!mountedRef.current) return;
      let nextGenerations = generationsRef.current;
      if (result && result.generations && typeof result.generations === 'object') {
        nextGenerations = result.generations;
        setGenerations(nextGenerations);
      }
      if (result && Array.isArray(result.jobs)) setJobs(result.jobs);
      if (result && result.backup !== undefined) setBackup(result.backup || null);
      // Delete does not bump the project revision; merge the returned
      // projectRevision when it is safe (no unsaved local edits in flight).
      if (result && Number.isFinite(result.projectRevision) && !saveQueue.isDirty() && !saveQueue.isSaving()) {
        const serverRevision = Number(result.projectRevision);
        if (serverRevision > baseRevisionRef.current) {
          baseRevisionRef.current = serverRevision;
          const latest = projectRef.current;
          if (latest && latest.revision !== serverRevision) {
            const nextProject = Object.assign({}, latest, { revision: serverRevision });
            projectRef.current = nextProject;
            setProject(nextProject);
          }
        }
      }
      setDeleteVersion(null);
      showToast(t('versionDeletedToast'));
      if (handlePlayer && playheadShotId) {
        // The active version changed (or disappeared): keep the playhead near
        // the same offset inside the shot if possible, otherwise restart at
        // the shot start. The player effect reloads the new active video.
        setPlayerPlaying(false);
        const shotsNow = projectRef.current && Array.isArray(projectRef.current.shots) ? projectRef.current.shots : [];
        const nextSegments = computeTimelineSegments(shotsNow, nextGenerations).segments;
        const nextSeg = nextSegments.find((entry) => entry.shot.id === playheadShotId);
        if (nextSeg) setPlayheadSec(nextSeg.start + Math.min(offset, Math.max(0, nextSeg.duration - 0.01)));
        else setPlayheadSec(0);
        if (nextSeg && selectedShotIdRef.current !== playheadShotId) {
          selectedShotIdRef.current = playheadShotId;
          setSelectedShotId(playheadShotId);
        }
      }
    } catch (error) {
      if (!mountedRef.current) return;
      const message = formatApiError(error);
      setDeleteVersion(Object.assign({}, dialog, { busy: false, error: message }));
      showToast(tr(t, 'deleteVersionFailed', { message }), 'error');
    }
  }

  async function cancelJob(job) {
    if (!job || isEditLocked()) return;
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
    if (!job || isEditLocked()) return;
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
    if (!generation || activateBusyId || isEditLocked()) return;
    const shotId = generation.shotId || selectedShotIdRef.current;
    if (!shotId) return;
    const beforeSeg = segmentAtTime(segmentsRef.current, playheadRef.current);
    const affected = Boolean(beforeSeg && beforeSeg.shot.id === shotId);
    const playheadShotId = beforeSeg ? beforeSeg.shot.id : null;
    const offset = beforeSeg ? Math.max(0, playheadRef.current - beforeSeg.start) : 0;
    // Switching the current version of the shot at the playhead pauses the
    // player; after the refresh it resumes from the same offset (clamped).
    // Activating any video can also change the timeline layout (a different
    // active video means a different effective duration), so pause and
    // re-anchor the playhead in the shot it was on.
    const handlePlayer = affected || generation.kind === 'video';
    if (handlePlayer) setPlayerPlaying(false);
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
      let nextGenerations = generationsRef.current;
      if (result && result.generations && typeof result.generations === 'object') {
        nextGenerations = result.generations;
        setGenerations(nextGenerations);
      }
      if (result && Array.isArray(result.jobs)) setJobs(result.jobs);
      if (result && result.backup !== undefined) setBackup(result.backup || null);
      if (!result || !result.generations) void refreshStatusRef.current();
      if (handlePlayer && playheadShotId) {
        const shotsNow = projectRef.current && Array.isArray(projectRef.current.shots) ? projectRef.current.shots : [];
        const nextSegments = computeTimelineSegments(shotsNow, nextGenerations).segments;
        const nextSeg = nextSegments.find((entry) => entry.shot.id === playheadShotId);
        if (nextSeg) {
          setPlayheadSec(nextSeg.start + Math.min(offset, Math.max(0, nextSeg.duration - 0.01)));
          if (selectedShotIdRef.current !== playheadShotId) {
            selectedShotIdRef.current = playheadShotId;
            setSelectedShotId(playheadShotId);
          }
        }
      }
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
    if (breakdown.busy || planningRef.current) return;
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
    if (breakdown.busy || planningRef.current) return;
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
    if (!backup || !backup.available || isEditLocked()) return;
    setRestoreDialog({ busy: false, error: '' });
  }

  async function confirmRestore() {
    if (!restoreDialog || restoreDialog.busy || isEditLocked()) return;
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
    if (!deleteProjectDialog || deleteProjectDialog.busy || isEditLocked()) return;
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

  // Clamp the playhead whenever the effective timeline duration changes.
  useEffect(() => {
    setPlayheadSec((previous) => {
      const clamped = Math.min(Math.max(previous, 0), Math.max(0, totalDuration));
      return Math.abs(clamped - previous) < 0.0005 ? previous : clamped;
    });
  }, [totalDuration]);

  // While paused, keep the playhead at the selected shot's start (selection ↔
  // playhead sync for clicks, undo/redo, plan/restore and deletions).
  useEffect(() => {
    if (playerPlaying) return;
    if (!selectedShotId) return;
    const segment = segments.find((entry) => entry.shot.id === selectedShotId);
    if (!segment) return;
    const at = segmentAtTime(segments, playheadSec);
    if (!at || at.shot.id !== selectedShotId) setPlayheadSec(segment.start);
  }, [selectedShotId, playerPlaying, segments, playheadSec]);

  // While playing, selection follows the playhead.
  useEffect(() => {
    if (!playerPlaying) return;
    const segment = segmentAtTime(segments, playheadSec);
    if (!segment) return;
    if (selectedShotIdRef.current !== segment.shot.id) {
      selectedShotIdRef.current = segment.shot.id;
      setSelectedShotId(segment.shot.id);
    }
  }, [playerPlaying, playheadSec, segments]);

  // If the segment at the playhead loses its active video while playing
  // (version deleted, structure change, etc.), skip to the next playable shot
  // or stop when none remains.
  useEffect(() => {
    if (!playerPlaying) return;
    const segment = segmentAtTime(segments, playheadSec);
    if (!segment) {
      setPlayerPlaying(false);
      return;
    }
    if (segment.info.hasActiveVideo) return;
    const next = nextPlayableSegment(segments, generations, segment.end + 1e-6);
    if (next) {
      const targetTime = next.segment.start + next.offset;
      setPlayheadSec(targetTime);
      selectedShotIdRef.current = next.segment.shot.id;
      setSelectedShotId(next.segment.shot.id);
    } else {
      setPlayerPlaying(false);
    }
  }, [playerPlaying, playheadSec, segments, generations]);

  // The player (and playhead) only exists while at least one active video exists.
  useEffect(() => {
    if (!playerVisible && playerPlaying) setPlayerPlaying(false);
  }, [playerVisible, playerPlaying]);

  // Clear a previous media error when the player switches to another video.
  useEffect(() => {
    setPlayerError('');
  }, [currentVideoId]);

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
  const backupAvailable = Boolean(backup && backup.available);
  const selectedActionError = actionError && actionError.shotId === selectedShotId ? actionError.message : '';
  const promptShotIndex = promptModal ? shots.findIndex((shot) => shot.id === promptModal.shotId) : -1;
  const promptShot = promptShotIndex >= 0 ? shots[promptShotIndex] : null;
  // Auto-duration estimation locks all edit interactions (the plan response is
  // merged as a full ProjectState, so in-flight edits could otherwise be lost).
  const planBusy = Boolean(planning);
  const editingLocked = planBusy || breakdown.busy;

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
            disabled: editingLocked,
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
          h('span', { className: 'avs-project-meta' }, tr(t, 'projectMeta', { shots: shots.length, seconds: fmtSeconds(totalDuration), ratio: project.aspectRatio || '16:9' })),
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
                disabled: editingLocked,
                title: t('projectMenu'),
                onClick: () => {
                  if (!editingLocked) setMenuOpen((value) => !value);
                },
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
              disabled: editingLocked,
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
    planWarnings.length
      ? h(
          'div',
          { className: 'avs-warningbox avs-banner', role: 'status' },
          h(
            'div',
            { className: 'avs-warning-body' },
            h(
              'div',
              { className: 'avs-warning-head' },
              h('strong', null, tr(t, 'planWarningsTitle', { n: planWarnings.length })),
              h(Btn, { size: 'sm', variant: 'ghost', icon: 'close', onClick: () => setPlanWarnings([]) }, t('dismiss')),
            ),
            h('ul', null, planWarnings.map((entry, index) => h('li', { key: index }, entry))),
          ),
        )
      : null,
    planBusy
      ? h(
          'div',
          { className: 'avs-planbusy avs-banner', role: 'status', 'aria-live': 'polite' },
          h('span', { className: 'avs-spinner', 'aria-hidden': 'true' }),
          h(
            'div',
            { className: 'avs-banner-copy' },
            h('strong', null, t('planBusy')),
            h('p', { className: 'avs-hint' }, t('planLockHint')),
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
              locked: planBusy,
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
                onGenerateSelected: () => void openBatch('selected'),
                onGenerateAll: () => void openBatch('all'),
                pxPerSec,
                onZoom: (value) => setPxPerSec(clampNumber(Math.round(value), 24, 80)),
                planning: Boolean(planning),
                planningMode: planning === 'selected' || planning === 'all' ? planning : null,
              }),
              playerVisible
                ? h(TimelinePlayer, {
                    t,
                    segments,
                    segment: currentSegment,
                    info: currentSegment ? currentSegment.info : null,
                    video: currentVideo,
                    keyframe: currentKeyframe,
                    playheadSec,
                    totalDuration,
                    playing: playerPlaying,
                    muted: playerMuted,
                    error: playerError,
                    locked: planBusy,
                    onTogglePlay: handleTogglePlay,
                    onPrev: () => stepPlayerShot(-1),
                    onNext: () => stepPlayerShot(1),
                    onToggleMute: handleToggleMute,
                    onTimeUpdate: handlePlayerTime,
                    onEnded: handleVideoEnded,
                    onVideoError: handlePlayerError,
                  })
                : null,
              shots.length
                ? h(Timeline, {
                    t,
                    shots,
                    assetsById,
                    generations,
                    jobs,
                    selectedShotId,
                    pxPerSec,
                    playheadSec,
                    showPlayhead: playerVisible,
                    locked: planBusy,
                    onScrub: handleScrub,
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
                    locked: editingLocked,
                    onCancelJob: (job) => void cancelJob(job),
                    onRetryJob: (job) => void retryJob(job),
                    onActivate: (generation) => void activateGeneration(generation),
                    activateBusyId,
                    actionError: selectedActionError,
                    onCreateDraftAsset: createDraftAsset,
                    onRecheckPreview: () => void recheckPreview(),
                    onReestimate: () => void reestimateShot(),
                    reestimating: planning === 'reestimate',
                    planBusy: Boolean(planning),
                    onDeleteVersion: requestDeleteGeneration,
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
          selections: promptShot ? shotAssetSelections(promptShot, assetsById) : [],
          onClose: () => setPromptModal(null),
        })
      : null,
    deleteVersion
      ? h(ConfirmDialog, {
          title: t('deleteVersionTitle'),
          danger: true,
          busy: deleteVersion.busy,
          error: deleteVersion.error,
          confirmLabel: deleteVersion.busy ? t('deleteVersionDeleting') : t('deleteVersionConfirm'),
          cancelLabel: t('cancel'),
          closeLabel: t('close'),
          onCancel: () => {
            if (!deleteVersion.busy) setDeleteVersion(null);
          },
          onConfirm: () => void confirmDeleteVersion(),
          message: [
            h(
              'p',
              { key: 'a' },
              tr(t, 'deleteVersionMessage', {
                kind: deleteVersion.generation.kind === 'video' ? t('versionKindVideo') : t('versionKindKeyframe'),
                time: fmtDateTime(deleteVersion.generation.createdAt),
              }),
            ),
            deleteVersion.wasActive
              ? h(
                  'p',
                  { key: 'b', className: 'avs-hint avs-field-error' },
                  deleteVersion.lastOfKind
                    ? tr(t, 'deleteVersionActiveLastNote', {
                        kind: deleteVersion.generation.kind === 'video' ? t('versionKindVideo') : t('versionKindKeyframe'),
                      })
                    : t('deleteVersionActiveNote'),
                )
              : null,
            deleteVersion.lastVideoForShot ? h('p', { key: 'c', className: 'avs-hint avs-field-error' }, t('deleteVersionLastVideoNote')) : null,
          ],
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
