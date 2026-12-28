import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from './api.js';

export default function NewApp({ onCreated }) {
  const [error, setError] = useState('');
  const navigate = useNavigate();

  async function submit(event) {
    event.preventDefault();
    try {
      const app = await api('POST', '/apps', Object.fromEntries(new FormData(event.target)));
      onCreated();
      navigate(`/apps/${app.id}`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <h1>New app</h1>
      <form className="stacked" onSubmit={submit}>
        <label>
          Name
          <input name="name" required placeholder="shop" />
          <small>Becomes the address: shop.localhost</small>
        </label>
        <label>
          GitHub repo URL
          <input name="repo_url" type="url" required placeholder="https://github.com/you/shop" />
          <small>The repo has to be public</small>
        </label>
        <label>
          Branch
          <input name="branch" defaultValue="main" />
        </label>
        <label>
          Health check path
          <input name="health_path" defaultValue="/health" />
          <small>A new version goes live once this returns 200</small>
        </label>
        <div className="row">
          <label>
            Memory (MB)
            <input name="memory_mb" type="number" defaultValue="256" min="32" max="4096" />
          </label>
          <label>
            CPUs
            <input name="cpus" type="number" defaultValue="0.5" min="0.1" max="4" step="0.1" />
          </label>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary">Create app</button>
      </form>
    </>
  );
}
