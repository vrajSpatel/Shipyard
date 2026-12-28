import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { detect, generateDockerfile } from '../../src/detect.js';

let dir;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'detect-'));
});

afterEach(() => rm(dir, { recursive: true }));

async function project(files) {
  for (const [name, content] of Object.entries(files)) await writeFile(path.join(dir, name), content);
  return detect(dir);
}

describe('detect', () => {
  test('prefers a Dockerfile over everything else', async () => {
    expect(await project({ Dockerfile: 'FROM scratch', 'package.json': '{}' })).toEqual({ type: 'dockerfile' });
  });

  test('treats a repo with both package.json and index.html as Node', async () => {
    expect(await project({ 'package.json': '{}', 'index.html': '' })).toMatchObject({ type: 'node' });
  });

  test.each([
    ['requirements.txt', 'FastAPI==0.115', 'fastapi'],
    ['pyproject.toml', 'dependencies = ["flask"]', 'flask'],
    ['requirements.txt', 'requests', undefined],
  ])('finds the Python framework in %s (%s)', async (file, content, framework) => {
    expect(await project({ [file]: content })).toMatchObject({ type: 'python', framework });
  });

  test('falls back to a static site', async () => {
    expect(await project({ 'index.html': '<h1>hi</h1>' })).toEqual({ type: 'static' });
  });

  test('explains what is missing when nothing matches', async () => {
    await expect(project({ 'notes.txt': '' })).rejects.toThrow('No Dockerfile');
  });
});

describe('generateDockerfile', () => {
  test('Node app with a lockfile and a start script', async () => {
    const pkg = JSON.stringify({ scripts: { start: 'node server.js' } });
    const dockerfile = generateDockerfile(await project({ 'package.json': pkg, 'package-lock.json': '{}' }));
    expect(dockerfile).toContain('RUN npm ci --omit=dev\n');
    expect(dockerfile).toContain('CMD ["npm","start"]');
  });

  test('Node app with a build step installs dev dependencies first', async () => {
    const pkg = JSON.stringify({ main: 'dist/app.js', scripts: { build: 'tsc' } });
    const dockerfile = generateDockerfile(await project({ 'package.json': pkg }));
    expect(dockerfile).toContain('RUN npm install\n');
    expect(dockerfile).toContain('RUN npm run build && npm prune --omit=dev');
    expect(dockerfile).toContain('CMD ["node","dist/app.js"]');
  });

  test('FastAPI app runs with uvicorn', async () => {
    const dockerfile = generateDockerfile(await project({ 'requirements.txt': 'fastapi', 'main.py': '' }));
    expect(dockerfile).toContain('CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000"]');
  });

  test('Flask app in app.py runs with gunicorn', async () => {
    const dockerfile = generateDockerfile(await project({ 'requirements.txt': 'flask', 'app.py': '' }));
    expect(dockerfile).toContain('CMD ["gunicorn","app:app","--bind","0.0.0.0:8000"]');
  });

  test('static site is served by nginx with a health route', async () => {
    const dockerfile = generateDockerfile(await project({ 'index.html': '' }));
    expect(dockerfile).toContain('FROM nginx:alpine');
    expect(dockerfile).toContain('location = /health');
  });
});
