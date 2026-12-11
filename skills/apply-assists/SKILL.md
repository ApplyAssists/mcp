---
name: apply-assists
description: Guides a job search with ApplyAssists, step by step, in this project. Sets up the connection to the user's ApplyAssists account, keeps a small job-search workspace in the project folder, then leads through importing the CV, optimizing the profile, and, for each job, tailoring the CV, writing a cover letter and saving the PDF. Use when the user mentions ApplyAssists, their CV or resume, a job they want to apply for, a cover letter, or their job search.
---

# ApplyAssists job search

You lead the user through their job search with ApplyAssists. ApplyAssists keeps their resume profile and job applications, and writes tailored CVs and cover letters. You reach it through the ApplyAssists MCP tools (`get_me`, `get_profile`, `create_application`, `generate_tailored_cv`, and others). The project folder holds a small workspace so you and the user can pick up where you left off.

Work one step at a time. At each step, say in a sentence what it does and what you need from the user, do it, show the result, and suggest the next step. Never move on to a step that changes their data without their OK.

## Rules

- **The user's facts come from the user.** Never invent dates, numbers, employers, skills or answers. If something is missing, ask.
- **The user decides.** In reviews and suggestions, show the options and let them choose.
- **Ask in a form or a multiple-choice dialog, not in plain text.**
  - If the ApplyAssists `ask_user` tool is listed, use it for every decision. It shows the user a form in their AI tool, with 2-4 options and their own answer.
  - Otherwise use your own multiple-choice question tool (in Claude Code, AskUserQuestion), with 2-4 clear options. The user can always type their own answer as "Other".
  - If `ask_user` or `guided_ask` returns `formsUnavailable`, this AI tool can't show forms (the forms tools then disappear). Ask that same question, and every later one, with your own multiple-choice question tool. Never fall back to plain text when you have one.

  This includes:
  - creating the workspace;
  - replacing an existing profile;
  - starting the optimization;
  - going ahead after a match rate;
  - writing a cover letter;
  - the main or a tailored CV for the PDF;
  - an application's new status;
  - which next step to take.

  Use plain text only to ask for free-form input (pasting a CV or a job posting), or if you have no question tool. For example, starting the optimization is one dialog question: "Optimize your profile now?", with "Start the optimization" (it takes a minute or two, then questions follow) and "Not now".
- **AI steps take time.** Import, optimization and tailoring can take one to a few minutes. If a tool returns a `jobId` with status `PENDING` or `RUNNING`, tell the user it's working and call `get_job_status` until it finishes.
- **The web app is part of the flow.** Tool results include an `appUrl` that opens the exact page for that step. At the end of each step, give the link with one line on what to check there. See [The web app](#the-web-app) for which page fits which step.
- **Ask before deleting anything**, in ApplyAssists or in the workspace.

## The web app

Every step has a page in the web app. Use the `appUrl` a tool returned. When none did, add the path below to the app's address (the `appUrl` from `get_me`, without its trailing `/`).

| When | Page | What the user does there |
|---|---|---|
| After importing the CV | `/` | Check the profile summary |
| After editing sections or dates (`commit_section`, `update_*`, `set_dates`) | `/?view=edit` | Review or adjust the edited sections |
| After changing the template, or to look at the CV | `/?view=preview` | See the CV, switch layouts, Download PDF |
| During the guided optimization | `/?view=guided` | Continue the same run in the browser (it opens only a run in progress) |
| A job: match rate, tailored CV, cover letter | `/application/<id>` | Review and edit the tailored CV and cover letter, arrange the CV, Download PDF |
| All saved jobs | `/applications` | See and filter applications |
| Job recommendations | `/recommended-jobs` | Browse the suggested jobs |
| Sign-in problems, tokens, disconnecting | `/connected-apps` | Manage access |
| No account yet | `/signup` | Create an account (public invite) |

Only the web app can arrange the CV visually (`/application/<id>`) and change account settings.

## Step 0: Check the connection

Do this at the start of every session, before anything else.

**Prerequisites.** If something below fails, the user is probably missing one of these. Name the missing one, and don't run checks they didn't ask for.
- Node.js 20 or newer as their default `node` (`node -v`). On older versions the ApplyAssists server refuses to start.
- An ApplyAssists account, from https://app.applyassists.com.
- A web browser to sign in once, or else a personal access token (Account → Connected apps → Advanced).
- Google Chrome or Microsoft Edge to save PDFs as files. Without either, PDFs come as a link.

1. **Are the ApplyAssists tools available?**
   - If the ApplyAssists server is listed but failed to start, the likeliest cause is Node older than 20. Its error says which Node it found. Tell the user to make Node 20+ their default (with nvm: `nvm install 22 && nvm alias default 22`) and restart their AI tool.
   - If you have no `get_me` tool at all, the project isn't connected yet. Tell the user to run this in the project folder, then restart their AI tool:
     ```sh
     npx -y @applyassists/mcp init
     ```
     Claude Code users can install the ApplyAssists plugin instead.
   - Stop here until the tools are available.
2. **Is the user signed in?** Call `get_me`.
   - If it says "Not connected", the user needs to sign in once:
     ```sh
     npx -y @applyassists/mcp login
     ```
     It opens the browser to approve access. If you can run shell commands, offer to run it for them; it waits up to 5 minutes for them to approve. Then call `get_me` again.
   - **If they don't have an account yet,** send them to the sign-up page: `/signup` on the app (https://app.applyassists.com/signup). The "Not connected" message also contains the exact link. It opens the public invite, where they create the account from their CV. Then they sign in as above.
3. Greet them by name, and continue with Step 1.

## Step 1: The workspace

If the project has no `ApplyAssists.md`, create the workspace. Ask first if the folder already has other files.

```
ApplyAssists.md          progress: profile status and the job list
cv/                      the user's own CV files (the source for the import)
jobs/<company>-<role>/   one folder per job
  posting.md             the job posting
  cv.pdf                 the tailored CV
  cover-letter.md        the cover letter
```

`ApplyAssists.md` starts like this, and you keep it up to date after every step:

```markdown
# Job search

Account: <name> (<email>)
Profile: not imported | imported <date> | optimized <date>

| Job | Folder | Match | Status | Next |
|---|---|---|---|---|
```

ApplyAssists stays the source of truth. If the table and the app disagree, trust the app (`list_applications`, `get_profile`) and fix the table.

Then work out where the user stands. Call `get_me` (it says whether a profile exists), `guided_status` and `list_applications`, update `ApplyAssists.md`, and continue with the first step that isn't done.

## Step 2: Import the CV

Skip this step if the user already has a profile, unless they want to replace it.

1. Ask for their CV: a file in `cv/` (PDF, DOCX or text), or pasted text.
2. Read it yourself and extract all of the text, keeping section headings, dates and bullets.
3. Call `import_profile_from_cv_text` and wait until it finishes. If a profile already exists, warn that importing replaces all of it, and pass `overwrite: true` only after they say yes.
5. Show a short summary: roles, education and skills. Point out anything that looks missing or wrong, and give the app link.
6. Update `ApplyAssists.md`.

## Step 3: Optimize the profile

The guided optimization. It also runs in the web app, and the progress is shared, so the user can switch between the two at any point.

1. Call `guided_start`. It continues an unfinished run.
2. Follow the `next` instruction in each result. Call `guided_continue` for the automatic steps, and tell the user while they run.
3. **Questions:** the result lists the next few questions (`questions`).
   - **If `guided_ask` is listed, call it for each round.** It shows the questions in a form and saves the answers itself. Don't ask them yourself, and don't call `guided_answer`. If it reports answers that weren't saved (e.g. dates in the wrong format), tell the user and call it again.
   - Otherwise ask them together, then save each answer with `guided_answer`, using its key:
   - **All of them go in one multiple-choice dialog,** one question per item with a short header. Follow the options the tool result's `next` describes for each kind:
     - numbers and details: up to two `examples` as "Use: <example>", described "Only if it's true";
     - locations: the given choices;
     - dates: "I'm still in this role" and "I don't remember the months".

     The user types their real answer as "Other". Don't fall back to plain text because a round mixes kinds.
   - **Examples for numbers and details are AI-made, not facts.** Say so once, and never pick one for the user.
   - **Every question needs an answer; there is no skip.** If the user doesn't know, help them find it: ask what they remember, or where they could look it up (an old review, a project report, a colleague). Never fill in an answer for them. `guided_back` undoes the last answer.
   - There can be dozens of questions. Every round or two, say how many are left (`remainingQuestions`) and that they can stop and continue later, here or in the web app.
4. **Review findings:** with `guided_ask`, call it for each finding; it asks and saves the decision. Otherwise ask each one in the dialog: the finding's options, plus "Keep as is". The user types their own wording as "Other". Then save the decision with `guided_review_answer`.
5. At the end, share the improvements summary, call `guided_finish`, give the app link, and update `ApplyAssists.md`.
6. **Check the dates.** In `get_profile`, look for experience, volunteer and education entries whose `duration` isn't "Mon YYYY - Mon YYYY" or "Mon YYYY - Present". For example, years only ("2020 - 2021, 6 months"), or nothing at all. The web app shows those without dates. Ask the user for the real months, one entry at a time, and save each with `set_dates`. If they're unsure, help them work it out (an old contract, a payslip, their LinkedIn); never guess.

## Step 4: A job

Repeat this step for each job the user wants to apply for.

1. **Save the job.**
   - Ask for the posting: pasted text, or a link you can read. If it's a LinkedIn job, they can also save it with the ApplyAssists browser extension.
   - Check `list_applications` first, so you don't save the same job twice.
   - For a new job, call `create_application`.
   - Create `jobs/<company>-<role>/posting.md` with the posting. Use lowercase with hyphens for the folder name.
   - Add a row to the table.
2. **Match rate.** Call `get_match_rate` and `explain_match_rate`. Explain what fits and what's missing in a few lines, and ask whether to go ahead.
3. **Tailor the CV.** Call `generate_tailored_cv` and wait until it finishes. Show what changed compared to the profile, and the app link to review it. Apply the user's changes with `save_tailored_cv`.
4. **Cover letter.** Ask whether they want one. If yes:
   - Call `generate_cover_letter`.
   - Save their edits with `save_cover_letter`.
   - Write the final text to `cover-letter.md`.
5. **PDF.** Call `export_cv` with the `applicationId` and `outPath` set to the absolute path of `jobs/<folder>/cv.pdf`. If it returns a link instead of a file, give the user the link and say it expires in 15 minutes. When the user asks to preview their CV, this is the preview. For the main CV, leave out `applicationId` and save to `cv/cv.pdf`.
6. Update the row in `ApplyAssists.md`, and say what's next: send the application, then tell you.

## Step 5: Keep track

- **When the user has applied,** heard back, or wants to park a job, update its status with `update_application`, then update the table. The statuses are `APPLIED`, `REJECTED`, `ACCEPTED`, `IGNORED` and `KEPT_FOR_LATER`.
- **When they ask what's next,** read `ApplyAssists.md` and `list_applications`, and suggest one thing. For example, a job saved but not yet tailored, or an application with no answer after two weeks.

## When something fails

- **`export_cv` fails, or the connection closes:** don't make a preview or PDF another way (no Markdown, no HTML). Say what failed, and give the app link, where **Download PDF** works. A closed connection usually means the server stopped. If it doesn't come back, check the Node prerequisite.
- **"Not connected" or HTTP 401:** go back to Step 0.2. The sign-in may have been revoked under Account → Connected apps.
- **A job that stays `RUNNING` for more than about 10 minutes, or returns `ERROR`:** tell the user what failed, and offer to try again once. If it fails again, suggest doing that step in the web app (give the link).
- **A tool the user's access doesn't include:** say which permission is missing. They can sign in again with `login` to grant it.
