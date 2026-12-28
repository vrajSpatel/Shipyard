CREATE TABLE IF NOT EXISTS apps (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  repo_url    TEXT NOT NULL,
  branch      TEXT NOT NULL,
  health_path TEXT NOT NULL,
  memory_mb   INTEGER NOT NULL,
  cpus        REAL NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS env_vars (
  app_id INTEGER NOT NULL REFERENCES apps ON DELETE CASCADE,
  key    TEXT NOT NULL,
  value  TEXT NOT NULL,
  PRIMARY KEY (app_id, key)
);

-- status: queued, building, starting, live, superseded, failed
-- trigger: manual, push, rollback, restart
CREATE TABLE IF NOT EXISTS deployments (
  id          SERIAL PRIMARY KEY,
  app_id      INTEGER NOT NULL REFERENCES apps ON DELETE CASCADE,
  trigger     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'queued',
  commit_sha  TEXT,
  image       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS build_logs (
  id            BIGSERIAL PRIMARY KEY,
  deployment_id INTEGER NOT NULL REFERENCES deployments ON DELETE CASCADE,
  line          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS deployments_app_idx ON deployments (app_id, id DESC);
CREATE INDEX IF NOT EXISTS build_logs_deployment_idx ON build_logs (deployment_id, id);
