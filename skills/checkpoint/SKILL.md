---
name: checkpoint
description: "Use to checkpoint work before clearing context. Trigger on /obsession:checkpoint, \"checkpoint\", \"save progress before I clear\", \"wrap up so I can /clear\". Writes a machine-crisp Resume pointer addressed by a short checkpoint id and registers it in the vault-wide _CHECKPOINTS.md index, so a later /checkpoint-resume lands on the EXACT thread. Bare /checkpoint is Claude Code's built-in rewind, not this skill. For resuming, use checkpoint-resume."
---

# checkpoint

Bridges the **update session log → `/clear` → resume** loop. This skill checkpoints;
`checkpoint-resume` resumes, reconciling against the artifact schemas in [SCHEMA.md](SCHEMA.md)
and the capture table defined here.

Only the human can run `/clear` — this skill CANNOT clear its own context. A checkpoint ends by
telling the user it's safe to clear.

## Why ids

Several threads can be live at once, across and within projects. So every checkpoint is
**addressable by a short id**, registered in a **vault-wide index**, and gets its **own pointer
file** no other thread overwrites. Picking by recency resumes the wrong project's thread; a shared
per-project file lets a second thread destroy the first's pointer. Resume by id lands on the exact
thread; resume without an id lists the open ones and asks.

## The two artifacts

1. **Per-id pointer** — `<project>/Session Logs/_RESUME-<id>.md`. The durable, high-fidelity
   handoff for ONE thread. Never clobbered by another thread (different id = different file).
   Schema in [SCHEMA.md](SCHEMA.md).
2. **Vault index** — `<vault-root>/_CHECKPOINTS.md`. One row per checkpoint id. The
   authoritative "what can I resume, and where does it live" registry. Resume reads THIS, not
   mtime. Do not hand-edit ids.

A per-project `<project>/Session Logs/_RESUME.md` (no id) is a legacy file; this skill never
writes it. Resume consumes one it finds; nothing else reads it.

### Checkpoint id

A **4-character** id from the unambiguous alphabet `23456789abcdefghjkmnpqrstuvwxyz`
(no `0 1 o l i`), e.g. `k7f3`, `q9m2`, `h4tx`. Mint one per NEW thread with
`node <plugin>/skills/checkpoint/scripts/registry.mjs mint --vault <vault-root>` — it returns an
id absent from the registry and from every `_RESUME-<id>.md` filename under the vault. **If this
session was itself resumed from an id, reuse that same id** when re-checkpointing the same
thread — do not mint a new one (keeps one thread = one id across its whole life).

### Per-id pointer schema (`_RESUME-<id>.md`)

The frontmatter schema moved to [SCHEMA.md](SCHEMA.md#per-id-pointer-schema-_resume-idmd) — read
it before writing a pointer.

### Index schema (`<vault-root>/_CHECKPOINTS.md`)

Columns, `\|` escaping, the `live` / `in-progress` status list and the parked-thread rule are in
[SCHEMA.md](SCHEMA.md#index-schema-vault-root_checkpointsmd).

### Finishing a thread

A thread leaves the registry only when it is **finished** (its NEXT is done and verified against
live state; anything left is a human act tracked in the session log's Open Issues) or
**abandoned** (the user drops it). Either way, with the user's OK, **delete its row and its
`_RESUME-<id>.md` file**:

```
node <plugin>/skills/checkpoint/scripts/registry.mjs remove --vault <vault-root> \
  --id <id> --expect-at "<the row's checkpoint_at>"
```

It deletes the row and its pointer under the lock. exit 3 means the row or pointer moved since
you read it; nothing was deleted — re-read and reconcile, don't force it. The thread's story stays in its session log, so nothing is lost. Ask on evidence only, never from
silence. No evidence either way? The row stays.

## Checkpoint (before `/clear`)

Goal: leave a pointer precise enough that a fresh session (zero memory of this conversation)
can continue without re-deriving anything.

1. **Capture live state FIRST, before writing anything.** You cannot write an honest pointer
   from memory — run the real commands.

   **Name the surfaces before running anything.** Which of these does this work actually live
   on: a git repo, a ServiceNow instance, both, or neither? Run only the row(s) that apply.
   Running the other paradigm's commands produces a screen of errors and teaches you nothing.

   **Two surfaces in one session is normal — run both rows and record both.** A finding on one
   surface is never a reason to skip the other; the ServiceNow rows carry more prose only because
   they have more failure modes. (Two unrelated workstreams that merely overlapped in time are two
   threads — two ids, two pointers.)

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
2. **Determine the id.** Reuse the id resumed or already minted for this thread in this session.
   For a new thread mint one with the script above (the `scripts/` folder beside this file).
   Never infer thread identity from project alone.
3. **Ensure a session log exists** for the work in play. If none for today, create one via
   the `obsession` skill (invoke it — don't hand-roll frontmatter).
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

6. **Stage the per-id pointer** in a scratch file outside the vault (`$TMPDIR/_RESUME-<id>.md`),
   never at its vault path: the fingerprint and the pointer block, `status: live`, no `resumed_at`,
   and `id`, `project` and `checkpoint_at` exactly as step 7 passes them. Nothing left to resume?
   The thread is finished: skip the pointer and follow *Finishing a thread* instead.
7. **Commit pointer and row together.** The script takes the registry lock, refuses a stale
   write, then writes `<project>/Session Logs/_RESUME-<id>.md` from the staged file and upserts the
   row (newest on top, `\|` escaped, file created if missing). Writing the pointer any other way
   reopens the race this step closes. This is what returns an `in-progress` thread to `live`.

   ```
   node <plugin>/skills/checkpoint/scripts/registry.mjs upsert --vault <vault-root> \
     --id <id> --checkpoint-at "<YYYY-MM-DD HH:MM ±HHMM>" --status live \
     --project "<Project>" --session-log "[[<session log>]]" \
     --pointer "<Project>/Session Logs/_RESUME-<id>.md" --pointer-from "$TMPDIR/_RESUME-<id>.md" \
     --expect-absent            # new id — or --expect-at "<the checkpoint_at this session last read or wrote>"
   ```

   - **exit 3** — another session wrote this id's row or pointer since you read it; nothing was
     written. Stop: `get --id <id>`, read its pointer, reconcile with the user. Never retry with
     a fresh `--expect-at` to force it through.
   - **exit 2** — the staged file disagrees with the flags (id, project, checkpoint_at, status)
     or the pointer path is wrong. Fix the staged file; nothing was written.
   - **exit 1 `lock <path> held by pid …`** — another process holds the registry lock. Report the
     holder and stop; do not delete the lock.
8. **Re-read the saved files:** exactly one row for this id, a matching live pointer (project,
   timestamp and session log), and the landed block in that log. On a mismatch, report the
   partial save and stop before recommending `/clear`.
9. **Leave Summary/Changes for wrap-up.** Step 5's block is this segment's narrative record —
   don't also pre-write Summary from it, because wrap-up consolidates every block into that section
   and a half-written Summary just gives curation something to reconcile. Open Issues and Changed
   Files are fine to keep current as you go. Optionally run `obsession`'s full wrap-up
   (daily log, standup, index) if the user wants it — ask, don't assume.
10. **Tell the user it's safe to `/clear`, and SURFACE THE ID prominently**, e.g.:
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
`obsession`'s wrap-up (step 9) and let the verification steps do their job.

## Resume

Resume is the `checkpoint-resume` skill. It re-runs step 1's capture table above against the
pointer's `surfaces:` to reconcile the fingerprint, so the table lives here and the pointer
schema in [SCHEMA.md](SCHEMA.md) — the single definitions both directions use.

## Notes

- `obsession` does the log file I/O (templates, frontmatter, daily log, standup, index). The
  per-id pointer and `_CHECKPOINTS.md` are owned by THIS skill — write them through its script.
- **No `node`?** Fall back to Read + Edit on `_CHECKPOINTS.md` and writing the per-id pointer
  directly, keep step 8's re-read verification, and tell the user the write was **unlocked** —
  two concurrent sessions can silently lose a row, overwrite each other's pointer, or both claim one id.
- `/clear` discards the conversation; the pointer is the only handoff that survives it, and the
  fingerprint keeps it honest across time.
