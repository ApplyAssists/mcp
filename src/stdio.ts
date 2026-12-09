#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ApiClient } from "./client.js";
import { createApplyAssistsMcpServer } from "./server.js";
import { exportCvToFile } from "./tools/export.js";

// stdout carries the MCP protocol; anything human-readable goes to stderr.
const baseUrl = process.env.APPLYASSISTS_URL || "https://app.applyassists.com";
const token = process.env.APPLYASSISTS_TOKEN;
if (!token) {
    console.error("[applyassists-mcp] APPLYASSISTS_TOKEN is not set; tools will ask you to connect first.");
}

const server = createApplyAssistsMcpServer({
    client: new ApiClient({ baseUrl, token, appUrl: process.env.APPLYASSISTS_APP_URL }),
    // This machine can run a browser, so export_cv saves a PDF file instead of returning a link.
    extraTools: [exportCvToFile],
});
await server.connect(new StdioServerTransport());
