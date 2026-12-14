# checkpoint — schemas

Loaded on demand. The checkpoint procedure and the per-surface capture table stay in
[SKILL.md](SKILL.md); this file holds the two artifact schemas both directions read.

### Per-id pointer schema (`_RESUME-<id>.md`)

```markdown
---
type: resume-pointer
id: <4-char id>
project: <Project>
checkpoint_at: <YYYY-MM-DD HH:MM ±HHMM>  # when this pointer was written — INCLUDE THE OFFSET.
                                          # Resume compares this against `sys_updated_on`,
                                          # which is instance time (commonly UTC). A bare
                                          # local timestamp compared to a UTC one is off by
                                          # hours and will misjudge staleness at the boundary.
session_log: "[[<full session-log note title>]]"
status: live | in-progress               # live = parked, waiting to be resumed; in-progress = a
                                          # session resumed it and owns the thread. A finished or
                                          # abandoned thread has no status: this file and its row
                                          # are deleted (Index schema → Finishing a thread).
resumed_at: <YYYY-MM-DD HH:MM ±HHMM>      # set on resume (in-progress only); removed on the next
                                          # checkpoint, which flips the thread back to live
# --- working-state fingerprint ---
# Fill the block for each surface in play (step 1). Omit blocks for surfaces
# that aren't — an all-n/a block is noise, and a MISSING block is a claim you
# never checked. If NO surface applies, write `surfaces: none` and say what
# does pin the work (vault files, a scratch dir, an external ticket).
surfaces: <git | servicenow | git+servicenow | none>
# -- git (when in play) --
git_repo: <path>                          # branch + sha mean nothing without it, and one
                                          # vault project can span several repos
git_branch: <branch>
git_head: <short sha>
git_ahead_of_base: <N vs. the base named below>
git_base: <branch or ref the ahead-count is measured against>   # on the default branch
                                          # with uncommitted work, that's `origin/<branch>`
git_dirty: <true/false>
git_dirty_files:                          # WHICH files, not just whether. A bare boolean
  - <path>                                # cannot catch "different files dirty now" — the
                                          # git counterpart of records_in_flight. Omit if clean.
# -- servicenow (when in play) --
instance: <dev | prod | other name>       # REQUIRED for SN. A pointer without it
                                          # reconciles clean against the wrong instance.
update_set: "<name> (<sys_id>)"
update_set_state: <in progress | complete | ignore>   # lowercase, normalised — the tools
                                          # disagree (sndeck us get says "In progress",
                                          # MCP says "in progress", sndeck status prints
                                          # "complete"/"ignore"). Resume string-matches
                                          # this, so normalise on write.
sndeck_staged: <none | N staged: X local-only, Y dirty, Z clean>
  # `local-only` is its own value and MUST NOT be folded into "clean".
  # sndeck's summary line "clean — nothing to push" means "no diff vs. the
  # pull-time snapshot" — NOT "pushed". A record can be local-only and clean
  # at once. Recording that as "clean" asserts work landed that never did.
records_in_flight:                        # ONLY records this session actually worked on,
  - <table> <sys_id> @ <sys_updated_on>   # with their instance timestamp at checkpoint time.
                                          # This is what makes "someone else changed it
                                          # since" detectable at all.
  # Derive candidates from live state (step 1), then NARROW to this session's work.
  # A sndeck staging area accumulates for months and across users — listing all of it
  # here inverts the field into a false-alarm generator, because resume fires staleness
  # the moment ANYONE touches ANY listed record. Everything staged but inert goes below.
staged_but_inert:                         # staged, not this session's work. Recorded so
  - <table> <sys_id>                      # resume knows they were staged without arming
                                          # a staleness signal on them. Omit if none.
other_sets_dirty:                         # sndeck status warns about unpushed edits
  - "<set name> [<state>] — <table>/<record>"   # stranded in OTHER sets. Often the most
                                          # actionable thing on screen. Omit if none.
---

NEXT: <the single first action the resuming session should take>

<the full Resume pointer block: Working state / Landed / NEXT / Frontier / Pending verification>
```

### Index schema (`<vault-root>/_CHECKPOINTS.md`)

```markdown
# Checkpoints — resume registry (authoritative; do not hand-edit ids)

| id | checkpoint_at | status | project | session_log | pointer |
|----|---------------|--------|---------|-------------|---------|
| k7f3 | 2026-08-04 15:30 -0500 | live | EIS 2.0 | [[sync orchestrator engine + employee specs]] | EIS 2.0/Session Logs/_RESUME-k7f3.md |
```

Newest row on top. One row per id — **upsert** (update the existing row when re-checkpointing
that id; append a new row for a new id). The registry lists **open threads only**: every row
is either waiting to be resumed or being worked.

Columns are read by name from the header row, which must carry `id`, `checkpoint_at` and
`status`; `project`, `session_log` and `pointer` are written when present. Cells escape `|` as
`\|` (wikilink aliases). Everything outside the rows a write touches — title, preamble, other
rows, trailing text — is preserved byte for byte. The `registry.mjs` script owns all of this;
hand-edit only as the fallback in SKILL.md's Notes.

`status` is one of:
- **`live`** — parked. The pointer is the current handoff, waiting for a session to resume it.
  Written by every checkpoint.
- **`in-progress`** — a session resumed it (`checkpoint-resume` step 4) and owns the thread. The
  pointer's state is being superseded by that session's work, so it is a lead, not a handoff.
  The next checkpoint of the same id flips it back to `live`.

A parked thread is normal. Most rows wait on a human decision for days. Time since
`checkpoint_at` measures the human's queue, not abandonment, so status never changes for
inactivity, a closed pane or a shrinking fleet.
