import assert from 'assert';
import spawn from 'cross-spawn-cb';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parse } from 'ts-swc-loaders';
import url from 'url';

// `node -e` defines require and __filename as globals, which a dual build must not mistake for its own CJS module scope
const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const canImportESM = nodeMajor > 13 || (nodeMajor === 13 && nodeMinor >= 2) || (nodeMajor === 12 && nodeMinor >= 17);
const call = "JSON.stringify(m.parse('module', 'script.js', []))";

function evalScript(script: string, cwd: string, callback: (err?: Error) => void, cleanup?: () => void, expected = JSON.stringify(parse('module', 'script.js', []))) {
  spawn(process.execPath, ['-e', script], { cwd, encoding: 'utf8' }, (err, res) => {
    try {
      if (err) return callback(new Error(`${err.message}\n${(err as { stderr?: string }).stderr || ''}`));
      assert.equal(String(res?.stdout).trim(), expected);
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
    // the eval's global require resolves from the cwd, so the cwd must be outside this repository.
    // The modules are imported singly: the package entry also loads cross-spawn-cb, which has the same fault until it releases the fix.
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-swc-loaders-'));
    const parseURL = url.pathToFileURL(path.join(root, 'dist', 'esm', 'lib', 'parse.js')).href;
    const constantsURL = url.pathToFileURL(path.join(root, 'dist', 'esm', 'constants.js')).href;
    const transform = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'ts-swc-transform', 'package.json'), 'utf8'));
    const expected = [JSON.stringify(parse('module', 'script.js', [])), `ts-swc-transform@${transform.version}`].join('\n');
    const script = `Promise.all([import(${JSON.stringify(parseURL)}), import(${JSON.stringify(constantsURL)})]).then(function (m) { console.log(JSON.stringify(m[0].default('module', 'script.js', []))); console.log(m[1].COMPILERS[0]); })`;
    evalScript(script, cwd, done, () => fs.rmdirSync(cwd), expected);
  });
});
