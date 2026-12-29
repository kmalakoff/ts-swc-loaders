import loadConfigSync, { type TSConfig } from 'read-tsconfig-sync';

export default function loadTSConfig(path: string): TSConfig {
  let tsconfig = loadConfigSync(path);
  if (!tsconfig || !tsconfig.path) {
    console.log(`tsconfig.json not found at: ${path}`);
    tsconfig = { path: '', config: {} };
  }
  tsconfig.path = tsconfig.path || '';
  tsconfig.config = tsconfig.config || {};
  tsconfig.config.compilerOptions = tsconfig.config.compilerOptions || {};
  // The loaders never write files, so a tsconfig asking for a source map gets it inline in the loaded code.
  const compilerOptions = tsconfig.config.compilerOptions as { sourceMap?: boolean; inlineSourceMap?: boolean };
  if (compilerOptions.sourceMap) {
    compilerOptions.inlineSourceMap = true;
    delete compilerOptions.sourceMap;
  }
  tsconfig.config.include = tsconfig.config.include || [];
  tsconfig.config.exclude = tsconfig.config.exclude || [];
  return tsconfig;
}
