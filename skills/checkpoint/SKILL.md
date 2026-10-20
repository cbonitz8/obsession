---
name: checkpoint
description: "Use to checkpoint work before clearing context. Trigger on /obsession:checkpoint, \"checkpoint\", \"save progress before I clear\", \"wrap up so I can /clear\". Writes a machine-crisp Resume pointer addressed by a short checkpoint id and registers it in the vault-wide _CHECKPOINTS.md index, so a later /checkpoint-resume lands on the EXACT thread. Bare /checkpoint is Claude Code's built-in rewind, not this skill. For resuming, use checkpoint-resume."
---

# checkpoint

Bridges the **update session log → `/clear` → resume** loop. This skill is the checkpoint
direction; the resume direction is the `checkpoint-resume` skill, which reconciles against the
schema and capture table defined here.

The `/clear` itself is a harness command only the human runs — this skill CANNOT clear
its own context. So a checkpoint ends by telling the user it's safe to clear.

## Why ids

Several threads can be live at once, across projects and within one project. Every checkpoint
is therefore **addressable by a short id**, registered in a **vault-wide index**, and gets its
**own pointer file** that no other thread overwrites. Picking a pointer by recency resumes the
wrong project's thread, and a shared per-project file lets a second thread destroy the first's
pointer — so resume by id lands on the exact thread, and resume without an id lists the live
ones and asks.

## The two artifacts

1. **Per-id pointer** — `<project>/Session Logs/_RESUME-<id>.md`. The durable, high-fidelity
   handoff for ONE thread. Never clobbered by another thread (different id = different file).
   Schema below.
2. **Vault index** — `<vault-root>/_CHECKPOINTS.md`. One row per checkpoint id. The
   authoritative "what can I resume, and where does it live" registry. Resume reads THIS, not
   mtime. Do not hand-edit ids.

A per-project `<project>/Session Logs/_RESUME.md` (no id) is a legacy file; this skill never
writes it. Resume consumes one it finds; nothing else reads it.

### Checkpoint id

A **4-character** id from the unambiguous alphabet `23456789abcdefghjkmnpqrstuvwxyz`
(no `0 1 o l i`), e.g. `k7f3`, `q9m2`, `h4tx`. Mint one per NEW thread. Before using a freshly
minted id, grep `_CHECKPOINTS.md` for it and regenerate on the rare collision. **If this
session was itself resumed from an id, reuse that same id** when re-checkpointing the same
thread — do not mint a new one (keeps one thread = one id across its whole life).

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
| k7f3 | 2026-08-04 15:30 | live | EIS 2.0 | [[sync orchestrator engine + employee specs]] | EIS 2.0/Session Logs/_RESUME-k7f3.md |
```

Newest row on top. One row per id — **upsert** (update the existing row when re-checkpointing
that id; append a new row for a new id). The registry lists **open threads only**: every row
is either waiting to be resumed or being worked.

`status` is one of:
- **`live`** — parked. The pointer is the current handoff, waiting for a session to resume it.
  Written by every checkpoint.
- **`in-progress`** — a session resumed it (`checkpoint-resume` step 4) and owns the thread. The
  pointer's state is being superseded by that session's work, so it is a lead, not a handoff.
  The next checkpoint of the same id flips it back to `live`.

A parked thread is normal. Most rows wait on a human decision for days. Time since
`checkpoint_at` measures the human's queue, not abandonment, so status never changes for
inactivity, a closed pane or a shrinking fleet.

### Finishing a thread

A thread leaves the registry only when it is **finished** (its NEXT is done and verified against
live state; anything left is a human act tracked in the session log's Open Issues) or
**abandoned** (the user drops it). Either way, with the user's OK, **delete its row and its
`_RESUME-<id>.md` file**. The thread's story stays in its session log, so nothing is lost. Ask on
evidence only, never from silence. No evidence either way? The row stays.

## Checkpoint (before `/clear`)

Goal: leave a pointer precise enough that a fresh session (zero memory of this conversation)
can continue without re-deriving anything.

1. **Capture live state FIRST, before writing anything.** You cannot write an honest pointer
   from memory — run the real commands.

   **Name the surfaces before running anything.** Which of these does this work actually live
   on: a git repo, a ServiceNow instance, both, or neither? Run only the row(s) that apply.
   Running the other paradigm's commands produces a screen of errors and teaches you nothing.

   **Two surfaces in one session is normal — run both rows and record both.** A finding on one
   surface is never a reason to skip the other; the ServiceNow rows below carry more prose only
   because they have more failure modes, not because they matter more. (If the two surfaces are
   genuinely unrelated workstreams that merely overlapped in time, that is two threads — give
   them two ids and two pointers.)

   | Surface | Capture with | Fills |
   |---|---|---|
   | **git** | `git rev-parse --show-toplevel` · `git branch --show-current` · `git rev-parse --short HEAD` · `git status --short` (record the paths, not just the fact) · `git rev-list --count <base>..HEAD` (name the base you used — `main` is a guess, not a default) | `git_repo` `git_branch` `git_head` `git_dirty` `git_dirty_files` `git_ahead_of_base` `git_base` |
   | **ServiceNow** | `sndeck us get --json` (set name, sys_id, **state**, and the `sndeck: instance <name>` banner on stderr) · `sndeck status` (staged records + per-record push state + warnings about other sets) | `instance` `update_set` `update_set_state` `sndeck_staged` `other_sets_dirty` |
   | **ServiceNow, records in flight** | **Derive the record list from live state, not memory:** `sndeck status` staging area + `SN-Inspect-Update-Set` components. Then read each one's `sys_updated_on` (MCP `SN-Query-Table`/`SN-Get-Record`) | `records_in_flight` |
   | **neither** | — | `surfaces: none`, plus a plain-language note on what *does* pin the work |

   **`sndeck us get` alone is not enough.** It reports which set is current; it says nothing
   about whether your work is pushed. `sndeck status` is the true counterpart of
   `git status --short` — it is what distinguishes "I pushed it" from "it is sitting local-only
   in a scratch dir." A pointer claiming work landed, written without running it, is fiction.

   **Capture the instance, and cross-check both pointers.** Every sndeck invocation prints
   `sndeck: instance <name>`; the MCP keeps its **own independent** instance pointer
   (`SN-Get-Current-Instance`). Confirm they agree before recording. Without the field a pointer
   reconciles as a clean match against the *wrong instance*; with the field but no cross-check,
   every `sys_updated_on` you record can come from a different instance than the set you name.
   On a human-gated prod that is the most expensive failure this skill can cause.

   **Reconcile live state against what you believe you did — before writing anything.** The
   resume side has a whole staleness apparatus for "has the world moved?"; the capture side needs
   the mirror of it. If the instance contradicts your memory of the session — the current set holds
   none of the records you think you pushed, nothing was updated today, the set's contents predate
   your session — then **stop and reconcile with the user.** Do not write the pointer. A confident
   `records_in_flight` list assembled from memory, against an instance that disagrees, is precisely
   the fiction this step exists to prevent. Most often it means your work went into a different
   update set than the one that is current.

   **Check the current set actually belongs to this work.** The pointer's project and the current
   set's name should be about the same thing. A "Widget Project" checkpoint whose current set is
   "EIS 2.0 SyncOrchestrator M1" is a signal that either the set pointer drifted mid-session (it is
   per-user and shared) or the pushes landed somewhere unintended. Resolve it before writing, not
   on resume.

   **Note the vault project too.** The pointer's own path is `<project>/Session Logs/_RESUME-<id>.md`,
   and nothing in git or sndeck output names a vault project. Get it from the session log or ask —
   inferring it from an update set's name is a guess.
2. **Determine the id.** Reuse the id this session was resumed from, if any; otherwise mint a
   new 4-char id and confirm it's absent from `_CHECKPOINTS.md`.
3. **Ensure a session log exists** for the work in play. If none for today, create one via
   the `obsession` skill (invoke it — don't hand-roll frontmatter). If one
   exists, use it.
4. **Fill the `## Resume pointer` section** of that log. Machine-crisp, not prose; verify each
   line against the state captured in step 1, don't write what you *hoped* happened:
   - **Working state** — whatever step 1's surface table filled, in prose. For SN: instance,
     update set (name + sys_id + state), push state, scratch dir. For git: branch + HEAD +
     ahead-count vs. its named base. Say which surfaces are NOT in play, so the resuming
     session doesn't hunt for a repo that doesn't exist.
   - **Landed** — records/files changed this session and where they went (which set/commit, pushed?).
   - **NEXT action** — the single first thing the resuming session should do.
   - **Frontier** — what's unblocked after that.
   - **Pending verification** — human F1, code review, deploy, sync — anything not yet confirmed.

   This section is a **convenience copy**. The per-id pointer and the `_CHECKPOINTS.md` row are
   authoritative for state; when they disagree with the log, the registry wins. Do not add durable
   copies of state anywhere else in the log — narrative goes in step 5's block, state stops here.
5. **Append the checkpoint block to the session log — the landed delta ONLY.** State goes stale;
   narrative does not. "The funnel shipped as a second pass on 2026-08-25" is true forever; "the
   current update set is X" was true for about an hour. The pointer carries state and is *consumed*
   on resume; the session log accumulates the story, so a thread that survives three `/clear`s can
   still be written up at wrap-up by an agent that remembers only the last segment.

   Append under a `## Checkpoints` section — a genuinely new section, so the CLI's `append` is the
   right tool here (see `obsession` → *Writing to session logs*):

   ```markdown
   ## Checkpoints

   ### `<id>` · <YYYY-MM-DD HH:MM>

   - <what landed since the previous block — one bullet per outcome>
   ```

   The id in the heading is what ties this narrative to its registry row and its pointer file. One
   thread keeps one id for its whole life, so the same id recurs and the **timestamp** is what
   separates the blocks.

   **Landed delta only — nothing else.** Not NEXT, not the current set/branch/instance, not the
   frontier, not pending verification. Those are state; they live in the pointer, single-sourced,
   and resume consumes them. State can change within the hour (a set completed, a new one
   created); a copy pasted into the log outlives the thread with nothing to correct it.

   **Nothing landed since the last block? Write nothing.** A checkpoint taken purely to survive a
   `/clear` mid-thought has no narrative in it. An empty block is not neutral — at wrap-up it reads
   as a segment that produced nothing rather than one that never finished, and curation has to
   litigate the difference. Tell the user you skipped it instead.

   `append` writes at end of file, so blocks stay contiguous under `## Checkpoints` only while
   nothing else is appended between checkpoints. If another section landed after it, place the block
   under the existing heading with Read + Edit rather than appending a second `## Checkpoints`.

6. **Write the per-id pointer** `<project>/Session Logs/_RESUME-<id>.md` (overwrite if same id)
   with the step-1 fingerprint and the pointer block, `status: live`, and no `resumed_at`. This is
   what returns an `in-progress` thread to `live`. Nothing left to resume? Then the thread is
   finished: skip the pointer and follow *Finishing a thread* instead.
7. **Upsert the index row** in `<vault-root>/_CHECKPOINTS.md` (create the file with the header +
   table if missing). Newest on top.
8. **Leave Summary/Changes for wrap-up.** Step 5's block is this segment's narrative record —
   don't also pre-write Summary from it, because wrap-up consolidates every block into that section
   and a half-written Summary just gives curation something to reconcile. Open Issues and Changed
   Files are fine to keep current as you go. Optionally run `obsession`'s full wrap-up
   (daily log, standup, index) if the user wants it — ask, don't assume.
9. **Tell the user it's safe to `/clear`, and SURFACE THE ID prominently**, e.g.:
    > Checkpoint **`k7f3`** saved (EIS 2.0). Resume with **`/checkpoint-resume k7f3`**.
    Also name the session-log path + the one-line NEXT action. Stop — they press clear.

### What checkpoint does NOT write

The session log is the **only** log a checkpoint touches. Not the daily log, not the standup — and
not to save effort. Each would be actively wrong:

- **Daily log** — a *verified*, cross-project roll-up written once at wrap-up, after the
  verification pass. A mid-session checkpoint has nothing verified in it yet; appending would inject
  in-flight state into the file other projects read for status.
- **Any checkpoint can end abandoned.** Work gets dropped. Auto-appending publishes work that never
  happened into the files a reader trusts most, and no later step retracts it. The session log
  tolerates this because wrap-up curates it; the daily log has no such pass.
- **Standup** — curated and team-facing, sourced deliberately from finished session logs. It is not
  a log sink.

If a checkpoint really is the end of the day's work, it is a wrap-up, not a checkpoint — run
`obsession`'s wrap-up (step 8) and let the verification steps do their job.

## Resume

Resume is the `checkpoint-resume` skill. It re-runs step 1's capture table above against the
pointer's `surfaces:` to reconcile the fingerprint, so the table and the pointer schema live here
as the single definition both directions use.

## Notes

- This skill is the *discipline*; `obsession` does the log file I/O (templates,
  frontmatter, daily log, standup, index). The per-id pointer and the `_CHECKPOINTS.md` index
  are owned by THIS skill — write them directly.
- `/clear` discards the conversation entirely; the written pointer is the only handoff that
  survives it. The fingerprint is what keeps it honest across time.
