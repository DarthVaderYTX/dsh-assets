    function latestRunOf(taskId, runs) {
      return runs.find((run) => run.taskId === taskId);
    }

    /** The template owns the dataset; tasks only keep a legacy fallback id. */
    function groupDatasetId(group, task, templates) {
      const template = (templates || []).find((item) => item.id === group.templateId);
      return (template?.datasetId || '').trim() || (task?.datasetId || '').trim();
    }

    function taskDatasetNames(task, templates, datasets) {
      const names = [];
      for (const group of task.groups || []) {
        const datasetId = groupDatasetId(group, task, templates);
        const name = (datasets || []).find((item) => item.id === datasetId)?.name;
        if (name && !names.includes(name)) names.push(name);
      }
      return names;
    }

    /**
     * Group parameters are the template's declared keys plus any extra keys the
     * group already carries (legacy or removed template keys): the host keeps and
     * substitutes those, so editing a task must not silently drop them.
     */
    function mergeGroupParameters(existing, template, options = {}) {
      const current = new Map((existing || []).map((parameter) => [parameter.key, parameter.value]));
      const declared = template?.parameters || [];
      const rows = declared.map((parameter) => ({
        key: parameter.key,
        value: options.resetToDefaults ? parameter.defaultValue : current.has(parameter.key) ? current.get(parameter.key) : parameter.defaultValue,
      }));
      const seen = new Set(rows.map((row) => row.key));
      for (const parameter of existing || []) {
        if (seen.has(parameter.key)) continue;
        seen.add(parameter.key);
        rows.push({ key: parameter.key, value: parameter.value });
      }
      return rows;
    }

    /** Snapshot one template stage reference for a task group; shared by template pick/apply. */
    function buildStageSnapshot(entry, stage) {
      return {
        stageId: entry.id,
        libraryStageId: stage.id,
        name: stage.name,
        command: stage.command,
        timeoutSec: stage.timeoutSec || 0,
        assetKind: stage.assetKind || '',
        assetName: stage.assetName || '',
        outputs: (stage.outputs || []).map((output) => ({ ...output })),
        inputs: (stage.inputs || []).map((declaration) => ({
          id: declaration.id,
          name: declaration.name,
          type: declaration.type || 'string',
          required: declaration.required !== false,
          source: (entry.inputs || []).find((binding) => binding.name === declaration.name)?.source || null,
        })),
        parameters: (stage.parameters || []).map((declaration) => ({
          id: declaration.id,
          name: declaration.name,
          type: declaration.type || 'string',
          defaultValue: declaration.defaultValue || '',
          source: (entry.parameters || []).find((binding) => binding.name === declaration.name)?.source || null,
        })),
        inputRefs: (entry.inputRefs || []).map((reference) => ({ ...reference })),
      };
    }

    /** Build task stage snapshots from a template and the current stage library. */
    function snapshotTemplateStages(template, stages) {
      const library = new Map((stages || []).map((stage) => [stage.id, stage]));
      return (template?.stages || [])
        .map((entry) => {
          const stage = library.get(entry.stageId);
          return stage ? buildStageSnapshot(entry, stage) : null;
        })
        .filter(Boolean);
    }

    function parameterRowsForGroup(group, templates) {
      const template = templates.find((item) => item.id === group.templateId);
      return mergeGroupParameters(group.parameters, template);
    }

    function PreviewTable({ columns, rows, emptyLabel, maxRows = 5 }) {
      if (!columns.length || !rows.length) {
        return h('div', { className: 'th-preview-empty' }, emptyLabel);
      }
      return h(
        'div',
        { className: 'th-table-wrap' },
        h(
          'table',
          { className: 'th-table' },
          h('thead', null, h('tr', null, columns.map((column) => h('th', { key: column }, column)))),
          h(
            'tbody',
            null,
            rows.slice(0, maxRows).map((row, rowIndex) =>
              h(
                'tr',
                { key: rowIndex },
                columns.map((column) => h('td', { key: column, title: row[column] === undefined ? '' : String(row[column]) }, row[column] === undefined ? '' : String(row[column]))),
              ),
            ),
          ),
        ),
      );
    }

    function groupProgress(group, fallbackStages = []) {
      const stages = Array.isArray(group?.stages) ? group.stages : fallbackStages;
      const total = stages.length;
      const done = stages.filter((stage) => ['completed', 'failed', 'stopped'].includes(stage.status)).length;
      return { total, done, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
    }
