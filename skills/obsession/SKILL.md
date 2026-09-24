---
name: obsession
description: Use when starting a work session (to load recent project context), wrapping one up, or when the user asks to write session or standup notes, lint the vault, or rebuild the index.
---

# Obsession

Track work sessions, daily progress, and standup notes in an Obsidian vault.

Reference lives in five disclosed files, loaded on demand:
- **[SCHEMAS.md](SCHEMAS.md)** — frontmatter schema for every file type. Read before creating or editing a file's frontmatter.
- **[REFERENCE.md](REFERENCE.md)** — vault structure, naming conventions, tags, backlink rules. Read when placing a new file or wiring links.
- **[STANDUP.md](STANDUP.md)** — standup date arithmetic, the existence check, section ownership, and the headline+evidence format. Read at wrap-up step 4 or whenever writing a standup.
- **[INDEX.md](INDEX.md)** — vault index format, incremental update, full rebuild, and vault lint. Read at wrap-up step 5, on "rebuild the index", or on "lint the vault".
- **[FALLBACK.md](FALLBACK.md)** — built-in-tool equivalents for every CLI command. Read only when the CLI is unavailable.

## CLI Configuration

This skill uses the **Obsidian CLI** (bundled with Obsidian 1.12+) as its primary interface.

- **CLI binary** — detect by platform:
  - **macOS:** `/Applications/Obsidian.app/Contents/MacOS/obsidian`
  - **Windows:** `%LOCALAPPDATA%\Obsidian\Obsidian.exe`
  - **Linux:** `obsidian` on PATH, else `/usr/bin/obsidian`, `/snap/bin/obsidian`
  - If none found, try `obsidian` as a bare command
- **Vault name / path** — read from CLAUDE.md → `Obsidian Vault Integration`

All commands use `vault="<name>"` (e.g., `vault="My Vault"`). If the CLI is unavailable (Obsidian not running, binary not found), switch to [FALLBACK.md](FALLBACK.md).

### Author Detection

The current user's identity comes from the Snobby sync plugin. At session start, read:

```bash
cat "<vault_path>/.obsidian/plugins/snobby/data.json"
```

Extract `settings.userDisplayName` and use the **first name only** (split on space, index 0) as `<author>` everywhere — session logs, daily logs, standup sections. Example: `"Caleb Bonitz"` → `Caleb`. If snobby settings are missing or empty, fall back to `$CLAUDE_AUTHOR`; if neither exists, prompt the user for their name before creating authored content.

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
obsidian vault="X" tasks todo path="<folder>"          # scoped to folder
obsidian vault="X" tasks todo verbose                  # grouped by file with line numbers
obsidian vault="X" task done path="<path>" line=<n>    # check off a task

# Moving / deleting
obsidian vault="X" move path="<old>" to="<new>"
obsidian vault="X" delete path="<path>"
```

**Notes:**
- Quote values with spaces: `value="My Project"`
- Use `\n` for newlines in `content=` values
- `file=` resolves by name (like wikilinks); `path=` is exact relative path
- **Mid-file edits** need Read + Edit tools (the CLI has no edit/replace command)

## The create recipe

A file made with `create template=` inherits **all** of the template's frontmatter, including its sync identifiers (`sn_sys_id`, `sn_category: template`). Left as-is, the new file collides with the template's remote record and lands in the wrong folder on sync. So **immediately after every `create template=`**, reset the three sync fields:

```bash
obsidian vault="X" property:set name="sn_sys_id" value="" path="<path>"
obsidian vault="X" property:set name="sn_synced" value="false" path="<path>"
obsidian vault="X" property:set name="sn_category" value="<category>" path="<path>"
```

Then set the file's own dynamic properties (`project`, `author`, `sn_project`, …) per its schema in [SCHEMAS.md](SCHEMAS.md). Wherever a step below says **run the create recipe with `sn_category=<x>`**, it means these three resets plus the type's dynamic properties. If the vault has no sync plugin, the resets are harmless no-ops — still run them.

**Templates** live in `Templates/`: Session Log, Daily Log, Design Spec, Standup, Project Overview, Component Doc, Index. A template's `{{date}}` placeholder resolves automatically on `create`.

## Starting a Session

**Checklist — run at session start:**

- [ ] **Read the vault index** for a fast overview:
  ```bash
  obsidian vault="X" read path="Index/index.md"
  ```
  If it doesn't exist yet, skip — you'll create it at wrap-up.

- [ ] **Read the most recent daily log:**
  ```bash
  obsidian vault="X" files folder="Daily Logs"
  obsidian vault="X" read path="Daily Logs/<most recent>.md"
  ```

- [ ] **Read the latest session log's Resume pointer** for the project(s) you're continuing — it's the handoff from the last session (current update set/branch, what landed, the next action, frontier). Read it before exploring code, and verify its claims against real state before building on them. If `<vault-root>/_CHECKPOINTS.md` has a `live` row for this thread, **that row and its per-id pointer are authoritative** — the log's copy can lag them by hours; resume through `/checkpoint-resume <id>` instead of reading the log's pointer as current:
  ```bash
  obsidian vault="X" files folder="<project>/Session Logs"
  obsidian vault="X" read path="<project>/Session Logs/<most recent>.md"
  ```

- [ ] **Read the project overview** for each project you'll touch:
  ```bash
  obsidian vault="X" read path="<project>/Project Overviews/<Project Name> Overview.md"
  ```

- [ ] **Verify claims.** Cross-check the daily log's "Open Threads" and project status against the overview and actual code/instance state. Overviews and logs drift — a prior session may have finished work without updating the overview. Correct the overview (Read + Edit for mid-file changes) **before** reporting status to the user.

- [ ] **Scan stale checkboxes** across all active project files, then check off anything already done and close finished plans:
  ```bash
  obsidian vault="X" tasks todo verbose
  obsidian vault="X" task done path="<path>" line=<n>
  obsidian vault="X" property:set name="status" value="completed" path="<path>"
  ```

- [ ] **If a new day, create today's session log** (see [SCHEMAS.md](SCHEMAS.md) → Session Log):
  ```bash
  obsidian vault="X" create path="<project>/Session Logs/<description>.md" template="Session Log"
  # run the create recipe with sn_category=session_log, then:
  obsidian vault="X" property:set name="date" value="<YYYY-MM-DD>" path="<...>.md"
  obsidian vault="X" property:set name="status" value="in-progress" path="<...>.md"
  obsidian vault="X" property:set name="project" value="<Project Name>" path="<...>.md"
  obsidian vault="X" property:set name="author" value="<author>" path="<...>.md"
  obsidian vault="X" property:set name="sn_project" value="<Project Name>" path="<...>.md"
  ```

## During a Session

**Task tracking in plans:**
- Plans carry a checkbox (`- [ ]`) per discrete step
- Check off each step **immediately** after completing it — not at wrap-up:
  ```bash
  obsidian vault="X" task done path="<project>/Design Specs/<plan>.md" line=<n>
  ```
- When every step is done: `property:set name="status" value="completed"`
- `#post-deploy` tasks stay open until confirmed on the target instance

**Task tracking in session logs:**
- Keep an **Open Issues** section with checkboxes for work identified but not finished
- Check items off as they resolve, even across sessions — go back and close old ones

**Writing to session logs.** Templates ship placeholder headers (`## Summary`, `## Changes`, …). The CLI has no find/replace, so fill a placeholder **in place with the Read + Edit tools** — replace `## Summary\n` with the header plus its content. Reserve the CLI's `append` for genuinely new sections not in the template (appending an existing header would duplicate it):
```bash
# new sections only:
obsidian vault="X" append path="<session>.md" content="## <new heading>\n\n<content>"
```
`## Checkpoints` is the one such section this plugin writes on its own — the `checkpoint` skill appends a dated block there per segment, and wrap-up consolidates them away (see Wrapping Up → step 2).

**Filing valuable synthesis.** When a conversation produces reusable analysis — cross-project comparisons, architectural decisions, research findings — save it to the vault rather than let it die in chat. Use a Design Spec (`type: plan`) for project-specific analysis, a Resource (`type: component`) for cross-project knowledge. Ask first: "This analysis seems worth keeping — want me to save it to the vault?"

**Keeping the overview current.** After finishing a feature or phase, update the Status section immediately (Read + Edit) while context is fresh — don't defer to wrap-up. Status is a single scannable sentence. Keep overviews to what/how/ecosystem; field tables, API lists, and implementation detail go in the technical reference doc (see [SCHEMAS.md](SCHEMAS.md) → Project Overview).

## Wrapping Up

**Checklist — run at session end, in order.** Order matters: the daily log (3) and standup (4) roll up from the session log curated in step 2, so a step run early reads unvetted state.

### 1. Verify completed work
- [ ] Re-read every overview you touched this session
- [ ] Confirm status lines match what was actually accomplished, not what was planned
- [ ] Check off stale checkboxes across all active projects (`tasks todo verbose`); set plan `status: completed` when all steps are done
- [ ] Catch stale claims: "needs testing" when tests passed, "in progress" when done, phases listed as upcoming that are finished
- [ ] **Boarded features current?** If this session changed ticket status or gates for a feature
  that has a progress board (`<project>/Boards/<feature-slug>.html`) and the board wasn't
  refreshed in-turn, refresh it now per snkit's `sn-board` skill (skip silently if snkit isn't
  installed or the feature has no board)

### 2. Session log — **curate, don't compose**

If the session checkpointed, the log already carries a `## Checkpoints` section: one dated block per segment, holding what landed while it was still fresh. Those blocks are your source material, not scenery. After three `/clear`s the agent writing this log remembers only the last segment — the blocks are the only record of the rest, so Summary and Changes get **consolidated from them**, not recalled.

- [ ] **Consolidate `## Checkpoints` into Summary and Changes, then delete the section.** Group by outcome, not by checkpoint — three blocks describing one feature collapse into one Summary line. Anything still unfinished folds into Open Issues.
- [ ] **This step is mandatory, and it is not done until `## Checkpoints` is gone.** Skip it and the log degrades into a pile of dated deltas under an empty Summary — strictly worse than composing from memory, because it *looks* written. Done means: Summary reads as one session's story, every block's content is accounted for somewhere in the log, and the section no longer exists.
- [ ] Session never checkpointed (no `## Checkpoints` section)? Compose Summary and Changes directly from the session's work.
- [ ] Fill each placeholder section — Summary, Changes, Open Issues, Changed Files, **Resume pointer** — **in place with the Read + Edit tools** (the CLI has no find/replace; `append` would duplicate the existing headers). Replace `## Summary\n` with the header plus its content, and so on for each.
- [ ] **The Resume pointer is the handoff.** Fill it machine-crisp so a fresh session (after `/clear`, zero memory of this conversation) can continue without re-deriving: current update set/branch/working state, what landed and where, the single NEXT action, the frontier, and any pending verification (human test, review, deploy). Verify each line against real state — don't write what you hoped happened. (See the `checkpoint` skill for the same discipline as a standalone trigger.) It is a **convenience copy**: if the thread was checkpointed, `_CHECKPOINTS.md` and the per-id pointer are authoritative and win any disagreement.
- [ ] **Close a finished checkpoint thread — only on evidence.** If this session resumed or checkpointed an id and that thread's work has landed (its NEXT is done and verified against live state, nothing left pending but human acts tracked in Open Issues), flip its `_CHECKPOINTS.md` row and its `_RESUME-<id>.md` to `status: complete`. Never flip a row because the thread looks inactive, its pane closed, or time passed — a parked thread is normal and stays `live`. No evidence either way? Leave it `live`.
- [ ] Set status complete: `obsidian vault="X" property:set name="status" value="complete" path="<session>"`

### 3. Daily log

Runs **after** step 2's curation, never alongside it. Roll up from the curated Summary; never from raw `## Checkpoints` blocks, which are unverified in-flight deltas that step 1 has not vetted. The daily log is where a checkpoint's mid-session state would do the most damage — other projects read it for status.

- [ ] Create from template (see [SCHEMAS.md](SCHEMAS.md) → Daily Log):
  ```bash
  obsidian vault="X" create path="Daily Logs/<brief description>.md" template="Daily Log"
  # run the create recipe with sn_category=daily_log, then:
  obsidian vault="X" property:set name="author" value="<author>" path="Daily Logs/<name>.md"
  obsidian vault="X" property:set name="projects" value="Project1,Project2" type=list path="Daily Logs/<name>.md"
  ```
- [ ] Append session links and **freshly verified** per-project state (not copied from a prior daily log):
  ```bash
  obsidian vault="X" append path="Daily Logs/<name>.md" content="## Sessions\n\n- [[<project>/Session Logs/<session>|description]]\n\n## Projects Active\n\n### [[<project>/Project Overviews/<Name> Overview|Project Name]]\n<verified current state>\n\n## Open Threads / Next Steps\n\n- <what the next session picks up>"
  ```

### 4. Standup notes

- [ ] Write or extend your `### <author>` section per [STANDUP.md](STANDUP.md): compute the meeting date first, rule out an existing file (local → sync backend → ask), then add to your one section without touching anyone else's. Source headlines from step 2's curated Summary.

### 5. Update the vault index
- [ ] Follow the **Incremental Update** workflow in [INDEX.md](INDEX.md)

### 6. Archive handling
Archived status is frontmatter, not a folder move:
```bash
obsidian vault="X" property:set name="sn_tags" value="archived" path="<path>"
obsidian vault="X" property:set name="status" value="completed" path="<path>"
```
The sync plugin handles archive status if configured.

### 7. Post-session verification
- [ ] Backlinks in active files point to correct paths
- [ ] No overview holds stale status claims or implementation detail
- [ ] All new/modified files have `sn_synced: false` (the plugin sets this on edit)

## Project Lifecycle

| Event | Action |
|-------|--------|
| New project | Create overview from template, run the create recipe, then set `project` + `sn_project` (below) |
| New area | Same as a new project but set `type: area` — areas are ongoing, never "complete" |
| Project completes | `property:set status=complete` + `property:set sn_tags=complete` |
| New/modified component | Update `Resources/<name>.md` |

```bash
obsidian vault="X" create path="<project>/Project Overviews/<Project Name> Overview.md" template="Project Overview"
# run the create recipe with sn_category=project_overview, then:
obsidian vault="X" property:set name="project" value="<Project Name>" path="<...> Overview.md"
obsidian vault="X" property:set name="sn_project" value="<Project Name>" path="<...> Overview.md"
```

## Vault Index and Lint

`Index/index.md` is a flat catalog of every significant file with a one-line summary — a single-read overview of the vault. Its format, the incremental update (wrap-up step 5), the full rebuild ("rebuild the index"), and the read-only vault lint ("lint the vault") live in [INDEX.md](INDEX.md).
