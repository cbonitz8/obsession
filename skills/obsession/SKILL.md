---
name: obsession
description: Use when starting a work session (to load recent project context), wrapping one up, or when the user asks to write session or standup notes, lint the vault, or rebuild the index.
---

# Obsession

Track work sessions, daily progress, and standup notes in an Obsidian vault.

## Select the vault before setup

Use the explicitly selected vault or the project's configured vault. If ambiguous, ask before
reading settings or writing notes. Never choose a vault by checkpoint id alone.

For the personal vault with `caleb/Projects/Vault System/Design Specs/session-logs-and-checkpoints.md`,
read that contract instead of applying the work-vault setup below. Use plain Markdown under
`caleb/Projects/<Project>/`, matching sibling frontmatter. Read the overview and latest session
log (exclude `_RESUME-*`); the registry and per-id pointer outrank the log's handoff. Use
`checkpoint` and `checkpoint-resume` for thread operations. At wrap-up consolidate checkpoint
deltas, record decisions, open issues and NEXT, and settle only ids this session owns. Skip
Snobby, `sn_*` fields, templates, daily logs, standup, index and lint. Return here; the remaining
instructions apply to the work vault.

Reference files, loaded on demand:
- **[SCHEMAS.md](SCHEMAS.md)** — frontmatter schema per file type. Read before creating or editing frontmatter.
- **[REFERENCE.md](REFERENCE.md)** — vault structure, naming, tags, backlinks. Read when placing a file or wiring links.
- **[STANDUP.md](STANDUP.md)** — standup date, existence check, section ownership, headline+evidence format. Read at wrap-up step 4 or whenever writing a standup.
- **[INDEX.md](INDEX.md)** — index format, incremental update, full rebuild, vault lint. Read at wrap-up step 5, on "rebuild the index", or on "lint the vault".
- **[FALLBACK.md](FALLBACK.md)** — built-in-tool equivalents for every CLI command. Read only when the CLI is unavailable.

## CLI Configuration

Primary interface: the **Obsidian CLI** (bundled with Obsidian 1.12+).

- **CLI binary** by platform:
  - **macOS:** `/Applications/Obsidian.app/Contents/MacOS/obsidian`
  - **Windows:** `%LOCALAPPDATA%\Obsidian\Obsidian.exe`
  - **Linux:** `obsidian` on PATH, else `/usr/bin/obsidian`, `/snap/bin/obsidian`
  - None found: try bare `obsidian`
- **Vault name / path** — from CLAUDE.md → `Obsidian Vault Integration`

Every command takes `vault="<name>"`. CLI unavailable (Obsidian not running, binary not found)? Switch to [FALLBACK.md](FALLBACK.md).

### Author Detection

At session start, read the Snobby sync plugin's settings:

```bash
cat "<vault_path>/.obsidian/plugins/snobby/data.json"
```

Use the **first name** of `settings.userDisplayName` (split on space, index 0) as `<author>` everywhere — session logs, daily logs, standup sections (`"Caleb Bonitz"` → `Caleb`). Missing or empty: fall back to `$CLAUDE_AUTHOR`; neither: ask the user before creating authored content.

### CLI Command Reference

```bash
# Reading
obsidian vault="X" read path="<path>"
obsidian vault="X" property:read name="<prop>" path="<path>"
obsidian vault="X" properties path="<path>" format=yaml

# Creating files from templates
obsidian vault="X" create path="<path>" template="<Template Name>"
obsidian vault="X" property:set name="<prop>" value="<val>" path="<path>"
obsidian vault="X" property:set name="<prop>" value="<val>" type=list path="<path>"

# Appending / prepending content
obsidian vault="X" append path="<path>" content="<text>"
obsidian vault="X" prepend path="<path>" content="<text>"

# Finding files and content
obsidian vault="X" files folder="<folder>"
obsidian vault="X" search query="<text>" path="<folder>" format=json
obsidian vault="X" backlinks path="<path>"

# Task management
obsidian vault="X" tasks todo                          # all incomplete tasks
obsidian vault="X" tasks todo path="<file>"            # one file; path= rejects a folder
obsidian vault="X" tasks todo verbose                  # grouped by file with line numbers
obsidian vault="X" task done path="<path>" line=<n>    # check off a task

# Moving / deleting
obsidian vault="X" move path="<old>" to="<new>"
obsidian vault="X" delete path="<path>"
```

**Notes:**
- Quote values with spaces: `value="My Project"`
- `\n` for newlines in `content=`
- `file=` resolves by name (like wikilinks); `path=` is the exact relative path
- **Mid-file edits** need Read + Edit (the CLI has no edit/replace command)

## The create recipe

`create template=` copies **all** the template's frontmatter, including its sync identifiers (`sn_sys_id`, `sn_category: template`). Left as-is, the new file collides with the template's remote record and syncs into the wrong folder. So **immediately after every `create template=`**, reset the three sync fields:

```bash
obsidian vault="X" property:set name="sn_sys_id" value="" path="<path>"
obsidian vault="X" property:set name="sn_synced" value="false" path="<path>"
obsidian vault="X" property:set name="sn_category" value="<category>" path="<path>"
```

Then set the type's dynamic properties (`project`, `author`, `sn_project`, …) per [SCHEMAS.md](SCHEMAS.md). **"Run the create recipe with `sn_category=<x>`"** below means these three resets plus those properties. Without a sync plugin the resets are harmless no-ops — still run them.

**Templates** (in `Templates/`): Session Log, Daily Log, Design Spec, Standup, Project Overview, Component Doc. There is no Index or Weekly Update template; those are written with Write ([INDEX.md](INDEX.md), `weekly-update` skill). `{{date}}` resolves on `create`.

## Starting a Session

**Checklist — run at session start:**

- [ ] **Read `<vault-root>/_CHECKPOINTS.md`.** A row for the thread you're continuing is the authoritative handoff: resume through `/checkpoint-resume <id>`. A row's `status: in-progress` only means a session once resumed it, not that anyone is working on it now; check `checkpoint_at` before treating it as live.

- [ ] **Read your own most recent daily log.** Daily Logs holds every teammate's logs, and many filenames carry no date, so "newest file" is not "your newest log". Take the files whose `author:` is you, matched case-insensitively (`Caleb` and `caleb` are the same author), and pick the latest `date:` property. Never orient from a teammate's log.

- [ ] **Find the project by searching, not from the index.** Do not read `Index/index.md` at session start: it is a large catalog (over 100 KB) and costs more than it tells you. Search for the project, table or artifact name instead, and read what hits:
  ```bash
  obsidian vault="X" search query="<project, table or artifact name>" format=json
  ```
  Read the index only when you need the full catalog: which projects exist at all, or prior recon before writing a spec.

- [ ] **Read the latest session log's Resume pointer** for each project you're continuing — the last session's handoff (update set/branch, what landed, NEXT action, frontier). Read it before exploring code and verify its claims against real state. If `<vault-root>/_CHECKPOINTS.md` has a row for this thread, **that row and its per-id pointer are authoritative** (the log's copy can lag by hours): resume through `/checkpoint-resume <id>` instead.
  ```bash
  obsidian vault="X" files folder="<project>/Session Logs"
  obsidian vault="X" read path="<project>/Session Logs/<most recent>.md"
  ```

- [ ] **Never take current state from a note.** Every state claim in the vault — prod or dev, promoted or not, version, test count, active update set — in the index, an overview, a daily log or a Resume pointer is a record of what was true when it was written, and can be months stale. Before acting on one, check the system itself: committed update sets on prod (`sys_remote_update_set`), the record on the instance, or `git log` for a repo. When a note and the system disagree, the system wins; say so in your session log.

- [ ] **Read the project overview** for each project you'll touch:
  ```bash
  obsidian vault="X" read path="<project>/Project Overviews/<Project Name> Overview.md"
  ```

- [ ] **Verify claims.** Cross-check the daily log's Open Threads and the overview's History against actual code/instance state — a prior session may have finished work without recording it. When the system shows something the overview doesn't, add a dated History entry ([SCHEMAS.md](SCHEMAS.md) → Project Overview) **before** reporting status; never rewrite an older entry.

- [ ] **Scan stale checkboxes** across active project files; check off what's done and close finished plans:
  ```bash
  obsidian vault="X" tasks todo verbose
  obsidian vault="X" task done path="<path>" line=<n>
  obsidian vault="X" property:set name="status" value="completed" path="<path>"
  ```

- [ ] **If a new day, create today's session log** ([SCHEMAS.md](SCHEMAS.md) → Session Log):
  ```bash
  obsidian vault="X" create path="<project>/Session Logs/<description>.md" template="Session Log"
  # run the create recipe with sn_category=session_log, then:
  obsidian vault="X" property:set name="date" value="<YYYY-MM-DD>" path="<...>.md"
  obsidian vault="X" property:set name="status" value="in-progress" path="<...>.md"
  obsidian vault="X" property:set name="project" value="<Project Name>" path="<...>.md"
  obsidian vault="X" property:set name="author" value="<author>" path="<...>.md"
  obsidian vault="X" property:set name="sn_project" value="<project_value>" path="<...>.md"
  ```

## During a Session

**Plans:** one checkbox (`- [ ]`) per discrete step. Check each off **immediately** after doing it, not at wrap-up:
```bash
obsidian vault="X" task done path="<project>/Design Specs/<plan>.md" line=<n>
```
All steps done → `property:set name="status" value="completed"`. `#post-deploy` tasks stay open until confirmed on the target instance.

**Session logs:** keep an **Open Issues** section of checkboxes for work identified but not finished. Check items off as they resolve, including old ones from earlier sessions.

**Writing to session logs.** Templates ship placeholder headers (`## Summary`, `## Changes`, …). Fill a placeholder **in place with Read + Edit** (replace `## Summary\n` with the header plus content). Use the CLI's `append` only for sections not in the template — appending an existing header duplicates it:
```bash
obsidian vault="X" append path="<session>.md" content="## <new heading>\n\n<content>"
```
`## Checkpoints` is the one such section this plugin writes itself: the `checkpoint` skill appends a dated block per segment, and wrap-up step 2 consolidates them away.

**Filing synthesis.** Reusable analysis (cross-project comparisons, architectural decisions, research) belongs in the vault, not just chat: a Design Spec (`type: plan`) if project-specific, a Resource (`type: component`) if cross-project. Ask first: "This analysis seems worth keeping — want me to save it to the vault?"

**Recording in the overview.** After finishing a feature or phase, add one dated History entry immediately (Read + Edit), not at wrap-up: what happened, in past tense, naming the update set, PR or commit that proves it. Never rewrite an existing entry, and never write current state. Overviews hold what/how/ecosystem only; field tables, API lists and implementation detail go in the technical reference doc ([SCHEMAS.md](SCHEMAS.md) → Project Overview).

## Wrapping Up

**Run at session end, in order.** The daily log (3) and standup (4) roll up from the session log curated in step 2; run early, they read unvetted state.

### 1. Verify completed work
- [ ] Re-read every overview you touched this session
- [ ] Each overview you touched has a dated History entry for what landed, in past tense, naming its proof (update set, PR, commit) — what was accomplished, not what was planned
- [ ] Check off stale checkboxes across active projects (`tasks todo verbose`); set plan `status: completed` when all steps are done
- [ ] Catch undated present-tense state you wrote this session ("needs testing", "in progress", "not promoted") and rewrite it as a dated past-tense entry
- [ ] **Feature logs current?** If snkit is installed and this session changed ticket status, confirm each change reached the feature's `_<feature-slug>.md` log via `worklog` (per snkit's `sn-board` skill); then run snkit's `scripts/snobby-sync.sh` once. Skip silently if snkit isn't installed.

### 2. Session log — **curate, don't compose**

If the session checkpointed, the log has a `## Checkpoints` section: one dated block per segment, written while fresh. After three `/clear`s the agent writing this log remembers only the last segment, so Summary and Changes are **consolidated from the blocks**, not recalled.

- [ ] **Consolidate `## Checkpoints` into Summary and Changes, then delete the section.** Group by outcome, not by checkpoint — three blocks about one feature become one Summary line. Unfinished items fold into Open Issues.
- [ ] **Mandatory; not done until `## Checkpoints` is gone.** Skipped, the log is a pile of dated deltas under an empty Summary — worse than composing from memory, because it *looks* written. Done means: Summary reads as one session's story, every block's content is accounted for, and the section no longer exists.
- [ ] No `## Checkpoints` section? Compose Summary and Changes directly from the session's work.
- [ ] Fill each placeholder — Summary, Changes, Open Issues, Changed Files, **Resume pointer** — in place with Read + Edit (see *Writing to session logs*).
- [ ] **The Resume pointer is the handoff.** Machine-crisp, so a fresh session with zero memory can continue: current update set/branch/working state, what landed and where, the single NEXT action, the frontier, pending verification (human test, review, deploy). Verify each line against real state, not hope (same discipline as the `checkpoint` skill). It is a **convenience copy**: if the thread was checkpointed, `_CHECKPOINTS.md` and the per-id pointer win any disagreement.
- [ ] **Settle only checkpoint ids this session owns.** Reading a pointer does not claim it. Each owned id ends `live` (re-checkpointed via `checkpoint`) or removed. Remove only on evidence it is finished (NEXT done and verified against live state; only human acts left, tracked in Open Issues) or that the user dropped it: ask, then delete its `_CHECKPOINTS.md` row and `_RESUME-<id>.md` (`checkpoint` skill → *Finishing a thread*). A parked thread is normal and stays `live`.
- [ ] Set status complete: `obsidian vault="X" property:set name="status" value="complete" path="<session>"`

### 3. Daily log

Runs **after** step 2. Roll up from the curated Summary, never from raw `## Checkpoints` blocks — those are unvetted in-flight deltas, and other projects read the daily log for status.

- [ ] Create from template ([SCHEMAS.md](SCHEMAS.md) → Daily Log):
  ```bash
  obsidian vault="X" create path="Daily Logs/<YYYY-MM-DD> - <brief description>.md" template="Daily Log"
  # run the create recipe with sn_category=daily_log, then:
  obsidian vault="X" property:set name="author" value="<author>" path="Daily Logs/<name>.md"
  obsidian vault="X" property:set name="projects" value="Project1,Project2" type=list path="Daily Logs/<name>.md"
  ```
- [ ] Add session links and **freshly verified** per-project state (not copied from a prior daily log):
  ```bash
  obsidian vault="X" append path="Daily Logs/<name>.md" content="## Sessions\n\n- [[<project>/Session Logs/<session>|description]]\n\n## Projects Active\n\n### [[<project>/Project Overviews/<Name> Overview|Project Name]]\n<verified current state>\n\n## Open Threads / Next Steps\n\n- <what the next session picks up>"
  ```

### 4. Standup notes

- [ ] Write or extend your `### <author>` section per [STANDUP.md](STANDUP.md): compute the meeting date first, rule out an existing file (local → sync backend → ask), then add to your one section without touching anyone else's. Source headlines from step 2's curated Summary.

### 5. Update the vault index
- [ ] Follow **Incremental Update** in [INDEX.md](INDEX.md)

### 6. Archive handling
Archived is frontmatter, not a folder move (the sync plugin handles archive status if configured):
```bash
obsidian vault="X" property:set name="sn_tags" value="archived" path="<path>"
obsidian vault="X" property:set name="status" value="completed" path="<path>"
```

### 7. Post-session verification
- [ ] Backlinks in active files point to correct paths
- [ ] No overview you touched gained undated present-tense state or implementation detail
- [ ] All new/modified files have `sn_synced: false` (the plugin sets this on edit)

## Project Lifecycle

| Event | Action |
|-------|--------|
| New project | Create overview from template, run the create recipe, set `project` + `sn_project` (below) |
| New area | Same, but `type: area` — areas are ongoing, never "complete" |
| Project completes | `property:set status=complete` + `property:set sn_tags=complete` |
| New/modified component | Update `Resources/<name>.md` |

```bash
obsidian vault="X" create path="<project>/Project Overviews/<Project Name> Overview.md" template="Project Overview"
# run the create recipe with sn_category=project_overview, then:
obsidian vault="X" property:set name="project" value="<Project Name>" path="<...> Overview.md"
obsidian vault="X" property:set name="sn_project" value="<project_value>" path="<...> Overview.md"
```

## Vault Index and Lint

`Index/index.md` is a flat catalog of every significant file with a one-line summary. Format, incremental update (wrap-up step 5), full rebuild ("rebuild the index") and read-only lint ("lint the vault") live in [INDEX.md](INDEX.md).
