import { z, type ZodRawShape } from "zod";

type Json = Record<string, unknown>;

/** Keywords Gemini's function-calling validator rejects (Antigravity, Gemini CLI). They only advertise; inputs are still validated with zod. */
const DROP = new Set(["$schema", "$id", "additionalProperties", "propertyNames", "patternProperties", "format", "pattern", "exclusiveMinimum", "exclusiveMaximum", "default", "examples"]);
export const FORBIDDEN_KEYWORDS = ["$ref", "$defs", "definitions", "const", "oneOf", "allOf", "not", "if", "then", "else", ...DROP];

function simplify(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(simplify);
    if (!node || typeof node !== "object") return node;
    const out: Json = {};
    for (const [key, value] of Object.entries(node as Json)) {
        if (DROP.has(key)) continue;
        if (key === "const") out.enum = [value];
        else if (key === "type" && Array.isArray(value)) out.type = value.find((t) => t !== "null") ?? "string";
        else if (key === "properties" && value && typeof value === "object") {
            // Gemini rejects an empty "properties" on an OBJECT ("should be non-empty"); MCP allows leaving it out.
            if (Object.keys(value).length === 0) continue;
            out.properties = Object.fromEntries(Object.entries(value as Json).map(([k, v]) => [k, simplify(v)]));
        } else if (key === "required" && Array.isArray(value) && value.length === 0) continue;
        else out[key] = simplify(value);
    }
    return out;
}

/**
 * JSON Schema for a tool's input that every MCP client accepts, including Gemini-based ones.
 * Tool authors: use .optional() rather than .nullable(), and avoid unions, refs and recursive types.
 */
export function clientSafeInputSchema(shape: ZodRawShape): Json {
    const schema = z.toJSONSchema(z.object(shape), { target: "draft-7", io: "input", unrepresentable: "any" });
    return simplify(schema) as Json;
}

/** Every keyword path in `schema` that Gemini would reject; empty when the schema is safe. */
export function findForbiddenKeywords(schema: unknown, path = "$"): string[] {
    if (!schema || typeof schema !== "object") return [];
    if (Array.isArray(schema)) return schema.flatMap((s, i) => findForbiddenKeywords(s, `${path}[${i}]`));
    return Object.entries(schema as Json).flatMap(([key, value]) => {
        // Inside "properties" the keys are field names, not keywords.
        if (key === "properties" && value && typeof value === "object") {
            return Object.entries(value as Json).flatMap(([k, v]) => findForbiddenKeywords(v, `${path}.properties.${k}`));
        }
        const here = FORBIDDEN_KEYWORDS.includes(key) ? [`${path}.${key}`] : [];
        const typeArray = key === "type" && Array.isArray(value) ? [`${path}.type[]`] : [];
        return [...here, ...typeArray, ...findForbiddenKeywords(value, `${path}.${key}`)];
    });
}
