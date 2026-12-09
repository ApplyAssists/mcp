/*
 * Asking the user through MCP elicitation: the client shows a form, and the answers come straight
 * back to this server. Used when the client supports it (it says so when connecting); otherwise tools
 * fall back to telling the model how to ask.
 */

/** One question in a form. With `choices`, the user picks one or types their own answer. */
export type AskField = {
    key: string;
    title: string;
    description?: string;
    choices?: { value: string; label: string }[];
    /** Prefilled text (e.g. current dates) when there are no choices. */
    default?: string;
};

/** Answers by field key; "" where the user gave none. Null when they closed the form. */
export type Answers = Record<string, string> | null;
export type Ask = (message: string, fields: AskField[]) => Promise<Answers>;

export const OTHER = "__other__";
const textKey = (key: string) => `${key}__text`;

type Property =
    | { type: "string"; title: string; description?: string; oneOf: { const: string; title: string }[] }
    | { type: "string"; title: string; description?: string; default?: string };

/** The form schema: a choice field (plus "Something else" and a text field) per question with choices, a text field otherwise. */
export function formSchema(fields: AskField[]) {
    const properties: Record<string, Property> = {};
    const required: string[] = [];
    for (const field of fields) {
        if (field.choices?.length) {
            properties[field.key] = {
                type: "string",
                title: field.title,
                ...(field.description ? { description: field.description } : {}),
                oneOf: [
                    ...field.choices.map((c) => ({ const: c.value, title: c.label })),
                    { const: OTHER, title: "Something else (type it below)" },
                ],
            };
            properties[textKey(field.key)] = { type: "string", title: "Your own answer", description: `Only if you chose "Something else" above.` };
        } else {
            properties[field.key] = {
                type: "string",
                title: field.title,
                ...(field.description ? { description: field.description } : {}),
                ...(field.default ? { default: field.default } : {}),
            };
        }
        required.push(field.key);
    }
    return { type: "object" as const, properties, required };
}

/** Each field's answer from the form's content: the chosen value, or the typed text for "Something else". */
export function readAnswers(fields: AskField[], content: Record<string, unknown> | undefined): Record<string, string> {
    const answers: Record<string, string> = {};
    for (const field of fields) {
        const raw = typeof content?.[field.key] === "string" ? (content[field.key] as string).trim() : "";
        const typed = typeof content?.[textKey(field.key)] === "string" ? (content[textKey(field.key)] as string).trim() : "";
        answers[field.key] = raw === OTHER ? typed : raw || typed;
    }
    return answers;
}
