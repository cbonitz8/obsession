#!/usr/bin/env node
import { randomInt } from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, resolve, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz'
const ID_PATTERN = /^[23456789abcdefghjkmnpqrstuvwxyz]{4}$/
const RESUME_FILE = /^_RESUME-([23456789abcdefghjkmnpqrstuvwxyz]{4})\.md$/
const REQUIRED_COLUMNS = ['id', 'checkpoint_at', 'status']
const STATUSES = ['live', 'in-progress']
const LOCK_RETRY_MS = 50
const DEFAULT_LOCK_TIMEOUT_MS = 5000
const INDEX_TITLE = '# Checkpoints — resume registry (authoritative; do not hand-edit ids)'
const INDEX_HEADER = '| id | checkpoint_at | status | project | session_log | pointer |'
const INDEX_SEPARATOR = '|----|---------------|--------|---------|-------------|---------|'
const USAGE = 'usage: registry.mjs <mint|upsert|claim|remove|get> --vault <vault-root> [options]'

class UsageError extends Error {}
class ConflictError extends Error {}
class AbsentError extends Error {}
class DataError extends Error {}
class LockError extends Error {}

const usage = (message) => new UsageError(message)

const OPTIONS = {
  vault: { type: 'string' },
  id: { type: 'string' },
  'checkpoint-at': { type: 'string' },
  status: { type: 'string' },
  project: { type: 'string' },
  'session-log': { type: 'string' },
  pointer: { type: 'string' },
  'expect-absent': { type: 'boolean' },
  'expect-at': { type: 'string' },
  takeover: { type: 'boolean' },
  'pointer-from': { type: 'string' },
  'resumed-at': { type: 'string' },
}

function lockTimeoutMs() {
  const raw = process.env.CHECKPOINT_LOCK_TIMEOUT_MS
  if (raw === undefined) return DEFAULT_LOCK_TIMEOUT_MS
  const ms = Number(raw)
  if (!Number.isFinite(ms) || ms < 0) throw usage(`CHECKPOINT_LOCK_TIMEOUT_MS must be a non-negative number, got "${raw}"`)
  return ms
}

const deferSignalUntilUnlocked = () => {
  process.exitCode = 130
}

function readLockHolder(path) {
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function heldMessage(path) {
  const holder = readLockHolder(path)
  const pid = holder !== null && holder.pid !== undefined ? holder.pid : 'unknown'
  const at = holder !== null && holder.at !== undefined ? holder.at : 'unknown'
  return `lock ${path} held by pid ${pid} since ${at}; delete it only if that process is gone`
}

async function withLock(path, work) {
  const deadline = Date.now() + lockTimeoutMs()
  let fd
  for (;;) {
    try {
      fd = openSync(path, 'wx')
      break
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      if (Date.now() >= deadline) throw new LockError(heldMessage(path))
      await sleep(LOCK_RETRY_MS)
    }
  }
  try {
    writeFileSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), at: new Date().toISOString() }))
  } finally {
    closeSync(fd)
  }
  process.on('SIGINT', deferSignalUntilUnlocked)
  process.on('SIGTERM', deferSignalUntilUnlocked)
  try {
    return await work()
  } finally {
    rmSync(path, { force: true })
    process.off('SIGINT', deferSignalUntilUnlocked)
    process.off('SIGTERM', deferSignalUntilUnlocked)
  }
}

function isSeparator(line) {
  const cells = splitCells(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

function splitCells(line) {
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells = []
  let cell = ''
  for (let i = 0; i < body.length; i += 1) {
    const char = body[i]
    if (char === '\\' && body[i + 1] === '|') {
      cell += '\\|'
      i += 1
      continue
    }
    if (char === '|') {
      cells.push(cell)
      cell = ''
      continue
    }
    cell += char
  }
  cells.push(cell)
  return cells.map((value) => value.trim())
}

const unescapeCell = (value) => value.replace(/\\\|/g, '|')
const escapeCell = (value) => String(value).replace(/\|/g, '\\|')

function parseIndex(text) {
  const lines = text.split('\n')
  const eol = text.includes('\r\n') ? '\r' : ''
  const headerIndex = lines.findIndex((line) => {
    if (!line.trimStart().startsWith('|')) return false
    const cells = splitCells(line).map((cell) => cell.toLowerCase())
    return REQUIRED_COLUMNS.every((column) => cells.includes(column))
  })
  if (headerIndex === -1) return null
  const columns = splitCells(lines[headerIndex]).map((cell) => cell.toLowerCase())
  let first = headerIndex + 1
  if (first < lines.length && isSeparator(lines[first])) first += 1
  let end = first
  while (end < lines.length && lines[end].trimStart().startsWith('|')) end += 1
  const rows = []
  for (let i = first; i < end; i += 1) {
    const cells = splitCells(lines[i])
    const values = {}
    columns.forEach((column, index) => {
      values[column] = unescapeCell(index < cells.length ? cells[index] : '')
    })
    rows.push({ line: lines[i], values })
  }
  return { lines, columns, first, end, rows, eol }
}

function emptyIndex() {
  return parseIndex(`${INDEX_TITLE}\n\n${INDEX_HEADER}\n${INDEX_SEPARATOR}\n`)
}

function renderRow(columns, values, eol) {
  const cells = columns.map((column) => escapeCell(values[column]))
  return `| ${cells.join(' | ')} |${eol}`
}

function serialize(parsed, rows) {
  return [...parsed.lines.slice(0, parsed.first), ...rows, ...parsed.lines.slice(parsed.end)].join('\n')
}

function readIndex(path) {
  if (!existsSync(path)) return null
  return parseIndex(readFileSync(path, 'utf8'))
}

function assertNoDuplicates(parsed) {
  const seen = new Set()
  for (const row of parsed.rows) {
    const id = row.values.id
    if (id === '') continue
    if (seen.has(id)) throw new DataError(`duplicate rows for ${id}`)
    seen.add(id)
  }
}

const rowsFor = (parsed, id) => parsed.rows.filter((row) => row.values.id === id)

const describeRow = (row) => `row present (status ${row.values.status}, checkpoint_at ${row.values.checkpoint_at})`

function requireId(values) {
  const id = required(values, 'id')
  if (!ID_PATTERN.test(id)) throw usage(`--id must be 4 characters from "${ALPHABET}", got "${id}"`)
  return id
}

function required(values, name) {
  const value = values[name]
  if (value === undefined) throw usage(`--${name} is required`)
  return value
}

function writeAtomic(path, text) {
  const temp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomInt(2 ** 31).toString(36)}.tmp`)
  try {
    writeFileSync(temp, text, { flag: 'wx' })
    renameSync(temp, path)
  } catch (err) {
    rmSync(temp, { force: true })
    throw err
  }
}

function pointerPath(vault, id, relative) {
  const clean = normalize(relative)
  if (isAbsolute(relative) || clean.split(sep).includes('..') || basename(clean) !== `_RESUME-${id}.md`) {
    throw usage(`--pointer must be a vault-relative path ending in _RESUME-${id}.md, got "${relative}"`)
  }
  const path = resolve(vault, clean)
  if (!path.startsWith(resolve(vault) + sep)) throw usage(`--pointer escapes the vault: "${relative}"`)
  return path
}

function frontmatterBounds(lines) {
  if (lines.length === 0 || lines[0].replace(/\r$/, '') !== '---') return null
  const close = lines.findIndex((line, i) => i > 0 && line.replace(/\r$/, '') === '---')
  return close === -1 ? null : close
}

const FIELD = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/

function fieldValue(raw) {
  const value = raw.replace(/\r$/, '').trim()
  const quoted = /^(["'])(.*)\1$/.exec(value)
  if (quoted !== null) return quoted[2]
  return value.replace(/\s+#.*$/, '')
}

export function pointerFields(text) {
  const lines = text.split('\n')
  const close = frontmatterBounds(lines)
  if (close === null) return null
  const fields = {}
  for (const line of lines.slice(1, close)) {
    const match = FIELD.exec(line)
    if (match !== null && !Object.hasOwn(fields, match[1])) fields[match[1]] = fieldValue(match[2])
  }
  return fields
}

function readPointer(path) {
  if (!existsSync(path)) return null
  const fields = pointerFields(readFileSync(path, 'utf8'))
  if (fields === null) throw new DataError(`pointer ${path} has no frontmatter`)
  return fields
}

function requirePointerAt(id, path, expectAt) {
  const onDisk = readPointer(path)
  if (onDisk !== null && onDisk.checkpoint_at !== expectAt) {
    throw new ConflictError(`conflict: ${id} pointer on disk has checkpoint_at ${onDisk.checkpoint_at}; expected ${expectAt}`)
  }
  return onDisk
}

function stagedPointer(path, destination, expected) {
  if (!existsSync(path)) throw usage(`--pointer-from file not found: ${path}`)
  if (resolve(path) === destination) throw usage('--pointer-from must be a staged copy, not the pointer itself')
  const text = readFileSync(path, 'utf8')
  const fields = pointerFields(text)
  if (fields === null) throw usage(`--pointer-from ${path} has no frontmatter`)
  for (const [key, value] of Object.entries(expected)) {
    if (fields[key] !== value) throw usage(`--pointer-from ${key} is "${fields[key]}", but the row says "${value}"`)
  }
  if (expected.status === 'live' && Object.hasOwn(fields, 'resumed_at')) throw usage('a live pointer carries no resumed_at')
  return text
}

function withClaim(text, resumedAt) {
  const lines = text.split('\n')
  const close = frontmatterBounds(lines)
  const cr = lines[0].endsWith('\r') ? '\r' : ''
  const head = lines.slice(0, close).filter((line) => !/^resumed_at:/.test(line))
  const at = head.findIndex((line) => /^status:/.test(line))
  if (at === -1) throw new DataError('pointer frontmatter has no status line')
  head.splice(at, 1, `status: in-progress${cr}`, `resumed_at: ${resumedAt}${cr}`)
  return [...head, ...lines.slice(close)].join('\n')
}

export function collectResumeIds(root) {
  const ids = new Set()
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch (err) {
      if (err.code === 'ENOENT') return
      throw err
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(path)
        continue
      }
      if (!entry.isFile()) continue
      const match = RESUME_FILE.exec(entry.name)
      if (match !== null) ids.add(match[1])
    }
  }
  walk(root)
  return ids
}

export function mintId(taken) {
  for (let attempt = 0; attempt < 100000; attempt += 1) {
    let id = ''
    for (let char = 0; char < 4; char += 1) id += ALPHABET[randomInt(ALPHABET.length)]
    if (!taken.has(id)) return id
  }
  throw new DataError('could not mint an unused id')
}

function mint(vault, indexPath) {
  const taken = collectResumeIds(vault)
  const parsed = readIndex(indexPath)
  if (parsed !== null) {
    for (const row of parsed.rows) taken.add(row.values.id)
  }
  process.stdout.write(`${mintId(taken)}\n`)
}

function buildValues(columns, provided, previous) {
  const values = {}
  for (const column of columns) {
    if (Object.hasOwn(provided, column)) {
      values[column] = provided[column]
      continue
    }
    values[column] = previous === null ? '' : previous.values[column]
  }
  return values
}

async function upsert(vault, indexPath, lockPath, values) {
  const id = requireId(values)
  const checkpointAt = required(values, 'checkpoint-at')
  const status = required(values, 'status')
  if (!STATUSES.includes(status)) throw usage(`--status must be one of ${STATUSES.join(', ')}, got "${status}"`)
  const project = required(values, 'project')
  const sessionLog = required(values, 'session-log')
  const pointer = required(values, 'pointer')
  const expectAbsent = values['expect-absent'] === true
  const expectAt = values['expect-at']
  if (expectAbsent === (expectAt !== undefined)) throw usage('pass exactly one of --expect-absent or --expect-at <ts>')
  const destination = pointerPath(vault, id, pointer)
  const staged = stagedPointer(required(values, 'pointer-from'), destination, { id, project, checkpoint_at: checkpointAt, status })

  await withLock(lockPath, () => {
    const parsed = readIndex(indexPath) ?? emptyIndex()
    assertNoDuplicates(parsed)
    for (const column of ['project', 'session_log', 'pointer']) {
      if (!parsed.columns.includes(column)) throw new DataError(`index header lacks a "${column}" column`)
    }
    const existing = rowsFor(parsed, id)
    if (expectAbsent) {
      if (existing.length > 0) throw new ConflictError(`conflict: ${id} ${describeRow(existing[0])}; expected absent`)
    } else {
      if (existing.length === 0) throw new ConflictError(`conflict: ${id} no row; expected checkpoint_at ${expectAt}`)
      if (existing[0].values.checkpoint_at !== expectAt) {
        throw new ConflictError(`conflict: ${id} checkpoint_at ${existing[0].values.checkpoint_at}; expected ${expectAt}`)
      }
    }
    const previous = existing.length > 0 ? existing[0] : null
    const previousPath = previous === null || previous.values.pointer === '' ? destination : pointerPath(vault, id, previous.values.pointer)
    if (expectAbsent) {
      if (existsSync(destination)) throw new ConflictError(`conflict: ${id} pointer ${pointer} already exists with no row; expected absent`)
    } else {
      requirePointerAt(id, previousPath, expectAt)
      if (previousPath !== destination) requirePointerAt(id, destination, expectAt)
    }
    if (!existsSync(dirname(destination))) throw new DataError(`pointer folder ${dirname(destination)} does not exist`)
    writeAtomic(destination, staged)
    if (previousPath !== destination) rmSync(previousPath, { force: true })
    const row = buildValues(parsed.columns, { id, checkpoint_at: checkpointAt, status, project, session_log: sessionLog, pointer }, previous)
    const others = parsed.rows.filter((candidate) => candidate.values.id !== id).map((candidate) => candidate.line)
    writeAtomic(indexPath, serialize(parsed, [renderRow(parsed.columns, row, parsed.eol), ...others]))
  })
  process.stdout.write(`upserted ${id}\n`)
}

async function claim(vault, indexPath, lockPath, values) {
  const id = requireId(values)
  const expectAt = required(values, 'expect-at')
  const resumedAt = required(values, 'resumed-at')
  const takeover = values.takeover === true

  await withLock(lockPath, () => {
    const parsed = readIndex(indexPath)
    if (parsed === null) throw new ConflictError(`conflict: ${id} no row; expected checkpoint_at ${expectAt}`)
    assertNoDuplicates(parsed)
    const existing = rowsFor(parsed, id)
    if (existing.length === 0) throw new ConflictError(`conflict: ${id} no row; expected checkpoint_at ${expectAt}`)
    const row = existing[0]
    if (row.values.checkpoint_at !== expectAt) {
      throw new ConflictError(`conflict: ${id} checkpoint_at ${row.values.checkpoint_at}; expected ${expectAt}`)
    }
    if (takeover) {
      if (row.values.status !== 'in-progress') {
        throw new ConflictError(`conflict: ${id} status ${row.values.status}; expected in-progress`)
      }
    } else {
      if (row.values.status !== 'live') throw new ConflictError(`conflict: ${id} status ${row.values.status}; expected live`)
    }
    const path = pointerPath(vault, id, row.values.pointer)
    const onDisk = readPointer(path)
    if (onDisk === null) throw new ConflictError(`conflict: ${id} pointer ${row.values.pointer} is missing`)
    if (onDisk.id !== id || onDisk.checkpoint_at !== expectAt || onDisk.status !== row.values.status) {
      throw new ConflictError(`conflict: ${id} pointer says id ${onDisk.id}, checkpoint_at ${onDisk.checkpoint_at}, status ${onDisk.status}; the row says ${row.values.status} at ${expectAt}`)
    }
    writeAtomic(path, withClaim(readFileSync(path, 'utf8'), resumedAt))
    if (takeover) return
    row.values.status = 'in-progress'
    const rows = parsed.rows.map((candidate) => (candidate === row ? renderRow(parsed.columns, candidate.values, parsed.eol) : candidate.line))
    writeAtomic(indexPath, serialize(parsed, rows))
  })
  process.stdout.write(`claimed ${id}\n`)
}

async function remove(vault, indexPath, lockPath, values) {
  const id = requireId(values)
  const expectAt = required(values, 'expect-at')

  const missing = await withLock(lockPath, () => {
    const parsed = readIndex(indexPath)
    if (parsed === null) throw new ConflictError(`conflict: ${id} no row; expected checkpoint_at ${expectAt}`)
    assertNoDuplicates(parsed)
    const existing = rowsFor(parsed, id)
    if (existing.length === 0) throw new ConflictError(`conflict: ${id} no row; expected checkpoint_at ${expectAt}`)
    if (existing[0].values.checkpoint_at !== expectAt) {
      throw new ConflictError(`conflict: ${id} checkpoint_at ${existing[0].values.checkpoint_at}; expected ${expectAt}`)
    }
    const path = existing[0].values.pointer === '' ? null : pointerPath(vault, id, existing[0].values.pointer)
    const onDisk = path === null ? null : requirePointerAt(id, path, expectAt)
    if (onDisk !== null) rmSync(path)
    const rows = parsed.rows.filter((candidate) => candidate.values.id !== id).map((candidate) => candidate.line)
    writeAtomic(indexPath, serialize(parsed, rows))
    return onDisk === null
  })
  process.stdout.write(missing ? `removed ${id} (pointer was already missing)\n` : `removed ${id}\n`)
}

function get(indexPath, values) {
  const id = requireId(values)
  const parsed = readIndex(indexPath)
  if (parsed === null) throw new AbsentError(`absent: ${id}`)
  assertNoDuplicates(parsed)
  const existing = rowsFor(parsed, id)
  if (existing.length === 0) throw new AbsentError(`absent: ${id}`)
  process.stdout.write(`${JSON.stringify(existing[0].values)}\n`)
}

async function main() {
  let parsed
  try {
    parsed = parseArgs({ args: process.argv.slice(2), options: OPTIONS, allowPositionals: true, strict: true })
  } catch (err) {
    throw usage(err.message)
  }
  const command = parsed.positionals.length > 0 ? parsed.positionals[0] : undefined
  if (command === undefined) throw usage(USAGE)
  if (parsed.positionals.length > 1) throw usage(`unexpected argument "${parsed.positionals[1]}"`)
  const values = parsed.values
  const vault = values.vault
  if (vault === undefined) throw usage(`--vault <vault-root> is required\n${USAGE}`)
  if (!existsSync(vault)) throw usage(`vault not found: ${vault}`)
  const indexPath = join(vault, '_CHECKPOINTS.md')
  const lockPath = join(vault, '._CHECKPOINTS.md.lock')

  if (command === 'mint') return mint(vault, indexPath)
  if (command === 'get') return get(indexPath, values)
  if (command === 'upsert') return upsert(vault, indexPath, lockPath, values)
  if (command === 'claim') return claim(vault, indexPath, lockPath, values)
  if (command === 'remove') return remove(vault, indexPath, lockPath, values)
  throw usage(`unknown command "${command}"\n${USAGE}`)
}

function handleError(err) {
  if (err instanceof UsageError) {
    process.stderr.write(`${err.message}\n`)
    process.exit(2)
  }
  if (err instanceof ConflictError) {
    process.stdout.write(`${err.message}\n`)
    process.exit(3)
  }
  if (err instanceof AbsentError) {
    process.stdout.write(`${err.message}\n`)
    process.exit(4)
  }
  if (err instanceof LockError || err instanceof DataError) {
    process.stdout.write(`${err.message}\n`)
    process.exit(1)
  }
  process.stderr.write(`${err.stack === undefined ? err.message : err.stack}\n`)
  process.exit(1)
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch(handleError)
}
