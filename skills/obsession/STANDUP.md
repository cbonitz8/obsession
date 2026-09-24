# Standup notes

The wrap-up step that writes standups (SKILL.md → Wrapping Up → step 4). Uses the CLI conventions and the create recipe from [SKILL.md](SKILL.md) and the Standup schema from [SCHEMAS.md](SCHEMAS.md).

**Compute the standup date FIRST, before any file operation.** The standup file is dated for the meeting day = the **next business day after the work being recapped**.

- `<work_day>` = `currentDate` from the environment (the day work happened — typically today)
- `<standup_date>` = next business day after `<work_day>`, skipping Saturday, Sunday, and known holidays:
  - Work Mon → standup Tue; work Fri → standup **Mon**; work pre-holiday → standup first business day after
- If unsure whether a date is a holiday, ask the user before creating the file
- Use the computed `<standup_date>` as `YYYY-MM-DD` in every command below

- [ ] **Rule out an existing standup before creating** — one file per day is shared by the whole team, so a duplicate is easy to make when your local vault is behind the server. Resolve in order:

  1. **Local check** — is the file already in the vault?
     ```bash
     # Also catches collision variants like "2026-04-22 (abc123).md"
     ls "<vault_path>/Standups/" | grep "<standup_date>"
     ```
     Found → skip creation, go to the per-author step.

  2. **Not local → query the sync backend directly (authoritative).** If the vault syncs to a backend an available MCP can query (e.g. a ServiceNow MCP fronting the sync plugin's table), query it for a standup dated `<standup_date>` — this settles existence without a manual sync round-trip. Connection details (instance, table, field names) live in your environment config (CLAUDE.md), not here.
     - **Exists on server** → a teammate made it and you haven't pulled it. Tell the user who and when (from updated-by / updated-on), ask them to **sync the plugin to pull it down**, then continue to the per-author step so the plugin's merge reconciles your section. **STOP until the user confirms the sync.**
     - **Not on server** → safe to create (below).

  3. **No queryable backend → manual gate.** Ask: *"No standup for `<standup_date>` found locally and I can't check the server. Please sync and confirm no one else created it, then I'll create it."* **STOP until confirmed.**

  Create only once existence is ruled out:
  ```bash
  obsidian vault="X" create path="Standups/<standup_date>.md" template="Standup"
  # run the create recipe with sn_category=standup, then:
  obsidian vault="X" property:set name="date" value="<standup_date>" path="Standups/<standup_date>.md"
  ```

- [ ] **Own exactly one `### <author>` section; preserve everyone else's.** Read the standup first. If your section exists, Read + Edit to **add** bullets — never replace content, never append a second heading like `### Alice (Evening)`:
  - **Done / prior days:** keep existing bullets; add a new day block only for work on days not yet listed
  - **Next:** keep all existing bullets, append new ones for work since your last update
  - **Blockers:** update only when status changed
  ```bash
  # Section does NOT exist yet — append it (see Section shape below for the full recipe):
  obsidian vault="X" append path="Standups/<standup_date>.md" content="### <author>\n\n**Done (<work_day>):**\n\n- **Headline claim.**\n  - Evidence.\n\n**Next:**\n- Next steps\n\n**Blockers:** None"
  ```

**Section shape.** Every `### <author>` section is these four parts, in this order:

1. **Continuity line** — italic, one sentence, only when your previous entry was in an earlier standup. What that entry covered plus a wikilink to it, so a reader who missed a day can catch up without hunting.
2. **`**Done (<work_day>):**`** — the day's outcomes. Name the date; don't write "Yesterday".
3. **`**Next:**`** — what `<standup_date>` picks up.
4. **`**Blockers:**`** — `None`, or what you need and from whom.

**Every Done item is a headline plus its evidence.**

- The top-level bullet is **one bold sentence** carrying the outcome *and* the part that wasn't expected. A reader who stops there has the news.
- Indented under it: the numbers, the table/field/file names, the trap the next person would hit, the assumption that turned out wrong. All detail lives here — never in the headline.
- Blank line between top-level bullets. Sub-bullets stay tight under their headline.
- Deep dives link out instead of growing: `See [[<project>/Session Logs/<name>|the session log]]`.
- Group by outcome, not chronology. One bullet per outcome even if it spanned three sessions; one bullet per session is the shape to avoid.
- Corrections, reverts, and tooling gotchas get their own headline bullets — they are the highest-value lines in the note, not footnotes.
- Numbers over adjectives: `6,848 vs 2,893 records`, `765/765 across 217 groups`, `0 → 11 edges` — not "several" or "much better".

**Standard format** (one work day rolls into the standup — e.g. Tue recaps Mon). The example is illustrative: copy its shape — continuity line, bold headline carrying the surprise, evidence sub-bullets, links out — not its topics or length:
```markdown
### <author>

*Previous entry — **2026-08-17**: contacts scope cuts, workbook import end to end, three validation fixes. Full write-up: [[Standups/2026-08-17|2026-08-17 standup]].*

**Done (2026-08-18):**

- **Dropped 8 legacy columns off the region table, and none of them needed the data migration the backlog assumed.**
  - All 16 regions carrying a dealer group already matched their master exactly; the 11 with IT data held test junk (`test/test/test`, `text me pls`).
  - The backlog was also wrong that the phase was unblocked — `Create Cyber Group` was still active and still writing all 8 values right up to the delete.

- **Two intake paths were silently discarding the rep-entered contact.** Name, email and phone were written to columns that no longer exist, and a write to a missing column is a no-op with no error.
  - Trap that would have cost a day: intake-written rows must be `u_manual = true`, or the nightly sweep deactivates them within 24 hours with only a `gs.warn` to show.

- **Workbook delivered for <customer>.** See [[VMS/Session Logs/service provider workbook|the session log]].
  - The finding underneath it: questionnaires attach two ways and the portal reads only one — 6,848 records via one column against 2,893 via the other.

- **Corrections on the record.** The nav offset shipped twice from CSS arithmetic without ever loading the page; measured properly, the original was already correct. All of it backed out.

**Next:**
- <what <standup_date> picks up — one line each, no sub-bullets needed>

**Blockers:** None (or: what you need, from whom)
```

**Multi-day format** — whenever more than one work day rolls in (Mon recapping Fri+weekend, post-holiday, …). One `**Done (<date>):**` block per day, same headline+evidence shape inside each:
```markdown
### <author>

**Done (2026-03-28, Friday):**

- **Headline claim.**
  - Evidence.

**Done (2026-03-31, Monday):**

- **Headline claim.**
  - Evidence.

**Next:**
- Plans for <standup_date>

**Blockers:** None (or list any)
```

- Check daily logs since the last standup; include every day that has session logs (skip days with none)
- One `Done` block fits only when exactly one work day rolls in — otherwise one block per day
- `Next` describes plans for `<standup_date>`, not actuals from `<work_day>`
- Source the headlines from the session logs' **curated** Summary (step 2) and Resume pointer; if a session log has no headline-worthy outcome, it doesn't earn a bullet
