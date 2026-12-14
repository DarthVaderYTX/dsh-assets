    function StageEditor({ initial, stages, t, saving, onClose, onSave }) {
      const [draft, setDraft] = useState(() =>
        initial
          ? {
              id: initial.id,
              name: initial.name,
              description: initial.description || '',
              command: initial.command || '',
              timeoutSec: initial.timeoutSec || 0,
              assetKind: initial.assetKind || '',
              assetName: initial.assetName || '',
              assetFileCount: initial.assetFileCount || 0,
              assetSize: initial.assetSize || 0,
              inputs: (initial.inputs || []).map((input) => ({
                id: input.id,
                name: input.name,
                type: input.type || 'string',
                required: input.required !== false,
                description: input.description || '',
              })),
              parameters: (initial.parameters || []).map((parameter) => ({
                id: parameter.id,
                name: parameter.name,
                type: parameter.type || 'string',
                defaultValue: parameter.defaultValue || '',
                description: parameter.description || '',
              })),
              outputs: (initial.outputs || []).map((output) => ({
                id: output.id,
                name: output.name,
                type: output.type || 'file',
                file: output.file || '',
              })),
            }
          : {
              id: uid('stage'),
              name: '',
              description: '',
              command: '',
              timeoutSec: 0,
              assetKind: '',
              assetName: '',
              assetFileCount: 0,
              assetSize: 0,
              inputs: [],
              parameters: [],
              outputs: [],
            },
      );
      const [error, setError] = useState('');
      const [assetBusy, setAssetBusy] = useState(false);
      const [assetError, setAssetError] = useState('');
      const fileInputRef = useRef(null);
      const folderInputRef = useRef(null);

      const uploadAsset = async (kind, fileList) => {
        const files = Array.from(fileList || []);
        if (files.length === 0) return;
        setAssetBusy(true);
        setAssetError('');
        try {
          if (kind === 'file' && files.length > 1) throw new Error(t('stages.assetSingleFile'));
          if (files.length > 1000) throw new Error(t('stages.assetTooMany'));
          const payloadFiles = [];
          let total = 0;
          let name = '';
          for (const file of files) {
            const data = await fileToBase64(file);
            total += file.size;
            if (total > 64 * 1024 * 1024) throw new Error(t('stages.assetTooLarge'));
            const relativePath = String(file.webkitRelativePath || '');
            const relative = kind === 'directory'
              ? relativePath.split('/').slice(1).join('/') || file.name
              : file.name;
            if (name === '') name = kind === 'directory' ? (relativePath.split('/')[0] || 'folder') : file.name;
            payloadFiles.push({ path: relative, data });
          }
          const response = await fetch(`${API_BASE}/stage-assets`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ stageId: draft.id, kind, name, files: payloadFiles }),
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
          setDraft((current) => ({
            ...current,
            assetKind: payload.assetKind,
            assetName: payload.assetName,
            assetFileCount: payload.assetFileCount,
            assetSize: payload.assetSize,
          }));
        } catch (uploadError) {
          setAssetError(
            t('stages.assetUploadFailed', {
              message: uploadError instanceof Error ? uploadError.message : String(uploadError),
            }),
          );
        } finally {
          setAssetBusy(false);
        }
      };
      const clearAsset = () =>
        setDraft((current) => ({
          ...current,
          assetKind: '',
          assetName: '',
          assetFileCount: 0,
          assetSize: 0,
        }));

      const update = (patch) => setDraft((current) => ({ ...current, ...patch }));
      const addInput = () =>
        setDraft((current) => ({
          ...current,
          inputs: [
            ...current.inputs,
            { id: uid('input'), name: '', type: 'string', required: true, description: '' },
          ],
        }));
      const updateInput = (inputId, patch) =>
        setDraft((current) => ({
          ...current,
          inputs: current.inputs.map((input) => (input.id === inputId ? { ...input, ...patch } : input)),
        }));
      const removeInput = (inputId) =>
        setDraft((current) => ({ ...current, inputs: current.inputs.filter((input) => input.id !== inputId) }));
      const addOutput = () =>
        setDraft((current) => ({
          ...current,
          outputs: [...current.outputs, { id: uid('output'), file: '', name: '', type: 'file' }],
        }));
      const updateOutput = (outputId, patch) =>
        setDraft((current) => ({
          ...current,
          outputs: current.outputs.map((output) => (output.id === outputId ? { ...output, ...patch } : output)),
        }));
      const removeOutput = (outputId) =>
        setDraft((current) => ({ ...current, outputs: current.outputs.filter((output) => output.id !== outputId) }));
      const addParameter = () =>
        setDraft((current) => ({
          ...current,
          parameters: [
            ...current.parameters,
            { id: uid('parameter'), name: '', type: 'string', defaultValue: '', description: '' },
          ],
        }));
      const updateParameter = (parameterId, patch) =>
        setDraft((current) => ({
          ...current,
          parameters: current.parameters.map((parameter) =>
            parameter.id === parameterId ? { ...parameter, ...patch } : parameter,
          ),
        }));
      const removeParameter = (parameterId) =>
        setDraft((current) => ({
          ...current,
          parameters: current.parameters.filter((parameter) => parameter.id !== parameterId),
        }));

      const submit = () => {
        // An upload still in flight would leave the saved stage without its submission.
        if (assetBusy) return;
        const problems = [];
        const name = draft.name.trim();
        if (name === '') {
          problems.push(t('stages.nameRequired'));
        } else if ((stages || []).some((stage) => stage.id !== initial?.id && stage.name.trim() === name)) {
          problems.push(t('stages.nameDuplicate'));
        }
        if (draft.command.trim() === '') problems.push(t('stages.commandRequired'));
        if (!Number.isInteger(Number(draft.timeoutSec)) || Number(draft.timeoutSec) < 0) {
          problems.push(t('stages.timeoutInvalid'));
        }

        // Inputs, outputs and parameters share the @@name@@ namespace, so names
        // must be unique across all three and must not shadow a builtin.
        const declared = new Set();
        const claimName = (rawName, requiredMessage, invalidMessage) => {
          const value = rawName.trim();
          if (value === '') {
            problems.push(requiredMessage);
            return false;
          }
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
            problems.push(invalidMessage);
            return false;
          }
          if (STAGE_BUILTIN_NAMES.includes(value)) {
            problems.push(t('stages.builtinNameConflict', { name: value }));
            return false;
          }
          if (declared.has(value)) {
            problems.push(t('stages.nameConflict'));
            return false;
          }
          declared.add(value);
          return true;
        };
        for (const input of draft.inputs) {
          claimName(input.name, t('stages.inputNameRequired'), t('stages.inputNameInvalid'));
        }
        for (const output of draft.outputs) {
          const file = output.file.trim();
          claimName(output.name, t('stages.outputNameRequired'), t('stages.outputNameInvalid'));
          if (file === '') problems.push(t('stages.outputFileRequired'));
          if (
            file !== '' &&
            (/^(?:[A-Za-z]:[\\/]|[\\/])/.test(file) || /(^|[\\/])\.\.([\\/]|$)/.test(file))
          ) {
            problems.push(t('templates.outputFileInvalid'));
          }
        }
        for (const parameter of draft.parameters) {
          if (claimName(parameter.name, t('stages.parameterNameRequired'), t('stages.parameterNameInvalid'))) {
            if (!portDefaultMatches(parameter.type, parameter.defaultValue)) {
              problems.push(t('stages.defaultInvalid', { name: parameter.name.trim(), type: portTypeLabel(t, parameter.type) }));
            }
          }
        }

        // Every @@name@@ in the command must be declared (or be a builtin), and
        // the placeholder syntax itself has to be well formed.
        problems.push(...commandTemplateProblems(draft.command, declared, t));

        if (problems.length > 0) {
          setError([...new Set(problems)].join(' '));
          return;
        }
        const now = Date.now();
        onSave({
          id: draft.id || initial?.id || uid('stage'),
          name,
          description: draft.description.trim(),
          command: draft.command.trim(),
          timeoutSec: Number(draft.timeoutSec) || 0,
          assetKind: draft.assetKind || '',
          assetName: draft.assetKind ? draft.assetName || '' : '',
          assetFileCount: draft.assetKind ? Number(draft.assetFileCount) || 0 : 0,
          assetSize: draft.assetKind ? Number(draft.assetSize) || 0 : 0,
          inputs: draft.inputs.map((input) => ({
            id: input.id,
            name: input.name.trim(),
            type: input.type,
            required: input.required !== false,
            description: (input.description || '').trim(),
          })),
          outputs: draft.outputs.map((output) => ({
            id: output.id,
            name: output.name.trim(),
            type: output.type,
            file: output.file.trim(),
          })),
          parameters: draft.parameters.map((parameter) => ({
            id: parameter.id,
            name: parameter.name.trim(),
            type: parameter.type,
            defaultValue: parameter.defaultValue || '',
            description: (parameter.description || '').trim(),
          })),
          createdAt: initial?.createdAt || now,
          updatedAt: now,
        });
      };

      const typeSelect = (value, allowed, onChange, label) =>
        h(
          'select',
          { className: 'th-select th-port-type', value, 'aria-label': label, onChange: (event) => onChange(event.target.value) },
          allowed.map((type) => h('option', { key: type, value: type }, portTypeLabel(t, type))),
        );

      return h(
        Modal,
        {
          title: initial ? t('stages.editTitle') : t('stages.newTitle'),
          subtitle: t('stages.subtitle'),
          onClose,
          t,
          width: 'min(900px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'cancel', variant: 'ghost', onClick: onClose, disabled: saving }, t('common.cancel')),
            h(Button, { key: 'save', variant: 'primary', icon: 'save', onClick: submit, disabled: saving || assetBusy }, saving ? t('common.saving') : t('common.save')),
          ],
        },
        h(
          'div',
          { className: 'th-form' },
          error ? h('div', { className: 'th-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 16 }), h('span', null, error)) : null,
          h(
            'div',
            { className: 'th-form-grid' },
            h(Field, { label: t('stages.name'), required: true, className: 'th-span-2' }, h('input', {
              className: 'th-input',
              value: draft.name,
              autoFocus: true,
              placeholder: t('stages.namePlaceholder'),
              onChange: (event) => update({ name: event.target.value }),
            })),
            h(Field, { label: t('stages.description'), className: 'th-span-2' }, h('input', {
              className: 'th-input',
              value: draft.description,
              placeholder: t('stages.descriptionPlaceholder'),
              onChange: (event) => update({ description: event.target.value }),
            })),
          ),
          h(
            'div',
            { className: 'th-stage-io' },
            h(
              'div',
              { className: 'th-stage-io-head' },
              h(Icon, { name: 'external', size: 13 }),
              h('strong', null, t('stages.inputs')),
              h('span', null, t('stages.inputsHint')),
              h(Button, { size: 'sm', variant: 'ghost', icon: 'plus', onClick: addInput }, t('stages.addInput')),
            ),
            draft.inputs.length === 0
              ? h('span', { className: 'th-input-source-empty' }, t('stages.noInputs'))
              : h(
                  'div',
                  { className: 'th-port-list' },
                  h(
                    'div',
                    { className: 'th-port-labels is-input' },
                    h('span', null, t('stages.inputName')),
                    h('span', null, t('stages.type')),
                    h('span', null, t('stages.required')),
                    h('span', null, t('templates.parameterDescription')),
                    h('span', null, ''),
                  ),
                  draft.inputs.map((input) =>
                    h(
                      'div',
                      { key: input.id, className: 'th-port-row is-input' },
                      h('input', {
                        className: 'th-input th-mono',
                        value: input.name,
                        placeholder: t('stages.inputNamePlaceholder'),
                        'aria-label': t('stages.inputName'),
                        onChange: (event) => updateInput(input.id, { name: event.target.value }),
                      }),
                      typeSelect(
                        input.type,
                        PORT_VALUE_TYPES,
                        (type) => updateInput(input.id, { type }),
                        `${input.name || t('stages.inputName')} · ${t('stages.type')}`,
                      ),
                      h(
                        'label',
                        { className: 'th-port-required', title: t('stages.requiredHint') },
                        h('input', {
                          type: 'checkbox',
                          checked: input.required !== false,
                          'aria-label': t('stages.required'),
                          onChange: (event) => updateInput(input.id, { required: event.target.checked }),
                        }),
                      ),
                      h('input', {
                        className: 'th-input',
                        value: input.description || '',
                        placeholder: t('stages.parameterDescriptionPlaceholder'),
                        'aria-label': t('templates.parameterDescription'),
                        onChange: (event) => updateInput(input.id, { description: event.target.value }),
                      }),
                      h(IconButton, {
                        icon: 'trash',
                        label: t('common.delete'),
                        onClick: () => removeInput(input.id),
                        className: 'th-danger-hover',
                      }),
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
              h(Icon, { name: 'folder', size: 13 }),
              h('strong', null, t('stages.outputs')),
              h('span', null, t('stages.outputsHint')),
              h(Button, { size: 'sm', variant: 'ghost', icon: 'plus', onClick: addOutput }, t('stages.addOutput')),
            ),
            draft.outputs.length === 0
              ? h('span', { className: 'th-input-source-empty' }, t('stages.noOutputs'))
              : h(
                  'div',
                  { className: 'th-output-map-list' },
                  h(
                    'div',
                    { className: 'th-output-map-labels is-output' },
                    h('span', null, t('templates.outputFile')),
                    h('span', null, t('templates.outputName')),
                    h('span', null, t('stages.type')),
                    h('span', null, ''),
                  ),
                  draft.outputs.map((output) =>
                    h(
                      'div',
                      { key: output.id, className: 'th-output-map-row is-output' },
                      h('input', {
                        className: 'th-input th-mono',
                        value: output.file,
                        placeholder: t('templates.outputFilePlaceholder'),
                        'aria-label': t('templates.outputFile'),
                        onChange: (event) => updateOutput(output.id, { file: event.target.value }),
                      }),
                      h('input', {
                        className: 'th-input th-mono',
                        value: output.name,
                        placeholder: t('templates.outputNamePlaceholder'),
                        'aria-label': t('templates.outputName'),
                        onChange: (event) => updateOutput(output.id, { name: event.target.value }),
                      }),
                      typeSelect(
                        output.type,
                        PORT_OUTPUT_TYPES,
                        (type) => updateOutput(output.id, { type }),
                        `${output.name || t('templates.outputName')} · ${t('stages.type')}`,
                      ),
                      h(IconButton, {
                        icon: 'trash',
                        label: t('common.delete'),
                        onClick: () => removeOutput(output.id),
                        className: 'th-danger-hover',
                      }),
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
              h(Icon, { name: 'settings', size: 13 }),
              h('strong', null, t('stages.parameters')),
              h('span', null, t('stages.parametersHint')),
              h(Button, { size: 'sm', variant: 'ghost', icon: 'plus', onClick: addParameter }, t('stages.addParameter')),
            ),
            draft.parameters.length === 0
              ? h('span', { className: 'th-input-source-empty' }, t('stages.noParameters'))
              : h(
                  'div',
                  { className: 'th-port-list' },
                  h(
                    'div',
                    { className: 'th-port-labels is-parameter' },
                    h('span', null, t('stages.parameterName')),
                    h('span', null, t('stages.type')),
                    h('span', null, t('stages.parameterDefault')),
                    h('span', null, t('templates.parameterDescription')),
                    h('span', null, ''),
                  ),
                  draft.parameters.map((parameter) =>
                    h(
                      'div',
                      { key: parameter.id, className: 'th-port-row is-parameter' },
                      h('input', {
                        className: 'th-input th-mono',
                        value: parameter.name,
                        placeholder: t('stages.parameterNamePlaceholder'),
                        'aria-label': t('stages.parameterName'),
                        onChange: (event) => updateParameter(parameter.id, { name: event.target.value }),
                      }),
                      typeSelect(
                        parameter.type,
                        PORT_PARAMETER_TYPES,
                        (type) => updateParameter(parameter.id, { type }),
                        `${parameter.name || t('stages.parameterName')} · ${t('stages.type')}`,
                      ),
                      h('input', {
                        className: 'th-input th-mono',
                        value: parameter.defaultValue || '',
                        placeholder: t('stages.parameterDefaultPlaceholder'),
                        'aria-label': t('stages.parameterDefault'),
                        onChange: (event) => updateParameter(parameter.id, { defaultValue: event.target.value }),
                      }),
                      h('input', {
                        className: 'th-input',
                        value: parameter.description || '',
                        placeholder: t('stages.parameterDescriptionPlaceholder'),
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
          ),
          h(
            'div',
            { className: 'th-stage-io' },
            h(
              'div',
              { className: 'th-stage-io-head' },
              h(Icon, { name: 'upload', size: 13 }),
              h('strong', null, t('stages.asset')),
              h('span', null, t('stages.assetHint')),
            ),
            h(
              'div',
              { className: 'th-asset-row' },
              h(
                'div',
                { className: 'th-asset-meta' },
                draft.assetKind
                  ? h(
                      'span',
                      null,
                      h('code', { className: 'th-asset-name' }, draft.assetName || '—'),
                      h('em', { className: 'th-asset-kind' }, draft.assetKind === 'directory' ? t('stages.assetFolder') : t('stages.assetFile')),
                      h('span', null, t('stages.assetFiles', { n: draft.assetFileCount })),
                      h('span', null, formatBytes(draft.assetSize)),
                    )
                  : h('span', { className: 'th-asset-empty' }, t('stages.assetEmpty')),
              ),
              h(
                'div',
                { className: 'th-asset-actions' },
                h(
                  Button,
                  {
                    size: 'sm',
                    variant: 'secondary',
                    icon: 'file',
                    disabled: assetBusy || saving,
                    onClick: () => fileInputRef.current?.click(),
                  },
                  t('stages.assetPickFile'),
                ),
                h(
                  Button,
                  {
                    size: 'sm',
                    variant: 'secondary',
                    icon: 'folder',
                    disabled: assetBusy || saving,
                    onClick: () => folderInputRef.current?.click(),
                  },
                  t('stages.assetPickFolder'),
                ),
                draft.assetKind
                  ? h(
                      Button,
                      { size: 'sm', variant: 'ghost', icon: 'x', disabled: assetBusy || saving, onClick: clearAsset },
                      t('stages.assetClear'),
                    )
                  : null,
                assetBusy
                  ? h('span', { className: 'th-saving' }, h('span', { className: 'th-mini-spinner' }), t('stages.assetBusy'))
                  : null,
              ),
            ),
            assetError
              ? h('div', { className: 'th-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 14 }), h('span', null, assetError))
              : null,
            h('input', {
              ref: fileInputRef,
              type: 'file',
              className: 'th-visually-hidden',
              onChange: (event) => {
                void uploadAsset('file', event.target.files);
                event.target.value = '';
              },
            }),
            h('input', {
              ref: folderInputRef,
              type: 'file',
              multiple: true,
              webkitdirectory: '',
              directory: '',
              className: 'th-visually-hidden',
              onChange: (event) => {
                void uploadAsset('directory', event.target.files);
                event.target.value = '';
              },
            }),
          ),
          h(
            'div',
            { className: 'th-stage-io' },
            h(
              'div',
              { className: 'th-command-head' },
              h(
                'div',
                { className: 'th-command-title' },
                h(Icon, { name: 'terminal', size: 13 }),
                h('strong', null, t('stages.command')),
                h('span', null, t('stages.commandHint')),
              ),
              h(
                'label',
                { className: 'th-command-timeout', title: t('stages.timeoutHint') },
                h('span', null, t('stages.timeout')),
                h('input', {
                  className: 'th-input th-mono',
                  type: 'number',
                  min: 0,
                  step: 1,
                  value: draft.timeoutSec,
                  'aria-label': t('stages.timeout'),
                  onChange: (event) => update({ timeoutSec: event.target.value }),
                }),
              ),
            ),
            h('textarea', {
              className: 'th-textarea th-mono th-commandarea',
              rows: 4,
              value: draft.command,
              placeholder: t('stages.commandPlaceholder'),
              spellCheck: false,
              'aria-label': t('stages.command'),
              onChange: (event) => update({ command: event.target.value }),
            }),
            h(
              'div',
              { className: 'th-builtin-hint' },
              h('div', null, h(Icon, { name: 'info', size: 12 }), h('strong', null, t('stages.builtins')), h('span', null, t('stages.builtinsHint'))),
              h(
                'div',
                { className: 'th-builtin-chips' },
                STAGE_BUILTIN_NAMES.map((builtin) => h('code', { key: builtin, className: 'th-builtin-chip' }, `@@${builtin}@@`)),
              ),
            ),
          ),
        ),
      );
    }

    function StagePreview({ stage, templates, t, onClose, onEdit, onOpenFolder }) {
      const usage = (templates || []).filter((template) =>
        (template.stages || []).some((entry) => entry.stageId === stage.id),
      );
      return h(
        Modal,
        {
          title: stage.name,
          subtitle: stage.description || t('stages.previewTitle'),
          onClose,
          t,
          width: 'min(820px, calc(100vw - 24px))',
          footer: [
            h(Button, { key: 'close', variant: 'ghost', onClick: onClose }, t('common.close')),
            h(Button, { key: 'folder', variant: 'secondary', icon: 'folder', onClick: () => onOpenFolder(stage.id) }, t('stages.openFolder')),
            h(Button, { key: 'edit', variant: 'primary', icon: 'edit', onClick: onEdit }, t('common.edit')),
          ],
        },
        h(
          'div',
          { className: 'th-preview-detail' },
          h(
            'div',
            { className: 'th-preview-stats' },
            h('span', { className: 'th-format-pill' }, t('stages.outputCount', { n: (stage.outputs || []).length })),
            h('span', null, t('stages.inputCount', { n: (stage.inputs || []).length })),
            h('span', null, t('stages.parameterCount', { n: (stage.parameters || []).length })),
            stage.timeoutSec > 0
              ? h('span', null, `${t('stages.timeout')} ${stage.timeoutSec}s`)
              : h('span', null, `${t('stages.timeout')} —`),
            stage.assetKind
              ? h('span', null, `${t('stages.asset')} · ${stage.assetName} · ${t('stages.assetFiles', { n: stage.assetFileCount })}`)
              : h('span', null, t('stages.assetEmpty')),
            h('span', null, usage.length > 0 ? t('stages.usedBy', { n: usage.length }) : t('stages.unused')),
            h('span', null, `${t('common.updated')} ${formatDate(stage.updatedAt)}`),
          ),
          h(
            'div',
            { className: 'th-preview-args' },
            h('span', null, t('stages.previewCommand')),
            stage.command ? h('code', null, stage.command) : h('em', null, '—'),
          ),
          h(
            'div',
            { className: 'th-section-head th-section-head-tight' },
            h('div', null, h('h3', null, t('stages.inputs')), h('p', null, t('stages.inputsHint'))),
          ),
          (stage.inputs || []).length === 0
            ? h('div', { className: 'th-preview-empty' }, t('stages.noInputs'))
            : h(
                'div',
                { className: 'th-preview-args' },
                (stage.inputs || []).map((input) =>
                  h(
                    'code',
                    { key: input.id || input.name },
                    `${input.name} · ${portTypeLabel(t, input.type || 'string')}${input.required === false ? ` · ${t('stages.optional')}` : ''}${input.description ? ` — ${input.description}` : ''}`,
                  ),
                ),
              ),
          h(
            'div',
            { className: 'th-section-head th-section-head-tight' },
            h('div', null, h('h3', null, t('stages.parameters')), h('p', null, t('stages.parametersHint'))),
          ),
          (stage.parameters || []).length === 0
            ? h('div', { className: 'th-preview-empty' }, t('stages.noParameters'))
            : h(
                'div',
                { className: 'th-preview-args' },
                (stage.parameters || []).map((parameter) =>
                  h(
                    'code',
                    { key: parameter.id || parameter.name },
                    `${parameter.name} · ${portTypeLabel(t, parameter.type || 'string')} = ${parameter.defaultValue || '""'}`,
                  ),
                ),
              ),
          h(
            'div',
            { className: 'th-section-head th-section-head-tight' },
            h('div', null, h('h3', null, t('stages.previewOutputs')), h('p', null, t('stages.outputsHint'))),
          ),
          (stage.outputs || []).length === 0
            ? h('div', { className: 'th-preview-empty' }, t('stages.noOutputs'))
            : h(
                'div',
                { className: 'th-preview-args' },
                (stage.outputs || []).map((output) =>
                  h(
                    'code',
                    { key: output.id || output.name },
                    `${output.name} · ${portTypeLabel(t, output.type || 'file')} = ${output.file}`,
                  ),
                ),
              ),
          h(
            'div',
            { className: 'th-section-head th-section-head-tight' },
            h('div', null, h('h3', null, t('stages.previewUsage'))),
          ),
          usage.length === 0
            ? h('div', { className: 'th-preview-empty' }, t('stages.previewNoUsage'))
            : h(
                'div',
                { className: 'th-preview-args' },
                usage.map((template) => h('code', { key: template.id }, template.name)),
              ),
        ),
      );
    }

    function StagesPage({ data, t, query, setQuery, onNew, onPreview, onEdit, onDelete, onOpenFolder, usage }) {
      const rows = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return data.stages
          .filter(
            (stage) =>
              needle === '' ||
              stage.name.toLowerCase().includes(needle) ||
              stage.description.toLowerCase().includes(needle) ||
              stage.command.toLowerCase().includes(needle),
          )
          .sort((left, right) => right.updatedAt - left.updatedAt);
      }, [data.stages, query]);

      return h(
        'div',
        { className: 'th-page' },
        h(
          'div',
          { className: 'th-pagehead' },
          h(
            'div',
            { className: 'th-pagehead-copy' },
            h('span', { className: 'th-kicker' }, t('stages.kicker')),
            h('h1', null, t('stages.title')),
            h('p', null, t('stages.subtitle')),
          ),
          h(Button, { variant: 'primary', icon: 'plus', onClick: onNew }, t('stages.new')),
        ),
        h(
          'div',
          { className: 'th-toolbar' },
          h(
            'div',
            { className: 'th-search' },
            h(Icon, { name: 'search', size: 16 }),
            h('input', {
              className: 'th-input',
              type: 'search',
              value: query,
              placeholder: t('stages.search'),
              'aria-label': t('stages.search'),
              onChange: (event) => setQuery(event.target.value),
            }),
          ),
          h('span', { className: 'th-toolbar-count' }, t('stages.count', { n: rows.length })),
        ),
        rows.length === 0
          ? h(EmptyState, {
              icon: 'terminal',
              title: data.stages.length === 0 ? t('stages.empty') : t('common.none'),
              hint: data.stages.length === 0 ? t('stages.emptyHint') : t('stages.search'),
              actionLabel: data.stages.length === 0 ? t('stages.emptyAction') : undefined,
              onAction: onNew,
            })
          : h(
              'div',
              { className: 'th-card-grid' },
              rows.map((stage) =>
                h(
                  'article',
                  { key: stage.id, className: 'th-card th-stage-card th-clickable-card', onClick: () => onPreview(stage) },
                  h(
                    'div',
                    { className: 'th-card-head' },
                    h(
                      'div',
                      { className: 'th-card-title' },
                      h('span', { className: 'th-card-glyph is-stage' }, h(Icon, { name: 'terminal', size: 18 })),
                      h('div', null, h('h3', null, stage.name), h('p', null, stage.description || t('common.noDescription'))),
                    ),
                    h(
                      'div',
                      { className: 'th-card-actions', onClick: (event) => event.stopPropagation() },
                      h(Button, { size: 'sm', variant: 'ghost', onClick: () => onPreview(stage) }, t('common.preview')),
                      h(IconButton, { icon: 'folder', label: t('stages.openFolder'), onClick: () => onOpenFolder(stage.id) }),
                      h(IconButton, { icon: 'edit', label: t('common.edit'), onClick: () => onEdit(stage) }),
                      h(IconButton, { icon: 'trash', label: t('common.delete'), onClick: () => onDelete(stage), className: 'th-danger-hover' }),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'th-dataset-meta' },
                    h('span', { className: 'th-source-name' }, h(Icon, { name: 'terminal', size: 13 }), stage.command),
                    h('span', null, t('stages.inputCount', { n: (stage.inputs || []).length })),
                    h('span', null, t('stages.parameterCount', { n: (stage.parameters || []).length })),
                    h('span', null, t('stages.outputCount', { n: (stage.outputs || []).length })),
                    stage.timeoutSec > 0 ? h('span', null, `${t('stages.timeout')} ${stage.timeoutSec}s`) : null,
                    stage.assetKind
                      ? h('span', null, `${stage.assetKind === 'directory' ? t('stages.assetFolder') : t('stages.assetFile')} · ${stage.assetName}`)
                      : null,
                    h('span', null, usage(stage.id) > 0 ? t('stages.usedBy', { n: usage(stage.id) }) : t('stages.unused')),
                  ),
                  (stage.outputs || []).length > 0
                    ? h(
                        'div',
                        { className: 'th-column-chips' },
                        stage.outputs.slice(0, 8).map((output) => h('span', { key: output.id || output.name, className: 'th-column-chip' }, output.name)),
                        stage.outputs.length > 8
                          ? h('span', { className: 'th-column-chip is-more' }, `+${stage.outputs.length - 8}`)
                          : null,
                      )
                    : h('div', { className: 'th-column-chips' }, h('span', { className: 'th-stage-no-output' }, t('stages.noOutputs'))),
                  h(
                    'div',
                    { className: 'th-card-foot' },
                    h('span', null, `${t('common.updated')} ${formatDate(stage.updatedAt)}`),
                    h(
                      Button,
                      {
                        size: 'sm',
                        variant: 'ghost',
                        icon: 'edit',
                        // The whole card opens the preview; keep this action from
                        // also bubbling up and opening the preview behind the editor.
                        onClick: (event) => {
                          event.stopPropagation();
                          onEdit(stage);
                        },
                      },
                      t('common.edit'),
                    ),
                  ),
                ),
              ),
            ),
      );
    }
