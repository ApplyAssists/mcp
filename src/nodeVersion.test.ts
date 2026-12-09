import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeVersionError } from "./nodeVersion.js";

test("old Node gets a message with the version, its path and the fix", () => {
    const message = nodeVersionError("18.20.7", "/x/node") ?? "";
    for (const part of ["18.20.7", "/x/node", "nvm alias default 22"]) assert.ok(message.includes(part), part);
    assert.equal(nodeVersionError("20.0.0", "/x"), null);
    assert.equal(nodeVersionError("24.1.0", "/x"), null);
});
