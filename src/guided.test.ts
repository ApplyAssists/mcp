import { test } from "node:test";
import assert from "node:assert/strict";
import { nextBatch } from "./tools/guided.js";

test("guided questions are batched without two occurrences of one placeholder", () => {
    const q = (key: string) => ({ key });
    const keys = (qs: { key: string }[]) => nextBatch(qs).map((x) => x.key);
    assert.deepEqual(keys([q("placeholder|info:about|[X]|0"), q("dates|exp:1||0"), q("placeholder|info:about|[Y]|0")]), [
        "placeholder|info:about|[X]|0", "dates|exp:1||0", "placeholder|info:about|[Y]|0",
    ]);
    // The second [X] in the same text waits for the first, and nothing after it jumps ahead.
    assert.deepEqual(keys([q("placeholder|info:about|[X]|0"), q("placeholder|info:about|[X]|1"), q("dates|exp:1||0")]), ["placeholder|info:about|[X]|0"]);
    assert.equal(nextBatch(Array.from({ length: 9 }, (_, i) => q(`location|exp:${i}||0`))).length, 4);
});
