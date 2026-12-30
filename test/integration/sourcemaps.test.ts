// remove NODE_OPTIONS to not interfere with tests
delete process.env.NODE_OPTIONS;

import assert from 'assert';
import cr from 'cr';
import spawn from 'cross-spawn-cb';
import { safeRmSync } from 'fs-remove-compat';
import Module from 'module';
import path from 'path';
import url from 'url';
import { hasReliableRegisterHooks } from '../../src/compat.ts';

const [major, minor] = process.versions.node.split('.').map(Number);
// --enable-source-maps leaves stack frames on the compiled positions below Node 14.18
const mapsStackFrames = major > 14 || (major === 14 && minor >= 18);
const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', '..', 'dist');
const DATA_DIR = path.join(__dirname, '..', 'data', 'sourcemap');
const TS_SWC_CACHE_PATH = path.join(__dirname, '..', '..', '.tmp', 'ts-swc-cache-sourcemaps');
const THROW_LINE = '6';

function run(route: { args: string[]; entry: string }, variant: string, done: (err: Error | null, frame?: string) => void) {
  const args = ['--enable-source-maps'].concat(route.args, [path.join(DATA_DIR, route.entry)]);
  spawn(process.execPath, args, { cwd: path.join(DATA_DIR, variant), encoding: 'utf8', env: { ...process.env, TS_SWC_CACHE_PATH } }, (err, res) => {
    if (err) return done(err as Error);
    if (!res) return done(new Error('no res'));
    const lines = cr(String(res.stdout)).split('\n');
    done(null, lines.filter((l: string) => l.indexOf('frame ') === 0)[0]);
  });
}

describe('source maps', () => {
  if (!mapsStackFrames) {
    it.skip('source maps need Node 14.18+: older releases report compiled positions');
    return;
  }
  const loaderCJS = path.join(DIST, 'cjs', 'index-cjs.js');
  const loaderESM = url.pathToFileURL(path.join(DIST, 'esm', 'index-esm.js')).toString();
  const registerHooks = url.pathToFileURL(path.join(DIST, 'esm', 'esm', 'register-hooks.js')).toString();
  const hasRegister = typeof (Module as { register?: unknown }).register === 'function';

  // Node's own entry-point handling runs a .ts entry itself, so the CJS route reaches the require() hook through a .cjs entry.
  const routes: { name: string; args: string[]; entry: string }[] = [{ name: 'CJS --require', args: ['--require', loaderCJS], entry: 'require-throw.cjs' }];
  if (hasReliableRegisterHooks) routes.push({ name: 'ESM registerHooks', entry: 'throw.ts', args: ['--import', `data:text/javascript,const h = await import("${registerHooks}"); h.registerSyncHooks();`] });
  if (hasRegister) routes.push({ name: 'ESM loaderCurrent (module.register)', entry: 'throw.ts', args: ['--import', `data:text/javascript,import { register } from "node:module"; register("${loaderESM}");`] });
  routes.push({ name: 'ESM loaderLegacy (--loader)', args: ['--loader', loaderESM], entry: 'throw.ts' });
  beforeEach(() => safeRmSync(TS_SWC_CACHE_PATH));
  afterEach(() => safeRmSync(TS_SWC_CACHE_PATH));

  routes.forEach((route) => {
    describe(route.name, () => {
      ['map', 'inline'].forEach((variant) => {
        it(`maps a throw to its TypeScript line with ${variant === 'map' ? 'sourceMap' : 'inlineSourceMap'}`, (done) => {
          run(route, variant, (err, frame) => {
            if (err) return done(err);
            assert.ok(frame && frame.indexOf(`frame ${THROW_LINE}:`) === 0, `stack not mapped to the TypeScript source: ${frame}`);
            done();
          });
        });
      });

      it('leaves the compiled positions when the tsconfig asks for no map', (done) => {
        run(route, 'none', (err, frame) => {
          if (err) return done(err);
          assert.ok(frame && frame.indexOf(`frame ${THROW_LINE}:`) !== 0, `unexpectedly mapped: ${frame}`);
          done();
        });
      });
    });
  });
});
