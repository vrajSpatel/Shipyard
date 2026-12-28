import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

if (existsSync('.env')) {
  console.log('.env already exists, leaving it alone');
} else {
  const example = readFileSync('.env.example', 'utf8');
  writeFileSync('.env', example.replace(/^(\w+)=\r?$/gm, (line, key) => `${key}=${randomBytes(32).toString('hex')}`));
  console.log('Created .env with fresh secrets');
}
