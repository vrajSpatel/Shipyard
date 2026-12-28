import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const samples = path.resolve(import.meta.dirname, '../../../samples');

export async function api(method, url, body) {
  const res = await fetch(`http://localhost:4000/api${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text}`);
  return text && JSON.parse(text);
}

// Not every OS resolves *.localhost, so connect to Traefik directly and set the Host header
export function visit(app, route = '/') {
  const { hostname, port } = new URL(app.url);
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port: port || 80, path: route, headers: { host: hostname } }, async (res) => {
        const chunks = await res.toArray();
        resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() });
      })
      .on('error', reject);
  });
}

export async function finished(deployment) {
  for (;;) {
    const { deployments } = await api('GET', `/apps/${deployment.app_id}`);
    const current = deployments.find((d) => d.id === deployment.id);
    if (current.finished_at) return current;
    await sleep(250);
  }
}

export async function buildLog(deployment) {
  const rows = await api('GET', `/deployments/${deployment.id}/logs`);
  return rows.map((row) => row.line).join('\n');
}

// A copy of a sample app in its own git repo, so tests can push new versions of it
export function createRepo(root, sample) {
  const dir = path.join(root, sample);
  cpSync(path.join(samples, sample), dir, { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: dir }).toString().trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'test');
  git('config', 'user.email', 'test@example.com');

  const commit = () => {
    git('add', '.');
    git('commit', '-q', '-m', 'change');
    return git('rev-parse', 'HEAD');
  };
  const replace = (file, from, to) => {
    const target = path.join(dir, file);
    writeFileSync(target, readFileSync(target, 'utf8').replaceAll(from, to));
    return commit();
  };
  commit();
  return { replace };
}

// Stands in for GitHub: serves local repos over HTTP with git's own CGI backend
export async function startGitServer() {
  const root = mkdtempSync(path.join(tmpdir(), 'shipyard-repos-'));
  const server = http.createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    const backend = spawn('git', ['http-backend'], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: '1',
        PATH_INFO: pathname,
        QUERY_STRING: searchParams.toString(),
        REQUEST_METHOD: req.method,
        CONTENT_TYPE: req.headers['content-type'] || '',
        HTTP_CONTENT_ENCODING: req.headers['content-encoding'] || '',
        GIT_PROTOCOL: req.headers['git-protocol'] || '',
      },
    });
    req.pipe(backend.stdin);

    backend.stdout.toArray().then((chunks) => {
      const output = Buffer.concat(chunks);
      const split = output.indexOf('\r\n\r\n');
      for (const line of output.subarray(0, split).toString().split('\r\n')) {
        const [name, value] = line.split(': ');
        if (name === 'Status') res.statusCode = parseInt(value, 10);
        else res.setHeader(name, value);
      }
      res.end(output.subarray(split + 4));
    });
  });
  await new Promise((resolve) => server.listen(0, resolve));

  return {
    root,
    url: (sample) => `http://host.docker.internal:${server.address().port}/${sample}/.git`,
    close: () => server.close(),
  };
}
