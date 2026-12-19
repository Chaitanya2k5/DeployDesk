import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from './App.jsx';
import { Chart, Services } from './Monitoring.jsx';
import { DeploymentDetails } from './Deployments.jsx';
import { request } from './api.js';
import { duration } from './ui.jsx';

const user = { id: 'abc', name: 'Alex', email: 'test@example.org' };
const project = {
  _id: 'one',
  name: 'Billing',
  health: 'unmonitored',
  environments: [],
  services: 0,
  monitored: 0,
};
const empty = { items: [], page: 1, limit: 12, total: 0 };
const metrics = {
  total: 0,
  projects: [],
  recent: [],
  health: { healthy: 0, unknown: 0, unmonitored: 0, down: 0, degraded: 0 },
  stats: { series: [], count: 0, uptime: null },
  active: 0,
  services: 0,
  monitored: 0,
  failures: 0,
};
const integrations = ['GitHub', 'Vercel', 'Supabase', 'Redis', 'Render'].map((name) => ({
  id: name.toLowerCase(),
  name,
  status: 'not connected',
}));
const reply = (body, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status });
function mount(path, respond, guest = false) {
  const calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options) => {
      if (url === '/api/v1/auth/me') return guest ? reply({}, 401) : reply({ user });
      const route = url.slice(7);
      calls.push([route, options.method, options.body && JSON.parse(options.body)]);
      if (respond) return respond(route, options);
      if (route === '/dashboard') return reply(metrics);
      if (route === '/projects/one') return reply({ project });
      if (route === '/monitoring') return reply({ projects: [] });
      if (route === '/integrations')
        return reply({ items: integrations, enabled: true, targets: 0 });
      if (route.includes('analytics'))
        return reply({ ...metrics.stats, available: 0, incidents: [] });
      return reply(empty);
    }),
  );
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return calls;
}
beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

for (const path of [
  '/projects',
  '/projects/new',
  '/projects/one',
  '/monitoring',
  '/incidents',
  '/integrations',
  '/deployments',
  '/projects/one/analytics',
]) {
  test('guests cannot load ' + path, async () => {
    const calls = mount(path, null, true);
    expect(await screen.findByText('Welcome back')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });
}
for (const [path, message] of [
  ['/projects', 'No projects yet'],
  ['/projects/new', 'Create project'],
  ['/projects/one', 'Project details'],
  ['/projects/one/edit', 'Save changes'],
  ['/projects/one/environments', 'Add your first environment'],
  ['/projects/one/deployments', 'Add an environment first →'],
  ['/projects/one/analytics', 'No completed deployments'],
  ['/monitoring', 'No projects to monitor'],
  ['/deployments', 'No deployments recorded'],
  ['/incidents', 'No incidents recorded'],
  ['/dashboard', 'Start with a project'],
]) {
  test('renders genuine empty state or form at ' + path, async () => {
    mount(path);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText('100%')).not.toBeInTheDocument();
  });
}
test('session revocation clears the workspace', async () => {
  mount('/dashboard', () => reply({}, 401));
  expect(await screen.findByText('Welcome back')).toBeInTheDocument();
  expect(screen.queryByText('Welcome, Alex')).not.toBeInTheDocument();
});
test('transient API failures can be retried', async () => {
  let error = true;
  mount('/projects', () => (error ? reply({ message: 'Try later' }, 503) : reply(empty)));
  expect(await screen.findByRole('alert')).toHaveTextContent('Try later');
  error = false;
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No projects yet')).toBeInTheDocument();
});
test('dashboard uses observed data and links to filtered failures', async () => {
  mount('/dashboard', () =>
    reply({
      ...metrics,
      total: 2,
      health: { healthy: 1, down: 1, degraded: 0 },
      active: 1,
      failures: 2,
      stats: { series: [], count: 4, uptime: 75 },
    }),
  );
  expect(await screen.findByText('75%')).toBeInTheDocument();
  expect(screen.getByText('1 active incident')).toHaveAttribute('href', '/incidents?status=open');
  expect(screen.getByText('2 failed deployments in 24h')).toHaveAttribute(
    'href',
    '/deployments?status=failed&range=24h',
  );
});
test('search safely encodes project names', async () => {
  const calls = mount('/projects');
  await userEvent.type(await screen.findByRole('searchbox'), 'a&b');
  await waitFor(() => expect(calls.at(-1)[0]).toContain('search=a%26b'));
});
test('project creation shows a duplicate error and preserves entered data', async () => {
  const calls = mount('/projects/new', () => reply({ message: 'Already exists' }, 409));
  const input = await screen.findByLabelText('Project name');
  await userEvent.type(input, 'Billing');
  await userEvent.click(screen.getByText('Create project'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Already exists');
  expect(input).toHaveValue('Billing');
  expect(calls[0][1]).toEqual('POST');
  expect(calls[0][2]).not.toHaveProperty('owner');
});
test('an unknown project tab returns to the owned project overview', async () => {
  mount('/projects/one/missing');
  expect(await screen.findByText('Project details')).toBeInTheDocument();
});
test('cancelling delete keeps the project intact', async () => {
  const calls = mount('/projects/one');
  await userEvent.click(await screen.findByLabelText('Delete project'));
  expect(screen.getByRole('dialog')).toHaveTextContent('Delete Billing?');
  await userEvent.click(screen.getByText('Cancel'));
  expect(calls.every(([, method]) => method === 'GET')).toBe(true);
});
test('environment creation posts name and type to the selected project', async () => {
  const calls = mount('/projects/one/environments');
  await userEvent.click(await screen.findByText('Add environment'));
  await userEvent.type(screen.getByLabelText('Name'), 'Stage');
  await userEvent.selectOptions(screen.getByRole('combobox'), 'staging');
  await userEvent.click(screen.getByText('Create environment'));
  expect(calls).toContainEqual([
    '/projects/one/environments',
    'POST',
    expect.objectContaining({ name: 'Stage', type: 'staging' }),
  ]);
});
test('short observations keep their duration and missing times stay unknown', () => {
  expect(duration(null)).toBe('—');
  expect(duration(240)).toBe('240 ms');
  expect(duration(1000)).toBe('1s');
});
test('manual check submits only a registered service ID', async () => {
  const reload = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => reply({ sample: {} })),
  );
  render(
    <MemoryRouter>
      <Services
        project={{
          ...project,
          environments: [
            {
              _id: 'e',
              name: 'Test',
              health: 'unknown',
              services: [{ _id: 's', name: 'Web', health: 'unknown', canCheck: true }],
            },
          ],
        }}
        reload={reload}
      />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByText('Check now'));
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/projects/one/health/check',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ serviceId: 's' }) }),
  );
  expect(reload).toHaveBeenCalledOnce();
});
test('incident list filters by state and retains project selection', async () => {
  const calls = mount('/incidents', (route) =>
    reply(route === '/monitoring' ? { projects: [project] } : empty),
  );
  await screen.findByText('Billing');
  await userEvent.selectOptions(screen.getByLabelText('Incident project'), 'one');
  await userEvent.selectOptions(screen.getByLabelText('Incident status'), 'resolved');
  expect(calls.at(-1)[0]).toContain('status=resolved&projectId=one');
});
test('time range reloads project analytics', async () => {
  const calls = mount('/projects/one/analytics');
  await userEvent.selectOptions(await screen.findByLabelText('Time range'), '30d');
  expect(calls.at(-1)[0]).toContain('range=30d');
});
for (const { name } of integrations) {
  test(name + ' connection cannot be inferred from a provider label', async () => {
    mount('/integrations');
    const card = (await screen.findByText(name)).closest('section');
    expect(within(card).getByText('not connected')).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Connect' })).toBeEnabled();
  });
}
test('integration controls disabled when encryption key is unavailable', async () => {
  mount('/integrations', () => reply({ items: integrations, enabled: false, targets: 0 }));
  await screen.findByText('GitHub');
  expect(screen.getAllByText('Connect').every((button) => button.disabled)).toBe(true);
});
test('credential input is masked and only sent in the connection body', async () => {
  const calls = mount('/integrations', (route, options) =>
    options.method === 'GET'
      ? reply({ items: integrations, enabled: true, targets: 0 })
      : reply(null, 204),
  );
  await userEvent.click(
    within((await screen.findByText('GitHub')).closest('section')).getByText('Connect'),
  );
  const input = screen.getByLabelText('Access token');
  expect(input).toHaveAttribute('type', 'password');
  await userEvent.type(input, 'test-only-value');
  await userEvent.click(within(screen.getByRole('dialog')).getByText('Connect'));
  expect(calls[1]).toEqual(['/integrations/github', 'POST', { token: 'test-only-value' }]);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
for (const status of ['queued', 'running', 'success', 'failed', 'cancelled']) {
  test('status actions for ' + status, () => {
    render(<DeploymentDetails record={{ status, history: [{ status }], source: 'manual' }} />);
    const update = screen.queryByText('Update status');
    if (['queued', 'running'].includes(status)) expect(update).toBeVisible();
    else expect(update).toBeNull();
  });
}
test('charts show gaps and support an accessible interval listing', () => {
  const data = {
    observedBuckets: 2,
    uptime: 50,
    series: [
      { at: 1, uptime: 0 },
      { at: 2, uptime: null },
      { at: 3, uptime: 100 },
    ],
  };
  render(<Chart data={data} metric="uptime" unit="%" />);
  expect(screen.getByRole('img').querySelectorAll('line')).toHaveLength(0);
  expect(screen.getByText('No samples')).toBeInTheDocument();
});
for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
  test(method + ' uses same-origin cookies and versioned routes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => reply(null, 204)),
    );
    await request('/projects', method, method === 'POST' || method === 'PATCH' ? {} : undefined);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/projects',
      expect.objectContaining({ credentials: 'same-origin', method }),
    );
  });
}
for (const state of ['loading', 'failed', 'removed', 'approved']) {
  test('editing a service preserves monitoring when targets are ' + state, async () => {
    const service = {
      _id: 's',
      name: 'Web',
      type: 'frontend',
      monitoringEnabled: true,
      monitorTargetId: 'api',
    };
    const env = { _id: 'e', name: 'Live', type: 'production', services: [service] };
    const calls = mount('/projects/one/environments', (route) => {
      if (!route.endsWith('/targets'))
        return reply({ project: { ...project, environments: [env] } });
      if (state === 'loading') return new Promise(() => {});
      if (state === 'failed') return reply({ message: 'Unavailable' }, 503);
      return reply({ items: state === 'approved' ? [{ id: 'api', label: 'Public API' }] : [] });
    });
    await userEvent.click(await screen.findByLabelText('Edit Web'));
    const select = screen.getByLabelText('Health monitoring');
    expect(select).toHaveValue('api');
    if (['loading', 'failed'].includes(state)) expect(select).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Name'), ' App');
    await userEvent.click(screen.getByText('Save changes'));
    expect(calls).toContainEqual([
      '/projects/one/environments/e/services/s',
      'PATCH',
      { name: 'Web App', type: 'frontend' },
    ]);
  });
}
