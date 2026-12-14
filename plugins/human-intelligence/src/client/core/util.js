function cx() {
  const output = [];
  for (const value of arguments) {
    if (!value) continue;
    if (typeof value === 'string') output.push(value);
  }
  return output.join(' ');
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function uid(prefix) {
  return `${prefix || 'id'}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function hashTone(value, count) {
  let hash = 0;
  const text = String(value || '');
  for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  return count > 0 ? hash % count : 0;
}

function formatClock(seconds) {
  const value = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalTenths = Math.floor(value * 10 + 1e-6);
  const minutes = Math.floor(totalTenths / 600);
  const whole = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(minutes).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

function formatDate(timestamp) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  try {
    return new Date(timestamp).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function formatBytes(bytes) {
  const value = Number.isFinite(bytes) ? bytes : 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function splitTags(value) {
  if (Array.isArray(value)) {
    return value
      .filter((entry) => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  if (typeof value !== 'string') return [];
  const seen = new Set();
  const output = [];
  for (const entry of value.split(/[,，\n\r;；]+/)) {
    const label = entry.trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    output.push(label);
  }
  return output;
}

function readStringList(source, key, fallback) {
  if (source && Array.isArray(source[key])) {
    const list = source[key].filter((entry) => typeof entry === 'string' && entry.trim() !== '');
    if (list.length > 0) return list;
  }
  return Array.isArray(fallback) ? fallback : [];
}

function interpolate(message, params) {
  if (typeof message !== 'string' || !params) return message;
  return message.replace(/\{(\w+)\}/g, (match, name) =>
    params[name] === undefined || params[name] === null ? match : String(params[name]),
  );
}

/**
 * Plugin-local translator. It reads only the plugin's own dictionaries, so the
 * plugin language selector never depends on (or changes) the DSH locale.
 */
function makeLocalTranslator(language, dictionaries, fallbackLanguage) {
  const primary = dictionaries && dictionaries[language] ? dictionaries[language] : {};
  const secondary =
    dictionaries && dictionaries[fallbackLanguage] ? dictionaries[fallbackLanguage] : {};
  return (key, params) => {
    let value = primary[key];
    if (typeof value !== 'string') value = secondary[key];
    if (typeof value !== 'string') value = key;
    return params ? interpolate(value, params) : value;
  };
}

function mergeDictionaries(base, extra) {
  const output = { zh: { ...(base.zh || {}) }, en: { ...(base.en || {}) } };
  const languages = extra && typeof extra === 'object' ? Object.keys(extra) : [];
  for (const language of languages) {
    output[language] = output[language] || {};
    Object.assign(output[language], extra[language] || {});
  }
  return output;
}

function itemDisplayName(item, index) {
  const name = typeof item?.name === 'string' ? item.name.trim() : '';
  if (name) return name;
  return `#${index + 1}`;
}

function itemSummary(item) {
  if (!item) return '';
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  if (name) return name.slice(0, 90);
  if (typeof item.text === 'string') {
    return item.text.replace(/\s+/g, ' ').trim().slice(0, 90);
  }
  return '';
}

function itemSearchText(item) {
  if (!item || typeof item !== 'object') return '';
  const parts = [];
  if (typeof item.name === 'string') parts.push(item.name);
  if (typeof item.text === 'string') parts.push(item.text);
  if (item.media && typeof item.media === 'object') {
    if (typeof item.media.name === 'string') parts.push(item.media.name);
    if (typeof item.media.mime === 'string') parts.push(item.media.mime);
  }
  return parts.join('\n').toLowerCase();
}
