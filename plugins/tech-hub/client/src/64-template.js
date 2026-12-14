    function TemplateEditor({ initial, stages, datasets, t, saving, onClose, onSave }) {
      const library = stages || [];
      const stageById = new Map(library.map((stage) => [stage.id, stage]));
      const libraryOutputs = (stageId) => stageById.get(stageId)?.outputs || [];
      const libraryParameters = (stageId) => stageById.get(stageId)?.parameters || [];
      const makeParameter = () => ({
        id: uid('parameter'),
        key: '',
        type: 'string',
        defaultValue: '',
        description: '',
      });
      const [draft, setDraft] = useState(() =>
        initial
          ? {
              ...initial,
              parameters: (initial.parameters || []).map((parameter) => ({
                ...parameter,
                type: parameter.type || 'string',
              })),
              stages: initial.stages.map((entry) => ({
                id: entry.id,
                stageId: entry.stageId,
                inputs: (entry.inputs || []).map((binding) => ({ ...binding, source: binding.source ? { ...binding.source } : null })),
                parameters: (entry.parameters || []).map((binding) => ({
                  ...binding,
                  source: binding.source ? { ...binding.source } : null,
                })),
                inputRefs: (entry.inputRefs || []).map((reference) => ({ ...reference })),
              })),
            }
          : { name: '', description: '', parameters: [], stages: [] },
      );
      const [stageMenuOpen, setStageMenuOpen] = useState(false);
      const [error, setError] = useState('');
      const [dragIndex, setDragIndex] = useState(null);
      const [dragOverIndex, setDragOverIndex] = useState(null);
      const dragIndexRef = useRef(null);
      const dragGhostRef = useRef(null);
      const dragGhostMoveRef = useRef(null);

      const removeDragGhost = () => {
        if (dragGhostMoveRef.current) {
          for (const eventName of dragGhostMoveRef.current.events) {
            document.removeEventListener(eventName, dragGhostMoveRef.current.move, true);
          }
          dragGhostMoveRef.current = null;
        }
        if (dragGhostRef.current) {
          dragGhostRef.current.remove();
          dragGhostRef.current = null;
        }
      };

      const showDragGhost = (event) => {
        removeDragGhost();
        const handle = event.currentTarget;
        const card = handle?.closest?.('.th-stagebuilder-card');
        if (!card) return;
        const cardRect = card.getBoundingClientRect();
        const grabX = Math.max(0, Math.min(cardRect.width, event.clientX - cardRect.left));
        const grabY = Math.max(0, Math.min(cardRect.height, event.clientY - cardRect.top));
        const ghost = card.cloneNode(true);
        ghost.classList.add('th-drag-ghost');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.removeAttribute('draggable');
        ghost.style.pointerEvents = 'none';
        ghost.querySelectorAll('[draggable]').forEach((node) => node.removeAttribute('draggable'));
        const sourceFields = card.querySelectorAll('input, textarea, select');
        const clonedFields = ghost.querySelectorAll('input, textarea, select');
        for (let index = 0; index < sourceFields.length && index < clonedFields.length; index += 1) {
          const source = sourceFields[index];
          const target = clonedFields[index];
          if ('value' in target) {
            target.value = source.value;
            if (target.tagName === 'INPUT') target.setAttribute('value', source.value);
          }
        }
        ghost.style.width = `${cardRect.width}px`;
        ghost.style.left = `${event.clientX - grabX}px`;
        ghost.style.top = `${event.clientY - grabY}px`;
        document.body.appendChild(ghost);
        dragGhostRef.current = ghost;
        const move = (moveEvent) => {
          if (typeof moveEvent.clientX !== 'number' || typeof moveEvent.clientY !== 'number') return;
          ghost.style.left = `${moveEvent.clientX - grabX}px`;
          ghost.style.top = `${moveEvent.clientY - grabY}px`;
        };
        const events = ['dragover', 'drag'];
        dragGhostMoveRef.current = { move, events };
        for (const eventName of events) document.addEventListener(eventName, move, true);
        const transparentImage = document.createElement('canvas');
        transparentImage.width = 1;
        transparentImage.height = 1;
        transparentImage.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0;';
        document.body.appendChild(transparentImage);
        try {
          event.dataTransfer.setDragImage(transparentImage, 0, 0);
        } catch {
          // The DOM ghost still follows the pointer.
        }
        window.setTimeout(() => transparentImage.remove(), 0);
      };

      useEffect(
        () => () => {
          removeDragGhost();
        },
        [],
      );

      const update = (patch) => setDraft((current) => ({ ...current, ...patch }));
      const addableStages = library.filter(
        (stage) => !draft.stages.some((entry) => entry.stageId === stage.id),
      );
      const addStage = (stageId) => {
        const stage = stageById.get(stageId);
        if (!stage) return;
        setDraft((current) => ({
          ...current,
          stages: [
            ...current.stages,
            { id: uid('stage'), stageId: stage.id, inputs: [], parameters: [], inputRefs: [] },
          ],
        }));
        setStageMenuOpen(false);
      };
      const isEarlierSource = (entries, index, source) => {
        if (!source) return false;
        if (source.kind === 'global') return true;
        const priorIndex = entries.findIndex((candidate) => candidate.id === source.stageId);
        return priorIndex >= 0 && priorIndex < index;
      };
      const sourceIsValid = (entries, index, source, globals = draft.parameters) => {
        if (!source) return false;
        if (source.kind === 'global') {
          return (globals || []).some((parameter) => parameter.key.trim() === source.name);
        }
        if (!isEarlierSource(entries, index, source)) return false;
        if (source.kind !== 'output' && source.kind !== 'parameter') return false;
        const upstream = entries.find((candidate) => candidate.id === source.stageId);
        const pool = source.kind === 'output'
          ? libraryOutputs(upstream.stageId)
          : libraryParameters(upstream.stageId);
        return pool.some((item) => item.name === source.name);
      };
      const sanitizeBindings = (entries, globals = draft.parameters) =>
        entries.map((entry, index) => {
          const stage = stageById.get(entry.stageId);
          const declaredInputs = stage?.inputs || [];
          const declaredParameters = stage?.parameters || [];
          return {
            ...entry,
            inputs: (entry.inputs || [])
              .filter((binding) => declaredInputs.some((declaration) => declaration.name === binding.name))
              .map((binding) => ({
                ...binding,
                source: sourceIsValid(entries, index, binding.source, globals) ? binding.source : null,
              })),
            parameters: (entry.parameters || [])
              .filter((binding) => declaredParameters.some((declaration) => declaration.name === binding.name))
              .map((binding) => ({
                ...binding,
                source: binding.source && sourceIsValid(entries, index, binding.source, globals) ? binding.source : null,
              })),
          };
        });
      const encodeSource = (source) => {
        if (!source) return '';
        return source.kind === 'global' ? `global::${source.name}` : `${source.kind}:${source.stageId}:${source.name}`;
      };
      const decodeSource = (value) => {
        if (!value) return null;
        const first = value.indexOf(':');
        if (first < 0) return null;
        const kind = value.slice(0, first);
        if (kind === 'global') return { kind, stageId: '', name: value.slice(value.indexOf(':', first + 1) + 1) };
        if (kind !== 'output' && kind !== 'parameter') return null;
        const second = value.indexOf(':', first + 1);
        if (second < 0) return null;
        return { kind, stageId: value.slice(first + 1, second), name: value.slice(second + 1) };
      };
      // Options are filtered by the port type: a value can always feed a string
      // sink, otherwise the types must match.
      const sourceGroups = (priorEntries, globals, targetType = 'string') => {
        const accepts = (type) => portTypesCompatible(type, targetType);
        return [
          {
            id: 'outputs',
            label: t('templates.bindingOutputs'),
            options: priorEntries.flatMap(({ entry: priorEntry, stage: priorStage }) =>
              (priorStage?.outputs || [])
                .filter((output) => accepts(output.type || 'file'))
                .map((output) => ({
                  value: `output:${priorEntry.id}:${output.name}`,
                  label: `${priorStage.name} · ${output.name} · ${portTypeLabel(t, output.type || 'file')}`,
                })),
            ),
          },
          {
            id: 'parameters',
            label: t('templates.bindingParameters'),
            options: priorEntries.flatMap(({ entry: priorEntry, stage: priorStage }) =>
              (priorStage?.parameters || [])
                .filter((parameter) => accepts(parameter.type || 'string'))
                .map((parameter) => ({
                  value: `parameter:${priorEntry.id}:${parameter.name}`,
                  label: `${priorStage.name} · ${parameter.name} · ${portTypeLabel(t, parameter.type || 'string')}`,
                })),
            ),
          },
          {
            id: 'globals',
            label: t('templates.bindingGlobals'),
            options: (globals || [])
              .filter((parameter) => parameter.key.trim() !== '')
              .filter((parameter) => accepts(parameter.type || 'string'))
              .map((parameter) => ({
                value: `global::${parameter.key.trim()}`,
                label: `${parameter.key.trim()} · ${portTypeLabel(t, parameter.type || 'string')}`,
              })),
          },
        ];
      };
      const sourceType = (source) => {
        if (!source) return null;
        if (source.kind === 'global') {
          return draft.parameters.find((parameter) => parameter.key.trim() === source.name)?.type || 'string';
        }
        const upstream = draft.stages.find((candidate) => candidate.id === source.stageId);
        const upstreamStage = upstream ? stageById.get(upstream.stageId) : null;
        if (!upstreamStage) return null;
        if (source.kind === 'output') {
          return (upstreamStage.outputs || []).find((output) => output.name === source.name)?.type || 'file';
        }
        return (upstreamStage.parameters || []).find((parameter) => parameter.name === source.name)?.type || 'string';
      };
      const removeStage = (entryId) =>
        setDraft((current) => ({
          ...current,
          stages: sanitizeBindings(current.stages.filter((entry) => entry.id !== entryId)),
        }));
      const reorderStages = (from, to) =>
        setDraft((current) => {
          if (from === to || from < 0 || to < 0 || from >= current.stages.length || to >= current.stages.length) return current;
          const stages = [...current.stages];
          const [moved] = stages.splice(from, 1);
          stages.splice(to, 0, moved);
          return { ...current, stages: sanitizeBindings(stages) };
        });
      const moveStage = (entryId, direction) =>
        setDraft((current) => {
          const stages = [...current.stages];
          const index = stages.findIndex((entry) => entry.id === entryId);
          const next = index + direction;
          if (index < 0 || next < 0 || next >= stages.length) return current;
          [stages[index], stages[next]] = [stages[next], stages[index]];
          return { ...current, stages: sanitizeBindings(stages) };
        });
      const updateBinding = (entryId, section, name, source) =>
        setDraft((current) => ({
          ...current,
          stages: current.stages.map((entry) => {
            if (entry.id !== entryId) return entry;
            const bindings = [...(entry[section] || [])];
            const index = bindings.findIndex((binding) => binding.name === name);
            const next = {
              ...(index >= 0 ? bindings[index] : { id: uid('binding') }),
              name,
              source: source || null,
            };
            if (index >= 0) bindings[index] = next;
            else bindings.push(next);
            return { ...entry, [section]: bindings };
          }),
        }));
      const addParameter = () =>
        setDraft((current) => ({ ...current, parameters: [...current.parameters, makeParameter()] }));
      const updateParameter = (parameterId, patch) =>
        setDraft((current) => {
          const parameters = current.parameters.map((parameter) =>
            parameter.id === parameterId ? { ...parameter, ...patch } : parameter,
          );
          // Renaming/removing a global invalidates bindings that pointed at it.
          return { ...current, parameters, stages: sanitizeBindings(current.stages, parameters) };
        });
      const removeParameter = (parameterId) =>
        setDraft((current) => {
          const parameters = current.parameters.filter((parameter) => parameter.id !== parameterId);
          return { ...current, parameters, stages: sanitizeBindings(current.stages, parameters) };
        });

      const submit = () => {
        const problems = [];
        if (draft.name.trim() === '') problems.push(t('templates.nameRequired'));
        if (draft.stages.length === 0) problems.push(t('templates.stageRequired'));
        const globalKeys = new Set(draft.parameters.map((parameter) => parameter.key.trim()).filter((key) => key !== ''));
        for (const [stageIndex, entry] of draft.stages.entries()) {
          const stage = stageById.get(entry.stageId);
          if (!stage) {
            problems.push(t('templates.stageMissing'));
            continue;
          }
          const priorEntries = draft.stages.slice(0, stageIndex);
          const sourceProblem = (source) => {
            if (!source) return 'missing';
            if (source.kind === 'global') return globalKeys.has(source.name) ? null : 'invalid';
            const upstream = priorEntries.find((candidate) => candidate.id === source.stageId);
            if (!upstream) return 'invalid';
            const pool = source.kind === 'output'
              ? libraryOutputs(upstream.stageId)
              : libraryParameters(upstream.stageId);
            return pool.some((item) => item.name === source.name) ? null : 'invalid';
          };
          const typeProblem = (source, declaration) => {
            if (!source) return null;
            const from = sourceType(source);
            if (from === null) return null;
            return portTypesCompatible(from, declaration.type || 'string')
              ? null
              : { expected: declaration.type || 'string', actual: from };
          };
          for (const declaration of stage.inputs || []) {
            const binding = (entry.inputs || []).find((candidate) => candidate.name === declaration.name);
            const problem = sourceProblem(binding?.source);
            const requiresBinding = declaration.required !== false;
            if (problem === 'missing') {
              if (requiresBinding) problems.push(t('templates.bindingRequired', { name: declaration.name }));
            } else if (problem === 'invalid') {
              problems.push(t('templates.bindingInvalid', { name: declaration.name }));
            } else if (binding?.source) {
              const mismatch = typeProblem(binding.source, declaration);
              if (mismatch) {
                problems.push(
                  t('templates.bindingTypeMismatch', {
                    name: declaration.name,
                    expected: portTypeLabel(t, mismatch.expected),
                    actual: portTypeLabel(t, mismatch.actual),
                  }),
                );
              }
            }
          }
          for (const declaration of stage.parameters || []) {
            const binding = (entry.parameters || []).find((candidate) => candidate.name === declaration.name);
            if (!binding?.source) continue;
            if (sourceProblem(binding.source)) {
              problems.push(t('templates.bindingInvalid', { name: declaration.name }));
              continue;
            }
            const mismatch = typeProblem(binding.source, declaration);
            if (mismatch) {
              problems.push(
                t('templates.bindingTypeMismatch', {
                  name: declaration.name,
                  expected: portTypeLabel(t, mismatch.expected),
                  actual: portTypeLabel(t, mismatch.actual),
                }),
              );
            }
          }
        }
        const keys = new Set();
        for (const parameter of draft.parameters) {
          const key = parameter.key.trim();
          if (key === '') problems.push(t('templates.parameterKeyRequired'));
          else if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) problems.push(t('templates.parameterKeyInvalid'));
          else if (keys.has(key)) problems.push(t('templates.parameterKeyDuplicate'));
          keys.add(key);
          if (key !== '' && !portDefaultMatches(parameter.type || 'string', parameter.defaultValue)) {
            problems.push(
              t('stages.defaultInvalid', { name: key, type: portTypeLabel(t, parameter.type || 'string') }),
            );
          }
        }
        if (problems.length > 0) {
          setError([...new Set(problems)].join(' '));
          return;
        }
        const now = Date.now();
        const sanitized = sanitizeBindings(draft.stages);
        onSave({
          ...draft,
          id: initial?.id || uid('template'),
          name: draft.name.trim(),
          description: draft.description.trim(),
          createdAt: initial?.createdAt || now,
          updatedAt: now,
          parameters: draft.parameters.map((parameter) => ({
            ...parameter,
            key: parameter.key.trim(),
            type: parameter.type || 'string',
            defaultValue: parameter.defaultValue,
            description: parameter.description.trim(),
          })),
          stages: sanitized
            .filter((entry) => stageById.has(entry.stageId))
            .map((entry) => {
              const stage = stageById.get(entry.stageId);
              const bindingsFor = (section, declarations) =>
                (declarations || []).map((declaration) => {
                  const binding = (entry[section] || []).find((candidate) => candidate.name === declaration.name);
                  return {
                    id: binding?.id || uid('binding'),
                    name: declaration.name,
                    source: binding?.source || null,
                  };
                });
              return {
                id: entry.id,
                stageId: entry.stageId,
                inputs: bindingsFor('inputs', stage.inputs),
                parameters: bindingsFor('parameters', stage.parameters),
                inputRefs: (entry.inputRefs || []).map((reference) => ({
                  ...reference,
                  key: reference.key.trim(),
                })),
              };
            }),
        });
      };

      return h(
        Modal,
        {
          title: initial ? t('templates.editTitle') : t('templates.newTitle'),
          subtitle: t('templates.stagesHint'),
          onClose,
          t,
          width: 'min(900px, calc(100vw - 24px))',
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
            h(Field, { label: t('templates.name'), required: true, className: 'th-span-2' }, h('input', {
              className: 'th-input',
              value: draft.name,
              autoFocus: true,
              placeholder: t('templates.namePlaceholder'),
              onChange: (event) => update({ name: event.target.value }),
            })),
            h(Field, { label: t('templates.description'), className: 'th-span-2' }, h('textarea', {
              className: 'th-textarea',
              rows: 2,
              value: draft.description,
              placeholder: t('templates.descriptionPlaceholder'),
              onChange: (event) => update({ description: event.target.value }),
            })),
            h(Field, {
              label: t('templates.dataset'),
              hint: t('templates.datasetHint'),
              className: 'th-span-2',
            }, h(
              'select',
              {
                className: 'th-select',
                value: draft.datasetId || '',
                onChange: (event) => update({ datasetId: event.target.value }),
              },
              h('option', { value: '' }, t('templates.noDataset')),
              draft.datasetId && !(datasets || []).some((item) => item.id === draft.datasetId)
                ? h('option', { value: draft.datasetId }, t('templates.datasetMissing'))
                : null,
              (datasets || []).map((dataset) => h(
                'option',
                { key: dataset.id, value: dataset.id },
                `${dataset.name} · ${t('common.rows', { n: dataset.rowCount })}`,
              )),
            )),
          ),
          h(
            'div',
            { className: 'th-section-head' },
            h('div', null, h('h3', null, t('templates.parameters')), h('p', null, t('templates.parametersHint'))),
            h(Button, { size: 'sm', variant: 'ghost', icon: 'plus', onClick: addParameter }, t('templates.addParameter')),
          ),
          draft.parameters.length === 0
            ? h('div', { className: 'th-param-empty' }, t('templates.noParameters'))
            : h(
                'div',
                { className: 'th-param-list' },
                h(
                  'div',
                  { className: 'th-param-labels' },
                  h('span', null, t('templates.parameterKey')),
                  h('span', null, t('stages.type')),
                  h('span', null, t('templates.parameterDefault')),
                  h('span', null, t('templates.parameterDescription')),
                  h('span', null, ''),
                ),
                draft.parameters.map((parameter) =>
                  h(
                    'div',
                    { key: parameter.id, className: 'th-param-row' },
                    h('input', {
                      className: 'th-input th-mono',
                      value: parameter.key,
                      placeholder: t('templates.parameterKeyPlaceholder'),
                      'aria-label': t('templates.parameterKey'),
                      onChange: (event) => updateParameter(parameter.id, { key: event.target.value }),
                    }),
                    h(
                      'select',
                      {
                        className: 'th-select th-port-type',
                        value: parameter.type || 'string',
                        'aria-label': `${parameter.key || t('templates.parameterKey')} · ${t('stages.type')}`,
                        onChange: (event) => updateParameter(parameter.id, { type: event.target.value }),
                      },
                      PORT_PARAMETER_TYPES.map((type) => h('option', { key: type, value: type }, portTypeLabel(t, type))),
                    ),
                    h('input', {
                      className: 'th-input th-mono',
                      value: parameter.defaultValue,
                      placeholder: t('templates.parameterDefaultPlaceholder'),
                      'aria-label': t('templates.parameterDefault'),
                      onChange: (event) => updateParameter(parameter.id, { defaultValue: event.target.value }),
                    }),
                    h('input', {
                      className: 'th-input',
                      value: parameter.description,
                      placeholder: t('templates.parameterDescriptionPlaceholder'),
                      'aria-label': t('templates.parameterDescription'),
                      onChange: (event) => updateParameter(parameter.id, { description: event.target.value }),
                    }),
                    h(IconButton, {
                      icon: 'trash',
                      label: t('common.delete'),
                      onClick: () => removeParameter(parameter.id),
                      className: 'th-danger-hover',
                    }),
                  ),
                ),
              ),
          h(
            'div',
            { className: 'th-section-head' },
            h(
              'div',
              null,
              h('h3', null, t('templates.pipeline')),
              h('p', null, t('templates.stagesHint')),
              h('p', { className: 'th-section-subhint' }, t('templates.stageRefHint')),
            ),
          ),
          draft.stages.length === 0
            ? h(
                'div',
                { className: 'th-param-empty' },
                library.length === 0 ? t('templates.stageLibraryEmpty') : t('templates.noStagesHint'),
              )
            : h(
                'ol',
                { className: 'th-stagebuilder' },
                draft.stages.map((entry, index) => {
                  const stage = stageById.get(entry.stageId);
                  const outputs = stage?.outputs || [];
                  const priorEntries = draft.stages.slice(0, index).map((candidate) => ({
                    entry: candidate,
                    stage: stageById.get(candidate.stageId),
                  }));
                  return h(
                    'li',
                    {
                      key: entry.id,
                      className: cx(
                        'th-stagebuilder-item',
                        dragIndex === index && 'is-dragging',
                        dragOverIndex === index && dragIndex !== null && dragIndex !== index && 'is-drag-over',
                      ),
                      onDragOver: (event) => {
                        if (dragIndexRef.current === null) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                        if (dragOverIndex !== index) setDragOverIndex(index);
                      },
                      onDragLeave: () => {
                        if (dragOverIndex === index) setDragOverIndex(null);
                      },
                      onDrop: (event) => {
                        event.preventDefault();
                        const from = dragIndexRef.current;
                        dragIndexRef.current = null;
                        setDragIndex(null);
                        setDragOverIndex(null);
                        removeDragGhost();
                        if (from !== null) reorderStages(from, index);
                      },
                    },
                    h('span', { className: 'th-stagebuilder-index' }, String(index + 1).padStart(2, '0')),
                    h(
                      'div',
                      { className: 'th-stagebuilder-card' },
                      h(
                        'div',
                        { className: 'th-stagebuilder-top' },
                        h(
                          'div',
                          { className: 'th-stage-ref' },
                          h('strong', { className: 'th-stage-ref-name' }, stage ? stage.name : t('templates.stageMissing')),
                          stage?.description ? h('span', { className: 'th-stage-ref-desc' }, stage.description) : null,
                          h(
                            'code',
                            { className: 'th-stage-ref-command' },
                            stage ? stage.command : '—',
                          ),
                        ),
                        h(
                          'div',
                          { className: 'th-stagebuilder-tools' },
                          h(
                            'span',
                            {
                              className: 'th-drag-handle',
                              draggable: true,
                              role: 'button',
                              tabIndex: -1,
                              title: t('templates.dragHandle'),
                              'aria-label': t('templates.dragHandle'),
                              onDragStart: (event) => {
                                dragIndexRef.current = index;
                                setDragIndex(index);
                                setDragOverIndex(index);
                                showDragGhost(event);
                                event.dataTransfer.effectAllowed = 'move';
                                try {
                                  event.dataTransfer.setData('text/plain', String(index));
                                } catch {
                                  // Some browsers do not expose a writable drag store.
                                }
                              },
                              onDragEnd: () => {
                                dragIndexRef.current = null;
                                setDragIndex(null);
                                setDragOverIndex(null);
                                removeDragGhost();
                              },
                            },
                            h(Icon, { name: 'grip', size: 15 }),
                          ),
                          h(IconButton, { icon: 'arrow-up', label: t('templates.moveUp'), onClick: () => moveStage(entry.id, -1), disabled: index === 0 }),
                          h(IconButton, { icon: 'arrow-down', label: t('templates.moveDown'), onClick: () => moveStage(entry.id, 1), disabled: index === draft.stages.length - 1 }),
                          h(IconButton, { icon: 'trash', label: t('templates.removeStage'), onClick: () => removeStage(entry.id), className: 'th-danger-hover' }),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'th-stage-io' },
                        h(
                          'div',
                          { className: 'th-stage-io-head' },
                          h(Icon, { name: 'folder', size: 13 }),
                          h('strong', null, t('stages.outputs')),
                        ),
                        outputs.length === 0
                          ? h('span', { className: 'th-input-source-empty' }, t('stages.noOutputs'))
                          : h(
                              'div',
                              { className: 'th-stage-output-chips' },
                              outputs.map((output) =>
                                h(
                                  'span',
                                  { key: output.id || output.name, className: 'th-stage-output-chip' },
                                  `${output.name} · ${output.file}`,
                                ),
                              ),
                            ),
                      ),
                      h(
                        'div',
                        { className: 'th-stage-io' },
                        h(
                          'div',
                          { className: 'th-stage-io-head' },
                          h(Icon, { name: 'external', size: 13 }),
                          h('strong', null, t('templates.bindings')),
                          h('span', null, t('templates.bindingsHint')),
                        ),
                        (stage?.inputs || []).length === 0 && (stage?.parameters || []).length === 0
                          ? h(
                              'span',
                              { className: 'th-input-source-empty' },
                              `${t('templates.bindingNoInputs')} · ${t('templates.bindingNoParameters')}`,
                            )
                          : null,
                        (stage?.inputs || []).length > 0
                          ? h(
                              'div',
                              { className: 'th-binding-list' },
                              h(
                                'div',
                                { className: 'th-binding-labels' },
                                h('span', null, t('templates.bindingInput')),
                                h('span', null, t('templates.bindingSource')),
                                h('span', null, ''),
                              ),
                              (stage.inputs || []).map((declaration) => {
                                const binding = (entry.inputs || []).find((candidate) => candidate.name === declaration.name);
                                const targetType = declaration.type || 'string';
                                const groups = sourceGroups(priorEntries, draft.parameters, targetType);
                                const hasOptions = groups.some((group) => group.options.length > 0);
                                const actualType = sourceType(binding?.source);
                                const mismatch = binding?.source && actualType
                                  ? !portTypesCompatible(actualType, targetType)
                                  : false;
                                const required = declaration.required !== false;
                                return h(
                                  'div',
                                  {
                                    key: declaration.name,
                                    className: cx(
                                      'th-binding-row',
                                      (required && !binding?.source)
                                        || (binding?.source && !sourceIsValid(draft.stages, index, binding.source))
                                        || mismatch
                                        ? 'is-invalid'
                                        : null,
                                    ),
                                  },
                                  h(
                                    'span',
                                    { className: 'th-binding-name' },
                                    h('code', null, declaration.name),
                                    h('em', { className: 'th-port-type-badge' }, portTypeLabel(t, targetType)),
                                    required ? null : h('em', { className: 'th-port-optional', title: t('templates.bindingOptionalHint') }, t('stages.optional')),
                                  ),
                                  h(
                                    'select',
                                    {
                                      className: 'th-select',
                                      value: encodeSource(binding?.source),
                                      'aria-label': `${declaration.name} · ${t('templates.bindingSource')}`,
                                      onChange: (event) =>
                                        updateBinding(entry.id, 'inputs', declaration.name, decodeSource(event.target.value)),
                                    },
                                    h(
                                      'option',
                                      { value: '' },
                                      hasOptions ? t('templates.bindingUnbound') : t('templates.bindingNoSources'),
                                    ),
                                    groups.map((group) =>
                                      group.options.length === 0
                                        ? null
                                        : h(
                                            'optgroup',
                                            { key: group.id, label: group.label },
                                            group.options.map((option) =>
                                              h('option', { key: option.value, value: option.value }, option.label),
                                            ),
                                          ),
                                    ),
                                  ),
                                  h(
                                    'span',
                                    { className: cx('th-binding-default', mismatch && 'is-error') },
                                    mismatch
                                      ? t('templates.bindingTypeMismatch', {
                                          name: declaration.name,
                                          expected: portTypeLabel(t, targetType),
                                          actual: portTypeLabel(t, actualType),
                                        })
                                      : declaration.description || '',
                                  ),
                                );
                              }),
                            )
                          : null,
                        (stage?.parameters || []).length > 0
                          ? h(
                              'div',
                              { className: 'th-binding-list' },
                              h(
                                'div',
                                { className: 'th-binding-labels' },
                                h('span', null, t('templates.bindingParameter')),
                                h('span', null, t('templates.bindingSource')),
                                h('span', null, ''),
                              ),
                              (stage.parameters || []).map((declaration) => {
                                const binding = (entry.parameters || []).find((candidate) => candidate.name === declaration.name);
                                const targetType = declaration.type || 'string';
                                const groups = sourceGroups(priorEntries, draft.parameters, targetType);
                                const actualType = sourceType(binding?.source);
                                const mismatch = binding?.source && actualType
                                  ? !portTypesCompatible(actualType, targetType)
                                  : false;
                                return h(
                                  'div',
                                  {
                                    key: declaration.name,
                                    className: cx(
                                      'th-binding-row',
                                      (binding?.source && !sourceIsValid(draft.stages, index, binding.source)) || mismatch ? 'is-invalid' : null,
                                    ),
                                  },
                                  h(
                                    'span',
                                    { className: 'th-binding-name' },
                                    h('code', null, declaration.name),
                                    h('em', { className: 'th-port-type-badge' }, portTypeLabel(t, targetType)),
                                  ),
                                  h(
                                    'select',
                                    {
                                      className: 'th-select',
                                      value: encodeSource(binding?.source),
                                      'aria-label': `${declaration.name} · ${t('templates.bindingSource')}`,
                                      onChange: (event) =>
                                        updateBinding(entry.id, 'parameters', declaration.name, decodeSource(event.target.value)),
                                    },
                                    h(
                                      'option',
                                      { value: '' },
                                      t('templates.bindingUseDefault', { value: declaration.defaultValue || '""' }),
                                    ),
                                    groups.map((group) =>
                                      group.options.length === 0
                                        ? null
                                        : h(
                                            'optgroup',
                                            { key: group.id, label: group.label },
                                            group.options.map((option) =>
                                              h('option', { key: option.value, value: option.value }, option.label),
                                            ),
                                          ),
                                    ),
                                  ),
                                  h(
                                    'span',
                                    { className: cx('th-binding-default', mismatch && 'is-error') },
                                    mismatch
                                      ? t('templates.bindingTypeMismatch', {
                                          name: declaration.name,
                                          expected: portTypeLabel(t, targetType),
                                          actual: portTypeLabel(t, actualType),
                                        })
                                      : declaration.description || '',
                                  ),
                                );
                              }),
                            )
                          : null,
                      ),
                    ),
                  );
                }),
              ),
          h(
            'div',
            { className: 'th-pipeline-add' },
            h(
              Button,
              {
                variant: 'secondary',
                icon: 'plus',
                disabled: addableStages.length === 0,
                onClick: () => setStageMenuOpen((open) => !open),
                'aria-expanded': stageMenuOpen,
              },
              t('templates.addStage'),
            ),
            stageMenuOpen
              ? h(
                  'div',
                  { className: 'th-stage-menu', role: 'menu' },
                  addableStages.length === 0
                    ? h(
                        'div',
                        { className: 'th-stage-menu-empty' },
                        library.length === 0 ? t('templates.stageLibraryEmpty') : t('templates.noMoreStages'),
                      )
                    : addableStages.map((stage) =>
                        h(
                          'button',
                          {
                            key: stage.id,
                            type: 'button',
                            role: 'menuitem',
                            className: 'th-stage-menu-item',
                            onClick: () => addStage(stage.id),
                          },
                          h('strong', null, stage.name),
                          h('span', null, stage.command),
                        ),
                      ),
                )
              : null,
          ),
        ),
      );
    }

    function TemplatePreview({ template, stages, datasets, usageCount, t, onClose, onEdit, onOpenFolder }) {
      const dataset = (datasets || []).find((item) => item.id === template.datasetId) ?? null;
      return h(
        Modal,
        {
          title: template.name,
          subtitle: template.description || t('templates.previewTitle'),
          onClose,
          t,
          width: 'min(880px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'close', variant: 'ghost', onClick: onClose }, t('common.close')),
            h(Button, { key: 'folder', variant: 'secondary', icon: 'folder', onClick: () => onOpenFolder(template.id) }, t('templates.openFolder')),
            h(Button, { key: 'edit', variant: 'primary', icon: 'edit', onClick: onEdit }, t('common.edit')),
          ],
        },
        h(
          'div',
          { className: 'th-template-preview' },
          h(
            'div',
            { className: 'th-preview-stats' },
            h('span', { className: 'th-format-pill' }, t('templates.stageCount', { n: template.stages.length })),
            h('span', null, `${t('templates.dataset')} · ${dataset ? dataset.name : (template.datasetId ? t('templates.datasetMissing') : t('templates.noDataset'))}`),
            h('span', null, t('templates.previewUsage', { n: usageCount })),
            h('span', null, `${t('common.updated')} ${formatDate(template.updatedAt)}`),
          ),
          template.parameters?.length
            ? h(
                'div',
                { className: 'th-template-parameters' },
                h(
                  'div',
                  { className: 'th-section-head th-section-head-tight' },
                  h('div', null, h('h3', null, t('templates.parameters')), h('p', null, t('templates.parametersHint'))),
                ),
                h(
                  'div',
                  { className: 'th-param-list th-preview-params' },
                  h(
                    'div',
                    { className: 'th-param-labels' },
                    h('span', null, t('templates.parameterKey')),
                    h('span', null, t('stages.type')),
                    h('span', null, t('templates.parameterDefault')),
                    h('span', null, t('templates.parameterDescription')),
                  ),
                  template.parameters.map((parameter) =>
                    h(
                      'div',
                      { key: parameter.id || parameter.key, className: 'th-param-row' },
                      h('code', { className: 'th-param-key' }, `{{${parameter.key}}}`),
                      h('em', { className: 'th-port-type-badge' }, portTypeLabel(t, parameter.type || 'string')),
                      h('code', { className: 'th-param-default' }, parameter.defaultValue || '—'),
                      h('span', { className: 'th-param-description' }, parameter.description || '—'),
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'th-section-head th-section-head-tight' },
            h('div', null, h('h3', null, t('templates.previewStages')), h('p', null, t('templates.orderLabel'))),
          ),
          template.stages.length === 0
            ? h('div', { className: 'th-preview-empty' }, t('templates.noStages'))
            : h(
                'ol',
                { className: 'th-preview-stage-list' },
                template.stages.map((entry, index) => {
                  const stage = (stages || []).find((candidate) => candidate.id === entry.stageId);
                  return h(
                    'li',
                    { key: entry.id, className: 'th-preview-stage' },
                    h('span', { className: 'th-preview-stage-index' }, String(index + 1).padStart(2, '0')),
                    h(
                      'div',
                      { className: 'th-preview-stage-body' },
                      h(
                        'div',
                        { className: 'th-preview-stage-title' },
                        h('strong', null, stage ? stage.name : t('templates.stageMissing')),
                        stage?.description ? h('span', null, stage.description) : null,
                      ),
                      h('div', { className: 'th-preview-command' }, h(Icon, { name: 'terminal', size: 13 }), h('code', null, stage?.command || '—')),
                      (stage?.outputs || []).length > 0
                        ? h(
                            'div',
                            { className: 'th-preview-args' },
                            h('span', null, t('templates.previewOutputs')),
                            (stage.outputs || []).map((output) =>
                              h('code', { key: output.id || output.name }, `${output.name} = ${output.file}`),
                            ),
                          )
                        : null,
                      (() => {
                        const describeSource = (source) => {
                          if (!source) return null;
                          if (source.kind === 'global') return `${t('templates.bindingGlobals')} · ${source.name}`;
                          const upstream = template.stages.find((candidate) => candidate.id === source.stageId);
                          if (!upstream) return null;
                          const upstreamStage = (stages || []).find((candidate) => candidate.id === upstream.stageId);
                          const kindLabel = source.kind === 'output' ? t('templates.bindingOutputs') : t('templates.bindingParameters');
                          return `${kindLabel} · ${upstreamStage?.name || t('templates.stageMissing')}.${source.name}`;
                        };
                        const lines = [
                          ...(entry.inputs || []).map((binding) => {
                            const described = describeSource(binding.source);
                            return described ? `${binding.name} ← ${described}` : null;
                          }),
                          ...(entry.parameters || []).map((binding) => {
                            const described = describeSource(binding.source);
                            if (described) return `${binding.name} ← ${described}`;
                            return `${binding.name} ← ${t('templates.bindingDefaultValue', { value: binding.defaultValue || '""' })}`;
                          }),
                          ...(entry.inputRefs || []).map((reference) => {
                            const upstream = template.stages.find((candidate) => candidate.id === reference.stageId);
                            if (!upstream) return null;
                            const upstreamStage = (stages || []).find((candidate) => candidate.id === upstream.stageId);
                            return `${reference.key || '?'} = ${upstreamStage?.name || t('templates.stageMissing')}.${reference.outputName}`;
                          }),
                        ].filter(Boolean);
                        if (lines.length === 0) return null;
                        return h(
                          'div',
                          { className: 'th-preview-args' },
                          h('span', null, t('templates.bindings')),
                          lines.map((line) => h('code', { key: line }, line)),
                        );
                      })(),
                    ),
                  );
                }),
              ),
        ),
      );
    }
