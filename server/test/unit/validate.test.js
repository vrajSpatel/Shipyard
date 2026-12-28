import { expect, test } from 'vitest';
import { validateApp } from '../../src/validate.js';

const valid = { name: 'shop', repo_url: 'https://github.com/me/shop' };

test('fills in defaults', () => {
  expect(validateApp(valid).app).toMatchObject({ branch: 'main', health_path: '/health', memory_mb: 256, cpus: 0.5 });
});

test.each([
  { name: 'My Shop' },
  { name: 'shop-' },
  { name: undefined },
  { repo_url: 'file:///etc' },
  { repo_url: 'https://user:token@github.com/me/shop' },
  { branch: '--upload-pack=sh' },
  { health_path: '/$(reboot)' },
  { memory_mb: 1 },
  { cpus: 100 },
])('rejects %j', (change) => {
  expect(validateApp({ ...valid, ...change }).error).toBeTypeOf('string');
});
