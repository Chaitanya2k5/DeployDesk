export async function request(path, method = 'GET', data, signal) {
  let response;
  try {
    response = await fetch('/api/v1' + path, {
      credentials: 'same-origin',
      signal,
      method,
      ...(data && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
    });
  } catch {
    throw new Error('Could not reach DeployDesk. Check your connection and try again.');
  }
  if (response.status === 204 || (path === '/auth/me' && response.status === 401)) return null;
  const payload = await response.json().catch(() => null);
  if (response.status === 401 && !path.startsWith('/auth/'))
    window.dispatchEvent(new Event('session-expired'));
  if (!response.ok || !payload) {
    throw new Error(payload?.message || 'The server is unavailable. Please try again.');
  }
  return payload;
}

export async function auth(action, data, signal) {
  const result = await request('/auth/' + action, data ? 'POST' : 'GET', data, signal);
  return result?.user ?? null;
}
