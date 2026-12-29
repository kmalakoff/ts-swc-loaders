import assert from 'assert';
import fs from 'fs';
import { safeRmSync } from 'fs-remove-compat';
import mkdirp from 'mkdirp-classic';
import path from 'path';
import url from 'url';
import { versionFrom } from '../../src/constants.ts';

const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const TEST_DIR = path.join(__dirname, '..', '..', '.tmp', 'constants-unit');
const packageFile = path.join(TEST_DIR, 'node_modules', 'broken', 'package.json');

describe('versionFrom', () => {
  beforeEach(() => {
    safeRmSync(TEST_DIR);
    mkdirp.sync(path.dirname(packageFile));
  });

  after(() => {
    safeRmSync(TEST_DIR);
  });

  it('finds the package in a parent folder', () => {
    fs.writeFileSync(packageFile, '{"version":"1.2.3"}');
    assert.equal(versionFrom(path.join(TEST_DIR, 'nested', 'folder'), 'broken'), '1.2.3');
  });

  it('throws naming a package.json that is not valid JSON', () => {
    fs.writeFileSync(packageFile, '{');
    assert.throws(
      () => versionFrom(path.join(TEST_DIR, 'nested'), 'broken'),
      (err: Error) => err.message.indexOf(packageFile) >= 0
    );
  });
});
