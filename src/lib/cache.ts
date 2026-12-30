import crypto from 'crypto';
import fs from 'fs';
import { safeRmSync } from 'fs-remove-compat';
import mkdirp from 'mkdirp-classic';
import path from 'path';
import tempSuffix from 'temp-suffix';

import { COMPILERS, DEFAULT_CACHE_PATH, DEFAULT_MAX_AGE, TOUCH_INTERVAL, TRIM_CLOCK_SKEW, TRIM_INTERVAL } from '../constants.ts';
import type { CacheOptions, ClearOptions } from '../types.ts';

const LOST_RACE_CODES: Record<string, boolean> = { EPERM: true, EEXIST: true, ENOTEMPTY: true };

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export default class Cache<T> {
  private cachePath: string;
  private maxAge: number;
  private created = false;

  constructor(options: CacheOptions = {}) {
    this.cachePath = options.cachePath || process.env.TS_SWC_CACHE_PATH || DEFAULT_CACHE_PATH;
    this.maxAge = options.maxAge || DEFAULT_MAX_AGE;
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
    const file = this.file(key, hash);
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.touch(file);
      return data;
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

  // The modification time records the last use, written at most once per TOUCH_INTERVAL.
  private touch(file: string): void {
    try {
      const now = new Date();
      if (now.getTime() - fs.statSync(file).mtime.getTime() > TOUCH_INTERVAL) fs.utimesSync(file, now, now);
    } catch (_err) {
      // the entry is already read: a time that cannot be updated only lets it be trimmed sooner
    }
  }

  // Deletes entries unused for maxAge, at most once per TRIM_INTERVAL across processes (as Go's build cache does).
  private trim(): void {
    try {
      const now = Date.now();
      const stamp = path.join(this.cachePath, 'trim.txt');
      let last = NaN;
      try {
        last = Number(fs.readFileSync(stamp, 'utf8'));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      // a missing or unparsable time is NaN, which is due
      if (now - last < TRIM_INTERVAL && last - now <= TRIM_CLOCK_SKEW) return;
      fs.writeFileSync(stamp, String(now), 'utf8'); // before the scan, so other processes skip it

      const names = fs.readdirSync(this.cachePath);
      for (let i = 0; i < names.length; i++) {
        if (path.extname(names[i]) !== '.json') continue;
        const file = path.join(this.cachePath, names[i]);
        try {
          if (now - fs.statSync(file).mtime.getTime() > this.maxAge) fs.unlinkSync(file);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err; // ENOENT: another process deleted it
        }
      }
    } catch (_err) {
      // trimming is housekeeping: it never fails a compile
    }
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
    this.trim();
  }
}
