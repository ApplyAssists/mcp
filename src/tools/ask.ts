import { z } from "zod";
import { defineTool } from "./types.js";

/** A decision asked in a form, for clients that support MCP elicitation (others use their own question tool). */
export const askUser = defineTool({
    name: "ask_user",
    title: "Ask the user to choose",
    description:
        "Asks the user one question in a form, with 2-4 options plus their own answer, and returns what they chose. " +
        'Use it for decisions in the job search flow, e.g. "Optimize your profile now?", "Write a cover letter?", "Main CV or the tailored one?".',
    scopes: [],
    requiresForms: true,
    readOnly: true,
    inputSchema: {
        question: z.string().min(1).describe("The question, in plain words"),
        options: z.array(z.string().min(1)).min(2).max(4).describe("2-4 short options"),
        details: z.string().optional().describe("One line of context shown under the question"),
    },
    handler: async (_client, { question, options, details }, ctx) => {
        if (!ctx.ask) return { formsUnavailable: true, next: "This client can't show forms. Ask the same question with your own multiple-choice question tool (e.g. AskUserQuestion), with these options; use plain text only if you have no such tool." };
        const answers = await ctx.ask(question, [{ key: "answer", title: question, description: details, choices: options.map((o) => ({ value: o, label: o })) }]);
        if (!answers) return { closed: true, next: "The user closed the form without answering. Don't assume an answer." };
        return { answer: answers.answer, chosenOption: options.includes(answers.answer) };
    },
});
