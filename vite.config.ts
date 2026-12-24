import { createHash } from 'node:crypto';
import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { build, defineConfig, type Plugin } from 'vite';

const root = import.meta.dirname;

/** The pack to ship: a release pack chosen by build-release, or the labeled test fixtures. */
function packDir(): string {
  if (process.env.EF_CONTENT_DIR) return process.env.EF_CONTENT_DIR;
  const releases = path.join(root, 'build/fixtures/releases');
  if (!existsSync(path.join(releases, 'latest.json'))) throw new Error('No case pack found. Run "npm run fixtures" first.');
  const { contentVersion } = JSON.parse(readFileSync(path.join(releases, 'latest.json'), 'utf8')) as { contentVersion: string };
  return path.join(releases, contentVersion);
}

const CSP = "default-src 'self'; media-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

function app(): Plugin {
  let outDir = '';
  return {
    name: 'eyeball-ef',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    configureServer(server) {
      server.middlewares.use('/content', (req, res, next) => {
        const file = path.join(packDir(), path.normalize('/' + (req.url ?? '').replace(/\?.*$/, '')));
        if (!existsSync(file) || !statSync(file).isFile()) return next();
        const size = statSync(file).size, m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
        res.setHeader('content-type', { '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' }[path.extname(file)] ?? 'application/json');
        res.setHeader('accept-ranges', 'bytes');
        if (!m) return void createReadStream(file).pipe(res);
        const start = Number(m[1]), end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        res.statusCode = 206;
        res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
        createReadStream(file, { start, end }).pipe(res);
      });
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html, ctx) => ctx.server ? html : html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${CSP}">`),
    },
    async closeBundle() {
      if (!outDir || !existsSync(path.join(outDir, 'index.html'))) return;
      const shell = readdirSync(outDir, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
        .map(e => path.relative(outDir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
        .filter(f => !f.startsWith('content/') && f !== 'sw.js').sort();
      const h = createHash('sha256').update(readFileSync(path.join(root, 'src/app/sw.ts'))).update(readFileSync(path.join(root, 'src/app/range.ts')));
      for (const f of shell) h.update(f).update(readFileSync(path.join(outDir, f)));
      cpSync(packDir(), path.join(outDir, 'content'), { recursive: true });
      await build({
        configFile: false, logLevel: 'warn', publicDir: false,
        define: { __SHELL__: JSON.stringify(shell), __SHELL_VERSION__: JSON.stringify(h.digest('hex').slice(0, 12)) },
        build: { outDir, emptyOutDir: false, lib: { entry: path.join(root, 'src/app/sw.ts'), formats: ['iife'], name: 'sw', fileName: () => 'sw.js' } },
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [app()],
  build: { target: 'es2022', sourcemap: false, assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 60000 },
} as Parameters<typeof defineConfig>[0]);
