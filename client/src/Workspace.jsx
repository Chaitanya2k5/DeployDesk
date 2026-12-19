import { useEffect, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Folders,
  Rocket,
  Activity,
  Siren,
  Blocks,
  LogOut,
  Menu,
  X,
  RefreshCw,
} from 'lucide-react';
import { auth } from './api.js';
import Integrations from './Integrations.jsx';
import { Dashboard } from './Dashboard.jsx';
import { Monitoring, Incidents } from './Monitoring.jsx';
import { Deployments } from './Deployments.jsx';
import { Refresh } from './ui.jsx';
import { Projects, Project, NewProject } from './Projects.jsx';
import './workspace.css';

const sections = [
  ['dashboard', 'Dashboard', LayoutDashboard],
  ['projects', 'Projects', Folders],
  ['deployments', 'Deployments', Rocket],
  ['monitoring', 'Monitoring', Activity],
  ['incidents', 'Incidents', Siren],
  ['integrations', 'Integrations', Blocks],
];
export default function Workspace({ user, onChange, brand }) {
  const [open, toggle] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const { pathname } = useLocation();
  const name = sections.find(([key]) => pathname.startsWith('/' + key))?.[1];
  useEffect(() => {
    toggle(false);
    window.scrollTo?.(0, 0);
  }, [pathname]);
  useEffect(() => {
    let controller;
    const expire = () => onChange(null);
    const focus = async () => {
      controller?.abort();
      const current = (controller = new AbortController());
      try {
        const next = await auth('me', undefined, current.signal);
        if (!current.signal.aborted) {
          setError('');
          onChange(next);
          refresh((n) => n + 1);
        }
      } catch (err) {
        if (!current.signal.aborted) setError(err.message);
      }
    };
    const escape = (e) => {
      if (e.key === 'Escape') toggle(false);
    };
    window.addEventListener('session-expired', expire);
    window.addEventListener('focus', focus);
    window.addEventListener('keydown', escape);
    return () => {
      controller?.abort();
      window.removeEventListener('focus', focus);
      window.removeEventListener('session-expired', expire);
      window.removeEventListener('keydown', escape);
    };
  }, [onChange]);
  async function logout() {
    setBusy(true);
    try {
      await auth('logout', {});
      onChange(null);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <div className="desk">
      {open && (
        <button className="veil" aria-label="Dismiss navigation" onClick={() => toggle(false)} />
      )}
      <aside className={open ? 'rail expanded' : 'rail'}>
        <div className="line">
          {brand}
          <button className="mobile" aria-label="Close navigation" onClick={() => toggle(false)}>
            <X />
          </button>
        </div>
        <nav aria-label="Workspace">
          {sections.map(([key, title, Icon]) => (
            <NavLink key={key} to={'/' + key} onClick={() => toggle(false)}>
              <Icon />
              {title}
            </NavLink>
          ))}
        </nav>
        <div className="profile">
          <b>{user.name.slice(0, 1).toUpperCase()}</b>
          <div>
            <strong>{user.name}</strong>
            <small>{user.email}</small>
          </div>
          <button title="Sign out" aria-label="Sign out" disabled={busy} onClick={logout}>
            <LogOut />
          </button>
        </div>
      </aside>
      <div className="workarea">
        <div className="top">
          <button className="mobile" onClick={() => toggle(true)} aria-label="Open navigation">
            <Menu />
          </button>
          <span>Workspace</span>
          <span className="divider">/</span>
          <strong>{name}</strong>
          <button
            className="refresh"
            title="Refresh data"
            aria-label="Refresh data"
            onClick={() => refresh((n) => n + 1)}
          >
            <RefreshCw />
          </button>
          <button className="mobile" onClick={logout} aria-label="Sign out of workspace">
            <LogOut />
          </button>
        </div>
        <main>
          {error && <p role="alert">{error}</p>}
          <Refresh.Provider value={revision}>
            <Routes>
              <Route path="/dashboard" element={<Dashboard user={user} />} />
              <Route path="/integrations" element={<Integrations user={user} />} />
              <Route path="/monitoring" element={<Monitoring />} />
              <Route path="/incidents" element={<Incidents />} />
              <Route path="/deployments" element={<Deployments />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/projects/new" element={<NewProject />} />
              <Route path="/projects/:id/*" element={<Project />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Refresh.Provider>
        </main>
      </div>
    </div>
  );
}
