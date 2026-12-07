import { VERSION } from "./version.js";

export class ApiError extends Error {
    constructor(readonly status: number, message: string) {
        super(message);
    }
}

export type ApiClientOptions = {
    /** API origin, e.g. https://app.applyassists.com */
    baseUrl: string;
    /** OAuth access token or personal access token. */
    token?: string;
    /** Where the web app lives, for deep links in tool results (defaults to baseUrl). */
    appUrl?: string;
};

/** Talks to the ApplyAssists HTTP API (/api/v1). The only thing tools depend on, so the package never touches the database. */
export class ApiClient {
    readonly baseUrl: string;
    readonly appUrl: string;
    private readonly token?: string;

    constructor(opts: ApiClientOptions) {
        this.baseUrl = opts.baseUrl.replace(/\/$/, "");
        this.appUrl = (opts.appUrl ?? opts.baseUrl).replace(/\/$/, "");
        this.token = opts.token;
    }

    async request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
        if (!this.token) {
            throw new ApiError(401, "Not connected to ApplyAssists. Set APPLYASSISTS_TOKEN to a personal access token (Account → Connected apps).");
        }
        let res: Response;
        try {
            res = await fetch(`${this.baseUrl}/api/v1${path}`, {
                method,
                headers: {
                    Authorization: `Bearer ${this.token}`,
                    "X-ApplyAssists-Client": `mcp/${VERSION}`,
                    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
        } catch (e) {
            throw new ApiError(0, `Could not reach ApplyAssists at ${this.baseUrl}: ${(e as Error).message}`);
        }
        const text = await res.text();
        let data: unknown = text;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            // Some endpoints return plain text (generated CV / cover letter).
        }
        if (!res.ok) {
            const message = (data as { error?: string } | null)?.error || (typeof data === "string" && data) || res.statusText;
            throw new ApiError(res.status, `${message} (HTTP ${res.status})`);
        }
        return data as T;
    }

    link(path: string) {
        return `${this.appUrl}${path}`;
    }
}
