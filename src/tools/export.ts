import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import type { ApiClient } from "../client.js";
import { defineTool } from "./types.js";

type PrintLink = { url: string; expiresInSeconds: number };

const applicationId = z.string().optional().describe("Export this application's tailored CV instead of the main profile CV");

const printLink = (client: ApiClient, id?: string) => client.request<PrintLink>("POST", "/users/print-link", id ? { applicationId: id } : {});

const linkResult = (client: ApiClient, link: PrintLink, id?: string, note?: string) => ({
    printUrl: link.url,
    appUrl: client.link(id ? `/application/${id}` : "/?view=preview"),
    expiresInMinutes: Math.round(link.expiresInSeconds / 60),
    next:
        (note ? `${note} ` : "") +
        "Give the user this link. It opens their CV with a Download PDF button (valid for 15 minutes, no sign-in needed). " +
        "In the print dialog they should turn off Headers and footers.",
});

const description = "Exports the user's CV (main profile, or an application's tailored CV) as a PDF, in the template chosen in the app.";

/** Hosted mode: the server can't open a browser on the user's machine, so it returns a link. */
export const exportCv = defineTool({
    name: "export_cv",
    title: "Export CV as PDF",
    description: `${description} Returns a short-lived link that opens the CV ready to save as PDF.`,
    scopes: ["profile:read"],
    inputSchema: { applicationId },
    readOnly: true,
    handler: async (client, { applicationId: id }) => linkResult(client, await printLink(client, id), id),
});

type Browser = { newPage(): Promise<Page>; close(): Promise<void> };
type Page = {
    goto(url: string): Promise<unknown>;
    waitForFunction(fn: () => unknown, arg?: unknown, opts?: { timeout: number }): Promise<unknown>;
    evaluate<T>(fn: () => T): Promise<T>;
    title(): Promise<string>;
    pdf(opts: object): Promise<unknown>;
};

/**
 * Which of Chrome or Edge is installed, from their standard install paths (nothing is launched).
 * Used by `init` to say up front whether PDFs can be saved directly.
 */
export function findInstalledBrowser({
    platform = process.platform,
    exists = existsSync,
    env = process.env,
}: { platform?: string; exists?: (p: string) => boolean; env?: Record<string, string | undefined> } = {}): string | null {
    const candidates: [string, string[]][] =
        platform === "darwin"
            ? [
                  ["Google Chrome", ["/Applications/Google Chrome.app", path.join(homedir(), "Applications/Google Chrome.app")]],
                  ["Microsoft Edge", ["/Applications/Microsoft Edge.app"]],
              ]
            : platform === "win32"
              ? [
                    ["Google Chrome", [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d!, "Google/Chrome/Application/chrome.exe"))],
                    ["Microsoft Edge", [env.ProgramFiles, env["ProgramFiles(x86)"]].filter(Boolean).map((d) => path.join(d!, "Microsoft/Edge/Application/msedge.exe"))],
                ]
              : [
                    ["Google Chrome", ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome"]],
                    ["Microsoft Edge", ["/usr/bin/microsoft-edge", "/opt/microsoft/msedge/msedge"]],
                ];
    for (const [name, paths] of candidates) if (paths.some((p) => exists(p))) return name;
    return null;
}

/** The user's own Chrome or Edge; playwright-core ships no browsers. Null when neither is installed. */
async function launchInstalledBrowser(): Promise<Browser | null> {
    const { chromium } = await import("playwright-core");
    for (const channel of ["chrome", "msedge"]) {
        try {
            return (await chromium.launch({ channel, headless: true })) as unknown as Browser;
        } catch {
            // not installed: try the next one
        }
    }
    return null;
}

/** A free file name in ~/Downloads (or home) so an export never overwrites an earlier one. */
function defaultPdfPath(title: string) {
    const downloads = path.join(homedir(), "Downloads");
    const dir = existsSync(downloads) ? downloads : homedir();
    const base = title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "CV";
    for (let n = 1; ; n++) {
        const file = path.join(dir, n === 1 ? `${base}.pdf` : `${base} (${n}).pdf`);
        if (!existsSync(file)) return file;
    }
}

/** Local (stdio) mode: renders the PDF in the user's installed browser and saves it to disk. */
export const exportCvToFile = defineTool({
    name: "export_cv",
    title: "Export CV as PDF",
    description: `${description} Saves the PDF on this computer using the installed Chrome or Edge, and returns the file path.`,
    scopes: ["profile:read"],
    inputSchema: {
        applicationId,
        outPath: z.string().optional().describe("Where to save the PDF (absolute path). Default: a new file in ~/Downloads"),
    },
    handler: async (client, { applicationId: id, outPath }) => {
        const link = await printLink(client, id);
        const browser = await launchInstalledBrowser();
        if (!browser) return linkResult(client, link, id, "No Chrome or Edge was found on this computer, so the PDF couldn't be saved directly.");
        try {
            const page = await browser.newPage();
            await page.goto(link.url);
            await page.waitForFunction(() => document.body.dataset.cvStatus, undefined, { timeout: 30_000 });
            if ((await page.evaluate(() => document.body.dataset.cvStatus)) === "error") {
                throw new Error(await page.evaluate(() => document.querySelector("[data-cv-error]")?.textContent ?? "The CV could not be loaded."));
            }
            const file = outPath ? path.resolve(outPath) : defaultPdfPath(await page.title());
            await page.pdf({ path: file, format: "A4", printBackground: true, preferCSSPageSize: true });
            return { savedTo: file, appUrl: client.link(id ? `/application/${id}` : "/?view=preview"), next: "Tell the user where the PDF was saved." };
        } finally {
            await browser.close();
        }
    },
});
