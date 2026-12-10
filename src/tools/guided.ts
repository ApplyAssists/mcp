import { z } from "zod";
import type { ApiClient } from "../client.js";
import type { AskField } from "../elicit.js";
import { defineTool, type ToolContext } from "./types.js";

/** Subset of server/guided/engine.ts GuidedFlowView that tools read. */
type Question = {
    type: "question";
    key: string;
    kind: "dates" | "location" | "placeholder";
    section: string;
    itemLabel: string;
    itemDetail?: string;
    prompt: string;
    placeholderToken?: string;
    context?: string;
    options?: string[];
};
type Flow = {
    stage: "optimize" | "fill" | "review" | "improvements" | "done";
    optimize?: { tasks: { label: string }[]; total: number; job: { status: string; step?: string | null; error?: string | null } | null };
    fill?: { steps: ({ type: "section" } | Question)[]; canGoBack: boolean; answered: number };
    review?: {
        finding: { kind: string; message: string; options: string[]; edits: { find: string }[]; roles?: { id: string; label: string }[] };
        index: number;
        total: number;
        durations: Record<string, string>;
    } | null;
    improvements?: { headline: string; improvements: string[] } | null;
};

/**
 * The next questions to ask together (up to 4, the most a Claude Code question dialog holds).
 * Keys are kind|target|token|occurrence: answering one occurrence of a placeholder shifts the later
 * occurrences of the same token in the same text, so a batch never holds two of those.
 */
export function nextBatch<Q extends { key: string }>(questions: Q[], size = 4): Q[] {
    const seen = new Set<string>();
    const batch: Q[] = [];
    for (const q of questions) {
        const base = q.key.slice(0, q.key.lastIndexOf("|"));
        if (seen.has(base)) break; // keep the order: stop at the first one that has to wait
        seen.add(base);
        batch.push(q);
        if (batch.length === size) break;
    }
    return batch;
}

const running = (flow: Flow) => flow.optimize?.job?.status === "PENDING" || flow.optimize?.job?.status === "RUNNING";

/** What the agent needs from the flow, plus a plain instruction for the next call. */
/** `forms`: the client can show forms, so guided_ask asks the user directly. */
function describe(client: ApiClient, flow: Flow, forms = false) {
    // While a run is open the link continues it in the web app; once done it opens the profile.
    const appUrl = client.link(flow.stage === "done" ? "/" : "/?view=guided");
    if (flow.stage === "optimize") {
        const job = flow.optimize?.job ?? null;
        return {
            stage: flow.stage,
            remaining: flow.optimize?.tasks.map((t) => t.label) ?? [],
            total: flow.optimize?.total ?? 0,
            job,
            next: running(flow)
                ? `Optimizing (${job?.step ?? "working"}). Call guided_continue again in a few seconds.`
                : job?.status === "ERROR"
                  ? `Optimization failed: ${job.error ?? "unknown error"}. Call guided_continue to retry.`
                  : "Call guided_continue to AI-optimize these sections (no input needed; takes a minute or two).",
            appUrl,
        };
    }
    if (flow.stage === "fill") {
        const open = (flow.fill?.steps ?? []).filter((s): s is Question => s.type === "question");
        const batch = nextBatch(open);
        return {
            stage: flow.stage,
            questions: batch.map((q) => ({
                key: q.key,
                kind: q.kind,
                about: [q.itemLabel, q.itemDetail].filter(Boolean).join(" · "),
                prompt: q.prompt,
                placeholder: q.placeholderToken,
                context: q.context,
                examples: q.options,
            })),
            remainingQuestions: open.length,
            answered: flow.fill?.answered ?? 0,
            canGoBack: flow.fill?.canGoBack ?? false,
            next: forms
                ? "Call guided_ask: it asks the user these questions in a form and saves the answers. Don't ask them yourself."
                : `Ask the user these ${batch.length} question(s) together, in one multiple-choice dialog if you have a question tool ` +
                "(in Claude Code: AskUserQuestion), one question per item with a short header. Options per kind: " +
                'placeholder: up to two of its examples, labelled "Use: <example>" and described "Only if it\'s true" (examples are AI-made, not facts); ' +
                "location: its examples as they are (the profile location, Remote); " +
                'dates: "I\'m still in this role" (then ask for the start month) and "I don\'t remember the months" (then help them work it out). ' +
                'The user types their own answer as "Other". Use plain text only if you have no question tool. ' +
                "Then call guided_answer once per question, with its key and the answer. Every question needs a real answer: there is no skip. " +
                "If the user doesn't know, help them find it (ask what they remember, suggest where to look); never pick an example or fill one in for them. " +
                (batch.some((q) => q.kind === "dates") ? 'Dates look like "Jan 2020 - Present" or "Mar 2018 - Jun 2021". ' : "") +
                "Never invent an answer for the user.",
            appUrl,
        };
    }
    if (flow.stage === "review") {
        const r = flow.review;
        if (!r) {
            return { stage: flow.stage, next: "Call guided_continue to check the wording and details (AI, about 20 seconds).", appUrl };
        }
        const f = r.finding;
        return {
            stage: flow.stage,
            finding: {
                kind: f.kind,
                message: f.message,
                options: f.options,
                text: f.edits.map((e) => e.find).filter(Boolean),
                roles: f.roles?.map((role) => ({ id: role.id, label: role.label, current: r.durations[role.id] ?? "" })),
            },
            position: `${r.index + 1} of ${r.total}`,
            next: forms
                ? "Call guided_ask: it shows the user this finding in a form and saves their decision. Don't decide or ask yourself."
                : f.kind === "dates"
                    ? "Ask about these roles in one multiple-choice dialog if you have a question tool: one question per role (up to four per dialog), " +
                      'header = the role, options "Correct as shown" (with the current dates) and "The months are a guess"; the user types the right dates as "Other". ' +
                      'Then call guided_review_answer with choice "option" and durations { roleId: "Mon YYYY - Mon YYYY|Present" } for any they correct (omit unchanged ones).'
                    : "Show the finding in a multiple-choice dialog if you have a question tool: the message as the question, " +
                      'options "Keep as is" plus the finding\'s options (up to three); the user types their own wording as "Other". ' +
                      'Then call guided_review_answer with choice "keep", "option" (value = the option they picked) or "other" (value = their own wording). The user decides, not you.',
            appUrl,
        };
    }
    if (flow.stage === "improvements") {
        return flow.improvements
            ? { stage: flow.stage, ...flow.improvements, next: "Share these with the user, then call guided_finish.", appUrl }
            : { stage: flow.stage, next: "Call guided_continue to summarize what improved (AI).", appUrl };
    }
    return { stage: flow.stage, next: "The guided optimization is finished. Call guided_finish if you haven't, then suggest the user review the resume in the app.", appUrl };
}

const flowCall = (client: ApiClient, method: "GET" | "POST", path = "", body?: unknown) =>
    client.request<Flow>(method, `/users/guided/flow${path}`, body);

export const guidedStatus = defineTool({
    name: "guided_status",
    title: "Guided optimization: where are we",
    description:
        "Shows where the user's guided resume optimization stands (optimize → questions → review → improvements → done) and what to do next. " +
        "The same flow runs in the web app, so the user may have progressed there.",
    scopes: ["profile:read"],
    inputSchema: {},
    readOnly: true,
    handler: async (client, _input, ctx) => describe(client, await flowCall(client, "GET"), !!ctx.ask),
});

export const guidedStart = defineTool({
    name: "guided_start",
    title: "Guided optimization: start",
    description:
        "Opens the guided resume optimization: AI rewrites each section, then asks the user for missing dates, locations and numbers, " +
        "then checks claims and dates with them. Continues an unfinished run unless restart=true.",
    scopes: ["profile:read", "profile:write"],
    inputSchema: { restart: z.boolean().optional().describe("Start over instead of continuing an unfinished run") },
    handler: async (client, { restart }, ctx) => {
        // Marks the run as started so the web app offers "Continue guided optimization".
        await client.request("POST", "/users/profile/guided/start");
        return describe(client, await flowCall(client, "POST", "/start", { resume: !restart }), !!ctx.ask);
    },
});

export const guidedContinue = defineTool({
    name: "guided_continue",
    title: "Guided optimization: run the next automatic step",
    description:
        "Runs the step that needs no user input: the AI optimize pass (waits up to ~25s, then reports progress), " +
        "the wording check before review, or the closing improvements summary. Call it when guided_status says so.",
    scopes: ["ai:run", "profile:read", "profile:write"],
    inputSchema: {},
    handler: async (client, _input, ctx) => {
        let flow = await flowCall(client, "GET");
        if (flow.stage === "optimize") {
            if (!running(flow)) flow = await flowCall(client, "POST", "/optimize");
            const deadline = Date.now() + 25_000;
            while (flow.stage === "optimize" && running(flow) && Date.now() < deadline) {
                await new Promise((r) => setTimeout(r, 3_000));
                flow = await flowCall(client, "GET");
            }
        } else if (flow.stage === "review" && !flow.review) {
            flow = await flowCall(client, "POST", "/review/start");
        } else if (flow.stage === "improvements" && !flow.improvements) {
            flow = await flowCall(client, "POST", "/improvements");
        }
        return describe(client, flow, !!ctx.ask);
    },
});

export const guidedAnswer = defineTool({
    name: "guided_answer",
    title: "Guided optimization: answer a question",
    description: "Saves the user's answer to a guided question (from guided_status). Every question needs an answer; there is no skip.",
    scopes: ["profile:read", "profile:write"],
    inputSchema: {
        key: z.string().min(1).describe("question.key from guided_status"),
        value: z.string().min(1).describe("The user's answer"),
    },
    handler: async (client, { key, value }, ctx) => describe(client, await flowCall(client, "POST", "/fill/answer", { key, value }), !!ctx.ask),
});

export const guidedBack = defineTool({
    name: "guided_back",
    title: "Guided optimization: undo last answer",
    description: "Undoes the last guided answer and asks that question again.",
    scopes: ["profile:read", "profile:write"],
    inputSchema: {},
    handler: async (client, _input, ctx) => describe(client, await flowCall(client, "POST", "/fill/back"), !!ctx.ask),
});

export const guidedReviewAnswer = defineTool({
    name: "guided_review_answer",
    title: "Guided optimization: decide a review finding",
    description: "Applies the user's decision on the current review finding (a claim to back up, details that don't match, or dates to check).",
    scopes: ["profile:read", "profile:write"],
    inputSchema: {
        choice: z.enum(["keep", "option", "other"]),
        value: z.string().optional().describe('The chosen option, or the user\'s own wording for "other"'),
        durations: z.record(z.string(), z.string()).optional().describe('dates findings only: { roleId: "Jan 2020 - Present" }'),
    },
    handler: async (client, input, ctx) => describe(client, await flowCall(client, "POST", "/review/answer", input), !!ctx.ask),
});

export const guidedFinish = defineTool({
    name: "guided_finish",
    title: "Guided optimization: finish",
    description: "Closes the guided optimization and marks the profile as optimized.",
    scopes: ["profile:read", "profile:write"],
    inputSchema: {},
    handler: async (client, _input, ctx) => {
        const flow = await flowCall(client, "POST", "/finish");
        await client.request("POST", "/users/profile/guided/complete", { guidedFlowStatus: "finished" });
        return describe(client, flow, !!ctx.ask);
    },
});

/** The form for a round of fill questions: same options as the chat dialog (examples only if true, location choices, dates as text). */
export function fillFields(questions: Question[]): AskField[] {
    return questions.map((q) => {
        const about = [q.itemLabel, q.itemDetail].filter(Boolean).join(" · ");
        const title = about ? `${about}: ${q.prompt}` : q.prompt;
        if (q.kind === "dates") {
            return { key: q.key, title, description: 'e.g. "Mar 2018 - Jun 2021", or "Jan 2020 - Present" if you still work there.' };
        }
        const examples = (q.options ?? []).slice(0, q.kind === "placeholder" ? 2 : 4);
        return {
            key: q.key,
            title,
            description:
                q.kind === "placeholder"
                    ? [q.context, "The suggestions are AI examples, not facts: pick one only if it's true."].filter(Boolean).join(" ")
                    : q.context,
            choices: examples.map((e) => ({ value: e, label: q.kind === "placeholder" ? `Use: ${e}` : e })),
        };
    });
}

export const guidedAsk = defineTool({
    name: "guided_ask",
    title: "Guided optimization: ask the user in a form",
    description:
        "Shows the user the next guided questions (or the current review finding) in a form, then saves their answers. " +
        "Use it whenever guided_status, guided_start or guided_continue says to. The user answers directly; you never choose for them.",
    scopes: ["profile:read", "profile:write"],
    requiresForms: true,
    inputSchema: {},
    handler: async (client, _input, ctx: ToolContext) => {
        let flow = await flowCall(client, "GET");
        if (!ctx.ask) return { formsUnavailable: true, ...describe(client, flow) };

        if (flow.stage === "fill") {
            const open = (flow.fill?.steps ?? []).filter((s): s is Question => s.type === "question");
            const batch = nextBatch(open);
            if (!batch.length) return describe(client, flow, true);
            const fields = fillFields(batch);
            const answers = await ctx.ask(
                `${batch.length} question${batch.length > 1 ? "s" : ""} about your profile (${open.length} left in total). ` +
                    "Your answers go straight into your CV, so use real details only.",
                fields
            );
            if (!answers) {
                return { ...describe(client, flow, true), closed: true, next: "The user closed the form. Ask whether they want to continue now (call guided_ask again) or later, here or in the web app (appUrl)." };
            }
            const notSaved: { question: string; reason: string }[] = [];
            let saved = 0;
            for (const field of fields) {
                const value = answers[field.key];
                if (!value) {
                    notSaved.push({ question: field.title, reason: "No answer" });
                    continue;
                }
                try {
                    flow = await flowCall(client, "POST", "/fill/answer", { key: field.key, value });
                    saved++;
                } catch (e) {
                    notSaved.push({ question: field.title, reason: (e as Error).message });
                }
            }
            return {
                saved,
                notSaved,
                ...describe(client, flow, true),
                ...(notSaved.length
                    ? { next: "Tell the user which answers weren't saved and why, then call guided_ask again to ask those questions once more." }
                    : {}),
            };
        }

        if (flow.stage === "review" && flow.review) {
            const r = flow.review;
            const f = r.finding;
            if (f.kind === "dates") {
                const roles = f.roles ?? [];
                const fields: AskField[] = roles.map((role) => ({
                    key: role.id,
                    title: role.label,
                    description: 'Correct the dates if they\'re wrong, e.g. "Mar 2018 - Jun 2021" or "Jan 2020 - Present".',
                    default: r.durations[role.id] ?? "",
                }));
                const answers = await ctx.ask(`${f.message} (${r.index + 1} of ${r.total})`, fields);
                if (!answers) return { ...describe(client, flow, true), closed: true, next: "The user closed the form. Ask whether to continue now (guided_ask) or later." };
                const durations = Object.fromEntries(roles.filter((role) => answers[role.id] && answers[role.id] !== (r.durations[role.id] ?? "")).map((role) => [role.id, answers[role.id]]));
                flow = await flowCall(client, "POST", "/review/answer", { choice: "option", durations });
                return describe(client, flow, true);
            }
            const KEEP = "__keep__";
            const field: AskField = {
                key: "decision",
                title: f.message,
                description: f.edits.map((e) => e.find).filter(Boolean).map((t) => `“${t}”`).join(" · ") || undefined,
                choices: [{ value: KEEP, label: "Keep as is" }, ...f.options.slice(0, 3).map((o) => ({ value: o, label: o }))],
            };
            const answers = await ctx.ask(`Review ${r.index + 1} of ${r.total}`, [field]);
            if (!answers) return { ...describe(client, flow, true), closed: true, next: "The user closed the form. Ask whether to continue now (guided_ask) or later." };
            const answer = answers.decision;
            if (!answer) return { ...describe(client, flow, true), next: "The user gave no answer. Call guided_ask again." };
            const body = answer === KEEP ? { choice: "keep" } : f.options.includes(answer) ? { choice: "option", value: answer } : { choice: "other", value: answer };
            flow = await flowCall(client, "POST", "/review/answer", body);
            return describe(client, flow, true);
        }

        // Nothing to ask right now (optimizing, checking wording, improvements): say what's next.
        return describe(client, flow, true);
    },
});
