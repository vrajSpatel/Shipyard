import { createHmac } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { api, buildLog, createRepo, finished, startGitServer, visit } from './platform.js';

process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));

let git;
let app;
let repo;

const deploy = async () => finished(await api('POST', `/apps/${app.id}/deploy`));

beforeAll(async () => {
  git = await startGitServer();
  repo = createRepo(git.root, 'express');
  app = await api('POST', '/apps', { name: 'test-express', repo_url: git.url('express') });
});

afterAll(async () => {
  await api('DELETE', `/apps/${app.id}`);
  git.close();
  rmSync(git.root, { recursive: true, force: true });
});

test('deploys the Express sample to its own URL', async () => {
  const deployment = await deploy();
  expect(deployment.status, await buildLog(deployment)).toBe('live');
  expect(await visit(app)).toEqual({ status: 200, body: 'Hello from Express v1\n' });
  expect(await buildLog(deployment)).toContain('Detected a node app');
});

test('a signed push webhook deploys the new commit', async () => {
  const sha = repo.replace('index.js', 'v1', 'v2');
  const body = JSON.stringify({ ref: 'refs/heads/main', after: sha, repository: { clone_url: app.repo_url } });
  const res = await fetch('http://localhost:4000/webhooks/github', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-GitHub-Event': 'push',
      'X-Hub-Signature-256': `sha256=${createHmac('sha256', process.env.WEBHOOK_SECRET).update(body).digest('hex')}`,
    },
    body,
  });
  const { deployments } = await res.json();
  const deployment = await finished(deployments[0]);
  expect(deployment).toMatchObject({ status: 'live', commit_sha: sha, trigger: 'push' });
  expect((await visit(app)).body).toContain('v2');
});

test('rolls back to the previous version', async () => {
  const deployment = await finished(await api('POST', `/apps/${app.id}/rollback`));
  expect(deployment.status).toBe('live');
  expect((await visit(app)).body).toContain('v1');
});

test('env vars reach the app after a restart and are never returned', async () => {
  repo.replace('index.js', '`Hello from Express ${version}\\n`', 'process.env.GREETING || "unset"');
  await deploy();
  expect((await visit(app)).body).toBe('unset');

  await api('PUT', `/apps/${app.id}/env/GREETING`, { value: 'hello from env' });
  await finished(await api('POST', `/apps/${app.id}/restart`));
  expect((await visit(app)).body).toBe('hello from env');
  expect(JSON.stringify(await api('GET', `/apps/${app.id}`))).not.toContain('hello from env');
});

test('keeps the old version when the new one crashes', async () => {
  repo.replace('index.js', "const express = require('express');", "const express = require('nope');");
  const deployment = await deploy();
  expect(deployment.status).toBe('failed');
  expect(await buildLog(deployment)).toContain("Cannot find module 'nope'");
  expect((await visit(app)).body).toBe('hello from env');
});

test('keeps the old version when the health check fails', async () => {
  repo.replace('index.js', "const express = require('nope');", "const express = require('express');");
  repo.replace('index.js', "res.send('ok')", 'res.sendStatus(500)');
  const deployment = await deploy();
  expect(deployment.status).toBe('failed');
  expect(await buildLog(deployment)).toContain('Health check did not pass');
  expect((await visit(app)).body).toBe('hello from env');
});
