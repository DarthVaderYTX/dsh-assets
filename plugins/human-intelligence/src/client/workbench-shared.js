/* Shared workbench helpers: storage keys, brand mark, and task-option helpers. */

const ACTIVE_TAB_KEY = 'human-intelligence:active-tab';
const LANGUAGE_KEY = 'human-intelligence:language';
const RAIL_WIDTH_KEY = 'human-intelligence:rail-width';
const RAIL_WIDTH_MIN = 180;
const RAIL_WIDTH_MAX = 620;

function initialRailWidth() {
  try {
    const raw = window.localStorage.getItem(RAIL_WIDTH_KEY);
    if (raw !== null && raw !== '') {
      const stored = Number(raw);
      if (Number.isFinite(stored)) return clamp(stored, RAIL_WIDTH_MIN, RAIL_WIDTH_MAX);
    }
  } catch {
    // A blocked storage API falls back to the default width.
  }
  return typeof window !== 'undefined' && window.innerWidth < 900 ? 184 : 264;
}

function initialPluginLanguage(props) {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_KEY);
    if (stored === 'zh' || stored === 'en') return stored;
  } catch {
    // A blocked storage API falls back to the host locale below.
  }
  const host = typeof props.getLocaleId === 'function' ? String(props.getLocaleId() || '').toLowerCase() : '';
  return host.startsWith('zh') ? 'zh' : 'en';
}

function HumanIntelligenceLogo(props) {
  const size = props.size || 32;
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 64 64', 'aria-hidden': 'true', className: 'hi-logo-svg' },
    h('rect', { x: 3, y: 3, width: 58, height: 58, rx: 15, fill: '#ffffff', stroke: '#111111', strokeWidth: 4 }),
    h('path', { d: 'M14 24v-6a4 4 0 0 1 4-4h6', fill: 'none', stroke: '#111111', strokeWidth: 3, strokeLinecap: 'round', opacity: 0.92 }),
    h('path', { d: 'M40 14h6a4 4 0 0 1 4 4v6', fill: 'none', stroke: '#111111', strokeWidth: 3, strokeLinecap: 'round', opacity: 0.92 }),
    h('path', { d: 'M14 40v6a4 4 0 0 0 4 4h6', fill: 'none', stroke: '#111111', strokeWidth: 3, strokeLinecap: 'round', opacity: 0.92 }),
    h('path', { d: 'M40 50h6a4 4 0 0 0 4-4v-6', fill: 'none', stroke: '#111111', strokeWidth: 3, strokeLinecap: 'round', opacity: 0.92 }),
    h('circle', { cx: 32, cy: 27, r: 7.2, fill: '#ffffff', stroke: '#111111', strokeWidth: 3.5 }),
    h('path', { d: 'M20.5 47c0-6.6 5.2-10.4 11.5-10.4S43.5 40.4 43.5 47', fill: 'none', stroke: '#111111', strokeWidth: 4, strokeLinecap: 'round' }),
  );
}

function HumanIntelligenceIcon(props) {
  const size = props.size || 20;
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: '#111111',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
      className: 'hi-nav-icon',
    },
    h('rect', { x: 1.5, y: 1.5, width: 21, height: 21, rx: 5, fill: '#ffffff', stroke: '#111111', strokeWidth: 1.8 }),
    h('path', { d: 'M5 9V6.5A1.5 1.5 0 0 1 6.5 5H9' }),
    h('path', { d: 'M15 5h2.5A1.5 1.5 0 0 1 19 6.5V9' }),
    h('path', { d: 'M19 15v2.5a1.5 1.5 0 0 1-1.5 1.5H15' }),
    h('path', { d: 'M9 19H6.5A1.5 1.5 0 0 1 5 17.5V15' }),
    h('circle', { cx: 12, cy: 10, r: 2.5 }),
    h('path', { d: 'M7.8 18.5c0-2.4 1.9-4 4.2-4s4.2 1.6 4.2 4' }),
  );
}

function choiceValue(choice) {
  if (typeof choice === 'string' || typeof choice === 'number' || typeof choice === 'boolean') {
    return String(choice);
  }
  return choice && choice.value !== undefined ? String(choice.value) : '';
}

function choiceLabel(choice, t) {
  if (typeof choice === 'string' || typeof choice === 'number' || typeof choice === 'boolean') {
    return String(choice);
  }
  if (choice && choice.labelKey) return t(choice.labelKey);
  return choiceValue(choice);
}

function buildOptionValues(task) {
  const values = {};
  const fields = task && Array.isArray(task.options) ? task.options : [];
  for (const field of fields) {
    if (field.kind === 'multiselect') {
      values[field.key] = Array.isArray(field.default) ? field.default.map(String) : [];
    } else if (field.kind === 'tags') {
      values[field.key] = Array.isArray(field.default) ? field.default.join(', ') : '';
    } else if (field.kind === 'select') {
      const first = (field.choices || [])[0];
      const fallback = field.default !== undefined ? field.default : choiceValue(first);
      values[field.key] = fallback !== undefined ? String(fallback) : '';
    } else {
      values[field.key] = field.default !== undefined ? String(field.default) : '';
    }
  }
  return values;
}

function taskOptionValues(task, base) {
  const values = buildOptionValues(task);
  const saved = base && typeof base === 'object' ? base : {};
  const fields = task && Array.isArray(task.options) ? task.options : [];
  for (const field of fields) {
    if (saved[field.key] === undefined) continue;
    const value = saved[field.key];
    if (field.kind === 'multiselect') {
      values[field.key] = Array.isArray(value) ? value.map(String) : [];
    } else if (field.kind === 'tags') {
      values[field.key] = Array.isArray(value) ? value.join(', ') : String(value ?? '');
    } else {
      values[field.key] = String(value ?? '');
    }
  }
  return values;
}

function collectTaskOptions(task, values) {
  const options = {};
  const fields = task && Array.isArray(task.options) ? task.options : [];
  for (const field of fields) {
    const value = values ? values[field.key] : undefined;
    if (field.kind === 'multiselect') {
      const allowed = new Set((field.choices || []).map((choice) => choiceValue(choice)));
      const selected = (Array.isArray(value) ? value : [])
        .map(String)
        .filter((entry, index, list) => list.indexOf(entry) === index)
        .filter((entry) => allowed.size === 0 || allowed.has(entry));
      if (field.required && selected.length === 0) return { error: 'create.selectionRequired' };
      options[field.key] = selected;
    } else if (field.kind === 'tags') {
      const tags = splitTags(value);
      if (tags.length === 0) return { error: 'create.optionRequired' };
      options[field.key] = tags;
    } else if (field.kind === 'select') {
      const raw = value !== undefined ? String(value) : '';
      const numeric = Number(raw);
      options[field.key] = raw !== '' && Number.isFinite(numeric) ? numeric : raw;
    } else if (field.kind === 'number') {
      options[field.key] = Number(value) || 0;
    } else {
      options[field.key] = value !== undefined ? String(value) : '';
    }
  }
  return { options };
}

function taskWithOptionChoices(task, choices) {
  if (!task || !choices || typeof choices !== 'object') return task;
  const options = Array.isArray(task.options)
    ? task.options.map((field) =>
        Array.isArray(choices[field.key]) ? { ...field, choices: choices[field.key] } : field,
      )
    : task.options;
  return { ...task, options };
}

function reconcileTaskOptionValues(task, values, choices) {
  const current = values && typeof values === 'object' ? values : {};
  const next = { ...current };
  const fields = task && Array.isArray(task.options) ? task.options : [];
  for (const field of fields) {
    const available = choices && Array.isArray(choices[field.key]) ? choices[field.key] : null;
    if (!available) continue;
    const allowed = available.map((choice) => choiceValue(choice));
    const allowedSet = new Set(allowed);
    if (field.kind === 'multiselect') {
      const selected = (Array.isArray(current[field.key]) ? current[field.key] : [])
        .map(String)
        .filter((entry) => allowedSet.has(entry));
      let nextSelected = [...new Set(selected)];
      if (nextSelected.length === 0) {
        const defaults = Array.isArray(field.default) ? field.default.map(String) : [];
        nextSelected = defaults.filter((entry) => allowedSet.has(entry));
      }
      if (nextSelected.length === 0 && allowed.length > 0) nextSelected = [allowed[0]];
      next[field.key] = nextSelected;
    } else if (field.kind === 'select') {
      const currentValue = current[field.key] !== undefined ? String(current[field.key]) : '';
      if (allowedSet.has(currentValue)) {
        next[field.key] = currentValue;
      } else {
        const fallback = field.default !== undefined ? String(field.default) : allowed[0] || '';
        next[field.key] = allowedSet.has(fallback) ? fallback : allowed[0] || '';
      }
    }
  }
  return next;
}

function validationProblem(task, value, options, item) {
  if (!task || typeof task.validate !== 'function') return null;
  try {
    return task.validate(value, options, item);
  } catch {
    return 'annotate.annotationError';
  }
}

function payloadFitsKeepalive(value) {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length < 60_000;
  } catch {
    return false;
  }
}
