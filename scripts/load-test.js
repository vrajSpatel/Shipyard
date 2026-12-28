// Redeploys the Express sample 5 times under constant load and counts failed requests.
// Needs the platform running (docker compose up).
import { rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import autocannon from 'autocannon';
import { api, createRepo, finished, startGitServer } from '../server/test/integration/platform.js';

const REDEPLOYS = 5;
const seconds = (d) => (new Date(d.finished_at) - new Date(d.created_at)) / 1000;

async function deploy(app, action = 'deploy') {
  await sleep(6000); // the previous container is still draining, don't count that as deploy time
  const deployment = await finished(await api('POST', `/apps/${app.id}/${action}`));
  if (deployment.status !== 'live') throw new Error(`${action} failed, see http://localhost:4000/apps/${app.id}`);
  return seconds(deployment);
}

const git = await startGitServer();
const repo = createRepo(git.root, 'express');
const app = await api('POST', '/apps', { name: 'load-test', repo_url: git.url('express') });

try {
  console.log(`first deploy: ${await deploy(app)}s`);

  const { hostname, port } = new URL(app.url);
  const load = autocannon({
    url: `http://127.0.0.1:${port || 80}`,
    headers: { host: hostname },
    connections: 10,
    overallRate: 100,
    duration: 3600, // stopped below once the redeploys are done
  });

  const times = [];
  for (let i = 1; i <= REDEPLOYS; i++) {
    repo.replace('index.js', `v${i}`, `v${i + 1}`);
    times.push(await deploy(app));
    console.log(`redeploy ${i}: ${times.at(-1)}s`);
  }
  console.log(`rollback: ${await deploy(app, 'rollback')}s`);

  load.stop();
  const result = await load;
  const failed = result.errors + result.non2xx;
  console.log(`average redeploy: ${(times.reduce((a, b) => a + b) / REDEPLOYS).toFixed(1)}s`);
  console.log(`requests: ${result['2xx'] + failed}, failed: ${failed}`);
  if (failed) process.exitCode = 1;
} finally {
  await api('DELETE', `/apps/${app.id}`);
  git.close();
  rmSync(git.root, { recursive: true, force: true });
}
