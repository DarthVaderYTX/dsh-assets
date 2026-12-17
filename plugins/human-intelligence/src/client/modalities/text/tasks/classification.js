/* Text modality · classification task module. */
const createTextClassificationTask = ({ h, React, ui }) => {
  const DEFAULT_LABELS = ['正面', '负面', '中性'];

  function isMultiple(options) {
    const value = options && options.multiple;
    return value === true || value === 'true' || value === 'multiple';
  }

  function labelsOf(value) {
    if (!value || typeof value !== 'object') return [];
    const output = [];
    const source = Array.isArray(value.labels) ? value.labels : [];
    for (const entry of source) {
      if (typeof entry !== 'string') continue;
      const label = entry.trim();
      if (label !== '' && !output.includes(label)) output.push(label);
    }
    if (output.length > 0) return output;
    if (typeof value.label === 'string' && value.label.trim() !== '') return [value.label.trim()];
    return [];
  }

  function singleLabelOf(value) {
    if (value && typeof value.label === 'string' && value.label.trim() !== '') return value.label.trim();
    return labelsOf(value)[0] || '';
  }

  function Editor(props) {
    const value = props.value && typeof props.value === 'object' ? props.value : {};
    const configured = readStringList(props.options, 'labels', DEFAULT_LABELS)
      .map((label) => label.trim())
      .filter(Boolean);
    const labels = [...new Set(configured)];
    const multiple = isMultiple(props.options);
    const selected = multiple ? labelsOf(value) : [singleLabelOf(value)].filter(Boolean);
    const available = labels.slice();
    for (const label of labelsOf(value)) {
      if (!available.includes(label)) available.push(label);
    }
    const t = props.t;
    const badge =
      selected.length > 1 ? `${selected[0]} +${selected.length - 1}` : selected[0] || t('status.todo');

    function choose(label) {
      if (multiple) {
        const next = selected.includes(label)
          ? selected.filter((entry) => entry !== label)
          : selected.concat(label);
        const { label: _legacyLabel, ...rest } = value;
        props.onChange({ ...rest, labels: next });
        return;
      }
      const { labels: _legacyLabels, ...rest } = value;
      props.onChange({ ...rest, label });
    }

    return h(
      'div',
      { className: 'hi-task' },
      h('div', { className: 'hi-text-item' }, props.item.text || ''),
      h(
        'div',
        { className: 'hi-task-card' },
        h(
          'div',
          { className: 'hi-task-card-head' },
          h('h3', null, t('task.textClassification.choose')),
          h(ui.Badge, { tone: selected.length ? 'brand' : undefined }, badge),
        ),
        h(
          'div',
          { className: 'hi-label-grid' },
          available.map((label) =>
            h(
              'button',
              {
                key: label,
                type: 'button',
                className: cx('hi-label', selected.includes(label) && 'is-selected'),
                'aria-pressed': selected.includes(label),
                onClick: () => choose(label),
              },
              h('span', { className: 'hi-label-dot' }),
              label,
            ),
          ),
        ),
      ),
    );
  }

  return {
    id: 'text-classification',
    modality: 'text',
    titleKey: 'task.textClassification.title',
    descriptionKey: 'task.textClassification.description',
    icon: 'tag',
    messages: {
      zh: {
        'task.textClassification.title': '文本分类',
        'task.textClassification.description': '为每条文本从标签集中选择一个或多个类别。',
        'task.textClassification.choose': '选择分类标签',
        'task.textClassification.labels': '分类标签',
        'task.textClassification.labelsHint': '用逗号或换行分隔，例如：正面, 负面, 中性',
        'task.textClassification.mode': '选择方式',
        'task.textClassification.modeHint': '单选只能选中一个标签；多选可以同时选中多个标签。',
        'task.textClassification.single': '单选',
        'task.textClassification.multiple': '多选',
        'task.textClassification.required': '请至少选择一个分类标签。',
      },
      en: {
        'task.textClassification.title': 'Text Classification',
        'task.textClassification.description': 'Assign one or more categories from a configurable label set.',
        'task.textClassification.choose': 'Choose labels',
        'task.textClassification.labels': 'Labels',
        'task.textClassification.labelsHint': 'Separate labels with commas or new lines, e.g. Positive, Negative, Neutral',
        'task.textClassification.mode': 'Selection mode',
        'task.textClassification.modeHint': 'Single allows one label; multiple allows several labels at once.',
        'task.textClassification.single': 'Single',
        'task.textClassification.multiple': 'Multiple',
        'task.textClassification.required': 'Choose at least one classification label.',
      },
    },
    options: [
      {
        key: 'labels',
        kind: 'tags',
        labelKey: 'task.textClassification.labels',
        hintKey: 'task.textClassification.labelsHint',
        default: DEFAULT_LABELS,
      },
      {
        key: 'multiple',
        kind: 'select',
        labelKey: 'task.textClassification.mode',
        hintKey: 'task.textClassification.modeHint',
        choices: [
          { value: 'single', labelKey: 'task.textClassification.single' },
          { value: 'multiple', labelKey: 'task.textClassification.multiple' },
        ],
        default: 'single',
      },
    ],
    initial: (options) => (isMultiple(options) ? { labels: [] } : { label: '' }),
    validate: (value, options) => {
      if (isMultiple(options)) {
        return labelsOf(value).length > 0 ? null : 'task.textClassification.required';
      }
      return singleLabelOf(value) !== '' ? null : 'task.textClassification.required';
    },
    summary: (value) => labelsOf(value).join(' / ') || '—',
    Editor,
  };
};
