    function TaskEditor({ initial, templates, stages, datasets, t, saving, onClose, onSave }) {
      const makeGroup = (role, index) => ({
        id: uid('group'),
        role,
        name: role === 'control' ? t('tasks.control') : t('tasks.treatmentN', { n: index }),
        templateId: '',
        parameters: [],
        stageConfigs: [],
      });
      const groupParametersForTemplate = (group) => {
        const template = templates.find((item) => item.id === group.templateId);
        return mergeGroupParameters(group.parameters, template);
      };
      const [draft, setDraft] = useState(() =>
        initial
          ? {
              ...initial,
              groups: initial.groups.map((group) => ({
                ...group,
                parameters: groupParametersForTemplate(group),
                stageConfigs: group.stageConfigs.map((stage) => ({ ...stage })),
              })),
            }
          : {
              name: '',
              description: '',
              datasetId: '',
              cwd: '',
              groups: [makeGroup('control', 0)],
            },
      );
      const [error, setError] = useState('');

      const update = (patch) => setDraft((current) => ({ ...current, ...patch }));
      const updateGroup = (groupId, patch) =>
        setDraft((current) => ({
          ...current,
          groups: current.groups.map((group) => (group.id === groupId ? { ...group, ...patch } : group)),
        }));

      const changeTemplate = (groupId, templateId) => {
        const template = templates.find((item) => item.id === templateId);
        setDraft((current) => ({
          ...current,
          groups: current.groups.map((group) => {
            if (group.id !== groupId) return group;
            if (group.templateId === templateId) return group;
            return {
              ...group,
              templateId,
              parameters: template
                ? mergeGroupParameters(group.parameters, template, { resetToDefaults: true })
                : mergeGroupParameters(group.parameters, null),
              stageConfigs: template ? snapshotTemplateStages(template, stages) : [],
            };
          }),
        }));
      };

      const applyTemplate = (groupId) =>
        setDraft((current) => ({
          ...current,
          groups: current.groups.map((group) => {
            if (group.id !== groupId) return group;
            const template = templates.find((item) => item.id === group.templateId);
            if (!template) return group;
            return {
              ...group,
              parameters: mergeGroupParameters(group.parameters, template),
              stageConfigs: snapshotTemplateStages(template, stages),
            };
          }),
        }));

      const updateGroupParameter = (groupId, key, value) =>
        setDraft((current) => ({
          ...current,
          groups: current.groups.map((group) => {
            if (group.id !== groupId) return group;
            const parameters = [...(group.parameters || [])];
            const index = parameters.findIndex((parameter) => parameter.key === key);
            if (index === -1) parameters.push({ key, value });
            else parameters[index] = { ...parameters[index], value };
            return { ...group, parameters };
          }),
        }));

      const updateStage = (groupId, stageId, patch) =>
        setDraft((current) => ({
          ...current,
          groups: current.groups.map((group) =>
            group.id === groupId
              ? {
                  ...group,
                  stageConfigs: group.stageConfigs.map((stage) => (stage.stageId === stageId ? { ...stage, ...patch } : stage)),
                }
              : group,
          ),
        }));

      const addTreatment = () =>
        setDraft((current) => {
          const usedNames = new Set(current.groups.map((group) => group.name));
          let suffix = current.groups.filter((group) => group.role === 'treatment').length + 1;
          while (usedNames.has(t('tasks.treatmentN', { n: suffix }))) suffix += 1;
          return { ...current, groups: [...current.groups, makeGroup('treatment', suffix)] };
        });

      const removeGroup = (groupId) =>
        setDraft((current) => ({
          ...current,
          groups: current.groups.filter((group) => group.id !== groupId || group.role === 'control'),
        }));

      const submit = () => {
        const problems = [];
        if (draft.name.trim() === '') problems.push(t('tasks.nameRequired'));
        if (draft.groups.filter((group) => group.role === 'control').length !== 1) {
          problems.push(t('tasks.groupsHint'));
        }
        for (const [groupIndex, group] of draft.groups.entries()) {
          if (!group.templateId) problems.push(t('tasks.templateRequired'));
          if (group.stageConfigs.length === 0) problems.push(t('tasks.stageRequired'));
          for (const stage of group.stageConfigs) {
            if (stage.command.trim() === '') problems.push(t('tasks.stageCommandRequired'));
            const declared = new Set([
              ...(stage.inputs || []).map((input) => input.name),
              ...(stage.parameters || []).map((parameter) => parameter.name),
              ...(stage.outputs || []).map((output) => output.name),
              ...(stage.inputRefs || []).map((reference) => reference.key),
            ]);
            problems.push(...commandTemplateProblems(stage.command, declared, t));
            for (const input of stage.inputs || []) {
              if (input.required === true && !input.source) {
                problems.push(
                  t('tasks.unboundRequired', {
                    group: group.name || `#${groupIndex + 1}`,
                    stage: stage.name,
                    input: input.name,
                  }),
                );
              }
            }
          }
          const templateDefinition = templates.find((item) => item.id === group.templateId);
          for (const parameter of group.parameters || []) {
            const definition = (templateDefinition?.parameters || []).find((item) => item.key === parameter.key);
            if (!definition) continue;
            if (!portDefaultMatches(definition.type || 'string', parameter.value)) {
              problems.push(
                t('tasks.parameterTypeInvalid', {
                  key: parameter.key,
                  type: portTypeLabel(t, definition.type || 'string'),
                }),
              );
            }
          }
        }
        if (problems.length > 0) {
          setError([...new Set(problems)].join(' '));
          return;
        }
        const now = Date.now();
        const cleaned = {
          ...draft,
          id: initial?.id || uid('task'),
          name: draft.name.trim(),
          description: draft.description.trim(),
          cwd: draft.cwd.trim(),
          createdAt: initial?.createdAt || now,
          updatedAt: now,
          groups: draft.groups.map((group, index) => ({
            ...group,
            name: group.name.trim() || (group.role === 'control' ? t('tasks.control') : t('tasks.treatmentN', { n: index })),
            parameters: (group.parameters || []).map((parameter) => ({
              key: parameter.key.trim(),
              value: parameter.value,
            })),
            stageConfigs: group.stageConfigs.map((stage) => ({
              ...stage,
              command: stage.command.trim(),
            })),
          })),
        };
        onSave(cleaned);
      };

      return h(
        Modal,
        {
          title: initial ? t('tasks.editTitle') : t('tasks.newTitle'),
          subtitle: t('tasks.groupsHint'),
          onClose,
          t,
          width: 'min(1040px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'cancel', variant: 'ghost', onClick: onClose, disabled: saving }, t('common.cancel')),
            h(Button, { key: 'save', variant: 'primary', icon: 'save', onClick: submit, disabled: saving }, saving ? t('common.saving') : t('common.save')),
          ],
        },
        h(
          'div',
          { className: 'th-form' },
          error ? h('div', { className: 'th-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 16 }), h('span', null, error)) : null,
          h(
            'div',
            { className: 'th-form-grid' },
            h(Field, { label: t('tasks.name'), required: true, className: 'th-span-2' }, h('input', {
              className: 'th-input',
              value: draft.name,
              autoFocus: true,
              placeholder: t('tasks.namePlaceholder'),
              onChange: (event) => update({ name: event.target.value }),
            })),
            h(Field, { label: t('tasks.cwd'), hint: t('tasks.cwdHint') }, h('input', {
              className: 'th-input',
              value: draft.cwd,
              placeholder: t('tasks.cwdPlaceholder'),
              onChange: (event) => update({ cwd: event.target.value }),
            })),
            h(Field, { label: t('tasks.description'), className: 'th-span-2' }, h('textarea', {
              className: 'th-textarea',
              rows: 2,
              value: draft.description,
              placeholder: t('tasks.descriptionPlaceholder'),
              onChange: (event) => update({ description: event.target.value }),
            })),
          ),
          h(
            'div',
            { className: 'th-section-head' },
            h('div', null, h('h3', null, t('tasks.groupsTitle')), h('p', null, t('tasks.groupsHint'))),
          ),
          h(
            'div',
            { className: 'th-groups' },
            draft.groups.map((group, index) => {
              const template = templates.find((item) => item.id === group.templateId);
              return h(
                'section',
                { key: group.id, className: cx('th-group', `th-group-${group.role}`) },
                h(
                  'header',
                  { className: 'th-group-head' },
                  h(
                    'div',
                    { className: 'th-group-id' },
                    h('span', { className: cx('th-role-badge', `is-${group.role}`) }, group.role === 'control' ? 'Control' : 'Treatment'),
                    h('span', { className: 'th-group-order' }, `#${index + 1}`),
                  ),
                  h('input', {
                    className: 'th-input th-group-name',
                    value: group.name,
                    'aria-label': t('tasks.groupName'),
                    placeholder: t('tasks.groupName'),
                    onChange: (event) => updateGroup(group.id, { name: event.target.value }),
                  }),
                  group.role === 'treatment'
                    ? h(IconButton, { icon: 'trash', label: t('common.delete'), onClick: () => removeGroup(group.id), className: 'th-danger-hover' })
                    : h('span', { className: 'th-lock-note' }, t('tasks.control')),
                ),
                h(
                  'div',
                  { className: 'th-group-template' },
                  h(
                    Field,
                    { label: t('tasks.template'), required: true },
                    h(
                      'div',
                      { className: 'th-template-pick' },
                      h(
                        'select',
                        {
                          className: 'th-select',
                          value: group.templateId,
                          onChange: (event) => changeTemplate(group.id, event.target.value),
                        },
                        h('option', { value: '' }, t('tasks.templatePlaceholder')),
                        group.templateId && !template
                          ? h('option', { value: group.templateId }, t('tasks.templateMissing'))
                          : null,
                        templates.map((item) => h('option', { key: item.id, value: item.id }, item.name)),
                      ),
                      h(IconButton, {
                        icon: 'refresh',
                        label: t('tasks.applyTemplate'),
                        title: t('tasks.applyTemplateHint'),
                        disabled: !group.templateId || !template,
                        onClick: () => applyTemplate(group.id),
                      }),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'th-group-dataset' },
                    h(Icon, { name: 'database', size: 12 }),
                    h(
                      'span',
                      null,
                      template
                        ? ((template.datasetId || '').trim() || (draft.datasetId || '').trim())
                          ? t('tasks.datasetFromTemplate', {
                              name:
                                (datasets || []).find(
                                  (item) => item.id === ((template.datasetId || '').trim() || (draft.datasetId || '').trim()),
                                )?.name || t('templates.datasetMissing'),
                            })
                          : t('tasks.datasetTemplateEmpty')
                        : t('tasks.datasetTemplatePick'),
                    ),
                  ),
                ),
                (() => {
                  const parameterDefinitions =
                    template?.parameters?.length > 0
                      ? template.parameters
                      : (group.parameters || []).map((parameter) => ({
                          key: parameter.key,
                          defaultValue: '',
                          description: '',
                        }));
                  if (parameterDefinitions.length === 0) return null;
                  return h(
                    'div',
                    { className: 'th-group-params' },
                    h(
                      'div',
                      { className: 'th-group-params-head' },
                      h('strong', null, t('tasks.parameters')),
                      h('span', null, t('tasks.parametersHint')),
                    ),
                    h(
                      'div',
                      { className: 'th-param-list th-task-params' },
                      h(
                        'div',
                        { className: 'th-param-labels' },
                        h('span', null, t('templates.parameterKey')),
                        h('span', null, t('tasks.parameterValue')),
                        h('span', null, t('templates.parameterDescription')),
                      ),
                      parameterDefinitions.map((definition) => {
                        const value =
                          (group.parameters || []).find((parameter) => parameter.key === definition.key)?.value ??
                          definition.defaultValue ??
                          '';
                        return h(
                          'div',
                          { key: definition.key, className: 'th-param-row' },
                          h(
                            'div',
                            { className: 'th-param-keycell' },
                            h('code', { className: 'th-param-key' }, `{{${definition.key}}}`),
                            definition.type && definition.type !== 'string'
                              ? h('em', { className: 'th-port-type-badge' }, portTypeLabel(t, definition.type))
                              : null,
                          ),
                          h('input', {
                            className: 'th-input th-mono',
                            value,
                            placeholder: definition.defaultValue
                              ? `${t('tasks.parameterDefault')}: ${definition.defaultValue}`
                              : t('tasks.parameterPlaceholder'),
                            'aria-label': definition.key,
                            onChange: (event) => updateGroupParameter(group.id, definition.key, event.target.value),
                          }),
                          h('span', { className: 'th-param-description' }, definition.description || '—'),
                        );
                      }),
                    ),
                  );
                })(),
                group.stageConfigs.length > 0
                  ? h(
                      'div',
                      { className: 'th-stagecfg-list' },
                      h(
                        'div',
                        { className: 'th-stagecfg-labels' },
                        h('span', null, '#'),
                        h('span', null, t('tasks.stage')),
                        h('span', null, t('tasks.command')),
                      ),
                      group.stageConfigs.map((stage, stageIndex) =>
                        h(
                          'div',
                          { key: stage.stageId, className: 'th-stagecfg' },
                          h('span', { className: 'th-stagecfg-index' }, String(stageIndex + 1).padStart(2, '0')),
                          h('div', { className: 'th-stagecfg-name' }, h('strong', null, stage.name), stage.command ? null : h('span', null, t('tasks.command'))),
                          h('textarea', {
                            className: 'th-textarea th-mono th-stagecfg-command',
                            rows: 2,
                            value: stage.command,
                            placeholder: t('tasks.commandPlaceholder'),
                            'aria-label': `${stage.name} · ${t('tasks.command')}`,
                            onChange: (event) => updateStage(group.id, stage.stageId, { command: event.target.value }),
                          }),
                        ),
                      ),
                    )
                  : h('div', { className: 'th-group-hint' }, t('tasks.noStageConfig')),
              );
            }),
            h(
              'button',
              { type: 'button', className: 'th-add-group', onClick: addTreatment },
              h(Icon, { name: 'plus', size: 18 }),
              h('span', null, t('tasks.addTreatment')),
            ),
          ),
          h('div', { className: 'th-hintline' }, h(Icon, { name: 'info', size: 14 }), h('span', null, t('tasks.envHint'))),
        ),
      );
    }
