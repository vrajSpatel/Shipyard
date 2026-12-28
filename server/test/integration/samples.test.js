import { rmSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { api, buildLog, createRepo, finished, startGitServer, visit } from './platform.js';

let git;

beforeAll(async () => {
  git = await startGitServer();
});

afterAll(() => {
  git.close();
  rmSync(git.root, { recursive: true, force: true });
});

test.concurrent.each([
  ['fastapi', 'Hello from FastAPI'],
  ['static', 'Hello from a static site'],
])('deploys the %s sample', async (sample, text) => {
  createRepo(git.root, sample);
  const app = await api('POST', '/apps', { name: `test-${sample}`, repo_url: git.url(sample) });
  const deployment = await finished(await api('POST', `/apps/${app.id}/deploy`));
  expect(deployment.status, await buildLog(deployment)).toBe('live');
  expect((await visit(app)).body).toContain(text);
  expect((await visit(app, '/health')).status).toBe(200);
  await api('DELETE', `/apps/${app.id}`);
});
