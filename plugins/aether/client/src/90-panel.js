    // ---------------------------------------------------------- 主面板

    const DEMO_GRAPH_NAME = 'Aether 示例 · 八色节点';
    const DEMO_FLAG = 'aether.demo.v2';

    function AetherPanel({ t: hostT }) {
      const [data, setData] = useState(null);
      const [dataRevision, setDataRevision] = useState(0);
      const [phase, setPhase] = useState('loading');
      const [loadError, setLoadError] = useState('');
      const [language, setLanguage] = useState(() => {
        try {
          const stored = localStorage.getItem(LANGUAGE_KEY);
          return stored === 'zh' || stored === 'en' ? stored : 'auto';
        } catch {
          return 'auto';
        }
      });
      const dictionary = language === 'zh' ? ZH : language === 'en' ? EN : null;
      const t = useCallback(
        (key) => {
          if (dictionary && Object.prototype.hasOwnProperty.call(dictionary, key)) return dictionary[key];
          return hostT(key);
        },
        [dictionary, hostT],
      );
      const [tab, setTab] = useState(() => {
        try {
          const stored = localStorage.getItem(TAB_KEY);
          return stored === 'runs' || stored === 'experiments' || stored === 'modules' ? stored : 'runs';
        } catch {
          return 'runs';
        }
      });
      const [filter, setFilter] = useState('all');
      const [runId, setRunId] = useState('');
      const [runDetail, setRunDetail] = useState(null);
      const [submitOpen, setSubmitOpen] = useState(false);
      const [submitDraft, setSubmitDraft] = useState(null);
      const [submitting, setSubmitting] = useState(false);
      const [logView, setLogView] = useState(null);
      const [outputView, setOutputView] = useState(null);
      const [editorTabs, setEditorTabs] = useState([]);
      const [activeEditorKey, setActiveEditorKey] = useState('');
      const editorKeySeq = useRef(0);
      const editorTabsRef = useRef(editorTabs);
      editorTabsRef.current = editorTabs;
      const activeEditor = editorTabs.find((entry) => entry.key === activeEditorKey) || null;
      const graphDraft = activeEditor ? activeEditor.draft : null;
      const [graphErrors, setGraphErrors] = useState([]);
      const [graphSaving, setGraphSaving] = useState(false);
      const [demoSaving, setDemoSaving] = useState(false);
      const demoAttemptedRef = useRef(false);
      const [moduleDraft, setModuleDraft] = useState(null);
      const [newModuleOpen, setNewModuleOpen] = useState(false);
      const [newResourceBusy, setNewResourceBusy] = useState(false);
      const [newResourceError, setNewResourceError] = useState('');
      const [workspaceOpen, setWorkspaceOpen] = useState(false);
      const [workspaceBusy, setWorkspaceBusy] = useState(false);
      const [moduleErrors, setModuleErrors] = useState([]);
      const [moduleSaving, setModuleSaving] = useState(false);
      const [confirm, setConfirm] = useState(null);
      const [confirmBusy, setConfirmBusy] = useState(false);
      const [toasts, setToasts] = useState([]);
      const toastTimers = useRef(new Set());

      useEffect(() => {
        try {
          localStorage.setItem(TAB_KEY, tab);
        } catch {
          // 记住页签是尽力而为。
        }
      }, [tab]);

      useEffect(() => {
        try {
          localStorage.setItem(LANGUAGE_KEY, language);
        } catch {
          // 记住插件语言是尽力而为。
        }
      }, [language]);

      useEffect(
        () => () => {
          for (const timer of toastTimers.current) window.clearTimeout(timer);
          toastTimers.current.clear();
        },
        [],
      );

      const pushToast = useCallback((message, kind = 'success') => {
        const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setToasts((current) => [...current, { id, message, kind }]);
        const timer = window.setTimeout(() => {
          setToasts((current) => current.filter((toast) => toast.id !== id));
          toastTimers.current.delete(timer);
        }, 4200);
        toastTimers.current.add(timer);
      }, []);

      const fail = useCallback(
        (error) => pushToast(tr(t, 'toast.failed', { message: error && error.message ? error.message : String(error) }), 'error'),
        [pushToast, t],
      );

      const request = useCallback(
        async (path, options = {}) => {
          const init = {
            cache: 'no-store',
            credentials: 'same-origin',
            method: options.method || 'GET',
            headers: {},
          };
          if (options.body !== undefined) {
            init.body = JSON.stringify(options.body);
            init.headers['content-type'] = 'application/json';
          }
          const response = await fetch(`${API}${path}`, init);
          const payload = await response.json().catch(() => ({}));
          if (!response.ok || payload.ok === false) {
            const error = new Error(payload.error || `HTTP ${response.status}`);
            error.status = response.status;
            throw error;
          }
          return payload;
        },
        [],
      );

      const stateSeqRef = useRef(0);
      const runSeqRef = useRef(0);
      // 自动选择时碰到已经不存在的实例，先记住，等列表刷新后再换下一个，避免反复请求同一个 id。
      const missingRunIdsRef = useRef(new Set());

      const loadRun = useCallback(
        async (id) => {
          const seq = (runSeqRef.current += 1);
          const payload = await request(`/experiments?id=${encodeURIComponent(id)}`);
          // 点得很快时只显示最后一次打开的运行。
          if (runSeqRef.current === seq) setRunDetail(payload.experiment);
          return payload.experiment;
        },
        [request],
      );

      const loadState = useCallback(
        async (silent = false) => {
          const seq = (stateSeqRef.current += 1);
          if (!silent) setPhase('loading');
          try {
            const next = await request('/state');
            // 慢请求晚回来时，不要覆盖更新的状态。
            if (stateSeqRef.current !== seq) return null;
            setData(next);
            setDataRevision((value) => value + 1);
            const present = new Set((next.experiments || []).map((run) => run.id));
            for (const id of missingRunIdsRef.current) {
              if (!present.has(id)) missingRunIdsRef.current.delete(id);
            }
            setPhase('ready');
            setLoadError('');
            return next;
          } catch (error) {
            if (stateSeqRef.current === seq && !silent) {
              setLoadError(error && error.message ? error.message : String(error));
              setPhase('error');
            }
            return null;
          }
        },
        [request],
      );

      const refresh = useCallback(
        async (silent = true) => {
          const next = await loadState(silent);
          if (!next) return null;
          if (runId) {
            try {
              await loadRun(runId);
            } catch (error) {
              if (error && error.status === 404) {
                // 选中的实例已经不在了：清掉选中，让自动选择重新挑一个。
                setRunId((current) => (current === runId ? '' : current));
              }
              setRunDetail(null);
            }
          }
          return next;
        },
        [loadState, loadRun, runId],
      );

      useEffect(() => {
        void loadState(false);
      }, [loadState]);

      const openRun = useCallback(
        async (id) => {
          setRunId(id);
          setRunDetail(null);
          try {
            await loadRun(id);
          } catch (error) {
            if (error && error.status === 404) {
              // 实例已不存在：放开选中，让自动选择去挑剩下的实例。
              missingRunIdsRef.current.add(id);
              setRunId((current) => (current === id ? '' : current));
              setRunDetail((current) => (current && current.id === id ? null : current));
              return;
            }
            fail(error);
          }
        },
        [fail, loadRun],
      );

      const firstRunId = data && data.experiments && data.experiments.length ? data.experiments[0].id : '';
      useEffect(() => {
        if (tab !== 'runs' || runId || !firstRunId) return;
        if (missingRunIdsRef.current.has(firstRunId)) return;
        void openRun(firstRunId);
      }, [tab, runId, firstRunId, openRun]);

      const hasRunning =
        Boolean(data && (data.experiments || []).some((run) => run.status === 'running')) ||
        Boolean(runDetail && runDetail.status === 'running');

      useEffect(() => {
        if (!hasRunning) return undefined;
        const timer = window.setInterval(() => {
          void refresh(true);
        }, 2000);
        return () => window.clearInterval(timer);
      }, [hasRunning, refresh]);

      const openSubmitDraft = () => {
        if (!graphDraft || !graphDraft.graph || !graphDraft.graph.nodes.length) {
          pushToast(t('experiments.noNodesToSubmit'), 'error');
          return;
        }
        setSubmitDraft(clone(graphDraft.graph));
        setSubmitOpen(true);
      };

      const submitExperiment = async (values) => {
        setSubmitting(true);
        try {
          await request('/experiments', { method: 'POST', body: values });
          setSubmitOpen(false);
          setSubmitDraft(null);
          pushToast(t('toast.submitted'));
          await loadState(true);
        } catch (error) {
          fail(error);
        } finally {
          setSubmitting(false);
        }
      };

      const cancelRun = (run) => {
        setConfirm({
          title: t('confirm.cancelRun.title'),
          body: t('confirm.cancelRun.body'),
          confirmLabel: t('experiments.cancel'),
          onConfirm: async () => {
            try {
              await request('/experiments/cancel', { method: 'POST', body: { id: run.id } });
              pushToast(t('toast.cancelled'));
              await refresh(true);
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      // 稳定引用：编辑器把它挂在跟随指针的 effect 依赖里，每次渲染都换函数会让监听反复重建。
      const updateActiveDraft = useCallback(
        (next) => {
          setEditorTabs((tabs) =>
            tabs.map((entry) =>
              entry.key === activeEditorKey
                ? { ...entry, draft: typeof next === 'function' ? next(entry.draft) : next }
                : entry,
            ),
          );
        },
        [activeEditorKey],
      );

      const persistEditorState = (key, patch) => {
        setEditorTabs((tabs) =>
          tabs.map((entry) =>
            entry.key === key ? { ...entry, draft: { ...entry.draft, ...patch } } : entry,
          ),
        );
      };

      const openEditorTab = (graph, options = {}) => {
        if (graph.id) {
          const existing = editorTabsRef.current.find((entry) => entry.draft.graph.id === graph.id);
          if (existing) {
            setActiveEditorKey(existing.key);
            setGraphErrors([]);
            setTab('experiments');
            return;
          }
        }
        const key = `editor-${++editorKeySeq.current}`;
        const draft = { graph: clone(graph), isCopy: Boolean(options.isCopy) };
        setEditorTabs((tabs) => [...tabs, { key, draft, baseline: JSON.stringify(draft.graph) }]);
        setActiveEditorKey(key);
        setGraphErrors([]);
        setTab('experiments');
      };

      const removeTabsForGraph = (graphId) => {
        const tabs = editorTabsRef.current;
        const active = tabs.find((entry) => entry.key === activeEditorKey);
        const next = tabs.filter((entry) => entry.draft.graph.id !== graphId);
        setEditorTabs(next);
        if (active && active.draft.graph.id === graphId) {
          setActiveEditorKey(next.length ? next[next.length - 1].key : '');
        }
      };

      const closeEditorTab = (key) => {
        const tab = editorTabsRef.current.find((entry) => entry.key === key);
        if (!tab) return;
        const doClose = () => {
          const tabs = editorTabsRef.current;
          const index = tabs.findIndex((entry) => entry.key === key);
          const next = tabs.filter((entry) => entry.key !== key);
          setEditorTabs(next);
          setGraphErrors([]);
          if (activeEditorKey === key) {
            const replacement = next[index] || next[index - 1] || next[next.length - 1];
            setActiveEditorKey(replacement ? replacement.key : '');
          }
        };
        const dirty = JSON.stringify(tab.draft.graph) !== tab.baseline;
        if (!dirty) {
          doClose();
          return;
        }
        setConfirm({
          title: t('confirm.closeTab.title'),
          body: tr(t, 'confirm.closeTab.body', { name: tab.draft.graph.name || t('graphEditor.new') }),
          confirmLabel: t('action.close'),
          onConfirm: () => doClose(),
        });
      };

      const copyRun = async (run) => {
        try {
          let graph = null;
          if (run.graphId) {
            try {
              const payload = await request(`/graphs?id=${encodeURIComponent(run.graphId)}`);
              graph = clone(payload.graph);
            } catch {
              graph = null;
            }
          }
          if (!graph) {
            const ids = new Map((run.nodes || []).map((node, index) => [node.path, `copy-${index + 1}`]));
            graph = {
              id: '',
              name: run.graphName || run.name || '',
              description: '',
              layout: run.layout === 'horizontal' ? 'horizontal' : 'vertical',
              nodes: (run.nodes || []).map((node) => ({
                id: ids.get(node.path),
                moduleId: node.moduleId,
                role: node.role || '',
                label: node.label || '',
                params: { ...(node.params || {}) },
                x: null,
                y: null,
              })),
              edges: (run.edges || []).map((edge, index) => ({
                id: `copy-edge-${index + 1}`,
                from: ids.get(edge.from),
                to: ids.get(edge.to),
                fromPort: edge.fromPort || '',
                toPort: edge.toPort || '',
              })),
            };
          }
          graph.id = '';
          delete graph.createdAt;
          delete graph.updatedAt;
          graph.name = uniqueExperimentName(
            graph.name || run.graphName || run.name,
            (data && data.graphs) || [],
            t('graphs.copySuffix'),
          );
          graph.layout = graph.layout === 'horizontal' ? 'horizontal' : 'vertical';
          openEditorTab(graph, { isCopy: true });
          pushToast(t('experiments.copyOpened'));
        } catch (error) {
          fail(error);
        }
      };

      const rerun = async (run) => {
        try {
          const payload = await request('/experiments/rerun', { method: 'POST', body: { id: run.id } });
          pushToast(t('toast.rerun'));
          await loadState(true);
          setRunId(payload.experiment.id);
          setRunDetail(payload.experiment);
        } catch (error) {
          fail(error);
        }
      };

      const deleteRun = (run) => {
        setConfirm({
          title: t('confirm.deleteRun.title'),
          body: tr(t, 'confirm.deleteRun.body', { name: run.name }),
          confirmLabel: t('action.delete'),
          onConfirm: async () => {
            try {
              await request(`/experiments?id=${encodeURIComponent(run.id)}`, { method: 'DELETE' });
              pushToast(t('toast.deleted'));
              // 先刷新列表再清选中，避免自动选择用旧列表把已删除的实例又打开一次。
              await loadState(true);
              if (runId === run.id) {
                setRunId('');
                setRunDetail(null);
              }
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      const openWorkspace = async () => {
        try {
          await request('/workspace/open', { method: 'POST', body: {} });
          pushToast(t('toast.opened'));
        } catch (error) {
          fail(error);
        }
      };

      const resetWorkspaceView = () => {
        setEditorTabs([]);
        setActiveEditorKey('');
        setModuleDraft(null);
        setRunId('');
        setRunDetail(null);
        setLogView(null);
        setOutputView(null);
        setTab('runs');
      };

      const changeWorkspace = async (pathValue) => {
        setWorkspaceBusy(true);
        try {
          const payload = await request('/workspace', {
            method: 'POST',
            body: { path: pathValue },
          });
          // 先换上目标工作区的数据再重置视图，否则自动选择会拿旧工作区的实例 id 去请求。
          const next = await loadState(true);
          if (next) resetWorkspaceView();
          setWorkspaceOpen(false);
          pushToast(payload.copied ? t('workspace.copied') : t('workspace.switched'));
        } catch (error) {
          fail(error);
        } finally {
          setWorkspaceBusy(false);
        }
      };

      const exportWorkspace = () => {
        const anchor = document.createElement('a');
        anchor.href = `${API}/workspace/export`;
        anchor.download = '';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      };

      const importWorkspace = (bundle) => {
        setConfirm({
          title: t('confirm.importWorkspace.title'),
          body: t('confirm.importWorkspace.body'),
          confirmLabel: t('workspace.import'),
          onConfirm: async () => {
            try {
              const payload = await request('/workspace/import', {
                method: 'POST',
                body: { bundle },
              });
              const next = await loadState(true);
              if (next) resetWorkspaceView();
              setWorkspaceOpen(false);
              pushToast(
                tr(t, 'workspace.imported', {
                  modules: payload.modules,
                  graphs: payload.graphs,
                }),
              );
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      const openRunFolder = async (run) => {
        try {
          await request('/experiments/open', { method: 'POST', body: { id: run.id } });
          pushToast(t('toast.opened'));
        } catch (error) {
          fail(error);
        }
      };

      const openSubgraph = async (graphId) => {
        if (!graphId) return;
        try {
          const payload = await request(`/graphs?id=${encodeURIComponent(graphId)}`);
          openEditorTab(payload.graph);
        } catch (error) {
          fail(error);
        }
      };

      const startGraph = async (graphId) => {
        setGraphErrors([]);
        if (graphId) {
          try {
            const payload = await request(`/graphs?id=${encodeURIComponent(graphId)}`);
            openEditorTab(payload.graph);
          } catch (error) {
            fail(error);
          }
        } else {
          openEditorTab({ id: '', name: '', description: '', layout: readLayoutPreference(), nodes: [], edges: [] });
        }
      };

      const seedDemoExperiment = async () => {
        if (demoSaving) return;
        setDemoSaving(true);
        // localStorage 可能被禁用（隐私模式、存储配额等），标记写失败不应让已创建好的示例报错。
        const markDemoDone = () => {
          try {
            localStorage.setItem(DEMO_FLAG, 'done');
          } catch {
            // 标记失败只影响下次是否自动创建，当前示例已经可用。
          }
        };
        const clearDemoFlag = () => {
          try {
            localStorage.removeItem(DEMO_FLAG);
          } catch {
            // 同上。
          }
        };
        const usedModuleNames = new Set((data && data.modules ? data.modules : []).map((module) => module.name.toLowerCase()));
        const usedGraphNames = new Set((data && data.graphs ? data.graphs : []).map((graph) => graph.name.toLowerCase()));
        const unique = (base, used) => {
          const stem = String(base || '示例');
          let name = stem;
          let index = 2;
          while (used.has(name.toLowerCase())) {
            name = `${stem} ${index}`;
            index += 1;
          }
          used.add(name.toLowerCase());
          return name;
        };
        const createCommand = async (base, inputs, outputs, requiredInputs = []) =>
          (
            await request('/modules', {
              method: 'POST',
              body: {
                create: true,
                module: {
                  name: unique(base, usedModuleNames),
                  kind: 'command',
                  command: "node -e \"console.log('aether demo')\"",
                  inputs,
                  inputTypes: Object.fromEntries(inputs.map((port) => [port, 'file'])),
                  requiredInputs,
                  outputs,
                  outputTypes: Object.fromEntries(outputs.map((port) => [port, 'file'])),
                  params: {},
                  paramTypes: {},
                  environmentId: 'local',
                },
              },
            })
          ).module;
        try {
          const clean = await createCommand('示例 · 数据清洗', ['rows'], ['clean'], ['rows']);
          const report = await createCommand('示例 · 生成报告', ['result'], ['report'], ['result']);
          const inner = await createCommand('示例 · 子图内部步骤', ['rows'], ['result'], []);
          const decor = await createCommand('示例 · 角色展示', [], []);
          const existingDataset = (data && data.modules ? data.modules : []).find(
            (module) =>
              module.kind === 'dataset' &&
              (module.outputs || []).some((port) => module.outputTypes && module.outputTypes[port] === 'file'),
          );
          let dataset = existingDataset || null;
          let datasetPort = existingDataset
            ? (existingDataset.outputs || []).find(
                (port) => existingDataset.outputTypes && existingDataset.outputTypes[port] === 'file',
              ) || existingDataset.outputs[0]
            : 'rows';
          if (!dataset) {
            dataset = (
              await request('/modules', {
                method: 'POST',
                body: {
                  create: true,
                  module: {
                    name: unique('示例 · 样本数据', usedModuleNames),
                    kind: 'dataset',
                    datasetUri: 'datasets/aether-style-demo.jsonl',
                    datasetFormat: 'jsonl',
                    inputs: [],
                    outputs: ['rows'],
                    outputTypes: { rows: 'file' },
                    params: {},
                    paramTypes: {},
                    environmentId: 'local',
                  },
                },
              })
            ).module;
          }
          const childGraph = (
            await request('/graphs', {
              method: 'POST',
              body: {
                asSubgraph: true,
                graph: {
                  name: unique('示例 · 子图定义', usedGraphNames),
                  layout: readLayoutPreference(),
                  nodes: [{ id: 'inner', moduleId: inner.id, x: null, y: null, width: 0, height: 0 }],
                  edges: [],
                },
              },
            })
          ).graph;
          const pipeline = (
            await request('/modules', {
              method: 'POST',
              body: {
                create: true,
                module: {
                  name: unique('示例 · 处理子图', usedModuleNames),
                  kind: 'graph',
                  graphId: childGraph.id,
                  inputs: ['rows'],
                  inputTypes: { rows: 'file' },
                  requiredInputs: ['rows'],
                  outputs: ['result'],
                  outputTypes: { result: 'file' },
                  params: {},
                  paramTypes: {},
                  environmentId: 'local',
                },
              },
            })
          ).module;
          const graph = (
            await request('/graphs', {
              method: 'POST',
              body: {
                graph: {
                  name: unique(DEMO_GRAPH_NAME, usedGraphNames),
                  description: 'Aether 节点类型示例：覆盖输入、处理、校验、转换、聚合、输出、通知、子图八种角色与颜色',
                  layout: readLayoutPreference(),
                  nodes: [
                    { id: 'source', moduleId: dataset.id, role: 'input', x: null, y: null, width: 0, height: 0 },
                    { id: 'clean', moduleId: clean.id, role: 'process', x: null, y: null, width: 0, height: 0 },
                    { id: 'pipeline', moduleId: pipeline.id, role: 'subgraph', x: null, y: null, width: 0, height: 0 },
                    { id: 'report', moduleId: report.id, role: 'output', x: null, y: null, width: 0, height: 0 },
                    { id: 'validate', moduleId: decor.id, role: 'validate', x: null, y: null, width: 0, height: 0 },
                    { id: 'transform', moduleId: decor.id, role: 'transform', x: null, y: null, width: 0, height: 0 },
                    { id: 'aggregate', moduleId: decor.id, role: 'aggregate', x: null, y: null, width: 0, height: 0 },
                    { id: 'notify', moduleId: decor.id, role: 'notify', x: null, y: null, width: 0, height: 0 },
                  ],
                  edges: [
                    { id: 'e-source-clean', from: 'source', to: 'clean', fromPort: datasetPort, toPort: 'rows' },
                    { id: 'e-clean-pipeline', from: 'clean', to: 'pipeline', fromPort: 'clean', toPort: 'rows' },
                    { id: 'e-pipeline-report', from: 'pipeline', to: 'report', fromPort: 'result', toPort: 'result' },
                  ],
                },
              },
            })
          ).graph;
          markDemoDone();
          await loadState(true);
          openEditorTab(graph);
          pushToast(t('toast.demoCreated'));
        } catch (error) {
          clearDemoFlag();
          fail(error);
        } finally {
          setDemoSaving(false);
        }
      };

      useEffect(() => {
        if (!data || phase !== 'ready' || tab !== 'experiments' || demoAttemptedRef.current) return;
        try {
          if (localStorage.getItem(DEMO_FLAG) === 'done') return;
        } catch {
          return;
        }
        if ((data.graphs || []).some((graph) => graph.name === DEMO_GRAPH_NAME)) {
          try {
            localStorage.setItem(DEMO_FLAG, 'done');
          } catch {
            // Ignore storage failures; the existing demo is enough.
          }
          return;
        }
        demoAttemptedRef.current = true;
        void seedDemoExperiment();
      }, [data, phase, tab]);

      const saveGraph = async (options = {}) => {
        if (!graphDraft) return;
        const asNew = Boolean(options.asNew);
        const key = activeEditorKey;
        setGraphSaving(true);
        setGraphErrors([]);
        try {
          const source = graphDraft.graph;
          const target = asNew
            ? {
                ...clone(source),
                id: '',
                name: uniqueExperimentName(
                  String(source.name || '').trim() || t('graphEditor.new'),
                  (data && data.graphs) || [],
                  t('graphs.copySuffix'),
                ),
              }
            : source;
          const asSubgraph = Boolean(
            target.id && (data && data.graphs ? data.graphs : []).find((graph) => graph.id === target.id)?.isSubgraph,
          );
          const check = await request('/graphs/validate', {
            method: 'POST',
            body: { graph: target, asSubgraph },
          });
          if (check.errors && check.errors.length) {
            setGraphErrors(check.errors);
            return;
          }
          const payload = await request('/graphs', {
            method: 'POST',
            body: { graph: target, asSubgraph },
          });
          const saved = payload.graph || target;
          const sourceSnapshot = JSON.stringify(source);
          setEditorTabs((tabs) =>
            tabs.map((entry) => {
              if (entry.key !== key) return entry;
              if (!asNew && JSON.stringify(entry.draft.graph) !== sourceSnapshot) {
                // 保存期间又编辑了画布：保留新改动，只把基线更新成已保存的版本。
                return { ...entry, baseline: JSON.stringify(saved) };
              }
              return {
                ...entry,
                draft: { ...entry.draft, graph: clone(saved), isCopy: false },
                baseline: JSON.stringify(saved),
              };
            }),
          );
          setGraphErrors([]);
          pushToast(asNew ? tr(t, 'toast.savedAs', { name: saved.name }) : t('toast.saved'));
          await loadState(true);
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setGraphErrors(message.split('；').filter(Boolean));
          fail(error);
        } finally {
          setGraphSaving(false);
        }
      };

      const replaceGraphForKey = (key, nextGraph) => {
        setEditorTabs((tabs) =>
          tabs.map((entry) =>
            entry.key === key ? { ...entry, draft: { ...entry.draft, graph: clone(nextGraph) } } : entry,
          ),
        );
      };

      const mergeIntoSubgraph = async (nodeIds) => {
        if (!graphDraft || !Array.isArray(nodeIds) || !nodeIds.length) return null;
        const key = activeEditorKey;
        const source = graphDraft.graph;
        const selected = new Set(nodeIds);
        const selectedNodes = source.nodes.filter((node) => selected.has(node.id));
        if (!selectedNodes.length) return null;
        const moduleById = new Map(((data && data.modules) || []).map((module) => [module.id, module]));
        const portOf = (module, port, side) => {
          const ports = side === 'input' ? module && module.inputs : module && module.outputs;
          if (port && Array.isArray(ports) && ports.includes(port)) return port;
          return Array.isArray(ports) && ports.length ? ports[0] : '';
        };

        setGraphSaving(true);
        setGraphErrors([]);
        try {
          const internalEdges = source.edges
            .filter((edge) => selected.has(edge.from) && selected.has(edge.to))
            .map((edge) => clone(edge));
          const incoming = source.edges.filter((edge) => !selected.has(edge.from) && selected.has(edge.to));
          const outgoing = source.edges.filter((edge) => selected.has(edge.from) && !selected.has(edge.to));
          const incomingSpecs = incoming.map((edge) => {
            const target = selectedNodes.find((node) => node.id === edge.to);
            const module = target ? moduleById.get(target.moduleId) : null;
            const port = portOf(module, edge.toPort, 'input');
            return {
              edge,
              node: target,
              port,
              type: (module && module.inputTypes && module.inputTypes[port]) || 'string',
              required: Boolean(module && Array.isArray(module.requiredInputs) && module.requiredInputs.includes(port)),
            };
          });
          const outgoingSpecs = outgoing.map((edge) => {
            const origin = selectedNodes.find((node) => node.id === edge.from);
            const module = origin ? moduleById.get(origin.moduleId) : null;
            const port = portOf(module, edge.fromPort, 'output');
            return {
              edge,
              node: origin,
              port,
              type: (module && module.outputTypes && module.outputTypes[port]) || 'string',
            };
          });

          const usedExposureNames = new Set();
          const exposureName = (base) => {
            const candidate = uniquePortName(base, [...usedExposureNames]);
            usedExposureNames.add(candidate.toLowerCase());
            return candidate;
          };
          const inputExposures = [];
          const outputExposures = [];
          const inputExposureByNodePort = new Map();
          const outputExposureByNodePort = new Map();
          for (const spec of incomingSpecs) {
            if (!spec.node || !spec.port) continue;
            const key = `${spec.node.id}|${spec.port}`;
            let exposure = inputExposureByNodePort.get(key);
            if (!exposure) {
              exposure = {
                name: exposureName(spec.port),
                nodeId: spec.node.id,
                port: spec.port,
                type: spec.type,
                required: spec.required,
              };
              inputExposureByNodePort.set(key, exposure);
              inputExposures.push(exposure);
            }
            spec.exposure = exposure;
          }
          for (const spec of outgoingSpecs) {
            if (!spec.node || !spec.port) continue;
            const key = `${spec.node.id}|${spec.port}`;
            let exposure = outputExposureByNodePort.get(key);
            if (!exposure) {
              exposure = {
                name: exposureName(spec.port),
                nodeId: spec.node.id,
                port: spec.port,
                type: spec.type,
                required: false,
              };
              outputExposureByNodePort.set(key, exposure);
              outputExposures.push(exposure);
            }
            spec.exposure = exposure;
          }
          // 父图已经把这些选中节点的端口暴露成了自己的端口；合并后要让新子图也暴露同名端口，
          // 否则父图的 exposedInputs/exposedOutputs 会指向已经不存在的节点。
          const keepParentExposure = (list, side, byNodePort, exposures) => {
            for (const item of list || []) {
              if (!selected.has(item.nodeId) || !item.port) continue;
              const node = selectedNodes.find((candidate) => candidate.id === item.nodeId);
              const module = node ? moduleById.get(node.moduleId) : null;
              const ports = side === 'input' ? module && module.inputs : module && module.outputs;
              if (!Array.isArray(ports) || !ports.includes(item.port)) continue;
              const key = `${item.nodeId}|${item.port}`;
              if (byNodePort.has(key)) continue;
              const exposure = {
                name: exposureName(item.port),
                nodeId: item.nodeId,
                port: item.port,
                type:
                  side === 'input'
                    ? (module.inputTypes && module.inputTypes[item.port]) || item.type || 'string'
                    : (module.outputTypes && module.outputTypes[item.port]) || item.type || 'string',
                required:
                  side === 'input' &&
                  Boolean(item.required || (module.requiredInputs || []).includes(item.port)),
              };
              byNodePort.set(key, exposure);
              exposures.push(exposure);
            }
          };
          keepParentExposure(source.exposedInputs, 'input', inputExposureByNodePort, inputExposures);
          keepParentExposure(source.exposedOutputs, 'output', outputExposureByNodePort, outputExposures);
          const moduleInputs = inputExposures.map((exposure) => exposure.name);
          const moduleInputTypes = Object.fromEntries(
            inputExposures.map((exposure) => [exposure.name, exposure.type]),
          );
          const moduleRequiredInputs = inputExposures
            .filter((exposure) => exposure.required)
            .map((exposure) => exposure.name);
          const moduleOutputs = outputExposures.map((exposure) => exposure.name);
          const moduleOutputTypes = Object.fromEntries(
            outputExposures.map((exposure) => [exposure.name, exposure.type]),
          );

          const xs = selectedNodes.map((node) => coordinateOf(node.x)).filter((value) => value !== null);
          const ys = selectedNodes.map((node) => coordinateOf(node.y)).filter((value) => value !== null);
          const minX = xs.length ? Math.min(...xs) : 40;
          const minY = ys.length ? Math.min(...ys) : 40;
          const graphName = uniqueName(
            `${String(source.name || '').trim() || t('graphEditor.new')} · ${t('graphs.mergedSubgraphSuffix')}`,
            (data && data.graphs) || [],
          );
          const createdGraph = (
            await request('/graphs', {
              method: 'POST',
              body: {
                asSubgraph: true,
                graph: {
                  name: graphName,
                  description: t('graphs.mergedSubgraphDesc'),
                  layout: source.layout === 'horizontal' ? 'horizontal' : 'vertical',
                  nodes: selectedNodes.map((node, index) => {
                    const x = coordinateOf(node.x);
                    const y = coordinateOf(node.y);
                    return {
                      ...clone(node),
                      x: x === null ? 40 + index * 220 : x - minX + 40,
                      y: y === null ? 40 : y - minY + 40,
                    };
                  }),
                  edges: internalEdges,
                  exposedInputs: inputExposures,
                  exposedOutputs: outputExposures,
                  interfaceExplicit: true,
                },
              },
            })
          ).graph;

          const moduleName = uniqueName(createdGraph.name, (data && data.modules) || []);
          const createdModule = (
            await request('/modules', {
              method: 'POST',
              body: {
                create: true,
                module: {
                  name: moduleName,
                  description: t('graphs.mergedModuleDesc'),
                  kind: 'graph',
                  graphId: createdGraph.id,
                  inputs: moduleInputs,
                  inputTypes: moduleInputTypes,
                  requiredInputs: moduleRequiredInputs,
                  outputs: moduleOutputs,
                  outputTypes: moduleOutputTypes,
                  params: {},
                  paramTypes: {},
                  environmentId: 'local',
                },
              },
            })
          ).module;

          let newNodeId = 'merged';
          let counter = 2;
          while (source.nodes.some((node) => node.id === newNodeId)) {
            newNodeId = `merged-${counter}`;
            counter += 1;
          }
          const centerX = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 40;
          const centerY = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 40;
          const newNode = {
            id: newNodeId,
            moduleId: createdModule.id,
            label: '',
            params: {},
            x: Math.max(0, centerX - 100),
            y: Math.max(0, centerY - 47),
            width: 0,
            height: 0,
          };
          const remainingEdges = source.edges
            .filter((edge) => !selected.has(edge.from) && !selected.has(edge.to))
            .map((edge) => clone(edge));
          const rewired = [
            ...incomingSpecs.map((spec) => ({
              ...clone(spec.edge),
              to: newNodeId,
              toPort: spec.exposure ? spec.exposure.name : spec.port,
            })),
            ...outgoingSpecs.map((spec) => ({
              ...clone(spec.edge),
              from: newNodeId,
              fromPort: spec.exposure ? spec.exposure.name : spec.port,
            })),
          ];
          const remapExposure = (list, exposuresByNodePort) =>
            (list || []).flatMap((item) => {
              if (!selected.has(item.nodeId)) return [item];
              const exposure = exposuresByNodePort.get(`${item.nodeId}|${item.port}`);
              return exposure ? [{ ...item, nodeId: newNodeId, port: exposure.name }] : [];
            });
          const nextGraph = {
            ...clone(source),
            nodes: [...source.nodes.filter((node) => !selected.has(node.id)), newNode],
            edges: [...remainingEdges, ...rewired],
            exposedInputs: remapExposure(source.exposedInputs, inputExposureByNodePort),
            exposedOutputs: remapExposure(source.exposedOutputs, outputExposureByNodePort),
          };
          await loadState(true);
          replaceGraphForKey(key, nextGraph);
          setGraphErrors([]);
          pushToast(t('toast.mergedSubgraph'));
          return { selectedNodeIds: [newNodeId] };
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setGraphErrors(message.split('；').filter(Boolean));
          fail(error);
          return null;
        } finally {
          setGraphSaving(false);
        }
      };

      const flattenSubgraphNode = async (nodeId) => {
        if (!graphDraft) return null;
        const key = activeEditorKey;
        const source = graphDraft.graph;
        const subNode = source.nodes.find((node) => node.id === nodeId);
        const moduleById = new Map(((data && data.modules) || []).map((module) => [module.id, module]));
        const module = subNode ? moduleById.get(subNode.moduleId) : null;
        if (!subNode || !module || module.kind !== 'graph' || !module.graphId) return null;

        setGraphSaving(true);
        setGraphErrors([]);
        try {
          const child = (await request(`/graphs?id=${encodeURIComponent(module.graphId)}`)).graph;
          if (!child || !Array.isArray(child.nodes) || !child.nodes.length) {
            throw new Error(t('graphs.flattenEmpty'));
          }
          const stamp = Date.now().toString(36);
          const usedNodeIds = new Set(source.nodes.map((node) => node.id));
          const idMap = new Map();
          let nodeSeq = 0;
          for (const childNode of child.nodes) {
            let nextId;
            do {
              nodeSeq += 1;
              nextId = `flat-${stamp}-${nodeSeq}`;
            } while (usedNodeIds.has(nextId));
            usedNodeIds.add(nextId);
            idMap.set(childNode.id, nextId);
          }
          const usedEdgeIds = new Set(source.edges.map((edge) => edge.id));
          let edgeSeq = 0;
          const nextEdgeId = () => {
            let nextId;
            do {
              edgeSeq += 1;
              nextId = `flat-${stamp}-e${edgeSeq}`;
            } while (usedEdgeIds.has(nextId));
            usedEdgeIds.add(nextId);
            return nextId;
          };

          const childXs = child.nodes.map((node) => coordinateOf(node.x)).filter((value) => value !== null);
          const childYs = child.nodes.map((node) => coordinateOf(node.y)).filter((value) => value !== null);
          const childMinX = childXs.length ? Math.min(...childXs) : 0;
          const childMinY = childYs.length ? Math.min(...childYs) : 0;
          const baseX = coordinateOf(subNode.x) ?? 0;
          const baseY = coordinateOf(subNode.y) ?? 0;
          const newNodes = child.nodes.map((node, index) => {
            const x = coordinateOf(node.x);
            const y = coordinateOf(node.y);
            return {
              ...clone(node),
              id: idMap.get(node.id),
              x: baseX + (x === null ? 40 + index * 220 : x - childMinX),
              y: baseY + (y === null ? 40 : y - childMinY),
            };
          });
          const internalEdges = child.edges.map((edge) => ({
            ...clone(edge),
            id: nextEdgeId(),
            from: idMap.get(edge.from),
            to: idMap.get(edge.to),
          }));
          const hasIncoming = new Set(child.edges.map((edge) => edge.to));
          const hasOutgoing = new Set(child.edges.map((edge) => edge.from));
          const entries = child.nodes.filter((node) => !hasIncoming.has(node.id));
          const exits = child.nodes.filter((node) => !hasOutgoing.has(node.id));
          const incoming = source.edges.filter((edge) => edge.to === subNode.id);
          const outgoing = source.edges.filter((edge) => edge.from === subNode.id);
          const portOf = (childNode, port, side) => {
            const childModule = moduleById.get(childNode.moduleId);
            const ports = side === 'input' ? childModule && childModule.inputs : childModule && childModule.outputs;
            if (port && Array.isArray(ports) && ports.includes(port)) return port;
            return Array.isArray(ports) && ports.length ? ports[0] : '';
          };
          const exposedInputs = new Map(
            (child.interfaceExplicit ? child.exposedInputs || [] : []).map((exposure) => [exposure.name, exposure]),
          );
          const exposedOutputs = new Map(
            (child.interfaceExplicit ? child.exposedOutputs || [] : []).map((exposure) => [exposure.name, exposure]),
          );
          const rewired = [];
          for (const edge of incoming) {
            const exposure = exposedInputs.get(edge.toPort);
            if (exposure && idMap.has(exposure.nodeId)) {
              rewired.push({
                ...clone(edge),
                id: nextEdgeId(),
                to: idMap.get(exposure.nodeId),
                toPort: exposure.port,
              });
              continue;
            }
            const matching = edge.toPort
              ? entries.filter((entry) => portOf(entry, edge.toPort, 'input') === edge.toPort)
              : [];
            const targets = matching.length ? matching : entries.slice(0, 1);
            for (const entry of targets) {
              rewired.push({
                ...clone(edge),
                id: nextEdgeId(),
                to: idMap.get(entry.id),
                toPort: portOf(entry, edge.toPort, 'input'),
              });
            }
          }
          for (const edge of outgoing) {
            const exposure = exposedOutputs.get(edge.fromPort);
            if (exposure && idMap.has(exposure.nodeId)) {
              rewired.push({
                ...clone(edge),
                id: nextEdgeId(),
                from: idMap.get(exposure.nodeId),
                fromPort: exposure.port,
              });
              continue;
            }
            const matching = edge.fromPort
              ? exits.filter((exit) => portOf(exit, edge.fromPort, 'output') === edge.fromPort)
              : [];
            const targets = matching.length ? matching : exits.slice(0, 1);
            for (const exit of targets) {
              rewired.push({
                ...clone(edge),
                id: nextEdgeId(),
                from: idMap.get(exit.id),
                fromPort: portOf(exit, edge.fromPort, 'output'),
              });
            }
          }
          const remainingEdges = source.edges
            .filter((edge) => edge.from !== subNode.id && edge.to !== subNode.id)
            .map((edge) => clone(edge));
          // 父图暴露在子图节点上的端口，要跟边一样改接到展开后的内部节点上。
          const remapExposure = (item, side) => {
            if (item.nodeId !== subNode.id) return item;
            if (child.interfaceExplicit) {
              const exposure = side === 'input' ? exposedInputs.get(item.port) : exposedOutputs.get(item.port);
              if (!exposure || !idMap.has(exposure.nodeId)) return null;
              return { ...item, nodeId: idMap.get(exposure.nodeId), port: exposure.port };
            }
            const candidates = side === 'input' ? entries : exits;
            const pool = item.port
              ? candidates.filter((node) => portOf(node, item.port, side === 'input' ? 'input' : 'output') === item.port)
              : [];
            const target = (pool.length ? pool : candidates)[0];
            if (!target) return null;
            return {
              ...item,
              nodeId: idMap.get(target.id),
              port: portOf(target, item.port, side === 'input' ? 'input' : 'output'),
            };
          };
          const nextGraph = {
            ...clone(source),
            nodes: [...source.nodes.filter((node) => node.id !== subNode.id), ...newNodes],
            edges: [...remainingEdges, ...internalEdges, ...rewired],
            exposedInputs: (source.exposedInputs || []).map((item) => remapExposure(item, 'input')).filter(Boolean),
            exposedOutputs: (source.exposedOutputs || []).map((item) => remapExposure(item, 'output')).filter(Boolean),
          };
          replaceGraphForKey(key, nextGraph);
          setGraphErrors([]);
          pushToast(t('toast.flattenedSubgraph'));
          return { selectedNodeIds: newNodes.map((node) => node.id) };
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setGraphErrors(message.split('；').filter(Boolean));
          fail(error);
          return null;
        } finally {
          setGraphSaving(false);
        }
      };

      const deleteGraph = (graph) => {
        setConfirm({
          title: t('confirm.deleteGraph.title'),
          body: tr(t, 'confirm.deleteGraph.body', { name: graph.name }),
          confirmLabel: t('action.delete'),
          onConfirm: async () => {
            try {
              await request(`/graphs?id=${encodeURIComponent(graph.id)}`, { method: 'DELETE' });
              pushToast(t('toast.deleted'));
              removeTabsForGraph(graph.id);
              await loadState(true);
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      const uploadModuleAsset = async (payload) => {
        const result = await request('/modules/assets', { method: 'POST', body: payload });
        return result.asset;
      };

      const startModule = (module) => {
        setModuleErrors([]);
        setModuleDraft({ module: clone(module), isNew: false });
        setTab('modules');
      };

      // 新建流程：先把文件上传到暂存区，再进入可编辑的资源表单补齐必填输入、参数默认值、
      // 超时与环境，点「保存」才真正创建（保存后资源不可再修改）。
      const createResource = async (fields) => {
        setNewResourceBusy(true);
        setNewResourceError('');
        try {
          let assetFields = {};
          if (fields.asset) {
            const uploaded = await request('/modules/assets', {
              method: 'POST',
              body: fields.asset,
            });
            assetFields = uploaded.asset || {};
          }
          setNewModuleOpen(false);
          setNewResourceError('');
          setModuleErrors([]);
          setModuleDraft({
            isNew: true,
            module: {
              id: '',
              name: fields.name,
              description: fields.description || '',
              kind: fields.kind,
              command: fields.kind === 'command' ? fields.command || '' : '',
              cwd: '',
              timeoutSec: 300,
              params: fields.kind === 'dataset' ? {} : fields.params || {},
              paramTypes: fields.kind === 'dataset' ? {} : fields.paramTypes || {},
              inputs: fields.kind === 'dataset' ? [] : fields.inputs || [],
              inputTypes: fields.kind === 'dataset' ? {} : fields.inputTypes || {},
              requiredInputs: [],
              outputs: fields.outputs || [],
              outputTypes: fields.outputTypes || {},
              graphId: '',
              datasetUri: fields.kind === 'dataset' ? fields.datasetUri : '',
              datasetFormat: fields.kind === 'dataset' ? fields.datasetFormat || '' : '',
              environmentId: 'local',
              version: 1,
              versions: [],
              ...assetFields,
            },
          });
          setTab('modules');
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setNewResourceError(message.split('；').filter(Boolean).join('；'));
        } finally {
          setNewResourceBusy(false);
        }
      };

      const saveModule = async () => {
        if (!moduleDraft) return;
        setModuleSaving(true);
        setModuleErrors([]);
        try {
          const payload = await request('/modules', {
            method: 'POST',
            body: {
              module: moduleDraft.module,
              create: Boolean(moduleDraft.isNew),
              requireAsset: Boolean(
                moduleDraft.isNew && moduleDraft.module.kind === 'command' && !moduleDraft.module.assetId,
              ),
            },
          });
          pushToast(t('toast.saved'));
          await loadState(true);
          if (payload.module) startModule(payload.module);
          else setModuleDraft(null);
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setModuleErrors(message.split('；').filter(Boolean));
        } finally {
          setModuleSaving(false);
        }
      };

      const copyModuleId = async (module) => {
        try {
          await navigator.clipboard.writeText(module.id);
          pushToast(t('toast.copied'));
        } catch {
          // 剪贴板不可用时静默失败，id 仍然在卡片上可见。
        }
      };

      const deleteModule = (module) => {
        setConfirm({
          title: t('confirm.deleteModule.title'),
          body: tr(t, 'confirm.deleteModule.body', { name: module.name }),
          confirmLabel: t('action.delete'),
          onConfirm: async () => {
            try {
              await request(`/modules?id=${encodeURIComponent(module.id)}`, { method: 'DELETE' });
              pushToast(t('toast.deleted'));
              await loadState(true);
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      const confirmNow = async () => {
        if (!confirm) return;
        const current = confirm;
        setConfirmBusy(true);
        try {
          await current.onConfirm();
        } finally {
          setConfirmBusy(false);
          // 期间若又弹出了新的确认框，不要把它一并关掉。
          setConfirm((existing) => (existing === current ? null : existing));
        }
      };

      const tabBody = () => {
        if (phase === 'loading' && !data) {
          return h('div', { className: 'ath-loading' }, h('i', { className: 'ath-spinner' }), t('common.loading'));
        }
        if (phase === 'error') {
          return h(
            'div',
            { className: 'ath-load-error' },
            h('h2', null, t('error.title')),
            h('p', null, loadError),
            h(
              'button',
              { type: 'button', className: 'ath-btn ath-btn-primary', onClick: () => void loadState(false) },
              t('error.retry'),
            ),
          );
        }
        if (!data) return null;
        if (tab === 'experiments') {
          return h(GraphsView, {
            t,
            data,
            onNew: () => void startGraph(''),
            onDemo: () => void seedDemoExperiment(),
            demoSaving,
            onEdit: (id) => void startGraph(id),
            onCopy: copyModuleId,
            onDelete: deleteGraph,
          });
        }
        if (tab === 'modules') {
          return h(ModulesView, {
            t,
            data,
            revision: dataRevision,
            onNew: () => {
              setNewResourceError('');
              setNewModuleOpen(true);
            },
            onEdit: (module) => startModule(module),
            onCopy: copyModuleId,
            onDelete: deleteModule,
          });
        }
        return h(ExperimentsView, {
          t,
          data,
          runId,
          runDetail,
          filter,
          setFilter,
          onOpenRun: (id) => void openRun(id),
          onCancelRun: cancelRun,
          onCopyRun: (run) => void copyRun(run),
          onRerun: (run) => void rerun(run),
          onDeleteRun: deleteRun,
          onOpenFolder: (run) => void openRunFolder(run),
          onOpenLog: (id, node) => setLogView({ runId: id, node }),
          onViewOutput: (id, node, port) => setOutputView({ runId: id, node, port }),
        });
      };

      let content;
      if (moduleDraft) {
        content = h(ModuleEditor, {
          t,
          data: data || { modules: [], graphs: [], environments: [], executors: [] },
          draft: moduleDraft,
          setDraft: setModuleDraft,
          onUploadAsset: uploadModuleAsset,
          onSave: () => void saveModule(),
          onBack: () => {
            setModuleDraft(null);
            setModuleErrors([]);
          },
          saving: moduleSaving,
          errors: moduleErrors,
        });
      } else if (graphDraft && tab === 'experiments') {
        content = h(ExperimentEditor, {
          key: activeEditorKey,
          t,
          modules: data ? data.modules : [],
          graphs: data ? data.graphs : [],
          revision: dataRevision,
          environments: data ? data.environments : [],
          draft: graphDraft,
          onDraftChange: updateActiveDraft,
          onPersistState: (patch) => persistEditorState(activeEditorKey, patch),
          onSubmit: () => openSubmitDraft(),
          onMergeSubgraph: (nodeIds) => mergeIntoSubgraph(nodeIds),
          onFlattenSubgraph: (nodeId) => flattenSubgraphNode(nodeId),
          dirty: activeEditor ? JSON.stringify(activeEditor.draft.graph) !== activeEditor.baseline : false,
          onSave: () => void saveGraph(),
          onSaveAs: () => void saveGraph({ asNew: true }),
          onBack: () => {
            setActiveEditorKey('');
            setGraphErrors([]);
          },
          onOpenSubgraph: (graphId) => void openSubgraph(graphId),
          onToast: pushToast,
          onError: (message) => setGraphErrors(message ? [message] : []),
          subgraph: Boolean(
            (data && data.graphs ? data.graphs : []).find((graph) => graph.id === graphDraft.graph.id)?.isSubgraph,
          ),
          onDelete: () => {
            if (!graphDraft.graph.id) return;
            const summary = (data.graphs || []).find((graph) => graph.id === graphDraft.graph.id) || graphDraft.graph;
            deleteGraph(summary);
          },
          saving: graphSaving,
          errors: graphErrors,
        });
      } else {
        content = tabBody();
      }

      return h(
        'div',
        { className: 'ath-root' },
        h('style', null, STYLE),
        h(
          'div',
          { className: 'ath-topbar' },
          h(
            'div',
            { className: 'ath-brand' },
            h('div', { className: 'ath-brand-mark' }, h(AetherLogo, { size: 28 })),
            h(
              'div',
              { className: 'ath-brand-copy' },
              h('span', { className: 'ath-brand-title' }, t('panel')),
              h('span', { className: 'ath-brand-sub' }, t('subtitle')),
            ),
          ),
          h(
            'div',
            { className: 'ath-top-actions' },
            data && data.workspace
              ? h(
                  'div',
                  { className: 'ath-workspace', title: data.workspace },
                  h('span', null, data.workspace),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-workspace-edit',
                      onClick: () => setWorkspaceOpen(true),
                      title: t('workspace.change'),
                    },
                    t('workspace.change'),
                  ),
                )
              : null,
            h(
              'select',
              {
                className: 'ath-lang-select',
                value: language,
                title: t('language.title'),
                'aria-label': t('language.title'),
                onChange: (event) => setLanguage(event.target.value),
              },
              ['auto', 'zh', 'en'].map((value) =>
                h('option', { key: value, value }, t(`language.${value}`)),
              ),
            ),
            h('button', { type: 'button', className: 'ath-btn', onClick: () => void refresh(false), disabled: phase === 'loading' }, t('action.refresh')),
            h('button', { type: 'button', className: 'ath-btn', onClick: () => void openWorkspace() }, t('action.openFolder')),
          ),
        ),
        !moduleDraft
          ? h(
              'div',
              { className: 'ath-tabs' },
              ['runs', 'experiments', 'modules'].map((key) =>
                h(
                  'button',
                  {
                    key,
                    type: 'button',
                    className: 'ath-tab',
                    'data-active': tab === key ? 'true' : 'false',
                    onClick: () => {
                      // 从其它 tab 切回实验时保留正在编辑的草稿；已经在实验页时
                      // 再点一次实验 tab 才回到实验列表。
                      if (key === 'experiments' && tab === 'experiments') setActiveEditorKey('');
                      setTab(key);
                    },
                  },
                  t(`tab.${key}`),
                  data
                    ? h(
                        'span',
                        { className: 'ath-tab-count' },
                        key === 'runs'
                          ? (data.experiments || []).length
                          : key === 'experiments'
                            ? (data.graphs || []).length
                            : (data.modules || []).length,
                      )
                    : null,
                ),
              ),
            )
          : null,
        tab === 'experiments' && !moduleDraft && editorTabs.length
          ? h(
              'div',
              { className: 'ath-editor-tabs' },
              editorTabs.map((entry, index) => {
                const name = entry.draft.graph.name || `${t('graphEditor.new')} ${index + 1}`;
                const dirty = JSON.stringify(entry.draft.graph) !== entry.baseline;
                const summary = (data && data.graphs ? data.graphs : []).find(
                  (graph) => graph.id === entry.draft.graph.id,
                );
                return h(
                  'div',
                  {
                    key: entry.key,
                    className: 'ath-editor-tab',
                    'data-active': entry.key === activeEditorKey ? 'true' : 'false',
                  },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-editor-tab-label',
                      title: name,
                      onClick: () => {
                        setTab('experiments');
                        setActiveEditorKey(entry.key);
                        setGraphErrors([]);
                      },
                    },
                    dirty ? `${name} *` : name,
                    summary && summary.isSubgraph
                      ? h('span', { className: 'ath-editor-tab-badge' }, t('graphs.subgraph'))
                      : null,
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-editor-tab-close',
                      title: t('action.close'),
                      onClick: (event) => {
                        event.stopPropagation();
                        closeEditorTab(entry.key);
                      },
                    },
                    '×',
                  ),
                );
              }),
            )
          : null,
        h('div', { className: 'ath-body' }, content),
        workspaceOpen
          ? h(WorkspaceDialog, {
              t,
              current: data ? data.workspace : '',
              busy: workspaceBusy,
              onClose: () => setWorkspaceOpen(false),
              onSubmit: (pathValue) => void changeWorkspace(pathValue),
              onExport: () => exportWorkspace(),
              onImport: (bundle) => importWorkspace(bundle),
            })
          : null,
        newModuleOpen
          ? h(NewModuleDialog, {
              t,
              busy: newResourceBusy,
              error: newResourceError,
              onClose: () => {
                setNewModuleOpen(false);
                setNewResourceError('');
              },
              onCreate: (fields) => void createResource(fields),
            })
          : null,
        submitOpen
          ? h(SubmitDialog, {
              t,
              draftGraph: submitDraft,
              executors: data ? data.executors : [],
              busy: submitting,
              onClose: () => {
                setSubmitOpen(false);
                setSubmitDraft(null);
              },
              onSubmit: (values) => void submitExperiment(values),
            })
          : null,
        logView
          ? h(LogModal, {
              t,
              runId: logView.runId,
              node: logView.node,
              onClose: () => setLogView(null),
            })
          : null,
        outputView
          ? h(OutputModal, {
              t,
              runId: outputView.runId,
              node: outputView.node,
              port: outputView.port,
              onClose: () => setOutputView(null),
            })
          : null,
        h(ConfirmDialog, {
          t,
          dialog: confirm,
          busy: confirmBusy,
          onCancel: () => setConfirm(null),
          onConfirm: () => void confirmNow(),
        }),
        h(Toasts, { toasts }),
      );
    }
