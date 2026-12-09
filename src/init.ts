import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION } from "./version.js";

/*
 * `applyassists-mcp init`: sets up the current project for an AI tool in one go. It copies the
 * ApplyAssists skill (skills/apply-assists/SKILL.md, the step-by-step guide) where that tool looks
 * for skills, and adds this MCP server to the tool's project config. Existing config is merged, never replaced.
 */

export const CLIENTS = {
    claude: { name: "Claude Code", skillDir: ".claude/skills", mcpFile: ".mcp.json" },
    cursor: { name: "Cursor", skillDir: ".agents/skills", mcpFile: ".cursor/mcp.json" },
    gemini: { name: "Gemini CLI", skillDir: ".agents/skills", mcpFile: ".gemini/settings.json" },
    antigravity: { name: "Antigravity", skillDir: ".agents/skills", mcpFile: ".agents/mcp_config.json" },
    // Codex reads MCP servers from ~/.codex/config.toml (TOML, per user), so init prints the entry instead of writing it.
    codex: { name: "Codex", skillDir: ".agents/skills", mcpFile: null },
} as const;
export type ClientId = keyof typeof CLIENTS;

/** The MCP server's name in client config. Clients label tool calls with it ("ApplyAssists - get_me"). */
export const SERVER_NAME = "ApplyAssists";
/** The skill's name and folder (lowercase with hyphens, as the skill standard and Antigravity require). */
export const SKILL_NAME = "apply-assists";
/** Names earlier versions wrote; replaced so a re-run doesn't leave the server listed twice. */
const OLD_SERVER_NAMES = ["applyassists"];

const SKILL_SOURCE = fileURLToPath(new URL("../skills/apply-assists/SKILL.md", import.meta.url));

/** The MCP server entry, pinned to this version so the skill and the tools it names stay in step. */
export function serverEntry(baseUrl?: string, appUrl?: string) {
    // APPLYASSISTS_PACKAGE: a local tarball or other npm spec, for testing a build before it's on npm.
    const spec = process.env.APPLYASSISTS_PACKAGE;
    return {
        command: "npx",
        args: spec ? ["-y", "--package", spec, "applyassists-mcp"] : ["-y", `@applyassists/mcp@${VERSION}`],
        ...(baseUrl || appUrl
            ? { env: { ...(baseUrl ? { APPLYASSISTS_URL: baseUrl } : {}), ...(appUrl ? { APPLYASSISTS_APP_URL: appUrl } : {}) } }
            : {}),
    };
}

function mergeJson(file: string, entry: object) {
    let config: { mcpServers?: Record<string, unknown> } = {};
    if (existsSync(file)) {
        try {
            config = JSON.parse(readFileSync(file, "utf8"));
        } catch {
            throw new Error(`${file} isn't valid JSON, so it was left unchanged. Fix it, or add the server by hand.`);
        }
    }
    const servers = { ...config.mcpServers };
    for (const old of OLD_SERVER_NAMES) delete servers[old];
    config.mcpServers = { ...servers, [SERVER_NAME]: entry };
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
}

/** Writes the skill and MCP config into `dir`. Returns human-readable lines describing what changed. */
export function initProject({ dir, client, baseUrl, appUrl }: { dir: string; client: ClientId; baseUrl?: string; appUrl?: string }) {
    const target = CLIENTS[client];
    const done: string[] = [];

    const skillFile = path.join(dir, target.skillDir, SKILL_NAME, "SKILL.md");
    // Earlier versions installed the skill as "applyassists": remove that copy so it isn't listed twice.
    const oldSkill = path.join(dir, target.skillDir, "applyassists", "SKILL.md");
    if (existsSync(oldSkill) && /^---\nname: applyassists\n/.test(readFileSync(oldSkill, "utf8"))) {
        rmSync(path.dirname(oldSkill), { recursive: true });
        done.push(`Removed the old copy of the skill: ${path.relative(dir, path.dirname(oldSkill))}`);
    }
    mkdirSync(path.dirname(skillFile), { recursive: true });
    writeFileSync(skillFile, readFileSync(SKILL_SOURCE, "utf8"));
    done.push(`Added the ApplyAssists skill: ${path.relative(dir, skillFile)}`);

    const entry = serverEntry(baseUrl, appUrl);
    if (target.mcpFile) {
        mergeJson(path.join(dir, target.mcpFile), entry);
        done.push(`Added the ApplyAssists MCP server to ${target.mcpFile}`);
    } else {
        const vars = Object.entries(entry.env ?? {}).map(([k, v]) => `${k} = "${v}"`);
        const env = vars.length ? `\nenv = { ${vars.join(", ")} }` : "";
        done.push(`Add this to ~/.codex/config.toml:\n\n[mcp_servers.${SERVER_NAME}]\ncommand = "npx"\nargs = ${JSON.stringify(entry.args)}${env}\n`);
    }
    return done;
}

export function parseInitArgs(argv: string[]) {
    let client: ClientId = "claude";
    let baseUrl: string | undefined;
    let appUrl: string | undefined;
    let login = true;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--client") {
            const value = argv[++i];
            if (!value || !(value in CLIENTS)) throw new Error(`--client must be one of: ${Object.keys(CLIENTS).join(", ")}`);
            client = value as ClientId;
        } else if (a === "--url") {
            baseUrl = argv[++i]?.replace(/\/$/, "");
            if (!baseUrl) throw new Error("--url needs a value, e.g. --url http://localhost:4001");
        } else if (a === "--app-url") {
            appUrl = argv[++i]?.replace(/\/$/, "");
            if (!appUrl) throw new Error("--app-url needs a value, e.g. --app-url http://localhost:5173");
        } else if (a === "--no-login") {
            login = false;
        } else {
            throw new Error(`Unknown option ${a}. Usage: init [--client ${Object.keys(CLIENTS).join("|")}] [--url <server>] [--app-url <web app>] [--no-login]`);
        }
    }
    return { client, baseUrl, appUrl, login };
}
