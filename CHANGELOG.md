# Changelog

The package follows [Semantic Versioning](https://semver.org). A new major version means a tool was removed or renamed, or a tool's input changed in a way that breaks existing calls. Adding a tool, or an optional input, is a minor version.

## 0.1.0

First release.

- Runs locally over stdio (`npx @applyassists/mcp`). Sign in with `npx @applyassists/mcp login` (OAuth in the browser, refreshed automatically) or use a personal access token. The same package also powers the hosted server at `https://app.applyassists.com/mcp`.
- 34 tools for the resume profile, job applications, match rates, tailored CVs, cover letters, job recommendations, PDF export, long-running AI tasks and the guided optimization. The guided optimization is the same flow as in the web app, with saved progress, so it can move between chat and the app.
- The ApplyAssists skill: a step-by-step job search guide with a small workspace in the project. It ships as a plugin for Claude Code, Codex and Antigravity (this repository is the marketplace for the first two, and Antigravity installs it by URL), and `npx @applyassists/mcp init --client <tool>` adds it with the MCP server to Claude Code, Cursor, Gemini CLI, Antigravity or Codex projects.
- Forms through MCP elicitation, in clients that support it: `guided_ask` asks each round of guided questions and saves the answers, and `ask_user` asks decisions. Other clients get the same questions through the model, as before.
- Five guided processes as MCP prompts (get started, import CV, optimize profile, tailor for a job, export), plus server instructions that describe them to the model.
- PDF export saves the file directly when run locally, through your installed Chrome or Edge (no browser download). The hosted server returns a short-lived link instead.
- Works with Claude, ChatGPT, Cursor and Google Antigravity. Tool schemas leave out the JSON Schema keywords that Gemini models reject.
