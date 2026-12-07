import { defineTool } from "./types.js";

export const getMe = defineTool({
    name: "get_me",
    title: "Who am I",
    description: "Returns the signed-in ApplyAssists account (name, email) and whether a resume profile exists yet.",
    scope: "profile:read",
    inputSchema: {},
    readOnly: true,
    handler: async (client) => {
        const me = await client.request<{ name: string; email: string; hasProfile: boolean }>("GET", "/users/me");
        return { name: me.name, email: me.email, hasProfile: me.hasProfile, appUrl: client.link("/") };
    },
});
