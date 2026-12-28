import { useState } from 'react';
import { api } from './api.js';

export default function EnvVars({ appId, keys, onChange }) {
  const [error, setError] = useState('');

  async function send(...request) {
    setError('');
    try {
      await api(...request);
      onChange();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  }

  async function save(event) {
    event.preventDefault();
    const form = event.target;
    const { key, value } = Object.fromEntries(new FormData(form));
    if (await send('PUT', `/apps/${appId}/env/${encodeURIComponent(key)}`, { value })) form.reset();
  }

  return (
    <section>
      <h2>Environment variables</h2>
      <p className="muted">Values are encrypted and can't be read back. Changes apply on the next deploy or restart.</p>
      {keys.length > 0 && (
        <table>
          <tbody>
            {keys.map((key) => (
              <tr key={key}>
                <td><code>{key}</code></td>
                <td>••••••••</td>
                <td className="right">
                  <button className="link" onClick={() => send('DELETE', `/apps/${appId}/env/${key}`)}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form className="row" onSubmit={save}>
        <input name="key" required placeholder="API_KEY" aria-label="Variable name" />
        <input name="value" type="password" required placeholder="Value" aria-label="Value" autoComplete="off" />
        <button>Save</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
