# Obsession

A Claude Code plugin for tracking work sessions, daily progress, and standup notes in an Obsidian vault. Uses the Obsidian CLI (1.12+) for vault operations with fallback to file tools when CLI is unavailable.

## Installation

1. Add the marketplace:

```
/plugin marketplace add cbonitz8/obsession
```

2. Install the plugin:

```
/plugin install obsession@obsession
```

3. Add vault configuration to your project's `CLAUDE.md`:

```markdown
## Obsidian Vault Integration

- **Vault name:** My Vault
- **Vault path:** /path/to/your/vault
```

4. Create [templates](#templates) in your vault's `Templates/` folder.

## What It Does

- **Session logs** — per-project work session tracking with changed files, open issues, and plan references
- **Daily logs** — cross-project daily summaries with links to session logs and open threads
- **Standups** — shared daily standup notes with per-author sections
- **Project overviews** — what each project is, plus a dated, append-only History (no current-state claims; agents check the real system)
- **Design specs** — plan tracking with status lifecycle (active / completed / superseded)
- **Vault index** — auto-maintained catalog of all vault files for fast LLM orientation
- **Lint** — read-only vault health audit that flags issues and asks before fixing
- **Wrap-up checklists** — end-of-session verification to prevent stale documentation

The skill activates automatically when you:

- Start a new conversation (reads recent context)
- Ask to update logs, create session entries, or generate standup notes
- Wrap up a work session
- Ask to lint the vault or rebuild the index

You can also invoke it directly:

```
/obsession
```

## Requirements

- **Obsidian 1.12+** with CLI support (or fallback mode using direct file operations)
- **Claude Code** with plugin support

### CLI compatibility

The skill auto-detects the Obsidian CLI binary:

| Platform | Default path |
|----------|-------------|
| macOS | `/Applications/Obsidian.app/Contents/MacOS/obsidian` |
| Windows | `%LOCALAPPDATA%\Obsidian\Obsidian.exe` |
| Linux | `obsidian` on PATH, `/usr/bin/obsidian`, `/snap/bin/obsidian` |

If the CLI is unavailable, the skill falls back to direct file operations (Read/Write/Edit/Glob/Grep).

## Vault Structure

```
<vault>/
  <project>/
    Project Overviews/
      <Project Name> Overview.md
    Session Logs/
      <description>.md
    Design Specs/
      <plan-name>.md
  Daily Logs/
    <description>.md
  Standups/
    YYYY-MM-DD.md
  Index/
    index.md
  Resources/
    <Component Name>.md
  Templates/
  Weekly Updates/
    YYYY-MM-DD.md
  _CHECKPOINTS.md
```

- Projects are **top-level folders**
- Daily Logs and Standups are **top-level** (not per-project)
- Session Logs and Design Specs live **under their project folder**

## Templates

The skill uses Obsidian templates for creating new files. Create these in your vault's `Templates/` folder:

- **Session Log** — frontmatter: project, date, type, author, status; body sections `## Summary`, `## Changes`, `## Open Issues`, `## Changed Files`, `## Resume pointer`, `## Session Notes`
- **Daily Log** — frontmatter: date, type, author, projects
- **Design Spec** — frontmatter: project, type, status, date, author
- **Standup** — frontmatter: date, type
- **Project Overview** — frontmatter: project, status, type
- **Component Doc** — frontmatter: type, name

See [SCHEMAS.md](skills/obsession/SCHEMAS.md) for complete frontmatter schemas and [REFERENCE.md](skills/obsession/REFERENCE.md) for naming conventions.

## Optional: Sync Plugin Fields

If you use a sync plugin (e.g., Snobby for ServiceNow sync), the skill manages `sn_`-prefixed frontmatter fields for sync state tracking. These fields are optional — the skill works without them, but if present, it handles them correctly:

- `sn_sys_id` — remote record identifier
- `sn_category` — maps to remote document category
- `sn_project` — maps to remote project field
- `sn_tags` — comma-separated tags
- `sn_synced` — sync status flag

## Example Workflows

**Starting work:**
> "Let's work on Project X"
>
> Skill reads the checkpoint registry and your own latest daily log, finds the project by search (not the vault index), reads its overview, checks state claims against the real system, and reports current state.

**Wrapping up:**
> "Let's wrap up"
>
> Skill runs the wrap-up checklist: adds dated History entries to overviews, finalizes session log, creates daily log with verified state, updates standup notes, and incrementally updates the vault index.

**Linting:**
> "Lint the vault"
>
> Skill audits for stale index entries, orphan pages, unclosed sessions/plans, missing frontmatter, and broken wikilinks. Reports findings and asks which to fix.

**Rebuilding the index:**
> "Rebuild the index"
>
> Skill scans the entire vault and regenerates `Index/index.md` from scratch.

## Checkpoint / Resume

The `checkpoint` skill bridges the **work → `/clear` → resume** loop without losing the thread.
Every checkpoint is addressed by a short **4-char id** and registered in a vault-wide
`_CHECKPOINTS.md` index, with its own durable pointer file — so resume lands on the *exact* thread,
even when several projects (or several threads in one project) are in flight at once.

**Checkpointing:**
> "Checkpoint so I can /clear"
>
> Skill captures live git/update-set state, writes a per-id Resume pointer + index row, and hands
> back an id — e.g. *"Checkpoint `k7f3` saved. Resume with `/checkpoint-resume k7f3`."*

**Resuming:**
> `/checkpoint-resume k7f3`
>
> Skill reads the `_CHECKPOINTS.md` registry, loads that id's pointer, reconciles the fingerprint
> against live state, and continues. Bare `/checkpoint-resume` (no id) lists the open checkpoints
> and asks which — it never guesses by file mtime.
>
> A checkpoint is `live` (parked, waiting to be resumed) or `in-progress` (a session resumed it).
> When the work is finished or dropped, its row and pointer file are deleted, so the registry only
> ever lists open threads.

**State vs. narrative.** A checkpoint writes two different things to two different places, because
they age differently. *State* — the current update set, branch, NEXT action, frontier — goes only in
the per-id pointer and the registry, where resume consumes it; it can be wrong within the hour, so
it is never copied anywhere a reader might trust it later. *Narrative* — what actually landed in
this segment — is appended to the session log as a dated `## Checkpoints` block, and stays true
forever.

That block is what lets a thread survive three `/clear`s and still get written up honestly: the
agent doing the wrap-up remembers only the last segment, but the blocks hold the rest. Wrap-up then
**curates** them — consolidating the blocks into Summary and Changes and deleting the section, so a
finished log reads as one session's story rather than a pile of deltas.

## Weekly Update

The `weekly-update` skill rolls a week of standups and session logs into the four-section update a
manager reads: **wins — in prod / follow up / still moving / note worthy**.

> `/weekly-update focus: vendor services`
>
> Skill reads the week's standups, every session and daily log dated in the window, and last week's
> update; verifies every production claim against the session log it came from; then prints the
> update plus a **cut list** of what it left out and why, and writes the note to
> `Weekly Updates/YYYY-MM-DD.md`.

The window is the seven days ending on the requested day, defaulting to the most recent Tuesday.
`focus:` is what leadership is leaning on right now — it gates the *still moving* section only, and
is asked once if omitted. It is deliberately never stored, since those priorities drift.

The admission rule is the whole skill: **a line exists only if someone outside the team can now do
something they couldn't, or is no longer affected by something they were.** Status, internal chores,
and effort metrics don't earn lines.

## Development

The `checkpoint` skill's registry and pointer writes go through `skills/checkpoint/scripts/registry.mjs`
(Node built-ins only) — `mint`, `upsert`, `claim`, `remove`, `get` against `<vault>/_CHECKPOINTS.md`
and each `_RESUME-<id>.md`. Row and pointer change together under one lock file, and a write based
on a stale read is refused, so concurrent sessions can't lose a row, overwrite each other's
pointer, or both claim one id. Its
schemas live in `skills/checkpoint/SCHEMA.md`. Run the tests with `node --test tests/`.
