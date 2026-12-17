/* Workbench dialogs: toasts, confirmation, option fields, and create tool/task forms. */

function ToastStack(props) {
  const { h: create, Icon } = props;
  if (!props.toasts.length) return null;
  return create(
    'div',
    { className: 'hi-toasts', role: 'status', 'aria-live': 'polite' },
    props.toasts.map((toast) =>
      create(
        'div',
        { key: toast.id, className: cx('hi-toast', `is-${toast.kind || 'success'}`) },
        create(Icon, { name: toast.kind === 'error' ? 'alert' : 'check', size: 15 }),
        create('span', null, toast.message),
      ),
    ),
  );
}

function ConfirmDialog(props) {
  const ui = props.ui;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await props.onConfirm();
      props.onClose();
    } catch (failure) {
      setError(failure && failure.message === 'NETWORK' ? props.t('common.networkError') : (failure && failure.message) || '');
    } finally {
      setBusy(false);
    }
  }
  return h(
    ui.Modal,
    {
      title: props.title,
      onClose: busy ? undefined : props.onClose,
      dismissible: !busy,
      closeLabel: props.t('common.close'),
      footer: [
        h(ui.Button, { key: 'cancel', onClick: props.onClose, disabled: busy }, props.t('common.cancel')),
        h(
          ui.Button,
          { key: 'confirm', variant: 'danger', onClick: confirm, disabled: busy },
          busy ? h(ui.Spinner, null) : props.confirmLabel || props.t('common.delete'),
        ),
      ],
    },
    h('p', { className: 'hi-confirm-body' }, props.body),
    error ? h('div', { className: 'hi-form-error', style: { marginTop: 12 } }, h(ui.Icon, { name: 'alert', size: 14 }), h('span', null, error)) : null,
  );
}

function MultiSelectField(props) {
  const ui = props.ui;
  const t = props.t;
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const choices = Array.isArray(props.choices) ? props.choices : [];
  const values = Array.isArray(props.value) ? props.value : [];
  const selected = new Set(values);
  const selectedLabels = choices
    .filter((choice) => selected.has(choiceValue(choice)))
    .map((choice) => choiceLabel(choice, t));

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function toggle(value) {
    const next = selected.has(value)
      ? values.filter((entry) => entry !== value)
      : values.concat(value);
    props.onChange(next);
  }

  return h(
    'div',
    { className: 'hi-multiselect', ref: rootRef },
    h(
      'button',
      {
        type: 'button',
        className: 'hi-input hi-multiselect-trigger',
        'aria-haspopup': 'listbox',
        'aria-expanded': open,
        onClick: () => setOpen((current) => !current),
        onKeyDown: (event) => {
          if (event.key === 'Escape') setOpen(false);
        },
      },
      h(
        'span',
        { className: cx('hi-multiselect-text', selectedLabels.length === 0 && 'is-placeholder') },
        selectedLabels.length > 0 ? selectedLabels.join(', ') : t('create.selectPlaceholder'),
      ),
      h(ui.Icon, { name: open ? 'chevron-up' : 'chevron-down', size: 14 }),
    ),
    open
      ? h(
          'div',
          { className: 'hi-multiselect-menu', role: 'listbox', 'aria-multiselectable': 'true' },
          choices.map((choice) => {
            const value = choiceValue(choice);
            const active = selected.has(value);
            return h(
              'label',
              { key: value, className: cx('hi-multiselect-option', active && 'is-selected'), role: 'option', 'aria-selected': active },
              h('input', {
                type: 'checkbox',
                checked: active,
                onChange: () => toggle(value),
              }),
              h('span', null, choiceLabel(choice, t)),
            );
          }),
        )
      : null,
  );
}

function TaskOptionFields(props) {
  const ui = props.ui;
  const t = props.t;
  const fields = props.task && Array.isArray(props.task.options) ? props.task.options : [];
  if (fields.length === 0) return null;
  const values = props.values || {};
  const update = (key, value) => props.onChange({ ...values, [key]: value });
  return h(
    'div',
    { className: 'hi-field' },
    h('span', { className: 'hi-field-label' }, t('create.options')),
    h(
      'div',
      { className: 'hi-form-grid' },
      fields.map((field) => {
        const shared = {
          key: field.key,
          label: t(field.labelKey),
          hint: field.hintKey ? t(field.hintKey) : undefined,
          required: field.required === true,
          className: field.kind === 'multiselect' || field.kind === 'tags' ? 'hi-span-2' : undefined,
        };
        let control;
        if (field.kind === 'multiselect') {
          control = h(MultiSelectField, {
            ui,
            t,
            choices: field.choices || [],
            value: Array.isArray(values[field.key]) ? values[field.key] : [],
            onChange: (next) => update(field.key, next),
          });
        } else if (field.kind === 'select') {
          control = h(
            'select',
            {
              className: 'hi-select',
              value: values[field.key] !== undefined ? String(values[field.key]) : '',
              onChange: (event) => update(field.key, event.target.value),
            },
            (field.choices || []).map((choice) =>
              h('option', { key: choiceValue(choice), value: choiceValue(choice) }, choiceLabel(choice, t)),
            ),
          );
        } else if (field.kind === 'number') {
          control = h('input', {
            type: 'number',
            className: 'hi-input',
            value: values[field.key] !== undefined ? values[field.key] : '',
            onChange: (event) => update(field.key, event.target.value),
          });
        } else {
          control = h('input', {
            className: cx('hi-input', field.kind === 'tags' && 'hi-option-tags'),
            value: values[field.key] !== undefined ? values[field.key] : '',
            placeholder: field.placeholderKey ? t(field.placeholderKey) : '',
            onChange: (event) => update(field.key, event.target.value),
          });
        }
        return h(ui.Field, shared, control);
      }),
    ),
  );
}

function CreateToolDialog(props) {
  const ui = props.ui;
  const registry = props.registry;
  const t = props.t;
  const initialModality = registry.modalities[0];
  const initialTask = initialModality.tasks[0];
  const [modalityId, setModalityId] = useState(initialModality.id);
  const [taskId, setTaskId] = useState(initialTask ? initialTask.id : '');
  const [optionValues, setOptionValues] = useState(() => buildOptionValues(initialTask));
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const modality = registry.modalityOf(modalityId) || initialModality;
  const task = registry.taskOf(modality.id, taskId) || modality.tasks[0];

  function chooseModality(nextId) {
    const next = registry.modalityOf(nextId);
    if (!next) return;
    const first = next.tasks[0];
    setModalityId(next.id);
    setTaskId(first ? first.id : '');
    setOptionValues(buildOptionValues(first));
    setError('');
  }

  function chooseTask(nextTask) {
    setTaskId(nextTask.id);
    setOptionValues(buildOptionValues(nextTask));
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (!task) return;
    const trimmedName = name.trim();
    if (trimmedName === '') {
      setError(t('tools.nameRequired'));
      return;
    }
    const collected = collectTaskOptions(task, optionValues);
    if (collected.error) {
      setError(t(collected.error));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const tool = await AnnotationApi.tools.create({
        name: trimmedName,
        modality: modality.id,
        task: task.id,
        taskOptions: collected.options,
      });
      props.onCreated(tool);
    } catch (failure) {
      setError(
        failure && failure.message === 'NETWORK'
          ? t('common.networkError')
          : t('tools.createFailed', { message: failure && failure.message ? failure.message : '' }),
      );
    } finally {
      setBusy(false);
    }
  }

  return h(
    ui.Modal,
    {
      title: t('tools.createTitle'),
      subtitle: t('tools.createSubtitle'),
      onClose: busy ? undefined : props.onClose,
      dismissible: !busy,
      closeLabel: t('common.close'),
      width: 680,
      footer: [
        h(ui.Button, { key: 'cancel', onClick: props.onClose, disabled: busy }, t('common.cancel')),
        h(
          ui.Button,
          { key: 'submit', variant: 'primary', icon: 'plus', onClick: submit, disabled: busy },
          busy ? t('tools.creating') : t('tools.create'),
        ),
      ],
    },
    h(
      'form',
      { className: 'hi-form', onSubmit: submit },
      h(
        'div',
        { className: 'hi-field' },
        h('span', { className: 'hi-field-label' }, t('create.modality')),
        h(
          'div',
          { className: 'hi-choice-grid' },
          registry.modalities.map((candidate) =>
            h(
              'button',
              {
                key: candidate.id,
                type: 'button',
                className: cx('hi-choice', candidate.id === modality.id && 'is-active'),
                onClick: () => chooseModality(candidate.id),
              },
              h(ui.Icon, { name: candidate.icon || 'grid', size: 16 }),
              h('strong', null, t(candidate.titleKey)),
              h('span', null, t(candidate.descriptionKey)),
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'hi-field' },
        h('span', { className: 'hi-field-label' }, t('create.task')),
        h(
          'div',
          { className: 'hi-task-choice-grid' },
          modality.tasks.map((candidate) =>
            h(
              'button',
              {
                key: candidate.id,
                type: 'button',
                className: cx('hi-task-choice', candidate.id === task.id && 'is-active'),
                onClick: () => chooseTask(candidate),
              },
              h(ui.Icon, { name: candidate.icon || 'tag', size: 15 }),
              h('div', null, h('strong', null, t(candidate.titleKey)), h('span', null, t(candidate.descriptionKey))),
            ),
          ),
        ),
      ),
      h(
        ui.Field,
        { label: t('tools.name'), required: true },
        h('input', {
          className: 'hi-input',
          value: name,
          maxLength: 120,
          placeholder: t('tools.namePlaceholder'),
          onChange: (event) => setName(event.target.value),
        }),
      ),
      task && task.options && task.options.length > 0
        ? h(TaskOptionFields, { ui, t, task, values: optionValues, onChange: setOptionValues })
        : null,
      error ? h('div', { className: 'hi-form-error' }, h(ui.Icon, { name: 'alert', size: 14 }), h('span', null, error)) : null,
    ),
  );
}

function CreateTaskDialog(props) {
  const ui = props.ui;
  const registry = props.registry;
  const t = props.t;
  const tool = props.tool;
  const task = registry.taskOf(tool.modality, tool.task);
  const modality = registry.modalityOf(tool.modality);
  const compatibleDatasets = (Array.isArray(props.datasets) ? props.datasets : []).filter(
    (dataset) => dataset.modality === tool.modality,
  );
  const [name, setName] = useState('');
  const [description, setDescription] = useState(() =>
    task && task.defaultInstructionKey ? t(task.defaultInstructionKey) : '',
  );
  const [optionValues, setOptionValues] = useState(() => taskOptionValues(task, tool.taskOptions));
  const [datasetId, setDatasetId] = useState(() => (compatibleDatasets[0] ? compatibleDatasets[0].id : ''));
  const [datasetTouched, setDatasetTouched] = useState(false);
  const [datasetChoices, setDatasetChoices] = useState(null);
  const [choicesLoading, setChoicesLoading] = useState(
    () => Boolean(task && typeof task.fieldChoices === 'function' && compatibleDatasets[0]),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const chips = toolChips(tool, registry, t).slice(0, 6);

  useEffect(() => {
    if (!datasetTouched && datasetId === '' && compatibleDatasets[0]) {
      setDatasetId(compatibleDatasets[0].id);
    }
  }, [compatibleDatasets, datasetId, datasetTouched]);

  useEffect(() => {
    if (!task || typeof task.fieldChoices !== 'function' || !datasetId) {
      setDatasetChoices(null);
      setChoicesLoading(false);
      return undefined;
    }
    let cancelled = false;
    setDatasetChoices(null);
    setChoicesLoading(true);
    AnnotationApi.datasets
      .get(datasetId)
      .then((detail) => {
        if (cancelled) return;
        const choices = task.fieldChoices(Array.isArray(detail.items) ? detail.items : []);
        setDatasetChoices(choices);
        if (choices) {
          setOptionValues((current) => reconcileTaskOptionValues(task, current, choices));
        }
      })
      .catch(() => {
        if (!cancelled) setDatasetChoices(null);
      })
      .finally(() => {
        if (!cancelled) setChoicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [datasetId, task]);

  const formTask = taskWithOptionChoices(task, datasetChoices);

  async function submit(event) {
    event.preventDefault();
    if (choicesLoading) return;
    const trimmedName = name.trim();
    if (trimmedName === '') {
      setError(t('tasks.nameRequired'));
      return;
    }
    const collected = collectTaskOptions(formTask, optionValues);
    if (collected.error) {
      setError(t(collected.error));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const project = await AnnotationApi.tasks.create({
        name: trimmedName,
        description,
        modality: tool.modality,
        task: tool.task,
        taskOptions: collected.options,
        toolId: tool.id,
        datasetId: datasetId || undefined,
      });
      props.onCreated(project);
    } catch (failure) {
      setError(
        failure && failure.message === 'NETWORK'
          ? t('common.networkError')
          : t('tasks.createFailed', { message: failure && failure.message ? failure.message : '' }),
      );
    } finally {
      setBusy(false);
    }
  }

  return h(
    ui.Modal,
    {
      title: t('tasks.createTitle'),
      subtitle: t('tasks.createSubtitle', { tool: toolTitle(tool, registry, t) }),
      onClose: busy ? undefined : props.onClose,
      dismissible: !busy,
      closeLabel: t('common.close'),
      width: 620,
      footer: [
        h(ui.Button, { key: 'cancel', onClick: props.onClose, disabled: busy }, t('common.cancel')),
        h(
          ui.Button,
          {
            key: 'submit',
            variant: 'primary',
            icon: 'plus',
            onClick: submit,
            disabled: busy || choicesLoading,
          },
          busy ? t('tasks.creating') : choicesLoading ? t('common.loading') : t('tasks.create'),
        ),
      ],
    },
    h(
      'form',
      { className: 'hi-form', onSubmit: submit },
      h(
        'div',
        { className: 'hi-tool-summary' },
        h(
          'span',
          { className: cx('hi-tool-icon', task ? `is-${task.id}` : '') },
          h(ui.Icon, {
            name: task && task.icon ? task.icon : modality && modality.icon ? modality.icon : 'grid',
            size: 16,
          }),
        ),
        h(
          'div',
          { className: 'hi-tool-summary-copy' },
          h(
            'div',
            { className: 'hi-tool-title' },
            h('strong', null, toolTitle(tool, registry, t)),
            tool.preset ? h(ui.Badge, { tone: 'brand' }, t('tools.badgePreset')) : null,
          ),
          h('p', null, toolDescription(tool, registry, t)),
          chips.length > 0
            ? h(
                'div',
                { className: 'hi-tool-chips' },
                chips.map((chip, index) =>
                  h('span', { key: `${chip}-${index}`, className: 'hi-tool-chip' }, chip),
                ),
              )
            : null,
        ),
      ),
      h(
        ui.Field,
        { label: t('tasks.dataset'), hint: t('tasks.datasetHint') },
        h(
          'select',
          {
            className: 'hi-select',
            value: datasetId,
            onChange: (event) => {
              setDatasetTouched(true);
              const nextDatasetId = event.target.value;
              setDatasetId(nextDatasetId);
              if (task && typeof task.fieldChoices === 'function') {
                setDatasetChoices(null);
                setChoicesLoading(Boolean(nextDatasetId));
              }
            },
          },
          h('option', { value: '' }, t('tasks.newDataset')),
          compatibleDatasets.map((dataset) =>
            h(
              'option',
              { key: dataset.id, value: dataset.id },
              `${dataset.name} (${t('datasets.itemCount', { n: dataset.itemCount })})`,
            ),
          ),
        ),
      ),
      h(
        ui.Field,
        { label: t('tasks.name'), required: true },
        h('input', {
          className: 'hi-input',
          value: name,
          maxLength: 200,
          placeholder: t('tasks.namePlaceholder'),
          onChange: (event) => setName(event.target.value),
        }),
      ),
      formTask && formTask.options && formTask.options.length > 0
        ? h(TaskOptionFields, { ui, t, task: formTask, values: optionValues, onChange: setOptionValues })
        : null,
      h(
        ui.Field,
        { label: t('tasks.instruction') },
        h('textarea', {
          className: 'hi-textarea',
          value: description,
          rows: 3,
          maxLength: 4000,
          placeholder: t('tasks.instructionPlaceholder'),
          onChange: (event) => setDescription(event.target.value),
        }),
      ),
      error ? h('div', { className: 'hi-form-error' }, h(ui.Icon, { name: 'alert', size: 14 }), h('span', null, error)) : null,
    ),
  );
}
