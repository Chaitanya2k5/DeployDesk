import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Rocket, ChevronRight } from 'lucide-react';
import {
  Badge,
  Dialog,
  Empty,
  Form,
  Input,
  Pager,
  Result,
  Title,
  useData,
  when,
  duration,
} from './ui.jsx';
import { request } from './api.js';

const statuses = ['queued', 'running', 'success', 'failed', 'cancelled'];
export function DeploymentRows({ items, select }) {
  if (!items.length)
    return (
      <Empty
        icon={Rocket}
        title="No deployments recorded"
        detail="Record a release from a project's Deployments tab."
      />
    );
  return items.map((d) => (
    <button className="record" key={d._id} onClick={() => select(d)}>
      <span className="stamp">
        <Rocket />
      </span>
      <span>
        <strong>
          {d.projectName} · {d.version || d.branch || d._id.slice(-7)}
        </strong>
        <small>{d.environmentName} · Manual</small>
      </span>
      <Badge value={d.status} />
      <small>{when(d.createdAt)}</small>
      <ChevronRight />
    </button>
  ));
}
export function DeploymentDetails({ record: d, close, reload }) {
  const next = { queued: ['running', 'cancelled'], running: ['success', 'failed', 'cancelled'] }[
    d.status
  ];
  return (
    <Dialog title="Deployment details" close={close}>
      <dl>
        {Object.entries({
          Project: d.projectName,
          Environment: d.environmentName,
          Version: d.version,
          Branch: d.branch,
          Commit: d.commitHash,
          Source: d.source,
          Started: when(d.startedAt),
          Finished: when(d.finishedAt),
          Duration:
            d.startedAt && d.finishedAt
              ? duration(new Date(d.finishedAt) - new Date(d.startedAt))
              : '—',
        }).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
      </dl>
      {d.deploymentUrl && (
        <a href={d.deploymentUrl} target="_blank" rel="noreferrer">
          Open deployment ↗
        </a>
      )}
      <div className="stack">
        {d.history.map((h) => (
          <div key={h.status} className="line row">
            <Badge value={h.status} />
            <small>Recorded {when(h.at)}</small>
          </div>
        ))}
        {next && (
          <Form
            label="Update status"
            cancel={close}
            submit={async (data) => {
              await request('/deployments/' + d._id + '/status', 'PATCH', data);
              close();
              reload();
            }}
          >
            <Input name="status" label="New status" options={next} />
          </Form>
        )}
      </div>
    </Dialog>
  );
}
export function Deployments({ project }) {
  const [params] = useSearchParams();
  const [range, setRange] = useState(params.get('range') === '24h' ? '24h' : '');
  const [record, select] = useState(null),
    [adding, setAdding] = useState(false),
    [status, filter] = useState(params.get('status') === 'failed' ? 'failed' : ''),
    [page, setPage] = useState(1);
  const base = (project ? '/projects/' + project._id : '') + '/deployments';
  const query = useData(base + '?' + new URLSearchParams({ page, status, range }), true);
  async function save(data) {
    for (const key of ['startedAt', 'finishedAt'])
      if (data[key]) data[key] = new Date(data[key]).toISOString();
    await request(base, 'POST', data);
    setAdding(false);
    filter('');
    setRange('');
    setPage(1);
    query.reload();
  }
  return (
    <>
      {!project && (
        <Title
          title="Deployments"
          hint="Release history across your projects. Record deployments from a project."
        />
      )}
      <div className="line filters">
        <select
          aria-label="Filter deployments"
          value={status}
          onChange={(e) => {
            filter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {statuses.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {range && (
          <button
            onClick={() => {
              setRange('');
              setPage(1);
            }}
          >
            Last 24h ×
          </button>
        )}
        {project &&
          (project.environments.length ? (
            <button className="solid" onClick={() => setAdding(true)}>
              <Plus />
              Record deployment
            </button>
          ) : (
            <Link to={'/projects/' + project._id + '/environments'}>Add an environment first →</Link>
          ))}
      </div>
      <div className="panel stack">
        <Result query={query}>
          {(data) => (
            <>
              <DeploymentRows items={data.items} select={select} />
              <Pager data={data} onPage={setPage} />
            </>
          )}
        </Result>
      </div>
      {record && <DeploymentDetails record={record} close={() => select(null)} reload={query.reload} />}
      {adding && (
        <Dialog title="Record deployment" close={() => setAdding(false)}>
          <Form label="Record deployment" cancel={() => setAdding(false)} submit={save}>
            <p>Manual record only. This action does not deploy code.</p>
            <Input
              name="environmentId"
              label="Environment"
              options={project.environments.map((e) => [e._id, e.name])}
            />
            <Input name="status" label="Deployment status" options={statuses} />
            <Input name="version" label="Release version" maxLength={80} />
            <Input name="branch" label="Branch" maxLength={80} />
            <Input name="commitHash" label="Commit hash" pattern="[0-9A-Fa-f]{7,64}" />
            <Input name="deploymentUrl" label="Deployment URL" type="url" />
            <Input name="startedAt" label="Started at (local)" type="datetime-local" />
            <Input name="finishedAt" label="Finished at (local)" type="datetime-local" />
          </Form>
        </Dialog>
      )}
    </>
  );
}
