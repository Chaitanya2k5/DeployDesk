import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from './App.jsx';

const user = { id: '1', name: 'Sam Riley', email: 'sam@example.com' };
const reply = (status, payload) => new Response(payload ? JSON.stringify(payload) : null, { status });
const mount = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

const dashboard = {
  total: 0,
  services: 0,
  monitored: 0,
  active: 0,
  failures: 0,
  projects: [],
  recent: [],
  health: { healthy: 0, down: 0, degraded: 0 },
  stats: { count: 0, series: [] },
};
beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path) => (path === '/api/v1/auth/logout' ? reply(204) : reply(200, dashboard))),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('a private URL waits for verification, then redirects a guest to sign in', async () => {
  fetch.mockResolvedValueOnce(reply(401));
  mount('/dashboard');
  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/auth/me',
    expect.objectContaining({ credentials: 'same-origin' }),
  );
  expect(screen.queryByText(user.email)).not.toBeInTheDocument();
});

test('registration sends only the form fields and opens the account page', async () => {
  const actor = userEvent.setup();
  fetch.mockResolvedValueOnce(reply(401)).mockResolvedValueOnce(reply(201, { user }));
  mount('/login');
  await actor.click(await screen.findByRole('link', { name: 'Create account' }));
  await actor.type(screen.getByLabelText('Full name'), user.name);
  await actor.type(screen.getByLabelText('Email address'), user.email);
  const password = screen.getByLabelText('Password');
  expect(password).toHaveAttribute('type', 'password');
  await actor.type(password, 'example password');
  await actor.click(screen.getByRole('button', { name: 'Show password' }));
  expect(password).toHaveAttribute('type', 'text');
  await actor.click(screen.getByRole('button', { name: 'Create account' }));
  expect(await screen.findByText('Welcome, Sam Riley')).toBeInTheDocument();
  const [path, options] = fetch.mock.calls[1];
  expect(path).toBe('/api/v1/auth/register');
  expect(options.method).toBe('POST');
  expect(JSON.parse(options.body)).toEqual({
    name: user.name,
    email: user.email,
    password: 'example password',
  });
});

test('failed login displays the API error and a retry can succeed', async () => {
  const actor = userEvent.setup();
  fetch
    .mockResolvedValueOnce(reply(401))
    .mockResolvedValueOnce(reply(401, { message: 'Incorrect email or password.' }))
    .mockResolvedValueOnce(reply(200, { user }));
  mount('/login');
  await actor.type(await screen.findByLabelText('Email address'), user.email);
  await actor.type(screen.getByLabelText('Password'), 'example password');
  const submit = screen.getByRole('button', { name: 'Sign in' });
  await actor.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.');
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/v1/auth/login',
    expect.objectContaining({ method: 'POST' }),
  );
  await actor.click(submit);
  expect(await screen.findByText('Welcome, Sam Riley')).toBeInTheDocument();
});

test('a restored session bypasses registration and logout returns to login', async () => {
  const actor = userEvent.setup();
  fetch.mockResolvedValueOnce(reply(200, { user }));
  mount('/register');
  await screen.findByText('Create your first project');
  await actor.click(await screen.findByRole('button', { name: 'Sign out' }));
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/v1/auth/logout',
    expect.objectContaining({ method: 'POST' }),
  );
  expect(await screen.findByText('Welcome back')).toBeInTheDocument();
});

test('session lookup failure offers a retry without revealing private content', async () => {
  const actor = userEvent.setup();
  fetch.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(reply(200, { user }));
  mount('/dashboard');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach DeployDesk');
  await actor.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Welcome, Sam Riley')).toBeInTheDocument();
});
