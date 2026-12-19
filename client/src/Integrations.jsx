import { useState } from 'react';
import { Triangle, Database, Layers, GitBranch, Cloud, Activity } from 'lucide-react';
import { request } from './api.js';
import { Title, Result, useData, Input, Form, Dialog, Badge, when } from './ui.jsx';

const details = {
  vercel: [Triangle, 'Verify Vercel account access.'],
  supabase: [Database, 'Verify organization read access with a management token.'],
  redis: [Layers, 'Check a managed Upstash Redis database with REST PING.'],
  github: [GitBranch, 'Verify your authenticated GitHub user.'],
  render: [Cloud, 'Verify read access to your Render service list.'],
};
export default function Integrations({ user }) {
  const query = useData('/integrations');
  const [dialog, set] = useState(null);
  const close = () => set(null);
  const { item, action } = dialog || {};
  async function save(data) {
    const path = '/integrations/' + item.id;
    if (action === 'Disconnect') await request(path, 'DELETE');
    else if (action === 'Verify') await request(path + '/verify', 'POST', {});
    else await request(path, 'POST', data);
    close();
    query.reload();
  }
  return (
    <>
      <Title
        title="Integrations"
        hint="Manage read-only connection checks. Automatic synchronization and deployment execution are unavailable."
      />
      <Result query={query}>
        {({ items, enabled, targets }) => (
          <div className="stack">
            {!enabled && (
              <p role="alert">
                The server needs an integration encryption key before it can store tokens.
              </p>
            )}
            <div className="tiles">
              {items.map((p) => {
                const [Icon, description] = details[p.id];
                return (
                  <section className="panel stack" key={p.id}>
                    <div className="line">
                      <span className="stamp">
                        <Icon />
                      </span>
                      <Badge value={p.status} />
                    </div>
                    <h2>{p.name}</h2>
                    <p>{description}</p>
                    <small>
                      {p.checkedAt ? 'Last checked ' + when(p.checkedAt) : 'No verified connection'}
                    </small>
                    <div className="actions">
                      <button
                        className="solid"
                        disabled={!enabled}
                        onClick={() => set({ item: p, action: p.saved ? 'Replace' : 'Connect' })}
                      >
                        {p.saved ? 'Replace' : 'Connect'}
                      </button>
                      {p.saved && (
                        <>
                          <button
                            disabled={!enabled}
                            onClick={() => set({ item: p, action: 'Verify' })}
                          >
                            Verify
                          </button>
                          <button onClick={() => set({ item: p, action: 'Disconnect' })}>
                            Disconnect
                          </button>
                        </>
                      )}
                    </div>
                  </section>
                );
              })}
              <section className="panel stack">
                <div className="line">
                  <span className="stamp">
                    <Activity />
                  </span>
                  <Badge value={targets ? 'configured' : 'configuration required'} />
                </div>
                <h2>HTTP monitoring</h2>
                <p>
                  {targets} approved {targets === 1 ? 'target' : 'targets'}. Assign targets in
                  project environments.
                </p>
                <small>
                  Account ID for server configuration
                  <br />
                  {user.id}
                </small>
              </section>
            </div>
            <p>
              Connection status reflects the last verification. Disconnecting deletes the stored
              token from DeployDesk. Revoke access at the provider when needed.
            </p>
          </div>
        )}
      </Result>
      {item && (
        <Dialog title={action + ' ' + item.name} close={close}>
          <Form label={action} submit={save} cancel={close} danger={action === 'Disconnect'}>
            {action === 'Disconnect' ? (
              <p>Delete this encrypted credential from DeployDesk?</p>
            ) : action === 'Verify' ? (
              <p>Run a read-only connection check now?</p>
            ) : (
              <>
                <p>
                  Use a dedicated least-privilege token. DeployDesk verifies access before storing
                  it encrypted.
                </p>
                {item.id === 'redis' && (
                  <Input
                    label="Upstash REST hostname"
                    name="host"
                    required
                    value={item.host}
                    placeholder="database.upstash.io"
                  />
                )}
                <Input
                  label="Access token"
                  name="token"
                  type="password"
                  autoComplete="off"
                  minLength={8}
                  maxLength={4096}
                  required
                />
              </>
            )}
          </Form>
        </Dialog>
      )}
    </>
  );
}
