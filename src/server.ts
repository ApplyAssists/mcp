import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { clientSafeInputSchema } from "./schema.js";
import { ApiClient, ApiError } from "./client.js";
import { getJobStatus } from "./tools/jobs.js";
import { getMe } from "./tools/profile.js";
import type { Scope, ToolDef } from "./tools/types.js";
import { VERSION } from "./version.js";

export { ApiClient, ApiError } from "./client.js";
export type { Scope, ToolDef } from "./tools/types.js";

export const ALL_TOOLS: ToolDef[] = [getMe, getJobStatus];

const annotationsFor = (tool: ToolDef) => ({ readOnlyHint: tool.readOnly ?? false, destructiveHint: tool.destructive ?? false, openWorldHint: false });

export type CreateServerOptions = {
    client: ApiClient;
    /** Only register tools the token can use (hosted mode knows the scopes up front). Omit to register everything. */
    scopes?: string[];
    /** Extra tools only one mode can run (e.g. local-file tools in stdio mode). */
    extraTools?: ToolDef[];
};

export function createApplyAssistsMcpServer({ client, scopes, extraTools = [] }: CreateServerOptions): McpServer {
    const server = new McpServer({ name: "applyassists", title: "ApplyAssists", version: VERSION });

    const tools = [...ALL_TOOLS, ...extraTools].filter((tool) => !scopes || scopes.includes(tool.scope as Scope));
    for (const tool of tools) {
        server.registerTool(
            tool.name,
            {
                title: tool.title,
                description: tool.description,
                inputSchema: tool.inputSchema,
                annotations: annotationsFor(tool),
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

    // Replace the SDK's tools/list so clients see schemas without $schema/const/additionalProperties/null-unions,
    // which Gemini (Antigravity, Gemini CLI) rejects for the whole tool list. Calls are still validated with zod.
    // A token whose scopes match no tool still gets an (empty) tool list rather than "method not found".
    if (!tools.length) server.server.registerCapabilities({ tools: {} });
    server.server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: tools.map((tool) => ({
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: clientSafeInputSchema(tool.inputSchema) as { type: "object" },
            annotations: annotationsFor(tool),
        })),
    }));
    return server;
}
