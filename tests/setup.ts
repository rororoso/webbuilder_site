import { mkdirSync } from "node:fs";
import path from "node:path";

// A fresh clone has no ignored test output directory yet.
mkdirSync(path.resolve("test-results"), { recursive: true });
