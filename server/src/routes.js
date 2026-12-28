import { Router, json } from 'express';
import config, { appUrl } from './config.js';
import { one, query } from './db.js';
import { appLogs, removeAppContainers } from './docker.js';
import { enqueue, removeQueue, startQueue } from './queue.js';
import { encrypt } from './secrets.js';
import { validateApp, validEnvKey } from './validate.js';

const router = Router();
router.use(json());

router.param('id', async (req, res, next, id) => {
  req.project = /^\d{1,9}$/.test(id) && (await one('SELECT * FROM apps WHERE id = $1', [id]));
  if (!req.project) return res.status(404).json({ error: 'App not found' });
  next();
});

router.get('/apps', async (req, res) => {
  const apps = await query(`
    SELECT apps.*, live.commit_sha AS live_commit, latest.status AS latest_status
    FROM apps
    LEFT JOIN deployments live ON live.app_id = apps.id AND live.status = 'live'
    LEFT JOIN LATERAL (
      SELECT status FROM deployments WHERE app_id = apps.id ORDER BY id DESC LIMIT 1
    ) latest ON true
    ORDER BY apps.name`);
  res.json(apps.map((app) => ({ ...app, url: appUrl(app.name) })));
});

router.post('/apps', async (req, res) => {
  const { error, app } = validateApp(req.body);
  if (error) return res.status(400).json({ error });

  const created = await one(
    `INSERT INTO apps (name, repo_url, branch, health_path, memory_mb, cpus)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (name) DO NOTHING RETURNING *`,
    [app.name, app.repo_url, app.branch, app.health_path, app.memory_mb, app.cpus],
  );
  if (!created) return res.status(409).json({ error: `An app called ${app.name} already exists` });

  startQueue(created.id);
  res.status(201).json({ ...created, url: appUrl(created.name) });
});

router.get('/apps/:id', async (req, res) => {
  const app = req.project;
  const deployments = await query('SELECT * FROM deployments WHERE app_id = $1 ORDER BY id DESC LIMIT 30', [app.id]);
  const env = await query('SELECT key FROM env_vars WHERE app_id = $1 ORDER BY key', [app.id]);
  res.json({ ...app, url: appUrl(app.name), deployments, env: env.map((row) => row.key) });
});

router.delete('/apps/:id', async (req, res) => {
  const { id } = req.project;
  const running = await one(
    `SELECT id FROM deployments WHERE app_id = $1 AND status IN ('queued', 'building', 'starting')`,
    [id],
  );
  if (running) return res.status(409).json({ error: 'Wait for the current deploy to finish first' });

  await removeQueue(id);
  await removeAppContainers(id);
  await query('DELETE FROM apps WHERE id = $1', [id]);
  res.sendStatus(204);
});

router.put('/apps/:id/env/:key', async (req, res) => {
  if (!validEnvKey(req.params.key)) return res.status(400).json({ error: 'Invalid variable name' });
  if (typeof req.body?.value !== 'string') return res.status(400).json({ error: 'value must be a string' });
  await query(
    `INSERT INTO env_vars (app_id, key, value) VALUES ($1, $2, $3)
     ON CONFLICT (app_id, key) DO UPDATE SET value = EXCLUDED.value`,
    [req.project.id, req.params.key, encrypt(req.body.value, config.encryptionKey)],
  );
  res.sendStatus(204);
});

router.delete('/apps/:id/env/:key', async (req, res) => {
  await query('DELETE FROM env_vars WHERE app_id = $1 AND key = $2', [req.project.id, req.params.key]);
  res.sendStatus(204);
});

router.post('/apps/:id/deploy', async (req, res) => {
  res.status(202).json(await enqueue(req.project.id, 'manual'));
});

// Starts a fresh container from the live image, which also applies changed env vars
router.post('/apps/:id/restart', async (req, res) => {
  const live = await one(`SELECT * FROM deployments WHERE app_id = $1 AND status = 'live'`, [req.project.id]);
  if (!live) return res.status(409).json({ error: 'Nothing is running yet' });
  res.status(202).json(await enqueue(req.project.id, 'restart', { commitSha: live.commit_sha, image: live.image }));
});

// Goes to the given deployment, or to the last good image that isn't the live one
router.post('/apps/:id/rollback', async (req, res) => {
  const target = await one(
    `SELECT * FROM deployments
     WHERE app_id = $1 AND status = 'superseded' AND ($2::int IS NULL OR id = $2)
       AND image IS DISTINCT FROM (SELECT image FROM deployments WHERE app_id = $1 AND status = 'live')
     ORDER BY id DESC LIMIT 1`,
    [req.project.id, Number.isInteger(req.body?.deploymentId) ? req.body.deploymentId : null],
  );
  if (!target) return res.status(409).json({ error: 'There is no earlier version to roll back to' });
  res.status(202).json(await enqueue(req.project.id, 'rollback', { commitSha: target.commit_sha, image: target.image }));
});

router.get('/apps/:id/logs', async (req, res) => {
  res.type('text').send(await appLogs(req.project.id));
});

router.get('/deployments/:deploymentId/logs', async (req, res) => {
  const id = Number(req.params.deploymentId);
  if (!Number.isInteger(id)) return res.status(404).json({ error: 'Deployment not found' });
  res.json(await query('SELECT * FROM build_logs WHERE deployment_id = $1 ORDER BY id', [id]));
});

export default router;
