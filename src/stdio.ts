#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ApiClient } from "./client.js";
import { CLIENTS, initProject, parseInitArgs } from "./init.js";
import { login, logout, savedTokenGetter } from "./login.js";
import { createApplyAssistsMcpServer } from "./server.js";
import { exportCvToFile } from "./tools/export.js";

// stdout carries the MCP protocol; anything human-readable goes to stderr.
const baseUrl = (process.env.APPLYASSISTS_URL || "https://app.applyassists.com").replace(/\/$/, "");
const command = process.argv[2];

if (command === "init") {
    try {
        const opts = parseInitArgs(process.argv.slice(3));
        const url = opts.baseUrl ?? baseUrl;
        for (const line of initProject({ dir: process.cwd(), client: opts.client, baseUrl: opts.baseUrl })) console.error(`✓ ${line}`);
        if (opts.login && !process.env.APPLYASSISTS_TOKEN && !savedTokenGetter(url)) {
            console.error("\nNext, sign in to ApplyAssists.");
            await login(url);
        }
        const start = opts.client === "claude" ? "type /applyassists" : 'ask "Help me with my job search"';
        console.error(`\nDone. Open ${CLIENTS[opts.client].name} in this folder (restart it if it's running), then ${start}.`);
        process.exit(0);
    } catch (e) {
        console.error(`init failed: ${(e as Error).message}`);
        process.exit(1);
    }
}

if (command === "login" || command === "logout") {
    try {
        if (command === "login") await login(baseUrl);
        else logout(baseUrl);
        process.exit(0);
    } catch (e) {
        console.error(`${command} failed: ${(e as Error).message}`);
        process.exit(1);
    }
}

// A personal access token in the environment wins over a saved `login`.
const token = process.env.APPLYASSISTS_TOKEN;
const getToken = token ? undefined : savedTokenGetter(baseUrl);
if (!token && !getToken) {
    console.error("[applyassists-mcp] Not signed in. Run `npx @applyassists/mcp login`, or set APPLYASSISTS_TOKEN.");
}

const server = createApplyAssistsMcpServer({
    client: new ApiClient({ baseUrl, token, getToken: getToken ?? undefined, appUrl: process.env.APPLYASSISTS_APP_URL }),
    // This machine can run a browser, so export_cv saves a PDF file instead of returning a link.
    extraTools: [exportCvToFile],
});
await server.connect(new StdioServerTransport());
