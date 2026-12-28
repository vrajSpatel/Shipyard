import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Fetches a single commit instead of cloning the whole history
export async function checkout(repoUrl, ref, dir) {
  const git = (...args) =>
    run('git', args, { cwd: dir, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 120_000 });

  await git('init', '-q');
  await git('fetch', '-q', '--depth', '1', repoUrl, ref);
  await git('checkout', '-q', 'FETCH_HEAD');
  const { stdout } = await git('rev-parse', 'HEAD');
  return stdout.trim();
}
