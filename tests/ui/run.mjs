// Runs smoke.mjs and smoke-team.mjs at once (#351). Each starts its own server on its own data folder, so they share
// nothing but the page build, made here once. Each one's output is kept apart and printed whole when both are done.
import {spawn, spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {ROOT} from './lib.mjs';

const env = {...process.env, BUN_OFFLOAD: '0'};
if (!process.env.PLANNER_SERVER_CMD) {
  if (spawnSync(process.env.BUN || 'bun', [join(ROOT, 'web', 'scripts', 'build.ts')], {env, stdio: 'inherit'}).status !== 0) process.exit(1);
  env.SMOKE_BUILT = '1';
}
const run = file => new Promise(r => {
  const t0 = Date.now(), p = spawn(process.execPath, [file], {cwd: import.meta.dirname, env, stdio: ['ignore', 'pipe', 'pipe']});
  let out = '';
  p.stdout.on('data', d => {out += d});
  p.stderr.on('data', d => {out += d});
  p.on('close', code => r({file, code, out, s: Math.round((Date.now() - t0) / 1000)}));
});
const results = await Promise.all(['smoke.mjs', 'smoke-team.mjs'].map(run));
for (const {file, code, out, s} of results) console.log(`\n===== ${file} (${s} s, exit ${code}) =====\n${out}`);
const failed = results.filter(x => x.code !== 0).map(x => x.file);
console.log(failed.length ? `\nFailed: ${failed.join(', ')}` : '\nBoth smokes passed.');
process.exit(failed.length ? 1 : 0);
