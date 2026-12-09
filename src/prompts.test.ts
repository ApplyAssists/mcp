import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { PROMPTS, SERVER_INSTRUCTIONS } from "./prompts.js";
import { ALL_TOOLS, ApiClient, createApplyAssistsMcpServer } from "./server.js";

async function connect(scopes?: string[]) {
    const server = createApplyAssistsMcpServer({ client: new ApiClient({ baseUrl: "http://localhost" }), scopes });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(b);
    return client;
}

test("every tool a prompt or the instructions mention exists", () => {
    const known = new Set([...ALL_TOOLS.map((t) => t.name), ...PROMPTS.map((p) => p.name)]);
    const texts = [SERVER_INSTRUCTIONS, ...PROMPTS.map((p) => p.text({ file: "x", job: "x", application: "x" })), ...PROMPTS.map((p) => p.text({}))];
    const mentioned = new Set(texts.flatMap((t) => t.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []));
    // Field names that appear in instructions but aren't tools.
    for (const field of ["appUrl"]) mentioned.delete(field);
    assert.deepEqual([...mentioned].filter((m) => !known.has(m)), []);
});

test("clients get the instructions and only the prompts the token can run", async () => {
    const full = await connect();
    assert.match(full.getInstructions() ?? "", /tailor_for_job/);
    assert.deepEqual((await full.listPrompts()).prompts.map((p) => p.name), PROMPTS.map((p) => p.name));
    const got = await full.getPrompt({ name: "tailor_for_job", arguments: { job: "Backend engineer at Acme" } });
    assert.match((got.messages[0].content as { text: string }).text, /Backend engineer at Acme/);
    await full.close();

    const readOnly = await connect(["profile:read"]);
    assert.deepEqual((await readOnly.listPrompts()).prompts.map((p) => p.name), ["get_started", "export_cv"]);
    await readOnly.close();
});
