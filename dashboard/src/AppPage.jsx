import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, socket } from './api.js';
import EnvVars from './EnvVars.jsx';
import { AppLog, BuildLog } from './Logs.jsx';
import Status from './Status.jsx';

const IN_PROGRESS = ['queued', 'building', 'starting'];

export default function AppPage({ onDeleted }) {
  const { id } = useParams();
  // The key resets all state when switching between apps
  return <Details key={id} id={id} onDeleted={onDeleted} />;
}

function Details({ id, onDeleted }) {
  const [app, setApp] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('build');
  const [selected, setSelected] = useState(null);
  const navigate = useNavigate();

  const refresh = useCallback(
    () => api('GET', `/apps/${id}`).then(setApp, (err) => setError(err.message)),
    [id],
  );

  useEffect(() => {
    const onDeployment = (deployment) => {
      if (deployment.app_id === Number(id)) refresh();
    };
    refresh();
    socket.on('deployment', onDeployment);
    socket.on('connect', refresh);
    return () => {
      socket.off('deployment', onDeployment);
      socket.off('connect', refresh);
    };
  }, [id, refresh]);

  if (!app) return error && <p className="error">{error}</p>;

  const live = app.deployments.find((d) => d.status === 'live');
  const shown = selected ?? app.deployments[0]?.id;
  const busy = IN_PROGRESS.includes(app.deployments[0]?.status);
  const canRollBack = live && app.deployments.some((d) => d.status === 'superseded' && d.image !== live.image);

  async function run(action, body) {
    setError('');
    try {
      await api('POST', `/apps/${id}/${action}`, body);
      setSelected(null);
      setTab('build');
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove() {
    if (!confirm(`Delete ${app.name} and stop its container?`)) return;
    try {
      await api('DELETE', `/apps/${id}`);
      onDeleted();
      navigate('/');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <header>
        <div>
          <h1>{app.name}</h1>
          <p>
            {live ? (
              <><a href={app.url}>{app.url}</a> running <code>{live.commit_sha.slice(0, 7)}</code></>
            ) : (
              'Not running'
            )}
          </p>
          <p className="muted">{app.repo_url} ({app.branch})</p>
        </div>
        <div className="actions">
          <button className="primary" onClick={() => run('deploy')}>Deploy now</button>
          <button onClick={() => run('rollback')} disabled={!canRollBack || busy}>Roll back</button>
          <button onClick={() => run('restart')} disabled={!live || busy}>Restart</button>
        </div>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      <section>
        <div className="tabs">
          <button aria-pressed={tab === 'build'} onClick={() => setTab('build')}>
            Build log{shown && ` #${shown}`}
          </button>
          <button aria-pressed={tab === 'app'} onClick={() => setTab('app')}>App log</button>
        </div>
        {tab === 'app' && <AppLog appId={id} />}
        {tab === 'build' && (shown ? <BuildLog key={shown} deploymentId={shown} /> : <pre className="log">Nothing deployed yet.</pre>)}
      </section>

      <section>
        <h2>Deploys</h2>
        <table>
          <thead>
            <tr><th>#</th><th>Status</th><th>Commit</th><th>Trigger</th><th>Started</th><th>Took</th><th /></tr>
          </thead>
          <tbody>
            {app.deployments.map((d) => (
              <tr key={d.id} className={d.id === shown ? 'selected' : ''}>
                <td>{d.id}</td>
                <td><Status value={d.status} /></td>
                <td><code>{d.commit_sha?.slice(0, 7)}</code></td>
                <td>{d.trigger}</td>
                <td>{new Date(d.created_at).toLocaleString()}</td>
                <td>{d.finished_at && `${((new Date(d.finished_at) - new Date(d.created_at)) / 1000).toFixed(1)}s`}</td>
                <td className="right">
                  <button className="link" onClick={() => { setSelected(d.id); setTab('build'); }}>View log</button>
                  {d.status === 'superseded' && d.image !== live?.image && (
                    <button className="link" disabled={busy} onClick={() => run('rollback', { deploymentId: d.id })}>
                      Roll back to this
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <EnvVars appId={id} keys={app.env} onChange={refresh} />

      <section>
        <button className="danger" onClick={remove} disabled={busy}>Delete app</button>
      </section>
    </>
  );
}
