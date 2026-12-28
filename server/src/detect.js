import { readFile } from 'node:fs/promises';
import path from 'node:path';

const read = (dir, file) => readFile(path.join(dir, file), 'utf8').catch(() => null);

export async function detect(dir) {
  if ((await read(dir, 'Dockerfile')) !== null) return { type: 'dockerfile' };

  const packageJson = await read(dir, 'package.json');
  if (packageJson !== null) {
    const pkg = JSON.parse(packageJson);
    return {
      type: 'node',
      lockfile: (await read(dir, 'package-lock.json')) !== null,
      build: Boolean(pkg.scripts?.build),
      start: pkg.scripts?.start ? ['npm', 'start'] : ['node', pkg.main || 'index.js'],
    };
  }

  const requirements = await read(dir, 'requirements.txt');
  const pyproject = await read(dir, 'pyproject.toml');
  if (requirements !== null || pyproject !== null) {
    const deps = (requirements ?? pyproject).toLowerCase();
    return {
      type: 'python',
      requirements: requirements !== null,
      framework: ['fastapi', 'flask'].find((name) => deps.includes(name)),
      module: (await read(dir, 'main.py')) !== null ? 'main' : 'app',
    };
  }

  if ((await read(dir, 'index.html')) !== null) return { type: 'static' };

  throw new Error('No Dockerfile, package.json, requirements.txt, pyproject.toml or index.html found');
}

function nodeDockerfile({ lockfile, build, start }) {
  const lines = [
    'FROM node:22-alpine',
    'WORKDIR /app',
    'COPY package*.json ./',
    `RUN npm ${lockfile ? 'ci' : 'install'}${build ? '' : ' --omit=dev'}`,
    'COPY . .',
  ];
  if (build) lines.push('RUN npm run build && npm prune --omit=dev');
  lines.push('ENV NODE_ENV=production', 'EXPOSE 3000', `CMD ${JSON.stringify(start)}`);
  return lines;
}

function pythonDockerfile({ requirements, framework, module }) {
  const servers = {
    fastapi: ['uvicorn', `${module}:app`, '--host', '0.0.0.0', '--port', '8000'],
    flask: ['gunicorn', `${module}:app`, '--bind', '0.0.0.0:8000'],
  };
  const start = servers[framework] || ['python', `${module}.py`];
  const lines = ['FROM python:3.13-slim', 'WORKDIR /app', 'ENV PYTHONUNBUFFERED=1'];

  // requirements go in their own layer so code changes don't reinstall them
  if (requirements) {
    lines.push('COPY requirements.txt .', 'RUN pip install --no-cache-dir -r requirements.txt', 'COPY . .');
  } else {
    lines.push('COPY . .', 'RUN pip install --no-cache-dir .');
  }
  if (framework) lines.push(`RUN pip install --no-cache-dir ${start[0]}`);
  lines.push('EXPOSE 8000', `CMD ${JSON.stringify(start)}`);
  return lines;
}

function staticDockerfile() {
  const site =
    'server { listen 80; root /usr/share/nginx/html; ' +
    'location = /health { default_type text/plain; return 200 "ok"; } }';
  return [
    'FROM nginx:alpine',
    `RUN echo '${site}' > /etc/nginx/conf.d/default.conf`,
    'COPY . /usr/share/nginx/html',
    'RUN rm /usr/share/nginx/html/Dockerfile',
    'EXPOSE 80',
  ];
}

export function generateDockerfile(project) {
  const generators = { node: nodeDockerfile, python: pythonDockerfile, static: staticDockerfile };
  return `${generators[project.type](project).join('\n')}\n`;
}
