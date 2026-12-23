import { db, getMeta, setMeta, type Spool } from './db'
import { t } from '../i18n'

/**
 * Online sync, optional. The app is fully usable without it.
 *
 * Protocol (one endpoint, easy to implement on any backend: Node, ASP.NET Core, Supabase Edge Function…):
 *
 *   POST {serverUrl}/sync
 *   Authorization: Bearer {token}
 *   { "since": <serverTime of last successful sync, ms>, "changes": [Spool, …] }
 *
 *   → 200 { "serverTime": <ms>, "changes": [Spool, …] }   // everything changed on the server after `since`
 *
 * Conflicts: last writer wins by `updatedAt`, applied on both sides.
 * Deletions travel as `deleted: 1`.
 */

export interface SyncSettings {
  serverUrl: string
  token: string
}

export interface SyncResult {
  sent: number
  received: number
  at: number
}

export async function getSyncSettings(): Promise<SyncSettings> {
  return {
    serverUrl: await getMeta('serverUrl', ''),
    token: await getMeta('token', ''),
  }
}

export async function saveSyncSettings(s: SyncSettings): Promise<void> {
  await setMeta('serverUrl', s.serverUrl.trim().replace(/\/+$/, ''))
  await setMeta('token', s.token.trim())
}

export async function lastSyncAt(): Promise<number> {
  return getMeta('lastSyncLocal', 0)
}

let running: Promise<SyncResult> | null = null

export function syncNow(): Promise<SyncResult> {
  if (!running) running = doSync().finally(() => (running = null))
  return running
}

async function doSync(): Promise<SyncResult> {
  const { serverUrl, token } = await getSyncSettings()
  if (!serverUrl) throw new Error(t('Сервер синхронізації не налаштовано'))
  const since = await getMeta('serverTime', 0)
  const outgoing = await db.spools.where('dirty').equals(1).toArray()
  const changes = outgoing.map(({ dirty: _d, ...rest }) => rest)

  const res = await fetch(serverUrl + '/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify({ since, changes }),
  })
  if (res.status === 401) throw new Error(t('Сервер відхилив токен'))
  if (!res.ok) throw new Error(t('Помилка сервера: ') + res.status)
  const body = (await res.json()) as { serverTime: number; changes: Spool[] }

  let received = 0
  await db.transaction('rw', db.spools, async () => {
    // Clear the dirty flag only on rows that were not edited again while the request was in flight.
    for (const sent of outgoing) {
      const now = await db.spools.get(sent.id)
      if (now && now.updatedAt === sent.updatedAt) await db.spools.update(sent.id, { dirty: 0 })
    }
    for (const remote of body.changes ?? []) {
      if (!remote || typeof remote.id !== 'string') continue
      const local = await db.spools.get(remote.id)
      if (!local || local.updatedAt < remote.updatedAt) {
        await db.spools.put({ ...remote, dirty: 0 })
        received++
      }
    }
  })
  await setMeta('serverTime', body.serverTime)
  const at = Date.now()
  await setMeta('lastSyncLocal', at)
  return { sent: outgoing.length, received, at }
}
