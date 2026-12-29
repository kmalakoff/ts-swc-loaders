import crypto from 'crypto';
import fs from 'fs';
import { safeRmSync } from 'fs-remove-compat';
import mkdirp from 'mkdirp-classic';
import path from 'path';
import tempSuffix from 'temp-suffix';

import { COMPILERS, DEFAULT_CACHE_PATH } from '../constants.ts';
import type { CacheOptions, ClearOptions } from '../types.ts';

const LOST_RACE_CODES: Record<string, boolean> = { EPERM: true, EEXIST: true, ENOTEMPTY: true };

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export default class Cache<T> {
  private cachePath: string;
  private created = false;

  // maxAge is accepted for compatibility and ignored: entries are named by their content.
  constructor(options: CacheOptions = {}) {
    this.cachePath = options.cachePath || process.env.TS_SWC_CACHE_PATH || DEFAULT_CACHE_PATH;
  }

  clear(options: ClearOptions = {}): void {
    // the default folder's parent also holds what versions before 2.10 wrote
    const folder = this.cachePath === DEFAULT_CACHE_PATH ? path.dirname(DEFAULT_CACHE_PATH) : this.cachePath;
    safeRmSync(folder);
    this.created = false;
    if (!options.silent) console.log(`Cleared ${folder}`);
  }

  hash(contents: string): string {
    return crypto.createHash('sha512').update(contents).digest('hex');
  }

  key(filePath: string, options: object): string {
    return sha256(JSON.stringify([COMPILERS, filePath, options]));
  }

  get(key: string, hash: string): T | null {
    this.create();
    try {
      return JSON.parse(fs.readFileSync(this.file(key, hash), 'utf8'));
    } catch (_err) {
      return null;
    }
  }

  set(key: string, data: T, hash: string): T {
    this.create();
    const file = this.file(key, hash);
    const temp = tempSuffix(file);
    let renaming = false;
    try {
      fs.writeFileSync(temp, JSON.stringify(data), 'utf8');
      renaming = true;
      fs.renameSync(temp, file);
    } catch (err) {
      try {
        fs.unlinkSync(temp);
      } catch (_err) {
        // no temporary file to remove
      }
      const code = (err as NodeJS.ErrnoException).code as string;
      // Another process may have won the rename (Windows reports EPERM when the destination is held open): that is success only
      // when a file is at `file`.
      if (renaming && LOST_RACE_CODES[code] && fs.existsSync(file) && fs.statSync(file).isFile()) return data;
      if (code !== 'ENOENT') throw new Error(`Cannot write the ts-swc cache file ${file}: ${(err as Error).message}. Set TS_SWC_CACHE_PATH to another folder.`);
      // another process cleared the folder mid-run: recreate it on the next call
      this.created = false;
    }
    return data;
  }

  private file(key: string, hash: string): string {
    return path.join(this.cachePath, `${sha256(key + hash)}.json`);
  }

  // Once per process; a new folder is private to the user.
  private create(): void {
    if (this.created) return;
    try {
      mkdirp.sync(this.cachePath, 0o700);
    } catch (err) {
      throw new Error(`Cannot create the ts-swc cache folder ${this.cachePath}: ${(err as Error).message}. Set TS_SWC_CACHE_PATH to another folder.`);
    }
    this.created = true;
  }
}
