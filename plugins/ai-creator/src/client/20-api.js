/* ── api ───────────────────────────────────────────────────────────────
 * The panel talks to its Host half over the same-origin route the plugin
 * registers; every call is bounded to this plugin's prefix.
 */
const API = '/ai-creator-api';

async function apiJson(pathname, init) {
  const response = await fetch(API + pathname, Object.assign({ headers: { accept: 'application/json' } }, init));
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const message =
      payload && payload.error && typeof payload.error.message === 'string'
        ? payload.error.message
        : 'HTTP ' + response.status;
    throw new Error(message);
  }
  return payload;
}

const api = {
  state: () => apiJson('/state'),
  references: (params) => apiJson('/references?' + new URLSearchParams(params).toString()),
  reference: (id) => apiJson('/references/' + encodeURIComponent(id)),
  createProject: (body) =>
    apiJson('/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    }),
  openDirectory: (dir) =>
    apiJson('/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ dir }),
    }),
  settings: () => apiJson('/settings'),
  models: () => apiJson('/models'),
  saveSettings: (body) =>
    apiJson('/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    }),
  detail: (dir) => apiJson('/projects-detail?dir=' + encodeURIComponent(dir)),
  setActiveProject: (dir) =>
    apiJson('/active-project', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ dir }),
    }),
  text: (dir, path) => apiJson('/projects-text?' + new URLSearchParams({ dir, path }).toString()),
  fileUrl: (dir, path) => API + '/projects-file?' + new URLSearchParams({ dir, path }).toString(),
  listDirectory: (dir, path) => apiJson('/projects-list?' + new URLSearchParams({ dir, path }).toString()),
  deleteProject: (body) =>
    apiJson('/projects-delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    }),
  saveText: (body) =>
    apiJson('/projects-text-save', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    }),
  imageUrl: (id, thumb = false) => API + '/image/' + encodeURIComponent(id) + (thumb ? '?thumb=1' : ''),
};
