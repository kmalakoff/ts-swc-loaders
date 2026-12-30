// remove NODE_OPTIONS to not interfere with tests
delete process.env.NODE_OPTIONS;

import assert from 'assert';
import cr from 'cr';
import spawn from 'cross-spawn-cb';
import { safeRmSync } from 'fs-remove-compat';
import { linkModule, unlinkModule } from 'module-link-unlink';
import path from 'path';
import url from 'url';

const [major, minor] = process.versions.node.split('.').map(Number);
// --enable-source-maps leaves stack frames on the compiled positions below Node 14.18
const mapsStackFrames = major > 14 || (major === 14 && minor >= 18);
const type = typeof __filename !== 'undefined' ? 'commonjs' : 'module';

const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const MODULE_DIR = path.join(__dirname, '..', '..');
const DATA_DIR = path.join(__dirname, '..', 'data', type);
const DATA_MODULE_DIR = path.join(DATA_DIR, 'node_modules');

const TS_SWC_CACHE_PATH = path.join(__dirname, '..', '..', '.tmp', 'ts-swc-cache');
const spawnOptions = {
  cwd: DATA_DIR,
  encoding: 'utf8',
  env: { ...process.env, TS_SWC_CACHE_PATH },
} as SpawnOptions;

import { parse, type SpawnOptions } from 'ts-swc-loaders';

describe(`conventions (${type})`, () => {
  before(linkModule.bind(null, MODULE_DIR, DATA_MODULE_DIR));
  after(unlinkModule.bind(null, MODULE_DIR, DATA_MODULE_DIR));
  beforeEach(() => safeRmSync(TS_SWC_CACHE_PATH));
  afterEach(() => safeRmSync(TS_SWC_CACHE_PATH));

  describe('conventions', () => {
    if (major <= 0) {
      it('loader', (done) => {
        const parsed = parse(type, './loader.js', ['./test/index.test-test.ts'], spawnOptions);
        spawn(parsed.command, parsed.args, parsed.options, (err, res) => {
          if (err) return done(err as Error);
          if (!res) return done(new Error('no res'));
          assert.equal(cr(String(res.stdout)).split('\n').slice(-2)[0], 'Success!');
          done();
        });
      });
    } else {
      it('node', (done) => {
        const parsed = parse(type, process.execPath, ['./test/index.test-test.ts'], spawnOptions);
        spawn(parsed.command, parsed.args, parsed.options, (err, res) => {
          if (err) return done(err as Error);
          if (!res) return done(new Error('no res'));
          assert.equal(cr(String(res.stdout)).split('\n').slice(-2)[0], 'Success!');
          done();
        });
      });
    }
  });

  describe('a "type": "commonjs" package', () => {
    // A module-mode run takes the ESM route above, so it covers the CommonJS fixture here.
    if (type === 'commonjs') return;
    const COMMONJS_DIR = path.join(__dirname, '..', 'data', 'commonjs');
    const options = { ...spawnOptions, cwd: COMMONJS_DIR };

    it('runs TypeScript through the --require bootstrap', (done) => {
      const parsed = parse('commonjs', process.execPath, ['./test/index.test-test.ts'], options);
      spawn(parsed.command, parsed.args, parsed.options, (err, res) => {
        if (err) return done(err as Error);
        if (!res) return done(new Error('no res'));
        assert.equal(cr(String(res.stdout)).split('\n').slice(-2)[0], 'Success!');
        done();
      });
    });

    it('loads a .mts file as ESM through the module bootstrap', (done) => {
      const parsed = parse('module', process.execPath, ['./test/esm.test-test.mts'], options);
      spawn(parsed.command, parsed.args, parsed.options, (err, res) => {
        if (err) return done(err as Error);
        if (!res) return done(new Error('no res'));
        assert.equal(cr(String(res.stdout)).split('\n').slice(-2)[0], 'Success!');
        done();
      });
    });
  });

  describe('happy path', () => {
    it('parses', (done) => {
      const parsed = parse(type, './loader.js', ['./test/index.test-test.ts'], spawnOptions);
      assert.equal(typeof parsed.command, 'string');
      assert.equal(typeof parsed.args[0], 'string');
      assert.equal(typeof parsed.options.cwd, 'string');
      assert.equal(typeof parsed.options.env, 'object');
      spawn(parsed.command, parsed.args, parsed.options, (err, res) => {
        if (err) return done(err as Error);
        if (!res) return done(new Error('no res'));
        assert.equal(res.status, 0);
        assert.equal(cr(String(res.stdout)).split('\n').slice(-2)[0], 'Success!');
        done();
      });
    });
  });

  describe('directory imports', () => {
    // https://github.com/kmalakoff/ts-swc-loaders/issues/80
    ['dir-bare', 'dir-slash', 'dir-index'].forEach((name) => {
      it(`resolves ${name} to the directory's index.ts`, (done) => {
        const parsed = parse(type, major <= 0 ? './loader.js' : process.execPath, [`./test/${name}.test-test.ts`], spawnOptions);
        spawn(parsed.command, parsed.args, parsed.options, (err, res) => {
          if (err) return done(err as Error);
          if (!res) return done(new Error('no res'));
          assert.equal(cr(String(res.stdout)).split('\n').slice(-2)[0], 'Success!');
          done();
        });
      });
    });
  });

  describe('source maps', () => {
    // https://github.com/kmalakoff/ts-swc-loaders/issues/81
    if (!mapsStackFrames) {
      it.skip('source maps need Node 14.18+: older releases report compiled positions');
      return;
    }
    it('maps stack traces back to the TypeScript source', (done) => {
      const parsed = parse(type, process.execPath, ['--enable-source-maps', './test/sourcemap-fixture.ts'], spawnOptions);
      spawn(parsed.command, parsed.args, parsed.options, (err, res) => {
        if (err) return done(err as Error);
        if (!res) return done(new Error('no res'));
        assert.equal(cr(String(res.stdout)).split('\n').slice(-2)[0], 'Success!');
        done();
      });
    });
  });
});
