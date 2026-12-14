---
name: checkpoint-resume
description: Resume work from a specific checkpoint id, deterministically. Trigger on /checkpoint-resume, "/checkpoint-resume <id>", "resume checkpoint <id>", "pick up k7f3", or a bare resume request when you want to choose from open checkpoints. Reads the vault-wide _CHECKPOINTS.md registry to land on the EXACT thread — never a mtime guess.
---

# checkpoint-resume

Takes an optional **4-char checkpoint id** and resumes that exact thread.

The pointer schema lives in the **`checkpoint`** skill's [SCHEMA.md](../checkpoint/SCHEMA.md); the
per-surface capture table is defined once, in that skill's *Checkpoint* step 1. Read both when
reconciling.

## Resume (after `/clear`, fresh session)

Two entry points. **With an id** (`/checkpoint-resume <id>`, or the user pastes one) — go
straight to it. **Without an id** — list and ask; never guess by mtime.

1. **Resolve the pointer.**
   - **Id given:** open `<vault-root>/_CHECKPOINTS.md`, find the row for that id, and read the
     `pointer` file it names. If the id isn't in the index, the thread is finished or was never
     checkpointed: say so and list the open rows.
   - **Either path:** resolve the vault first; ids are vault-local. Only `live` and `in-progress`
     rows are open. Skip legacy `complete` rows. Stop before claiming if the id is duplicated,
     the pointer is missing, or its id, project or status disagrees with the row.
   - **No id:** read `_CHECKPOINTS.md` and show open rows by descending checkpoint time: id, status, project,
     checkpoint_at, NEXT. Ask the user which id to resume. Do NOT auto-pick, and do NOT fall back
     to mtime over `_RESUME.md` files.
   - **The row is `in-progress`:** another session resumed it at `resumed_at` and may still be on
     it. Name that time and ask the user whether that session is gone before taking the thread
     over. Two sessions on one thread overwrite each other's pointer.
2. **Reconcile the fingerprint against LIVE state before trusting a word of it.** Re-run the
   `checkpoint` skill's Checkpoint step 1 capture for the surfaces the pointer's `surfaces:`
   field names, and diff against its frontmatter.

   **The governing rule is: has the world moved past this pointer?** The signals below are how
   that shows up per surface — they are the known instances of the rule, not its definition. A
   surface not listed here still obeys the rule; work out its equivalent of "someone else changed
   this while I was gone."

   | Rule | git | ServiceNow |
   |---|---|---|
   | Someone else advanced the work | `HEAD` advanced | a **`records_in_flight`** record's `sys_updated_on` is **later than `checkpoint_at`** (normalise the clocks first — one is instance time, the other carries an offset). `staged_but_inert` records do **not** arm this signal |
   | More landed than the pointer knows | ahead-count grew | the set holds `sys_update_xml` rows the pointer doesn't account for |
   | Uncommitted work changed | dirty when it claimed clean, **or a different set of `git_dirty_files`** | `sndeck status` shows unpushed edits the pointer didn't record |
   | The target is gone or closed | branch deleted or merged | **`update_set_state` is now `complete` or `ignore` — you cannot push to it** |
   | You're aimed somewhere else entirely | different branch | **`instance` differs from the pointer's** |
   | Your local working copy is gone | worktree/checkout deleted | pointer recorded staged records, but `sndeck status` now shows **none** — the scratch was pruned and **unpushed local work is destroyed**. (Pointer recorded `sndeck_staged: none` and there is still none? Nothing was lost — not a signal.) |

   Then apply the **staleness guard**:
   - **Pointer or row missing**, OR any signal above fires: the pointer is **stale or spent — do
     NOT narrate it as current**. Tell the user plainly ("no open checkpoint for that id" /
     "checkpoint is stale — work moved past it"), then report **actual current state derived from
     the live surfaces** and ask what to resume. If the work is finished or dropped, offer to
     remove it (step 4) so it stops being offered.
   - **Fingerprint matches live state**: proceed.

   **A signal you could not evaluate is not a signal that passed.** If you lacked the access or the
   data to check one (you couldn't reach the instance, the pointer never recorded
   `records_in_flight`, you can't enumerate the set's updates), the fingerprint is **unverified** —
   say which check you couldn't run and let the user decide. Never report a clean match on evidence
   you didn't gather. The same rule the schema states for capture — a missing block is a claim you
   never checked — holds on resume.

   **Precedence over step 3 — the one ambiguity that bites.** Step 3 repairs drift; step 2 decides
   whether there is anything worth repairing. **Step 3 runs only after step 2 clears.** Do not
   "fix" a fired staleness signal by quietly setting the update set and carrying on.

   The distinction that matters, because these look identical at a glance:
   - **Your pointer moved → re-hydrate (step 3).** The current update set differs from the
     pointer's, but that set is still `in progress` and nothing else changed. This is *routine* —
     the sndeck current-set pointer is **per-user and shared across sessions**, so it drifts on its
     own. Re-set it and continue; this alone is not staleness.
   - **The world moved → stale (step 2).** The set is `complete`/`ignore`, or a record changed
     after `checkpoint_at`, or the instance differs, or unrecorded updates landed in the set.
     Stop and ask.

   Treating the first as staleness blocks normal work; treating the second as drift silently
   resumes on top of someone else's changes.
3. **Re-hydrate working state** the pointer names — confirm the update set is current and still
   open, the branch is checked out, the staging area holds what the pointer recorded. Fix drift
   before acting.
4. **Resolve the pointer's status.** One of:
   - **Resumed** → claim it. The script flips the row and the per-id file to `in-progress` and
     sets the file's `resumed_at`, together under the registry lock; never edit either by hand:

     ```
     node <plugin>/skills/checkpoint/scripts/registry.mjs claim --vault <vault-root> \
       --id <id> --expect-at "<the row's checkpoint_at>" --resumed-at "<YYYY-MM-DD HH:MM ±HHMM>"
     ```

     exit 3 means another session claimed or re-checkpointed it since you read the row, or the
     pointer is missing or disagrees with the row; nothing was written. Show the
     user what is there now and ask. `--takeover` (which requires the row to be `in-progress` with
     that `checkpoint_at`, and leaves it `in-progress`) only on the user's explicit OK. The thread
     is now this session's, and the pointer is spent as a handoff. The next checkpoint of the same
     id writes a fresh pointer and flips it back to `live`. Finishing the work instead? Follow the
     `checkpoint` skill's *Finishing a thread*.
     If the project also has a legacy `<project>/Session Logs/_RESUME.md`, consume it:
     overwrite it with a one-line tombstone naming the id, so it can't be mis-read later.
   - **Finished or abandoned** → with the user's OK, delete the row and its `_RESUME-<id>.md`
     (*Finishing a thread*).
   - **Stale but the user still wants it** → leave it `live` and re-checkpoint under the same id
     once you've re-established real working state.

   Every id this session flips to `in-progress` ends the session as `live` (re-checkpointed) or
   removed (finished). A row left `in-progress` names a session that no longer exists.
5. **Restate** where things stand + the NEXT action in one or two lines, then continue.

A session log or legacy `_RESUME.md` with no index row was never checkpointed — treat it as
history, not a live handoff, and reconstruct current state from the live surfaces (the
`checkpoint` skill's step 1 table).

## The registry wins for state

The session log's `## Resume pointer` section is a **convenience copy**, written once and then left
behind. `_CHECKPOINTS.md` and the per-id pointer are authoritative. When they disagree, believe the
registry and don't narrate the log's pointer at all — not even as "the log says X, but". The
registry is updated on every checkpoint and resume; the log's copy never is.

The log's `## Checkpoints` blocks are a different thing entirely: narrative, past tense, what landed
in each segment. They cannot go stale, and they are the right thing to read for *what happened
before you got here* — as history, never as current state.

## Notes

- If `_CHECKPOINTS.md` doesn't exist, there are no checkpoints to resume — tell the user plainly
  and reconstruct current state from the live surfaces (git, ServiceNow, or whatever the work
  actually lives on).
- `status` is `live` | `in-progress` (defined in the `checkpoint` skill's
  [SCHEMA.md](../checkpoint/SCHEMA.md#index-schema-vault-root_checkpointsmd)). A finished or
  abandoned thread has no row.
- Ids are minted by the `checkpoint` skill (4 chars, alphabet `23456789abcdefghjkmnpqrstuvwxyz`).
