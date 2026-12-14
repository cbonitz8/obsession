import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { collectResumeIds, mintId } from '../skills/checkpoint/scripts/registry.mjs'

const run = promisify(execFile)
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'checkpoint', 'scripts', 'registry.mjs')

const TITLE = '# Checkpoints — resume registry (authoritative; do not hand-edit ids)'
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz'
const HEADER = '| id | checkpoint_at | status | project | session_log | pointer |'
const SEPARATOR = '|----|---------------|--------|---------|-------------|---------|'
const PREAMBLE = `${TITLE}\n\nPersonal vault — one row per open thread.\n\n${HEADER}\n${SEPARATOR}\n`
const TRAILING = '\ntrailing text\n'

const ROW_AAAA = '| aaaa | 2026-01-01 10:00 -0500 | live | Old | [[old thread]] | Old/Session Logs/_RESUME-aaaa.md |'
const ROW_BBBB = '| bbbb | 2026-01-02 11:00 -0500 | live | Old | [[older thread]] | Old/Session Logs/_RESUME-bbbb.md |'

const NEW_AT = '2026-08-04 15:30 -0500'
const RESUMED = '2026-08-05 09:00 -0500'
const STAGING = mkdtempSync(join(tmpdir(), 'registry-staging-'))
let staged = 0

function pointerText(id, checkpointAt, { project = 'EIS 2.0', status = 'live', body = 'NEXT: carry on' } = {}) {
  return `---\ntype: resume-pointer\nid: ${id}\nproject: ${project}\ncheckpoint_at: ${checkpointAt}\nsession_log: "[[thread ${id}]]"\nstatus: ${status}\nsurfaces: none\n---\n\n${body}\n`
}

function stage(text) {
  staged += 1
  const path = join(STAGING, `pointer-${process.pid}-${staged}.md`)
  writeFileSync(path, text)
  return path
}

function vault(prefix) {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`))
  mkdirSync(join(dir, 'EIS 2.0', 'Session Logs'), { recursive: true })
  mkdirSync(join(dir, 'Old', 'Session Logs'), { recursive: true })
  return dir
}

const SEEDED = { aaaa: '2026-01-01 10:00 -0500', bbbb: '2026-01-02 11:00 -0500' }
const pointerFile = (dir, id, project = 'EIS 2.0') => join(dir, project, 'Session Logs', `_RESUME-${id}.md`)

function seed(dir, rows) {
  writeFileSync(join(dir, '_CHECKPOINTS.md'), `${PREAMBLE}${rows.join('\n')}\n${TRAILING}`)
  for (const [id, at] of Object.entries(SEEDED)) {
    if (rows.some((row) => row.includes(`| ${id} |`))) writeFileSync(pointerFile(dir, id, 'Old'), pointerText(id, at, { project: 'Old' }))
  }
}

const indexPath = (dir) => join(dir, '_CHECKPOINTS.md')
const read = (dir) => readFileSync(indexPath(dir), 'utf8')

async function cli(args, options) {
  try {
    const { stdout, stderr } = await run(process.execPath, [SCRIPT, ...args], options)
    return { code: 0, stdout, stderr }
  } catch (err) {
    return { code: err.code, stdout: err.stdout, stderr: err.stderr }
  }
}

function upsertArgs(dir, id, extra, body = 'NEXT: carry on') {
  return [
    'upsert',
    '--vault',
    dir,
    '--id',
    id,
    '--checkpoint-at',
    '2026-08-04 15:30 -0500',
    '--status',
    'live',
    '--project',
    'EIS 2.0',
    '--session-log',
    `[[thread ${id}]]`,
    '--pointer',
    `EIS 2.0/Session Logs/_RESUME-${id}.md`,
    '--pointer-from',
    stage(pointerText(id, NEW_AT, { body })),
    ...extra,
  ]
}

const EXPECT_ABSENT = ['--expect-absent']
const expectAt = (ts) => ['--expect-at', ts]

test('upsert/get/claim/remove round trip', async () => {
  const dir = vault('registry-roundtrip')
  seed(dir, [ROW_AAAA])

  const added = await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))
  assert.equal(added.code, 0)
  assert.equal(added.stdout, 'upserted k7f3\n')

  const got = await cli(['get', '--vault', dir, '--id', 'k7f3'])
  assert.equal(got.code, 0)
  assert.deepEqual(JSON.parse(got.stdout), {
    id: 'k7f3',
    checkpoint_at: '2026-08-04 15:30 -0500',
    status: 'live',
    project: 'EIS 2.0',
    session_log: '[[thread k7f3]]',
    pointer: 'EIS 2.0/Session Logs/_RESUME-k7f3.md',
  })

  const claimed = await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'k7f3', ...expectAt('2026-08-04 15:30 -0500')])
  assert.equal(claimed.code, 0)
  assert.equal(claimed.stdout, 'claimed k7f3\n')
  assert.equal(JSON.parse((await cli(['get', '--vault', dir, '--id', 'k7f3'])).stdout).status, 'in-progress')

  const removed = await cli(['remove', '--vault', dir, '--id', 'k7f3', ...expectAt('2026-08-04 15:30 -0500')])
  assert.equal(removed.code, 0)
  assert.equal(removed.stdout, 'removed k7f3\n')

  const absent = await cli(['get', '--vault', dir, '--id', 'k7f3'])
  assert.equal(absent.code, 4)
  assert.equal(absent.stdout, 'absent: k7f3\n')
  assert.equal(read(dir), `${PREAMBLE}${ROW_AAAA}\n${TRAILING}`)
  assert.equal(existsSync(pointerFile(dir, 'k7f3')), false)
})

test('preamble, unrelated rows and trailing text stay byte-identical', async () => {
  const dir = vault('registry-preserve')
  seed(dir, [ROW_AAAA, ROW_BBBB])
  const before = read(dir)

  assert.equal((await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))).code, 0)

  const after = read(dir)
  const withoutNewRow = after.split('\n').filter((line) => !line.includes('k7f3')).join('\n')
  assert.equal(withoutNewRow, before)
  assert.ok(after.includes(ROW_AAAA))
  assert.ok(after.includes(ROW_BBBB))
  assert.ok(after.includes(TRAILING))
})

test('escaped pipe round trips through a wikilink alias', async () => {
  const dir = vault('registry-escape')
  seed(dir, [ROW_AAAA])

  const args = upsertArgs(dir, 'k7f3', EXPECT_ABSENT)
  args[args.indexOf('[[thread k7f3]]')] = '[[sync orchestrator engine|engine notes]]'
  assert.equal((await cli(args)).code, 0)

  assert.ok(read(dir).includes('[[sync orchestrator engine\\|engine notes]]'))
  const got = await cli(['get', '--vault', dir, '--id', 'k7f3'])
  assert.equal(JSON.parse(got.stdout).session_log, '[[sync orchestrator engine|engine notes]]')
})

test('newest row goes on top', async () => {
  const dir = vault('registry-top')
  seed(dir, [ROW_AAAA])

  assert.equal((await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))).code, 0)
  assert.equal((await cli(upsertArgs(dir, 'q9m2', EXPECT_ABSENT))).code, 0)

  const lines = read(dir).split('\n')
  const k7f3 = lines.findIndex((line) => line.includes('| k7f3 |'))
  const q9m2 = lines.findIndex((line) => line.includes('| q9m2 |'))
  const aaaa = lines.findIndex((line) => line.includes('| aaaa |'))
  assert.ok(q9m2 < k7f3)
  assert.ok(k7f3 < aaaa)
})

test('re-checkpointing an existing id moves its row to the top', async () => {
  const dir = vault('registry-recheckpoint')
  seed(dir, [ROW_AAAA, ROW_BBBB])

  assert.equal((await cli(upsertArgs(dir, 'aaaa', expectAt('2026-01-01 10:00 -0500')))).code, 0)

  const lines = read(dir).split('\n')
  assert.ok(lines.findIndex((line) => line.includes('| aaaa |')) < lines.findIndex((line) => line.includes('| bbbb |')))
  assert.equal(lines.filter((line) => line.includes('| aaaa |')).length, 1)
  assert.equal(JSON.parse((await cli(['get', '--vault', dir, '--id', 'aaaa'])).stdout).checkpoint_at, '2026-08-04 15:30 -0500')
})

test('--expect-absent on a present row conflicts and leaves the file untouched', async () => {
  const dir = vault('registry-expect-absent')
  seed(dir, [ROW_AAAA])
  const before = read(dir)

  const result = await cli(upsertArgs(dir, 'aaaa', EXPECT_ABSENT))
  assert.equal(result.code, 3)
  assert.equal(result.stdout, 'conflict: aaaa row present (status live, checkpoint_at 2026-01-01 10:00 -0500); expected absent\n')
  assert.equal(read(dir), before)
})

test('stale --expect-at conflicts and leaves the file byte-identical', async () => {
  const dir = vault('registry-stale')
  seed(dir, [ROW_AAAA])
  const before = read(dir)

  const result = await cli(upsertArgs(dir, 'aaaa', expectAt('2026-01-01 09:00 -0500')))
  assert.equal(result.code, 3)
  assert.equal(result.stdout, 'conflict: aaaa checkpoint_at 2026-01-01 10:00 -0500; expected 2026-01-01 09:00 -0500\n')
  assert.equal(read(dir), before)
})

test('--expect-at on an absent row conflicts', async () => {
  const dir = vault('registry-absent-expect')
  seed(dir, [ROW_AAAA])
  const before = read(dir)

  const result = await cli(upsertArgs(dir, 'k7f3', expectAt('2026-08-04 15:30 -0500')))
  assert.equal(result.code, 3)
  assert.equal(result.stdout, 'conflict: k7f3 no row; expected checkpoint_at 2026-08-04 15:30 -0500\n')
  assert.equal(read(dir), before)
})

test('claim of an in-progress row conflicts; --takeover succeeds', async () => {
  const dir = vault('registry-claim')
  seed(dir, [ROW_AAAA])
  const ts = '2026-01-01 10:00 -0500'

  assert.equal((await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt(ts)])).code, 0)

  const again = await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt(ts)])
  assert.equal(again.code, 3)
  assert.equal(again.stdout, 'conflict: aaaa status in-progress; expected live\n')

  const takeover = await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt(ts), '--takeover'])
  assert.equal(takeover.code, 0)
  assert.equal(takeover.stdout, 'claimed aaaa\n')
  assert.equal(JSON.parse((await cli(['get', '--vault', dir, '--id', 'aaaa'])).stdout).status, 'in-progress')
})

test('--takeover on a live row conflicts', async () => {
  const dir = vault('registry-takeover-live')
  seed(dir, [ROW_AAAA])

  const result = await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt('2026-01-01 10:00 -0500'), '--takeover'])
  assert.equal(result.code, 3)
  assert.equal(result.stdout, 'conflict: aaaa status live; expected in-progress\n')
})

test('claim and remove on a missing registry conflict', async () => {
  const dir = vault('registry-missing-file')
  const ts = '2026-01-01 10:00 -0500'

  const claim = await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt(ts)])
  assert.equal(claim.code, 3)
  assert.equal(claim.stdout, `conflict: aaaa no row; expected checkpoint_at ${ts}\n`)

  const remove = await cli(['remove', '--vault', dir, '--id', 'aaaa', ...expectAt(ts)])
  assert.equal(remove.code, 3)
  assert.equal(remove.stdout, `conflict: aaaa no row; expected checkpoint_at ${ts}\n`)

  const got = await cli(['get', '--vault', dir, '--id', 'aaaa'])
  assert.equal(got.code, 4)
  assert.equal(got.stdout, 'absent: aaaa\n')
  assert.equal(existsSync(indexPath(dir)), false)
})

test('upsert on a missing registry creates the header', async () => {
  const dir = vault('registry-create')

  assert.equal((await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))).code, 0)

  const text = read(dir)
  assert.ok(text.startsWith(`${TITLE}\n\n${HEADER}\n${SEPARATOR}\n`))
  assert.ok(text.includes('| k7f3 | 2026-08-04 15:30 -0500 | live | EIS 2.0 |'))
})

test('duplicate rows for one id refuse to write', async () => {
  const dir = vault('registry-duplicate')
  seed(dir, [ROW_AAAA, ROW_AAAA])
  const before = read(dir)

  const result = await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))
  assert.equal(result.code, 1)
  assert.equal(result.stdout, 'duplicate rows for aaaa\n')
  assert.equal(read(dir), before)

  const got = await cli(['get', '--vault', dir, '--id', 'aaaa'])
  assert.equal(got.code, 1)
  assert.equal(got.stdout, 'duplicate rows for aaaa\n')
})

test('upsert fails when the header lacks a column it must write', async () => {
  const dir = vault('registry-short-header')
  writeFileSync(indexPath(dir), `# Checkpoints\n\n| id | checkpoint_at | status |\n|----|---------------|--------|\n`)
  const before = read(dir)

  const result = await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))
  assert.equal(result.code, 1)
  assert.equal(result.stdout, 'index header lacks a "project" column\n')
  assert.equal(read(dir), before)
})

test('usage errors exit 2', async () => {
  const dir = vault('registry-usage')
  seed(dir, [ROW_AAAA])

  const badStatus = await cli(upsertArgs(dir, 'k7f3', [...EXPECT_ABSENT, '--status', 'parked']))
  assert.equal(badStatus.code, 2)

  const bothExpects = await cli(upsertArgs(dir, 'k7f3', [...EXPECT_ABSENT, ...expectAt('2026-01-01 10:00 -0500')]))
  assert.equal(bothExpects.code, 2)

  const neitherExpect = await cli(upsertArgs(dir, 'k7f3', []))
  assert.equal(neitherExpect.code, 2)

  const noVault = await cli(['mint'])
  assert.equal(noVault.code, 2)

  const badId = await cli(['get', '--vault', dir, '--id', 'k7f'])
  assert.equal(badId.code, 2)

  const unknownCommand = await cli(['frobnicate', '--vault', dir])
  assert.equal(unknownCommand.code, 2)

  const unknownFlag = await cli(['mint', '--vault', dir, '--nope'])
  assert.equal(unknownFlag.code, 2)
})

test('mint excludes registry ids and _RESUME-*.md filenames, skipping dot-dirs', async () => {
  const dir = vault('registry-mint')
  seed(dir, [ROW_AAAA, ROW_BBBB])
  mkdirSync(join(dir, 'Old', 'Session Logs'), { recursive: true })
  writeFileSync(join(dir, 'Old', 'Session Logs', '_RESUME-dddd.md'), '')
  writeFileSync(join(dir, 'Old', 'Session Logs', '_RESUME-eeee.md'), '')
  writeFileSync(join(dir, 'Old', 'Session Logs', '_RESUME.md'), '')
  mkdirSync(join(dir, '.obsidian'), { recursive: true })
  writeFileSync(join(dir, '.obsidian', '_RESUME-ffff.md'), '')

  assert.deepEqual([...collectResumeIds(dir)].sort(), ['aaaa', 'bbbb', 'dddd', 'eeee'])

  const taken = new Set(['aaaa', 'bbbb', 'dddd', 'eeee'])
  for (let i = 0; i < 25; i += 1) {
    const result = await cli(['mint', '--vault', dir])
    assert.equal(result.code, 0)
    const id = result.stdout.trim()
    assert.match(id, /^[23456789abcdefghjkmnpqrstuvwxyz]{4}$/)
    assert.ok(!taken.has(id))
  }
  assert.equal(existsSync(indexPath(dir)), true)
})

test('mintId retries past taken ids', () => {
  let calls = 0
  const stubborn = {
    has: () => {
      calls += 1
      return calls <= 5
    },
  }
  const id = mintId(stubborn)
  assert.equal(calls, 6)
  assert.match(id, /^[23456789abcdefghjkmnpqrstuvwxyz]{4}$/)
})

test('mint does not write', async () => {
  const dir = vault('registry-mint-readonly')
  seed(dir, [ROW_AAAA])
  const before = read(dir)

  assert.equal((await cli(['mint', '--vault', dir])).code, 0)
  assert.equal(read(dir), before)
})

test('20 parallel upserts all land and keep pre-existing rows intact', async () => {
  const dir = vault('registry-parallel-upsert')
  seed(dir, [ROW_AAAA, ROW_BBBB])
  const ids = Array.from({ length: 20 }, (_, i) => `t${ALPHABET[i]}${ALPHABET[(i * 3) % ALPHABET.length]}${ALPHABET[(i * 7) % ALPHABET.length]}`)

  const results = await Promise.all(
    ids.map((id) => cli(upsertArgs(dir, id, EXPECT_ABSENT), { env: { ...process.env, CHECKPOINT_LOCK_TIMEOUT_MS: '15000' } })),
  )

  assert.deepEqual(results.map((result) => result.code), ids.map(() => 0))
  const text = read(dir)
  for (const id of ids) {
    assert.equal(text.split('\n').filter((line) => line.includes(`| ${id} |`)).length, 1, `missing row for ${id}`)
  }
  assert.ok(text.includes(ROW_AAAA))
  assert.ok(text.includes(ROW_BBBB))
  assert.ok(text.includes(TRAILING))
  assert.equal(text.split('\n').filter((line) => line.trimStart().startsWith('|') && !line.includes('---')).length, 23)
})

test('parallel claims of one live id: exactly one winner', async () => {
  const dir = vault('registry-parallel-claim')
  seed(dir, [ROW_AAAA])
  const ts = '2026-01-01 10:00 -0500'

  const results = await Promise.all(
    Array.from({ length: 4 }, () => cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt(ts)])),
  )

  assert.equal(results.filter((result) => result.code === 0).length, 1)
  assert.equal(results.filter((result) => result.code === 3).length, 3)
  assert.equal(JSON.parse((await cli(['get', '--vault', dir, '--id', 'aaaa'])).stdout).status, 'in-progress')
})

test('a held lock times out, names the holder and never deletes the lock', async () => {
  const dir = vault('registry-lock')
  seed(dir, [ROW_AAAA])
  const before = read(dir)
  const lockPath = join(dir, '._CHECKPOINTS.md.lock')
  const holder = { pid: 4242, host: 'test-host', at: '2026-01-01T00:00:00.000Z' }
  writeFileSync(lockPath, JSON.stringify(holder))

  const result = await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT), {
    env: { ...process.env, CHECKPOINT_LOCK_TIMEOUT_MS: '200' },
  })

  assert.equal(result.code, 1)
  assert.equal(result.stdout, `lock ${lockPath} held by pid 4242 since 2026-01-01T00:00:00.000Z; delete it only if that process is gone\n`)
  assert.equal(read(dir), before)
  assert.equal(readFileSync(lockPath, 'utf8'), JSON.stringify(holder))
})

test('a malformed lock file still reports a timeout without deleting it', async () => {
  const dir = vault('registry-lock-malformed')
  seed(dir, [ROW_AAAA])
  const lockPath = join(dir, '._CHECKPOINTS.md.lock')
  writeFileSync(lockPath, 'not json')

  const result = await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT), {
    env: { ...process.env, CHECKPOINT_LOCK_TIMEOUT_MS: '150' },
  })

  assert.equal(result.code, 1)
  assert.equal(result.stdout, `lock ${lockPath} held by pid unknown since unknown; delete it only if that process is gone\n`)
  assert.equal(existsSync(lockPath), true)
})

test('normal runs leave no lock or temp files behind', async () => {
  const dir = vault('registry-clean')
  seed(dir, [ROW_AAAA])
  const ts = '2026-01-01 10:00 -0500'

  assert.equal((await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))).code, 0)
  assert.equal((await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'k7f3', ...expectAt('2026-08-04 15:30 -0500')])).code, 0)
  assert.equal((await cli(['get', '--vault', dir, '--id', 'k7f3'])).code, 0)
  assert.equal((await cli(['remove', '--vault', dir, '--id', 'aaaa', ...expectAt(ts)])).code, 0)
  assert.equal((await cli(['mint', '--vault', dir])).code, 0)
  assert.equal((await cli(upsertArgs(dir, 'aaaa', EXPECT_ABSENT))).code, 0)

  const leftovers = readdirSync(dir).filter((name) => name.endsWith('.tmp') || name.endsWith('.lock'))
  assert.deepEqual(leftovers, [])
})

test('CRLF registries keep their line endings outside the changed row', async () => {
  const dir = vault('registry-crlf')
  const crlf = `${PREAMBLE}${ROW_AAAA}\n${TRAILING}`.replaceAll('\n', '\r\n')
  writeFileSync(indexPath(dir), crlf)

  assert.equal((await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))).code, 0)

  const text = read(dir)
  assert.ok(text.includes(`${ROW_AAAA}\r\n`))
  assert.ok(text.includes('\r\ntrailing text\r\n'))
  assert.ok(text.includes('| k7f3 | 2026-08-04 15:30 -0500 | live | EIS 2.0 |'))
})

const AAAA_AT = SEEDED.aaaa
const readPointerFile = (path) => readFileSync(path, 'utf8')
const leftovers = (dir) => readdirSync(dir, { recursive: true }).filter((name) => String(name).endsWith('.tmp') || String(name).endsWith('.lock'))

test('a stale writer cannot overwrite the winner’s pointer after both read the same row', async () => {
  const dir = vault('registry-pointer-race')
  seed(dir, [ROW_AAAA])

  const winner = await cli(upsertArgs(dir, 'aaaa', expectAt(AAAA_AT), 'NEXT: winner'))
  assert.equal(winner.code, 0)
  const won = readPointerFile(pointerFile(dir, 'aaaa'))

  const loser = await cli(upsertArgs(dir, 'aaaa', expectAt(AAAA_AT), 'NEXT: loser'))
  assert.equal(loser.code, 3)
  assert.equal(readPointerFile(pointerFile(dir, 'aaaa')), won)
  assert.ok(won.includes('NEXT: winner'))
})

test('parallel re-checkpoints of one id: one winner, and its pointer and row agree', async () => {
  const dir = vault('registry-pointer-parallel')
  seed(dir, [ROW_AAAA])
  const env = { ...process.env, CHECKPOINT_LOCK_TIMEOUT_MS: '15000' }

  const results = await Promise.all(
    Array.from({ length: 6 }, (_, i) => cli(upsertArgs(dir, 'aaaa', expectAt(AAAA_AT), `NEXT: writer ${i}`), { env })),
  )

  const winners = results.flatMap((result, i) => (result.code === 0 ? [i] : []))
  assert.equal(winners.length, 1)
  assert.equal(results.filter((result) => result.code === 3).length, 5)
  const pointer = readPointerFile(pointerFile(dir, 'aaaa'))
  assert.ok(pointer.includes(`NEXT: writer ${winners[0]}\n`))
  assert.ok(pointer.includes(`checkpoint_at: ${NEW_AT}`))
  assert.equal(JSON.parse((await cli(['get', '--vault', dir, '--id', 'aaaa'])).stdout).checkpoint_at, NEW_AT)
  assert.equal(existsSync(pointerFile(dir, 'aaaa', 'Old')), false)
  assert.deepEqual(leftovers(dir), [])
})

test('a pointer written outside the lock is a conflict, not overwritten', async () => {
  const dir = vault('registry-pointer-unlocked')
  seed(dir, [ROW_AAAA])
  const rogue = pointerText('aaaa', '2026-02-02 08:00 -0500', { project: 'Old', body: 'NEXT: rogue' })
  writeFileSync(pointerFile(dir, 'aaaa', 'Old'), rogue)
  const before = read(dir)

  const result = await cli(upsertArgs(dir, 'aaaa', expectAt(AAAA_AT)))
  assert.equal(result.code, 3)
  assert.equal(result.stdout, `conflict: aaaa pointer on disk has checkpoint_at 2026-02-02 08:00 -0500; expected ${AAAA_AT}\n`)
  assert.equal(readPointerFile(pointerFile(dir, 'aaaa', 'Old')), rogue)
  assert.equal(read(dir), before)
  assert.equal(existsSync(pointerFile(dir, 'aaaa')), false)
})

test('--expect-absent refuses an unregistered pointer that already exists', async () => {
  const dir = vault('registry-pointer-orphan')
  seed(dir, [ROW_AAAA])
  const orphan = pointerText('k7f3', '2026-03-03 08:00 -0500')
  writeFileSync(pointerFile(dir, 'k7f3'), orphan)
  const before = read(dir)

  const result = await cli(upsertArgs(dir, 'k7f3', EXPECT_ABSENT))
  assert.equal(result.code, 3)
  assert.equal(readPointerFile(pointerFile(dir, 'k7f3')), orphan)
  assert.equal(read(dir), before)
})

test('a staged pointer that disagrees with the row, or is the pointer itself, writes nothing', async () => {
  const dir = vault('registry-pointer-staged')
  seed(dir, [ROW_AAAA])
  const before = read(dir)

  const args = upsertArgs(dir, 'k7f3', EXPECT_ABSENT)
  args[args.indexOf('--pointer-from') + 1] = stage(pointerText('k7f3', '2026-09-09 09:00 -0500'))
  const wrongAt = await cli(args)
  assert.equal(wrongAt.code, 2)

  const resumed = upsertArgs(dir, 'k7f3', EXPECT_ABSENT)
  resumed[resumed.indexOf('--pointer-from') + 1] = stage(pointerText('k7f3', NEW_AT).replace('status: live\n', 'status: live\nresumed_at: x\n'))
  assert.equal((await cli(resumed)).code, 2)

  writeFileSync(pointerFile(dir, 'k7f3'), pointerText('k7f3', NEW_AT))
  const self = upsertArgs(dir, 'k7f3', expectAt(NEW_AT))
  self[self.indexOf('--pointer-from') + 1] = pointerFile(dir, 'k7f3')
  assert.equal((await cli(self)).code, 2)

  const noStage = upsertArgs(dir, 'q9m2', EXPECT_ABSENT)
  noStage.splice(noStage.indexOf('--pointer-from'), 2)
  assert.equal((await cli(noStage)).code, 2)

  assert.equal(read(dir), before)
})

test('a pointer path outside the vault or for another id is refused', async () => {
  const dir = vault('registry-pointer-path')
  seed(dir, [ROW_AAAA])
  for (const pointer of ['../escape/_RESUME-k7f3.md', '/tmp/_RESUME-k7f3.md', 'EIS 2.0/Session Logs/_RESUME-q9m2.md']) {
    const args = upsertArgs(dir, 'k7f3', EXPECT_ABSENT)
    args[args.indexOf('--pointer') + 1] = pointer
    assert.equal((await cli(args)).code, 2, pointer)
  }
})

test('claim flips the pointer to in-progress with resumed_at, together with the row', async () => {
  const dir = vault('registry-claim-pointer')
  seed(dir, [ROW_AAAA])

  assert.equal((await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt(AAAA_AT)])).code, 0)
  const pointer = readPointerFile(pointerFile(dir, 'aaaa', 'Old'))
  assert.ok(pointer.includes(`status: in-progress\nresumed_at: ${RESUMED}\n`))
  assert.ok(!pointer.includes('status: live'))
  assert.ok(pointer.includes('NEXT: carry on'))

  const later = '2026-08-06 10:00 -0500'
  assert.equal((await cli(['claim', '--resumed-at', later, '--vault', dir, '--id', 'aaaa', ...expectAt(AAAA_AT), '--takeover'])).code, 0)
  const taken = readPointerFile(pointerFile(dir, 'aaaa', 'Old'))
  assert.equal(taken.split('\n').filter((line) => line.startsWith('resumed_at:')).length, 1)
  assert.ok(taken.includes(`resumed_at: ${later}\n`))
})

test('claim refuses a missing pointer or one that disagrees with the row, and writes nothing', async () => {
  const dir = vault('registry-claim-mismatch')
  seed(dir, [ROW_AAAA, ROW_BBBB])
  const drifted = pointerText('aaaa', '2026-04-04 08:00 -0500', { project: 'Old' })
  writeFileSync(pointerFile(dir, 'aaaa', 'Old'), drifted)
  rmSync(pointerFile(dir, 'bbbb', 'Old'))
  const before = read(dir)

  const mismatch = await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt(AAAA_AT)])
  assert.equal(mismatch.code, 3)
  assert.equal(readPointerFile(pointerFile(dir, 'aaaa', 'Old')), drifted)

  const missing = await cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'bbbb', ...expectAt(SEEDED.bbbb)])
  assert.equal(missing.code, 3)
  assert.equal(missing.stdout, 'conflict: bbbb pointer Old/Session Logs/_RESUME-bbbb.md is missing\n')

  assert.equal(read(dir), before)
  assert.equal((await cli(['claim', '--vault', dir, '--id', 'aaaa', ...expectAt(AAAA_AT)])).code, 2)
})

test('a claim racing a re-checkpoint: one wins and the pointer matches the row', async () => {
  const env = { ...process.env, CHECKPOINT_LOCK_TIMEOUT_MS: '15000' }
  for (let round = 0; round < 5; round += 1) {
    const dir = vault('registry-claim-vs-upsert')
    seed(dir, [ROW_AAAA])
    const [claimed, upserted] = await Promise.all([
      cli(['claim', '--resumed-at', RESUMED, '--vault', dir, '--id', 'aaaa', ...expectAt(AAAA_AT)], { env }),
      cli(upsertArgs(dir, 'aaaa', expectAt(AAAA_AT), 'NEXT: rewritten'), { env }),
    ])
    assert.equal([claimed.code, upserted.code].filter((code) => code === 0).length >= 1, true)
    const row = JSON.parse((await cli(['get', '--vault', dir, '--id', 'aaaa'])).stdout)
    const pointer = readPointerFile(join(dir, row.pointer))
    assert.ok(pointer.includes(`checkpoint_at: ${row.checkpoint_at}\n`))
    assert.ok(pointer.includes(`status: ${row.status}\n`))
  }
})

test('remove deletes row and pointer together; a newer pointer blocks it', async () => {
  const dir = vault('registry-remove-pointer')
  seed(dir, [ROW_AAAA, ROW_BBBB])

  const removed = await cli(['remove', '--vault', dir, '--id', 'aaaa', ...expectAt(AAAA_AT)])
  assert.equal(removed.code, 0)
  assert.equal(removed.stdout, 'removed aaaa\n')
  assert.equal(existsSync(pointerFile(dir, 'aaaa', 'Old')), false)

  const newer = pointerText('bbbb', '2026-05-05 08:00 -0500', { project: 'Old' })
  writeFileSync(pointerFile(dir, 'bbbb', 'Old'), newer)
  const before = read(dir)
  const blocked = await cli(['remove', '--vault', dir, '--id', 'bbbb', ...expectAt(SEEDED.bbbb)])
  assert.equal(blocked.code, 3)
  assert.equal(readPointerFile(pointerFile(dir, 'bbbb', 'Old')), newer)
  assert.equal(read(dir), before)

  rmSync(pointerFile(dir, 'bbbb', 'Old'))
  const gone = await cli(['remove', '--vault', dir, '--id', 'bbbb', ...expectAt(SEEDED.bbbb)])
  assert.equal(gone.code, 0)
  assert.equal(gone.stdout, 'removed bbbb (pointer was already missing)\n')
})

test('parallel finish and re-checkpoint: never a row without its pointer', async () => {
  const env = { ...process.env, CHECKPOINT_LOCK_TIMEOUT_MS: '15000' }
  for (let round = 0; round < 5; round += 1) {
    const dir = vault('registry-remove-vs-upsert')
    seed(dir, [ROW_AAAA])
    const results = await Promise.all([
      cli(['remove', '--vault', dir, '--id', 'aaaa', ...expectAt(AAAA_AT)], { env }),
      cli(upsertArgs(dir, 'aaaa', expectAt(AAAA_AT), 'NEXT: kept'), { env }),
    ])
    assert.deepEqual(results.map((result) => result.code).sort(), [0, 3])
    const got = await cli(['get', '--vault', dir, '--id', 'aaaa'])
    if (got.code === 4) {
      assert.equal(existsSync(pointerFile(dir, 'aaaa')), false)
      assert.equal(existsSync(pointerFile(dir, 'aaaa', 'Old')), false)
    } else {
      assert.ok(readPointerFile(join(dir, JSON.parse(got.stdout).pointer)).includes('NEXT: kept'))
    }
  }
})
