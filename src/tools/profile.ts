import { z } from "zod";
import type { ApiClient } from "../client.js";
import { defineTool } from "./types.js";

type InfoRow = { category: string; info: string };
type SavedJob = { title: string; matchRate: number; reasoning: string };
type Profile = Record<string, unknown> & { info?: InfoRow[]; userRecommendedJobs?: SavedJob[] };

// Internal bookkeeping the model doesn't need (pre-optimization copies, guided-wizard state, foreign keys).
const NOISE = new Set(["original", "placeholderOptions", "userProfileId", "otherSectionId", "guidedWizardStep", "intakeSteps", "guidedOptimization", "guidedFlowStatus", "userId", "createdAt", "updatedAt", "guidedFlowState", "resumeReview", "sectionVisibility", "jobApplicationId"]);

export function compact(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(compact);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
            .filter(([k, v]) => !NOISE.has(k) && v !== null && v !== undefined && v !== "")
            .map(([k, v]) => [k, compact(v)])
    );
}

async function fetchProfile(client: ApiClient) {
    return client.request<Profile>("GET", "/users/profile");
}

// Already sorted by matchRate desc by GET /users/profile.
const savedJobs = (profile: Profile) => (profile.userRecommendedJobs ?? []).map(({ title, matchRate, reasoning }) => ({ title, matchRate, reasoning }));

const infoValue = (profile: Profile, category: string) => profile.info?.find((i) => i.category === category)?.info;

export const getMe = defineTool({
    name: "get_me",
    title: "Who am I",
    description: "Returns the signed-in ApplyAssists account (name, email) and whether a resume profile exists yet.",
    scopes: ["profile:read"],
    inputSchema: {},
    readOnly: true,
    handler: async (client) => {
        const me = await client.request<{ name: string; email: string; hasProfile: boolean }>("GET", "/users/me");
        return { name: me.name, email: me.email, hasProfile: me.hasProfile, appUrl: client.link("/") };
    },
});

export const getProfile = defineTool({
    name: "get_profile",
    title: "Read resume profile",
    description:
        "Returns the user's master resume profile: header (name, position, contacts), about/skills/languages, experiences, " +
        "education, volunteer work and other sections. Item ids are needed by optimize_section_preview. Saved job recommendations: get_recommended_jobs.",
    scopes: ["profile:read"],
    inputSchema: {},
    readOnly: true,
    handler: async (client) => {
        const profile = await fetchProfile(client);
        return {
            ...(compact({ ...profile, info: undefined, userRecommendedJobs: undefined }) as object),
            about: infoValue(profile, "about") ?? null,
            skills: infoValue(profile, "skills") ?? null,
            languages: infoValue(profile, "languages") ?? null,
            appUrl: client.link("/"),
        };
    },
});

const HEADER_FIELDS = ["name", "position", "link", "telephone", "email", "location", "githubGitlabLink", "websiteLink"] as const;

export const updateProfileHeader = defineTool({
    name: "update_profile_header",
    title: "Update resume header",
    description: "Updates the resume header: name, position/headline, LinkedIn link, phone, email, location, GitHub/GitLab and website. Only the fields you pass change.",
    scopes: ["profile:read", "profile:write"],
    inputSchema: {
        name: z.string().optional(),
        position: z.string().optional().describe("Headline under the name, e.g. 'Senior Backend Engineer'"),
        link: z.string().optional().describe("LinkedIn profile URL"),
        telephone: z.string().optional(),
        email: z.string().optional(),
        location: z.string().optional(),
        githubGitlabLink: z.string().optional(),
        websiteLink: z.string().optional(),
    },
    handler: async (client, input) => {
        // POST /users/profile clears name/position/link when absent, so start from the current values.
        const current = await fetchProfile(client);
        const body = Object.fromEntries(HEADER_FIELDS.map((f) => [f, input[f] ?? current[f] ?? ""]));
        await client.request("POST", "/users/profile", body);
        return { updated: HEADER_FIELDS.filter((f) => input[f] !== undefined), appUrl: client.link("/?view=edit") };
    },
});

export const updateAboutSkills = defineTool({
    name: "update_about_skills",
    title: "Update about, skills and languages",
    description: "Replaces the About text, the Skills text and/or the Languages text of the resume (Markdown allowed). Only the fields you pass change.",
    scopes: ["profile:read", "profile:write"],
    inputSchema: {
        about: z.string().optional().describe("Professional summary"),
        skills: z.string().optional(),
        languages: z.string().optional(),
    },
    handler: async (client, input) => {
        const current = await fetchProfile(client);
        await client.request("POST", "/users/user-info", {
            about: input.about ?? infoValue(current, "about") ?? "",
            skills: input.skills ?? infoValue(current, "skills") ?? "",
            languages: input.languages ?? infoValue(current, "languages") ?? "",
        });
        return { updated: (["about", "skills", "languages"] as const).filter((k) => input[k] !== undefined), appUrl: client.link("/?view=edit") };
    },
});

export const importProfileFromCvText = defineTool({
    name: "import_profile_from_cv_text",
    title: "Create profile from CV text",
    description:
        "Builds the master resume profile from the plain text of an existing CV (extract the text from the PDF/DOCX first). " +
        "With overwrite=true it REPLACES the whole existing profile; only do that when the user explicitly asked to.",
    scopes: ["ai:run", "profile:read"],
    inputSchema: {
        text: z.string().min(50).describe("Full plain text of the CV"),
        overwrite: z.boolean().optional().describe("Replace an existing profile. Default false."),
    },
    destructive: true,
    handler: async (client, { text, overwrite }) => {
        const path = overwrite ? "/users/profile-from-cv-overwrite/trigger" : "/users/profile-from-cv/trigger";
        const { jobId } = await client.request<{ jobId: string }>("POST", path, { text });
        return { ...(await client.waitForJob(jobId, { timeoutMs: 25_000 })), appUrl: client.link("/") };
    },
});

export const CV_LAYOUTS = ["classic", "compact", "navy", "teal", "burgundy", "navyBand", "tealBand", "burgundyBand"] as const;
export const CV_CONTENT_PRESETS = ["full", "targeted", "skillsFirst"] as const;

export const setCvTemplate = defineTool({
    name: "set_cv_template",
    title: "Choose CV template",
    description: "Sets the CV layout (visual style) and/or content preset used when the CV is shown and exported. The user should check the look in the app.",
    scopes: ["profile:write"],
    inputSchema: {
        cvLayout: z.enum(CV_LAYOUTS).optional(),
        cvContentPreset: z.enum(CV_CONTENT_PRESETS).optional().describe("full: everything; targeted: most relevant items; skillsFirst: skills before experience"),
    },
    handler: async (client, input) => {
        if (!input.cvLayout && !input.cvContentPreset) throw new Error("Pass cvLayout and/or cvContentPreset.");
        await client.request("PATCH", "/users/profile/cv-template", input);
        return { ...input, appUrl: client.link("/?view=preview") };
    },
});

const PREVIEW_TARGETS = ["experience", "volunteer", "other-item", "about", "skills"] as const;
const targetShape = {
    target: z.enum(PREVIEW_TARGETS),
    id: z.string().optional().describe("Item id from get_profile (experience, volunteer and other-item targets)"),
    sectionId: z.string().optional().describe("Other-section id from get_profile (other-item target)"),
};

export const optimizeSectionPreview = defineTool({
    name: "optimize_section_preview",
    title: "Suggest an improved section",
    description:
        "Asks the AI to rewrite one part of the resume (an experience, volunteer entry, other-section item, the About text or Skills). " +
        "Nothing is saved: show the proposal to the user, then call commit_section with the text they accept.",
    scopes: ["ai:run", "profile:read"],
    inputSchema: targetShape,
    readOnly: true,
    handler: async (client, input) => {
        const { jobId } = await client.request<{ jobId: string }>("POST", "/users/optimize/preview/trigger", input);
        return client.waitForJob(jobId);
    },
});

export const commitSection = defineTool({
    name: "commit_section",
    title: "Save a section rewrite",
    description: "Saves new text for one part of the resume, usually a proposal from optimize_section_preview that the user approved.",
    scopes: ["profile:write"],
    inputSchema: { ...targetShape, text: z.string().min(1) },
    handler: async (client, input) => {
        await client.request("POST", "/users/optimize/commit", input);
        return { saved: true, appUrl: client.link("/?view=edit") };
    },
});

export const recommendJobs = defineTool({
    name: "recommend_jobs",
    title: "Recommend job titles",
    description: "Suggests job titles that fit the user's profile, with a match rate and reasoning. Results are also saved to the profile.",
    scopes: ["ai:run", "profile:read"],
    inputSchema: {},
    handler: async (client) => {
        const { jobId } = await client.request<{ jobId: string }>("POST", "/users/recommended-jobs/trigger");
        const outcome = await client.waitForJob(jobId);
        const appUrl = client.link("/recommended-jobs");
        if (outcome.status !== "SUCCESS") return { ...outcome, appUrl };
        return { status: outcome.status, jobs: savedJobs(await fetchProfile(client)), appUrl };
    },
});

export const getRecommendedJobs = defineTool({
    name: "get_recommended_jobs",
    title: "Saved job recommendations",
    description: "Returns the job titles saved by the last recommend_jobs run (best match first), with match rate and reasoning. Runs no AI.",
    scopes: ["profile:read"],
    inputSchema: {},
    readOnly: true,
    handler: async (client) => ({ jobs: savedJobs(await fetchProfile(client)), appUrl: client.link("/recommended-jobs") }),
});

export const checkJobFit = defineTool({
    name: "check_job_fit",
    title: "Check fit for a job title",
    description: "Rates how well the user's profile fits a job title and explains why.",
    scopes: ["ai:run", "profile:read"],
    inputSchema: { jobTitle: z.string().min(2) },
    readOnly: true,
    handler: async (client, { jobTitle }) => {
        const { jobId } = await client.request<{ jobId: string }>("POST", "/users/job-fit/trigger", { jobTitle });
        const outcome = await client.waitForJob(jobId);
        if (outcome.status !== "SUCCESS" || !outcome.result || typeof outcome.result !== "object") return outcome;
        // raw is the unparsed AI text that `parsed` already holds.
        const { raw: _raw, ...result } = outcome.result as Record<string, unknown>;
        return { status: outcome.status, result };
    },
});

export const REPHRASE_TONES = ["simple", "casual", "professional", "confident", "formal", "friendly"] as const;

export const setDates = defineTool({
    name: "set_dates",
    title: "Set an entry's dates",
    description:
        "Sets the start and end dates of one experience, volunteer experience or education entry (ids from get_profile). " +
        'Use the user\'s real dates as "Mon YYYY - Mon YYYY" or "Mon YYYY - Present". Entries whose dates are only years ' +
        '(e.g. "2020 - 2021, 6 months") show without dates in the web app until they get months.',
    scopes: ["profile:write"],
    inputSchema: {
        section: z.enum(["experience", "volunteer", "education"]),
        id: z.string().min(1).describe("The entry's id from get_profile"),
        dates: z.string().min(1).describe('e.g. "Mar 2018 - Jun 2021" or "Jan 2020 - Present"'),
    },
    handler: async (client, { section, id, dates }) => {
        const path = section === "volunteer" ? "volunteer-experience" : section;
        const result = await client.request("PATCH", `/users/${path}/${encodeURIComponent(id)}/duration`, { duration: dates });
        return { ...(result as object), appUrl: client.link("/?view=edit") };
    },
});

export const rephrase = defineTool({
    name: "rephrase",
    title: "Rephrase text",
    description: "Rewrites a piece of resume or cover-letter text in the chosen tone. Returns the new text; nothing is saved.",
    scopes: ["ai:run"],
    inputSchema: { text: z.string().min(1), tone: z.enum(REPHRASE_TONES) },
    readOnly: true,
    handler: (client, { text, tone }) => client.request<string>("POST", "/prompts/rephrase", { phraseText: text, toneOption: tone }),
});
