import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ApiClient, ApiError } from "./client.js";

const realFetch = globalThis.fetch;
afterEach(() => {
    globalThis.fetch = realFetch;
});

function stubJobs(statuses: object[]) {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
        seen.push({ url, headers: init.headers as Record<string, string> });
        const body = statuses[Math.min(seen.length - 1, statuses.length - 1)];
        return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    return seen;
}

const client = new ApiClient({ baseUrl: "http://api.test/", token: "t", headers: { "X-Forwarded-For": "1.2.3.4" } });

test("waitForJob returns the result once the job succeeds", async () => {
    const seen = stubJobs([{ status: "RUNNING", step: "Reading CV" }, { status: "SUCCESS", result: { ok: 1 } }]);
    assert.deepEqual(await client.waitForJob("j1", { intervalMs: 1 }), { status: "SUCCESS", result: { ok: 1 } });
    assert.equal(seen[0].url, "http://api.test/api/v1/users/ai-jobs/j1");
    assert.equal(seen[0].headers.Authorization, "Bearer t");
    assert.equal(seen[0].headers["X-Forwarded-For"], "1.2.3.4");
});

test("waitForJob hands back a still-running job before the timeout", async () => {
    stubJobs([{ status: "RUNNING", step: "Optimizing experience 2 of 5" }]);
    const out = await client.waitForJob("j2", { timeoutMs: 5, intervalMs: 10 });
    assert.equal(out.status, "RUNNING");
    assert.ok("next" in out && out.next.includes("get_job_status"));
    assert.ok("step" in out && out.step === "Optimizing experience 2 of 5");
});

test("waitForJob reports job errors", async () => {
    stubJobs([{ status: "ERROR", error: "Model unavailable" }]);
    assert.deepEqual(await client.waitForJob("j3"), { status: "ERROR", error: "Model unavailable" });
});

test("HTTP errors surface the server message", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "Missing scope: ai:run" }), { status: 403 })) as typeof fetch;
    await assert.rejects(client.request("GET", "/users/me"), (e: ApiError) => e.status === 403 && e.message === "Missing scope: ai:run (HTTP 403)");
});

test("no token gives a setup hint and the sign-up link, without calling the API", async () => {
    await assert.rejects(new ApiClient({ baseUrl: "http://x", appUrl: "http://app" }).request("GET", "/users/me"), (e: ApiError) =>
        /APPLYASSISTS_TOKEN/.test(e.message) && e.message.includes("http://app/signup")
    );
});

test("a rejected sign-in says how to sign in again", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "Invalid or expired access token" }), { status: 401 })) as typeof fetch;
    await assert.rejects(client.request("GET", "/users/me"), (e: ApiError) => e.message.includes("login") && e.message.includes("/connected-apps"));
});
