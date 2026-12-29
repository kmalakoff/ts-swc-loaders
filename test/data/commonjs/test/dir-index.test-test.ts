import assert from "assert";
import exit from "exit-compat";

import meta from "./lib/meta-extractor/index";

assert.equal(meta, "meta", "directory index not resolved");
console.log("Success!");

exit(0); // ensure stdout is drained
