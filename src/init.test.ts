import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initProject, parseInitArgs, serverEntry } from "./init.js";
import { findInstalledBrowser } from "./tools/export.js";
import { ALL_TOOLS } from "./server.js";
import { VERSION } from "./version.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p: string) => readFileSync(p, "utf8");

test("init adds the skill and merges the server into existing config", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "aa-init-"));
    writeFileSync(path.join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { other: { command: "x" } }, keep: 1 }));
    initProject({ dir, client: "claude", baseUrl: "http://localhost:4001" });
    const config = JSON.parse(read(path.join(dir, ".mcp.json")));
    assert.deepEqual(config.mcpServers.other, { command: "x" });
    assert.equal(config.keep, 1);
    assert.deepEqual(config.mcpServers.applyassists, { command: "npx", args: ["-y", `@applyassists/mcp@${VERSION}`], env: { APPLYASSISTS_URL: "http://localhost:4001" } });
    assert.equal(read(path.join(dir, ".claude/skills/applyassists/SKILL.md")), read(path.join(root, "skills/applyassists/SKILL.md")));

    initProject({ dir, client: "cursor" });
    assert.ok(existsSync(path.join(dir, ".agents/skills/applyassists/SKILL.md")));
    assert.equal(JSON.parse(read(path.join(dir, ".cursor/mcp.json"))).mcpServers.applyassists.env, undefined);
});

test("APPLYASSISTS_PACKAGE points the server at a local build", () => {
    process.env.APPLYASSISTS_PACKAGE = "/tmp/applyassists-mcp-0.1.0.tgz";
    try {
        assert.deepEqual(serverEntry().args, ["-y", "--package", "/tmp/applyassists-mcp-0.1.0.tgz", "applyassists-mcp"]);
    } finally {
        delete process.env.APPLYASSISTS_PACKAGE;
    }
});

test("init leaves invalid config untouched", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "aa-init-"));
    mkdirSync(path.join(dir, ".gemini"));
    writeFileSync(path.join(dir, ".gemini/settings.json"), "{ not json");
    assert.throws(() => initProject({ dir, client: "gemini" }), /isn't valid JSON/);
    assert.equal(read(path.join(dir, ".gemini/settings.json")), "{ not json");
});

test("init options", () => {
    assert.deepEqual(parseInitArgs([]), { client: "claude", baseUrl: undefined, appUrl: undefined, login: true });
    assert.deepEqual(parseInitArgs(["--client", "antigravity", "--url", "http://x/", "--no-login"]), { client: "antigravity", baseUrl: "http://x", appUrl: undefined, login: false });
    assert.throws(() => parseInitArgs(["--client", "word"]), /must be one of/);
});

test("the Claude Code plugin pins this package version", () => {
    const plugin = JSON.parse(read(path.join(root, ".claude-plugin/plugin.json")));
    const marketplace = JSON.parse(read(path.join(root, ".claude-plugin/marketplace.json")));
    assert.equal(plugin.version, VERSION);
    assert.deepEqual(plugin.mcpServers.applyassists.args, ["-y", `@applyassists/mcp@${VERSION}`]);
    assert.equal(marketplace.plugins[0].name, plugin.name);
});

test("every tool the skill names exists", () => {
    const skill = read(path.join(root, "skills/applyassists/SKILL.md"));
    const named = new Set([...skill.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]));
    const known = new Set(ALL_TOOLS.map((t) => t.name));
    assert.deepEqual([...named].filter((n) => !known.has(n)), []);
    assert.ok(named.size > 15);
});

test("--app-url is written next to the server URL", () => {
    assert.equal(parseInitArgs(["--app-url", "http://x/"]).appUrl, "http://x");
    assert.deepEqual(serverEntry("http://api", "http://app").env, { APPLYASSISTS_URL: "http://api", APPLYASSISTS_APP_URL: "http://app" });
    const dir = mkdtempSync(path.join(tmpdir(), "aa-init-"));
    initProject({ dir, client: "claude", baseUrl: "http://localhost:4001", appUrl: "http://localhost:5173" });
    assert.equal(JSON.parse(read(path.join(dir, ".mcp.json"))).mcpServers.applyassists.env.APPLYASSISTS_APP_URL, "http://localhost:5173");
});

test("finds an installed Chrome or Edge without launching it", () => {
    const only = (...paths: string[]) => (p: string) => paths.includes(p);
    assert.equal(findInstalledBrowser({ platform: "darwin", exists: only("/Applications/Google Chrome.app") }), "Google Chrome");
    assert.equal(
        findInstalledBrowser({ platform: "win32", env: { ProgramFiles: "C:/PF" }, exists: only(path.join("C:/PF", "Microsoft/Edge/Application/msedge.exe")) }),
        "Microsoft Edge"
    );
    assert.equal(findInstalledBrowser({ platform: "linux", exists: () => false }), null);
});
