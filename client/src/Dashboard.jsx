import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Folders,
  CircleCheck,
  TriangleAlert,
  Activity,
  ArrowUpRight,
  Radio,
  Rocket,
  Plus,
} from 'lucide-react';
import { Title, Result, useData, Badge, when } from './ui.jsx';
import { DeploymentDetails, DeploymentRows } from './Deployments.jsx';
import { Chart } from './Monitoring.jsx';

export function Stat({ title, value, detail, icon: Icon }) {
  return (
    <div className="panel stat">
      <div className="line">
        <span>{title}</span>
        {Icon && (
          <span className="stamp">
            <Icon />
          </span>
        )}
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}
export function Dashboard({ user }) {
  const query = useData('/dashboard', true);
  const [selected, select] = useState(null);
  return (
    <>
      <Title
        title={'Welcome, ' + user.name}
        hint="Project health and release activity across your workspace."
      >
        <Link className="solid" to="/projects/new">
          <Plus />
          New project
        </Link>
      </Title>
      <Result query={query}>
        {(d) => (
          <div className="stack">
            <div className="stats">
              <Stat
                title="Projects"
                icon={Folders}
                value={d.total}
                detail={d.services + ' registered service' + (d.services === 1 ? '' : 's')}
              />
              <Stat
                title="Healthy"
                icon={CircleCheck}
                value={d.health.healthy}
                detail={
                  d.monitored +
                  ' of ' +
                  d.services +
                  (d.services === 1 ? ' service' : ' services') +
                  ' monitored'
                }
              />
              <Stat
                title="Needs attention"
                icon={TriangleAlert}
                value={d.health.degraded + d.health.down}
                detail={d.health.degraded + ' degraded · ' + d.health.down + ' down'}
              />
              <Stat
                title="Observed uptime"
                icon={Activity}
                value={d.stats.count ? d.stats.uptime + '%' : '—'}
                detail={
                  d.stats.count + (d.stats.count === 1 ? ' check' : ' checks') + ' · Last 24 hours'
                }
              />
            </div>
            {!d.total && (
              <section className="welcome">
                <div>
                  <h2>Start with a project</h2>
                  <p>
                    Group your environments and services, then record a release or set up health
                    checks.
                  </p>
                  <Link to="/projects/new">
                    Create your first project <ArrowUpRight />
                  </Link>
                </div>
                <img src="/stack.svg" alt="" />
              </section>
            )}
            <div className="split">
              <section className="panel stack">
                <div className="line">
                  <h2>Project health</h2>
                  <Link to="/projects">All projects →</Link>
                </div>
                <div className="segments" aria-hidden="true">
                  {Object.entries(d.health).map(([key, n]) =>
                    n > 0 ? <div key={key} className={key} style={{ flex: n }} /> : null,
                  )}
                </div>
                <div className="legend">
                  {Object.entries(d.health).map(([key, n]) => (
                    <span key={key}>
                      <i className={key} />
                      {key} <b>{n}</b>
                    </span>
                  ))}
                </div>
                {d.projects.map((p) => (
                  <Link className="line row" key={p._id} to={'/projects/' + p._id}>
                    <div>
                      <strong>{p.name}</strong>
                      <small>
                        {p.monitored}/{p.services} services monitored
                      </small>
                    </div>
                    <Badge value={p.health} />
                  </Link>
                ))}
                {!d.total && <p>Health summaries will appear when you add a project.</p>}
              </section>
              <section className="panel stack">
                <div className="line">
                  <h2>Response time</h2>
                  <small>24 hours</small>
                </div>
                <Chart data={d.stats} metric="responseTimeMs" unit=" ms" />
                <div className="line row">
                  <small>
                    {d.lastCheck ? 'Last check ' + when(d.lastCheck) : 'No checks recorded'}
                  </small>
                  <Link to="/monitoring">Monitoring →</Link>
                </div>
              </section>
            </div>
            <div className="quick">
              <Link to="/incidents?status=open">
                <Radio />
                {d.active} active {d.active === 1 ? 'incident' : 'incidents'} <ArrowUpRight />
              </Link>
              <Link to="/deployments?status=failed&range=24h">
                <Rocket />
                {d.failures} failed {d.failures === 1 ? 'deployment' : 'deployments'} in 24h{' '}
                <ArrowUpRight />
              </Link>
            </div>
            <section className="panel stack">
              <div className="line">
                <h2>Recent deployments</h2>
                <Link to="/deployments">View all →</Link>
              </div>
              <DeploymentRows items={d.recent} select={select} />
            </section>
            {selected && (
              <DeploymentDetails
                record={selected}
                close={() => select(null)}
                reload={query.reload}
              />
            )}
          </div>
        )}
      </Result>
    </>
  );
}
