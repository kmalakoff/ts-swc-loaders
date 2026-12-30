# Changelog

All notable changes to ts-swc-loaders are documented here.

## [2.10.7] - 2026-12-29

### Fixed

- Cache entries unused for 30 days (or `maxAge`) are now deleted, checked at most once a day.

## [2.10.6] - 2026-12-29

### Fixed

- A cache folder that exists but cannot be written now fails with an error naming the file instead of silently running uncached.

## [2.10.5] - 2026-12-29

### Changed

- The cache is back in `~/.ts-swc/cache` on every OS (2.10.0 to 2.10.4 used the system temp folder). Run `ts-swc --clear` to remove caches from earlier versions.

### Fixed

- A cache folder that cannot be created now fails with an error naming it instead of silently running uncached.

## [2.10.4] - 2026-12-29

### Fixed

- A compiler's `package.json` that exists but cannot be read or parsed now throws an error naming the file, instead of being treated as not installed.

## [2.10.3] - 2026-12-29

### Fixed

- Importing the ES module build from node -e, node -p or a script piped to Node no longer resolves files and dependencies from the current directory (or crashes); it now behaves as it does from a script file.

## [2.10.2] - 2026-12-28

### Fixed

- Stack traces and coverage from TypeScript run through the loaders now point at the original `.ts` line and column when the tsconfig enables `sourceMap` or `inlineSourceMap`. The loaders previously loaded code with no source map, so positions referred to the compiled output. The map is inline in the loaded code, because the loaders write no files; run Node with `--enable-source-maps` for stack traces. A tsconfig that asks for neither gets no map. Requires ts-swc-transform 2.13.3 or later.

## [2.10.0] - 2026-11-17

### Fixed

- Cache entries are tied to the compiler versions, so upgrading `ts-swc-transform`, `@swc/core`, `@swc/wasm`, `typescript` or `ts-node` no longer serves output compiled by the old version.

## [2.8.2] - 2026-09-06

### Changed

- On Node 20.19 through 22.22.2, the loader no longer installs a CommonJS `require()` hook for
  TypeScript. Tools such as mocha that try `require()` before `import()` now load `.ts` files as ES
  modules on those versions, so a package's `import` condition is exercised there instead of its
  `require` condition. `require()` of a `.ts` file directly from CommonJS is not supported on those
  Node versions.
