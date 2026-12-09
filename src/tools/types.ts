import type { ZodRawShape, z } from "zod";
import type { ApiClient } from "../client.js";
import type { Ask } from "../elicit.js";

/** Same scope names the platform issues tokens for (server/oauth/scopes.ts). */
export type Scope = "profile:read" | "profile:write" | "applications:read" | "applications:write" | "ai:run";

export type ToolDef<S extends ZodRawShape = ZodRawShape> = {
    name: string;
    title: string;
    description: string;
    /** Every scope the tool's API calls need (reads it does before writing, job polling); listed only if the token has all. */
    scopes: Scope[];
    inputSchema: S;
    readOnly?: boolean;
    destructive?: boolean;
    /** Only listed when the client can show forms (MCP elicitation). */
    requiresForms?: boolean;
    handler: (client: ApiClient, input: z.infer<z.ZodObject<S>>, ctx: ToolContext) => Promise<unknown>;
};

/** What a tool call can use besides the API: `ask` shows the user a form, or is null when the client can't. */
export type ToolContext = { ask: Ask | null };

export const defineTool = <S extends ZodRawShape>(tool: ToolDef<S>) => tool as unknown as ToolDef;
