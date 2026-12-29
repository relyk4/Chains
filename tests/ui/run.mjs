// Runs smoke.mjs, smoke-more.mjs, smoke-team.mjs, smoke-auth.mjs, smoke-item.mjs, smoke-news.mjs and smoke-lists.mjs at once (#351, #434, #395, #754, #988, #1092). Each starts its own server on
// its own data folder, so they share nothing but the page build, made here once. Each one's output streams live, every
// line tagged [smoke], [more], [team], [auth], [item], [news] or [lists].
import {spawn, spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {ROOT} from './lib.mjs';

const env = {...process.env, BUN_OFFLOAD: '0'};
if (!process.env.PLANNER_SERVER_CMD) {
  if (spawnSync(process.env.BUN || 'bun', [join(ROOT, 'web', 'scripts', 'build.ts')], {env, stdio: 'inherit'}).status !== 0) process.exit(1);
  env.SMOKE_BUILT = '1';
}
const run = (file, tag) => new Promise(r => {
  const t0 = Date.now(), p = spawn(process.execPath, [file], {cwd: import.meta.dirname, env, stdio: ['ignore', 'pipe', 'pipe']});
  // Lines stream as they come, each tagged with its smoke.
  const prefix = stream => {let rest = ''; stream.on('data', d => {const l = (rest + d).split('\n'); rest = l.pop(); for (const x of l) console.log(`[${tag}] ${x}`)}); stream.on('end', () => rest && console.log(`[${tag}] ${rest}`))};
  prefix(p.stdout); prefix(p.stderr);
  p.on('close', code => r({file, code, s: Math.round((Date.now() - t0) / 1000)}));
});
const results = await Promise.all([run('smoke.mjs', 'smoke'), run('smoke-more.mjs', 'more'), run('smoke-team.mjs', 'team'), run('smoke-auth.mjs', 'auth'), run('smoke-item.mjs', 'item'), run('smoke-news.mjs', 'news'), run('smoke-lists.mjs', 'lists')]);
for (const {file, code, s} of results) console.log(`${file}: ${s} s, exit ${code}`);
const failed = results.filter(x => x.code !== 0).map(x => x.file);
console.log(failed.length ? `Failed: ${failed.join(', ')}` : 'All smokes passed.');
process.exit(failed.length ? 1 : 0);
