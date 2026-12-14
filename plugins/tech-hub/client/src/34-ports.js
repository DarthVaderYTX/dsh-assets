    // ---- stage ports (mirrors the host's Aether-style module ports) ---------
    const PORT_VALUE_TYPES = ['string', 'number', 'boolean', 'json', 'file', 'directory'];
    const PORT_PARAMETER_TYPES = ['string', 'number', 'boolean', 'json'];
    const PORT_OUTPUT_TYPES = ['file', 'directory'];
    const STAGE_BUILTIN_NAMES = [
      'run_id',
      'run_dir',
      'task_id',
      'task_name',
      'group_id',
      'group_name',
      'group_role',
      'stage_id',
      'stage_name',
      'stage_dir',
      'input_dir',
      'output_dir',
      'workspace',
      'work_dir',
      'dataset_path',
      'dataset_format',
    ];

    function portTypeLabel(t, type) {
      const key = `stages.type${String(type || 'string').charAt(0).toUpperCase()}${String(type || 'string').slice(1)}`;
      return t(key);
    }

    /** A string sink accepts every source; otherwise the types must match. */
    function portTypesCompatible(fromType, toType) {
      const from = PORT_VALUE_TYPES.includes(fromType) ? fromType : 'string';
      const to = PORT_VALUE_TYPES.includes(toType) ? toType : 'string';
      if (from === to) return true;
      return to === 'string';
    }

    function portDefaultMatches(type, value) {
      const raw = String(value == null ? '' : value).trim();
      if (raw === '') return true;
      if (type === 'number') return Number.isFinite(Number(raw));
      if (type === 'boolean') return ['true', 'false', '1', '0'].includes(raw.toLowerCase());
      if (type === 'json') {
        try {
          JSON.parse(raw);
          return true;
        } catch {
          return false;
        }
      }
      return true;
    }

    /** Validate the @@placeholder@@ syntax and declared names of a stage command. */
    function commandTemplateProblems(command, declared, t) {
      const problems = [];
      const text = String(command || '');
      if (!text.includes('@@')) return problems;
      const parts = text.split('@@');
      if (parts.length % 2 === 0) {
        problems.push(t('stages.commandUnclosed'));
        return problems;
      }
      const unknown = new Set();
      for (let index = 1; index < parts.length; index += 2) {
        const name = parts[index].trim();
        if (!name) {
          problems.push(t('stages.commandEmptyRef'));
          continue;
        }
        if (/[\r\n]/.test(name)) {
          problems.push(t('stages.commandMultilineRef', { name: name.replace(/[\r\n]+/g, ' ') }));
          continue;
        }
        if (!declared.has(name) && !STAGE_BUILTIN_NAMES.includes(name)) unknown.add(name);
      }
      if (unknown.size > 0) {
        problems.push(t('stages.commandUnknownRefs', { names: [...unknown].join(', ') }));
      }
      return problems;
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes < 0) return '—';
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }

    function isTextOutputFile(fileName) {
      if (!/\.[^/]+$/.test(fileName)) return true;
      return /\.(txt|log|json|jsonl|csv|tsv|md|markdown|html|htm|xml|yaml|yml|js|mjs|cjs|ts|tsx|jsx|py|rb|sh|ps1|cmd|ini|toml|conf|env)$/i.test(fileName);
    }

    function triggerDownload(url, filename) {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
    }

    function formatDate(value) {
      if (!value) return '—';
      try {
        return new Intl.DateTimeFormat(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(value));
      } catch {
        return '—';
      }
    }

    function formatDuration(startedAt, endedAt) {
      if (!startedAt) return '—';
      const end = endedAt || Date.now();
      const seconds = Math.max(0, Math.round((end - startedAt) / 1000));
      if (seconds < 60) return `${seconds}s`;
      const minutes = Math.floor(seconds / 60);
      const rest = seconds % 60;
      if (minutes < 60) return `${minutes}m ${rest}s`;
      const hours = Math.floor(minutes / 60);
      return `${hours}h ${minutes % 60}m`;
    }
