import { test } from "node:test";
import { exportCvToFile } from "./tools/export.js";
import assert from "node:assert/strict";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { clientSafeInputSchema, findForbiddenKeywords } from "./schema.js";
import { ALL_TOOLS, ApiClient, createApplyAssistsMcpServer } from "./server.js";

async function listedTools(scopes: string[]) {
    const server = createApplyAssistsMcpServer({ client: new ApiClient({ baseUrl: "http://localhost" }), scopes });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(b);
    const names = (await client.listTools()).tools.map((t) => t.name);
    await client.close();
    return names;
}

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
    assert.deepEqual(await listedTools([]), []);
});

test("tools are listed only when the token has every scope they need", async () => {
    assert.deepEqual(await listedTools(["applications:read"]), ["list_applications", "get_application"]);
    const readOnly = await listedTools(["profile:read", "applications:read"]);
    assert.ok(readOnly.includes("get_profile") && readOnly.includes("get_job_status"));
    assert.ok(!readOnly.some((n) => ["create_application", "generate_tailored_cv", "update_profile_header"].includes(n)));
    assert.ok(!(await listedTools(["profile:write"])).includes("update_profile_header"), "header update reads the profile first");
    // Form tools (guided_ask, ask_user) are listed only to clients that can show forms; see forms.test.ts.
    assert.equal((await listedTools(["profile:read", "profile:write", "applications:read", "applications:write", "ai:run"])).length, ALL_TOOLS.filter((t) => !t.requiresForms).length);
});

test("a field named like a keyword is not flagged", () => {
    assert.deepEqual(findForbiddenKeywords(clientSafeInputSchema({ default: z.string(), format: z.string() })), []);
});

test("every advertised tool schema is Gemini-safe (Antigravity, Gemini CLI), local tools included", async () => {
    const server = createApplyAssistsMcpServer({ client: new ApiClient({ baseUrl: "http://localhost" }), extraTools: [exportCvToFile] });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(b);
    const { tools } = await client.listTools();
    // exportCvToFile replaces the hosted export_cv instead of adding a second tool with the same name.
    assert.equal(tools.length, ALL_TOOLS.filter((t) => !t.requiresForms).length);
    assert.ok(tools.find((t) => t.name === "export_cv")?.inputSchema.properties?.outPath);
    for (const tool of tools) {
        assert.match(tool.name, /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/, `${tool.name}: Gemini function name rules`);
        assert.deepEqual(findForbiddenKeywords(tool.inputSchema), [], `${tool.name} has unsafe schema keywords`);
        const props = (tool.inputSchema as { properties?: object }).properties;
        assert.ok(props === undefined || Object.keys(props).length > 0, `${tool.name}: empty properties object`);
    }
    await client.close();
});
