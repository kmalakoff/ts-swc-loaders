import Module from 'module';
import path from 'path';
import url from 'url';
import { hasReliableRegisterHooks } from '../compat.ts';
import type { ParseResult, SpawnOptions } from '../types.ts';

// `node -e`, `node -p` and stdin scripts define require and __filename as globals, so a typeof check alone
// sends the ESM build down the CJS branch there; only the CJS build has module-scoped bindings that differ from the globals.
const __dirname = path.dirname(typeof __filename !== 'undefined' && __filename !== global.__filename ? __filename : url.fileURLToPath(import.meta.url));
const dist = path.join(__dirname, '..', '..');
const loaderCJS = path.join(dist, 'cjs', 'index-cjs.js');
const loaderESMBase = path.join(dist, 'esm', 'index-esm.js');
const loaderESM = url.pathToFileURL ? url.pathToFileURL(loaderESMBase).toString() : loaderESMBase;
// tsds build mirrors src/, so src/esm/register-hooks.ts lands at dist/esm/esm/register-hooks.js.
const registerHooksBase = path.join(dist, 'esm', 'esm', 'register-hooks.js');
const registerHooksURL = url.pathToFileURL ? url.pathToFileURL(registerHooksBase).toString() : registerHooksBase;

// register-hooks.ts's sync load hook injects the json import attribute itself (measured on Node 26),
// so where registerHooks is reliable the deprecated async module.register() is skipped entirely.
const js = hasReliableRegisterHooks ? `data:text/javascript,const h = await import("${registerHooksURL}"); h.registerSyncHooks();` : `data:text/javascript,import { register } from "node:module"; import { pathToFileURL } from "node:url"; register("${loaderESM}", pathToFileURL("./"));`;

// A command that already IS the node executable must not also be handed to node as a script.
// Windows spells it node.exe / node.cmd and matches filenames case-insensitively (cross-spawn-cb's parse).
const NODES = ['node', 'node.exe', 'node.cmd'];
function isNode(command: string): boolean {
  return NODES.indexOf(path.basename(command).toLowerCase()) >= 0;
}

export default function parse(type: string, command: string, args: string[], options: SpawnOptions = {}): ParseResult {
  if (type === 'commonjs') return { command, args: ['--require', loaderCJS].concat(args), options };

  // module.register (18.19 / 20.6) is the true boundary for the --import bootstrap: it implies --import.
  // Without it NODE_OPTIONS carries the loader, which survives wrappers that re-spawn node (mocha's bin does).
  if (typeof (Module as { register?: unknown }).register !== 'function') {
    // https://stackoverflow.com/questions/55778283/how-to-disable-warnings-when-node-is-launched-via-a-global-shell-script
    const env = { ...(options.env || process.env) };
    env.NODE_OPTIONS = `--loader ${loaderESM} ${env.NODE_OPTIONS || ''}`;
    // Run the command as an argument to node rather than as an executable: npm only sets the
    // executable bit on bins it links, so an aliased copy losing a bin-name collision has none.
    return {
      command: process.execPath,
      args: isNode(command) ? args : [command].concat(args),
      options: { ...options, env },
    };
  }
  const importArgs = isNode(command) ? ['--import', js].concat(args) : ['--import', js, command].concat(args);

  return {
    command: process.execPath,
    args: importArgs,
    options,
  };
}
