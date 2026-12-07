import { z } from "zod";
import { defineTool } from "./types.js";

export const getJobStatus = defineTool({
    name: "get_job_status",
    title: "Check an AI task",
    description:
        "Checks a long-running AI task (CV import, optimization, match rate, recommendations) started by another tool. " +
        "Waits up to about 20 seconds, then returns the result, the error, or the current step if it is still running.",
    scopes: ["profile:read"],
    inputSchema: { jobId: z.string().min(1).describe("The jobId returned by the tool that started the task") },
    readOnly: true,
    handler: (client, { jobId }) => client.waitForJob(jobId),
});
