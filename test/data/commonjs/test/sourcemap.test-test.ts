import assert from "assert";
import exit from "exit-compat";

interface Thing {
  a: number;
}

function boom(t: Thing): never {
  throw new Error("boom " + t.a);
}

let stack = "";
try {
  boom({ a: 1 });
} catch (e) {
  stack = String((e as Error).stack);
}

// The thrown line is line 9 of this file. Without the source map, swc's output drops the type-only lines above it.
const frame = stack.split("\n").filter((l) => l.indexOf("at boom") >= 0)[0] || "";
assert.ok(/sourcemap\.test-test\.ts:9:/.test(frame), "stack not mapped to the TypeScript source: " + frame);
console.log("Success!");

exit(0); // ensure stdout is drained
