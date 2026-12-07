import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ApiClient, ApiError } from "./client.js";
import { getMe } from "./tools/profile.js";
import type { Scope, ToolDef } from "./tools/types.js";
import { VERSION } from "./version.js";

export { ApiClient, ApiError } from "./client.js";
export type { Scope, ToolDef } from "./tools/types.js";

export const ALL_TOOLS: ToolDef[] = [getMe];

export type CreateServerOptions = {
    client: ApiClient;
    /** Only register tools the token can use (hosted mode knows the scopes up front). Omit to register everything. */
    scopes?: string[];
    /** Extra tools only one mode can run (e.g. local-file tools in stdio mode). */
    extraTools?: ToolDef[];
};

export function createApplyAssistsMcpServer({ client, scopes, extraTools = [] }: CreateServerOptions): McpServer {
    const server = new McpServer({ name: "applyassists", title: "ApplyAssists", version: VERSION });

    for (const tool of [...ALL_TOOLS, ...extraTools]) {
        if (scopes && !scopes.includes(tool.scope as Scope)) continue;
        server.registerTool(
            tool.name,
            {
                title: tool.title,
                description: tool.description,
                inputSchema: tool.inputSchema,
                annotations: { readOnlyHint: tool.readOnly ?? false, destructiveHint: tool.destructive ?? false, openWorldHint: false },
            },
            async (input: unknown) => {
                try {
                    const result = await tool.handler(client, input as never);
                    return { content: [{ type: "text" as const, text: typeof result === "string" ? result : JSON.stringify(result, null, 2) }] };
                } catch (e) {
                    // Tool errors go back to the model as text so it can explain or retry, instead of failing the call.
                    const message = e instanceof ApiError || e instanceof Error ? e.message : String(e);
                    return { isError: true, content: [{ type: "text" as const, text: message }] };
                }
            }
        );
    }
    return server;
}
