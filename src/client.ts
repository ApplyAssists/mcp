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
    /** Called before each request instead of `token`, for tokens that refresh (saved `login` credentials). */
    getToken?: () => Promise<string | undefined>;
    /** Where the web app lives, for deep links in tool results (defaults to baseUrl). */
    appUrl?: string;
    /** Extra headers on every request (the hosted mount forwards the caller's IP and protocol). */
    headers?: Record<string, string>;
};

export type AiJob = {
    jobType?: string;
    status: "PENDING" | "RUNNING" | "SUCCESS" | "ERROR";
    step?: string | null;
    result?: unknown;
    error?: string | null;
};

export type JobOutcome =
    | { status: "SUCCESS"; result: unknown }
    | { status: "ERROR"; error: string }
    | { status: "PENDING" | "RUNNING"; jobId: string; step: string | null; next: string };

/** Talks to the ApplyAssists HTTP API (/api/v1). The only thing tools depend on, so the package never touches the database. */
export class ApiClient {
    readonly baseUrl: string;
    readonly appUrl: string;
    private readonly getToken: () => Promise<string | undefined>;
    private readonly extraHeaders: Record<string, string>;

    constructor(opts: ApiClientOptions) {
        this.baseUrl = opts.baseUrl.replace(/\/$/, "");
        this.appUrl = (opts.appUrl ?? opts.baseUrl).replace(/\/$/, "");
        this.getToken = opts.getToken ?? (async () => opts.token);
        this.extraHeaders = opts.headers ?? {};
    }

    async request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
        const token = await this.getToken();
        if (!token) {
            throw new ApiError(
                401,
                "Not connected to ApplyAssists. Run `npx @applyassists/mcp login`, or set APPLYASSISTS_TOKEN to a personal access token (Account → Connected apps). " +
                    `No account yet? Sign up at ${this.link("/signup")}, then sign in.`
            );
        }
        let res: Response;
        try {
            res = await fetch(`${this.baseUrl}/api/v1${path}`, {
                method,
                headers: {
                    ...this.extraHeaders,
                    Authorization: `Bearer ${token}`,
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
            // A revoked or expired sign-in: say how to fix it, not just the status.
            const hint = res.status === 401 ? `. Sign in again with \`npx @applyassists/mcp login\`; access is managed at ${this.link("/connected-apps")}.` : "";
            throw new ApiError(res.status, `${message} (HTTP ${res.status})${hint}`);
        }
        return data as T;
    }

    /**
     * Polls an AI job until it finishes or `timeoutMs` passes. Long jobs come back as still running,
     * with a hint to call get_job_status, so a tool call never outlives the client's timeout.
     */
    async waitForJob(jobId: string, { timeoutMs = 20_000, intervalMs = 2_000 } = {}): Promise<JobOutcome> {
        const deadline = Date.now() + timeoutMs;
        for (;;) {
            const job = await this.request<AiJob>("GET", `/users/ai-jobs/${encodeURIComponent(jobId)}`);
            if (job.status === "SUCCESS") return { status: "SUCCESS", result: job.result };
            if (job.status === "ERROR") return { status: "ERROR", error: job.error || "The AI task failed." };
            if (Date.now() + intervalMs > deadline) {
                return {
                    status: job.status,
                    jobId,
                    step: job.step ?? null,
                    next: `Still working. Call get_job_status with jobId "${jobId}" in a few seconds.`,
                };
            }
            await new Promise((r) => setTimeout(r, intervalMs));
        }
    }

    link(path: string) {
        return `${this.appUrl}${path}`;
    }
}
