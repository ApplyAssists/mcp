import { z } from "zod";
import type { Scope } from "./tools/types.js";

/*
 * The guided processes: a short overview sent to the client when it connects (server instructions),
 * and one MCP prompt per process. Clients list prompts for the user to pick, e.g. Claude Code shows
 * them as /mcp__ApplyAssists__<name>. Each prompt only sets up the conversation; the tools do the work.
 */

export const SERVER_INSTRUCTIONS = `ApplyAssists keeps the user's resume profile and job applications, and writes tailored CVs and cover letters.

Processes (each is also a prompt the user can pick):
1. get_started: check what the account has and recommend the next process.
2. import_cv: create the profile from the user's CV (read their PDF yourself, pass the text).
3. optimize_profile: the guided optimization (AI rewrite, the user's answers to missing details, a review the user decides).
4. tailor_for_job: save a job, check the match rate, tailor the CV, optionally write a cover letter.
5. export_cv: the CV as a PDF.

Rules:
- The user's facts come from the user. Never invent dates, numbers, employers or answers; ask.
- Ask questions and decisions (go ahead or not, which job, which CV) in a form: with ask_user and guided_ask when they're listed (they show the user a form and return the answers), otherwise in your multiple-choice question tool if you have one, with 2-4 clear options. The user can always type their own answer. Plain text is for free-form input such as pasting a job posting.
- AI steps can take minutes. If a tool returns a jobId with status PENDING or RUNNING, call get_job_status until it finishes, and tell the user it's working.
- Tool results include appUrl links. Offer them when the user should look at or edit something in the web app: arranging the CV visually, DOCX export and account settings only exist there.
- Before deleting anything, confirm with the user.`;

type PromptDef = {
    name: string;
    title: string;
    description: string;
    scopes: Scope[];
    args?: Record<string, z.ZodOptional<z.ZodString>>;
    text: (args: Record<string, string | undefined>) => string;
};

export const PROMPTS: PromptDef[] = [
    {
        name: "get_started",
        title: "Get started with ApplyAssists",
        description: "Checks your account and suggests what to do next.",
        scopes: ["profile:read"],
        text: () => `Help me get started with ApplyAssists.

1. Call get_me to see whether I have a profile (hasProfile).
2. Tell me in two or three sentences where I stand: whether I have a profile, whether it has been optimized (guided_status), and how many job applications I have (list_applications, if available).
3. Recommend the one next step from: import my CV (if there's no profile), run the guided optimization (if it isn't done), tailor my CV for a job (if the profile is ready), and say what you need from me for it.`,
    },
    {
        name: "import_cv",
        title: "Import my CV",
        description: "Creates your ApplyAssists profile from your CV.",
        scopes: ["profile:read", "profile:write", "ai:run"],
        args: { file: z.string().optional().describe("Path to your CV (PDF or text), if it's in this project") },
        text: ({ file }) => `Create my ApplyAssists profile from my CV.

1. ${file ? `Read ${file}.` : "Ask me for my CV: a file in this project, or pasted text."} Extract all of its text, keeping section headings, dates and bullet points.
2. If I already have a profile (get_profile), warn me that importing replaces all of it. Pass overwrite: true to import_profile_from_cv_text only after I say yes.
3. Call import_profile_from_cv_text with the text and wait until it finishes.
4. Show me a short summary of what was imported (roles, education, skills), point out anything that looks missing or wrong, and give me the app link to check it.
5. Suggest the guided optimization as the next step.`,
    },
    {
        name: "optimize_profile",
        title: "Optimize my profile",
        description: "The guided optimization: AI rewrite, your answers to missing details, then a review you decide.",
        scopes: ["profile:read", "profile:write", "ai:run"],
        text: () => `Take me through the guided optimization of my ApplyAssists profile.

1. Call guided_start (it continues an unfinished run, including one started in the web app).
2. Follow the "next" instruction in each result: call guided_continue for the automatic steps and tell me while they run.
3. If guided_ask is listed, call it for each round of questions and each review finding: it asks me in a form and saves my answers. Otherwise ask me the listed questions together in one multiple-choice dialog if you have a question tool, with the options each tool result describes (dates and locations included); I type my real answer as "Other". Save each answer with guided_answer. Every question needs an answer: if I don't know one, help me find it, but never fill it in for me. If I want to change my last answer, call guided_back. Every round or two, tell me how many are left and that I can stop and continue later.
4. For each review finding, show me what it found and the options, and let me decide (guided_review_answer). Don't decide for me.
5. At the end, share the improvements summary, call guided_finish, and give me the app link to look at the result.

Never fill in an answer I didn't give.`,
    },
    {
        name: "tailor_for_job",
        title: "Tailor my CV for a job",
        description: "Saves the job, checks how well you match, tailors your CV and can write a cover letter.",
        scopes: ["profile:read", "applications:read", "applications:write", "ai:run"],
        args: { job: z.string().optional().describe("The job: its posting text, a link, or the name of a job you already saved") },
        text: ({ job }) => `Tailor my CV for a job.

1. ${job ? `The job: ${job}` : "Ask me which job: the posting text, or one I already saved (list_applications)."}
   If it's new, get the title, company and description (ask me to paste the posting if you can't read the link) and save it with create_application. If it matches a saved application, use that one.
2. Get the match rate (get_match_rate) and explain it (explain_match_rate): what fits, what's missing. Ask whether I want to go ahead.
3. Call generate_tailored_cv and wait until it finishes. Show me what changed compared to my profile, and the app link to review it.
4. Apply any changes I ask for with save_tailored_cv.
5. Ask whether I want a cover letter. If yes, call generate_cover_letter, show it, and save my edits with save_cover_letter.
6. Offer to export the tailored CV as a PDF (export_cv with the applicationId).`,
    },
    {
        name: "export_cv",
        title: "Export my CV as PDF",
        description: "Your profile CV, or a tailored one, as a PDF.",
        scopes: ["profile:read"],
        args: { application: z.string().optional().describe("Which application's tailored CV; leave empty for your main CV") },
        text: ({ application }) => `Export my CV as a PDF.

1. ${application ? `Use the tailored CV of this application: ${application} (find its id with list_applications if needed).` : "Ask whether I want my main CV or the tailored CV of one of my applications (list_applications)."}
2. Call export_cv. If it saved a file, tell me where. If it returned a link, give it to me and mention it expires in 15 minutes.`,
    },
];
