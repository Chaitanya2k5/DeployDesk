import { Analytics, Incidents, Services } from './Monitoring.jsx';
import { Deployments, DeploymentRows, DeploymentDetails } from './Deployments.jsx';
import Environments from './Environments.jsx';
import { useState } from 'react';
import { Link, Navigate, NavLink, useNavigate, useParams } from 'react-router-dom';
import { Plus, ArrowUpRight, FolderOpen, Pencil, Trash2, Search } from 'lucide-react';
import { Badge, Confirm, Empty, Form, Input, Pager, Result, Title, useData, when } from './ui.jsx';
import { request } from './api.js';

export const NewLink = () => (
  <Link className="solid" to="/projects/new">
    <Plus />
    New project
  </Link>
);
export function Projects() {
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(1);
  const query = useData('/projects?' + new URLSearchParams({ search, page }), true);
  return (
    <>
      <Title title="Projects" hint="Manage your applications, environments and services.">
        <NewLink />
      </Title>
      <div className="filters">
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search projects"
            maxLength={80}
            placeholder="Search projects"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </label>
      </div>
      <Result query={query}>
        {(data) => (
          <>
            {data.items.length ? (
              <div className="tiles">
                {data.items.map((p) => (
                  <Link to={'/projects/' + p._id} className="panel project-tile" key={p._id}>
                    <div className="line">
                      <span className="stamp">
                        <FolderOpen />
                      </span>
                      <Badge value={p.health || 'unmonitored'} />
                    </div>
                    <h2>{p.name}</h2>
                    <p>{p.description || p.framework || 'No description'}</p>
                    <div className="line">
                      <small>
                        {p.environments.length}{' '}
                        {p.environments.length === 1 ? 'environment' : 'environments'}
                      </small>
                      <ArrowUpRight />
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="panel">
                <Empty
                  title={search ? 'No matching projects' : 'No projects yet'}
                  detail={
                    search
                      ? 'Try another project name.'
                      : 'Create a project to start tracking deployments.'
                  }
                  icon={FolderOpen}
                >
                  {!search && <NewLink />}
                </Empty>
              </div>
            )}
            <Pager data={data} onPage={setPage} />
          </>
        )}
      </Result>
    </>
  );
}
export function NewProject({ project, reload }) {
  const navigate = useNavigate();
  const path = project ? '/projects/' + project._id : '/projects';
  async function save(data) {
    const { project: saved } = await request(path, project ? 'PATCH' : 'POST', data);
    reload?.();
    navigate('/projects/' + saved._id);
  }
  return (
    <>
      <Title
        title={project ? 'Edit project' : 'New project'}
        hint="Add project details. Keep passwords and access tokens out of these fields."
      />
      <div className="panel form-panel">
        <Form
          label={project ? 'Save changes' : 'Create project'}
          cancel={() => navigate(path)}
          submit={save}
        >
          <Input
            name="name"
            label="Project name"
            required
            minLength={2}
            maxLength={80}
            value={project?.name}
          />
          <Input
            name="description"
            label="Description"
            area
            rows={3}
            maxLength={500}
            value={project?.description}
          />
          <Input
            name="repositoryUrl"
            type="url"
            label="Repository URL"
            placeholder="https://"
            maxLength={500}
            value={project?.repositoryUrl}
          />
          <Input
            name="framework"
            label="Framework"
            placeholder="React, Express…"
            maxLength={80}
            value={project?.framework}
          />
        </Form>
      </div>
    </>
  );
}
function Activity({ project }) {
  const query = useData('/projects/' + project._id + '/deployments?limit=3', true);
  const [record, select] = useState(null);
  const active = useData('/projects/' + project._id + '/incidents?status=open&limit=1', true);
  return (
    <section className="panel stack">
      <div className="line">
        <h2>Recent activity</h2>
        <Link to={'/projects/' + project._id + '/incidents'}>
          {active.data ? active.data.total + ' open' : 'View'} incidents →
        </Link>
      </div>
      <Result query={query}>
        {(data) => <DeploymentRows items={data.items} select={select} />}
      </Result>
      {record && (
        <DeploymentDetails record={record} close={() => select(null)} reload={query.reload} />
      )}
    </section>
  );
}
const projectTabs = ['', 'environments', 'deployments', 'analytics', 'incidents'];
export function Project() {
  const { id, '*': tab } = useParams(),
    navigate = useNavigate();
  const [remove, setRemove] = useState(false);
  const path = '/projects/' + id;
  const query = useData(path, true);
  return (
    <Result query={query}>
      {({ project: p }) => {
        if (tab === 'edit') return <NewProject project={p} reload={query.reload} />;
        if (!projectTabs.includes(tab)) return <Navigate to={path} replace />;
        return (
          <>
            <Title title={p.name} hint={p.description || 'Project workspace'}>
              <div className="actions">
                <Link className="outline" to={path + '/edit'}>
                  <Pencil />
                  Edit project
                </Link>
                <button aria-label="Delete project" onClick={() => setRemove(true)}>
                  <Trash2 />
                </button>
              </div>
            </Title>
            <nav className="tabs">
              {projectTabs.map((key) => (
                <NavLink end key={key} to={path + (key ? '/' + key : '')}>
                  {key || 'Overview'}
                </NavLink>
              ))}
            </nav>
            {tab === 'environments' && <Environments project={p} reload={query.reload} />}
            {tab === 'analytics' && <Analytics project={p} />}
            {tab === 'incidents' && <Incidents project={p} />}
            {tab === 'deployments' && <Deployments project={p} />}
            {!tab && (
              <div className="stack">
                <div className="panel">
                  <div className="line">
                    <h2>Project details</h2>
                    <Badge value={p.health || 'unmonitored'} />
                  </div>
                  <dl>
                    {Object.entries({
                      Framework: p.framework,
                      Provider: p.provider,
                      Created: when(p.createdAt),
                      Updated: when(p.updatedAt),
                      Environments: p.environments.length,
                      Services: p.environments.reduce((n, e) => n + e.services.length, 0),
                    }).map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v === '' ? '—' : v}</dd>
                      </div>
                    ))}
                  </dl>
                  {p.repositoryUrl && (
                    <a href={p.repositoryUrl} rel="noreferrer" target="_blank">
                      Open repository ↗
                    </a>
                  )}
                </div>
                <Services project={p} reload={query.reload} />
                <Activity project={p} />
              </div>
            )}
            {remove && (
              <Confirm
                title={'Delete ' + p.name + '?'}
                detail="This permanently deletes its environments, services, deployments, checks and incidents."
                close={() => setRemove(false)}
                action={async () => {
                  await request(path, 'DELETE');
                  navigate('/projects', { replace: true });
                }}
              />
            )}
          </>
        );
      }}
    </Result>
  );
}
