import { Router, raw } from 'express';
import config from './config.js';
import { query } from './db.js';
import { enqueue } from './queue.js';
import { validSignature } from './secrets.js';

const normalize = (url) => url.toLowerCase().replace(/\/$/, '').replace(/\.git$/, '');

const router = Router();

// The signature covers the exact bytes GitHub sent, so read the body before parsing it
router.post('/github', raw({ type: 'application/json', limit: '25mb' }), async (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!validSignature(body, req.get('x-hub-signature-256'), config.webhookSecret)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }
  if (req.get('x-github-event') !== 'push') return res.json({ deployments: [] });

  const push = JSON.parse(body);
  if (push.deleted) return res.json({ deployments: [] });

  const apps = await query('SELECT * FROM apps');
  const deployments = [];
  for (const app of apps) {
    const sameRepo = normalize(app.repo_url) === normalize(push.repository.clone_url);
    if (sameRepo && push.ref === `refs/heads/${app.branch}`) {
      deployments.push(await enqueue(app.id, 'push', { commitSha: push.after }));
    }
  }
  res.status(202).json({ deployments });
});

export default router;
