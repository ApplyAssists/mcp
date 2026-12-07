import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { clientSafeInputSchema, findForbiddenKeywords } from "./schema.js";
import { ALL_TOOLS, ApiClient, createApplyAssistsMcpServer } from "./server.js";

test("simplifies constructs Gemini rejects", () => {
    const schema = clientSafeInputSchema({
        id: z.string().describe("Application id"),
        tone: z.literal("professional").optional(),
        visibility: z.record(z.string(), z.boolean()).optional(),
        maybe: z.string().nullable().optional(),
        email: z.string().email().optional(),
        page: z.number().int().min(1).max(50).default(1),
        items: z.array(z.object({ a: z.string() })).optional(),
    });
    assert.deepEqual(findForbiddenKeywords(schema), []);
    const props = schema.properties as Record<string, Record<string, unknown>>;
    assert.deepEqual(props.tone.enum, ["professional"]);
    assert.equal(props.maybe.type, "string");
    assert.equal(props.visibility.type, "object");
    assert.equal(props.page.minimum, 1);
    assert.equal(props.id.description, "Application id");
    assert.deepEqual(schema.required, ["id"], "fields with defaults stay optional for the caller");
});

test("no-argument tools advertise a bare object", () => {
    assert.deepEqual(clientSafeInputSchema({}), { type: "object" });
});

test("a token with no matching scopes lists zero tools instead of erroring", async () => {
    const server = createApplyAssistsMcpServer({ client: new ApiClient({ baseUrl: "http://localhost" }), scopes: ["applications:read"] });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(b);
    assert.deepEqual((await client.listTools()).tools, []);
    await client.close();
});

test("a field named like a keyword is not flagged", () => {
    assert.deepEqual(findForbiddenKeywords(clientSafeInputSchema({ default: z.string(), format: z.string() })), []);
});

test("every advertised tool schema is Gemini-safe (Antigravity, Gemini CLI)", async () => {
    const server = createApplyAssistsMcpServer({ client: new ApiClient({ baseUrl: "http://localhost" }) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(b);
    const { tools } = await client.listTools();
    assert.equal(tools.length, ALL_TOOLS.length);
    for (const tool of tools) {
        assert.match(tool.name, /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/, `${tool.name}: Gemini function name rules`);
        assert.deepEqual(findForbiddenKeywords(tool.inputSchema), [], `${tool.name} has unsafe schema keywords`);
        const props = (tool.inputSchema as { properties?: object }).properties;
        assert.ok(props === undefined || Object.keys(props).length > 0, `${tool.name}: empty properties object`);
    }
    await client.close();
});
