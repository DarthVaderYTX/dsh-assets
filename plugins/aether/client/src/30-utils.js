    // ---------------------------------------------------------- 工具

    function fill(template, values) {
      return String(template == null ? '' : template).replace(/\{(\w+)\}/g, (match, key) =>
        values && values[key] !== undefined ? String(values[key]) : match,
      );
    }

    function tr(t, key, values) {
      return values ? fill(t(key), values) : t(key);
    }

    function pad(value) {
      return String(value).padStart(2, '0');
    }

    function formatDateTime(ms) {
      if (!ms) return '—';
      const date = new Date(ms);
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    function formatDuration(start, end) {
      if (!start) return '—';
      const ms = Math.max(0, (end || Date.now()) - start);
      if (ms < 1000) return `${Math.round(ms)}ms`;
      if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
      // 先四舍五入到整秒再拆分钟，避免出现「1m 60s」。
      const totalSeconds = Math.round(ms / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      return `${minutes}m ${seconds}s`;
    }

    function statusText(t, status) {
      return t(`status.${status}`);
    }

    /**
     * 画布坐标：只有明确写下的数字才算「已定位」。
     * null / 空串表示交给自动布局，不能用 Number(null) === 0 当成原点。
     */
    function coordinateOf(value) {
      if (value === null || value === undefined || value === '') return null;
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    }

    /** 删除节点后，把指向这些节点的子图端口暴露一并去掉。 */
    function pruneExposuresForNodes(graph, nodeIds) {
      const removed = new Set(nodeIds);
      const keep = (item) => !removed.has(item.nodeId);
      return {
        ...graph,
        exposedInputs: (graph.exposedInputs || []).filter(keep),
        exposedOutputs: (graph.exposedOutputs || []).filter(keep),
      };
    }

    /** 节点更换模块后，去掉这个节点上已经不存在端口的暴露。 */
    function pruneExposuresForPorts(graph, nodeId, inputs, outputs) {
      const keeps = (list, ports) =>
        (list || []).filter((item) => item.nodeId !== nodeId || (ports || []).includes(item.port));
      return {
        ...graph,
        exposedInputs: keeps(graph.exposedInputs, inputs),
        exposedOutputs: keeps(graph.exposedOutputs, outputs),
      };
    }

    /** 实例的状态由它的执行单元决定：任一单元失败即算失败，其余沿用实例自身的状态。 */
    function instanceStatus(run) {
      if (!run) return 'pending';
      if ((run.nodes || []).some((node) => node.status === 'failed')) return 'failed';
      return run.status;
    }

    function environmentLabel(t, environment) {
      if (!environment) return '';
      if (environment.builtin && environment.id === 'local') return t('environment.local');
      return environment.name || environment.id;
    }

    function environmentHint(t, environment) {
      if (!environment) return '';
      if (environment.builtin && environment.id === 'local') return t('environment.localHint');
      return environment.description || '';
    }

    /** 在环境目录里找名字；目录里没有时退回节点快照里的名字。 */
    function environmentName(t, environments, environmentId, fallback) {
      const environment = (environments || []).find((item) => item.id === environmentId);
      if (environment) return environmentLabel(t, environment);
      return fallback || environmentId || t('environment.local');
    }

    function executorLabel(t, executorId) {
      return executorId === 'local' ? t('executor.local') : executorId || t('executor.local');
    }

    const ATH_VALUE_TYPES = ['string', 'number', 'boolean', 'json', 'file', 'directory'];
    const ATH_PARAM_TYPES = ['string', 'number', 'boolean', 'json'];

    function portTypesCompatible(fromType, toType) {
      if (fromType === toType) return true;
      return toType === 'string' && ['number', 'boolean', 'json'].includes(fromType);
    }

    function portTypeHint(t, name, type) {
      return `${name} · ${t(`modules.type.${type || 'string'}`)}`;
    }

    function paramsToRows(params, types) {
      return Object.entries(params || {}).map(([key, value]) => ({
        key,
        value: String(value),
        type: (types && types[key]) || 'string',
      }));
    }

    function rowsToParams(rows) {
      const params = {};
      for (const row of rows) {
        const key = String(row.key || '').trim();
        if (!key) continue;
        params[key] = row.value;
      }
      return params;
    }

    function rowsToParamTypes(rows) {
      const types = {};
      for (const row of rows) {
        const key = String(row.key || '').trim();
        if (!key) continue;
        types[key] = row.type || 'string';
      }
      return types;
    }

    function uniqueNodeId(graph, base) {
      const taken = new Set(graph.nodes.map((node) => node.id));
      let index = 1;
      let id = `${base}-${index}`;
      while (taken.has(id)) {
        index += 1;
        id = `${base}-${index}`;
      }
      return id;
    }

    const NODE_ROLE_IDS = [
      'input',
      'process',
      'validate',
      'transform',
      'aggregate',
      'output',
      'notify',
      'subgraph',
    ];

    function effectiveNodeRole(node, module) {
      const role = node && NODE_ROLE_IDS.includes(node.role) ? node.role : '';
      if (role) return role;
      if (module && module.kind === 'dataset') return 'input';
      if (module && module.kind === 'graph') return 'subgraph';
      return 'process';
    }

    function readLayoutPreference() {
      try {
        return localStorage.getItem('aether.layout') === 'horizontal' ? 'horizontal' : 'vertical';
      } catch {
        return 'vertical';
      }
    }

    function writeLayoutPreference(direction) {
      try {
        localStorage.setItem('aether.layout', direction === 'horizontal' ? 'horizontal' : 'vertical');
      } catch {
        // localStorage may be unavailable; layout still works for this tab.
      }
    }


    function clone(value) {
      return JSON.parse(JSON.stringify(value));
    }

    function readFileAsBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const text = String(reader.result || '');
          resolve(text.slice(text.indexOf(',') + 1));
        };
        reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
        reader.readAsDataURL(file);
      });
    }

    /** 在已有对象里找一个不重复的名称；重名时追加序号。 */
    function uniqueName(base, items) {
      const taken = new Set((items || []).map((item) => String(item.name || '').toLowerCase()));
      const stem = String(base || '').trim() || 'item';
      if (!taken.has(stem.toLowerCase())) return stem;
      for (let index = 2; index < 1000; index += 1) {
        const candidate = `${stem} ${index}`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
      }
      return `${stem} ${Date.now().toString(36)}`;
    }

    function uniquePortName(base, names) {
      const taken = new Set((names || []).map((name) => String(name || '').toLowerCase()));
      const stem = String(base || '').trim().slice(0, 40) || 'port';
      if (!taken.has(stem.toLowerCase())) return stem;
      for (let index = 2; index < 1000; index += 1) {
        const suffix = `_${index}`;
        const candidate = `${stem.slice(0, 40 - suffix.length)}${suffix}`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
      }
      return `${stem.slice(0, 30)}_${Date.now().toString(36)}`;
    }

    function uniqueExperimentName(base, graphs, suffix) {
      const taken = new Set((graphs || []).map((graph) => String(graph.name || '').toLowerCase()));
      const stem = `${String(base || 'experiment').trim()} · ${suffix}`.slice(0, 110);
      if (!taken.has(stem.toLowerCase())) return stem;
      for (let index = 2; index < 1000; index += 1) {
        const candidate = `${stem} ${index}`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
      }
      return `${stem} ${Date.now().toString(36)}`;
    }

    function graphReferencePath(graphs, startId, targetId) {
      if (!startId || !targetId) return null;
      const refs = new Map(
        (graphs || []).map((graph) => [
          graph.id,
          Array.isArray(graph.references) ? graph.references : [],
        ]),
      );
      const queue = [[startId]];
      const seen = new Set();
      while (queue.length) {
        const path = queue.shift();
        const id = path[path.length - 1];
        if (id === targetId) return path;
        if (seen.has(id)) continue;
        seen.add(id);
        for (const child of refs.get(id) || []) {
          if (!seen.has(child)) queue.push([...path, child]);
        }
      }
      return null;
    }

    /** 本地分层；有环时返回 null，画布退回单列布局。 */
    function localLayers(graph) {
      const ids = new Set(graph.nodes.map((node) => node.id));
      const deps = new Map(graph.nodes.map((node) => [node.id, []]));
      const out = new Map(graph.nodes.map((node) => [node.id, []]));
      for (const edge of graph.edges) {
        if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) continue;
        deps.get(edge.to).push(edge.from);
        out.get(edge.from).push(edge.to);
      }
      const indegree = new Map(graph.nodes.map((node) => [node.id, deps.get(node.id).length]));
      const queue = graph.nodes.filter((node) => indegree.get(node.id) === 0).map((node) => node.id);
      const order = [];
      while (queue.length) {
        const id = queue.shift();
        order.push(id);
        for (const next of out.get(id) || []) {
          const left = indegree.get(next) - 1;
          indegree.set(next, left);
          if (left === 0) queue.push(next);
        }
      }
      if (order.length !== graph.nodes.length) return null;
      const depth = new Map();
      for (const id of order) {
        const parents = deps.get(id) || [];
        depth.set(id, parents.length ? Math.max(...parents.map((parent) => (depth.get(parent) || 0) + 1)) : 0);
      }
      const layers = [];
      for (const id of order) {
        const index = depth.get(id) || 0;
        if (!layers[index]) layers[index] = [];
        layers[index].push(id);
      }
      return layers;
    }
