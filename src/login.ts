import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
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

export async function login(baseUrl: string) {
    const metadata = await discoverAuthorizationServerMetadata(baseUrl);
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
        res.writeHead(ok ? 200 : 400, { "Content-Type": "text/html; charset=utf-8" }).end(
            ok
                ? "<h1>Signed in to ApplyAssists</h1><p>You can close this tab and go back to your MCP client.</p>"
                : "<h1>Sign-in didn't complete</h1><p>Run the login command again.</p>"
        );
        if (ok) resolveCode(url.searchParams.get("code")!);
        else rejectCode(new Error(url.searchParams.get("error_description") || url.searchParams.get("error") || "Sign-in was cancelled."));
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
        const appUrl = (process.env.APPLYASSISTS_APP_URL || baseUrl).replace(/\/$/, "");
        console.error(`Opening your browser to sign in. If it doesn't open, visit:\n${authorizationUrl}\n`);
        console.error(`No ApplyAssists account yet? Sign up first at ${appUrl}/signup, then run this again.\n`);
        openBrowser(authorizationUrl.toString());

        const timeout = setTimeout(() => rejectCode(new Error("Timed out waiting for sign-in (5 minutes).")), 5 * 60_000);
        const code = await codePromise.finally(() => clearTimeout(timeout));
        const tokens = await exchangeAuthorization(baseUrl, {
            metadata,
            clientInformation: client,
            authorizationCode: code,
            codeVerifier,
            redirectUri: redirectUrl,
            resource,
        });
        save(baseUrl, toSaved(client.client_id, tokens));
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
