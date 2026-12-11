import { test } from "node:test";
import assert from "node:assert/strict";
import type { ApiClient } from "./client.js";
import { checkJobFit, getProfile, recommendJobs } from "./tools/profile.js";
import { createApplication } from "./tools/applications.js";

const profile = {
    name: "Ana",
    info: [{ category: "about", info: "Engineer" }],
    experiences: [{ id: "e1", position: "Dev", original: "old text" }],
    guidedFlowState: { history: [{ key: "k", change: { previous: "old CV text" } }] },
    resumeReview: { findings: ["x"] },
    userRecommendedJobs: [{ id: "r1", userProfileId: "p", title: "Backend Engineer", matchRate: 90, reasoning: "Fits", createdAt: "2026-01-01" }],
};

function stub(jobResult: unknown, responses: Record<string, unknown> = {}) {
    return {
        request: async (_method: string, path: string) => (path === "/users/profile" ? profile : responses[path] ?? { jobId: "j1" }),
        waitForJob: async () => ({ status: "SUCCESS", result: jobResult }),
        link: (p: string) => `https://app${p}`,
    } as unknown as ApiClient;
}

const run = (tool: { handler: Function }, client: ApiClient, input = {}) => tool.handler(client, input, { ask: null });

test("get_profile leaves out history, review and recommendations", async () => {
    const out = await run(getProfile, stub(null));
    for (const key of ["guidedFlowState", "resumeReview", "userRecommendedJobs"]) assert.ok(!(key in out), key);
    assert.deepEqual(out.experiences, [{ id: "e1", position: "Dev" }]);
    assert.equal(out.about, "Engineer");
});

test("recommend_jobs returns the saved jobs, not just a count", async () => {
    const out = await run(recommendJobs, stub({ count: 1 }));
    assert.deepEqual(out.jobs, [{ title: "Backend Engineer", matchRate: 90, reasoning: "Fits" }]);
});

test("check_job_fit drops the raw AI text", async () => {
    const out = await run(checkJobFit, stub({ jobTitle: "Dev", score: 80, parsed: { reasoning: "ok" }, raw: "{...}" }), { jobTitle: "Dev" });
    assert.deepEqual(out.result, { jobTitle: "Dev", score: 80, parsed: { reasoning: "ok" } });
});

test("create_application returns a flat match rate", async () => {
    const client = stub({ matchRate: "75%" }, { "/users/job-application": { jobApplicationId: "a1", jobId: "j1" } });
    const out = await run(createApplication, client, { title: "Dev", company: "Co", aboutJob: "Build things" });
    assert.equal(out.matchRate, "75%");
});
