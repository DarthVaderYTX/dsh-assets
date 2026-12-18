/* ── api ───────────────────────────────────────────────────────────────
 * The panel talks to its Host half over the same-origin route the plugin
 * registers; every call is bounded to this plugin's prefix. No provider or
 * credential is ever contacted directly from the browser.
 */
const API = '/ai-video-api';

function apiErrorFrom(status, payload, fallback) {
  const info = payload && typeof payload === 'object' && payload.error && typeof payload.error === 'object' ? payload.error : {};
  const error = new Error(typeof info.message === 'string' && info.message ? info.message : fallback || 'HTTP ' + status);
  error.status = status;
  error.code = typeof info.code === 'string' ? info.code : 'http-error';
  error.details = info.details;
  return error;
}

async function apiRequest(pathname, options) {
  const opts = options || {};
  const method = opts.method || 'GET';
  const headers = Object.assign({ accept: 'application/json' }, opts.headers || {});
  const init = { method, headers, credentials: 'same-origin' };
  if (opts.raw !== undefined) {
    init.body = opts.raw;
  } else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(opts.body);
  }
  let response;
  try {
    response = await fetch(API + pathname, init);
  } catch (cause) {
    const error = new Error(cause && cause.message ? cause.message : 'Network error');
    error.status = 0;
    error.code = 'network-error';
    throw error;
  }
  const text = await response.text().catch(() => '');
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!response.ok) throw apiErrorFrom(response.status, payload, 'HTTP ' + response.status);
  return payload;
}

function apiGet(pathname) {
  return apiRequest(pathname);
}

function apiSend(method, pathname, body) {
  return apiRequest(pathname, { method, body: body === undefined ? {} : body });
}

const enc = (value) => encodeURIComponent(String(value));

const api = {
  overview: () => apiGet('/overview'),
  project: (id) => apiGet('/projects/' + enc(id)),
  projectStatus: (id) => apiGet('/projects/' + enc(id) + '/status'),
  createProject: (body) => apiSend('POST', '/projects', body),
  updateProject: (id, body) => apiSend('PATCH', '/projects/' + enc(id), body),
  deleteProject: (id) => apiSend('DELETE', '/projects/' + enc(id)),
  breakdown: (id) => apiSend('POST', '/projects/' + enc(id) + '/breakdown', {}),
  restoreStoryboard: (id) => apiSend('POST', '/projects/' + enc(id) + '/restore-storyboard', {}),
  promptPreview: (projectId, shotId) =>
    apiSend('POST', '/projects/' + enc(projectId) + '/shots/' + enc(shotId) + '/prompt-preview', {}),
  planDurations: (projectId, shotIds) =>
    apiSend('POST', '/projects/' + enc(projectId) + '/durations/plan', { shotIds: Array.isArray(shotIds) ? shotIds : [] }),
  createGenerations: (projectId, shotIds) => apiSend('POST', '/projects/' + enc(projectId) + '/generations', { shotIds }),
  activateGeneration: (projectId, shotId, generationId, kind) =>
    apiSend('POST', '/projects/' + enc(projectId) + '/shots/' + enc(shotId) + '/generations/' + enc(generationId) + '/activate', kind ? { kind } : {}),
  deleteGeneration: (projectId, shotId, generationId) =>
    apiSend('DELETE', '/projects/' + enc(projectId) + '/shots/' + enc(shotId) + '/generations/' + enc(generationId)),
  cancelJob: (jobId) => apiSend('POST', '/jobs/' + enc(jobId) + '/cancel', {}),
  retryJob: (jobId) => apiSend('POST', '/jobs/' + enc(jobId) + '/retry', {}),
  assets: () => apiGet('/assets'),
  tags: () => apiGet('/tags'),
  removeTag: (name) => apiSend('POST', '/tags/remove', { name }),
  asset: (id) => apiGet('/assets/' + enc(id)),
  createAsset: (body) => apiSend('POST', '/assets', body),
  updateAsset: (id, body) => apiSend('PATCH', '/assets/' + enc(id), body),
  deleteAsset: (id) => apiSend('DELETE', '/assets/' + enc(id)),
  uploadAssetMedia: (assetId, file, meta) => {
    const params = new URLSearchParams();
    params.set('mediaKind', meta.mediaKind);
    params.set('filename', meta.filename);
    if (meta.role) params.set('role', meta.role);
    if (meta.caption) params.set('caption', meta.caption);
    if (meta.primary) params.set('primary', '1');
    const contentType = meta.contentType || file.type || 'application/octet-stream';
    return apiRequest('/assets/' + enc(assetId) + '/media?' + params.toString(), {
      method: 'POST',
      headers: { 'content-type': contentType },
      raw: file,
    });
  },
  updateAssetMedia: (assetId, mediaId, body) =>
    apiSend('PATCH', '/assets/' + enc(assetId) + '/media/' + enc(mediaId), body),
  deleteAssetMedia: (assetId, mediaId) => apiSend('DELETE', '/assets/' + enc(assetId) + '/media/' + enc(mediaId)),
  engine: () => apiGet('/engine'),
  saveEngine: (body) => apiSend('PATCH', '/engine', body),
};
