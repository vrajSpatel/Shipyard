import { readFile } from 'node:fs/promises';
import pg from 'pg';
import config from './config.js';

// ids fit comfortably in a JS number, so don't return BIGINT as strings
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

const pool = new pg.Pool({ connectionString: config.databaseUrl });
pool.on('error', (err) => console.error('postgres:', err.message));

export async function query(text, params) {
  const { rows } = await pool.query(text, params);
  return rows;
}

export async function one(text, params) {
  const rows = await query(text, params);
  return rows[0];
}

export async function migrate() {
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
}
