# Frontmatter Schemas

Every file carries standardized YAML frontmatter; tooling and Dataview queries depend on it. Always include all required fields for the file's `type`.

## Sync fields (optional — only with a sync plugin like Snobby)

- `sn_sys_id` — remote record id; empty on a new file (the create recipe resets the template's value)
- `sn_category` — maps to remote document category (see Category reference)
- `sn_project` — the remote project field's stored **value**, not its display label (Snobby: the `u_project` choice value, e.g. `vendor_services`). Copy it from the project's overview note. A new project needs its choice added on the backend first; Snobby names the project folder from the choice label, so a value with no choice creates a stray folder named after the raw value.
- `sn_tags` — comma-separated tags (e.g., "archived", "complete")
- `sn_synced: false` — set on creation/edit; the sync plugin flips it to true after push

### Category reference

The `sn_category` values below are defaults; new ones may be added in ServiceNow at any time. To list the mapped categories, read the sync plugin's settings:

```bash
cat "<vault>/.obsidian/plugins/snobby/data.json" | grep -A 50 '"categories"'
```

`settings.folderMapping.categories` maps each SN value to a folder: a name string (`"session_log": "Session Logs"`) or a `{root, subfolders, topLevel}` object (`"daily_log": {"root": "Daily Logs", …}`). Use the SN value for `sn_category`. If a needed category isn't mapped, the plugin auto-derives the folder name from the value.

## Session Log

```yaml
---
project: "Project Name"         # required — must match overview's project name exactly
date: YYYY-MM-DD                # required
type: session                   # required — literal "session"
author: <author>                # required — first name, per SKILL.md → Author Detection
status: in-progress|complete    # required — set to "complete" at wrap-up
plan: "[[path/to/plan]]"        # optional — link to plan being executed
tags: []                        # optional — action tags (see REFERENCE.md → Tags)
records:                        # optional — instance records touched
  - table: table_name
    sys_id: abc123
    name: RecordName
    action: modified|created|deleted
sn_category: session_log
sn_project: "<project_value>"
sn_tags: ""
sn_synced: false
---
```

- Body sections: `## Summary`, `## Changes`, `## Open Issues`, `## Changed Files`, `## Resume pointer`, `## Session Notes`. Fill them in place (SKILL.md → Writing to session logs). Open Issues and Changed Files can be kept current during the session; Summary and Changes are written at wrap-up
- Tag post-deploy actions with `#post-deploy` immediately
- Set `status: complete` during wrap-up
- `## Checkpoints` is **transient** — not in the template, not in a finished log. The `checkpoint` skill appends a dated block per segment; wrap-up consolidates them into Summary/Changes and deletes the section. A `status: complete` log still carrying one means curation was skipped
- The **Resume pointer** is the post-`/clear` handoff: current update set/branch/working state, what landed and where, the single NEXT action, the frontier, pending verification

## Daily Log

```yaml
---
date: YYYY-MM-DD                # required
type: daily-log                 # required — literal "daily-log"
author: <author>                # required
projects:                       # required — list of projects touched
  - "Project Name"
sn_category: daily_log
sn_project: ""
sn_tags: ""
sn_synced: false
---
```

- **Sessions**: link to all session logs from the day
- **Projects Active**: heading per project linking to its overview, brief current state
- **Open Threads / Next Steps**: what the next session picks up
- A daily log is a **context compass** — for implementation detail, read the overview and code

## Design Spec (Plan)

```yaml
---
project: "Project Name"         # required
type: plan                      # required — literal "plan"
status: active|completed|superseded  # required
date: YYYY-MM-DD                # required — creation date
author: <author>                # required
qa: true                        # optional — set on QA testing guides/checklists
superseded_by: "[[link]]"       # required if status: superseded
sn_category: design_spec
sn_project: "<project_value>"
sn_tags: ""
sn_synced: false
---
```

- The overview links to the active plan; session logs reference plans via `plan:` frontmatter
- When complete: `status: completed`. When replaced: `status: superseded` + `superseded_by:` link
- **QA docs**: testing guides (not implementation tasks) set `qa: true` — this excludes their checkboxes from the dashboard's Open Tasks and Post-Deploy Actions queries

## Project Overview

```yaml
---
project: "Project Name"         # required — canonical name, used for matching
status: active                  # required — active|complete|on-hold
type: project                   # required — literal "project" or "area"
sn_category: project_overview
sn_project: "<project_value>"
sn_tags: ""
sn_synced: false
---
```

**`type: area`** — ongoing responsibilities with no end date (e.g., "Platform Maintenance"). Same folder structure as projects (overview + Session Logs/ + Design Specs/) but never "complete" — status stays `active`. Logs and standups reference areas exactly like projects.

**Overview content — what belongs:**
- **What it is** — what the project/area does, who uses it, what problem it solves
- **How it works** — high-level user-facing workflow (not implementation internals)
- **Ecosystem** — how it connects to other projects, with `[[wikilinks]]`
- **History** (`## History`) — dated, past-tense entries, newest at the top, one line each: `- YYYY-MM-DD: <what happened>, <proof>` (e.g. `- 2026-11-17: Tech Product Billing Updates 3 committed to prod.`). Add new entries at the top; never edit or delete an existing one.

**No current state in an overview.** Never write undated present-tense state ("not built", "in progress", "not promoted", "maintenance only"): it goes stale the day the work moves, and agents act on it. Current state is checked against the system — committed update sets on prod (`sys_remote_update_set`), the record on the instance, `git log` — never read from a note. Overviews not yet migrated still carry `## Current Status`: treat its paragraphs as history, true as of their stamps, and add new entries there in History form until the heading is renamed.

**Overview content — what does NOT belong:** field-level data-model tables, REST endpoint lists, business-rule firing orders, code snippets, build narrative beyond one line per History entry (that belongs in session logs), plans tables (plans are discoverable via backlinks and session logs).

**Technical detail** goes in a separate reference doc at `<project>/Design Specs/<project-name>-technical-reference.md` (`type: plan`, `status: active`), linked from the overview's Ecosystem section. Only create one for projects with substantial technical detail (data models, APIs, architecture).

## Standup

```yaml
---
date: YYYY-MM-DD                # required — the meeting day, NOT the work day
type: standup                   # required — literal "standup"
sn_category: standup
sn_project: ""
sn_tags: ""
sn_synced: false
---
```

- One file per **standup meeting day**, named by that date: `Standups/YYYY-MM-DD.md`
- Shared by all team members — each person adds their own `### <author>` section
- No `author` field in frontmatter (multiple authors per file)
- Dashboard links to the latest standup via dataview query

The date arithmetic and the per-author section rules live in [STANDUP.md](STANDUP.md).

## Component Doc

```yaml
---
type: component                 # required — literal "component"
name: "Component Name"          # required — display name
sn_category: reference
sn_project: ""
sn_tags: ""
sn_synced: false
---
```

## Weekly Update

```yaml
---
date: YYYY-MM-DD                # required — the window's end date
type: weekly-update             # required — literal "weekly-update"
author: <author>                # required
sn_category: weekly_update
sn_project: ""
sn_tags: ""
sn_synced: false
---
```

- One file per week: `Weekly Updates/YYYY-MM-DD.md`, written by the `weekly-update` skill
- No template — create it with Write, full frontmatter plus body

## Index

```yaml
---
type: index                     # required — literal "index"
sn_category: index
sn_project: ""
sn_tags: ""
sn_synced: false
---
```

- Single file: `Index/index.md`, auto-maintained by the LLM — not manually edited
- Format and update workflows live in [INDEX.md](INDEX.md)
