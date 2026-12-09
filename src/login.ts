import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
    discoverAuthorizationServerMetadata,
    exchangeAuthorization,
    refreshAuthorization,
    registerClient,
    startAuthorization,
} from "@modelcontextprotocol/sdk/client/auth.js";

/*
 * `applyassists-mcp login`: OAuth in the browser (PKCE, loopback redirect), the same consent screen
 * Claude.ai uses. Tokens are saved per server URL in ~/.config/applyassists/credentials.json (mode 600),
 * and the stdio server refreshes them, so the user never handles a token.
 */

const SCOPES = "profile:read profile:write applications:read applications:write ai:run";
export const CREDENTIALS_FILE = path.join(homedir(), ".config", "applyassists", "credentials.json");

type Saved = { clientId: string; accessToken: string; refreshToken?: string; expiresAt: number };

function readAll(): Record<string, Saved> {
    try {
        return JSON.parse(readFileSync(CREDENTIALS_FILE, "utf8"));
    } catch {
        return {};
    }
}

function save(baseUrl: string, entry: Saved | null) {
    const all = readAll();
    if (entry) all[baseUrl] = entry;
    else delete all[baseUrl];
    mkdirSync(path.dirname(CREDENTIALS_FILE), { recursive: true, mode: 0o700 });
    writeFileSync(CREDENTIALS_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
    chmodSync(CREDENTIALS_FILE, 0o600);
}

const toSaved = (clientId: string, t: { access_token: string; refresh_token?: string; expires_in?: number }, previousRefresh?: string): Saved => ({
    clientId,
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? previousRefresh,
    expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000,
});

function openBrowser(url: string) {
    const [cmd, args] =
        process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
}

/** The web app's address: given, from the env, from the server, or the API's own address (production serves both). */
async function resolveAppUrl(baseUrl: string, given?: string) {
    const explicit = given || process.env.APPLYASSISTS_APP_URL;
    if (explicit) return explicit.replace(/\/$/, "");
    try {
        const res = await fetch(`${baseUrl}/auth/oauth/mcp-url`);
        const data = (await res.json()) as { appUrl?: string };
        if (res.ok && data.appUrl) return data.appUrl.replace(/\/$/, "");
    } catch {
        // older server or offline: fall back below
    }
    return baseUrl;
}

/** Where the browser ends up after sign-in: the app's /oauth/connected page, with the outcome. */
export function connectedPageUrl(appUrl: string, outcome: { ok: true } | { ok: false; message: string }, tool?: string) {
    const url = new URL(`${appUrl}/oauth/connected`);
    url.searchParams.set("status", outcome.ok ? "connected" : "error");
    if (!outcome.ok) url.searchParams.set("message", outcome.message);
    if (tool) url.searchParams.set("tool", tool);
    return url.toString();
}

export async function login(baseUrl: string, opts: { appUrl?: string; tool?: string } = {}) {
    const metadata = await discoverAuthorizationServerMetadata(baseUrl);
    const appUrl = await resolveAppUrl(baseUrl, opts.appUrl);
    // The browser waits on the callback until tokens are saved, then goes to the app's page with the outcome.
    let pending: ServerResponse | null = null;
    const finish = (outcome: { ok: true } | { ok: false; message: string }) => {
        pending?.writeHead(302, { Location: connectedPageUrl(appUrl, outcome, opts.tool) }).end();
        pending = null;
    };
    if (!metadata) throw new Error(`${baseUrl} doesn't offer sign-in (no OAuth metadata).`);
    const resource = `${baseUrl}/mcp`;
    const state = randomBytes(16).toString("hex");

    // Listen first: the redirect URI has to name the port, and it's registered with the client.
    let resolveCode!: (code: string) => void;
    let rejectCode!: (e: Error) => void;
    const codePromise = new Promise<string>((res, rej) => ((resolveCode = res), (rejectCode = rej)));
    const server = createServer((req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (url.pathname !== "/callback") return void res.writeHead(404).end();
        const ok = url.searchParams.get("state") === state && url.searchParams.get("code");
        pending = res;
        if (ok) return resolveCode(url.searchParams.get("code")!);
        const message =
            url.searchParams.get("error") === "access_denied"
                ? "You cancelled the connection."
                : url.searchParams.get("error_description") || url.searchParams.get("error") || "The sign-in link didn't match. Start again.";
        finish({ ok: false, message });
        rejectCode(new Error(message));
    });
    await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
    const redirectUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/callback`;

    try {
        const client = await registerClient(baseUrl, {
            metadata,
            clientMetadata: {
                client_name: "ApplyAssists MCP (local)",
                redirect_uris: [redirectUrl],
                grant_types: ["authorization_code", "refresh_token"],
                response_types: ["code"],
                token_endpoint_auth_method: "none",
                scope: SCOPES,
            },
        });
        const { authorizationUrl, codeVerifier } = await startAuthorization(baseUrl, {
            metadata,
            clientInformation: client,
            redirectUrl,
            scope: SCOPES,
            state,
            resource,
        });
        console.error(`Opening your browser to sign in. If it doesn't open, visit:\n${authorizationUrl}\n`);
        console.error(`No ApplyAssists account yet? Sign up first at ${appUrl}/signup, then run this again.\n`);
        openBrowser(authorizationUrl.toString());

        const timeout = setTimeout(() => rejectCode(new Error("Timed out waiting for sign-in (5 minutes).")), 5 * 60_000);
        const code = await codePromise.finally(() => clearTimeout(timeout));
        let tokens;
        try {
            tokens = await exchangeAuthorization(baseUrl, {
                metadata,
                clientInformation: client,
                authorizationCode: code,
                codeVerifier,
                redirectUri: redirectUrl,
                resource,
            });
            save(baseUrl, toSaved(client.client_id, tokens));
        } catch (e) {
            finish({ ok: false, message: `Couldn't finish signing in: ${(e as Error).message}` });
            throw e;
        }
        finish({ ok: true });
        console.error(`Signed in. Credentials saved to ${CREDENTIALS_FILE}.`);
    } finally {
        server.close();
    }
}

export function logout(baseUrl: string) {
    save(baseUrl, null);
    console.error(`Signed out of ${baseUrl}. To revoke access too, remove the app under Account → Connected apps.`);
    if (Object.keys(readAll()).length === 0) rmSync(CREDENTIALS_FILE, { force: true });
}

/** Token getter for ApiClient: the saved access token, refreshed a minute before it expires. Undefined if not signed in. */
export function savedTokenGetter(baseUrl: string): (() => Promise<string | undefined>) | null {
    if (!readAll()[baseUrl]) return null;
    let refreshing: Promise<string | undefined> | null = null;
    return async () => {
        // Re-read each time: another MCP process may have refreshed (and rotated) the token already.
        const entry = readAll()[baseUrl];
        if (!entry) return undefined;
        if (entry.expiresAt - Date.now() > 60_000) return entry.accessToken;
        if (!entry.refreshToken) return undefined;
        refreshing ??= (async () => {
            try {
                const tokens = await refreshAuthorization(baseUrl, {
                    clientInformation: { client_id: entry.clientId },
                    refreshToken: entry.refreshToken!,
                    resource: `${baseUrl}/mcp`,
                });
                const next = toSaved(entry.clientId, tokens, entry.refreshToken);
                save(baseUrl, next);
                return next.accessToken;
            } catch (e) {
                console.error(`[applyassists-mcp] Couldn't refresh the saved sign-in (${(e as Error).message}). Run the login command again.`);
                return undefined;
            } finally {
                refreshing = null;
            }
        })();
        return refreshing;
    };
}
