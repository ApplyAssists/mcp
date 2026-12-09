#!/usr/bin/env node
// Entry point: check Node first, then load everything else. The dynamic import means no dependency
// (the MCP SDK, playwright-core, which exits the process on old Node) runs before the check.
import { nodeVersionError } from "./nodeVersion.js";

const error = nodeVersionError();
if (error) {
    console.error(error);
    process.exit(1);
}
await import("./cli.js");
