import assert from 'assert';
import { execFile } from 'child_process';
import fs from 'fs';
import { safeRmSync } from 'fs-remove-compat';
import os from 'os';
import path from 'path';
import { parse } from 'ts-swc-loaders';
import url from 'url';

// `node -e` defines require and __filename as globals, which a dual build must not mistake for its own CJS module scope
const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
// import() of a file or package needs 12.17 or 13.2; below that the build cannot be loaded as ES modules at all
const canImportESM = nodeMajor > 13 || (nodeMajor === 13 && nodeMinor >= 2) || (nodeMajor === 12 && nodeMinor >= 17);
const expected = JSON.stringify(parse('module', 'script.js', []));
const call = "JSON.stringify(m.parse('module', 'script.js', []))";

function evalScript(script: string, cwd: string, callback: (err?: Error) => void, cleanup?: () => void, output = expected) {
  execFile(process.execPath, ['-e', script], { cwd, encoding: 'utf8' }, (err, stdout, stderr) => {
    try {
      if (err) return callback(new Error(`${err.message}\n${stderr}`));
      assert.equal(String(stdout).trim(), output);
      callback();
    } finally {
      if (cleanup) cleanup();
    }
  });
}

describe('node -e', () => {
  it('cjs build by name', (done) => {
    evalScript(`var m = require('ts-swc-loaders'); console.log(${call})`, root, done);
  });

  if (!canImportESM) return;

  it('esm build by name', (done) => {
    evalScript(`import('ts-swc-loaders').then(function (m) { console.log(${call}); })`, root, done);
  });

  it('esm build from a directory with no node_modules above it', (done) => {
    // the eval's global require resolves from the cwd, so the cwd must be outside this repository
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-swc-loaders-'));
    // loaders read tsconfig.json from cwd at import time and log when absent
    fs.writeFileSync(path.join(cwd, 'tsconfig.json'), '{}');
    const specifier = url.pathToFileURL(path.join(root, 'dist', 'esm', 'index-esm.js')).href;
    // the index does not export COMPILERS, whose module resolves ts-swc-transform from its own folder
    const constantsURL = url.pathToFileURL(path.join(root, 'dist', 'esm', 'constants.js')).href;
    const transform = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'ts-swc-transform', 'package.json'), 'utf8'));
    const script = `Promise.all([import(${JSON.stringify(specifier)}), import(${JSON.stringify(constantsURL)})]).then(function (all) { var m = all[0]; console.log(${call}); console.log(all[1].COMPILERS[0]); })`;
    evalScript(script, cwd, done, () => safeRmSync(cwd), [expected, `ts-swc-transform@${transform.version}`].join('\n'));
  });
});
