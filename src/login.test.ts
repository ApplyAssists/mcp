import { test } from "node:test";
import assert from "node:assert/strict";
import { connectedPageUrl } from "./login.js";

test("sign-in ends on the app's connected page, with the outcome and the tool", () => {
    assert.equal(
        connectedPageUrl("http://localhost:5173", { ok: true }, "Claude Code"),
        "http://localhost:5173/oauth/connected?status=connected&tool=Claude+Code"
    );
    const failed = new URL(connectedPageUrl("https://app.applyassists.com", { ok: false, message: "You cancelled the connection." }));
    assert.equal(failed.pathname, "/oauth/connected");
    assert.equal(failed.searchParams.get("status"), "error");
    assert.equal(failed.searchParams.get("message"), "You cancelled the connection.");
    assert.equal(failed.searchParams.get("tool"), null);
});
