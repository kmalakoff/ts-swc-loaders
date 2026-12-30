import assert from 'assert';
import fs from 'fs';
import { safeRmSync } from 'fs-remove-compat';
import mkdirp from 'mkdirp-classic';
import path from 'path';
import { Cache } from 'ts-swc-loaders';
import url from 'url';
import { COMPILERS } from '../../../src/constants.ts';
import { holdNoShare } from '../../lib/hold-no-share.ts';

const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const TEST_CACHE_PATH = path.join(__dirname, '..', '..', '..', '.tmp', 'cache-unit');

const DAY = 24 * 60 * 60 * 1000;

function entries(): string[] {
  return fs.readdirSync(TEST_CACHE_PATH).filter((name) => path.extname(name) === '.json');
}

function setAge(file: string, age: number): void {
  const time = new Date(Date.now() - age);
  fs.utimesSync(file, time, time);
}

describe('Cache', () => {
  let cache: Cache<{ code: string }>;

  beforeEach(() => {
    safeRmSync(TEST_CACHE_PATH);
    cache = new Cache({ cachePath: TEST_CACHE_PATH });
  });

  after(() => {
    safeRmSync(TEST_CACHE_PATH);
  });

  describe('set and get', () => {
    it('returns cached data on cache hit', () => {
      const key = cache.key('/test/file.ts', {});
      const hash = cache.hash('const x = 1;');
      assert.deepEqual(cache.set(key, { code: 'compiled' }, hash), { code: 'compiled' });
      assert.deepEqual(cache.get(key, hash), { code: 'compiled' });
    });

    it('writes one .json entry and no temporary files', () => {
      cache.set(cache.key('/test/file.ts', {}), { code: 'compiled' }, cache.hash('const x = 1;'));
      const names = entries();
      assert.deepEqual(fs.readdirSync(TEST_CACHE_PATH).sort(), names.concat(['trim.txt']));
      assert.equal(names.length, 1);
      assert.ok(/^[0-9a-f]{64}\.json$/.test(names[0]), names[0]);
    });

    it('misses when the content changes, keeping the old entry', () => {
      const key = cache.key('/test/file.ts', {});
      const hash = cache.hash('const x = 1;');
      cache.set(key, { code: 'compiled' }, hash);

      assert.equal(cache.get(key, cache.hash('const x = 2;')), null);
      assert.deepEqual(cache.get(key, hash), { code: 'compiled' });
    });

    it('misses when the options change', () => {
      const hash = cache.hash('const x = 1;');
      cache.set(cache.key('/test/file.ts', { target: 'es5' }), { code: 'compiled' }, hash);
      assert.equal(cache.get(cache.key('/test/file.ts', { target: 'es6' }), hash), null);
    });

    it('misses when the path changes', () => {
      const hash = cache.hash('const x = 1;');
      cache.set(cache.key('/a/file.ts', {}), { code: 'compiled' }, hash);
      assert.equal(cache.get(cache.key('/b/file.ts', {}), hash), null);
    });
  });

  describe('trim', () => {
    const MAX_AGE = 2 * DAY;
    let key: string;
    let old: string;

    beforeEach(() => {
      key = cache.key('/old.ts', {});
      cache.set(key, { code: 'old' }, 'hash');
      old = path.join(TEST_CACHE_PATH, entries()[0]);
      setAge(old, 3 * DAY);
    });

    it('deletes entries unused for longer than maxAge when due', () => {
      const recent = cache.key('/recent.ts', {});
      cache.set(recent, { code: 'recent' }, 'hash');
      const other = path.join(TEST_CACHE_PATH, 'other.tmp');
      fs.writeFileSync(other, 'not an entry', 'utf8');
      setAge(other, 3 * DAY);
      fs.writeFileSync(path.join(TEST_CACHE_PATH, 'trim.txt'), String(Date.now() - 2 * DAY), 'utf8');

      const aged = new Cache<{ code: string }>({ cachePath: TEST_CACHE_PATH, maxAge: MAX_AGE });
      assert.deepEqual(aged.get(recent, 'hash'), { code: 'recent' });
      assert.ok(!fs.existsSync(old));
      assert.ok(fs.existsSync(other));
    });

    it('does not scan again within a day', () => {
      const aged = new Cache<{ code: string }>({ cachePath: TEST_CACHE_PATH, maxAge: MAX_AGE });
      aged.get(cache.key('/missing.ts', {}), 'hash');
      assert.ok(fs.existsSync(old));
    });

    it('updates the modification time on a hit on an entry older than a day', () => {
      const before = Date.now();
      assert.deepEqual(cache.get(key, 'hash'), { code: 'old' });
      // file systems store the time with less precision than the clock
      assert.ok(fs.statSync(old).mtime.getTime() > before - DAY);
    });
  });

  describe('compiler versions', () => {
    it('lists ts-swc-transform and the compilers it resolves', () => {
      const version = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'node_modules', 'ts-swc-transform', 'package.json'), 'utf8')).version;
      assert.equal(COMPILERS[0], `ts-swc-transform@${version}`);
      assert.deepEqual(
        COMPILERS.slice(1).map((entry) => entry.split('@').slice(0, -1).join('@')),
        ['@swc/core', '@swc/wasm', 'typescript', 'ts-node']
      );
      assert.ok(/^typescript@\d/.test(COMPILERS[3]), COMPILERS[3]);
    });

    it('are part of the key', () => {
      const key = cache.key('/test/file.ts', {});
      assert.ok(/^[0-9a-f]{64}$/.test(key));
      assert.notEqual(key, cache.key('/test/file.ts', { compilers: 'other' }));
    });
  });

  describe('error handling', () => {
    it('treats a corrupted entry as a miss', () => {
      const key = cache.key('/test/file.ts', {});
      const hash = cache.hash('const x = 1;');
      cache.set(key, { code: 'compiled' }, hash);
      const name = entries()[0];
      fs.writeFileSync(path.join(TEST_CACHE_PATH, name), 'not valid json', 'utf8');

      assert.equal(cache.get(key, hash), null);
    });

    it('returns null when the entry does not exist', () => {
      assert.equal(cache.get(cache.key('/test/nonexistent.ts', {}), 'somehash'), null);
    });

    it('throws naming the folder and TS_SWC_CACHE_PATH when it cannot be created', () => {
      // a file where a parent folder should be
      mkdirp.sync(path.dirname(TEST_CACHE_PATH));
      fs.writeFileSync(TEST_CACHE_PATH, 'a plain file', 'utf8');
      const cachePath = path.join(TEST_CACHE_PATH, 'cache');
      const blocked = new Cache<{ code: string }>({ cachePath });
      const key = blocked.key('/test/file.ts', {});
      const named = (err: Error) => err.message.indexOf(`Cannot create the ts-swc cache folder ${cachePath}: `) === 0 && err.message.indexOf('Set TS_SWC_CACHE_PATH to another folder.') > 0;

      assert.throws(() => blocked.get(key, 'hash'), named);
      assert.throws(() => blocked.set(key, { code: 'compiled' }, 'hash'), named);
      assert.equal(fs.readFileSync(TEST_CACHE_PATH, 'utf8'), 'a plain file');
    });

    // chmod does not stop writes on Windows
    (process.platform === 'win32' ? it.skip : it)('throws naming the file when the folder cannot be written', () => {
      const key = cache.key('/test/file.ts', {});
      mkdirp.sync(TEST_CACHE_PATH);
      fs.chmodSync(TEST_CACHE_PATH, 0o500);
      const named = (err: Error) => err.message.indexOf(`Cannot write the ts-swc cache file ${TEST_CACHE_PATH}${path.sep}`) === 0 && err.message.indexOf('Set TS_SWC_CACHE_PATH to another folder.') > 0;
      try {
        assert.throws(() => cache.set(key, { code: 'compiled' }, 'hash'), named);
        assert.deepEqual(fs.readdirSync(TEST_CACHE_PATH), []);
      } finally {
        fs.chmodSync(TEST_CACHE_PATH, 0o700);
      }
    });

    (process.platform === 'win32' ? it : it.skip)('win32: set onto an entry held without delete sharing succeeds as a lost race', (done) => {
      const key = cache.key('/test/file.ts', {});
      cache.set(key, { code: 'first' }, 'hash');
      const names = fs.readdirSync(TEST_CACHE_PATH);
      holdNoShare(path.join(TEST_CACHE_PATH, entries()[0]), (holder) => {
        try {
          assert.deepEqual(cache.set(key, { code: 'second' }, 'hash'), { code: 'second' });
          assert.deepEqual(cache.get(key, 'hash'), { code: 'first' });
          assert.deepEqual(fs.readdirSync(TEST_CACHE_PATH), names);
          done();
        } catch (error) {
          done(error as Error);
        } finally {
          holder.kill();
        }
      });
    });

    it('recreates a folder another process removed', () => {
      const hash = cache.hash('const x = 1;');
      cache.set(cache.key('/a.ts', {}), { code: 'a' }, hash);
      safeRmSync(TEST_CACHE_PATH);
      cache.set(cache.key('/b.ts', {}), { code: 'b' }, hash); // lands in the removed folder: lost
      cache.set(cache.key('/c.ts', {}), { code: 'c' }, hash);
      assert.deepEqual(cache.get(cache.key('/c.ts', {}), hash), { code: 'c' });
    });
  });

  describe('hash generation', () => {
    it('generates same hash for same content', () => {
      assert.equal(cache.hash('const x = 1;'), cache.hash('const x = 1;'));
    });

    it('generates different hash for different content', () => {
      assert.notEqual(cache.hash('const x = 1;'), cache.hash('const x = 2;'));
    });
  });

  describe('clear', () => {
    it('removes cache directory and keeps working afterwards', () => {
      const key = cache.key('/test/file.ts', {});
      cache.set(key, { code: 'compiled' }, 'hash');
      assert.ok(fs.existsSync(TEST_CACHE_PATH));

      cache.clear({ silent: true });
      assert.ok(!fs.existsSync(TEST_CACHE_PATH));

      cache.set(key, { code: 'compiled' }, 'hash');
      assert.deepEqual(cache.get(key, 'hash'), { code: 'compiled' });
    });

    it('works when cache directory does not exist', () => {
      assert.doesNotThrow(() => {
        cache.clear({ silent: true });
      });
    });
  });
});
