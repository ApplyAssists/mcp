# @applyassists/mcp

An MCP server for [ApplyAssists](https://app.applyassists.com). Connect Claude, ChatGPT, Cursor or another MCP client to your ApplyAssists account, then work with your resume profile, job applications, tailored CVs and cover letters from chat.

> Early version. It has one tool so far, `get_me`. More are added in upcoming releases.

## Hosted (Claude.ai, ChatGPT)

Add a custom connector with this URL:

```
https://app.applyassists.com/mcp
```

You sign in to ApplyAssists and approve the connection in your browser. To disconnect, go to **Account → Connected apps**.

## Local (Claude Desktop, Claude Code, Cursor)

Requires Node.js 20 or newer and an ApplyAssists personal access token.

Claude Code:

```sh
claude mcp add applyassists --env APPLYASSISTS_TOKEN=<token> -- npx -y @applyassists/mcp
```

Claude Desktop / Cursor (`mcpServers` config):

```json
{
  "mcpServers": {
    "applyassists": {
      "command": "npx",
      "args": ["-y", "@applyassists/mcp"],
      "env": { "APPLYASSISTS_TOKEN": "<token>" }
    }
  }
}
```

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `APPLYASSISTS_TOKEN` | none | Personal access token. Required. |
| `APPLYASSISTS_URL` | `https://app.applyassists.com` | API origin. |
| `APPLYASSISTS_APP_URL` | same as `APPLYASSISTS_URL` | Web app origin, used for the links in tool results. |

## Tools

| Tool | Scope | What it does |
|---|---|---|
| `get_me` | `profile:read` | Shows the signed-in account and whether it has a resume profile yet. |
