import { z } from "zod";
import type { ApiClient } from "../client.js";
import { compact } from "./profile.js";
import { defineTool } from "./types.js";

export const APPLICATION_STATUSES = [
    "POPULATED", "CV_GENERATED", "TAILORED", "WORK_IN_PROGRESS", "APPLIED", "REJECTED", "ACCEPTED", "IGNORED", "KEPT_FOR_LATER",
] as const;

type Application = {
    id: string;
    jobTitle: string;
    companyName: string;
    status: string;
    matchRate: string | null;
    matchRateExplanation?: string | null;
    applicationLink?: string | null;
    aboutJob?: string;
    aboutCompany?: string;
    contactPerson?: string | null;
    applicationCVData?: { cvText: string; sectionVisibility?: unknown; tailorReasoning?: string | null } | null;
    coverLetterData?: { coverLetterText: string } | null;
};

const appLink = (client: ApiClient, id: string) => client.link(`/application/${id}`);
/** A finished match-rate job as a flat value; a still-running one keeps its jobId and next hint. */
async function matchRateOf(client: ApiClient, jobId: string) {
    const outcome = await client.waitForJob(jobId, { timeoutMs: 15_000 });
    return outcome.status === "SUCCESS" ? { matchRate: (outcome.result as { matchRate?: string } | null)?.matchRate ?? null } : { matchRate: outcome };
}

const applicationId = z.string().min(1).describe("Application id from list_applications or create_application");

async function fetchApplication(client: ApiClient, id: string) {
    const app = await client.request<Application | null>("GET", `/users/job-application/${encodeURIComponent(id)}`);
    if (!app) throw new Error(`No job application with id ${id}. Use list_applications to find it.`);
    return app;
}

export const listApplications = defineTool({
    name: "list_applications",
    title: "List job applications",
    description: "Lists the user's job applications, newest first (including jobs saved from LinkedIn with the browser extension). Filter by status or search title/company.",
    scopes: ["applications:read"],
    inputSchema: {
        status: z.array(z.enum(APPLICATION_STATUSES)).optional(),
        query: z.string().optional().describe("Search in job title and company"),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(50).optional(),
    },
    readOnly: true,
    handler: async (client, { status, query, page, pageSize }) => {
        const params = new URLSearchParams();
        if (status?.length) params.set("status", status.join(","));
        if (query) params.set("q", query);
        if (page) params.set("page", String(page));
        params.set("pageSize", String(pageSize ?? 20));
        const data = await client.request<{ items: Application[]; total: number; page: number; pageSize: number }>(
            "GET", `/users/job-applications?${params}`
        );
        return {
            total: data.total,
            page: data.page,
            pageSize: data.pageSize,
            items: data.items.map((a) => ({
                id: a.id, jobTitle: a.jobTitle, companyName: a.companyName, status: a.status,
                matchRate: a.matchRate, applicationLink: a.applicationLink ?? null, appUrl: appLink(client, a.id),
            })),
        };
    },
});

export const getApplication = defineTool({
    name: "get_application",
    title: "Read a job application",
    description: "Returns one application: job and company description, status, match rate, the tailored CV (if generated) and the cover letter (if written).",
    scopes: ["applications:read"],
    inputSchema: { applicationId },
    readOnly: true,
    handler: async (client, { applicationId: id }) => ({ ...(compact(await fetchApplication(client, id)) as object), appUrl: appLink(client, id) }),
});

export const createApplication = defineTool({
    name: "create_application",
    title: "Add a job application",
    description: "Adds a job the user wants to apply to, with the job description. The match rate against the profile is calculated automatically.",
    scopes: ["applications:write", "profile:read"],
    inputSchema: {
        title: z.string().min(1).describe("Job title"),
        company: z.string().min(1),
        aboutJob: z.string().min(1).describe("The job description as posted"),
        aboutCompany: z.string().optional(),
        contact: z.string().optional().describe("Recruiter or hiring manager name"),
        link: z.string().optional().describe("URL of the job posting"),
    },
    handler: async (client, { title, company, aboutJob, aboutCompany, contact, link }) => {
        const created = await client.request<{ jobApplicationId: string; jobId: string }>("POST", "/users/job-application", {
            title, company, aboutJob, aboutCompany: aboutCompany ?? "", contact,
        });
        const id = created.jobApplicationId;
        if (link) await client.request("PATCH", `/users/job-application/${id}/link`, { applicationLink: link });
        return { applicationId: id, ...(await matchRateOf(client, created.jobId)), appUrl: appLink(client, id) };
    },
});

export const updateApplication = defineTool({
    name: "update_application",
    title: "Update a job application",
    description: "Changes an application's title, company, job/company description, contact, posting link or status. Only the fields you pass change; a new job description re-runs the match rate.",
    scopes: ["applications:write"],
    inputSchema: {
        applicationId,
        title: z.string().optional(),
        company: z.string().optional(),
        aboutJob: z.string().optional(),
        aboutCompany: z.string().optional(),
        contact: z.string().optional(),
        link: z.string().optional(),
        status: z.enum(APPLICATION_STATUSES).optional().describe("e.g. APPLIED after the user sent it"),
    },
    handler: async (client, { applicationId: id, title, company, aboutJob, aboutCompany, contact, link, status }) => {
        const base = `/users/job-application/${encodeURIComponent(id)}`;
        const changed: string[] = [];
        if (title !== undefined || company !== undefined) {
            await client.request("PATCH", `${base}/basic`, { title, company });
            changed.push("title/company");
        }
        let matchRateJob: string | null = null;
        if (aboutJob !== undefined || aboutCompany !== undefined || contact !== undefined) {
            const res = await client.request<{ jobId: string | null }>("PATCH", `${base}/details`, { aboutJob, aboutCompany, contact });
            matchRateJob = res.jobId;
            changed.push("details");
        }
        if (link !== undefined) {
            await client.request("PATCH", `${base}/link`, { applicationLink: link });
            changed.push("link");
        }
        if (status !== undefined) {
            await client.request("PATCH", `${base}/status`, { status });
            changed.push("status");
        }
        if (!changed.length) throw new Error("Nothing to update: pass at least one field.");
        return { changed, ...(matchRateJob ? await matchRateOf(client, matchRateJob) : {}), appUrl: appLink(client, id) };
    },
});

export const deleteApplication = defineTool({
    name: "delete_application",
    title: "Delete a job application",
    description: "Permanently deletes an application with its tailored CV and cover letter. Only call after the user explicitly confirmed, and pass confirm=true.",
    scopes: ["applications:write"],
    inputSchema: { applicationId, confirm: z.boolean().describe("Must be true; set it only after the user confirmed") },
    destructive: true,
    handler: async (client, { applicationId: id, confirm }) => {
        if (confirm !== true) throw new Error("Not deleted. Ask the user to confirm, then call again with confirm=true.");
        await client.request("DELETE", `/users/job-application/${encodeURIComponent(id)}`);
        return { deleted: id };
    },
});

export const getMatchRate = defineTool({
    name: "get_match_rate",
    title: "Match rate",
    description: "Returns how well the profile matches an application (stored value), or recalculates it with recalculate=true, e.g. after the profile changed.",
    scopes: ["applications:read", "ai:run", "profile:read"],
    inputSchema: { applicationId, recalculate: z.boolean().optional() },
    handler: async (client, { applicationId: id, recalculate }) => {
        const app = await fetchApplication(client, id);
        if (app.matchRate && !recalculate) return { matchRate: app.matchRate, appUrl: appLink(client, id) };
        const { jobId } = await client.request<{ jobId: string }>("POST", `/users/job-application/${id}/recalculate-match-rate`);
        return { ...(await client.waitForJob(jobId)), appUrl: appLink(client, id) };
    },
});

export const explainMatchRate = defineTool({
    name: "explain_match_rate",
    title: "Explain match rate",
    description: "Explains the match rate: which requirements the profile covers and where the gaps are.",
    scopes: ["ai:run", "profile:read"],
    inputSchema: { applicationId },
    readOnly: true,
    handler: async (client, { applicationId: id }) => {
        const res = await client.request<{ explanation?: string; jobId: string | null }>("POST", `/users/job-application/${id}/match-rate-explanation`);
        if (!res.jobId) return { explanation: res.explanation };
        return client.waitForJob(res.jobId);
    },
});

export const generateTailoredCv = defineTool({
    name: "generate_tailored_cv",
    title: "Tailor the CV to a job",
    description:
        "Creates a CV tailored to one application: picks the most relevant experience for the job, then rewrites it for the posting. " +
        "Saved on the application; the user can review, edit and export it in the app. Takes up to a minute.",
    scopes: ["applications:read", "ai:run"],
    inputSchema: { applicationId },
    handler: async (client, { applicationId: id }) => {
        const app = await fetchApplication(client, id);
        let reasoning: string | null = null;
        // Relevancy only runs before tailoring; once TAILORED (or later) the stored CV is re-tailored directly.
        if (app.status === "POPULATED" || !app.applicationCVData) {
            const relevancy = await client.request<{ reasoning?: string | null }>("POST", `/prompts/cv-data-relevancy/${id}`);
            reasoning = relevancy.reasoning ?? null;
        }
        const cvText = await client.request<string>("POST", `/prompts/customize-cv/${id}`);
        return { cvText, relevancyReasoning: reasoning, appUrl: appLink(client, id) };
    },
});

export const saveTailoredCv = defineTool({
    name: "save_tailored_cv",
    title: "Save tailored CV edits",
    description: "Saves an edited tailored CV. Start from the cvText returned by get_application or generate_tailored_cv and keep its structure.",
    scopes: ["applications:write"],
    inputSchema: { applicationId, cvText: z.string().min(1) },
    handler: async (client, { applicationId: id, cvText }) => {
        // sectionVisibility omitted: the API keeps the current one.
        await client.request("PATCH", `/users/job-application/${id}/cv`, { cvText });
        return { saved: true, appUrl: appLink(client, id) };
    },
});

export const generateCoverLetter = defineTool({
    name: "generate_cover_letter",
    title: "Write a cover letter",
    description: "Writes a cover letter for an application from the profile and job description, and saves it on the application.",
    scopes: ["ai:run"],
    inputSchema: { applicationId, tone: z.string().optional().describe("Default: professional") },
    handler: async (client, { applicationId: id, tone }) => {
        const coverLetter = await client.request<string>("POST", `/prompts/cover-letter/${id}`, { tone: tone ?? "professional" });
        return { coverLetter, appUrl: appLink(client, id) };
    },
});

export const saveCoverLetter = defineTool({
    name: "save_cover_letter",
    title: "Save cover letter edits",
    description: "Replaces the saved cover letter of an application with the given text (Markdown).",
    scopes: ["applications:write"],
    inputSchema: { applicationId, coverLetterText: z.string().min(1) },
    handler: async (client, { applicationId: id, coverLetterText }) => {
        await client.request("PATCH", `/users/job-application/${id}/cover-letter`, { coverLetterText });
        return { saved: true, appUrl: appLink(client, id) };
    },
});
