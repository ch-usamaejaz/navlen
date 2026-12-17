// The API client. Errors carry the server's message.

export async function api(path, init = {}) {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(body?.message || `${init.method || 'GET'} ${path} failed (${res.status})`), { code: body?.error });
  return body;
}

const send = (method) => (path, body) => api(path, { method, body: JSON.stringify(body ?? {}) });
export const post = send('POST');
export const put = send('PUT');
export const patch = send('PATCH');
export const del = (path) => api(path, { method: 'DELETE' });

/** Save a job's notes, also while the page is being closed. */
export const saveNotes = (id, applicationNotes) => api(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify({ applicationNotes }), keepalive: applicationNotes.length < 15_000 });

/** Change a job's status, notes or follow-up; resolves to the updated job. */
export const patchJob = (id, body) => patch(`/jobs/${id}`, body);
