import { createHmac } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, expect, test, vi } from 'vitest';
import { query } from '../../src/db.js';
import { enqueue } from '../../src/queue.js';
import webhook from '../../src/webhook.js';

vi.mock('../../src/config.js', () => ({ default: { webhookSecret: 'secret' } }));
vi.mock('../../src/db.js', () => ({ query: vi.fn() }));
vi.mock('../../src/queue.js', () => ({ enqueue: vi.fn() }));

const app = express().use('/webhooks', webhook);
const push = {
  ref: 'refs/heads/main',
  after: 'a'.repeat(40),
  repository: { clone_url: 'https://github.com/me/shop.git' },
};

const sign = (body) => `sha256=${createHmac('sha256', 'secret').update(body).digest('hex')}`;

function send(payload, { signature, event = 'push' } = {}) {
  const body = JSON.stringify(payload);
  const req = request(app).post('/webhooks/github').type('json').set('X-GitHub-Event', event);
  if (signature !== null) req.set('X-Hub-Signature-256', signature ?? sign(body));
  return req.send(body);
}

beforeEach(() => {
  vi.clearAllMocks();
  query.mockResolvedValue([{ id: 1, repo_url: 'https://github.com/Me/shop', branch: 'main' }]);
  enqueue.mockResolvedValue({ id: 7 });
});

test('valid signature queues a deploy of the pushed commit', async () => {
  const res = await send(push);
  expect(res.status).toBe(202);
  expect(enqueue).toHaveBeenCalledExactlyOnceWith(1, 'push', { commitSha: push.after });
});

test.each([
  ['invalid', `sha256=${'0'.repeat(64)}`],
  ['malformed', 'nope'],
  ['missing', null],
])('%s signature is rejected', async (name, signature) => {
  const res = await send(push, { signature });
  expect(res.status).toBe(401);
  expect(enqueue).not.toHaveBeenCalled();
});

test.each([
  ['another branch', { ...push, ref: 'refs/heads/dev' }],
  ['another repo', { ...push, repository: { clone_url: 'https://github.com/me/blog.git' } }],
  ['a deleted branch', { ...push, deleted: true }],
])('ignores a push to %s', async (name, payload) => {
  await send(payload).expect((res) => expect(res.status).toBeLessThan(300));
  expect(enqueue).not.toHaveBeenCalled();
});

test('ignores events other than push', async () => {
  await send({ zen: 'hi' }, { event: 'ping' }).expect(200);
  expect(enqueue).not.toHaveBeenCalled();
});
