const { env } = process;

for (const key of ['ENCRYPTION_KEY', 'WEBHOOK_SECRET', 'DATABASE_URL']) {
  if (!env[key]) throw new Error(`${key} is not set, run "npm run setup" first`);
}

export default {
  port: 4000,
  databaseUrl: env.DATABASE_URL,
  redis: { host: 'redis', port: 6379 },
  traefikApi: 'http://traefik:8080',
  encryptionKey: env.ENCRYPTION_KEY,
  webhookSecret: env.WEBHOOK_SECRET,
  healthTimeoutMs: Number(env.HEALTH_TIMEOUT || 60) * 1000,
  drainMs: 5000,
};

const port = env.HTTP_PORT || '80';
export const appUrl = (name) => `http://${name}.localhost${port === '80' ? '' : `:${port}`}`;
