import 'fake-indexeddb/auto'
import { afterEach, it, expect, vi } from 'vitest'
import { fromFile, search, scan, clock } from '../../src/model'
import { Library, database } from '../../src/library'
import { shuffled, advance } from '../../src/player'
import { DriveReader } from '../../src/metadata'

const file = { name: 'Test File.mp3', id: 'a', size: 10, modified: '2025-05-01' }
const track = {
  ...fromFile(file, 'My Music'),
  tagged: true,
  album: 'The Album',
  artist: 'Someone',
  offline: true,
}
const folder = { id: 'b', name: 'Folder B' }
const page = { root: 'root', tracks: [], folders: [] }
afterEach(() => vi.unstubAllGlobals())

it('walks all pages including empty pages and avoids duplicate folders or tracks', async () => {
  const pages = [
    { ...page, cursor: 'two' },
    { ...page, tracks: [file], folders: [folder, folder] },
    { ...page, folders: [{ id: 'c', name: 'Folder C' }] },
    { ...page, tracks: [{ ...file, id: 'd' }], folders: [folder] },
  ]
  const api = vi.fn(async (_path: string) => Response.json(pages.shift()))
  vi.stubGlobal('fetch', api)
  const result = await scan(new AbortController().signal, () => {})
  expect(result.map((f) => f.folder)).toEqual(['My Music', 'My Music / Folder B / Folder C'])
  expect(api).toHaveBeenCalledTimes(4)
  expect(api.mock.calls[1][0]).toContain('cursor=two')
})
it('keeps the old snapshot on a failed sync and prunes missing audio on a complete one', async () => {
  const db = await database('drive-test')
  await db.put('tracks', track)
  await db.put('audio', new ArrayBuffer(file.size), file.id)
  const lib = new Library('drive-test')
  await lib.load()
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ...page, folders: [folder] }))
      .mockResolvedValueOnce(Response.json({ error: 'quota' }, { status: 429 }))
      .mockResolvedValueOnce(Response.json(page)),
  )
  await lib.sync()
  expect(lib.error).toBe('quota')
  expect((await lib.bytes(file.id))?.byteLength).toBe(10)
  expect(lib.tracks.size).toBe(1)
  await lib.sync()
  expect(lib.error).toBe('')
  expect(await lib.bytes(file.id)).toBeUndefined()
  expect(lib.tracks.size).toBe(0)
  lib.close()
  db.close()
})
it('preserves tags on folder moves but invalidates replaced audio', () => {
  expect(fromFile(file, 'folder', track)).toMatchObject({
    album: 'The Album',
    offline: true,
    folder: 'folder',
  })
  expect(fromFile({ ...file, modified: '2026-01-01' }, 'folder', track).offline).toBeUndefined()
})
it('keeps local and Drive catalogs separate', async () => {
  const db = await database('local')
  await db.put('tracks', track)
  const separate = await database('separate')
  expect(await separate.get('tracks', file.id)).toBeUndefined()
  db.close()
  separate.close()
})
it('searches title, file, folder, artist and album without requiring exact case', () => {
  expect(search([track], 'album someone TEST Music')).toHaveLength(1)
  expect(search([track], 'unavailable')).toHaveLength(0)
  expect(clock(69)).toBe('1:09')
})
it('stops, wraps or repeats without modifying the base queue', () => {
  const q = {
    order: ['1', '2'],
    base: ['1', '2'],
    index: 1,
    repeat: 'off' as const,
    shuffle: false,
    time: 0,
  }
  expect(advance(q, true)).toBe(-1)
  expect(advance({ ...q, repeat: 'all' }, true)).toBe(0)
  expect(advance({ ...q, repeat: 'one' }, true)).toBe(1)
  expect(advance({ ...q, repeat: 'one', index: 0 }, false)).toBe(1)
  expect(shuffled(q.base).sort()).toEqual(q.order)
  expect(q.base).toEqual(q.order)
})
it('reads just the tag windows and reuses nearby bytes', async () => {
  const api = vi.fn(
    async (_path: string, _init: { headers: { Range: string } }) =>
      new Response(new Uint8Array(96 * 1024), { status: 206 }),
  )
  vi.stubGlobal('fetch', api)
  const source = new DriveReader({ ...track, size: 1000000 }, new AbortController().signal)
  await source.peekBuffer(new Uint8Array(8))
  await source.peekBuffer(new Uint8Array(64), { position: 90 })
  await source.peekBuffer(new Uint8Array(4), { position: 999996 })
  expect(api).toHaveBeenCalledTimes(2)
  expect(api.mock.calls[1][1].headers.Range).toBe('bytes=901696-999999')
})
it('stores complete bytes and offline state through concurrent sync, removal and failed downloads', async () => {
  const db = await database('download-check')
  const initial = { ...track, offline: false }
  await db.put('tracks', initial)
  const lib = new Library('download-check')
  await lib.load()
  vi.stubGlobal('window', globalThis)
  let length = file.size
  vi.stubGlobal('fetch', async (url: string) =>
    url.includes('/library')
      ? Response.json({ ...page, tracks: [file] })
      : new Response(new Uint8Array(length)),
  )
  await Promise.all([lib.sync(), lib.download(initial)])
  expect((await lib.bytes(file.id))?.byteLength).toBe(file.size)
  expect((await db.get('tracks', file.id))?.offline).toBe(true)
  await lib.download(lib.tracks.get(file.id)!)
  expect(await lib.bytes(file.id)).toBeUndefined()
  length = 3
  await lib.download(lib.tracks.get(file.id)!)
  expect(lib.note).toMatch(/incomplete/i)
  expect((await db.get('tracks', file.id))?.offline).toBe(false)
  await lib.clear()
  expect(await db.count('tracks')).toBe(0)
  expect(await db.count('settings')).toBe(0)
  lib.close()
  db.close()
})
