// Builds the app into web/dist: index.html (with the icon sprite inline), What's new's pictures as they are, app.js and app.css (src/styles/index.css with
// each @import "part.css" line replaced by that file, verbatim).
//   bun run build                  # once
//   bun run build --watch --dev    # again whenever web/src or web/index.html changes (the server reads dist/ from disk)
// --dev is the development build: React's development mode under <StrictMode> (main.tsx), unminified, with a linked
// source map. The release build writes app.js.map beside it but links nothing: the binary leaves the map out.
// One classic script (format iife), not an ES module: jsdom runs it for tests/ui/smoke.mjs, and the server
// embeds plain files.
import { cpSync, mkdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WEB = join(import.meta.dir, '..'), OUT = join(WEB, 'dist');
const STYLES = join(WEB, 'src', 'styles');

/** index.css with its @import lines inlined: one plain file, no CSS transforms (Bun's CSS bundler would lower light-dark()). */
export function css() {
  return readFileSync(join(STYLES, 'index.css'), 'utf8').replace(/^@import "([\w.-]+\.css)";$/gm, (_, f: string) => readFileSync(join(STYLES, f), 'utf8').trimEnd());
}

export async function build(dev = false) {
  rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
  const r = await Bun.build({
    entrypoints: [join(WEB, 'src', 'main.tsx')], outdir: OUT, naming: 'app.js', target: 'browser', format: 'iife',
    minify: !dev, sourcemap: dev ? 'linked' : 'external', define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"' },
  });
  if (!r.success) { for (const m of r.logs) console.error(m); throw new Error('build failed') }
  writeFileSync(join(OUT, 'app.css'), css());
  cpSync(join(WEB, 'pictures'), join(OUT, 'pictures'), { recursive: true });
  const page = readFileSync(join(WEB, 'index.html'), 'utf8').replace('<!--sprite-->', readFileSync(join(WEB, 'src', 'sprite.svg'), 'utf8').trim());
  writeFileSync(join(OUT, 'index.html'), page);
}
if (import.meta.main) {
  const dev = process.argv.includes('--dev'), t = performance.now();
  await build(dev); console.log(`built web/dist${dev ? ' (development)' : ''} in ${Math.round(performance.now() - t)} ms`);
  if (process.argv.includes('--watch')) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => { clearTimeout(timer); timer = setTimeout(() => build(dev).then(() => console.log('rebuilt'), e => console.error(String(e))), 80) };
    for (const p of [join(WEB, 'src'), join(WEB, 'index.html')]) watch(p, { recursive: true }, again);
  }
}
