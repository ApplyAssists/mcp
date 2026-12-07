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

## Google Antigravity

In the agent panel, open **MCP Servers → Manage MCP Servers → View raw config** and add one of these entries under `mcpServers`.

Hosted. Antigravity runs the OAuth sign-in itself, because ApplyAssists supports dynamic client registration:

```json
{
  "mcpServers": {
    "applyassists": {
      "serverUrl": "https://app.applyassists.com/mcp",
      "timeoutSeconds": 120
    }
  }
}
```

Hosted with a personal access token, if you'd rather skip OAuth:

```json
{
  "mcpServers": {
    "applyassists": {
      "serverUrl": "https://app.applyassists.com/mcp",
      "headers": { "Authorization": "Bearer <token>" },
      "timeoutSeconds": 120
    }
  }
}
```

Local:

```json
{
  "mcpServers": {
    "applyassists": {
      "command": "npx",
      "args": ["-y", "@applyassists/mcp"],
      "env": { "APPLYASSISTS_TOKEN": "<token>" },
      "timeoutSeconds": 120
    }
  }
}
```

`timeoutSeconds` gives AI tools (tailoring, cover letters, optimization) time to finish. They usually take 10 to 60 seconds.

Antigravity runs on Gemini models, which reject some JSON Schema keywords in tool definitions. So the server only advertises schemas without `$schema`, `const`, `additionalProperties`, null unions or empty `properties`. Inputs are still fully validated on the server.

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
