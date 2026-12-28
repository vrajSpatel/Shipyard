const NAME = /^[a-z]([a-z0-9-]{0,38}[a-z0-9])?$/;
const BRANCH = /^[\w][\w./-]*$/;
const HEALTH_PATH = /^\/[\w./-]*$/;

function validRepoUrl(value) {
  const url = URL.canParse(value) && new URL(value);
  // Credentials in the URL would end up in the logs
  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
}

export function validateApp(input) {
  const app = {
    name: String(input?.name || ''),
    repo_url: String(input?.repo_url || ''),
    branch: String(input?.branch || 'main'),
    health_path: String(input?.health_path || '/health'),
    memory_mb: Number(input?.memory_mb || 256),
    cpus: Number(input?.cpus || 0.5),
  };
  if (!NAME.test(app.name)) return { error: 'Name must start with a letter and use only lowercase letters, numbers and dashes' };
  if (!validRepoUrl(app.repo_url)) return { error: 'Repo URL must be an https:// link' };
  if (!BRANCH.test(app.branch)) return { error: 'Invalid branch name' };
  if (!HEALTH_PATH.test(app.health_path)) return { error: 'Health path must start with /' };
  if (!Number.isInteger(app.memory_mb) || app.memory_mb < 32 || app.memory_mb > 4096) {
    return { error: 'Memory must be between 32 and 4096 MB' };
  }
  if (!(app.cpus >= 0.1 && app.cpus <= 4)) return { error: 'CPUs must be between 0.1 and 4' };
  return { app };
}

export const validEnvKey = (key) => /^[A-Za-z_]\w*$/.test(key);
