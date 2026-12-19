import { useEffect, useState, useRef, createContext, useContext } from 'react';
import { ArrowLeft, ArrowRight, Inbox, X } from 'lucide-react';
import { request } from './api.js';

export const Refresh = createContext(0);
export function useData(path, live = false) {
  const revision = useContext(Refresh);
  const [state, set] = useState({});
  const [tick, reload] = useState(0);
  useEffect(() => {
    if (!path) return;
    const c = new AbortController();
    let timer;
    async function load() {
      try {
        const data = await request(path, 'GET', undefined, c.signal);
        if (!c.signal.aborted) set({ path, data });
      } catch (error) {
        if (!c.signal.aborted) set({ path, error: error.message });
      } finally {
        if (live && !c.signal.aborted) timer = setTimeout(poll, 60000);
      }
    }
    function poll() {
      if (!document.hidden) load();
      else timer = setTimeout(poll, 60000);
    }
    load();
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, [path, revision, tick, live]);
  return { ...(state.path === path ? state : {}), reload: () => reload((v) => v + 1) };
}
export function Result({ query, children }) {
  if (query.error)
    return (
      <div role="alert">
        {query.error} <button onClick={query.reload}>Try again</button>
      </div>
    );
  if (!query.data)
    return (
      <div className="waiting" role="status">
        Loading workspace…
      </div>
    );
  return children(query.data);
}
export function Title({ title, hint, children }) {
  useEffect(() => {
    document.title = title + ' · DeployDesk';
  }, [title]);
  return (
    <header className="page-title">
      <div>
        <h1>{title}</h1>
        <p>{hint}</p>
      </div>
      {children}
    </header>
  );
}
export function Empty({ title, detail, children, icon: Icon = Inbox }) {
  return (
    <div className="empty">
      <Icon size={26} />
      <h3>{title}</h3>
      <p>{detail}</p>
      {children}
    </div>
  );
}
export function Badge({ value }) {
  return (
    <span className={'badge ' + value.replaceAll(' ', '-')}>
      <i />
      {value}
    </span>
  );
}
export function Pager({ data, onPage }) {
  const { page, limit, total } = data;
  if (page <= 1 && total <= limit) return null;
  return (
    <div className="pager">
      <button disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
        <ArrowLeft />
      </button>
      Page {page} of {Math.max(1, Math.ceil(total / limit))}
      <button
        disabled={page * limit >= total}
        onClick={() => onPage(page + 1)}
        aria-label="Next page"
      >
        <ArrowRight />
      </button>
    </div>
  );
}
export function Dialog({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="line">
        <h2>{title}</h2>
        <button aria-label="Close dialog" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Form({ submit, label, children, cancel, danger = false }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      await submit(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={send}>
      {children}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button disabled={busy} className={danger ? 'danger' : 'solid'}>
          {busy ? 'Please wait…' : label}
        </button>
      </div>
    </form>
  );
}
export function Input({ label, name, value = '', options, area = false, ...props }) {
  const Tag = options ? 'select' : area ? 'textarea' : 'input';
  return (
    <label>
      {label}
      <Tag name={name} defaultValue={value} {...props}>
        {options?.map((o) => {
          const [key, title] = Array.isArray(o) ? o : [o, o];
          return (
            <option key={key} value={key}>
              {title}
            </option>
          );
        })}
      </Tag>
    </label>
  );
}
export function Confirm({ title, detail, close, action }) {
  return (
    <Dialog title={title} close={close}>
      <Form label="Delete" danger cancel={close} submit={action}>
        <p>{detail}</p>
      </Form>
    </Dialog>
  );
}
export const when = (date) =>
  date
    ? new Date(date).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
export function duration(ms) {
  if (ms == null) return '—';
  if (ms > 0 && ms < 1000) return ms + ' ms';
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds < 60
    ? seconds + 's'
    : seconds < 3600
      ? Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's'
      : Math.floor(seconds / 3600) + 'h ' + Math.floor((seconds % 3600) / 60) + 'm';
}
