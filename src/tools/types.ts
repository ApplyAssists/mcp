import type { ZodRawShape, z } from "zod";
import type { ApiClient } from "../client.js";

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
    handler: (client: ApiClient, input: z.infer<z.ZodObject<S>>) => Promise<unknown>;
};

export const defineTool = <S extends ZodRawShape>(tool: ToolDef<S>) => tool as unknown as ToolDef;
