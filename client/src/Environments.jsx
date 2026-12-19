import { useState } from 'react';
import { Plus, Layers, Pencil, Trash2 } from 'lucide-react';
import { Badge, Confirm, Dialog, Empty, Form, Input, useData } from './ui.jsx';
import { request } from './api.js';

export default function Environments({ project, reload }) {
  const [dialog, setDialog] = useState(null);
  const base = '/projects/' + project._id;
  const targets = useData(base + '/targets');
  const rows = project.environments;
  const close = () => setDialog(null);
  const { env, service, deleting } = dialog || {};
  const item = service || env;
  const selectedTarget = service?.monitoringEnabled ? service.monitorTargetId : '';
  const approved = (targets.data?.items || []).filter(
    (t) => !service?.monitorTargetId || service.monitorTargetId === t.id,
  );
  const kind = service ? 'service' : 'environment';
  const label = (item?._id ? 'Edit ' : 'Add ') + kind;
  const url =
    base +
    '/environments' +
    (env?._id ? '/' + env._id : '') +
    (service ? '/services' + (service._id ? '/' + service._id : '') : '');
  async function save(values) {
    if (service && !deleting && 'monitorTargetId' in values) {
      if (values.monitorTargetId === selectedTarget) delete values.monitorTargetId;
      else values.monitoringEnabled = !!values.monitorTargetId;
    }
    await request(url, deleting ? 'DELETE' : item._id ? 'PATCH' : 'POST', values);
    close();
    reload();
  }
  function controls(env, service) {
    const name = (service || env).name;
    return (
      <div className="actions">
        <button aria-label={'Edit ' + name} onClick={() => setDialog({ env, service })}>
          <Pencil />
        </button>
        <button
          aria-label={'Delete ' + name}
          onClick={() => setDialog({ env, service, deleting: true })}
        >
          <Trash2 />
        </button>
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="line">
        <h2>Environments</h2>
        <button className="solid" onClick={() => setDialog({ env: {} })}>
          <Plus />
          Add environment
        </button>
      </div>
      {!rows.length && (
        <div className="panel">
          <Empty
            icon={Layers}
            title="Add your first environment"
            detail="Group services by development, staging or production."
          />
        </div>
      )}
      {rows.map((e) => (
        <section className="panel stack" key={e._id}>
          <div className="line">
            <div>
              <h2>{e.name}</h2>
              <p>{[e.type, e.branch].filter(Boolean).join(' · ')}</p>
              {e.url && (
                <a href={e.url} target="_blank" rel="noreferrer">
                  {e.url}
                </a>
              )}
            </div>
            <Badge value={e.health || 'unmonitored'} />
            {controls(e)}
          </div>
          {e.services.map((s) => (
            <div className="line row" key={s._id}>
              <div>
                <strong>{s.name}</strong>
                <p>{s.type}</p>
              </div>
              <Badge value={s.health || 'not configured'} />
              {controls(e, s)}
            </div>
          ))}
          <div>
            <button onClick={() => setDialog({ env: e, service: {} })}>
              <Plus />
              Add service
            </button>
          </div>
        </section>
      ))}
      {deleting ? (
        <Confirm
          title={'Delete ' + item.name + '?'}
          detail="Monitoring will stop. Historical observations and deployments will retain their original labels."
          close={close}
          action={() => save()}
        />
      ) : (
        dialog && (
          <Dialog title={label} close={close}>
            <Form label={item._id ? 'Save changes' : 'Create ' + kind} submit={save} cancel={close}>
              <Input name="name" label="Name" required value={item.name} maxLength={80} />
              <Input
                name="type"
                label="Type"
                options={
                  service
                    ? ['frontend', 'backend', 'database', 'cache', 'other']
                    : ['development', 'staging', 'production', 'custom']
                }
                value={item.type}
              />
              {service ? (
                <>
                  <Input
                    name="monitorTargetId"
                    label="Health monitoring"
                    disabled={!targets.data}
                    value={selectedTarget}
                    options={[
                      ['', 'Off'],
                      ...(selectedTarget && !approved.length
                        ? [[selectedTarget, targets.data ? 'Target unavailable' : 'Current target']]
                        : []),
                      ...approved.map((t) => [t.id, t.label]),
                    ]}
                  />
                  {targets.error ? (
                    <p role="alert">{targets.error}</p>
                  ) : !targets.data ? (
                    <p>Loading monitoring targets…</p>
                  ) : (
                    <p>
                      {approved.length
                        ? 'Use an approved endpoint. A new target requires a new service.'
                        : item.monitorTargetId
                          ? 'This target is unavailable. Check the server configuration.'
                          : 'No approved targets for this account. Configure monitoring on the server to enable checks.'}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <Input name="branch" label="Git branch" maxLength={80} value={item.branch} />
                  <Input
                    name="url"
                    label="Application URL"
                    type="url"
                    placeholder="https://"
                    value={item.url}
                  />
                </>
              )}
            </Form>
          </Dialog>
        )
      )}
    </div>
  );
}
