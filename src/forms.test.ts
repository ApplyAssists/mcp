import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema, ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { OTHER, formSchema, readAnswers } from "./elicit.js";
import { findForbiddenKeywords } from "./schema.js";
import { ApiClient, INSTANT_CLOSE_MS, createApplyAssistsMcpServer } from "./server.js";
import { fillFields } from "./tools/guided.js";

/** A client that can show forms; `answer` plays the user. */
async function formClient(answer: (params: { message: string; requestedSchema: { properties: Record<string, unknown> } }) => object | null, closeAfterMs = 0) {
    const server = createApplyAssistsMcpServer({ client: new ApiClient({ baseUrl: "http://localhost", token: "t" }) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "t", version: "0" }, { capabilities: { elicitation: { form: {} } } });
    client.setRequestHandler(ElicitRequestSchema, async (req) => {
        const content = answer(req.params as never);
        if (!content) await new Promise((r) => setTimeout(r, closeAfterMs));
        return content ? { action: "accept", content: content as Record<string, string> } : { action: "cancel" };
    });
    await client.connect(b);
    return client;
}

test("clients that can show forms get guided_ask and ask_user, with Gemini-safe schemas", async () => {
    const client = await formClient(() => null);
    const { tools } = await client.listTools();
    for (const name of ["guided_ask", "ask_user"]) {
        const tool = tools.find((t) => t.name === name);
        assert.ok(tool, name);
        assert.deepEqual(findForbiddenKeywords(tool.inputSchema), [], name);
    }
    await client.close();
});

test("ask_user returns the chosen option, or the user's own answer", async () => {
    const picked = await formClient(() => ({ answer: "Start the optimization" }));
    const r1 = await picked.callTool({ name: "ask_user", arguments: { question: "Optimize now?", options: ["Start the optimization", "Not now"] } });
    assert.deepEqual(JSON.parse((r1.content as { text: string }[])[0].text), { answer: "Start the optimization", chosenOption: true });

    const typed = await formClient(() => ({ answer: OTHER, answer__text: "Tomorrow morning" }));
    const r2 = await typed.callTool({ name: "ask_user", arguments: { question: "Optimize now?", options: ["Yes", "No"] } });
    assert.deepEqual(JSON.parse((r2.content as { text: string }[])[0].text), { answer: "Tomorrow morning", chosenOption: false });

    const closed = await formClient(() => null, INSTANT_CLOSE_MS + 50);
    const r3 = await closed.callTool({ name: "ask_user", arguments: { question: "Optimize now?", options: ["Yes", "No"] } });
    assert.equal(JSON.parse((r3.content as { text: string }[])[0].text).closed, true);
});

test("a client that closes forms before anyone could see them gets the chat-dialog fallback", async () => {
    let listChanged = false;
    const client = await formClient(() => null);
    client.setNotificationHandler(ToolListChangedNotificationSchema, async () => void (listChanged = true));
    const r = await client.callTool({ name: "ask_user", arguments: { question: "Optimize now?", options: ["Yes", "No"] } });
    const out = JSON.parse((r.content as { text: string }[])[0].text);
    assert.equal(out.formsUnavailable, true);
    assert.match(out.next, /multiple-choice/);
    const { tools } = await client.listTools();
    assert.ok(!tools.some((t) => t.name === "ask_user" || t.name === "guided_ask"));
    assert.ok(listChanged);
    await client.close();
});

test("a round of guided questions becomes one form with the chat dialog's options", () => {
    const fields = fillFields([
        { type: "question", key: "p|1", kind: "placeholder", section: "about", itemLabel: "About", prompt: "How much faster?", options: ["20%", "35%", "50%"] },
        { type: "question", key: "l|1", kind: "location", section: "experiences", itemLabel: "Dev at Acme", prompt: "Where?", options: ["Bucharest", "Remote"] },
        { type: "question", key: "d|1", kind: "dates", section: "experiences", itemLabel: "Dev at Acme", prompt: "When?" },
    ]);
    assert.deepEqual(fields[0].choices?.map((c) => c.label), ["Use: 20%", "Use: 35%"], "at most two AI examples, marked as suggestions");
    assert.match(fields[0].description ?? "", /not facts/);
    assert.deepEqual(fields[1].choices?.map((c) => c.label), ["Bucharest", "Remote"]);
    assert.equal(fields[2].choices, undefined, "dates are typed");

    const schema = formSchema(fields);
    assert.deepEqual(schema.required, ["p|1", "l|1", "d|1"]);
    assert.ok("p|1__text" in schema.properties, "own-answer field next to each choice field");
    assert.deepEqual(readAnswers(fields, { "p|1": OTHER, "p|1__text": " 40% ", "l|1": "Remote", "d|1": "Mar 2020 - Present" }), {
        "p|1": "40%",
        "l|1": "Remote",
        "d|1": "Mar 2020 - Present",
    });
});

test("guided_ask shows the round as a form, saves each answer and reports the ones refused", async () => {
    const realFetch = globalThis.fetch;
    const posted: { path: string; body: unknown }[] = [];
    const fill = (keys: string[]) => ({
        stage: "fill",
        fill: {
            canGoBack: false,
            answered: 0,
            steps: keys.map((key) => ({ type: "question", key, kind: key.startsWith("d") ? "dates" : "placeholder", section: "about", itemLabel: "About", prompt: "?", options: ["10%"] })),
        },
    });
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
        const path = new URL(url).pathname.replace("/api/v1/users/guided/flow", "");
        if (!init?.method || init.method === "GET") return new Response(JSON.stringify(fill(["p|a|[[x]]|0", "d|exp:1||0"])));
        const body = JSON.parse(String(init.body));
        posted.push({ path, body });
        if (body.key === "d|exp:1||0") return new Response(JSON.stringify({ error: 'Couldn\'t read "2020" as dates.' }), { status: 400 });
        return new Response(JSON.stringify(fill(["d|exp:1||0"])));
    }) as typeof fetch;
    try {
        const client = await formClient(() => ({ "p|a|[[x]]|0": OTHER, "p|a|[[x]]|0__text": "25%", "d|exp:1||0": "2020" }));
        const result = await client.callTool({ name: "guided_ask", arguments: {} });
        const body = JSON.parse((result.content as { text: string }[])[0].text);
        assert.deepEqual(posted.map((p) => (p.body as { value: string }).value), ["25%", "2020"]);
        assert.equal(body.saved, 1);
        assert.equal(body.notSaved.length, 1);
        assert.match(body.notSaved[0].reason, /dates/);
        assert.match(body.next, /guided_ask again/);
    } finally {
        globalThis.fetch = realFetch;
    }
});
