import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router';
import { api, socket } from './api.js';
import AppPage from './AppPage.jsx';
import NewApp from './NewApp.jsx';
import Status from './Status.jsx';

export default function App() {
  const [apps, setApps] = useState(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setApps(await api('GET', '/apps'));
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    refresh();
    socket.on('deployment', refresh);
    socket.on('connect', refresh);
    return () => {
      socket.off('deployment', refresh);
      socket.off('connect', refresh);
    };
  }, [refresh]);

  return (
    <div className="layout">
      <nav>
        <Link to="/" className="brand">Shipyard</Link>
        {apps?.map((app) => (
          <NavLink key={app.id} to={`/apps/${app.id}`}>
            <span>{app.name}</span>
            {app.latest_status && <Status value={app.latest_status} />}
          </NavLink>
        ))}
        <NavLink to="/new" className="new">New app</NavLink>
      </nav>
      <main>
        {offline && <p className="error">Can't reach the Shipyard server.</p>}
        <Routes>
          <Route path="/" element={<Home apps={apps} />} />
          <Route path="/new" element={<NewApp onCreated={refresh} />} />
          <Route path="/apps/:id" element={<AppPage onDeleted={refresh} />} />
        </Routes>
      </main>
    </div>
  );
}

function Home({ apps }) {
  if (!apps) return null;
  if (apps.length === 0) {
    return (
      <>
        <h1>No apps yet</h1>
        <p>Point Shipyard at a GitHub repo and it will build it and give it a URL.</p>
        <Link to="/new" className="button primary">Create your first app</Link>
      </>
    );
  }
  return (
    <>
      <h1>Apps</h1>
      <table>
        <thead>
          <tr><th>Name</th><th>URL</th><th>Branch</th><th>Live commit</th></tr>
        </thead>
        <tbody>
          {apps.map((app) => (
            <tr key={app.id}>
              <td><Link to={`/apps/${app.id}`}>{app.name}</Link></td>
              <td>{app.live_commit ? <a href={app.url}>{app.url}</a> : 'Not running'}</td>
              <td>{app.branch}</td>
              <td><code>{app.live_commit?.slice(0, 7)}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
