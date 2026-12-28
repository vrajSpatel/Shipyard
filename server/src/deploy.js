import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import config, { appUrl } from './config.js';
import { one, query } from './db.js';
import { detect, generateDockerfile } from './detect.js';
import * as docker from './docker.js';
import events from './events.js';
import { checkout } from './git.js';
import { decrypt } from './secrets.js';

export async function updateDeployment(id, fields) {
  const keys = Object.keys(fields);
  const set = keys.map((key, i) => `${key} = $${i + 2}`).join(', ');
  const deployment = await one(`UPDATE deployments SET ${set} WHERE id = $1 RETURNING *`, [
    id,
    ...Object.values(fields),
  ]);
  events.emit('deployment', deployment);
  return deployment;
}

// Lines are written one after another so they keep their order in the database
function createLogger(deploymentId) {
  let last = Promise.resolve();
  const log = (text) => {
    const line = stripVTControlCharacters(text).replaceAll('\0', '');
    if (!line.trim()) return;
    last = last
      .then(() =>
        one('INSERT INTO build_logs (deployment_id, line) VALUES ($1, $2) RETURNING *', [deploymentId, line]),
      )
      .then((row) => events.emit('log', row))
      .catch((err) => console.error('could not save log line:', err.message));
  };
  log.flush = () => last;
  return log;
}

async function build(app, deployment, log) {
  const dir = await mkdtemp(path.join(tmpdir(), 'shipyard-'));
  try {
    log(`Fetching ${app.repo_url} (${deployment.commit_sha?.slice(0, 7) || app.branch})`);
    const sha = await checkout(app.repo_url, deployment.commit_sha || `refs/heads/${app.branch}`, dir);

    const project = await detect(dir);
    if (project.type === 'dockerfile') {
      log('Using the Dockerfile from the repo');
    } else {
      log(`Detected a ${project.type} app, generating a Dockerfile`);
      await writeFile(path.join(dir, 'Dockerfile'), generateDockerfile(project));
    }

    const image = `shipyard/${app.name}:${sha.slice(0, 7)}`;
    log(`Building ${image}`);
    await docker.buildImage(dir, image, log);
    return { image, commit_sha: sha };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function waitUntilHealthy(id) {
  const deadline = Date.now() + config.healthTimeoutMs;
  while (Date.now() < deadline) {
    const { status, health, restarts } = await docker.containerState(id);
    if (health === 'healthy') return;
    if (restarts > 0 || status === 'exited') throw new Error('The app crashed on startup');
    await sleep(500);
  }
  throw new Error(`Health check did not pass within ${config.healthTimeoutMs / 1000}s`);
}

async function waitForRoute(router) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const res = await fetch(`${config.traefikApi}/api/http/routers/${router}@docker`).catch(() => null);
    if (res?.ok) return;
    await sleep(250);
  }
  throw new Error('Traefik did not pick up the new container');
}

async function release(app, deployment, log) {
  const vars = await query('SELECT key, value FROM env_vars WHERE app_id = $1', [app.id]);
  const env = vars.map(({ key, value }) => `${key}=${decrypt(value, config.encryptionKey)}`);

  log('Starting the new container');
  const container = await docker.startContainer({ app, deployment, env });
  try {
    log(`Waiting for GET ${app.health_path} to return 200`);
    await waitUntilHealthy(container.id);
    await waitForRoute(container.router);
  } catch (err) {
    const output = await docker.containerLogs(container.id, 30).catch(() => '');
    output.split('\n').filter(Boolean).forEach((line) => log(`  | ${line}`));
    await docker.removeContainer(container.id);
    throw err;
  }

  await query(`UPDATE deployments SET status = 'superseded' WHERE app_id = $1 AND status = 'live'`, [app.id]);
  await updateDeployment(deployment.id, { status: 'live', finished_at: new Date() });
  log(`Live at ${appUrl(app.name)}`);
  return container.id;
}

export async function runDeployment(id) {
  let deployment = await one('SELECT * FROM deployments WHERE id = $1', [id]);
  // BullMQ hands out a job again if the server died halfway through it
  if (!deployment || deployment.status === 'live') return;
  const app = await one('SELECT * FROM apps WHERE id = $1', [deployment.app_id]);
  const log = createLogger(id);

  let liveContainer;
  try {
    // Rollbacks and restarts already have an image
    if (!deployment.image) {
      await updateDeployment(id, { status: 'building' });
      await updateDeployment(id, await build(app, deployment, log));
    }
    deployment = await updateDeployment(id, { status: 'starting' });
    liveContainer = await release(app, deployment, log);
  } catch (err) {
    log(`Deploy failed: ${err.stderr?.trim() || err.message}`);
    const live = await one(`SELECT id FROM deployments WHERE app_id = $1 AND status = 'live'`, [app.id]);
    if (live) log('The previous version is still running');
    await log.flush();
    await updateDeployment(id, { status: 'failed', finished_at: new Date() });
    return;
  }

  // Let requests that are already on the old container finish before stopping it
  await sleep(config.drainMs);
  await docker.removeAppContainers(app.id, liveContainer);
  await log.flush();
}
