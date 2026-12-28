import path from 'node:path';
import Docker from 'dockerode';
import tar from 'tar-fs';
import config from './config.js';

const docker = new Docker();
const NETWORK = 'shipyard_apps';
const SECOND = 1e9; // the Docker API takes durations in nanoseconds

export async function buildImage(dir, tag, onLine) {
  const context = tar.pack(dir, { ignore: (file) => path.relative(dir, file).split(path.sep)[0] === '.git' });
  const stream = await docker.buildImage(context, { t: tag, forcerm: true });

  await new Promise((resolve, reject) => {
    docker.modem.followProgress(
      stream,
      (err, output) => {
        const failed = err || output.find((event) => event.error);
        if (failed) reject(new Error(failed.error || failed.message));
        else resolve();
      },
      (event) => {
        if (event.stream) event.stream.split('\n').forEach((line) => onLine(line));
      },
    );
  });
}

// Images differ in what they ship with, so use the first tool that can make an HTTP request.
// $HOSTNAME resolves to the container's own IP, which catches apps that only listen on 127.0.0.1.
function healthCommand(port, healthPath) {
  const url = `http://$HOSTNAME:${port}${healthPath}`;
  return `
    has() { command -v $1 > /dev/null; }
    if has wget; then wget -q -T 4 -O /dev/null "${url}"
    elif has curl; then curl -fsS -m 4 -o /dev/null "${url}"
    elif has node; then node -e "fetch('${url}').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
    else python -c "import urllib.request as r; r.urlopen('${url}', timeout=4)"
    fi`;
}

export async function startContainer({ app, deployment, env }) {
  const name = `${app.name}-${deployment.id}`;
  await removeContainer(`shipyard-${name}`);

  const image = await docker.getImage(deployment.image).inspect();
  const exposed = Object.keys(image.Config.ExposedPorts || {})[0];
  const port = exposed ? parseInt(exposed, 10) : 3000;

  const container = await docker.createContainer({
    name: `shipyard-${name}`,
    Image: deployment.image,
    Env: [...env, `PORT=${port}`],
    Labels: {
      'shipyard.app': String(app.id),
      'traefik.enable': 'true',
      [`traefik.http.routers.${name}.rule`]: `Host(\`${app.name}.localhost\`)`,
      // Two versions overlap for a moment during a deploy, the newest one wins
      [`traefik.http.routers.${name}.priority`]: String(deployment.id),
      [`traefik.http.services.${name}.loadbalancer.server.port`]: String(port),
    },
    // Traefik ignores a container until Docker reports it as healthy
    Healthcheck: {
      Test: ['CMD-SHELL', healthCommand(port, app.health_path)],
      StartPeriod: config.healthTimeoutMs * 1e6,
      StartInterval: SECOND,
      Interval: 15 * SECOND,
      Timeout: 10 * SECOND,
      Retries: 3,
    },
    HostConfig: {
      NetworkMode: NETWORK,
      Memory: app.memory_mb * 1024 * 1024,
      NanoCpus: Math.round(app.cpus * 1e9),
      PidsLimit: 256,
      RestartPolicy: { Name: 'unless-stopped' },
      LogConfig: { Type: 'json-file', Config: { 'max-size': '10m', 'max-file': '2' } },
    },
  });
  await container.start();
  return { id: container.id, router: name };
}

export async function containerState(id) {
  const info = await docker.getContainer(id).inspect();
  return {
    status: info.State.Status,
    health: info.State.Health?.Status,
    restarts: info.RestartCount,
  };
}

export async function removeContainer(id) {
  try {
    await docker.getContainer(id).remove({ force: true });
  } catch (err) {
    if (err.statusCode !== 404) throw err;
  }
}

function listContainers(appId) {
  return docker.listContainers({ all: true, filters: { label: [`shipyard.app=${appId}`] } });
}

export async function removeAppContainers(appId, keepId) {
  for (const { Id } of await listContainers(appId)) {
    if (Id === keepId) continue;
    // Give the app a chance to exit on SIGTERM. Fails with 304 if it already stopped.
    await docker.getContainer(Id).stop({ t: 10 }).catch(() => {});
    await removeContainer(Id);
  }
}

// Without a TTY, Docker prefixes every chunk with an 8 byte header: stream type, then length
function stripHeaders(buffer) {
  const chunks = [];
  for (let at = 0; at + 8 <= buffer.length; ) {
    const end = at + 8 + buffer.readUInt32BE(at + 4);
    chunks.push(buffer.subarray(at + 8, end));
    at = end;
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function containerLogs(id, tail) {
  const output = await docker.getContainer(id).logs({ stdout: true, stderr: true, tail });
  return stripHeaders(output);
}

export async function appLogs(appId) {
  const [newest] = await listContainers(appId);
  return newest ? containerLogs(newest.Id, 200) : '';
}
