# Vault Index and Lint

Index format, incremental update, full rebuild, and the read-only vault lint. Uses the CLI conventions and the create recipe from [SKILL.md](SKILL.md).

## Vault Index

`Index/index.md` is a flat catalog of every significant file with a one-line summary — one read instead of scanning every folder.

### Format

Entries grouped by type, one line each: wikilink + summary + status. Active items sort before completed within a group; alphabetical within groups.

```markdown
## Active Projects
- [[Project/Project Overviews/Project Overview|Project Name]] — One-line description (status)

## Active Areas
- [[Area/Project Overviews/Area Overview|Area Name]] — One-line description

## Technical References
- [[Project/Design Specs/project-technical-reference|project-technical-reference]] — One-line scope

## Active Design Specs
- [[Project/Design Specs/plan-name|plan-name]] — One-line purpose (status)

## Resources
- [[Resources/Component Name|Component Name]] — One-line description

## Recent Session Logs
- [[Project/Session Logs/description|description]] — YYYY-MM-DD, author

## Recent Daily Logs
- [[Daily Logs/description|description]] — YYYY-MM-DD

## Completed Projects
- [[Project/Project Overviews/Project Overview|Project Name]] — Completed YYYY-MM-DD
```

- One line per entry, summaries concise, written from the file's current content (not copied from stale sources)
- Session and daily logs: only the last 2 weeks — drop older entries on update
- Completed/archived projects: one line each, no sub-entries for their specs/sessions

### Incremental Update (at wrap-up)

Touch only entries for files created or modified this session.

1. Read `Index/index.md`
2. For each file created this session: add an entry in the right group
3. For each file modified this session: update its summary/status if changed
4. Remove any session/daily log entry older than 2 weeks
5. Edit individual lines with find/replace — do **not** rewrite the whole file

### Full Rebuild

Run only when lint reports significant index drift, or on explicit request ("rebuild the index"). Regenerates the file from scratch.

1. List all project folders (`files folder=` per top-level project)
2. Read frontmatter from every overview, plan, and resource doc
3. List recent session and daily logs (last 2 weeks)
4. Generate the full index in the format above and write the complete file

**First-time creation:** `create path="Index/index.md" template="Index"` then the create recipe with `sn_category=index`; with no Index template, Write it with the full frontmatter from [SCHEMAS.md](SCHEMAS.md) → Index. Then run the rebuild to populate it.

## Lint

A read-only audit of vault health. Scans, reports, asks which to fix — changes nothing until approved.

**Trigger:** "lint the vault", "vault lint", "check vault health", or similar.

### Checks

| Check | What it flags |
|-------|--------------|
| **Missing index entries** | Files in the vault not listed in `Index/index.md` |
| **Stale index entries** | Index entries pointing to files that no longer exist |
| **Orphan pages** | Files with zero backlinks |
| **Undated overview state** | `## History` (or legacy `## Current Status`) lines with no date, or present-tense state claims ("not built", "in progress") |
| **Unmigrated overviews** | Overviews still headed `## Current Status` instead of `## History` |
| **Unclosed plans** | All tasks checked off but `status` still `active` |
| **Unclosed sessions** | `status: in-progress` on session logs from past days |
| **Uncurated checkpoints** | `status: complete` session logs still carrying a `## Checkpoints` section — wrap-up step 2 was skipped |
| **Missing frontmatter** | Required fields absent for the file's `type` |
| **Broken wikilinks** | Links to files that don't exist |
| **Missing required backlinks** | Daily logs without session links, sessions without plan links |

### Workflow

1. Run all checks, collecting issues into a grouped report
2. Print the report to the conversation:
   ```
   ## Vault Lint Report

   ### Missing Index Entries (3)
   - Project/Design Specs/new-plan.md
   - Resources/New Component.md
   - Project/Session Logs/recent session.md

   ### Unclosed Sessions (1)
   - Project/Session Logs/old session.md — status: in-progress, date: 2026-04-25

   ✅ No issues: orphan pages, broken wikilinks, missing frontmatter
   ```
3. Ask: "Want me to fix all, some, or none of these?"
4. Fix only what the user approves:
   - **Missing index entries** → add to index
   - **Stale index entries** → remove from index
   - **Unclosed sessions** → set `status: complete`
   - **Uncurated checkpoints** → report only, and offer to run wrap-up step 2 on that log; consolidating blocks into a Summary is a judgement call, not a frontmatter fix, and deleting the section without doing it destroys the only record of those segments
   - **Unclosed plans** → set `status: completed`
   - **Missing frontmatter** → add required fields with sensible defaults
   - **Undated overview state** → check the system, then add a dated History entry recording what is true; never rewrite the old line
   - **Unmigrated overviews** → rename the heading to `## History`; leave the content as it is
   - **Broken wikilinks / orphan pages / missing backlinks** → report only; the user decides intent

### What lint does NOT do
- Rewrite the index (that's Full Rebuild)
- Modify file content beyond frontmatter fixes
- Delete files
- Make any change without asking
