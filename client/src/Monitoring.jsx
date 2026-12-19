import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Activity, HeartPulse, Siren } from 'lucide-react';
import { Badge, Dialog, Empty, Pager, Result, Title, useData, when, duration } from './ui.jsx';
import { request } from './api.js';

export function Chart({ data, metric, unit }) {
  const [point, hover] = useState(null);
  const rows = data.series;
  const values = rows.map((r) => r[metric]).filter((v) => v != null);
  if (!values.length)
    return (
      <Empty
        icon={Activity}
        title="No measurements yet"
        detail="Completed checks with usable observations will appear here."
      />
    );
  const max = metric === 'uptime' ? 100 : Math.max(1, ...values);
  const xy = (value, index) => [10 + (460 * index) / (rows.length - 1), 125 - (112 * value) / max];
  const selected = rows[point];
  return (
    <div className="chart">
      <strong>
        {data[metric]}
        {unit}
      </strong>
      <small>
        {selected
          ? when(selected.at) +
            ' · ' +
            (selected[metric] === null ? 'No samples' : selected[metric] + unit)
          : data.observedBuckets + ' of ' + rows.length + ' intervals observed'}
      </small>
      <svg viewBox="0 0 480 140" role="img" aria-label={'Average ' + data[metric] + unit}>
        {[13, 41, 69, 97, 125].map((y) => (
          <path d={'M0 ' + y + ' H480'} key={y} stroke="#deebe5" strokeDasharray="5 4" />
        ))}
        {rows.map((r, i) => {
          const v = r[metric],
            prev = rows[i - 1]?.[metric];
          if (v === null) return null;
          const [x, y] = xy(v, i);
          return (
            <g key={i} stroke="#17775b" strokeWidth="3">
              {prev != null && (
                <line x1={xy(prev, i - 1)[0]} y1={xy(prev, i - 1)[1]} x2={x} y2={y} />
              )}
              <circle cx={x} cy={y} r={i === point ? 5 : 3} fill="white" />
            </g>
          );
        })}
        {rows.map((r, i) => (
          <rect
            key={i}
            x={xy(0, i)[0] - 10}
            width="21"
            height="140"
            fill="transparent"
            onMouseEnter={() => hover(i)}
            onMouseLeave={() => hover(null)}
          >
            <title>{when(r.at)}</title>
          </rect>
        ))}
      </svg>
      <div className="line">
        <small>{when(rows[0].at)}</small>
        <small>Now</small>
      </div>
      <details>
        <summary>View interval data</summary>
        {rows.map((r) => (
          <div key={r.at} className="line">
            <small>{when(r.at)}</small>
            <b>{r[metric] === null ? 'No samples' : r[metric] + unit}</b>
          </div>
        ))}
      </details>
    </div>
  );
}

function Check({ project, service, reload }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run() {
    setBusy(true);
    setError('');
    try {
      await request('/projects/' + project._id + '/health/check', 'POST', {
        serviceId: service._id,
      });
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button disabled={busy} onClick={run}>
        {busy ? 'Checking…' : 'Check now'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function Services({ project: p, reload }) {
  return (
    <section className="panel stack">
      <div className="line">
        <h2>{p.name}</h2>
        <Badge value={p.health} />
      </div>
      <p>
        {p.monitored} of {p.services} services monitored ·{' '}
        {p.environments.some((e) => e.type === 'production')
          ? 'Production takes priority'
          : 'All environments included'}
      </p>
      {p.environments.map((e) => (
        <div key={e._id} className="row stack">
          <div className="line">
            <strong>
              {e.name} · {e.type}
            </strong>
            <Badge value={e.health} />
          </div>
          {e.services.map((s) => (
            <div className="line row" key={s._id}>
              <div>
                <strong>{s.name}</strong>
                <p>
                  {s.lastCheck
                    ? [
                        when(s.lastCheck.checkedAt),
                        s.lastCheck.statusCode,
                        s.lastCheck.responseTimeMs != null
                          ? s.lastCheck.responseTimeMs + ' ms'
                          : null,
                        s.lastCheck.errorCategory,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'No observations'}
                </p>
              </div>
              <Badge value={s.health} />
              {s.canCheck && <Check project={p} service={s} reload={reload} />}
            </div>
          ))}
        </div>
      ))}
      <div className="line">
        <Link to={'/projects/' + p._id + '/environments'}>Manage services →</Link>
        <Link to={'/projects/' + p._id + '/analytics'}>Analytics →</Link>
      </div>
    </section>
  );
}
export function Monitoring() {
  const query = useData('/monitoring', true);
  return (
    <>
      <Title
        title="Monitoring"
        hint="Live service health from approved endpoints. Scheduled checks run every five minutes."
      />
      <Result query={query}>
        {({ projects }) => (
          <div className="stack">
            {!projects.length && (
              <div className="panel">
                <Empty
                  icon={HeartPulse}
                  title="No projects to monitor"
                  detail="Add a project and register its services."
                >
                  <Link to="/projects/new">New project →</Link>
                </Empty>
              </div>
            )}
            {projects.map((p) => (
              <Services key={p._id} project={p} reload={query.reload} />
            ))}
          </div>
        )}
      </Result>
    </>
  );
}
export function Analytics({ project }) {
  const [range, change] = useState('24h'),
    [serviceId, filter] = useState('');
  const query = useData(
    '/projects/' + project._id + '/analytics?' + new URLSearchParams({ range, serviceId }),
    true,
  );
  return (
    <>
      <div className="filters">
        <select aria-label="Time range" value={range} onChange={(e) => change(e.target.value)}>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
        </select>
        <select
          aria-label="Analytics service"
          value={serviceId}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All services</option>
          {project.environments.flatMap((e) =>
            e.services.map((s) => (
              <option key={s._id} value={s._id}>
                {e.name} · {s.name}
              </option>
            )),
          )}
        </select>
      </div>
      <Result query={query}>
        {(data) => (
          <div className="stack">
            <div className="split">
              <section className="panel">
                <h2>Observed uptime</h2>
                <Chart data={data} metric="uptime" unit="%" />
              </section>
              <section className="panel">
                <h2>Average response time</h2>
                <Chart data={data} metric="responseTimeMs" unit=" ms" />
              </section>
            </div>
            <p>
              {data.available} available {data.available === 1 ? 'response' : 'responses'} from{' '}
              {data.count} completed {data.count === 1 ? 'check' : 'checks'}. Gaps are excluded from
              uptime.
            </p>
            <div className="panel stack">
              <h2>Deployment success · All project history</h2>
              <p>
                {data.total
                  ? data.success +
                    ' of ' +
                    data.total +
                    (data.total === 1 ? ' deployment' : ' deployments') +
                    ' succeeded (' +
                    Math.round((data.success * 100) / data.total) +
                    '%)'
                  : 'No completed deployments'}
              </p>
            </div>
            <div className="panel stack">
              <h2>Recent recoveries · Retained history</h2>
              {data.incidents.map((r) => (
                <div className="line" key={r._id}>
                  <span>
                    {r.serviceName} · {when(r.incident.startedAt)}
                  </span>
                  <strong>
                    {duration(r.incident.durationMs)}
                    {r.incident.hasGaps ? ' (gaps)' : ''}
                  </strong>
                </div>
              ))}
              {!data.incidents.length && <p>No resolved incidents recorded.</p>}
            </div>
          </div>
        )}
      </Result>
    </>
  );
}

export function Incidents({ project }) {
  const [params] = useSearchParams();
  const [page, setPage] = useState(1),
    [status, setStatus] = useState(params.get('status') === 'open' ? 'open' : ''),
    [projectId, filter] = useState(''),
    [selected, select] = useState(null);
  const all = useData(project ? null : '/monitoring');
  const query = useData(
    (project ? '/projects/' + project._id : '') +
      '/incidents?' +
      new URLSearchParams({ page, status, projectId }),
    true,
  );
  return (
    <>
      {!project && (
        <Title title="Incidents" hint="Track observed downtime, recovery and monitoring gaps." />
      )}
      <div className="filters">
        <select
          aria-label="Incident status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All incidents</option>
          <option value="open">Open</option>
          <option value="resolved">Resolved</option>
          <option value="retired">Retired</option>
        </select>
        {!project && (
          <select
            aria-label="Incident project"
            value={projectId}
            onChange={(e) => {
              filter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All projects</option>
            {all.data?.projects.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <section className="panel stack">
        <Result query={query}>
          {(data) => (
            <>
              {!data.items.length && (
                <Empty
                  icon={Siren}
                  title="No incidents recorded"
                  detail="Detected outages will appear here."
                />
              )}
              {data.items.map((r) => (
                <button key={r._id} className="record" onClick={() => select(r)}>
                  <span>
                    <strong>
                      {r.serviceName} · {r.projectName}
                    </strong>
                    <small>
                      {r.environmentName} · {when(r.checkedAt)}
                    </small>
                  </span>
                  <Badge value={r.incident.status} />
                  <span>{duration(r.incident.durationMs)}</span>
                </button>
              ))}
              <Pager data={data} onPage={setPage} />
            </>
          )}
        </Result>
      </section>
      {selected && (
        <Dialog title={selected.serviceName + ' incident'} close={() => select(null)}>
          <dl>
            {Object.entries({
              Project: selected.projectName,
              Environment: selected.environmentName,
              Status: selected.incident.status,
              Failure: selected.errorCategory,
              Started: when(selected.checkedAt),
              'Last failure': when(selected.incident.lastFailedAt),
              'Failed checks': selected.incident.failedChecks,
              Recovered: when(selected.incident.recoveredAt),
              'Observed downtime': duration(selected.incident.durationMs),
            }).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <p>
            {selected.incident.hasGaps ||
            (selected.incident.status === 'open' &&
              Date.now() - new Date(selected.incident.lastFailedAt) > 900000)
              ? 'Monitoring gaps detected. Continuous downtime cannot be confirmed.'
              : 'Duration uses observed check times.'}
          </p>
        </Dialog>
      )}
    </>
  );
}
