import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { PROMPTS, SERVER_INSTRUCTIONS } from "./prompts.js";
import { clientSafeInputSchema } from "./schema.js";
import { formSchema, readAnswers, type Ask } from "./elicit.js";
import { ApiClient, ApiError } from "./client.js";
import * as applications from "./tools/applications.js";
import { askUser } from "./tools/ask.js";
import { exportCv } from "./tools/export.js";
import * as guided from "./tools/guided.js";
import { getJobStatus } from "./tools/jobs.js";
import * as profile from "./tools/profile.js";
import type { Scope, ToolDef } from "./tools/types.js";
import { VERSION } from "./version.js";

export { ApiClient, ApiError } from "./client.js";
export type { Scope, ToolDef } from "./tools/types.js";
export { PROMPTS } from "./prompts.js";

export const ALL_TOOLS: ToolDef[] = [
    profile.getMe,
    profile.getProfile,
    profile.updateProfileHeader,
    profile.updateAboutSkills,
    profile.importProfileFromCvText,
    profile.setCvTemplate,
    profile.optimizeSectionPreview,
    profile.commitSection,
    profile.setDates,
    profile.recommendJobs,
    profile.getRecommendedJobs,
    profile.checkJobFit,
    profile.rephrase,
    applications.listApplications,
    applications.getApplication,
    applications.createApplication,
    applications.updateApplication,
    applications.deleteApplication,
    applications.getMatchRate,
    applications.explainMatchRate,
    applications.generateTailoredCv,
    applications.saveTailoredCv,
    applications.generateCoverLetter,
    applications.saveCoverLetter,
    guided.guidedStatus,
    guided.guidedStart,
    guided.guidedContinue,
    guided.guidedAnswer,
    guided.guidedBack,
    guided.guidedReviewAnswer,
    guided.guidedFinish,
    guided.guidedAsk,
    askUser,
    exportCv,
    getJobStatus,
];

const annotationsFor = (tool: ToolDef) => ({ readOnlyHint: tool.readOnly ?? false, destructiveHint: tool.destructive ?? false, openWorldHint: false });

export type CreateServerOptions = {
    client: ApiClient;
    /** Only register tools the token can use (hosted mode knows the scopes up front). Omit to register everything. */
    scopes?: string[];
    /** Extra tools only one mode can run (e.g. local-file tools in stdio mode). One with the name of a built-in tool replaces it. */
    extraTools?: ToolDef[];
};

/** A form closed this soon after it was sent was never shown to anyone. */
export const INSTANT_CLOSE_MS = 500;
class FormsNotShown extends Error {}

export function createApplyAssistsMcpServer({ client, scopes, extraTools = [] }: CreateServerOptions): McpServer {
    const server = new McpServer({ name: "ApplyAssists", title: "ApplyAssists", version: VERSION }, { instructions: SERVER_INSTRUCTIONS });
    const allowed = (needed: Scope[]) => !scopes || needed.every((s) => scopes.includes(s));

    // Forms need a client that declared elicitation (form mode). The hosted stateless server never sees the
    // client's capabilities, so it always falls back.
    // Some clients declare forms but never show them: Claude Code in print mode (the VS Code extension, the SDK)
    // answers every form with "cancel" within milliseconds. No person closes a form that fast, so the first
    // such answer turns forms off for this session and the call is retried with the fallback.
    let formsWork = true;
    const canAsk = () => {
        const elicitation = server.server.getClientCapabilities()?.elicitation as { form?: object; url?: object } | undefined;
        return formsWork && Boolean(elicitation && (elicitation.form || !elicitation.url));
    };
    const ask: Ask = async (message, fields) => {
        const started = Date.now();
        const result = await server.server.elicitInput({ mode: "form", message, requestedSchema: formSchema(fields) });
        if (result.action === "accept") return readAnswers(fields, result.content as Record<string, unknown> | undefined);
        if (Date.now() - started < INSTANT_CLOSE_MS) throw new FormsNotShown();
        return null;
    };
    const runTool = async (tool: ToolDef, input: unknown) => {
        try {
            return await tool.handler(client, input as never, { ask: canAsk() ? ask : null });
        } catch (e) {
            if (!(e instanceof FormsNotShown)) throw e;
            formsWork = false;
            server.sendToolListChanged();
            return tool.handler(client, input as never, { ask: null });
        }
    };

    const byName = new Map([...ALL_TOOLS, ...extraTools].map((tool) => [tool.name, tool]));
    const tools = [...byName.values()].filter((tool) => allowed(tool.scopes));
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
                    const result = await runTool(tool, input);
                    return { content: [{ type: "text" as const, text: typeof result === "string" ? result : JSON.stringify(result, null, 2) }] };
                } catch (e) {
                    // Tool errors go back to the model as text so it can explain or retry, instead of failing the call.
                    const message = e instanceof ApiError || e instanceof Error ? e.message : String(e);
                    return { isError: true, content: [{ type: "text" as const, text: message }] };
                }
            }
        );
    }

    for (const prompt of PROMPTS.filter((p) => allowed(p.scopes))) {
        server.registerPrompt(prompt.name, { title: prompt.title, description: prompt.description, argsSchema: prompt.args }, (args: Record<string, string | undefined>) => ({
            messages: [{ role: "user" as const, content: { type: "text" as const, text: prompt.text(args ?? {}) } }],
        }));
    }

    // Replace the SDK's tools/list so clients see schemas without $schema/const/additionalProperties/null-unions,
    // which Gemini (Antigravity, Gemini CLI) rejects for the whole tool list. Calls are still validated with zod.
    // A token whose scopes match no tool still gets an (empty) tool list rather than "method not found".
    if (!tools.length) server.server.registerCapabilities({ tools: {} });
    server.server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: tools.filter((tool) => !tool.requiresForms || canAsk()).map((tool) => ({
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: clientSafeInputSchema(tool.inputSchema) as { type: "object" },
            annotations: annotationsFor(tool),
        })),
    }));
    return server;
}
