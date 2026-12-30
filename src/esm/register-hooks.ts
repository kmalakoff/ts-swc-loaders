import fs from 'fs';
import Module from 'module';
import path from 'path';
import match from 'test-match';
import { constants, resolveFileSync, toPath, transformSync } from 'ts-swc-transform';
import { pathToFileURL } from 'url';
import cache from '../cache.ts';
import { hasRequireModule } from '../compat.ts';
import { moduleRegEx, typeFileRegEx } from '../constants.ts';
import loadTSConfig from '../lib/load-ts-config.ts';
import type { LoadContext, Loaded, ResolveContext, Resolved } from '../types.ts';
import extToFormat from './ext-to-format.ts';
import fileType from './file-type.ts';

const tsconfig = loadTSConfig(process.cwd());
const matcher = match({
  cwd: path.dirname(tsconfig.path),
  include: tsconfig.config.include as string[],
  exclude: tsconfig.config.exclude as string[],
});
const { extensions } = constants;

// Synchronous resolve hook for module.registerHooks()
export function resolveSync(specifier: string, context: ResolveContext, nextResolve: (specifier: string, context?: ResolveContext) => Resolved): Resolved {
  // Skip built-in modules
  if (specifier.startsWith('node:') || Module.builtinModules.includes(specifier)) {
    return nextResolve(specifier, context);
  }

  // Bare specifiers resolve through the host's own algorithm: toPath throws on ones nextResolve
  // finds perfectly well.
  if (moduleRegEx.test(specifier) || specifier[0] === '#') {
    return nextResolve(specifier, context);
  }

  let filePath: string;
  try {
    filePath = toPath(specifier, context);
  } catch (_err) {
    return nextResolve(specifier, context);
  }
  const ext = path.extname(filePath);

  // filtered
  if (!matcher(filePath)) {
    const data = nextResolve(specifier, context);
    // require()'s default resolve leaves format unset for Node to infer; forcing commonjs here
    // breaks a require(esm) target such as mocha's own files under "type": "module".
    if (path.isAbsolute(filePath) && !ext) data.format = 'commonjs';
    return data;
  }

  // use default resolve and infer from package type
  filePath = resolveFileSync(specifier, context) as string;
  if (!filePath) throw new Error(`${specifier} not found. parentURL: ${context.parentURL}`);
  // An extensionless specifier resolves to a file with its own extension (e.g. a directory's
  // index.mjs): that extension is authoritative over the specifier's, so re-derive it.
  const data: Resolved = {
    url: pathToFileURL(filePath).href,
    format: extToFormat(path.extname(filePath)),
    shortCircuit: true,
  };
  if (!data.format) data.format = fileType(filePath);
  return data;
}

// Synchronous load hook for module.registerHooks()
export function loadSync(url: string, context: LoadContext, nextLoad: (url: string, context?: LoadContext) => Loaded): Loaded {
  // Skip built-in modules
  if (url.startsWith('node:') || Module.builtinModules.includes(url)) {
    return nextLoad(url, context);
  }

  // registerHooks only exists from Node 22.15, where json imports need importAttributes (not the
  // older importAssertions key); without this, an unattributed json import throws ERR_IMPORT_ATTRIBUTE_MISSING.
  if (url.endsWith('.json')) {
    (context as Record<string, unknown>).importAttributes = {
      ...(((context as Record<string, unknown>).importAttributes as Record<string, unknown>) || {}),
      type: 'json',
    };
  }

  const data = nextLoad(url, context);
  // Only the import() path is left to Node's CJS loader; the CJS loader's own call (conditions
  // include 'require') must still get the transform, since nothing else will supply it.
  if (hasRequireModule && data.format === 'commonjs' && !(context.conditions || []).includes('require')) return data;
  const filePath = toPath(data.responseURL || url, context);
  const ext = path.extname(filePath);

  // Read source if not provided for module type
  if (!data.source && data.format === 'module') {
    try {
      data.source = fs.readFileSync(filePath);
    } catch (_err) {
      // File may not exist or not readable
    }
  }

  // filtered
  if (!matcher(filePath)) return data;
  if (typeFileRegEx.test(filePath)) {
    return {
      ...data,
      format: 'module',
      source: '',
    };
  }
  if (ext === '.json') return data;
  if (extensions.indexOf(ext) < 0) return data;

  // transform
  if (!data.source) {
    try {
      data.source = fs.readFileSync(filePath);
    } catch (_err) {
      return data;
    }
  }
  const contents = data.source.toString();
  const key = cache.key(filePath, tsconfig);
  const hash = cache.hash(contents);
  const compiled = cache.get(key, hash) || cache.set(key, transformSync(contents, filePath, tsconfig), hash);
  return {
    ...data,
    source: compiled.code,
    shortCircuit: true,
  };
}

// Register synchronous hooks if module.registerHooks is available (Node 22.15+)
// This enables TypeScript transpilation for both import() and require() calls
export function registerSyncHooks(): boolean {
  if (typeof Module.registerHooks === 'function') {
    // Cast hooks since our internal types differ slightly from @types/node
    // but are runtime compatible (same function signatures, different context types)
    Module.registerHooks({
      // biome-ignore lint/suspicious/noExplicitAny: Type cast needed for hook compatibility
      resolve: resolveSync as any,
      // biome-ignore lint/suspicious/noExplicitAny: Type cast needed for hook compatibility
      load: loadSync as any,
    });
    return true;
  }
  return false;
}
