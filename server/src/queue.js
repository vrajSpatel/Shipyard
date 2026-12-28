import { Queue, Worker } from 'bullmq';
import config from './config.js';
import { one, query } from './db.js';
import { runDeployment, updateDeployment } from './deploy.js';
import events from './events.js';

// Every app gets its own queue with one worker, so an app never runs two
// deploys at once but a slow build doesn't hold up the other apps.
const queues = new Map();

export function startQueue(appId) {
  const name = `deploys-${appId}`;
  const queue = new Queue(name, {
    connection: config.redis,
    defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
  });
  const worker = new Worker(name, (job) => runDeployment(job.data.id), { connection: config.redis });
  worker.on('error', (err) => console.error(`${name}:`, err.message));
  worker.on('failed', async (job, err) => {
    console.error(`${name}:`, err);
    if (job) await updateDeployment(job.data.id, { status: 'failed', finished_at: new Date() }).catch(console.error);
  });
  queues.set(appId, { queue, worker });
}

export async function startQueues() {
  for (const { id } of await query('SELECT id FROM apps')) startQueue(id);
}

export async function removeQueue(appId) {
  const { queue, worker } = queues.get(appId);
  queues.delete(appId);
  await worker.close();
  await queue.obliterate({ force: true });
  await queue.close();
}

export async function enqueue(appId, trigger, { commitSha, image } = {}) {
  const deployment = await one(
    'INSERT INTO deployments (app_id, trigger, commit_sha, image) VALUES ($1, $2, $3, $4) RETURNING *',
    [appId, trigger, commitSha, image],
  );
  await queues.get(appId).queue.add('deploy', { id: deployment.id });
  events.emit('deployment', deployment);
  return deployment;
}
