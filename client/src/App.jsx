import { useEffect, useState, lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AuthForm from './AuthForm.jsx';
import { auth } from './api.js';

const Workspace = lazy(() => import('./Workspace.jsx'));

function Brand() {
  return (
    <div className="flex items-center gap-3 text-[1.45rem] font-extrabold tracking-[-.055em]">
      <img src="/mark.svg" alt="" width="38" height="38" />
      DeployDesk
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    auth('me', undefined, controller.signal)
      .then((current) => {
        if (!controller.signal.aborted) setUser(current);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [attempt]);

  if (user)
    return (
      <Suspense fallback={<p role="status">Loading workspace…</p>}>
        <Workspace key={user.id} user={user} onChange={setUser} brand={<Brand />} />
      </Suspense>
    );
  const home = <Navigate to="/login" replace />;
  return (
    <main className="shell">
      <aside className="hero" aria-label="DeployDesk">
        <Brand />
        <div className="hero-copy">
          <p>
            Your deployments,
            <br />
            <span>in one place.</span>
          </p>
        </div>
        <img className="art" src="/stack.svg" alt="" />
      </aside>
      <div className="content">
        {error ? (
          <div className="form-wrap">
            <p role="alert">{error}</p>
            <button
              className="primary"
              onClick={() => {
                setError('');
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </button>
          </div>
        ) : user === undefined ? (
          <p role="status">Checking your session…</p>
        ) : (
          <Routes>
            <Route path="/login" element={<AuthForm key="login" onSuccess={setUser} />} />
            <Route
              path="/register"
              element={<AuthForm key="register" register onSuccess={setUser} />}
            />

            <Route path="*" element={home} />
          </Routes>
        )}
      </div>
    </main>
  );
}
