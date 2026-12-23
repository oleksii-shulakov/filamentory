// Minimal reference sync server for the filament catalogue.
// No dependencies: Node 20+.  Run:  TOKEN=secret PORT=8787 node server.mjs
// Stores everything in data.json next to this file. Swap for SQLite/Postgres or ASP.NET Core
// whenever you like: the whole protocol is the single POST /sync described below.
//
//   POST /sync   Authorization: Bearer <TOKEN>
//   { since: number, changes: Spool[] }  →  { serverTime: number, changes: Spool[] }
//
// Each stored record keeps the client's fields plus `serverTime` (when the server accepted it).
// Last writer wins by `updatedAt`.

import { createServer } from 'node:http'
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const PORT = Number(process.env.PORT || 8787)
const TOKEN = process.env.TOKEN || ''
const FILE = process.env.DATA_FILE || join(dirname(fileURLToPath(import.meta.url)), 'data.json')

let store = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { spools: {} }
let clock = Math.max(0, ...Object.values(store.spools).map((r) => r.serverTime || 0))
const now = () => (clock = Math.max(clock + 1, Date.now()))

function persist() {
  writeFileSync(FILE + '.tmp', JSON.stringify(store))
  renameSync(FILE + '.tmp', FILE)
}

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

createServer((req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204)
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true })
  if (req.method !== 'POST' || req.url !== '/sync') return send(res, 404, { error: 'not found' })
  if (TOKEN && req.headers.authorization !== 'Bearer ' + TOKEN) return send(res, 401, { error: 'unauthorized' })

  let raw = ''
  req.on('data', (c) => {
    raw += c
    if (raw.length > 5e6) req.destroy()
  })
  req.on('end', () => {
    let body
    try {
      body = JSON.parse(raw || '{}')
    } catch {
      return send(res, 400, { error: 'bad json' })
    }
    const since = Number(body.since) || 0
    const incoming = Array.isArray(body.changes) ? body.changes : []
    const accepted = new Set()
    for (const r of incoming) {
      if (!r || typeof r.id !== 'string' || typeof r.updatedAt !== 'number') continue
      const cur = store.spools[r.id]
      if (!cur || cur.updatedAt < r.updatedAt) {
        store.spools[r.id] = { ...r, serverTime: now() }
        accepted.add(r.id)
      }
    }
    if (accepted.size) persist()
    // Everything newer than the client's cursor, minus what this client just sent us.
    const changes = Object.values(store.spools)
      .filter((r) => r.serverTime > since && !accepted.has(r.id))
      .map(({ serverTime: _s, ...r }) => r)
    send(res, 200, { serverTime: clock || Date.now(), changes })
  })
}).listen(PORT, () => console.log(`filament sync server on :${PORT}${TOKEN ? ' (token required)' : ''}`))
