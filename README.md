# @applyassists/mcp

An MCP server for [ApplyAssists](https://app.applyassists.com). Connect Claude, ChatGPT, Cursor or another MCP client to your ApplyAssists account, then work with your resume profile, job applications, tailored CVs and cover letters from chat.

## Start here

ApplyAssists comes with a skill that leads you through your job search in a project folder:
1. connect your account;
2. import your CV;
3. optimize your profile;
4. then, for each job, tailor your CV, write a cover letter and save the PDF.

It keeps a small workspace in the folder (`ApplyAssists.md`, `cv/`, `jobs/`) so you can pick up where you left off.

### Before you start

1. **Node.js 20 or newer as your default `node`.** Check with `node -v`. The server refuses to start on older versions.
2. **An ApplyAssists account:** sign up at https://app.applyassists.com/signup.
3. **An AI tool that supports MCP:** Claude Code, Cursor, Gemini CLI, Antigravity or Codex.
4. **A web browser on this computer** to sign in, once. Without one, use a personal access token (Account → Connected apps → Advanced).
5. **Google Chrome or Microsoft Edge,** to save PDFs straight into the project. Without either, `export_cv` returns a link to save the PDF from the browser.
6. **Optional: the ApplyAssists browser extension,** to save LinkedIn jobs in one click.

`init` checks Node, the browser and your sign-in for you, and says what's missing.

**Claude Code:** install the plugin, which brings the skill and the MCP server:

```
/plugin install applyassists --marketplace ApplyAssists/mcp
```

On Claude Code versions before 2.1.275, use two steps: `/plugin marketplace add ApplyAssists/mcp`, then `/plugin install applyassists@applyassists`. Then sign in once with `npx -y @applyassists/mcp login` and start with `/applyassists:apply-assists`.

**Codex:** add this repository as a plugin marketplace, then install ApplyAssists from the plugin browser:

```sh
codex plugin marketplace add ApplyAssists/mcp
```

In Codex, type `/plugins` and install **ApplyAssists**, then start a new session.

**Antigravity (CLI):**

```sh
agy plugin install https://github.com/ApplyAssists/mcp
```

The Antigravity app and IDE use the same installed plugins.

With any plugin, sign in once with `npx -y @applyassists/mcp login`, then ask "Help me with my job search".

**Any AI tool, Claude Code included:** in your project folder, run

```sh
npx -y @applyassists/mcp init --client claude   # or cursor, gemini, antigravity, codex
```

It adds the skill and the MCP server to the project, then signs you in. Open your AI tool in the folder and ask "Help me with my job search"; in Claude Code, type `/apply-assists`.

| `--client` | Skill goes to | MCP server goes to |
|---|---|---|
| `claude` | `.claude/skills/apply-assists/` | `.mcp.json` |
| `cursor` | `.agents/skills/apply-assists/` | `.cursor/mcp.json` |
| `gemini` | `.agents/skills/apply-assists/` | `.gemini/settings.json` |
| `antigravity` | `.agents/skills/apply-assists/` | `.agents/mcp_config.json` |
| `codex` | `.agents/skills/apply-assists/` | printed for you to add to `~/.codex/config.toml` |

Existing config files are merged, not replaced. `--url` points at another ApplyAssists server, and `--app-url` at its web app, for links in tool results (both only for servers other than app.applyassists.com). `--no-login` skips the sign-in.

The sections below set up only the MCP server, without the skill.

## Hosted (Claude.ai, ChatGPT)

Add a custom connector with this URL:

```
https://app.applyassists.com/mcp
```

You sign in to ApplyAssists and approve the connection in your browser. To disconnect, go to **Account → Connected apps**.

## Local (Claude Desktop, Claude Code, Cursor)

Requires Node.js 20 or newer. Sign in once in your browser:

```sh
npx -y @applyassists/mcp login
```

That opens the same consent screen Claude.ai uses and saves the sign-in to `~/.config/applyassists/credentials.json` (readable only by you). The server refreshes it on its own. `npx -y @applyassists/mcp logout` removes it; to revoke access as well, remove the app under Account → Connected apps.

Then add the server.

Claude Code:

```sh
claude mcp add ApplyAssists -- npx -y @applyassists/mcp
```

Claude Desktop / Cursor (`mcpServers` config):

```json
{
  "mcpServers": {
    "ApplyAssists": {
      "command": "npx",
      "args": ["-y", "@applyassists/mcp"]
    }
  }
}
```

Instead of signing in, you can use a personal access token (Account → Connected apps), for example on a machine without a browser: add `"env": { "APPLYASSISTS_TOKEN": "<token>" }`, or `--env APPLYASSISTS_TOKEN=<token>` for Claude Code. A token in the environment takes precedence over a saved sign-in.

## Google Antigravity

In the agent panel, open **MCP Servers → Manage MCP Servers → View raw config** and add one of these entries under `mcpServers`.

Hosted (recommended). Antigravity runs the OAuth sign-in itself, because ApplyAssists supports dynamic client registration. When Antigravity asks, click **Authenticate**, approve the connection in your browser, and paste the code it shows back into Antigravity. Use the URL exactly as below (no trailing slash):

```json
{
  "mcpServers": {
    "ApplyAssists": {
      "serverUrl": "https://app.applyassists.com/mcp",
      "timeoutSeconds": 120
    }
  }
}
```

Hosted with a personal access token, only if you can't sign in through a browser:

```json
{
  "mcpServers": {
    "ApplyAssists": {
      "serverUrl": "https://app.applyassists.com/mcp",
      "headers": { "Authorization": "Bearer <token>" },
      "timeoutSeconds": 120
    }
  }
}
```

Local (after `npx -y @applyassists/mcp login`):

```json
{
  "mcpServers": {
    "ApplyAssists": {
      "command": "npx",
      "args": ["-y", "@applyassists/mcp"],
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
| `APPLYASSISTS_TOKEN` | none | Personal access token. Needed only if you haven't run `login`. |
| `APPLYASSISTS_URL` | `https://app.applyassists.com` | API origin. |
| `APPLYASSISTS_APP_URL` | same as `APPLYASSISTS_URL` | Web app origin, used for the links in tool results. |

## Guided processes

The server ships five prompts that walk you through the main tasks. Pick one from your client's prompt list; in Claude Code they're slash commands such as `/mcp__ApplyAssists__tailor_for_job`. You can also just ask in your own words, since the server describes the same processes to the model when it connects.

| Prompt | What it does |
|---|---|
| `get_started` | Checks what your account has and suggests the next step. |
| `import_cv` | Creates your profile from your CV. Optional `file`: a PDF or text file in your project. |
| `optimize_profile` | The guided optimization: AI rewrite, your answers to missing details, then a review you decide. |
| `tailor_for_job` | Saves a job, checks the match rate, tailors your CV and can write a cover letter. Optional `job`: the posting, a link or a saved job's name. |
| `export_cv` | Your main CV or a tailored one as a PDF. Optional `application`. |

## Tools

A tool only shows up when your token has every scope it needs. Tools that change data return an `appUrl`, so you can check the result in the web app.

**Profile**

| Tool | What it does |
|---|---|
| `get_me` | Shows the signed-in account and whether it has a profile yet. |
| `get_profile` | Reads the master resume: header, about, skills, experience, education and other sections. |
| `update_profile_header` | Changes name, headline, contacts and links. Fields you leave out stay as they are. |
| `update_about_skills` | Changes the About, Skills and/or Languages text. |
| `import_profile_from_cv_text` | Builds the profile from the text of an existing CV. With `overwrite` it replaces the current profile. |
| `optimize_section_preview` / `commit_section` | Gets an AI rewrite of one section, then saves the version you approve. |
| `set_dates` | Sets the start and end dates of one experience, volunteer or education entry. |
| `set_cv_template` | Picks the CV layout and content preset. |
| `recommend_jobs`, `check_job_fit` | Suggests job titles that fit the profile (returns them with match rate and reasoning), or rates the fit for a given title. |
| `get_recommended_jobs` | Reads the saved job recommendations without running the AI again. |
| `rephrase` | Rewrites a piece of text in a tone you pick. Nothing is saved. |

**Guided optimization**

This is the same step-by-step flow as the web app, with saved progress. You can start it in chat and finish it in the app, or the other way round.

| Tool | What it does |
|---|---|
| `guided_start`, `guided_status` | Starts or resumes the flow, or shows where it stands and what to do next. |
| `guided_continue` | Runs the steps that need no input: AI-optimizing each section, checking the wording, summarizing what improved. |
| `guided_ask` | Shows the next guided questions, or the current review finding, as a form in your AI tool, and saves your answers. Only listed when the client supports forms (MCP elicitation), in the local package. |
| `guided_answer`, `guided_back` | Answers a question (missing dates, locations, numbers), or undoes the last answer. Every question needs an answer. |
| `guided_review_answer` | Records your decision on a claim, a mismatch or a date. |
| `guided_finish` | Ends the flow and marks the profile as optimized. |

**Job applications**

| Tool | What it does |
|---|---|
| `list_applications`, `get_application` | Lists applications, or reads one, including jobs saved with the browser extension. |
| `create_application`, `update_application` | Adds or edits a job, including its status (for example `APPLIED`). |
| `delete_application` | Deletes an application. Needs `confirm: true`. |
| `get_match_rate`, `explain_match_rate` | Scores how well the profile fits the job and explains the gaps. |
| `generate_tailored_cv`, `save_tailored_cv` | Tailors the CV to the job, or saves your edits to it. |
| `generate_cover_letter`, `save_cover_letter` | Writes the cover letter, or saves your edits to it. |
| `get_job_status` | Checks on a long-running AI task. |
| `ask_user` | Asks you one decision as a form (e.g. "Optimize your profile now?"). Only listed when the client supports forms. |

**Export**

| Tool | What it does |
|---|---|
| `export_cv` | Exports the profile CV, or an application's tailored CV, as a PDF in the template chosen in the app. Run locally (`npx`), it saves the file to `~/Downloads` (or `outPath`) using your installed Chrome or Edge. On the hosted server, or without either browser, it returns a 15-minute link that opens the CV with a Download PDF button. |

Some things stay in the web app: DOCX export, arranging the CV visually and account settings.

## License

MIT
